'use strict';
/**
 * cluster.js - one theme on the whole instrument cluster (iDrive 7,
 * cluster-render's `panel` target, 1920x720, drawn over BMW's gauges):
 *
 *   plates     the theme's artwork without needles or readouts, one image per
 *              side (theme.json "plates": only where it is not see-through, so
 *              the renderer can hold the rest of the instruments)
 *   bars       update small patches of the plates behind the printed numbers
 *              from the same calibrated values used for the needles
 *   levels     separate fuel and oil temperature fills
 *   needles    one image each, turned and stretched about its gauge's pivot
 *              so its tip stops just short of the number for the value
 *              (theme.json "points": where each number sits on the scale)
 *   hubs       the artwork's own hub caps, cut out of the plate, over the needles' bases
 *   readouts   speed, gear, rpm and range text in small images, redrawn when they change
 *
 * Nothing shows until show(true); the app shows it only while the car's
 * speed is known and fresh, so a stale speed is never left on the cluster.
 *
 *   const ct = new ClusterTheme(ClusterRender, { app, assets, theme, logger });
 *   ct.load(); ct.start();
 *   ct.update({ speedKmh, rpm, gear, stage, program, fuelL, rangeKm }); ct.show(true);
 */
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const EventEmitter = require('events');
const { Bar } = require('./bars.js');
const { MODES, aim, MARKER, markerPose, markerPixels } = require('./gauges.js');
const { decode } = require('./png.js');
const picker = require('./picker.js');
const glyphs = require('./glyphs.js');

const TARGET = 'panel';
const SEND_MS = 33;            // needles at most ~30 times a second
const TEXT_MS = 250;           // readouts at most 4 times a second
const MIN_DEG = 0.2;           // smaller needle moves are not sent
const MIN_SCALE = 0.002;
const KMH_TO_MPH = 0.621371;
const KM_TO_MI = 0.621371;
const LEVEL_MS = 50;           // fuel and oil only
/* The car sends speed and rpm a few times a second at most: drawn as they
 * come, the needles would jump. Shown values glide towards the newest
 * reading every tick, most of the way within about TAU_MS. */
const TAU_MS = 90;

function litCount(band, v) {
    let a = 0, b = band.val.length;
    while (a < b) { const m = (a + b) >> 1; if (band.val[m] <= v) a = m + 1; else b = m; }
    return a;
}

function withCommas(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/* The texts the readouts show for one sample. */
function texts(theme, d) {
    const out = { speed: '', gear: '', rpm: '', range: '---' };
    if (Number.isFinite(d.speedKmh)) {
        const v = theme.speed.unit === 'mph' ? d.speedKmh * KMH_TO_MPH : d.speedKmh;
        out.speed = String(Math.max(0, Math.round(v)));
    }
    const inGear = typeof d.gear === 'number' && d.gear > 0 && d.gear < 10;
    if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') out.gear = d.stage;
    else if (d.gear === -1) out.gear = 'R';
    else if (d.stage === 'D' || inGear) {
        const mode = d.program === 'S' || d.program === 'M' || d.program === 'D' ? d.program : (d.stage === 'D' ? 'D' : '');
        out.gear = mode + (inGear ? String(d.gear) : '');
    }
    if (Number.isFinite(d.rpm)) out.rpm = withCommas(Math.round(d.rpm / 100) * 100);
    if (typeof d.rangeKm === 'number') out.range = String(Math.max(0, Math.round(theme.speed.unit === 'mph' ? d.rangeKm * KM_TO_MI : d.rangeKm)));
    return out;
}

function findAssets(dirs) {
    for (let i = 0; i < dirs.length; i++) if (fs.existsSync(path.join(dirs[i], 'themes.json'))) return dirs[i];
    throw new Error(`no assets/themes.json in ${dirs.join(', ')}`);
}

class ClusterTheme extends EventEmitter {
    /* opts: app (id for the logs), assets (folder with themes.json), theme (id),
     * logger, socket (cluster-render's socket, default the client's). */
    constructor(ClusterRender, opts) {
        super();
        this.CR = ClusterRender;
        this.o = opts;
        this.log = opts.logger;
        this.cr = null;
        this.refs = {};
        this.readouts = {};
        this.bars = {};
        this.levels = {};
        this.lastLevel = 0;
        this.gaugeMode = 'both';
        this.pointerVisible = {};
        this.shown = false;
        this.data = {};
        this.sent = {};
        this.lastText = 0;
        this.timer = null;
        this.layerState = {};
        this.targetState = '';
        this.glide = null;            // { speed, rpm, at }: what the needles show, gliding to this.data
    }

    /* The steps that read the theme's files, each a few hundred ms of the
     * car's CPU at most. Each throws when its file is missing or broken. */
    _loadSteps() {
        const dir = path.join(this.o.assets, this.o.theme);
        const read = (f) => fs.readFileSync(path.join(dir, f));
        let fonts = null;
        return [
            () => { this.theme = JSON.parse(read('theme.json').toString('utf8')); },
            () => {
                this.plates = (this.theme.plates || [{ file: 'plate.png', x: 0, y: 0 }]).map((p) => {
                    const img = decode(read(p.file));
                    if (p.x + img.width > 1920 || p.y + img.height > 720) throw new Error(`${p.file} (${img.width}x${img.height} at ${p.x},${p.y}) is off the cluster`);
                    return { x: p.x, y: p.y, img };
                });
            },
            () => {
                if (this.theme.hubRadius) this.needle = decode(read('needle.png'));
                this.hubs = {};
                ['speed','rpm'].forEach((g) => {
                    if (!this.theme[g].digital) this.hubs[g] = decode(read('hub_' + g + '.png'));
                });
            },
            () => {
                const file = this.theme.glyphFile || 'glyphs.json';
                const data = read(file);
                fonts = JSON.parse((/\.gz$/.test(file) ? zlib.gunzipSync(data) : data).toString('utf8'));
            },
            () => this._makeBar('speed', read),
            () => this._makeBar('rpm', read),
            () => { if (this.theme.fuel) this._makeFuel(read); },
            () => { if (this.theme.temp) this._makeTemp(read); },
            () => Object.keys(this.theme.readouts).forEach((k) => {
                const r = this.theme.readouts[k];
                this.readouts[k] = { def: r, font: glyphs.unpack(fonts[k]), w: r.box[2], h: r.box[3],
                    img: Buffer.alloc(r.box[2] * r.box[3] * 4), text: null, span: null };
            }),
            () => this.log.info(`theme ${this.theme.id}: ${this.theme.name} loaded${this.theme.plateIsRender ? ' (plate is the render: needles drawn twice)' : ''}`)
        ];
    }

    /* The fuel gauge's fill, shown up to the fuel fraction like a level band:
     * fuel_fill.png, and fuel_vals.png with each pixel's % (red; alpha 0: never). */
    _makeFuel(read) {
        const f = this.theme.fuel, fill = decode(read(f.fill)), vals = decode(read(f.vals));
        const w = fill.width, h = fill.height, offs = [], vs = [];
        for (let i = 0; i < w * h; i++) if (vals.data[i * 4 + 3]) { offs.push(i); vs.push(vals.data[i * 4] / 100); }
        const order = offs.map((_, k) => k).sort((m, n) => vs[m] - vs[n]);
        const band = { x: f.x, y: f.y, w, h, rgba: fill.data, idx: Int32Array.from(order.map((k) => offs[k])), val: Float32Array.from(order.map((k) => vs[k])), top: 1 };
        this.levels.fuel = { band, img: Buffer.alloc(w * h * 4), lit: 0 };
    }

    /* The temperature gauge: its fill as for fuel, and over it one of the
     * pointer pictures (one per whole %) and one of the words (temp_frames.png). */
    _makeTemp(read) {
        const f = this.theme.temp, fill = decode(read(f.fill)), vals = decode(read(f.vals)), frames = decode(read(f.frames));
        const w = fill.width, h = fill.height, offs = [], vs = [];
        for (let i = 0; i < w * h; i++) if (vals.data[i * 4 + 3]) { offs.push(i); vs.push(vals.data[i * 4] / 100); }
        this.levels.temp = { band: { x: f.x, y: f.y, w, h }, img: Buffer.alloc(w * h * 4), fill: fill.data,
            idx: Int32Array.from(offs), val: Float32Array.from(vs), frames, shown: null };
    }

    /* Draws the temperature gauge for oil at c deg C (null: unknown, only the
     * empty gauge); sends only the box around the pixels that changed. */
    _temp(c) {
        const l = this.levels.temp, f = this.theme.temp, b = l.band;
        const known = typeof c === 'number';
        const v = known ? Math.max(0, Math.min(1, (c - f.minC) / (f.maxC - f.minC))) : 0;
        const p = known ? Math.round(v * 100) : -1, word = !known ? '' : c < f.coldC ? 'COLD' : c > f.hotC ? 'HOT' : 'TEMP';
        const key = `${p}|${word}`;
        if (key === l.shown) return;
        l.shown = key;
        const img = Buffer.alloc(b.w * b.h * 4);
        for (let k = 0; k < l.idx.length; k++) if (p >= 0 && l.val[k] <= v) { const o = l.idx[k] * 4; l.fill.copy(img, o, o, o + 4); }
        const paste = (r) => {
            if (!r) return;
            const fw = l.frames.width;
            for (let y = 0; y < r.h; y++) {
                for (let x = 0; x < r.w; x++) {
                    const s = ((r.ay + y) * fw + x) * 4;
                    if (l.frames.data[s + 3] > 1) l.frames.data.copy(img, ((r.y + y) * b.w + r.x + x) * 4, s, s + 4);
                }
            }
        };
        if (p >= 0) paste(f.pointer[p]);
        if (word) paste(f.words[word]);
        let x0 = b.w, y0 = b.h, x1 = -1, y1 = -1;
        for (let i = 0; i < b.w * b.h; i++) {
            const o = i * 4;
            if (img[o] === l.img[o] && img[o + 1] === l.img[o + 1] && img[o + 2] === l.img[o + 2] && img[o + 3] === l.img[o + 3]) continue;
            const x = i % b.w, y = (i / b.w) | 0;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
        l.img = img;
        if (x1 < 0) return;
        const rw = x1 - x0 + 1, rows = [];
        for (let y = y0; y <= y1; y++) rows.push(img.slice((y * b.w + x0) * 4, (y * b.w + x0 + rw) * 4));
        this.cr.pixels(this.refs.level_temp, [{ x: x0, y: y0, w: rw, h: y1 - y0 + 1 }], Buffer.concat(rows));
    }

    _makeBar(g, read) {
        try {
            const img = this.plates[g === 'speed' ? 0 : 1].img;
            this.bars[g] = new Bar(read('bar_' + g + '.bin'), img, this.theme[g], this.theme.id);
        } catch (e) {
            // A damaged optional fill must never prevent the instruments
            // or the theme selector from starting.
            this.log.warn(g + ' gauge fill unavailable: ' + e.message);
        }
    }

    /* Reads the theme's files at once. Throws when one is missing or broken. */
    load() {
        this._loadSteps().forEach((s) => s());
        return this.theme;
    }

    /* The same, one step per turn of the event loop, so the app keeps
     * answering MainApp (heartbeat, app status, the page) while it loads.
     * Resolves with the theme; rejects when a file is missing or broken, or
     * when stop() came first. */
    loadAsync() {
        const steps = this._loadSteps();
        return new Promise((resolve, reject) => {
            const next = () => {
                if (this.stopped) { reject(new Error('stopped while loading')); return; }
                if (!steps.length) { resolve(this.theme); return; }
                try {
                    steps.shift()();
                } catch (e) {
                    reject(e);
                    return;
                }
                setImmediate(next);
            };
            setImmediate(next);
        });
    }

    start() {
        const cr = this.cr = new this.CR(this.o.app, this.o.socket);
        const t = this.theme, base = { target: TARGET, klass: 'content', visible: false };
        this.plates.forEach((p, i) => {
            const ref = this.refs[`plate${i ? i + 1 : ''}`] = cr.image(Object.assign({}, base, { z: 0, x: p.x, y: p.y, w: p.img.width, h: p.img.height }));
            cr.pixels(ref, null, p.img.data);
        });
        Object.keys(this.levels).forEach((g) => {
            const l = this.levels[g], b = l.band;
            this.refs[`level_${g}`] = cr.image(Object.assign({}, base, { z: 1, x: b.x, y: b.y, w: b.w, h: b.h }));
            cr.pixels(this.refs[`level_${g}`], null, l.img);
        });
        ['speed', 'rpm'].forEach((g) => {
            if (t[g].digital) {
                const ref = this.refs['needle_' + g] = cr.image(Object.assign({}, base, MARKER,
                    markerPose(t, g, 0), { z: 2, sampling: 'bilinear' }));
                cr.pixels(ref, null, markerPixels(t.needle.color));
                return;
            }
            const pv = t[g].pivot, n = t.needle, hr = t.hubRadius;
            const ref = this.refs[`needle_${g}`] = cr.image(Object.assign({}, base, {
                z: 2, x: pv[0] - n.pivotX, y: pv[1] - n.pivotY, w: this.needle.width, h: this.needle.height,
                px: n.pivotX, py: n.pivotY, rotate: 0, sx: 1, sampling: 'bilinear' }));
            cr.pixels(ref, null, this.needle.data);
            const hub = this.refs[`hub_${g}`] = cr.image(Object.assign({}, base, {
                z: 3, x: pv[0] - hr, y: pv[1] - hr, w: this.hubs[g].width, h: this.hubs[g].height }));
            cr.pixels(hub, null, this.hubs[g].data);
        });
        Object.keys(this.readouts).forEach((k) => {
            const r = this.readouts[k], b = r.def.box;
            this.refs[`text_${k}`] = cr.image(Object.assign({}, base, { z: 2, x: b[0], y: b[1], w: b[2], h: b[3] }));
            cr.pixels(this.refs[`text_${k}`], null, r.img);
        });
        Object.keys(this.refs).forEach((k) => { if (!this.refs[k]) throw new Error(`cluster-render client refused layer ${k}`); });
        // The bars keep the plate buffers for partial updates. The client
        // keeps its own latest full images for renderer reconnects.
        this.plates = this.needle = this.hubs = null;
        const names = this.layerNames = {};
        Object.keys(this.refs).forEach((k) => { names[this.refs[k]] = k; });
        // A partial overlay must not obscure the original instruments.
        const failed = (ref, reason) => {
            if (ref && ref === this.pickerRef) {
                this.closePicker();
                this.emit('pickerUnavailable');
                return;
            }
            const name = names[ref];
            if (!name || this.blocked || !this.cr) return;
            this.blocked = true;
            this.show(false);
            this.emit('failure', name + ': ' + (reason || 'layer unavailable'));
        };
        cr.on('ready', () => { this.blocked = false; this.log.info(`cluster-render ready (${cr.backend}: ${cr.targets})`); this.emit('renderer', 'ready'); });
        cr.on('disconnected', () => { this.log.warn('cluster-render went away'); this.emit('renderer', 'gone'); });
        cr.on('layer', (ref, state, reason) => {
            if (!names[ref]) return; // acknowledgement for a layer that was dropped
            if (this.layerState[ref] !== state) this.log.info(`layer ${names[ref] || ref}: ${state}${reason ? ` (${reason})` : ''}`);
            this.layerState[ref] = state;
            if (state === 'error') failed(ref, reason);
            if (ref === this.refs.plate) this.emit('plate', state, reason);
        });
        cr.on('target', (name, state, holder, reason) => {
            if (name !== TARGET) return;
            this.targetState = state;
            this.log.info(`target ${name}: ${state}${holder ? ` held by ${holder}` : ''}${reason ? ` (${reason})` : ''}`);
            this.emit('target', state, holder, reason);
        });
        cr.on('refused', (op, ref, reason) => {
            this.log.warn('cluster-render refused ' + op + ' ' + (names[ref] || ref) + ': ' + reason);
            failed(ref, reason);
        });
        cr.connect();
        this.timer = setInterval(() => this._tick(), SEND_MS);
    }

    stop() {
        this.stopped = true;
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.cr) this.cr.close();
        this.cr = null;
    }

    update(d) { this.data = d || {}; }

    _dropLayer(ref) {
        this.cr.drop(ref);
        delete this.layerNames[ref];
        delete this.layerState[ref];
    }

    // Show a full list only in stationary Park. Wheel browsing in Drive
    // uses a different layout below the instruments, with its own bounds.
    showPicker(list, index, active) {
        if (picker.layout(this.data) !== 'park') return false;
        return this._picker('park', { x:1184, y:141, w:560, h:364, iw:picker.WIDTH, ih:picker.HEIGHT },
            picker.picture(this.o.assets, list, index, active));
    }

    showDrivePicker(list, index, active) {
        if (picker.layout(this.data) !== 'drive') return false;
        return this._picker('drive', picker.STRIP, picker.drivePicture(this.o.assets, list, index, active));
    }

    showMusic(pixels) {
        const box = picker.STRIP;
        if (!picker.layout(this.data) || !Buffer.isBuffer(pixels) || pixels.length !== box.w * box.h * 4) return false;
        return this._picker('music', box, pixels);
    }

    _picker(kind, box, rgba) {
        if (!this.cr || !this.shown || this.blocked) return false;
        if (this.pickerKind !== kind) this.closePicker();
        const w = box.iw || box.w, h = box.ih || box.h;
        if (!this.pickerRef) {
            this.pickerRef = this.cr.image(Object.assign({ target: TARGET, klass: 'content', z: 5, visible: false,
                iw: w, ih: h, sampling: 'bilinear' }, box));
            if (!this.pickerRef) { this.closePicker(); return false; }
            this.pickerKind = kind;
            this.layerNames[this.pickerRef] = 'picker';
            this.cr.pixels(this.pickerRef, null, rgba);
            this.cr.set(this.pickerRef, { visible: true });
        } else {
            const change = picker.difference(this.pickerPixels, rgba, w, h);
            if (change.data.length) this.cr.pixels(this.pickerRef, change.rects, change.data);
        }
        this.pickerPixels = rgba;
        return true;
    }

    closePicker() {
        if (this.cr && this.pickerRef) this._dropLayer(this.pickerRef);
        this.pickerRef = null;
        this.pickerKind = null;
        this.pickerPixels = null;
    }

    setGaugeMode(mode) {
        if (MODES.indexOf(mode) < 0 || mode === this.gaugeMode) return;
        this.gaugeMode = mode;
        // Apply in place, including a stationary car where no new sample
        // is due. show() will use the same choice on the next fresh speed.
        if (this.cr && this.shown) this._tick();
    }

    _drawGauge(key, value, known, plate) {
        const bar = this.bars[key];
        // Restore a pointer on just the affected side if its fill is missing.
        const pointer = known && (this.gaugeMode !== 'fill' || !bar);
        const ref = this.refs['needle_' + key];
        if (pointer) {
            if (this.theme[key].digital) {
                const p = markerPose(this.theme, key, value), last = this.sent[key];
                if (!last || p.x !== last.x || p.y !== last.y || Math.abs(p.rotate - last.rotate) >= MIN_DEG) {
                    this.cr.set(ref, p);
                    this.sent[key] = p;
                }
            } else this._needle(key, aim(this.theme[key], value));
        }
        if (bar) bar.update(this.cr, plate, known && this.gaugeMode !== 'needle' ? value : 0);
        if (pointer !== this.pointerVisible[key]) {
            // Set the current pose before reveal so a previously hidden
            // hand can never flash at an old value or at its initial angle.
            this.pointerVisible[key] = pointer;
            this.cr.set(ref, { visible: pointer });
            const hub = this.refs['hub_' + key];
            if (hub) this.cr.set(hub, { visible: pointer });
        }
    }

    show(on) {
        if (!this.cr || (on && this.blocked) || on === this.shown) return;
        this.shown = on;
        if (!on) this.closePicker();
        this.log.info(on ? 'theme on the cluster' : 'theme off the cluster');
        if (on) {
            this.sent = {};
            this.pointerVisible = {};
            this.lastText = this.lastLevel = 0;
            this.glide = null;
            this._tick();
        }
        Object.keys(this.refs).forEach((k) => {
            // _drawGauge owns visibility for hands, markers and hubs.
            if (on && (k.indexOf('needle_') === 0 || k.indexOf('hub_') === 0)) return;
            this.cr.set(this.refs[k], { visible: on });
        });
    }

    _tick() {
        if (!this.cr || !this.shown) return;
        const t = this.theme, d = this.data, now = Date.now();
        const want = {
            speed: Number.isFinite(d.speedKmh) ? (t.speed.unit === 'mph' ? d.speedKmh * KMH_TO_MPH : d.speedKmh) : 0,
            rpm: Number.isFinite(d.rpm) ? d.rpm : 0
        };
        const g = this.glide;
        if (!g) this.glide = { speed: want.speed, rpm: want.rpm, at: now };   // shown at once: no sweep up from 0
        else {
            const k = 1 - Math.exp(-Math.max(0, now - g.at) / TAU_MS);
            g.speed += (want.speed - g.speed) * k;
            g.rpm += (want.rpm - g.rpm) * k;
            // Never leave a residual fill at a stop or when RPM drops out.
            if (want.speed <= 0) g.speed = 0;
            if (want.rpm <= 0) g.rpm = 0;
            g.at = now;
        }
        this._drawGauge('speed', this.glide.speed, Number.isFinite(d.speedKmh), this.refs.plate);
        this._drawGauge('rpm', this.glide.rpm, Number.isFinite(d.rpm), this.refs.plate2);
        if (now - this.lastLevel >= LEVEL_MS) {
            this.lastLevel = now;
            if (this.levels.fuel) this._level('fuel', typeof d.fuelL === 'number' ? d.fuelL / (t.fuel.tankL || 60) : 0);
            if (this.levels.temp) this._temp(typeof d.oilC === 'number' ? d.oilC : null);
        }
        if (now - this.lastText >= TEXT_MS) {
            this.lastText = now;
            const tx = texts(t, d);
            Object.keys(this.readouts).forEach((k) => this._text(k, tx[k]));
        }
    }

    _needle(g, a) {
        const sx = a.length / this.theme.needle.length, last = this.sent[g];
        if (last && Math.abs(last.rotate - a.rotate) < MIN_DEG && Math.abs(last.sx - sx) < MIN_SCALE) return;
        this.sent[g] = { rotate: a.rotate, sx };
        this.cr.set(this.refs[`needle_${g}`], { rotate: Math.round(a.rotate * 100) / 100, sx: Math.round(sx * 1000) / 1000 });
    }

    /* Sends only the changed rows of the independent fuel gauge. */
    _level(g, v) {
        const l = this.levels[g], b = l.band, n = v > 0 ? litCount(b, v) : 0;
        if (n === l.lit) return;
        const from = Math.min(n, l.lit), to = Math.max(n, l.lit), on = n > l.lit;
        let x0 = b.w, y0 = b.h, x1 = 0, y1 = 0;
        for (let k = from; k < to; k++) {
            const i = b.idx[k], x = i % b.w, y = (i / b.w) | 0, o = i * 4;
            if (on) b.rgba.copy(l.img, o, o, o + 4); else l.img.fill(0, o, o + 4);
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
        l.lit = n;
        const rw = x1 - x0 + 1, rows = [];
        for (let y = y0; y <= y1; y++) rows.push(l.img.slice((y * b.w + x0) * 4, (y * b.w + x0 + rw) * 4));
        this.cr.pixels(this.refs[`level_${g}`], [{ x: x0, y: y0, w: rw, h: y1 - y0 + 1 }], Buffer.concat(rows));
    }

    /* Redraws a readout; sends only the columns the old and new text cover. */
    _text(k, text) {
        const r = this.readouts[k];
        if (r.text === text) return;
        r.text = text;
        const def = r.def, f = r.font, pad = (f.pad || 0) + Math.abs((f.shadow && f.shadow.dx) || 0) + 2;
        const x = def.x - def.box[0], y = def.y - def.box[1], w = glyphs.width(f, text);
        const left = def.align === 'center' ? x - w / 2 : def.align === 'right' ? x - w : x;
        const span = text ? [Math.max(0, Math.floor(left - pad)), Math.min(r.w, Math.ceil(left + w + pad))] : null;
        r.img.fill(0);
        if (text) glyphs.draw(r.img, r.w, r.h, f, text, x, y, { align: def.align, color: def.color });
        const both = [span, r.span].filter(Boolean);
        r.span = span;
        if (!both.length) return;
        const x0 = Math.min.apply(null, both.map((s) => s[0])), x1 = Math.max.apply(null, both.map((s) => s[1]));
        if (x1 <= x0) return;
        const rows = [];
        for (let yy = 0; yy < r.h; yy++) rows.push(r.img.slice((yy * r.w + x0) * 4, (yy * r.w + x1) * 4));
        this.cr.pixels(this.refs[`text_${k}`], [{ x: x0, y: 0, w: x1 - x0, h: r.h }], Buffer.concat(rows));
    }
}

module.exports = { ClusterTheme, aim, texts, litCount, findAssets, TARGET };
