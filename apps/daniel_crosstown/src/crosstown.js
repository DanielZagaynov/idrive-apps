'use strict';
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const sdk = require('oap-sdk/src/someip/someipBuilders');
const { Monitor, Observer } = require('./monitor.js');
const torque = require('./torque.js');
const logger = logging.getSDKLogger();
const MAIN = 'ST_Crosstown_Main';
const C = {
    status: 'crosstownStatus',
    state: 'crosstownState',
    wheel: 'crosstownWheel',
    gas: 'crosstownGas',
    torque: 'crosstownTorque',
    more: 'crosstownMore',
    reset: 'crosstownReset'
};
const PRESS_DEDUPE_MS = 400,
    PUSH_MS = 4000,
    HIDE_SETTLE_MS = 150;
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const isTrue = (x) => x === true || x === 1 || x === '1' || x === 'true';

class Crosstown extends OnlineApp {
    constructor() {
        super();
        this._monitor = new Monitor();
        this._observer = new Observer(sdk, this._monitor);
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._sent = {};
        this.on('initialized', () => this._setupHmi().catch((e) => logger.error(e.message)));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
        this.on('error', (e) => logger.warn(e.message));
        this.on('shutdown', () => {
            this._stopping = true;
            clearTimeout(this._hideTimer);
            clearInterval(this._tick);
            this._stopLookup();
            this._observer.close();
            Promise.resolve()
                .then(() => this.destroyBundles())
                .catch(() => {})
                .then(() => process.exit(0));
        });
    }

    _setupHmi() {
        if (!this.rhmiApplication) {
            return this.initialized(); // started in the background: no page this time
        }
        const rhmi = this.rhmiApplication;
        this._main = rhmi.getByName(MAIN);
        if (!this._main) return Promise.reject(new Error(`uiDescription has no ${MAIN}`));
        Object.keys(C).forEach((key) => {
            const name = C[key];
            this._components[name] = rhmi.getByName(name);
            if (!this._components[name]) logger.warn(`${name} not found in uiDescription`);
        });
        this._bind(C.torque, () => {
            if (this._lookupPages) {
                this._lookupPages.shift();
                if (!this._lookupPages.length) this._stopLookup();
            } else if (this._cancelLookup) this._stopLookup();
            else {
                this._detail = null;
                this._signals = null;
                this._cancelLookup = torque.lookup((error, data) => {
                    this._cancelLookup = null;
                    if (!this._visible || this._stopping) return;
                    this._lookupPages = torque.pages(error, data);
                    const passive = this._monitor.passivePage();
                    if (passive) this._lookupPages.unshift(passive);
                    this._render(true);
                });
            }
            this._render(true);
        });
        this._bind(C.more, () => {
            this._stopLookup();
            if (!this._detail) {
                this._detail = this._monitor.inputSnapshot();
                this._signals = this._monitor.snapshot();
            } else if (this._signals) {
                this._detail = this._signals;
                this._signals = null;
            } else this._detail = null;
            this._render(true);
        });
        this._bind(C.reset, () => {
            this._stopLookup();
            this._monitor.clearCounts();
            this._detail = null;
            this._signals = null;
            this._render(true);
        });
        rhmi.on('userEvent', (ev) => {
            const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (entry) this._press(entry.name, entry.handler);
        });
        rhmi.on('restoreHmi', () => this._render(true));
        rhmi.on('applicationStackChanged', (stack) => {
            if (!stack || typeof stack !== 'object' || !Object.keys(stack).length) return;
            this._setVisible(Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP'));
        });
        this._main.on('visible', (ev) => {
            clearTimeout(this._hideTimer);
            if (isTrue(ev && ev.visible)) this._setVisible(true);
            else this._hideTimer = setTimeout(() => this._setVisible(false), HIDE_SETTLE_MS);
        });

        const foreground = this._startedForeground();
        return this._pushPage()
            .then(() => this._registerEntryPoint())
            .then(() => {
                if (foreground) this.registerActive();
                return this.initialized();
            })
            .then(() => {
                if (this._visible) this._reportVisible();
                this._render(true);
                const last = this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid();
                return last ? this._open(last) : undefined;
            });
    }

    /* Gives the HMI the page's rows, as the Store and Maps on cluster do
     * before their tile is enabled: a page opened without them is black.
     * Never holds up the tile for longer than PUSH_MS; a push that failed is
     * made again when the page opens. */
    _pushPage() {
        if (this._pagePushed) return Promise.resolve();
        let timer;
        const push = Promise.resolve()
            .then(() => this._main.updateResources())
            .then(() => {
                this._pagePushed = true;
                logger.info('page rows pushed');
            })
            .catch((err) => logger.warn(`page rows not pushed: ${err && err.message}`));
        const limit = new Promise((resolve) => {
            timer = setTimeout(resolve, PUSH_MS);
        });
        return Promise.race([push, limit]).then(() => clearTimeout(timer));
    }

    _startedForeground() {
        const data = this.getVisibilityData && this.getVisibilityData();
        const reason = (data && data.reason) || this.startReason;
        return FOREGROUND_REASONS.indexOf(reason) >= 0;
    }

    _registerEntryPoint() {
        const described = (this.appDescription && this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find((ep) =>
            described.some((d) => d.uuid === ep.getDescription().uuid)
        );
        if (!ours) return Promise.reject(new Error('no entry point handed over by the manager'));
        const description = ours.getDescription();
        return ours
            .init()
            .then(() => this.rhmiApplication.mapEntryState(description.uuid, this._main))
            .then(() => ours.setAvailability('ENABLED'))
            .then(() => logger.info(`entry point ${description.name} ENABLED`));
    }

    _reportActive() {
        Promise.resolve()
            .then(() => this.registerActive())
            .then(() => logger.info('registered active'))
            .catch((err) => logger.warn(`registerActive failed: ${err && err.message}`));
    }

    /* The page shown or gone, reported to MainApp as the Store app does: the
     * HMI's "Loading app" waits for an opened app to report itself visible. */
    _setVisible(visible) {
        if (this._stopping || this._visible === visible) return;
        this._visible = visible;
        if (visible) {
            this._observer.open();
            this._tick = setInterval(() => this._render(false), 250);
        } else {
            clearInterval(this._tick);
            this._stopLookup();
            this._observer.close();
            this._detail = false;
            this._signals = null;
            this._render(true);
        }
        clearTimeout(this._hideTimer);
        logger.info(`page ${visible ? 'visible' : 'hidden'}`);
        if (visible) this._render(true);
        this._reportVisible();
    }

    _reportVisible() {
        if (!this._initialized || !this._appStatusService) return; // reported once initialized
        let reports;
        try {
            reports = this._visible
                ? [this.registerActive(), this.registerHmiVisible()]
                : [this.unregisterHmiVisible()];
        } catch (err) {
            reports = [Promise.reject(err)];
        }
        reports.forEach((r) =>
            Promise.resolve(r).catch((err) => logger.warn(`app status report failed: ${err && err.message}`))
        );
    }

    _open(uuid) {
        if (this._stopping || !this.rhmiApplication || !uuid) return Promise.resolve();
        this._setVisible(true);
        return this._pushPage()
            .then(() => {
                this._render(true);
                return this.rhmiApplication.openEntryState(uuid);
            })
            .catch((err) => logger.warn(`openEntryState failed: ${err && err.message}`));
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) return;
        try {
            this._actionById[Number(comp.getId())] = { name, handler };
        } catch (e) {
            /* no id: the component's own events only */
        }
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler) {
        const now = Date.now();
        if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        logger.info(`pressed ${name}`);
        try {
            handler();
        } catch (err) {
            logger.warn(`${name} failed: ${err && err.message}`);
        }
    }

    _stopLookup() {
        if (this._cancelLookup) this._cancelLookup();
        this._cancelLookup = null;
        this._lookupPages = null;
    }
    _render(force) {
        const screen = this._lookupPages
            ? this._lookupPages[0]
            : this._cancelLookup
              ? [
                    'Checking torque names',
                    'Reading local catalog',
                    'Leave controls untouched',
                    'No vehicle commands sent'
                ]
              : this._detail;
        const rows = this._monitor.rows(screen);
        rows.push(
            this._detail ? (this._signals ? 'Vehicle signals' : 'Back to overview') : 'Signal snapshot',
            'Reset sample counts',
            this._lookupPages
                ? this._lookupPages.length > 1
                    ? 'Next result'
                    : 'Back to overview'
                : this._cancelLookup
                  ? 'Cancel lookup'
                  : 'Check steering torque'
        );
        [C.status, C.state, C.wheel, C.gas, C.more, C.reset, C.torque].forEach((id, i) => {
            const comp = this._components[id],
                line = rows[i];
            if (!comp || (!force && this._sent[id] === line)) return;
            this._sent[id] = line;
            Promise.resolve()
                .then(() => comp.setValue(0, 'Text', line, 'Text'))
                .catch(() => {
                    delete this._sent[id];
                });
        });
    }
}
new Crosstown().start().catch((e) => logger.error(e.message));
