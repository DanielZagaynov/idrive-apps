'use strict';
/**
 * Dancing Lights: the cabin's ambient light follows the engine (iDrive 7).
 * Light starts at the dash centre and spreads around the cabin with rpm,
 * falls back when the accelerator is released, and is full over 80 mph.
 *
 * Starts with the head unit; its tile opens one page of settings. Runs on
 * Node 8: no ?. or ??. Screen names are in tools/gen_rhmi.js.
 */
const fs = require('fs');
const path = require('path');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const someipBuilders = require('oap-sdk/src/someip/someipBuilders');
const { Lights } = require('./lights.js');
const { Link } = require('./link.js');
const { Car } = require('./car.js');
const { look } = require('./lamps.js');

const logger = logging.getSDKLogger();
const MAIN = 'ST_DancingLights_Main';
const C = { status: 'dancinglightsStatus', toggle: 'dancinglightsToggle', show: 'dancinglightsShow',
    colour: 'dancinglightsColour', bright: 'dancinglightsBright', find: 'dancinglightsFind' };
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 400, PUSH_MS = 4000, HIDE_SETTLE_MS = 150, STATUS_MS = 500, STOP_MS = 2500;
const isTrue = (x) => x === true || x === 1 || x === '1' || x === 'true';

const COLOURS = [['Red', [254, 0, 0]], ['Orange', [254, 70, 0]], ['White', [254, 254, 254]], ['Blue', [0, 40, 254]],
    ['Light blue', [0, 170, 254]], ['Purple', [140, 0, 254]], ['Green', [0, 254, 0]]];
const BRIGHTS = [['High', 100], ['Medium', 60], ['Low', 30]];
const REACH = ['dark', 'centre', 'dash', 'front doors', 'everywhere'];

const DATA_DIR = process.env.DANCING_DATA || path.join(__dirname, '..', '..', 'data');
const SETTINGS = path.join(DATA_DIR, 'settings.json');
const pick = (list, name) => Math.max(0, list.findIndex((x) => x[0] === name));

function readSettings() {
    let s = {};
    try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) || {}; } catch (e) { /* first start */ }
    return { enabled: s.enabled !== false, colour: pick(COLOURS, s.colour), bright: pick(BRIGHTS, s.bright), lamps: s.lamps };
}
function writeSettings(s) {
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
        const text = JSON.stringify({ enabled: s.enabled, colour: COLOURS[s.colour][0], bright: BRIGHTS[s.bright][0], lamps: s.lamps });
        fs.writeFileSync(`${SETTINGS}.new`, text);
        fs.renameSync(`${SETTINGS}.new`, SETTINGS);
    } catch (e) { logger.warn(`settings not saved: ${e.message}`); }
}

class DancingLights extends OnlineApp {
    constructor() {
        super();
        this._settings = readSettings();
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._sent = {};
        this._ready = false;
        this._visible = false;
        this.on('appStatusProxyReady', () => {
            if (this._ready && this._visible) this._reportVisible(); else this._reportActive();
        });
        this.on('changeVisibility', (d) => { if (d && d.visible === false) this._setVisible(false); });
        this.on('initialized', () => {
            this._startLights();
            Promise.resolve().then(() => this._setupHmi()).catch((e) => {
                logger.error(`page setup failed: ${e && e.message}`);
                return this.initialized();
            });
        });
        this.on('entryPointExecute', (uuid) => this._open(uuid));
        this.on('error', (e) => logger.warn(`OnlineApp error: ${e && e.message}`));
        this.on('shutdown', (reason) => this._stop(reason));
    }

    _lit() { return look(COLOURS[this._settings.colour][1], BRIGHTS[this._settings.bright][1]); }

    _startLights() {
        const s = this._settings;
        this._lights = new Lights({ link: new Link(logger), logger, enabled: s.enabled, lit: this._lit(), known: s.lamps,
            save: (lamps) => { if (lamps) { s.lamps = lamps; writeSettings(s); } } });
        this._car = new Car(someipBuilders, logger);
        this._car.on('rpm', (v) => this._lights.rpm(v));
        this._car.on('kmh', (v) => this._lights.speed(v));
        this._car.on('pedal', (v) => this._lights.pedal(v));
        this._car.on('state', (v) => this._lights.condition(v));
        this._car.start();
        this._lights.start();
        this._tick = setInterval(() => this._render(), STATUS_MS);
    }

    /* ---- the page ---- */

    _setupHmi() {
        if (!this.rhmiApplication) return this.initialized();        // started in the background: no page this time
        const rhmi = this.rhmiApplication, s = this._settings;
        this._main = rhmi.getByName(MAIN);
        if (!this._main) throw new Error(`uiDescription has no ${MAIN}`);
        Object.keys(C).forEach((k) => { this._components[C[k]] = rhmi.getByName(C[k]); });
        const change = (fn) => () => { fn(); this._lights.lit = this._lit(); writeSettings(s); };
        this._bind(C.toggle, change(() => { s.enabled = this._lights.enabled = !s.enabled; if (!s.enabled) this._lights.showAt = null; }));
        this._bind(C.colour, change(() => { s.colour = (s.colour + 1) % COLOURS.length; }));
        this._bind(C.bright, change(() => { s.bright = (s.bright + 1) % BRIGHTS.length; }));
        this._bind(C.show, () => { if (this._lights.showing) this._lights.showAt = null; else this._lights.startShow(); });
        this._bind(C.find, () => this._lights.lookAgain());
        rhmi.on('userEvent', (ev) => {
            const a = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (a) this._press(a.name, a.handler);
        });
        rhmi.on('restoreHmi', () => this._render(true));
        rhmi.on('applicationStackChanged', (stack) => {
            if (stack && typeof stack === 'object' && Object.keys(stack).length) this._setVisible(Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP'));
        });
        this._main.on('visible', (ev) => {
            clearTimeout(this._hideTimer);
            if (isTrue(ev && ev.visible)) this._setVisible(true);
            else this._hideTimer = setTimeout(() => this._setVisible(false), HIDE_SETTLE_MS);
        });
        const data = this.getVisibilityData && this.getVisibilityData();
        const foreground = FOREGROUND_REASONS.indexOf((data && data.reason) || this.startReason) >= 0;
        return this._pushPage()
            .then(() => this._registerEntryPoint())
            .then(() => { if (foreground) this._reportActive(); return this.initialized(); })
            .then(() => {
                this._ready = true;
                if (this._visible) this._reportVisible();
                const last = this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid();
                return last ? this._open(last) : undefined;
            });
    }

    /* The HMI needs the page's rows before the tile is enabled: a page opened without them is black. */
    _pushPage() {
        if (this._pagePushed) return Promise.resolve();
        let timer;
        const push = Promise.resolve().then(() => this._main.updateResources())
            .then(() => { this._pagePushed = true; }, (e) => logger.warn(`page rows not pushed: ${e && e.message}`));
        return Promise.race([push, new Promise((r) => { timer = setTimeout(r, PUSH_MS); })]).then(() => clearTimeout(timer));
    }

    _registerEntryPoint() {
        const described = (this.appDescription && this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find((ep) => described.some((d) => d.uuid === ep.getDescription().uuid));
        if (!ours) return Promise.reject(new Error('no entry point handed over by the manager'));
        return ours.init()
            .then(() => this.rhmiApplication.mapEntryState(ours.getDescription().uuid, this._main))
            .then(() => ours.setAvailability('ENABLED'));
    }

    _reportActive() {
        if (this._stopping) return;
        Promise.resolve().then(() => this.registerActive()).catch((e) => logger.warn(`registerActive failed: ${e && e.message}`));
    }

    _reportVisible() {
        if (!this._ready || this._stopping) return;
        if (this._visible) this._reportActive();
        const method = this._visible ? 'registerHmiVisible' : 'unregisterHmiVisible';
        if (typeof this[method] === 'function') Promise.resolve().then(() => this[method]()).catch((e) => logger.warn(String(e)));
    }

    _setVisible(visible) {
        if (this._stopping || this._visible === visible) return;
        this._visible = visible;
        clearTimeout(this._hideTimer);
        this._render(true);
        this._reportVisible();
    }

    _open(uuid) {
        if (this._stopping || !this.rhmiApplication || !this._main || !uuid) return Promise.resolve();
        this._setVisible(true);
        return this._pushPage()
            .then(() => { this._render(true); return this.rhmiApplication.openEntryState(uuid); })
            .catch((e) => logger.warn(`openEntryState failed: ${e && e.message}`));
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) { logger.warn(`${name} not found in uiDescription`); return; }
        try { this._actionById[Number(comp.getId())] = { name, handler }; } catch (e) { /* its own events only */ }
        comp.on('action', () => this._press(name, handler));
    }

    /* A press can arrive twice (the component's event and the raw one). */
    _press(name, handler) {
        const now = Date.now();
        if (this._stopping || now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        logger.info(`pressed ${name}`);
        handler();
        this._render();
    }

    _status() {
        const l = this._lights;
        if (!l.enabled && !l.showing) return 'Off. The car uses its own ambient light.';
        if (!l.showing && !l.driving) return 'Ready. The lights dance once the engine is running.';
        if (l.whileMoving === 'no') return 'This car is not taking light changes while it moves. Save a log and send it.';
        if (l.error) return `Problem: ${l.error}`.slice(0, 150);
        if (!l.lamps.length) return 'Looking for the car\'s lights...';
        const n = l.lamps.length > 2 ? `${l.lamps.length} lights` : 'whole-side mode';
        return `${l.showing ? 'Showing you' : 'Dancing'}: ${REACH[(l.showing ? l.showDance : l.dance).level]}. ${n}.`;
    }

    _render(force) {
        if (!this._visible || this._stopping || !this._lights) return;
        const s = this._settings;
        const rows = { [C.status]: this._status(), [C.toggle]: s.enabled ? 'Turn off' : 'Turn on',
            [C.show]: this._lights.showing ? 'Stop the show' : 'Show me', [C.colour]: `Colour: ${COLOURS[s.colour][0]}`,
            [C.bright]: `Brightness: ${BRIGHTS[s.bright][0]}`, [C.find]: 'Find lights again' };
        if (force) this._sent = {};
        Object.keys(rows).forEach((name) => {
            const comp = this._components[name];
            if (!comp || this._sent[name] === rows[name]) return;
            this._sent[name] = rows[name];
            Promise.resolve().then(() => comp.setValue(0, 'Text', rows[name], 'Text')).catch((e) => {
                delete this._sent[name];
                logger.warn(`write ${name} failed: ${e && e.message}`);
            });
        });
    }

    /* The lights go back to the car first, for STOP_MS at most (they return by themselves otherwise). */
    _stop(reason) {
        if (this._stopping) return;
        this._stopping = true;
        logger.info(`shutting down (${reason})`);
        clearInterval(this._tick);
        if (this._car) this._car.stop();
        Promise.race([this._lights ? this._lights.stop() : undefined, new Promise((r) => setTimeout(r, STOP_MS))])
            .catch(() => {})
            .then(() => this.destroyBundles()).catch(() => {})
            .then(() => process.exit(0));
    }
}

new DancingLights().start().catch((e) => logger.error(`failed to start: ${e && e.message}`));
