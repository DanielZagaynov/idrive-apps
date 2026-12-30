'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { decode } = require('./png.js');

const WIDTH = 320, HEIGHT = 208, STEP = 31, ROW_TOP = 32;
const CARD_W = 512, CARD_H = 192, CARD_BYTES = CARD_W * CARD_H * 4;
const BYTES = CARD_BYTES + WIDTH * 4 * HEIGHT;
// The strip below the tachometer ends above BMW's bottom information row.
const STRIP = { x: 1152, y: 578, w: 384, h: 64 };
const STRIP_BYTES = STRIP.w * STRIP.h * 4;
function layout(data) {
    if (!data || !Number.isFinite(data.speedKmh) || data.speedKmh < 0 || data.gear === -1) return null;
    if (data.stage === 'P' && data.speedKmh === 0) return 'park';
    if (data.stage === 'D') return 'drive'; // Includes the S and M gearbox programs.
    return null;
}
const firstRow = (i, count) => Math.max(0, Math.min(count - 5, i - 2));

// A single deflate stream with ready-to-upload RGBA cards and list images.
// Load it on a worker thread while the gallery opens, outside knob events.
let cache = null, menus = null, generation = 0;
function warm(base, list, done) {
    const token = ++generation;
    fs.readFile(path.join(base, 'browse.bin'), (err, packed) => {
        if (token !== generation) return;
        if (err) return done(err);
        zlib.inflate(packed, (e, data) => {
            if (token !== generation) return;
            if (e || !data || data.length !== BYTES * list.length) return done(e || new Error('Bad browse images'));
            const cards = {};
            list.forEach((t, i) => {
                const off = i * BYTES;
                cards[t.id] = {
                    preview: { width:CARD_W, height:CARD_H, data:data.slice(off, off + CARD_BYTES), opaque:true },
                    menu: data.slice(off + CARD_BYTES, off + BYTES)
                };
            });
            cache = { base, cards };
            menus = null;
            done(null);
        });
    });
}
function cool(keepMenus) {
    generation++;
    if (keepMenus && cache) {
        // Copy just the small list pictures. A slice would keep all the
        // gallery pixels alive while the screen is showing another app.
        menus = { base:cache.base, cards:{} };
        Object.keys(cache.cards).forEach(id => { menus.cards[id] = Buffer.from(cache.cards[id].menu); });
    } else if (!keepMenus) menus = null;
    cache = null;
}
function warmList(base,list,done) {
    if (menus && menus.base === base) return done(null);
    if (cache && cache.base === base) { cool(true); return done(null); }
    warm(base,list,err => { if (!err) cool(true); done(err); });
}
function cached(base, id) { return cache && cache.base === base && cache.cards[id]; }

// A one-step scroll in the same window changes only the header and two
// rows. Group changed scan lines into one renderer message.
function difference(prev, next, w, h) {
    const width = w || WIDTH, height = h || HEIGHT, rowBytes = width * 4;
    const rects = [], parts = [];
    let start = -1, bytes = 0;
    for (let y = 0; y <= height; y++) {
        const a = y * rowBytes, b = a + rowBytes;
        if (y < height && next.compare(prev, a, b, a, b) !== 0) {
            if (start < 0) start = y;
        } else if (start >= 0) {
            rects.push({x:0,y:start,w:width,h:y-start});
            parts.push(next.slice(start * rowBytes, a));
            bytes += (y-start)*rowBytes;
            start = -1;
        }
    }
    if (rects.length > 16 || bytes >= next.length * 0.85) return { rects:null, data:next };
    return { rects, data:Buffer.concat(parts, bytes) };
}

function picture(base, list, index, active) {
    const found = cached(base, list[index].id);
    const menu = found ? found.menu : menus && menus.base === base && menus.cards[list[index].id];
    const img = menu ? { width:WIDTH, height:HEIGHT, data:Buffer.from(menu) } :
        decode(fs.readFileSync(path.join(base, list[index].id, 'picker.png')));
    if (img.width !== WIDTH || img.height !== HEIGHT) throw new Error('Unexpected picker dimensions');
    const row = list.findIndex(t => t.id === active) - firstRow(index, list.length);
    if (row >= 0 && row < 5) {
        // Small check beside the applied theme. Highlight follows browsing.
        const y = ROW_TOP + STEP * row + 16;
        for (let i = 0; i < 12; i++) {
            const dy = i < 4 ? i : 8 - i;
            for (let k = -1; k <= 1; k++) img.data.writeUInt32BE(0xf9ffffff, ((y + dy + k) * WIDTH + 289 + i) * 4);
        }
    }
    return img.data;
}

// One pre-rendered row per theme. No file reads on turns once loaded,
// even with the centre gallery closed. The row is never on the HUD.
let driveCache;
function loadStrip(base, list) {
    if (!driveCache || driveCache.base !== base) {
        const image = decode(fs.readFileSync(path.join(base, 'wheel.png')));
        if (image.width !== STRIP.w || image.height !== STRIP.h * list.length) throw Error('Bad wheel rows');
        driveCache = { base, data: image.data };
    }
    return driveCache.data;
}

function drivePicture(base, list, index, active) {
    const rows = loadStrip(base, list);
    const rgba = Buffer.from(rows.slice(index * STRIP_BYTES, (index + 1) * STRIP_BYTES));
    if (list[index].id === active) {
        for (let i = 0; i < 19; i++) {
            const dy = i <= 6 ? i : 12 - i;
            for (let k = -2; k <= 2; k++) rgba.writeUInt32BE(0x91ffdbff, ((33 + dy + k) * STRIP.w + 18 + i) * 4);
        }
    } else {
        for (let i = 0; i < 3; i++) {
            for (let k = 0; k < 3; k++) {
                const row = (23 + 8 * i + k) * STRIP.w;
                for (let x = 16; x < 37; x++) if (x < 19 || x > 21) rgba.writeUInt32BE(0xff9644ff, (row + x) * 4);
            }
        }
    }
    return rgba;
}

const MEMBERS = {
    menu: 'operationPushButtonSpecialFunction',
    steps: 'operationStepsKnurlSteeringWheel',
    press: 'operationPushButtonKnurlSteeringWheel'
};

// Debounce the two switches independently. A detent count is relative to
// 127 on every notification, unlike the centre controller's absolute dial.
class Wheel {
    constructor() {
        this.down = { menu: false, press: false };
        this.gpu = null;
        this.active = false;
    }

    release() {
        if (this.gpu) this.gpu.routeWheel(false);
        this.gpu = null;
        this.active = false;
    }

    // Called by the app's existing 250 ms visibility/telemetry check.
    tick(gpu, now) {
        if (this.gpu && (gpu !== this.gpu || !gpu.ready || !gpu.info || !gpu.info.wheel)) this.release();
        if (!gpu || !gpu.ready || !gpu.info || !gpu.info.wheel || this.failed === gpu.info) return;
        if (!this.gpu) {
            this.since = now;
            this.last = null;
            this.gpu = gpu;
        }
        if (this.last === null || now - this.last >= 450) {
            if (!gpu.routeWheel(true)) { this.release(); return; }
            this.last = now;
        }
        const confirmed = gpu.wheelConfirmed(now);
        if (!confirmed && (this.active || now - this.since > 1000)) {
            this.failed = gpu.info;
            this.release();
            return;
        }
        this.active = confirmed;
    }

    input(key, v, now) {
        const raw = v && typeof v === 'object' ? v[MEMBERS[key]] : v;
        let action;
        if (key === 'steps') {
            if (!Number.isInteger(raw) || raw === 127 || raw < 103 || raw > 151) return null;
            action = raw - 127;
        } else {
            const pressed = raw === 1 || raw === 'TASTER_GEDRUECKT' || raw === 'RAENDELRAD_GEDRUECKT';
            if (!pressed && raw !== 0 && raw !== 2 && raw !== 'KEINE_AKTION' &&
                raw !== 'INIT__S__KEINE_BETAETIGUNG' && raw !== 'KEINE_BETAETIGUNG' &&
                raw !== 'TASTER_NICHT_GEDRUECKT' && raw !== 'RAENDELRAD_NICHT_GEDRUECKT') return null;
            const edge = pressed && !this.down[key];
            this.down[key] = pressed;
            if (!edge) return null;
            action = key;
        }
        return this.active && this.gpu && this.gpu.wheelConfirmed(now) ? action : null;
    }
}

module.exports = { picture, layout, drivePicture, STRIP, firstRow, WIDTH, HEIGHT, ROW_TOP, STEP, Wheel,
    warm, warmList, cool, cached, difference, CARD_W, CARD_H, BYTES };
