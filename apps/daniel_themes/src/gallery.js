'use strict';
/* Native iDrive widgets remain the underlying page. With mgu-render,
 * draw a carousel in the same area. Only pre-rendered
 * samples go here. Browsing never allocates cluster layers. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { decode, nativeVariant } = require('./png.js');
const picker = require('./picker.js');
const { MODES } = require('./gauges.js');
const { RenderClient, imageOp } = require('./mgu_render_client.js');

const W = 1600,
    H = 570;
const BUTTONS = [
    { x: 120, w: 280, name: 'toggle' },
    { x: 436, w: 382, name: 'apply' },
    { x: 854, w: 280, name: 'glow' },
    { x: 1170, w: 310, name: 'wheelMenu' }
];
const wrap = (v, n) => ((v % n) + n) % n;
const packed = (hex, alpha) => (parseInt(hex.slice(1), 16) * 256 + alpha) >>> 0;
const keys = BUTTONS.map(b => b.name);
const control = (n) => n === 1 || n === 2;

/* Recorded image and shape ops, consumed by RenderClient.frame. Text is
 * baked at build time. No canvas, browser or system fonts on the car. */
class Frame {
    constructor(bank) {
        this.bank = bank;
        this.images = new Set();
        this.f = new Float32Array(2048);
        this.u = new Uint32Array(this.f.buffer);
        this.n = 0;
    }
    shape(op, coords, color) {
        this.u[this.n++] = op;
        this.f.set(coords, this.n);
        this.n += coords.length;
        this.u[this.n++] = color;
    }
    box(x, y, w, h, r, color) {
        this.shape(4, [x, y, w, h, r], color);
    }
    line(x, y, xx, yy, d, color) {
        this.shape(9, [x, y, xx, yy, d], color);
    }
    pic(key, x, y, w, h, r) {
        const img = this.bank.get(key);
        this.images.add(img.imageId);
        this.u.set(imageOp(img.imageId, x - w / 2, y - h / 2, w, h, r || 0), this.n);
        this.n += 7;
    }
    text(key, x, y, k) {
        const im = this.bank.get(key);
        this.pic(key, x, y, im.w * (k || 1), im.h * (k || 1));
    }
    words() {
        return this.u.subarray(0, this.n);
    }
}

// Four compressed palette deltas replace four duplicate full previews.
// A missing or stale optional patch falls back to the ordinary sample.
function samplePicture(assets, id, mode, native, strict) {
    const base = path.join(assets, id);
    const buf = fs.readFileSync(path.join(base, native ? 'native.png' : 'preview.png'));
    if (mode === 'needle' || mode === 'fill') {
        try {
            const pack = fs.readFileSync(path.join(base, 'modes.bin'));
            const i = (mode === 'needle' ? 0 : 2) + (native ? 1 : 0);
            if (pack.toString('ascii', 0, 4) !== 'MOD1') throw Error('bad preview patch');
            const start = pack.readUInt32LE(4 + i * 4), end = pack.readUInt32LE(8 + i * 4);
            if (start < 24 || start >= end || end > pack.length) throw Error('incomplete preview patch');
            const changes = zlib.inflateSync(pack.slice(start, end));
            return native ? nativeVariant(buf, changes) : decode(buf, changes);
        } catch (e) {
            if (strict) throw e;
        }
    }
    return native ? buf : decode(buf);
}

// New captions use one compressed coverage plane. Original PNG captions
// are unchanged, so enabling the companion fits the previous update quota.
function caption(raw) {
    if (typeof raw === 'string') return decode(Buffer.from(raw, 'base64'));
    const width=raw.w, height=raw.h, color=parseInt(raw.color.slice(1),16);
    const a=zlib.inflateSync(Buffer.from(raw.alpha,'base64'));
    if (a.length !== width*height || width>W || height>H) throw Error('Invalid caption');
    const data=Buffer.alloc(a.length*4);
    for (let i=0; i<a.length; i++) {
        data[4*i]=color>>16; data[4*i+1]=(color>>8)&255;
        data[4*i+2]=color&255; data[4*i+3]=a[i];
    }
    return {width,height,data};
}

class Pictures {
    constructor(assets) {
        this.assets = assets;
        this.labels = JSON.parse(fs.readFileSync(path.join(assets, 'gallery.json'), 'utf8'));
        this.imageById = new Map();
        this.entries = new Map();
        this.decoded = new Map();
        this.seq = 0;
    }
    get(key) {
        if (this.entries.has(key)) return this.entries.get(key);
        let img;
        if (key[0] === '~') img = picker.cached(this.assets,key.slice(1)).preview;
        else if (key[0] === '@') {
            const parts = key.slice(1).split(':');
            img = samplePicture(this.assets, parts[0], parts[1], false);
        }
        else {
            if (!this.decoded.has(key)) this.decoded.set(key,caption(this.labels[key]));
            img = this.decoded.get(key);
        }
        const item = { imageId: ++this.seq, w: img.width, h: img.height, data: img.data, opaque:img.opaque };
        this.imageById.set(item.imageId, item);
        this.entries.set(key, item);
        return item;
    }
    prune(keep, gpu) {
        this.entries.forEach((img, key) => {
            if (keep && (keep.has(img.imageId) || key[0] === '~')) return;
            gpu.dropImage(img);
            this.entries.delete(key);
            this.imageById.delete(img.imageId);
        });
    }
}

// Keep the original 280 px touch target and native focus order. The
// graphic mirrors the two indicators and the three dots show the cycle.
function gaugeButton(f, x, mode, color) {
    const cx = x + 43, cy = 521, accent = packed(color, 255);
    let last;
    for (let i = 0; i <= 16; i++) {
        const a = Math.PI * (1 + i / 16);
        const p = [cx + 24 * Math.cos(a), cy + 24 * Math.sin(a)];
        if (last) f.line(last[0], last[1], p[0], p[1], 6, mode !== 'needle' && i <= 12 ? accent : 0x4b6177ff);
        last = p;
    }
    if (mode !== 'fill') {
        f.line(cx, cy, cx + 13, cy - 13, 4, 0xf5faffff);
        f.box(cx - 4, cy - 4, 8, 8, 4, 0xf5faffff);
    }
    const key = 'mode_' + mode;
    f.text('gauges', x + 87 + f.bank.get('gauges').w / 2, 496);
    f.text(key, x + 87 + f.bank.get(key).w / 2, 524);
    MODES.forEach((m, i) => f.box(x + 252, 495 + 14 * i, 6, 6, 3, m === mode ? accent : 0x4b6177ff));
}

function musicButtons(s) {
    const linked = s.music === 'ready' || s.music === 'asleep', pair = s.music === 'starting' || s.music === 'pair';
    const canPair = s.parked && s.wheelStatus === 'wheel';
    const primary = pair ? 'musicCancel' : !canPair ? '' : linked ?
        (s.songs ? 'musicOff' : s.music === 'ready' ? 'musicOn' : '') : 'musicPair';
    const secondary = primary !== 'musicOff' && (linked || (s.songs && !pair)) ? 'musicOff' : '';
    return [primary,secondary,'wheelBack'];
}

function musicPanel(f,s) {
    const buttons = musicButtons(s), busy = s.music === 'starting' || s.music === 'pair';
    const label = !s.parked ? 'musicPark' : s.wheelStatus !== 'wheel' ? 'musicWheel' :
        s.music === 'ready' ? (s.songs ? 'musicActive' : 'musicLinked') :
        s.music === 'error' ? 'musicError' : s.music === 'expired' ? 'musicExpired' :
        s.music === 'asleep' ? 'musicAsleep' : busy ? 'musicForward' : 'musicInfo';
    f.box(0,78,W,H-78,0,0x020811ed);
    f.box(217,103,1166,426,23,0x334e62ff);
    f.box(219,105,1162,422,22,0x0c1a28ff);
    f.text('musicTitle',800,155);
    f.text(label,800,214);
    if (busy && s.pin) {
        f.text('musicEnter',800,265);
        f.box(631,300,338,80,14,0x142d3cff);
        for (let i=0; i<s.pin.length; i++)
            f.text('digit'+s.pin[i],800+(i-2.5)*44+(i<3?-10:10),340);
    } else {
        f.text('musicHow',800,274);
        f.text('musicList',800,322);
        f.text('musicKeep',800,371);
    }
    buttons.forEach((b,i) => {
        if (!b) return;
        const x=450+i*350, selected = i === s.musicFocus;
        if (selected) f.box(x-164,415,328,78,15,0x83ebc5ff);
        f.box(x-161,418,322,72,13,selected ? 0x234f4cff : 0x1c3245ff);
        f.text(b,x,454);
    });
}

function draw(bank, state, offset) {
    const f = new Frame(bank),
        list = state.themes,
        idx = state.index;
    const t = list[idx],
        color = t.accent,
        selected = t.id === state.active;
    f.shape(1, [], 0x070d15ff);
    f.box(0, 0, W, 78, 0, 0x0b131eff);
    f.line(0, 78, W, 78, 1, 0x324050ff);
    f.box(44, 35, 12, 12, 6, state.status === 'live' ? 0x68efbaff : 0xd2a656ff);
    const status = state.status === 'live' && !selected ? 'preview' : state.status;
    f.text(status, 76 + bank.get(status).w / 2, 40);
    if (state.parked && state.music !== undefined) {
        const focused = state.focus === 'music';
        if (focused) f.box(320,8,204,62,15,packed(color,255));
        f.box(322,10,200,58,14,0x18283aff);
        const musicOn = state.songs && state.wheelMenu && state.music === 'ready';
        const tint = musicOn ? 0x86edc4ff : 0xb6cbe1ff;
        for (let n=0; n<4; n++) {
            const h = [14,27,20,11][n];
            f.box(341+7*n,39-h/2,4,h,2,tint);
        }
        f.text(musicOn ? 'musicLive' : 'musicButton',438,39);
    }
    if (state.wheelStatus) {
        const ready = state.wheelStatus === 'wheel';
        const tint = ready ? 0x8bf0cdff : 0xffb579ff;
        f.box(1038, 10, 343, 58, 14, 0x18283aff);
        for (let y = 30; y <= 50; y += 10) {
            f.box(1056, y - 2, 4, 4, 1, tint);
            f.box(1064, y - 2, 20, 4, 1, tint);
        }
        f.text(state.wheelStatus, 1230, 40, Math.min(1, 269 / bank.get(state.wheelStatus).w));
    }
    f.text(t.id, W / 2, 39);
    f.text('count' + idx, 1480, 40);
    // The outgoing card shrinks towards its neighbour as the new one grows.
    for (let i = -2; i <= 2; i++) {
        const pos = i + offset,
            a = Math.abs(pos);
        if (a > 1.56) continue;
        const item = list[wrap(idx + i, list.length)];
        const cx = 800 + pos * 735,
            focus = Math.max(0, 1 - a);
        const w = 484 + 364 * focus,
            h = (w * 3) / 8;
        f.box(cx - w / 2 - 3, 256 - h / 2 - 3, w + 6, h + 6, 19, packed(color, Math.round(35 + 148 * focus)));
        const small = (state.fast || i !== 0) && picker.cached(bank.assets, item.id);
        const mode = !i && !small && state.gaugeMode && state.gaugeMode !== 'both' ? ':' + state.gaugeMode : '';
        f.pic((small ? '~' : '@') + item.id + mode, cx, 256, w, h, 16);
        if (a > 0) f.box(cx - w / 2, 256 - h / 2, w, h, 16, packed('#030811', Math.round(110 * Math.min(1, a))));
    }
    if (Math.abs(offset) < 0.08) {
        f.text(list[wrap(idx - 1, list.length)].id, 157, 387, 0.58);
        f.text(list[wrap(idx + 1, list.length)].id, 1443, 387, 0.58);
        [-1, 1].forEach((dir) => {
            const x = 800 + dir * 458;
            if (state.focus === (dir < 0 ? 'previous' : 'next')) {
                f.box(x - 28, 218, 56, 76, 20, packed(color, 255));
                f.box(x - 25, 221, 50, 70, 17, 0x192b3fff);
            }
            f.line(x - dir * 7, 238, x + dir * 8, 256, 5, 0xe9f1ffff);
            f.line(x + dir * 8, 256, x - dir * 7, 274, 5, 0xe9f1ffff);
        });
    }
    list.forEach((entry, i) => {
        const x = 800 + (i - (list.length - 1) / 2) * 24;
        f.box(x - (i === idx ? 9 : 4), 441, i === idx ? 18 : 8, 8, 4, i === idx ? packed(color, 255) : 0x425166ff);
    });
    for (const b of BUTTONS) {
        const on = b.name === 'toggle' ? state.enabled : state[b.name];
        const apply = b.name === 'apply',
            focused = state.focus === b.name;
        if (focused) f.box(b.x - 3, 473, b.w + 6, 78, 18, packed(color, 255));
        f.box(b.x, 476, b.w, 72, 15, focused ? 0x192b3fff : 0x101d2bff);
        if (apply) {
            f.text(selected && state.status !== 'failed' ? (state.enabled ? 'current' : 'enable') : 'apply', b.x + b.w/2, 512);
        } else if (b.name === 'glow') {
            gaugeButton(f, b.x, state.gaugeMode || 'both', color);
        } else {
            f.text(b.name, b.x + (b.w - 90)/2, 512);
            f.box(b.x + b.w - 99, 494, 70, 36, 18, on ? packed(color, 255) : 0x445363ff);
            f.box(b.x + b.w - (on ? 61 : 95), 498, 28, 28, 14, on ? 0x0b111aff : 0xe2e8f1ff);
        }
    }
    if (state.musicOpen) musicPanel(f,state);
    else if (state.help) {
        f.box(0, 78, W, H - 78, 0, 0x030810e8);
        f.box(252, 107, 1096, 405, 22, 0x263747ff);
        f.box(254, 109, 1092, 401, 21, 0x101e2dff);
        f.text('wheelTitle',800,160);
        f.text(state.wheelStatus || 'wheelRenderer',800,210,1.23);
        const rows = state.wheelStatus === 'wheelDisabled' ? ['wheelHow','wheelUse2','wheelUse3'] :
            state.wheelStatus === 'wheel' ? ['wheelUse1','wheelUse2','wheelUse3'] :
            ['wheelSource','wheelTools','wheelRestart'];
        rows.forEach((k,i) => f.text(k,800,271+i*46));
        f.box(584,418,432,64,15,0x263d53ff);
        f.text('wheelBack',800,450);
    }
    return f;
}

class Gallery {
    constructor(assets, log, state, act, fallback) {
        this.assets = assets;
        this.log = log;
        this.state = state;
        this.act = act;
        this.fallback = fallback;
        this.focus = 'apply';
        this.visible = false;
        this.shown = false;
        this.ready = false;
        this.gpu = new RenderClient('daniel_themes', log, { mode: 'layer' });
        const gpu = this.gpu;
        gpu.on('ready', (screen, info) => {
            this.controller = !!(info && info.controller);
            this.ready = !!(
                info &&
                (info.controller || info.touch) &&
                info.modes.indexOf('layer') >= 0 &&
                info.appArea.w &&
                info.appArea.h
            );
            if (!this.ready) return;
            const b = info.appArea,
                scale = Math.min(b.w / W, b.h / H);
            gpu.place({ x: b.x, y: b.y, w: b.w, h: b.h, scale, ox: (b.w - W * scale) / 2, oy: (b.h - H * scale) / 2 });
            gpu.fps(24);
            if (this.visible) this.show(true);
        });
        gpu.on('ccu', (e) => this.knob(e));
        gpu.on('touch', (phase, x, y) => this.touch(phase, x, y));
        gpu.on('state', (s) => {
            const wasCovered = this.covered;
            this.covered = !s.onScreen || !s.front;
            if (this.covered) {
                this.last = null;
                this.down = null;
            } else if (wasCovered && this.shown) this.paint();
        });
        gpu.on('close', () => {
            this.ready = false;
            const visible = this.visible;
            this.unavailable();
            this.visible = visible;
        });
        gpu.on('closed', () => this.unavailable());
        gpu.on('renderer-error', () => {
            this.ready = false;
            this.unavailable();
        });
        gpu.on('tick', () => { if (this.slide) this.paint(); });
    }
    open() {
        if (this.connected) return;
        this.connected = true;
        this.gpu.connect();
    }
    unavailable() {
        if (!this.shown) return;
        const visible = this.visible;
        this.show(false);
        if (visible) this.fallback();
    }
    show(yes) {
        this.visible = yes;
        const on = yes && this.ready;
        if (on === this.shown) return;
        this.shown = on;
        this.last = null;
        this.down = null;
        this.focus = (!this.controller && this.nativeFocus) || 'apply';
        this.slide = null;
        this.help = this.musicOpen = false;
        this.musicFocus = 0;
        clearTimeout(this.sharpen);
        this.fast = false;
        this.covered = false;
        const gpu = this.gpu;
        if (on) {
            try {
                this.bank = gpu.kit = new Pictures(this.assets);
                this.paint();
                if (!this.shown) return;
                gpu.claim([{ x: 0, y: 0, w: W, h: H }]);
                gpu.show(true);
                gpu.grab(this.controller);
                // Static menus need a heartbeat, even if the renderer loses a tick.
                this.pulse = setInterval(() => this.paint(), 650);
            } catch (e) {
                this.log.warn('Gallery: ' + e.message);
                this.unavailable();
            }
        } else {
            clearInterval(this.pulse);
            gpu.grab(false);
            gpu.claim([]);
            gpu.show(false);
            if (this.bank) this.bank.prune(null, gpu);
            this.bank = gpu.kit = null;
        }
    }
    paint(step) {
        if (!this.shown) return;
        if (step) {
            const now = Date.now();
            // Turning several detents should land immediately on the newest
            // preview. Refine the centre card once the user stops turning.
            this.slide = Math.abs(step) === 1 && !(now - this.lastTurn < 145) ? { at: now, dir: Math.sign(step) } : null;
            this.lastTurn = now;
            this.fast = true;
            clearTimeout(this.sharpen);
            this.sharpen = setTimeout(() => { this.fast = false; this.paint(); }, 175);
        }
        let offset = 0;
        if (this.slide) {
            const t = Math.min(1, Math.max(0, (Date.now() - this.slide.at) / 90));
            offset = 0.48 * this.slide.dir * Math.pow(1 - t, 3);
            if (t === 1) this.slide = null;
        }
        try {
            const frame = draw(this.bank, Object.assign({}, this.state(), { focus: this.focus, fast:this.fast, help:this.help, musicOpen:this.musicOpen, musicFocus:this.musicFocus }), offset);
            this.gpu.frame(frame);
            // Rapid turns can outlast an animation. Bound the cache on every frame.
            this.bank.prune(frame.images, this.gpu);
        } catch (e) {
            this.log.warn('Gallery frame: ' + e.message);
            this.unavailable();
        }
    }
    // On cars without a controller gate the real buttons still receive focus
    // and presses. Mirror the highlight in the drawn carousel, including arrows.
    proxyFocus(action) {
        this.nativeFocus = action;
        if (!this.shown || this.controller || this.focus === action) return;
        this.focus = action;
        this.paint();
    }
    turn(steps) {
        if (this.focus === 'apply') this.act('browse', steps);
        else {
            const options = this.state().parked ? keys.concat('music') : keys;
            this.focus = options[wrap(options.indexOf(this.focus) + Math.sign(steps), options.length)];
            this.paint();
        }
    }
    _musicPress(index) {
        if (!this.musicOpen) {
            if (!this.state().parked || this.help) return;
            this.musicOpen = true;
            this.musicFocus = musicButtons(this.state())[0] ? 0 : 2;
        } else {
            const key = musicButtons(this.state())[index];
            if (key === 'wheelBack') {
                this.musicOpen = false;
                if (this.state().music === 'pair' || this.state().music === 'starting') this.act('musicCancel');
                this.focus = 'apply';
            } else if (key) this.act(key);
        }
        this.paint();
    }
    knob(e) {
        if (!this.controller || !this.shown || this.covered) return;
        const prev = this.last;
        this.last = e;
        if (this.musicOpen) {
            if (prev && e.knob!==65535 && prev.knob!==65535 && e.knob!==prev.knob) {
                const direction = Math.sign(((e.knob-prev.knob+32768)&65535)-32768);
                const buttons = musicButtons(this.state());
                do { this.musicFocus = wrap(this.musicFocus+direction,3); } while (!buttons[this.musicFocus]);
                this.paint();
            }
            if (control(e.press) && (!prev || !control(prev.press))) this._musicPress(this.musicFocus);
            return;
        }
        if (this.help) {
            if (control(e.press) && (!prev || !control(prev.press))) { this.help = false; this.paint(); }
            return;
        }
        if (prev && prev.knob !== 65535 && e.knob !== 65535) {
            const steps = ((e.knob - prev.knob + 32768) & 65535) - 32768;
            if (steps && Math.abs(steps) <= 24) this.turn(steps);
        }
        if (control(e.press) && (!prev || !control(prev.press))) {
            if (this.focus === 'music') this._musicPress();
            else this.act(this.focus);
        }
        const dir = (k) =>
            k === 1 || k === 2
                ? 'up'
                : k === 7 || k === 8
                  ? 'down'
                  : k === 4 || k === 5
                    ? 'right'
                    : k === 10 || k === 11
                      ? 'left'
                      : '';
        const d = dir(e.tilt);
        if (!d || (prev && d === dir(prev.tilt))) return;
        if (d === 'up' || d === 'down') {
            const next={apply:'toggle',toggle:'glow',glow:'wheelMenu',wheelMenu:this.state().parked ? 'music' : 'apply',music:'apply'};
            this.focus = d === 'up' ? 'apply' : next[this.focus] || 'toggle';
            this.paint();
        } else this.turn(d === 'right' ? 1 : -1);
    }
    touch(phase, x, y) {
        if (!this.shown || this.covered) return;
        if (phase === 'down') this.down = { x, y };
        if (phase === 'cancel') this.down = null;
        if (phase !== 'up' || !this.down) return;
        const dx = x - this.down.x,
            dy = y - this.down.y;
        this.down = null;
        if (this.musicOpen) {
            if (Math.abs(dx)<=22 && Math.abs(dy)<=22 && y>=410 && y<=500)
                for (let i=0; i<3; i++) if (Math.abs(x-450-i*350)<=164) { this._musicPress(i); break; }
            return;
        }
        if (!this.help && y<78 && x>=320 && x<=524 && this.state().music !== undefined) {
            this._musicPress();
            return;
        }
        if (this.help || (x >= 1038 && x <= 1381 && y < 78 && this.state().wheelStatus)) {
            this.help = !this.help;
            this.paint();
            return;
        }
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) {
            if (this.controller) this.focus = 'apply';
            this.act('browse', dx < 0 ? 1 : -1);
            return;
        }
        if (Math.abs(dx) > 22 || Math.abs(dy) > 22) return;
        if (y >= 470 && y <= 555) {
            const b = BUTTONS.find((btn) => x >= btn.x && x <= btn.x + btn.w);
            if (b) {
                if (this.controller) this.focus = 'apply';
                this.act(b.name);
            }
        } else if (y > 80 && y < 425 && (x < 376 || x > 1224)) {
            if (this.controller) this.focus = 'apply';
            this.act('browse', x < 376 ? -1 : 1);
        }
    }
    close() {
        this.show(false);
        this.gpu.close();
    }
}

// BMW's HMI reads as another user. Keep one read-only preview in RAM,
// create the new handle before dropping the old one, and serialize fast turns.
class NativePreview {
    constructor(rhmi, component, assets, log) {
        this.rhmi = rhmi;
        this.component = component;
        this.assets = assets;
        this.log = log;
        this.pending = Promise.resolve();
        this.serial = 0;
    }
    release(file) {
        if (!file) return Promise.resolve();
        return Promise.resolve()
            .then(() => this.rhmi.getResourceBundle().destroyResourceHandles([file]))
            .catch(() => {})
            .then(() => {
                try {
                    fs.unlinkSync(file);
                } catch (e) {
                    /* already gone */
                }
            });
    }
    show(id, mode) {
        if (id === this.id && mode === this.mode) return;
        this.id = id;
        this.mode = mode;
        const serial = ++this.serial;
        this.pending = this.pending
            .then(() => {
                if (serial !== this.serial) return;
                if (!this.folder) {
                    const root = fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir();
                    this.folder = fs.mkdtempSync(path.join(root, 'cluster-themes-'));
                    fs.chmodSync(this.folder, 0o755);
                }
                const file = path.join(this.folder, serial + '.png'),
                    old = this.current;
                fs.writeFileSync(file, samplePicture(this.assets, id, mode, true));
                fs.chmodSync(file, 0o644);
                return Promise.resolve()
                    .then(() => this.rhmi.getResourceBundle().createResourceHandles([file]))
                    .then(() => this.component.setValue(0, 'Graphic', file, 'ResourceId'))
                    .then(() => this.rhmi.flush())
                    .then(
                        () => {
                            this.current = file;
                            return this.release(old);
                        },
                        (err) =>
                            this.release(file).then(() => {
                                throw err;
                            })
                    );
            })
            .catch((err) => {
                if (serial === this.serial) this.id = null;
                this.log.warn('Preview: ' + err.message);
            });
    }
    close() {
        this.serial++;
        return this.pending
            .then(() => this.release(this.current))
            .then(() => {
                try {
                    if (this.folder) fs.rmdirSync(this.folder);
                } catch (e) {
                    /* not empty */
                }
            });
    }
}
module.exports = { Gallery, NativePreview, Pictures, samplePicture, draw, wrap, W, H };
