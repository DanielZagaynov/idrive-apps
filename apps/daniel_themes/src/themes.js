'use strict';
/**
 * Themes: draws a theme over the whole instrument cluster (iDrive 7) with
 * live needles and readouts: speed, rpm and gear from the car
 * (src/car.js), drawn through cluster-render (src/cluster.js). Starts with
 * the head unit (mguAppStartType autostart); its tile opens one page to
 * browse sample previews, apply a theme, and choose the gauge style.
 *
 * The rule that keeps it safe: the theme is on the cluster only while the
 * car's speed is known and fresh (read within 2.5 s). Without it (no
 * signal, the car's interface gone, the renderer restarting) it is taken
 * off and BMW's own gauges show again.
 *
 * Runs on the head unit's Node 8: no syntax newer than Node 8 (no ?. ??),
 * requires only './<module>', the oap-sdk names in mgu-app.json "sdk" and
 * Node builtins. Screen names are in tools/gen_rhmi.js (tools/check.js).
 */
const fs = require('fs');
const path = require('path');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const someipBuilders = require('oap-sdk/src/someip/someipBuilders');
const { ClusterRender } = require('./cluster_render_client.js');
const { ClusterTheme, findAssets } = require('./cluster.js');
const { LABELS, savedMode, nextMode } = require('./gauges.js');
const { Gallery, NativePreview, wrap } = require('./gallery.js');
const { Car } = require('./car.js');
const { Wheel, layout, warm, warmList, cool } = require('./picker.js');

const logger = logging.getSDKLogger();

const APP_ID = 'daniel_themes';
const MAIN = 'ST_Themes_Main';
// Keep the native ID7 component table compatible with 0.4.3. The extra
// wheel switch lives in the rendered gallery, independent of the SDK page.
const C = { status: 'themesStatus', toggle: 'themesToggle', glow: 'themesGlow', theme: 'themesTheme',
    preview:'themesPreview', previous:'themesPrevious', next:'themesNext', apply:'themesApply' };
const BUTTON_CELL = 'Text';            // iDrive 7's LT_Button_1Row (the app is iDrive 7 only)
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 400;
const GATE_MS = 250;                    // how often the show rule is looked at
const RENDERER_MISSING_MS = 15000;      // no answer from cluster-render this long: say it is not installed
const CLUSTER_AFTER_MS = 20000;         // the theme starts by then even if the page setup never finishes
const PUSH_MS = 950;                    // one bounded attempt to send the native rows
const HIDE_SETTLE_MS = 300;            // a page hidden this long (not shown again meanwhile) counts as gone

// A single unanswered SDK request must not prevent a later tile press.
function bounded(name, call, ms) {
    let timer;
    const timeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(name + ' timed out')), ms);
    });
    return Promise.race([Promise.resolve().then(call), timeout])
        .then(v => { clearTimeout(timer); return v; }, e => { clearTimeout(timer); throw e; });
}

/* Where the app keeps its files: next to its installed package on the car;
 * THEMES_DATA / THEMES_ASSETS for tools/sim.js. */
const DATA_DIR = process.env.THEMES_DATA || path.join(__dirname, '..', '..', 'data');
const SETTINGS = path.join(DATA_DIR, 'settings.json');
const ASSET_DIRS = process.env.THEMES_ASSETS ? [process.env.THEMES_ASSETS]
    : [path.join(__dirname, '..', 'assets'), path.join(__dirname, '..', 'package', 'assets')];

function isTrue(raw) {
    return raw === true || raw === 'true' || raw === 1 || raw === '1';
}

function readSettings() {
    try {
        const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
        return { enabled: s.enabled !== false, gaugeMode: savedMode(s), wheelMenu: s.wheelMenu === true, songs: s.songs === true,
            theme: typeof s.theme === 'string' ? s.theme : 'christmas' };
    } catch (e) {
        return { enabled: true, gaugeMode: 'both', wheelMenu: false, songs: false, theme: 'christmas' };
    }
}

/* MainApp starts apps with --expose-gc: the pictures' decoding leaves
 * megabytes of garbage that would otherwise count against the app's memory
 * limit until V8 gets round to it. */
function freeMemory() {
    let gc = typeof global.gc === 'function' ? global.gc : null;
    if (!gc) {
        /* The car's runner gives the app a copy of the globals, which may
         * leave gc out: take it from the main context. */
        try { gc = require('vm').runInThisContext('typeof gc === "function" ? gc : null'); } catch (e) { gc = null; }
    }
    if (gc) {
        try { gc(); } catch (e) { /* not exposed */ }
    }
}

function memory() {
    const m = process.memoryUsage();
    return `rss ${Math.round(m.rss / 1048576)} MiB, heap ${Math.round(m.heapUsed / 1048576)} MiB, buffers ${Math.round(m.external / 1048576)} MiB`;
}

function writeSettings(s) {
    try {
        fs.mkdirSync(DATA_DIR);
    } catch (e) { /* there already */ }
    try {
        // Keep the legacy switch accurate for a rollback to older versions.
        fs.writeFileSync(SETTINGS, JSON.stringify(Object.assign({}, s, { glow: s.gaugeMode !== 'needle' })));
    } catch (e) {
        logger.warn(`settings not saved: ${e.message}`);
    }
}

class Themes extends OnlineApp {
    constructor() {
        super();
        this._main = null;
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._stopping = null;
        this._settings = readSettings();
        this._theme = null;
        this._loading = null;              // a theme still reading its files
        this._car = null;
        this._loadError = '';
        this._renderer = 'connecting';
        this._target = '';
        this._bornAt = Date.now();
        this._statusText = '';
        this._themes = [];
        this._index = 0;
        this._pageVisible = false;
        this._wheel = new Wheel();
        this._pickerUntil = 0;
        this._pickerOrigin = null;
        this._driveIndex = null;
        this._music = null;
        this._songMode = null;
        this._visible = false;
        this._pagePushed = false;          // the HMI has the page's rows
        this._pageReady = false;
        this._pendingEntry = null;
        this._openRequest = 0;
        this._hideTimer = null;

        /* MainApp stops an app that does not report itself active once its
         * status channel is up (idrive7-apps kit/runtime/mgu.js). */
        this.on('appStatusProxyReady', () => {
            if (this._visible && this._pageReady) this._reportVisible();
            else this._reportActive();
        });
        this.on('changeVisibility', (data) => {
            if (!data) return;
            if (data.visible === false) this._setVisible(false);
            else if (isTrue(data.visible) && !this._visible &&
                (!data.reason || FOREGROUND_REASONS.indexOf(data.reason) >= 0)) this._open(this._entryUuid);
        });
        /* The page and the tile first: until the entry point is ENABLED and
         * MainApp told the app is initialized, the HMI shows "Loading app".
         * The theme (seconds of the car's CPU and most of the app's memory)
         * starts once that is done, or after CLUSTER_AFTER_MS if it never is;
         * 0.1.6 started it after 4 s whatever the page was doing, and the app
         * never got its entry point registered on the car. */
        this.on('initialized', () => {
            this._loadThemeList();
            let started = false;
            const startCluster = () => { if (!started && !this._stopping) { started = true; this._startCluster(); } };
            this._booted = true;
            Promise.resolve().then(() => this._setupHmi())
                .catch((err) => {
                    logger.warn(`themes HMI setup failed: ${err && err.message}`);
                    // A faulty page must not prevent the autostart app from
                    // acknowledging MainApp or starting its independent panel.
                    return this._notifyReady();
                })
                .then(() => setTimeout(startCluster, this._visible ? 350 : 0));
            setTimeout(startCluster, CLUSTER_AFTER_MS);
        });
        this.on('shutdown', (reason) => this._stop(reason));
        this.on('error', (err) => logger.warn(`OnlineApp error: ${err && err.message}`));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
    }

    /* ---- the cluster ---- */

    /* The theme list (small): the page's buttons need it before the theme starts. */
    _loadThemeList() {
        try {
            this._assets = findAssets(ASSET_DIRS);
            this._themes = JSON.parse(fs.readFileSync(path.join(this._assets, 'themes.json'), 'utf8')).themes || [];
        } catch (e) {
            this._loadError = e.message;
            logger.error(`no themes: ${e.message}`);
        }
        if (this._themes.length && !this._themes.some((t) => t.id === this._settings.theme)) this._settings.theme = this._themes[0].id;
        this._index = Math.max(0, this._themes.findIndex((t) => t.id === this._settings.theme));
    }

    _startCluster() {
        logger.info(`${APP_ID} starting, theme ${this._settings.theme} ${this._settings.enabled ? 'on' : 'off'}`);
        this._car = new Car(someipBuilders, logger);
        /* each reading goes to the needles as it comes, not on the next gate */
        this._car.on('change', () => this._feed());
        this._car.on('wheel', (key, value) => this._wheelInput(key, value));
        this._car.start();
        this._gate = setInterval(() => this._applyGate(), GATE_MS);
        this._startTheme();
    }

    /* Puts the picked theme's layers on cluster-render (hidden until the show
     * rule says so). Loads one picture per turn of the event loop; a theme
     * picked meanwhile replaces the one still loading. */
    _startTheme() {
        if (!this._assets) return;
        this._loadError = '';
        if (this._loading) this._loading.stop();
        const id = this._settings.theme;
        const theme = this._loading = new ClusterTheme(ClusterRender, {
            app: APP_ID, assets: this._assets, theme: id, logger, socket: process.env.CLUSTER_RENDER_SOCKET
        });
        const t0 = Date.now();
        this._render();
        theme.loadAsync()
            .then(() => {
                if (theme !== this._loading || this._stopping) return;
                theme.setGaugeMode(this._settings.gaugeMode);
                theme.on('renderer', (s) => {
                    if (theme !== this._theme) return;
                    this._renderer = s;
                    if (s === 'ready') this._loadError = '';
                    else this._leavePicker();
                    this._render();
                });
                theme.on('pickerUnavailable', () => {
                    if (theme !== this._theme) return;
                    theme.noPicker = true;
                    this._leavePicker();
                });
                theme.on('failure', (why) => {
                    if (theme !== this._theme) return;
                    this._loadError = why;
                    this._leavePicker();
                    this._render(true);
                });
                theme.on('target', (state) => {
                    if (theme !== this._theme) return;
                    this._target = state;
                    if (state !== 'shown') this._leavePicker();
                    this._render();
                });
                this._theme = theme;
                theme.start();
                this._loading = null;
                freeMemory();
                logger.info(`theme ${id} on cluster-render after ${Date.now() - t0} ms, ${memory()}`);
                this._applyGate();
            })
            .catch((e) => {
                if (theme !== this._loading) return;   // replaced or stopped: not an error
                this._loading = null;
                theme.stop();
                this._loadError = e.message;
                this._theme = null;
                freeMemory();
                logger.error(`theme ${id} not started: ${e.message}`);
                this._render(true);
            });
    }

    /* Another theme: the old one's layers go, the new one's come (shown by the next gate). */
    _pickTheme(id) {
        if (id === this._settings.theme && !this._loadError && (this._theme || this._loading)) return;
        this._leavePicker();
        this._settings.theme = id;
        logger.info(`theme ${id} picked`);
        if (this._theme) this._theme.stop();
        this._theme = null;
        this._renderer = 'connecting';
        this._target = '';
        if (this._car) this._startTheme();
        this._applyGate();
        this._render(true);
    }

    /* The one place that decides whether the theme is on the cluster. */
    _shouldShow() {
        return !!(this._theme && !this._loadError && this._settings.enabled && this._car && this._car.fresh('speedKmh'));
    }

    _applyGate() {
        if (this._music) this._music.tick(Date.now());
        if (!this._theme) return;
        this._feed();
        this._theme.show(this._shouldShow());
        const now = Date.now();
        if (this._pickerUntil && now >= this._pickerUntil) this._dismissPicker(true);
        const held = this._wheel.active;
        const wanted = this._settings.wheelMenu && this._canPick() && this._car.wheelReady;
        // X_WHEEL works on a hidden renderer connection. Never request a
        // shown layer, iDrive knob grab or touch area for background use.
        if (wanted && !this._pageVisible && !this._gallery) this._ensureGallery();
        const gallery = this._gallery;
        if (wanted && gallery && !gallery.connected && !this._pageVisible && gallery.open) {
            try { gallery.open(); }
            catch (err) { logger.warn('Wheel connection: ' + err.message); }
        }
        const route = wanted && gallery;
        this._wheel.tick(route ? gallery.gpu : null, now);
        if (!this._visible) {
            if (this._wheel.active && layout(this._theme.data) === 'park' && !this._listCached) {
                this._listCached = true;
                warmList(this._assets,this._themes,e => { if (e) logger.warn('List cache: ' + e.message); });
            } else if ((!wanted || layout(this._theme.data) !== 'park') && this._listCached) {
                this._listCached = false;
                cool();
            }
        }
        if (held && !this._wheel.active && (this._pickerOrigin !== null || this._driveIndex !== null || this._songMode)) this._dismissPicker(true);
        const status = this._wheelStatus();
        if (this._lastWheelStatus !== status) {
            this._lastWheelStatus = status;
            logger.info('Wheel menu: ' + status);
            if (gallery && gallery.shown) gallery.paint();
            else this._statusText = null;
        }
        this._render();
    }

    _canPick() {
        const t = this._theme, g = this._gallery;
        const mode = t && layout(t.data);
        return !!(mode && ((mode === 'park' && this._visible && this._pageVisible) || this._settings.wheelMenu) &&
            !this._stopping && this._shouldShow() &&
            t.shown && !t.blocked && !t.noPicker && this._target === 'shown' && this._renderer === 'ready' &&
            !(g && g.shown && g.covered));
    }

    _wheelStatus() {
        const t = this._theme, g = this._gallery;
        if (!this._settings.wheelMenu) return 'wheelDisabled';
        if (!this._settings.enabled) return 'wheelOff';
        if (!t || !t.data || !this._car || !this._car.fresh('speedKmh')) return 'wheelWait';
        if (t.data.stage === undefined) return 'wheelGear';
        if (!layout(t.data)) return 'wheelPosition';
        if (t.noPicker) return 'wheelList';
        const info = g && g.gpu && g.gpu.ready && g.gpu.info;
        if (!info || (!info.wheelRenderer && !info.wheel)) return 'wheelRenderer';
        if (!info.wheel) return 'wheelGate';
        if (!this._car.wheelReady) return 'wheelSignals';
        if (this._wheel.failed === info) return 'wheelNoHold';
        if (!this._wheel.active) return 'wheelWait';
        return 'wheel';
    }

    _showPicker() {
        if (!this._canPick() || layout(this._theme.data) !== 'park') return;
        try {
            if (this._theme.showPicker(this._themes, this._index, this._settings.theme)) {
                this._pickerUntil = Date.now() + 9000;
                return;
            }
        } catch (err) { logger.warn('Theme list: ' + err.message); }
        this._theme.noPicker = true;
        this._leavePicker();
    }

    // A Drive selection is local to the wheel. It never scrolls the centre
    // display, takes over another app or commits a theme on a detent.
    _driveInput(event) {
        if (!this._themes.length) return;
        const open = this._driveIndex !== null;
        if (event === 'menu' && open) { this._dismissPicker(true); return; }
        if (event === 'press') {
            if (!open) return;
            this._index = this._driveIndex;
            this._action('apply');
            return;
        }
        if (!open) this._driveIndex = Math.max(0, this._themes.findIndex(t => t.id === this._settings.theme));
        if (typeof event === 'number') this._driveIndex = wrap(this._driveIndex + event, this._themes.length);
        try {
            if (this._theme.showDrivePicker(this._themes, this._driveIndex, this._settings.theme)) {
                this._pickerUntil = Date.now() + 4500;
                return;
            }
        } catch (err) { logger.warn('Wheel row: ' + err.message); }
        this._theme.noPicker = true;
        this._leavePicker();
    }

    _musicParked() {
        const g = this._gallery;
        return !!(this._settings.wheelMenu && this._visible && this._pageVisible && g && g.shown && g.musicOpen &&
            this._wheel.active && this._canPick() && layout(this._theme.data) === 'park');
    }

    _musicLive() {
        return !!(this._songMode && this._settings.songs && this._settings.wheelMenu &&
            Date.now() < this._pickerUntil && this._canPick() && this._wheel.active &&
            this._wheel.gpu && this._wheel.gpu.wheelConfirmed(Date.now()) &&
            this._songMode === layout(this._theme.data));
    }

    _musicAction(action) {
        this._dismissPicker(true);
        if (action === 'musicOff' || action === 'musicCancel') {
            if (this._music) this._music.stop();
            if (action === 'musicOff') this._settings.songs = false;
        } else if (this._musicParked()) {
            if (action === 'musicPair') {
                if (!this._music) {
                    const MusicLink = require('./music.js').MusicLink;
                    this._music = new MusicLink(this._assets, {
                        parked: () => this._musicParked(),
                        live: () => this._musicLive(),
                        disable: () => {
                            this._settings.songs = false;
                            writeSettings(this._settings);
                        },
                        frame: pixels => this._musicLive() && this._theme.showMusic(pixels),
                        changed: () => {
                            if (this._music.state !== 'ready' && this._songMode) this._dismissPicker(true);
                            if (this._gallery && this._gallery.shown) this._gallery.paint();
                        }
                    });
                }
                if (!this._music.server) {
                    try { this._music.open(); }
                    catch (e) { this._music.stop('error'); }
                }
            } else if (action === 'musicOn' && this._music && this._music.state === 'ready') this._settings.songs = true;
        }
        writeSettings(this._settings);
        if (this._gallery && this._gallery.shown) this._gallery.paint();
    }

    _songInput(event) {
        const m = this._music;
        if (event === 'press') {
            if (m && m.click()) this._pickerUntil = Date.now() + 4500;
            return;
        }
        if (typeof event !== 'number') return;
        const fresh = !this._songMode;
        this._songMode = layout(this._theme.data);
        this._pickerUntil = Date.now() + (this._songMode === 'park' ? 9000 : 4500);
        const linked = m && m.roll(event, fresh);
        if (!fresh && linked) return;
        try {
            const banner = require('./music.js').message(this._assets, linked ? 'waiting' : 'connect');
            if (this._theme.showMusic(banner)) return;
        } catch (e) { logger.warn('Music display unavailable'); }
        this._dismissPicker(true);
    }

    _dismissPicker(cancel) {
        if (this._songMode && this._music) this._music.closeRow();
        this._songMode = null;
        this._pickerUntil = 0;
        this._driveIndex = null;
        if (this._theme) this._theme.closePicker();
        const origin = this._pickerOrigin;
        this._pickerOrigin = null;
        if (cancel && origin !== null && origin !== this._index) {
            this._index = origin;
            this._render(true);
        }
    }

    _leavePicker() {
        this._wheel.release();
        this._dismissPicker(true);
    }

    _wheelInput(key, value) {
        const event = this._wheel.input(key, value, Date.now());
        if (!event || !this._settings.wheelMenu || !this._canPick()) return;
        if (this._pickerUntil && Date.now() >= this._pickerUntil) this._dismissPicker(true);
        // List always selects themes. A bare turn can instead open the
        // companion, and a click only confirms a rendered selection.
        if (this._songMode && event === 'menu') this._dismissPicker(true);
        else if (this._songMode || (typeof event === 'number' && this._settings.songs && !this._pickerUntil)) {
            this._songInput(event);
            return;
        }
        if (layout(this._theme.data) === 'drive') { this._driveInput(event); return; }
        if (this._gallery && this._gallery.help) this._gallery.help = false;
        if (!this._pickerUntil && event !== 'press' && !this._pageVisible) {
            this._index = Math.max(0,this._themes.findIndex(t => t.id === this._settings.theme));
        }
        if (event === 'menu') {
            if (this._pickerUntil) this._dismissPicker(true);
            else {
                this._pickerOrigin = this._index;
                this._showPicker();
            }
        } else if (!this._pickerUntil && typeof event === 'number') {
            this._pickerOrigin = this._index;
            this._action('browse', event);
        } else if (this._pickerUntil && Date.now() < this._pickerUntil) {
            if (event === 'press') this._action('apply');
            else this._action('browse', event);
        }
    }

    /* The car's newest values to the theme (cheap: it draws on its own tick). */
    _feed() {
        if (!this._theme || !this._car) return;
        const car = this._car, d = car.data();
        // a value not fresh is not drawn as if it were: no rpm needle, no text
        this._theme.update({
            speedKmh: d.speedKmh,
            rpm: car.fresh('rpm') ? d.rpm : undefined,
            gear: car.fresh('gear') ? d.gear : undefined,
            stage: car.fresh('stage') ? d.stage : undefined,
            program: car.fresh('program') ? d.program : undefined,
            fuelL: d.fuelL,             // slow, and not a safety matter: the last value stands
            rangeKm: d.rangeKm,
            oilC: typeof d.oilC === 'number' ? d.oilC : d.coolantC   // the oil's, else the coolant's
        });
        if ((this._wheel.gpu || this._pickerUntil) && !this._canPick()) this._leavePicker();
        else if (this._pickerUntil && (this._songMode || this._theme.pickerKind) !== layout(this._theme.data)) this._dismissPicker(true);
        if (this._gallery && this._gallery.musicOpen && layout(this._theme.data) !== 'park') {
            this._gallery.musicOpen = false;
            this._gallery.paint();
        }
    }

    _status() {
        if (this._loadError) return `Theme could not load: ${this._loadError}`;
        if (!this._settings.enabled) return 'Off: BMW gauges on the cluster';
        if (this._loading && !this._theme) return 'Loading the theme';
        if (this._renderer !== 'ready') {
            return Date.now() - this._bornAt > RENDERER_MISSING_MS && this._renderer === 'connecting'
                ? 'Waiting for Cluster renderer (install it from the Store: robertnisipeanu/idrive-apps)'
                : 'Connecting to the cluster renderer';
        }
        if (!this._car.fresh('speedKmh')) return 'Hidden: no speed from the car yet';
        if (this._target === 'shown') {
            if (this._settings.wheelMenu && this._visible && this._theme && layout(this._theme.data) && this._gallery && !this._gallery.shown &&
                this._wheelStatus() === 'wheelRenderer')
                return 'On the cluster    Wheel needs GPU renderer 2.1.20+ and Controller gate 1.3.0+';
            return 'On the cluster';
        }
        if (this._target === 'parked' || this._target === 'locked') return `Waiting: the cluster is busy (${this._target})`;
        return 'Starting on the cluster';
    }

    /* ---- the page ---- */

    _galleryState() {
        let status = 'waiting';
        if (this._loadError) status = 'failed';
        else if (!this._settings.enabled) status = 'stock';
        else if (this._loading) status = 'loading';
        else if (this._renderer === 'ready' && this._shouldShow() && this._target === 'shown') status = 'live';
        return { themes:this._themes, index:this._index, active:this._settings.theme, status,
            enabled:this._settings.enabled, gaugeMode:this._settings.gaugeMode, wheelMenu:this._settings.wheelMenu,
            wheelStatus:this._wheelStatus(), songs:this._settings.songs,
            music:this._music ? this._music.state : 'off', pin:this._music ? this._music.pin : '',
            parked:!!(this._shouldShow() && layout(this._theme.data) === 'park') };
    }

    _action(action, step) {
        if (this._stopping) return;
        if (action && action.indexOf('music') === 0) { this._musicAction(action); return; }
        if (action === 'browse') {
            if (!this._themes.length) return;
            this._index = wrap(this._index + step, this._themes.length);
            this._showPicker();
            this._render(true, step);
            return;
        }
        this._dismissPicker(action === 'wheelMenu');
        if (action === 'apply') {
            const t = this._themes[this._index];
            if (!t) return;
            this._settings.enabled = true;
            this._pickTheme(t.id);
        } else if (action === 'toggle') {
            this._settings.enabled = !this._settings.enabled;
        } else if (action === 'wheelMenu') {
            this._settings.wheelMenu = !this._settings.wheelMenu;
            if (!this._settings.wheelMenu) {
                this._wheel.release();
                if (this._music) this._music.stop();
            }
            else this._wheel.failed = null;
        } else if (action === 'glow') {
            // Keep the existing native component ID so a cached ID7 page still works.
            this._settings.gaugeMode = nextMode(this._settings.gaugeMode);
            if (this._theme) this._theme.setGaugeMode(this._settings.gaugeMode);
        } else return;
        writeSettings(this._settings);
        this._applyGate();
        this._render(true);
    }

    _notifyReady() {
        if (!this._initNotice) {
            this._initNotice = bounded('initialized', () => this.initialized(), 850)
                .catch(e => logger.warn('MainApp initialization: ' + e.message));
        }
        return this._initNotice;
    }

    // An autostart can have the instrument panel but no HMI objects yet.
    // Recheck on a foreground request without starting the cluster twice.
    _screen() {
        try { return this.rhmiApplication && this.rhmiApplication.getByName(MAIN); }
        catch (e) { return null; } // SDK still constructing the HMI
    }

    _waitForScreen() {
        if (!this._booted || this._main || this._screenTimer || this._stopping) return;
        let attempts = 0;
        const check = () => {
            this._screenTimer = null;
            if (this._stopping || this._main) return;
            if (this._screen()) {
                Promise.resolve().then(() => this._setupHmi())
                    .catch(err => logger.warn('Late HMI: ' + err.message));
            } else if (++attempts < 40) this._screenTimer = setTimeout(check, 250);
            else logger.warn('Waiting for an iDrive page on next tap');
        };
        this._screenTimer = setTimeout(check, 80);
    }

    _setupHmi() {
        if (this._stopping || this._main) return Promise.resolve();
        this._main = this._screen();
        if (!this._main) {
            if (this._startedForeground() && !this._pendingEntry) this._pendingEntry = true;
            this._waitForScreen();
            return this._notifyReady();
        }
        clearTimeout(this._screenTimer);
        const rhmi = this.rhmiApplication;
        Object.keys(C).forEach((key) => {
            const name = C[key];
            // During an update the SDK can expose a previous UI description,
            // or throw on individual controls before the row table arrives.
            try { this._components[name] = rhmi.getByName(name); }
            catch (e) { logger.warn(name + ' unavailable: ' + e.message); }
        });
        this._bind('previous', () => this._action('browse', -1));
        this._bind('next', () => this._action('browse', 1));
        ['apply', 'toggle', 'glow'].forEach((action) => this._bind(action, () => this._action(action)));
        if (this._assets && this._themes.length) {
            if (this._components[C.preview]) this._preview = new NativePreview(rhmi,this._components[C.preview],this._assets,logger);
            this._ensureGallery();
        }
        rhmi.on('userEvent', (ev) => {
            const entry = ev && this._actionById[Number(ev.sourceId)];
            if (!entry) return;
            if (ev.eventType === 'ACTION') this._press(entry.name, entry.handler);
            if (ev.eventType === 'FOCUS' && isTrue((ev.parameterMap || {})[0])) entry.focus();
        });
        rhmi.on('restoreHmi', () => {
            this._pagePushed = false;
            this._pushing = null;
            if (this._preview) this._preview.id = null;
            this._pushPage().then(() => this._render(true));
        });
        const page = visible => {
            clearTimeout(this._hideTimer);
            this._pageVisible = visible;
            if (this._pageVisible) {
                clearTimeout(this._openTimer);
                this._openingPage = false;
                this._setVisible(true);
                this._render(true);
                this._prepareGallery();
            } else {
                this._exitGallery();
                if (this._gallery) this._gallery.show(false);
                this._hideTimer = setTimeout(() => this._setVisible(false), HIDE_SETTLE_MS);
            }
        };
        this._main.on('visible', ev => page(isTrue(ev && ev.visible)));
        rhmi.on('applicationStackChanged', stack => {
            if (!stack || typeof stack !== 'object') return;
            if (!Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP')) {
                // A transition can briefly have no states while opening.
                if (!this._openingPage) this._setVisible(false);
                return;
            }
            const root = stack.ROOT_APP;
            if (Array.isArray(root) && this._main.getId && root.some(id => Number(id) === Number(this._main.getId()))) {
                if (!this._pageVisible || this._openingPage) page(true);
            } else this._setVisible(true);
        });

        const foreground = this._startedForeground();
        return this._pushPage()
            .then(() => this._pagePushed ? undefined : this._pushPage())
            .then(() => this._registerEntryPoint())
            .catch(e => logger.warn('Tile registration: ' + e.message))
            .then(() => {
                if (foreground || this._pendingEntry) this._reportActive();
                return this._notifyReady();
            })
            .then(() => {
                if (this._stopping) return;
                this._pageReady = true;
                if (this._visible) this._reportVisible();
                // Some cold launches report only a start reason, or execute
                // the entry before mapEntryState. Preserve either request.
                const last = this._pendingEntry || (this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid());
                this._pendingEntry = null;
                const entry = last || (foreground && !this._pageVisible && (this._entryUuid || true));
                if (entry) this._open(entry);
                else this._render(true);
            });
    }

    _ensureGallery() {
        if (this._gallery || !this._assets || !this._themes.length || this._stopping) return;
        try {
            const g = this._gallery = new Gallery(this._assets,logger,() => this._galleryState(),
                (action,step) => this._action(action,step), () => this._render(true));
            g.gpu.on('state', s => {
                if (g.shown && (!s.onScreen || !s.front)) this._leavePicker();
            });
            ['close','closed','renderer-error'].forEach(e => g.gpu.on(e, () => this._leavePicker()));
        } catch (e) { logger.warn('Native controls only: ' + e.message); }
    }

    _exitGallery() {
        if (this._settings.wheelMenu && this._canPick()) this._dismissPicker(true);
        else this._leavePicker();
    }

    _prepareGallery() {
        if (!this._assets || !this._themes.length || !this._gallery || !this._pageVisible) return;
        if (this._preparing) {
            if (this._gallery.connected) this._gallery.show(true);
            return;
        }
        // The HMI page must be usable before preview decompression, vehicle
        // signals or a renderer connection can take up the event loop.
        this._preparing = true;
        const open = () => {
            if (!this._visible || !this._pageVisible || this._stopping) return;
            try { this._gallery.open(); this._gallery.show(true); }
            catch (e) { logger.warn('Native gallery only: ' + e.message); }
        };
        this._galleryTimer = setTimeout(open, 950);
        warm(this._assets, this._themes, err => {
            clearTimeout(this._galleryTimer);
            if (err) logger.warn('Preview cache: ' + err.message);
            open();
        });
    }

    /* Gives the HMI the page's rows, as the Store and Maps on cluster do
     * before their tile is enabled: a page opened without them is black.
     * Never holds up the tile for longer than PUSH_MS; a push that failed is
     * made again when the page opens. */
    _pushPage() {
        if (this._pagePushed) return Promise.resolve();
        if (this._pushing) return this._pushing;
        let timer;
        const push = Promise.resolve()
            .then(() => this._main.updateResources())
            .then(() => { this._pagePushed = true; logger.info('page rows pushed'); })
            .catch((err) => logger.warn(`page rows not pushed: ${err && err.message}`));
        const limit = new Promise((resolve) => { timer = setTimeout(resolve, PUSH_MS); });
        const pending = this._pushing = Promise.race([push, limit]).then(() => {
            clearTimeout(timer);
            if (this._pushing === pending) this._pushing = null;
        });
        return pending;
    }

    _startedForeground() {
        let data;
        try { data = this.getVisibilityData && this.getVisibilityData(); }
        catch (e) { logger.warn('No visibility data yet'); }
        const reason = (data && data.reason) || this.startReason;
        return FOREGROUND_REASONS.indexOf(reason) >= 0;
    }

    _registerEntryPoint() {
        const descriptions = (this.appDescription && this.appDescription.application.entryPoints) || [];
        if (descriptions.length) this._entryUuid = descriptions[0].uuid;
        // The manager can finish handing over the entry after the screen
        // exists. Retry the failed step without a second successful init.
        let ours, ready = false, mapped = false;
        const register = attempt => bounded('tile', () => {
            if (!ours) ours = this.getEntryPoints().find(ep => descriptions.some(d => d.uuid === ep.getDescription().uuid));
            if (!ours) throw new Error('No entry point from the manager');
            this._entryUuid = ours.getDescription().uuid;
            return Promise.resolve(ready ? null : ours.init()).then(() => {
                ready = true;
                if (!mapped) return this.rhmiApplication.mapEntryState(this._entryUuid, this._main);
            }).then(() => {
                mapped = true;
                return ours.setAvailability('ENABLED');
            });
        }, 1250).catch(e => {
            if (attempt || this._stopping) throw e;
            logger.warn('Retrying tile: ' + e.message);
            return new Promise(resolve => setTimeout(resolve, 240)).then(() => register(1));
        });
        return register(0).then(() => logger.info('Cluster Themes tile enabled'));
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
        if (this._stopping) return;
        if (!visible) {
            this._pendingEntry = null;
            this._pageVisible = false;
            this._openingPage = false;
        }
        if (this._visible === visible) return;
        this._visible = visible;
        if (!visible) {
            this._openRequest++;
            clearTimeout(this._openTimer);
            clearTimeout(this._galleryTimer);
            this._preparing = false;
            this._exitGallery();
            this._listCached = false;
            cool(this._wheel.active);
        }
        clearTimeout(this._hideTimer);
        logger.info(`page ${visible ? 'visible' : 'hidden'}`);
        this._reportVisible();
        if (this._gallery && !visible) this._gallery.show(false);
        if (visible && this._pageVisible) { this._render(true); this._prepareGallery(); }
    }

    _reportVisible() {
        if (!this._pageReady) return;
        let reports;
        try {
            reports = this._visible ? [this.registerActive(), this.registerHmiVisible()] : [this.unregisterHmiVisible()];
        } catch (err) {
            reports = [Promise.reject(err)];
        }
        reports.forEach((r) => Promise.resolve(r).catch((err) => logger.warn(`app status report failed: ${err && err.message}`)));
    }

    _open(uuid) {
        if (this._stopping) return Promise.resolve();
        logger.info('Cluster Themes open: ' + (this._pageReady ? 'page ready' : this._main ? 'setting up page' : 'waiting for screen'));
        if (!this._pageReady || !this.rhmiApplication) {
            this._pendingEntry = uuid || true;
            this._waitForScreen();
            return Promise.resolve();
        }
        // A stale "visible" bit is not proof that the page is still in
        // front. Always ask the HMI to open the mapped state on a tile tap.
        const request = ++this._openRequest;
        const rhmi = this.rhmiApplication;
        const entry = typeof uuid === 'string' ? uuid : this._entryUuid;
        clearTimeout(this._openTimer);
        clearTimeout(this._hideTimer);
        this._openingPage = true;
        this._index = Math.max(0,this._themes.findIndex(t => t.id === this._settings.theme));
        if (this._visible) this._reportVisible();
        else this._setVisible(true);
        const current = () => this._openingPage && this._visible && !this._stopping && request === this._openRequest;
        const attempt = n => {
            if (!current()) return;
            if (n >= 3) {
                logger.warn('No page shown after tile, direct state and remap');
                this._setVisible(false);
                return;
            }
            let next = false;
            const retry = delay => {
                if (next || !current()) return;
                next = true;
                clearTimeout(this._openTimer);
                this._openTimer = setTimeout(() => attempt(n + 1), delay);
            };
            // The last attempt rebuilds a mapping lost on an HMI restart.
            const prepare = n === 2 && entry ? bounded('remap', () => rhmi.mapEntryState(entry, this._main), 800)
                .catch(e => logger.warn('Remap: ' + e.message))
                .then(() => {
                    if (!current()) return;
                    this._pagePushed = false;
                    return this._pushPage();
                }) : this._pushPage();
            return prepare.then(() => {
                if (!current()) return;
                // Populate the native controls before opening. Image handles
                // are created only after the page actually becomes visible.
                this._render(true);
                this._openTimer = setTimeout(() => retry(0), 950);
                if ((!entry || n === 1) && typeof rhmi.openState === 'function') return rhmi.openState(MAIN);
                return rhmi.openEntryState(entry);
            }).catch(e => {
                logger.warn('Open page attempt ' + (n + 1) + ': ' + e.message);
                retry(360);
            });
        };
        return attempt(0);
    }

    _bind(action, handler) {
        const name = C[action], comp = this._components[name];
        const focus = () => { if (this._gallery) this._gallery.proxyFocus(action); };
        if (!comp) return;
        try {
            this._actionById[Number(comp.getId())] = { name, handler, focus };
        } catch (e) { /* no id: the component's own events only */ }
        try {
            comp.on('focus', (ev) => { if (isTrue(ev && ev.value)) focus(); });
            comp.on('action', () => this._press(name, handler));
        } catch (e) { logger.warn(name + ' events unavailable: ' + e.message); }
    }

    _press(name, handler) {
        if (!this._visible || (this._gallery && this._gallery.shown && (this._gallery.controller || this._gallery.covered))) return;
        const now = Date.now();
        const delay = name === C.previous || name === C.next ? 55 : PRESS_DEDUPE_MS;
        if (now - (this._lastPress[name] || 0) < delay) return;
        this._lastPress[name] = now;
        logger.info(`pressed ${name}`);
        try {
            handler();
        } catch (err) {
            logger.warn(`${name} failed: ${err && err.message}`);
        }
    }

    /* Writes the page; only what changed unless forced (the HMI restarted, the page opened). */
    _render(force,step) {
        if (!this._main || (step && !this._pageVisible)) return;
        const status = this._status();
        if (!force && status === this._statusText) return;
        this._statusText = status;
        if (step && this._gallery && this._gallery.shown) {
            this._gallery.paint(step);
            return;
        }
        if (!step) {
            this._write(C.status, 'Text', status);
            this._write(C.toggle, BUTTON_CELL, this._settings.enabled ? 'Turn theme off' : 'Turn theme on');
            this._write(C.glow, BUTTON_CELL, 'Gauges  /  ' + LABELS[this._settings.gaugeMode]);
        }
        const t = this._themes[this._index], n = this._themes.length;
        if (!t) return;
        const active = t.id === this._settings.theme && this._settings.enabled && !this._loadError;
        this._write(C.theme, 'Text', (this._index + 1) + ' / ' + n + '     ' + t.name);
        this._write(C.apply, BUTTON_CELL, (active ? 'Selected: ' : 'Apply: ') + t.name);
        this._write(C.previous, BUTTON_CELL, '<   ' + this._themes[wrap(this._index-1,n)].name);
        this._write(C.next, BUTTON_CELL, '>   ' + this._themes[wrap(this._index+1,n)].name);
        if (this._gallery && this._gallery.shown) this._gallery.paint(step);
        else if (this._visible && this._pageVisible && this._preview) this._preview.show(t.id, this._settings.gaugeMode);
    }

    _write(name, cell, text) {
        const comp = this._components[name];
        if (!comp) return;
        Promise.resolve().then(() => comp.setValue(0, cell, text, 'Text'))
            .catch((err) => logger.warn(`write ${name}.${cell} failed: ${err && err.message}`));
    }

    _stop(reason) {
        clearTimeout(this._screenTimer);
        clearTimeout(this._openTimer);
        clearTimeout(this._galleryTimer);
        if (this._stopping) return this._stopping;
        logger.info(`${APP_ID} shutting down (${reason})`);
        if (this._gate) clearInterval(this._gate);
        this._leavePicker();
        if (this._music) this._music.stop();
        cool();
        if (this._loading) this._loading.stop();
        if (this._theme) this._theme.stop();
        if (this._car) this._car.stop();
        if (this._gallery) this._gallery.close();
        this._stopping = Promise.resolve()
            .then(() => this._preview && this._preview.close())
            .then(() => this.destroyBundles().catch((err) => logger.info(`destroyBundles: ${err && err.message}`)))
            .then(() => process.exit(0));
        return this._stopping;
    }
}

const app = new Themes();
app.start().then(() => app._reportActive()).catch((err) => {
    /* Also on stderr: the logger only reaches DLT. With nothing left to do
     * Node then exits, and MainApp restarts the app. */
    logger.error(`${APP_ID} failed to start: ${err && err.message}`);
    console.error(`${APP_ID} failed to start: ${err && err.message}`);
});
