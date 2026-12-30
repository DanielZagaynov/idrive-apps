'use strict';
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const sdk = require('oap-sdk/src/someip/someipBuilders');
const { Monitor, Observer, fields } = require('./monitor.js');
const { PedalSources } = require('./pedal_sources.js');
const { QuickCheck, MANUAL_MS } = require('./quick.js');

const pedals = require('./pedals.js');
const logger = logging.getSDKLogger();
const MAIN = 'ST_Crosstown_Main';
const C = {
    status: 'crosstownStatus',
    state: 'crosstownState',
    wheel: 'crosstownWheel',
    gas: 'crosstownGas',
    readings: 'crosstownReadings',
    sources: 'crosstownSources',
    pedals: 'crosstownPedals',
    inputs: 'crosstownInputs',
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
        this._quick = new QuickCheck(this._observer);
        this._mode = 'idle';
        this._wanted = {};
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._sent = {};
        this._pending = {};
        this._ready = false;
        this.on('appStatusProxyReady', () => {
            if (this._stopping) return;
            if (this._ready && this._visible) this._reportVisible();
            else this._reportActive();
        });
        this.on('changeVisibility', (data) => {
            if (data && data.visible === false) this._setVisible(false);
        });
        this.on('initialized', () =>
            Promise.resolve()
                .then(() => this._setupHmi())
                .catch((e) => logger.error(String(e)))
        );
        this.on('entryPointExecute', (uuid) => this._open(uuid));
        this.on('error', (e) => logger.warn(e.message));
        this.on('shutdown', () => {
            if (this._stopping) return;
            this._stopping = true;
            clearTimeout(this._hideTimer);
            this._stopSession();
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
        this._bind(C.readings, () => {
            if (this._readings) {
                this._observer.cancelSnapshot();
                this._readings.shift();
                if (!this._readings.length) this._readings = null;
            } else {
                this._endPedals();
                this._inputs = this._detail = this._signals = this._torque = null;
                this._readings = [
                    ['Reading pedal snapshot', 'Waiting for a reply', 'Leave pedals untouched', 'Read only']
                ];
                this._observer.takeSnapshot((pages) => {
                    if (!this._visible || this._stopping) return;
                    // A focused second button scrolls the top row off ID7.
                    // Bring the cached gas capability onto the first screen.
                    if (pages.length && this._sourceCache) {
                        const mode = this._sourceCache.sources.gas.access || 'field missing';
                        const combined = pages[0][0] + ' / ' + mode;
                        if (combined.length <= 58) pages[0][0] = combined;
                        else pages[1][0] = 'Gas access: ' + mode + ' / ' + pages[1][0].slice(5);
                    }
                    this._readings = pages;
                    this._render(false);
                });
                // The regular tick shows the waiting message only for a slow
                // response. A quick result can go straight to the screen.
                return;
            }
            this._render(false);
        });
        this._bind(C.sources, () => {
            const closing = this._sourceCheck;
            this._endPedals();
            if (!closing) {
                this._inputs = this._detail = this._signals = this._torque = null;
                this._sourceCheck = true;
                if (!this._monitor.canInspectPedals()) {
                    this._pedalPages = [
                        [
                            'Wait for stationary standby',
                            'Speed zero and engine off',
                            'Leave pedals untouched',
                            'Try again when confirmed'
                        ]
                    ];
                } else if (this._sourceCache) {
                    this._pedalPages = [this._sourceCache.page(this._monitor.pedals.brakeDsc)];
                    this._sourceSnapshot = true;
                } else {
                    this._pedalCancel = pedals.scan(new PedalSources(fields), (error, data) => {
                        this._pedalCancel = null;
                        if (!this._sourceCheck || !this._visible || this._stopping) return;
                        if (error || !this._monitor.canInspectPedals()) {
                            this._pedalPages = [
                                [
                                    'Pedal source check stopped',
                                    error || 'Stationary status lost',
                                    'Leave pedals untouched',
                                    'No live signals added'
                                ]
                            ];
                        } else {
                            this._sourceCache = data;
                            this._pedalPages = [data.page(this._monitor.pedals.brakeDsc)];
                            this._sourceSnapshot = true;
                        }
                        this._render(false);
                    });
                }
            }
            this._render(false);
        });
        this._bind(C.pedals, () => {
            if (this._sourceCheck) this._endPedals();
            this._observer.cancelSnapshot();
            this._readings = null;
            if (this._pedalPages) {
                this._pedalPages.shift();
                if (!this._pedalPages.length) this._endPedals();
            } else if (this._pedalCancel) this._endPedals();
            else {
                this._inputs = this._detail = this._signals = this._torque = null;
                if (this._pedalCache) this._pedalPages = this._pedalCache.slice();
                else if (!this._monitor.canInspectPedals()) {
                    this._pedalPages = [
                        [
                            'Wait for stationary standby',
                            'Speed zero and engine off',
                            'No pedal action needed',
                            'Try again when confirmed'
                        ]
                    ];
                } else {
                    this._pedalCancel = pedals.lookup((pages) => {
                        this._pedalCancel = null;
                        if (!this._visible || this._stopping) return;
                        if (pages[0][0].startsWith('Pedal names')) this._pedalCache = pages.slice();
                        this._pedalPages = pages;
                        this._render(false);
                    });
                }
            }
            this._render(false);
        });
        this._bind(C.inputs, () => {
            this._endPedals();
            this._detail = null;
            this._signals = null;
            this._torque = null;
            if (!this._inputs) this._inputs = this._monitor.controls.pages(this._monitor);
            else {
                this._inputs.shift();
                if (!this._inputs.length) this._inputs = null;
            }
            this._render(false);
        });
        this._bind(C.torque, () => {
            this._endPedals();
            this._inputs = null;
            this._detail = null;
            this._signals = null;
            if (this._torque) this._torque = null;
            else
                this._torque = this._monitor.passivePage() || [
                    'Passive steering check',
                    'No torque member observed',
                    'Wheel A: ' + this._monitor.count('angle') + ' / B: ' + this._monitor.count('alternate'),
                    'Angle samples only'
                ];
            this._render(false);
        });
        this._bind(C.more, () => {
            this._endPedals();
            this._inputs = null;
            this._torque = null;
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
            this._endPedals();
            this._inputs = null;
            this._torque = null;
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
                if (foreground) this._reportActive();
                return this.initialized();
            })
            .then(() => {
                this._ready = true;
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
        if (this._stopping) return;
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
        if (!visible) {
            this._stopSession();
            this._sent = {};
            this._wanted = {};
        }
        clearTimeout(this._hideTimer);
        logger.info(`page ${visible ? 'visible' : 'hidden'}`);
        if (visible) this._render(true);
        this._reportVisible();
    }

    _reportVisible() {
        if (!this._ready || this._stopping) return; // reported once initialized
        if (this._visible) this._reportActive();
        const method = this._visible ? 'registerHmiVisible' : 'unregisterHmiVisible';
        if (typeof this[method] === 'function')
            Promise.resolve()
                .then(() => this[method]())
                .catch((e) => logger.warn(String(e)));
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
        if (!this._visible || this._stopping) return;
        const now = Date.now();
        if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        logger.info(`pressed ${name}`);
        try {
            if (this._mode !== 'manual') {
                if (
                    this._mode === 'quick' ||
                    name === C.reset ||
                    (this._mode === 'result' && name === C.readings)
                ) {
                    this._stopSession();
                    return this._render(false);
                }
                if (name === C.readings) return this._startQuick();
                this._startManual();
                if (name === C.sources) return;
            }
            handler();
        } catch (err) {
            this._stopSession();
            this._render(false);
            logger.warn(`${name} failed: ${err && err.message}`);
        }
    }

    _stopSession() {
        clearInterval(this._tick);
        clearTimeout(this._sessionLimit);
        this._tick = this._sessionLimit = null;
        this._quick.stop();
        this._endPedals();
        this._observer.close();
        this._mode = 'idle';
        this._result = this._torque = this._detail = this._signals = this._inputs = null;
        this._wanted = {};
    }
    _startManual() {
        this._stopSession();
        this._mode = 'manual';
        this._sessionLimit = setTimeout(() => {
            this._stopSession();
            this._render(false);
        }, MANUAL_MS);
        this._observer.open();
        this._tick = setInterval(() => this._render(false), 500);
        this._render(false);
    }
    _startQuick() {
        this._stopSession();
        this._mode = 'quick';
        this._render(false);
        this._quick.start((rows) => {
            if (!this._visible || this._stopping || this._mode !== 'quick') return;
            // Only the four frozen strings survive. No repeated reads.
            this._mode = 'result';
            this._result = rows;
            const dismiss = () => {
                this._stopSession();
                this._render(false);
            };
            this._observer.onConflict = dismiss;
            this._sessionLimit = setTimeout(dismiss, 30000);
            this._render(false);
        });
    }
    _endPedals() {
        this._observer.cancelSnapshot();
        this._sourceSnapshot = false;
        this._sourceCheck = false;
        this._readings = null;
        if (this._pedalCancel) this._pedalCancel();
        this._pedalCancel = null;
        this._pedalPages = null;
    }
    _render(force) {
        if (!this._visible || this._stopping) return;
        if (this._mode !== 'manual') {
            const checking = this._mode === 'quick';
            const summary =
                this._result ||
                (checking
                    ? [
                          'Quick pedal check',
                          'Waiting for parked readings',
                          'Leave pedals untouched',
                          'Stops within 7 seconds'
                      ]
                    : [
                          'Crosstown Inputs 0.2.0 / polling off',
                          'Use Park and set parking brake',
                          'Keep engine and drive-ready off',
                          'Leave pedals untouched'
                      ]);
            const rows = summary.concat([
                'Signal snapshot',
                'Clear result',
                'Check steering torque',
                'Wheel and pedals',
                'Find pedal signals',
                checking ? 'Cancel check' : this._result ? 'Clear result - polling off' : 'Quick pedal check',
                checking ? 'Cancel check' : 'Start diagnostics (30 s)'
            ]);
            return this._writeRows(rows, force);
        }
        if (this._readings && (!this._readings.length || !this._monitor.canInspectPedals())) {
            this._observer.cancelSnapshot();
            this._readings = [
                [
                    'Pedal readings unavailable',
                    'Check Park and standby',
                    'Leave pedals untouched',
                    'Return to overview to retry'
                ]
            ];
        }
        if ((this._pedalCancel || this._sourceSnapshot) && !this._monitor.canInspectPedals()) {
            const wasSourceCheck = this._sourceCheck;
            this._endPedals();
            this._sourceCheck = wasSourceCheck;
            this._pedalPages = [
                [
                    'Pedal search stopped',
                    'Stationary status lost',
                    'Leave pedals untouched',
                    'No live signals added'
                ]
            ];
        }
        const screen = this._pedalCancel
            ? [
                  this._sourceCheck ? 'Checking pedal sources' : 'Checking pedal names',
                  'Reading local metadata',
                  'Leave pedals untouched',
                  'Read only'
              ]
            : this._readings
              ? this._readings[0]
              : this._pedalPages && this._pedalPages[0];
        const rows = this._monitor.rows(
            screen ? screen : this._inputs ? this._inputs[0] : this._torque || this._detail
        );
        if (rows[3] === 'No game or cluster output') {
            // A changing process ID distinguishes a relaunch from a hidden screen.
            rows[3] = 'Inputs 0.2.0  |  Session ' + process.pid;
        }
        rows.push(
            this._detail ? (this._signals ? 'Vehicle signals' : 'Back to overview') : 'Signal snapshot',
            'Reset sample counts',
            this._torque ? 'Back to overview' : 'Check steering torque',
            this._inputs
                ? this._inputs.length > 1
                    ? this._inputs[0][0].startsWith('Right roller')
                        ? 'Pedal details'
                        : 'Next signal'
                    : 'Back to overview'
                : 'Wheel and pedals',
            this._sourceCheck
                ? 'Find pedal signals'
                : this._pedalCancel
                  ? 'Cancel search'
                  : this._pedalPages
                    ? this._pedalPages.length > 1
                        ? 'Next pedal signal'
                        : 'Back to overview'
                    : 'Find pedal signals',
            this._readings
                ? this._readings.length > 1
                    ? 'More pedal data'
                    : 'Back to overview'
                : 'Pedal readings',
            this._sourceCheck ? (this._pedalCancel ? 'Cancel search' : 'Back to overview') : 'Check pedal sources'
        );
        this._writeRows(rows, force);
    }
    _writeRows(rows, force) {
        [
            C.status,
            C.state,
            C.wheel,
            C.gas,
            C.more,
            C.reset,
            C.torque,
            C.inputs,
            C.pedals,
            C.readings,
            C.sources
        ].forEach((id, i) => {
            const comp = this._components[id],
                line = rows[i];
            this._wanted[id] = line;
            if (force) delete this._sent[id];
            if (!comp || this._pending[id] || this._sent[id] === line) return;
            this._pending[id] = true;
            this._sent[id] = line;
            Promise.resolve()
                .then(() => {
                    if (this._visible && !this._stopping) return comp.setValue(0, 'Text', line, 'Text');
                    delete this._sent[id];
                })
                .catch(() => {
                    delete this._sent[id];
                })
                .then(() => {
                    delete this._pending[id];
                    if (this._visible && !this._stopping && this._wanted[id] !== line) this._render(false);
                });
        });
    }
}
new Crosstown().start().catch((e) => logger.error(e.message));
