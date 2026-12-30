'use strict';
/**
 * Games for the centre display. The app ID and entry UUID preserve an
 * installed Lane Hop tile and its score. All twelve games run locally.
 *
 * Pages (tools/gen_rhmi.js):
 *   ST_Lanehop_Main   status, "Open library"
 *   ST_Lanehop_Embed  the game inside the page (mgu-render embed placement)
 *   ST_Lanehop_Layer  the host page when mgu-render can only draw on its layer
 *
 * The library and active game are drawn by src/library.js at the renderer's
 * frame rate. Switching games freezes each session until selected again.
 *
 * Input:
 *   - iDrive controller, held from the HMI while playing where mgu-render has the
 *     controller gate. Turn to browse, press to select and use a long press
 *     or the Games button for the library.
 *   - Without the gate: FrontCCU over SOME/IP gives the knob and the east and
 *     south tilts (the HMI keeps north and west = BACK). A press may
 *     arrive through the page button, FrontCCU, or both.
 *   - Touch on the centre display: swipe or tap the neighbouring posters.
 *
 * Safety: the game page opens and stays open only while Vehicle2's speed says
 * the car stands still (speed.js: zero km/h, read in the last 3 s). Once it
 * moves, the game pauses, the controller goes back to the HMI and the app
 * returns to its main page.
 *
 * Node 8; requires only the sdk names in mgu-app.json, its modules and builtins.
 */
const fs = require('fs');
const path = require('path');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const someipBuilders = require('oap-sdk/src/someip/someipBuilders');
const Speed = require('./speed.js').Speed;
const render = require('./mgu_render_client.js');
const { Arcade, catalog } = require('./library.js');
const { Covers } = require('./covers.js');
const draw = require('./draw.js');

const logger = logging.getSDKLogger();

const S = { main: 'ST_Lanehop_Main', embed: 'ST_Lanehop_Embed', layer: 'ST_Lanehop_Layer' };
const C = { status: 'lanehopStatus', play: 'lanehopPlay', embedFocus: 'lanehopEmbedFocus', layerFocus: 'lanehopLayerFocus' };
const IF_FRONTCCU = 'de.bmw.infotainment.controlelements.FrontCCU';
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 150;            // one press can arrive twice (the component's event and the raw userEvent)
const GATE_MS = 250;                    // how often the parked rule is looked at
const PAGE_MS = 3000;                   // bound HMI calls that may never acknowledge
const FPS = 30;
const KICK_MS = 300;                    // shown, but no frame this long (a lost TICK): draw one anyway
const TAP_PX = 8;                       // logical px a finger may move and still be a tap
const DIAL_MAX_STEP = 24;               // a bigger jump of the knob's counter is a stale sample

/* The best score is kept next to the installed package; LANEHOP_DATA for tools/sim.js. */
const DATA_DIR = process.env.LANEHOP_DATA || path.join(__dirname, '..', '..', 'data');
const BEST_FILE = path.join(DATA_DIR, 'best.json');

/* FrontCCU's (and X_CCU's) tilt values: by name or ordinal, short or long; centred clears it. */
/* Forward is up the screen: north hops forward, south back, east and west sideways. */
const TILT = { NORD_KURZ_GEDRUECKT: 'forward', NORD_LANG_GEDRUECKT: 'forward', OST_KURZ_GEDRUECKT: 'right', OST_LANG_GEDRUECKT: 'right',
    SUED_KURZ_GEDRUECKT: 'back', SUED_LANG_GEDRUECKT: 'back', WEST_KURZ_GEDRUECKT: 'left', WEST_LANG_GEDRUECKT: 'left',
    1: 'forward', 2: 'forward', 4: 'right', 5: 'right', 7: 'back', 8: 'back', 10: 'left', 11: 'left' };
const CENTRED = ['MITTELSTELLUNG', 0];
const PUSHED = ['DREHGEBER_KURZ_GEDRUECKT', 'DREHGEBER_LANG_GEDRUECKT', 1, 2];
const RELEASED = ['KEINE_BETAETIGUNG', 0];
const tiltOf = (v, last) => TILT[v] || (CENTRED.indexOf(v) >= 0 ? null : last);
/* Knob detents between two counter values (16-bit, wrapping); 0 for an invalid or implausible pair. */
function dialSteps(from, to) {
    if (from === 0xffff || to === 0xffff || from === undefined || to === undefined || from === null || to === null) return 0;
    const steps = ((to - from + 0x18000) % 0x10000) - 0x8000;
    return Math.abs(steps) <= DIAL_MAX_STEP ? steps : 0;
}

function isTrue(raw) {
    return raw === true || raw === 'true' || raw === 1 || raw === '1';
}

const msNow = () => { const t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };

/** What the main page says. */
function statusText(best, parked, renderer, fresh) {
    if (renderer === 'missing') {
        return 'Games needs mgu-render (the renderer).\nInstall or update it in the Store, then restart the head unit.';
    }
    if (renderer === 'waiting') return 'Connecting to mgu-render…';
    if (fresh === false) return 'Waiting for vehicle speed.\nGames are available when parked.';
    if (!parked) return 'Games are available when parked.';
    const record = best > 0 ? '    Lane Hop best ' + best : '';
    return catalog.length + ' offline games' + record + '\nTurn to browse. Press to select. Hold the knob or tap Games to return.';
}

function readRecords() {
    try {
        return JSON.parse(fs.readFileSync(BEST_FILE, 'utf8'));
    } catch (e) {
        return {};
    }
}

function writeRecords(data) {
    try { fs.mkdirSync(DATA_DIR); } catch (e) { /* there already */ }
    try {
        fs.writeFileSync(BEST_FILE + '.tmp', JSON.stringify(data));
        fs.renameSync(BEST_FILE + '.tmp', BEST_FILE);
        return true;
    } catch (e) {
        logger.warn(`best score not saved: ${e.message}`);
    }
}

class LaneHop extends OnlineApp {
    constructor() {
        super();
        this._main = null;
        this._states = {};
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._stopping = null;
        this._pageVisible = { main: false, embed: false, layer: false };
        this._pages = {};
        this._request = 0;
        this._ready = false;
        this._visible = false;
        this._notice = '';
        this._shown = false;             // the game is on screen and running
        this._covered = false;           // something of the HMI's is over the game page
        this._renderer = 'waiting';      // waiting | ready | missing
        this._controller = false;        // mgu-render can hold the iDrive controller for us
        this._lastText = null;
        this._lastFrame = 0;
        this._lastStep = 0;
        this._touch = null;
        this._ccu = null;                // the last X_CCU event
        this._fccu = null;               // the last FrontCCU sample
        this._width = 0;                 // the box width in logical px

        this.arcade = new Arcade(readRecords());
        this._nextSave = 0;
        this._saveFailedUntil = 0;
        this.ops = new draw.Ops();
        this.speed = new Speed(logger, Date.now, () => this._update());
        this.gpu = null;

        this.on('appStatusProxyReady', () => {
            if (this._visible && this._ready) this._reportVisible();
            else this._report('registerActive');
        });
        this.on('changeVisibility', (data) => {
            if (data && data.visible === false) this._setVisible(false);
        });
        this.on('initialized', () => {
            Promise.resolve().then(() => this._setup()).catch((err) => logger.error(`lanehop init failed: ${err && err.message}`));
        });
        this.on('shutdown', (reason) => this._stop(reason));
        this.on('error', (err) => logger.warn(`OnlineApp error: ${err && err.message}`));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
    }

    _setup() {
        logger.info('Games starting with ' + catalog.length + ' titles');
        const rhmi = this.rhmiApplication;
        if (!rhmi) return this.initialized();
        Object.keys(S).forEach((key) => {
            const state = this._states[key] = rhmi.getByName(S[key]);
            if (state) state.on('visible', (ev) => this._page(key, isTrue(ev && ev.visible)));
        });
        this._main = this._states.main;
        if (!this._main) return Promise.reject(new Error(`uiDescription has no ${S.main}`));
        Object.keys(C).forEach((key) => {
            const name = C[key];
            this._components[name] = rhmi.getByName(name);
            if (!this._components[name]) logger.warn(`${name} not found in uiDescription`);
        });
        this._bind(C.play, () => this._openGame());
        this._bind(C.embedFocus, () => this._hmiPress());
        this._bind(C.layerFocus, () => this._hmiPress());
        rhmi.on('userEvent', (ev) => {
            const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (entry) this._press(entry.name, entry.handler);
        });
        rhmi.on('restoreHmi', () => {
            this._pages = {};
            this._pushPages().then(() => this._render(true));
        });
        rhmi.on('applicationStackChanged', (stack) => {
            if (stack && typeof stack === 'object' && Object.keys(stack).length) {
                this._setVisible(Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP'));
            }
        });
        const foreground = this._startedForeground();
        // Give the HMI its rows before the tile is enabled. Vehicle and
        // graphics services must never stand between the launcher and the menu.
        return this._pushPages()
            .then(() => this._registerEntryPoint())
            .then(() => {
                if (foreground) this._report('registerActive');
                return this.initialized();
            })
            .then(() => {
                if (this._stopping) return;
                this._ready = true;
                if (this._visible) this._reportVisible();
                else if (foreground) this._setVisible(true);
                this._render(true);
                this._gate = setInterval(() => this._update(), GATE_MS);
                this.speed.start();
                this._setupFrontCcu();
                try { this._startRenderer(); }
                catch (err) { this._rendererFailed(err.message); }
                const last = this._pendingEntry || (this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid());
                this._pendingEntry = null;
                // A cold launch may only have a start reason. There is one
                // entry in this app, so its mapped UUID is unambiguous.
                const entry = last || (foreground && !this._pageVisible.main && this._entryUuid);
                return entry ? this._open(entry) : undefined;
            });
    }

    // A missing acknowledgement is retried on entry. A hung host page
    // cannot leave the entire app stuck on "Loading app".
    _pushPage(key) {
        const state = this._states[key], pages = this._pages;
        if (!state) return Promise.resolve(false);
        if (pages[key]) return pages[key];
        let timer;
        const push = Promise.resolve().then(() => state.updateResources())
            .then(() => true)
            .catch((err) => { logger.warn(S[key] + ' resources: ' + err.message); return false; });
        const timeout = new Promise((done) => { timer = setTimeout(() => done(false), PAGE_MS); });
        pages[key] = Promise.race([push, timeout]).then((sent) => {
            clearTimeout(timer);
            if (!sent) {
                delete pages[key];
                logger.warn(S[key] + ' rows not confirmed');
            }
            return sent;
        });
        return pages[key];
    }

    _pushPages() {
        // Retry a rejected main page while the other resources are loading.
        // If the HMI never answers, the tile still gets enabled after PAGE_MS.
        const started = msNow();
        const main = this._pushPage('main').then((sent) => {
            if (!sent && msNow() - started < 500) return this._pushPage('main');
            return sent;
        });
        return Promise.all([main, this._pushPage('embed'), this._pushPage('layer')]);
    }

    _report(method) {
        Promise.resolve().then(() => this[method]())
            .catch((err) => logger.warn(method + ': ' + err.message));
    }

    _reportVisible() {
        if (!this._ready) return;
        if (this._visible) this._report('registerActive');
        this._report(this._visible ? 'registerHmiVisible' : 'unregisterHmiVisible');
    }

    _setVisible(visible) {
        if (this._stopping || this._visible === visible) return;
        this._visible = visible;
        clearTimeout(this._hideTimer);
        this._reportVisible();
        if (!visible) {
            this._pageVisible.main = false;
            this._closeGame();
        }
        this._update();
    }

    _page(key, visible) {
        if (this._stopping) return;
        // Ignore a delayed game-open event after Back, a fallback or loss
        // of speed. It must not reactivate graphics or controller ownership.
        if (visible && key !== 'main' && (key !== this._mode || (!this._shown && key !== this._opening))) {
            this._closeState(key);
            return;
        }
        this._pageVisible[key] = visible;
        if (!visible && key === this._mode && this._shown) this.arcade.home();
        clearTimeout(this._hideTimer);
        if (visible) {
            this._setVisible(true);
            if (key === 'main') this._render(true);
            else if (key === this._opening) this._cancelOpening();
        } else if (!Object.keys(S).some((k) => this._pageVisible[k])) {
            // The main page can vanish a little before the game is visible.
            this._hideTimer = setTimeout(() => {
                if (!this._opening) this._setVisible(false);
            }, 300);
        }
        this._update();
    }

    /* ---- mgu-render ---- */

    _startRenderer() {
        // Layer is the base mode. Asking for embed before X_READY confirms
        // support fails on units that have not loaded the page template.
        const gpu = this.gpu = new render.RenderClient('daniel_lanehop', logger, { mode: 'layer' });
        this.covers = gpu.kit = new Covers(gpu,logger);
        this._waitSince = msNow();
        gpu.on('ready', (screen, info) => {
            if (this._stopping) return;
            this._info = info;
            this._controller = !!(info && info.controller);
            if (!this._place('embed') && !this._place('layer')) {
                this._rendererFailed('no supported display mode');
                return;
            }
            this._renderer = 'ready';
            this._notice = '';
            this._update();
        });
        gpu.on('tick', () => this._frame());
        gpu.on('touch', (phase, x, y) => this._onTouch(phase, x, y));
        gpu.on('ccu', (e) => this._onCcu(e));
        gpu.on('state', (st) => {
            if (st.mode !== this._mode) return;
            if (st.onScreen && st.front) this._paintDeadline = 0;
            const covered = !st.onScreen || !st.front;
            if (covered === this._covered) return;
            this._covered = covered;
            this._touch = this._ccu = null;
            clearTimeout(this._longTimer);
            this._lastStep = 0;
            this._update();
        });
        gpu.on('renderer-error', (why) => this._rendererFailed(why));
        gpu.on('closed', () => this._closeGame());
        gpu.on('close', () => {
            if (this._stopping) return;
            this._renderer = 'waiting';
            this._notice = '';
            this._waitSince = msNow();
            this._closeGame();
            this._info = null;
            gpu.mode('layer');
            this._render(true);
        });
        gpu.connect();
        this._kick = setInterval(() => {
            if (this._shown && msNow() - this._lastFrame > KICK_MS) this._frame();
        }, KICK_MS);
    }

    _place(mode) {
        const info = this._info;
        if (!info || !this._states[mode] || info.modes.indexOf(mode) < 0) return false;
        const box = mode === 'embed' ? info.embedBox : info.appArea;
        if (!box || box.w <= 0 || box.h <= 0) return false;
        const scale = box.h / draw.FIELD_H;
        this._mode = mode;
        this._width = box.w / scale;
        this._covered = false;
        this.gpu.mode(mode);
        this.gpu.place({ x: box.x, y: box.y, w: box.w, h: box.h, scale, ox: 0, oy: 0 });
        this.gpu.fps(FPS);
        logger.info(`mgu-render: ${mode} ${box.w}x${box.h}, controller ${this._controller ? 'gate' : 'FrontCCU'}`);
        return true;
    }

    _rendererFailed(why) {
        if (this._stopping) return;
        logger.warn('Game display unavailable: ' + why);
        this._closeGame();
        if (this._renderer === 'ready' && this._mode === 'embed' && this._place('layer')) {
            this._notice = 'Display unavailable. Press Open library to try the alternate display.';
        } else if (this._renderer === 'ready' && this._mode === 'layer') {
            this._notice = 'The game display did not respond. Press Open library to retry.';
        } else {
            this._renderer = 'missing';
            this._notice = '';
        }
        this._render(true);
    }

    /** One step of the game and one frame, while shown. */
    _frame() {
        if (!this._shown || !this.gpu) return;
        if (!this.speed.parked()) { this._update(); return; }
        const now = msNow();
        const dt = this._lastStep ? (now - this._lastStep) / 1000 : 0;
        this._lastStep = now;
        this.arcade.update(dt);
        this._save(!this.arcade.menu && this.arcade.current.state === 'over');
        this.covers.focus(this.arcade);
        this.arcade.draw(this.ops, this._width, this.covers);
        this._lastFrame = now;
        this.gpu.frame(this.ops);
    }

    _save(force) {
        if (!this.arcade.dirty) return;
        const now=msNow();
        if (now<this._saveFailedUntil || (!force && now<this._nextSave)) return;
        this._nextSave = now + 5000;
        if (writeRecords(this.arcade.snapshot())) this.arcade.dirty = false;
        else this._saveFailedUntil=now+5000;
    }

    /* ---- the gate: what is shown, re-evaluated on every change and four times a second ---- */

    _update() {
        if (this._stopping || !this._ready) return;
        const now = msNow();
        const onPage = this._pageVisible.embed || this._pageVisible.layer;
        if (this._renderer === 'waiting' && now - this._waitSince > 7000) this._renderer = 'missing';
        if (this._paintDeadline && now >= this._paintDeadline) {
            this._rendererFailed('no first frame on screen');
            return;
        }
        if ((onPage || this._opening) && (!this._visible || !this.speed.parked() || this._renderer !== 'ready')) {
            this._closeGame();
        } else if (this._visible && this._pageVisible[this._mode] && this._renderer === 'ready') {
            if (!this._shown) {
                this._shown = true;
                this._paintDeadline = now + 4000;
                this._lastStep = 0;
                this._touch = this._ccu = null;
                // Render first so SHOW never exposes the last frame of an older session.
                this._frame();
                if (!this._shown) return;
                this.gpu.claim([{ x: 0, y: 0, w: this._width, h: draw.FIELD_H }]);
                this.gpu.grab(this._controller);
                this.gpu.show(true);
            }
        } else if (this._shown) this._hideGame();
        this.arcade.pause(!this._shown || this._covered);
        this._render();
    }

    _cancelOpening() {
        this._opening = null;
        clearTimeout(this._openTimer);
        this._request++;
    }

    _openGame() {
        if (!this._visible || this._stopping || this._opening || this._shown) return;
        if (!this.speed.parked() || this._renderer !== 'ready') {
            this._render(true);
            return;
        }
        this._notice = '';
        const key = this._opening = this._mode, request = ++this._request;
        const failed = (why) => {
            if (request !== this._request) return;
            logger.warn(S[key] + ': ' + why);
            this._closeGame();
            if (key === 'embed' && this._place('layer')) this._openGame();
            else {
                this._notice = 'Game page could not open. Press Open library to retry.';
                this._render(true);
            }
        };
        this._pushPage(key).then((sent) => {
            if (request !== this._request) return;
            if (!sent) return failed('page resources not accepted');
            if (!this._visible || !this.speed.parked() || this._renderer !== 'ready') return this._cancelOpening();
            this._openTimer = setTimeout(() => failed('page not visible'), PAGE_MS);
            return this.rhmiApplication.openState(S[key]);
        }).catch((err) => failed(err.message));
    }

    _hideGame() {
        this._shown = false;
        this._paintDeadline = this._lastStep = 0;
        this._touch = this._ccu = null;
        clearTimeout(this._longTimer);
        this.arcade.pause(true);
        this._save(true);
        if (this.gpu) {
            this.gpu.grab(false);
            this.gpu.claim([]);
            this.gpu.show(false);
            this.covers.release();
        }
    }

    _closeGame() {
        const pending = this._opening;
        this._cancelOpening();
        if (this._shown) this._hideGame();
        ['embed', 'layer'].forEach((key) => {
            if (!this._pageVisible[key] && pending !== key) return;
            this._pageVisible[key] = false;
            this._closeState(key);
        });
    }

    _closeState(key) {
        Promise.resolve().then(() => this.rhmiApplication.closeState(S[key]))
            .catch((err) => logger.warn('closeState ' + key + ': ' + err.message));
    }

    /* ---- input ---- */

    _act(dir,source,steps) {
        if (!this._shown || this._covered || !this.speed.parked()) return;
        this.arcade.input(dir,source,steps);
        if (dir === 'menu') this._save(true);
    }

    _hold(pressed,previous,long) {
        if (!pressed) { clearTimeout(this._longTimer); return; }
        if (long) {
            clearTimeout(this._longTimer);
            if (!this.arcade.menu) this._act('menu');
        } else if (!previous && !this.arcade.menu) {
            clearTimeout(this._longTimer);
            this._longTimer = setTimeout(() => this._act('menu'), 740);
        }
    }

    _onTouch(phase, x, y) {
        if (!this._shown || this._covered || !this.speed.parked()) { this._touch = null; return; }
        if (phase === 'down') {
            this._touch = { x, y };
        } else if (phase === 'up' && this._touch) {
            const dx = x - this._touch.x, dy = y - this._touch.y;
            this._touch = null;
            if (Math.abs(dx) < TAP_PX && Math.abs(dy) < TAP_PX) this.arcade.tap(x,y,this._width);
            else this.arcade.swipe(dx,dy);
            if (this.arcade.menu) this._save(true);
        } else if (phase === 'cancel') {
            this._touch = null;
        }
    }

    /* X_CCU: the controller while mgu-render holds it for us. */
    _onCcu(e) {
        if (!this._shown || !this._controller || this._covered) return;
        const pressed = PUSHED.indexOf(e.press) >= 0;
        const last = this._ccu;
        const tilt = tiltOf(e.tilt, last ? last.dir : null);
        this._ccu = { knob: e.knob, pressed, dir: tilt };
        const long = e.press === 2 || e.press === 'DREHGEBER_LANG_GEDRUECKT';
        this._hold(pressed,last && last.pressed,long);
        if (long) return;
        if (!last) {
            // the first event since the grab: no knob to compare yet, but a press or tilt in it counts
            if (pressed) this._act('press');
            else if (tilt) this._act(tilt);
            return;
        }
        const steps = dialSteps(last.knob, e.knob);
        if (steps) this._act(steps > 0 ? 'right' : 'left','dial',Math.abs(steps));
        if (pressed && !last.pressed) this._act('press');
        if (tilt && tilt !== last.dir) this._act(tilt);
    }

    /* FrontCCU over SOME/IP: the knob and two tilts while the HMI keeps the controller. */
    _setupFrontCcu() {
        let proxy;
        Promise.resolve().then(() => someipBuilders.buildTypedProxy(IF_FRONTCCU, '1'))
            .then((p) => { proxy = p; return proxy.init(); })
            .then(() => proxy.waitUntilAvailable())
            .then(() => proxy.statusRotaryEncoderState.subscribe((s) => this._onFrontCcu(s)))
            .then(() => logger.info('FrontCCU subscribed'))
            .catch((err) => logger.warn(`FrontCCU unavailable: ${err && err.message}`));
    }

    _onFrontCcu(s) {
        const last = this._fccu;
        const op = s && s.frontRotaryEncoderOperation;
        const push = s && s.frontRotaryEncoderPushButton;
        const tilt = tiltOf(s && s.frontRotaryEncoderDeflection, last ? last.tilt : null);
        this._fccu = {
            knob: typeof op === 'number' && op !== 0xffff ? op : (last ? last.knob : 0xffff),
            press: PUSHED.indexOf(push) >= 0 ? true : RELEASED.indexOf(push) >= 0 ? false : !!(last && last.press),
            tilt
        };
        if (!last || (this._controller && this.gpu && this.gpu.grabbing)) return;    // X_CCU has it
        if (!this._shown || this._covered || !this.speed.parked()) return;
        const long = push === 2 || push === 'DREHGEBER_LANG_GEDRUECKT';
        this._hold(this._fccu.press,last.press,long);
        if (long) return;
        if (!last.press && this._fccu.press) this._hmiPress();
        const steps = dialSteps(last.knob, this._fccu.knob);
        if (steps) this._act(steps > 0 ? 'right' : 'left','dial',Math.abs(steps));
        // the HMI takes north (its menu) and west (BACK) itself: east hops right, south hops back
        if ((tilt === 'right' || tilt === 'back') && tilt !== last.tilt) this._act(tilt);
    }

    // Some embedded pages never forward their focus button. Deduplicate
    // its action with the physical press on units that deliver both.
    _hmiPress() {
        if (!this._shown || this._covered || (this.gpu && this.gpu.grabbing)) return;
        this._press('forward', () => this._act('press'));
    }

    /* ---- the main page ---- */

    _render(force) {
        if (!this._main || this._stopping) return;
        const parked = this.speed.parked();
        const text = (parked && this._notice) || statusText(this.arcade.records.lanehop, parked, this._renderer, this.speed.fresh());
        if (!force && text === this._lastText) return;
        this._lastText = text;
        this._write(C.status, text);
    }

    _write(name, text) {
        const comp = this._components[name];
        if (!comp) return;
        Promise.resolve().then(() => comp.setValue(0, 'Text', text, 'Text'))
            .catch((err) => logger.warn(`write ${name} failed: ${err && err.message}`));
    }

    /* ---- plumbing, as in the Hello and AirPlay apps ---- */

    _startedForeground() {
        const data = this.getVisibilityData && this.getVisibilityData();
        const reason = (data && data.reason) || this.startReason;
        return FOREGROUND_REASONS.indexOf(reason) >= 0;
    }

    _registerEntryPoint() {
        const described = (this.appDescription && this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find((ep) => described.some((d) => d.uuid === ep.getDescription().uuid));
        if (!ours) return Promise.reject(new Error('no entry point handed over by the manager'));
        const description = ours.getDescription();
        this._entryUuid = description.uuid;
        return ours.init()
            .then(() => this.rhmiApplication.mapEntryState(description.uuid, this._main))
            .then(() => ours.setAvailability('ENABLED'))
            .then(() => logger.info(`entry point ${description.name} ENABLED`));
    }

    _open(uuid) {
        if (this._stopping || !uuid) return Promise.resolve();
        if (!this._ready) { this._pendingEntry = uuid; return Promise.resolve(); }
        if (!this.rhmiApplication) return Promise.resolve();
        this._setVisible(true);
        if (this._pageVisible.main && !this._shown) {
            this._render(true);
            return Promise.resolve();
        }
        return this._pushPage('main')
            .then(() => {
                if (this._stopping || !this._visible) return;
                this._render(true);
                return this.rhmiApplication.openEntryState(uuid);
            })
            .catch((err) => logger.warn(`openEntryState failed: ${err && err.message}`));
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) return;
        try { this._actionById[Number(comp.getId())] = { name, handler }; } catch (e) { /* no id */ }
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler) {
        const now = Date.now();
        if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        try { handler(); } catch (err) { logger.warn(`${name} failed: ${err && err.message}`); }
    }

    _stop(reason) {
        if (this._stopping) return this._stopping;
        logger.info(`lanehop shutting down (${reason})`);
        clearTimeout(this._hideTimer);
        this._cancelOpening();
        clearInterval(this._gate);
        clearInterval(this._kick);
        this.speed.stop();
        clearTimeout(this._longTimer);
        this._save(true);
        if (this.covers) this.covers.release();
        if (this.gpu) { this.gpu.grab(false); this.gpu.claim([]); this.gpu.show(false); this.gpu.close(); }
        this._stopping = Promise.resolve()
            .then(() => this.destroyBundles().catch((err) => logger.info(`destroyBundles: ${err && err.message}`)))
            .then(() => process.exit(0));
        return this._stopping;
    }
}

const app = new LaneHop();
app.start().then(() => app._report('registerActive')).catch((err) => {
    logger.error(`lanehop failed to start: ${err && err.message}`);
});

module.exports = { statusText, dialSteps, app };
