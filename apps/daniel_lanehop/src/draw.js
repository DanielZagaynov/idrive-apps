'use strict';
/*
 * Compose a live mgu-render frame. Every visible model is made of lit
 * faces in the same world as its collision footprint. The simulation,
 * car and preview use this file and the same drawing command stream.
 */
const G = require('./game.js');
const V = require('./view.js');
const M = require('./models.js');
const W = G.WIDTH,
    hash = G.hash2,
    FIELD_H = V.FIELD_H;
const IVORY = 0xfff9e7,
    INK = 0x182541,
    GOLD = 0xffcb4f;
const wrap = (x, w) => ((x % w) + w) % w;
const place = (row) => M.PLACES[Math.floor(Math.max(0, row) / 18) % M.PLACES.length];
const zero = (col) => (col.type === 'water' ? 0.106 : col.type === 'rail' ? 0.043 : 0);

function verge(v, c, p, near, far) {
    const x = c.x,
        a = v.lo,
        b = v.hi,
        width = b - a + 2,
        center = (a + b) / 2;
    v.top(center, 0, 0, width, 1.024, p.grass[x & 1]);
    if (near !== 'grass') {
        v.front(center, -0.5, -0.138, width, 0.162, p.soil);
        v.front(center, -0.506, -0.062, width, 0.082, p.edge);
        v.top(center, -0.467, 0, width, 0.072, 0xf4ffb3, 0.28);
    }
    if (far !== 'grass') v.top(center, 0.42, 0, width, 0.15, p.dark, 0.18);
    for (let j = a; j <= b; j++) {
        if (!v.visible(j, 0)) continue;
        const n = hash(x + 6, j);
        const s = ((n >>> 3) % 100) / 100,
            t = ((n >>> 13) % 100) / 100;
        const u = j + s * 0.64 - 0.32,
            y = t * 0.58 - 0.282;
        if (n % 5 === 0) v.top(j, y * 0.5, 0, 0.74 + 0.297 * t, 0.493 + s * 0.344, p.dark, 0.089);
        if (n % 9 === 1) {
            v.top(u, y, 0, 0.21, 0.107, p.dark, 0.49);
            v.front(u - 0.047, y, 0, 0.045, 0.168, p.edge);
            v.front(u + 0.028, y, 0, 0.048, 0.103, p.edge);
        } else if (n % 8 === 2) {
            v.top(u + 0.069, y - 0.032, 0, 0.194, 0.081, p.dark, 0.49);
            v.front(u, y, 0, 0.053, 0.118, p.edge);
            v.top(u, y, 0.127, 0.111, 0.119, n & 16 ? 0xfff9dc : p.flower);
            if (n & 8) v.top(u + 0.127, y - 0.069, 0.086, 0.076, 0.08, IVORY);
        } else if (n % 4 === 0) v.top(u, y, 0, 0.156, 0.075, 0xffffff, 0.29);
    }
}

function road(v, c, near, far) {
    const a = v.lo,
        b = v.hi,
        width = b - a + 2,
        center = (a + b) / 2;
    v.top(center, 0, 0, width, 1.022, c.x & 1 ? 0x46546c : 0x414e63);
    // Bluish asphalt, two worn wheel paths, white shoulders and a dashed centre.
    for (let i = -1; i <= 1; i += 2) v.top(center, i * 0.244, 0, width, 0.097, 0x304255, 0.199);
    if (far.type === 'road') {
        for (let x = a; x <= b; x++) v.top(x, 0.461, 0, 0.508, 0.057, c.dir !== far.dir ? 0xffe291 : 0xf3edce, 0.9);
    } else {
        v.top(center, 0.408, 0, width, 0.044, IVORY, 0.88);
        v.top(center, 0.48, 0, width, 0.147, 0x192641, 0.344);
    }
    if (near !== 'road') v.top(center, -0.444, 0, width, 0.052, IVORY, 0.88);
    for (let i = a; i <= b; i++) {
        const n = hash(c.x, i);
        if (!(n % 7)) v.top(i, 0.041, 0, 0.385, 0.177, 0x263756, 0.202);
    }
}

function river(v, g, c, p, near, far) {
    const a = v.lo,
        b = v.hi,
        width = b - a + 2,
        center = (a + b) / 2;
    const flow = g.time * c.speed * c.dir;
    v.top(center, 0, 0, width, 1.024, p.water[c.x & 1]);
    v.top(center, -0.356, 0, width, 0.137, 0x45e9dc, 0.31);
    if (far !== 'water') {
        v.top(center, 0.394, 0, width, 0.221, 0x196997, 0.41);
        v.top(center, 0.299, 0, width, 0.039, 0xb5f5fc, 0.549);
    }
    if (near !== 'water') v.top(center, -0.453, 0, width, 0.097, 0xa6ffff, 0.71);
    // Use independent, slower flow for the shallows so the logs feel afloat.
    const dx = wrap(flow * 0.39, 1);
    for (let i = a - 1; i <= b; i++) {
        const n = hash(c.x, i - Math.floor(flow * 0.39));
        const j = i + dx,
            y = (n % 97) / 117 - 0.414;
        v.top(j, y, 0, 0.32 + (n % 17) * 0.026, 0.067 + (n % 4) * 0.061, n & 2 ? 0x148cc2 : 0x65ffff, 0.21);
        const fl = 0.36 + Math.sin(g.time * 4.23 + (n % 21)) * 0.356;
        if (n % 3) v.top(j + 0.199, -y * 0.943, 0, 0.107 + fl * 0.232, 0.049, 0xedffff, fl);
        if (!(n % 4)) v.top(j - 0.124, -y * 0.927 - 0.022, 0, 0.085, 0.043, IVORY, 0.67);
    }
}

function track(v, g, c) {
    const a = v.lo,
        b = v.hi,
        width = b - a + 2,
        center = (a + b) / 2;
    v.top(center, 0, 0, width, 1.022, 0x98877d);
    for (let j = a; j <= b; j += 0.442) v.top(j, 0, 0, 0.142, 0.861, 0x58494a);
    for (let i = -1; i <= 1; i += 2) {
        v.front(center, i * 0.253 - 0.042, -0.004, width, 0.051, 0x3d3a4a);
        v.top(center, i * 0.253, 0.042, width, 0.073, 0xe4e7de);
    }
    const t = g.train(c);
    if (t.warning) {
        const pulse = Math.floor(g.time * 6) % 2 === 1;
        v.top(center, -0.398, 0, width, 0.13, 0xff3029, pulse ? 0.44 : 0.25);
        for (let j = a; j <= b; j++) {
            if (j < 0 || j >= W) continue;
            v.top(j, -0.408, 0, 0.202, 0.102, pulse ? 0xffdf87 : 0xfc4738);
        }
    }
}

// A lower-contrast verge fades into the scenery, while small painted
// boundary stones keep the two drift limits readable on the river.
function boundaries(v, c) {
    for (let s = -1; s <= 1; s += 2) {
        const edge = s < 0 ? -0.5 : W - 0.5;
        if ((s < 0 && v.lo > edge) || (s > 0 && v.hi < edge)) continue;
        v.top(edge + s * 9, 0, 0, 18, 1.016, 0x224868, 0.143);
        v.top(edge + s * 9.5, 0, 0, 17, 1.016, 0x224868, 0.098);
        if (c.type === 'water') {
            v.top(edge, 0, 0, 0.09, 0.38, 0xbffeff, 0.794);
            v.top(edge, 0.343, 0, 0.084, 0.112, IVORY);
        } else if (c.type === 'road') {
            v.top(edge, 0, 0, 0.039, 0.86, IVORY, 0.47);
        } else if (c.type === 'grass') v.top(edge, 0, 0, 0.064, 1.015, 0x274c5b, 0.21);
    }
}

function scenery(v, g, c, p, playerX, playerY) {
    const x = c.x;
    const lodge = x >= 0 && (hash(x, 53) % 3 === 0 || x === 1);
    const dir = hash(x, 8) & 1 ? 1 : -1;
    const lot = dir > 0 ? W + 0.912 : -1.912;
    for (let k = 0; k < c.decor.length; k++) {
        const j = c.decor[k];
        if (!v.visible(j, 0) || (lodge && Math.abs(j - lot) < 1.563)) continue;
        const r = hash(j, x);
        M.tree(v, j, r % 4 === 0 ? 0 : 1, r, p, false);
    }
    if (lodge && v.visible(lot, 2)) M.cabin(v, lot, hash(7, x), p, g.time);
    if (x >= -1) {
        if (v.visible(-0.662, 0)) M.fence(v, -0.662);
        if (v.visible(W - 0.34, 0)) M.fence(v, W - 0.34);
    }
    for (let i = 0; i < c.trees.length; i++) {
        const j = c.trees[i],
            n = hash(x, j);
        if (!v.visible(j, 0) || (x < -2 && n % 3 === 0)) continue;
        // Shorten a foreground crown where it would hide the next hop.
        const separation = playerX - x;
        const across = Math.abs(j - playerY - 0.24);
        const low = Math.max(0, Math.min(1, separation * 2, 2.5 - separation, 1.87 - across));
        M.tree(v, j, x < 0 ? n & 1 : c.kinds[i], n, p, low);
    }
}

function objects(v, g, c, p, px, py) {
    if (c.type === 'grass') scenery(v, g, c, p, px, py);
    else if (c.type === 'road' || c.type === 'water') {
        for (let i = 0; i < c.items.length; i++) {
            const it = c.items[i];
            const center = g.itemY(c, it) + (it.len - 1) * 0.5;
            if (!v.visible(center, it.len / 2 + 0.412)) continue;
            const variant = hash(i + 29, c.x + 3) % 192;
            if (c.type === 'road') M.vehicle(v, center, it, c.dir, variant);
            else M.log(v, center, it.len, c.dir, g.time, variant);
        }
    } else {
        const t = g.train(c);
        M.signal(v, -0.89, t, g.time, 1);
        if (t.y !== null) M.train(v, t.y + (t.len - 1) / 2, t.len, c.dir);
        M.signal(v, W - 0.11, t, g.time, -1);
    }
}

function weather(v, g) {
    const p = place(g.player.x);
    const count = p.snow ? 32 : 12;
    for (let j = 0; j < count; j++) {
        const n = hash(j, 37);
        const t = g.time * (0.65 + (n % 7) * 0.052);
        const x = wrap((n % 653) + t * (p.snow ? 7 : 5.5) - v.row * 1.2, v.w);
        const y = wrap((n % 89) + t * (p.snow ? 19 : 8) + v.row * 6, FIELD_H);
        const k = Math.sin(t * 2.2 + j * 15);
        v.o.quad(x, y, x + 0.31, y - 0.64, x + 1.19, y - 0.56 + k * 0.69, x + 0.78, y + 0.19 + k * 0.51, p.mote, p.snow ? 0.889 : 0.66);
    }
}

/* ---- a 3 x 5 pixel font ---- */

const FONT = {
    0: '111101101101111',
    1: '010110010010111',
    2: '111001111100111',
    3: '111001111001111',
    4: '101101111001001',
    5: '111100111001111',
    6: '111100111101111',
    7: '111001010010010',
    8: '111101111101111',
    9: '111101111001111',
    A: '010101111101101',
    B: '110101110101110',
    C: '011100100100011',
    D: '110101101101110',
    E: '111100110100111',
    F: '111100110100100',
    G: '011100101101011',
    H: '101101111101101',
    I: '111010010010111',
    J: '001001001101010',
    K: '101101110101101',
    L: '100100100100111',
    M: '101111111101101',
    N: '111101101101101',
    O: '010101101101010',
    P: '110101110100100',
    Q: '010101101110011',
    R: '110101110101101',
    S: '011100010001110',
    T: '111010010010010',
    U: '101101101101111',
    V: '101101101101010',
    W: '101101111111101',
    X: '101101010101101',
    Y: '101101010010010',
    Z: '111001010100111',
    '!': '010010010000010',
    ':': '000010000010000',
    '-': '000000111000000',
    '.': '000000000000010',
    '/': '001001010100100',
    '+': '000010111010000',
    ' ': '000000000000000'
};

function textWidth(s, sc) {
    return s.length ? (s.length * 4 - 1) * sc : 0;
}

/* Text at x, y (top left), sc px per font pixel; runs of lit pixels in a row become one rect. */
function text(ops, s, x, y, sc, c) {
    const str = String(s).toUpperCase();
    for (let i = 0; i < str.length; i++) {
        const g = FONT[str[i]] || FONT[' '];
        const gx = x + i * 4 * sc;
        for (let row = 0; row < 5; row++) {
            let run = -1;
            for (let col = 0; col <= 3; col++) {
                const on = col < 3 && g[row * 3 + col] === '1';
                if (on && run < 0) run = col;
                if (!on && run >= 0) {
                    ops.rect(gx + run * sc, y + row * sc, (col - run) * sc, sc, c);
                    run = -1;
                }
            }
        }
    }
}

function centered(o, s, x, y, k, color) {
    text(o, s, x - textWidth(s, k) * 0.5, y, k, color);
}

function badge(o, x, y, w, h, color, alpha) {
    const s = Math.min(h / 2, 2.23);
    o.rect(x + s, y, w - 2 * s, h, color, alpha);
    o.quad(x, y + s, x + s + 0.03, y, x + s + 0.03, y + h, x, y + h - s, color, alpha);
    o.quad(x + w - s - 0.03, y, x + w, y + s, x + w, y + h - s, x + w - s - 0.03, y + h, color, alpha);
}

function trophy(o, x, y) {
    o.rect(x + 2, y, 6, 4, GOLD);
    o.rect(x + 3, y + 4, 4, 1.5, GOLD);
    o.rect(x + 4, y + 5, 2, 3, GOLD);
    o.rect(x + 2, y + 7.5, 6, 1.5, GOLD);
    o.rect(x + 3, y + 0.4, 1, 2.6, IVORY);
    for (let i = 0; i < 2; i++) {
        o.rect(x + i * 9, y + 0.6, 1, 3.1, GOLD);
        o.rect(x + i * 7.5, y + 0.5, 2.5, 0.82, GOLD);
        o.rect(x + 0.7 + i * 6.65, y + 3.2, 1.95, 0.73, GOLD);
    }
}

function hud(o, g, w) {
    const best = String(g.best);
    const b = textWidth(best, 1.75) + 21;
    badge(o, w - b - 4, 4, b, 15, INK, 0.87);
    trophy(o, w - b - 0.5, 7);
    text(o, best, w - b + 12.5, 7.14, 1.75, IVORY);
    if (g.state === 'ready') return;
    const score = String(g.score),
        width = textWidth(score, 2.9) + 24;
    badge(o, 4, 4, width, 20, INK, 0.9);
    // A pair of chevrons marks distance, the cup is the record.
    for (let j = 0; j < 2; j++) {
        const y = 9.1 + 4.8 * j,
            c = j === 0 ? GOLD : 0xfe7951;
        o.quad(8, y + 2.5, 12.5, y, 12.5, y + 2.8, 8, y + 5.3, c);
        o.quad(12.5, y, 17, y + 2.5, 17, y + 5.3, 12.5, y + 2.8, c);
    }
    text(o, score, 22, 6.7, 2.9, IVORY);
}

// Raised letters on an enamel sign. Give the N a proper diagonal and
// preserve the counters in A, O and P even on the small embed display.
function roadSign(o, cx, y) {
    const left = cx - 84;
    badge(o, left, y + 3.5, 168, 37, 0x132a42, 0.31);
    badge(o, left, y + 1.32, 168, 37, 0x0d2941);
    badge(o, left, y, 168, 37, 0x30717e);
    badge(o, left + 1.04, y + 0.97, 165.92, 35.06, INK);
    for (let s = -1; s <= 1; s += 2) {
        o.rect(cx + 79.4 * s - 0.8, y + 18.32, 1.6, 1.6, 0x081b37);
        o.rect(cx + 79.4 * s - 0.8, y + 17.74, 1.6, 1.6, 0x9cacb1);
    }
    const k = 3.19;
    // Two passes: the bevel first and the bright face slightly above it.
    for (let layer = 0; layer < 2; layer++) {
        const t = y + (layer === 0 ? 8.73 : 6.05);
        const word = 'LANEHOP';
        for (let i = 0; i < word.length; i++) {
            const letter = word[i];
            const x = cx + (i * 6 - 21.55 + (i >= 4 ? 2.1 : 0)) * k;
            const c = i >= 4 ? (layer ? GOLD : 0xdb6629) : layer ? IVORY : 0x679da9;
            const r = (u, v, w, h) => o.rect(x + u * k, t + v * k, w * k, h * k, c);
            if (letter === 'L') {
                r(0, 0, 1.59, 7);
                r(0, 5.54, 4.93, 1.46);
            } else if (letter === 'A') {
                r(0, 0.89, 1.51, 6.11);
                r(3.49, 0.89, 1.51, 6.11);
                r(0.79, 0, 3.42, 1.57);
                r(1.3, 3.34, 2.41, 1.42);
            } else if (letter === 'N') {
                r(0, 0, 1.4, 7);
                r(3.6, 0, 1.4, 7);
                o.quad(x + 0.52 * k, t, x + 1.79 * k, t, x + 4.48 * k, t + 7 * k, x + 3.21 * k, t + 7 * k, c);
            } else if (letter === 'E') {
                r(0, 0, 1.53, 7);
                r(0, 0, 4.94, 1.43);
                r(0, 2.81, 4.14, 1.38);
                r(0, 5.57, 4.94, 1.43);
            } else if (letter === 'H') {
                r(0, 0, 1.53, 7);
                r(3.47, 0, 1.53, 7);
                r(0, 2.77, 4.94, 1.46);
            } else if (letter === 'O') {
                r(0, 0.84, 1.53, 5.32);
                r(3.47, 0.84, 1.53, 5.32);
                r(0.766, 0, 3.47, 1.46);
                r(0.766, 5.54, 3.47, 1.46);
            } else {
                r(0, 0, 1.53, 7);
                r(3.47, 0.79, 1.53, 3.06);
                r(0, 0, 4.2, 1.46);
                r(0, 3.24, 4.2, 1.46);
            }
        }
    }
}

const CAUSES = { hit: 'CAUGHT IN TRAFFIC', train: 'HIT BY THE EXPRESS', water: 'MISSED THE LOG', drift: 'SWEPT DOWNSTREAM' };
function overlay(o, g, w, msg) {
    const cx = w * 0.5;
    if (msg) {
        const tall = msg.line ? 42 : 27;
        badge(o, cx - 57, FIELD_H / 2 - tall / 2, 114, tall, INK, 0.92);
        centered(o, msg.title, cx, FIELD_H / 2 - tall / 2 + 7.5, 2.4, GOLD);
        if (msg.line) centered(o, msg.line, cx, FIELD_H / 2 + 4, 1.45, IVORY);
        return;
    }
    if (g.state === 'ready') {
        const y = 17 + Math.sin(g.time * 2.55) * 0.86;
        roadSign(o, cx, y);
        badge(o, cx - 77, 104, 154, 16, INK);
        centered(o, 'PRESS OR TAP TO HOP', cx, 107.25, 1.86, IVORY);
    } else if (g.state === 'over' && g.time - g.deadAt > 0.44) {
        const y = 22 - Math.max(0, 0.61 - g.time + g.deadAt) * 32;
        badge(o, cx - 70, y + 2.5, 140, 84, 0x152e49, 0.41);
        badge(o, cx - 70, y, 140, 84, INK, 0.97);
        centered(o, 'GAME OVER', cx, y + 9.8, 3.25, 0xae412b);
        centered(o, 'GAME OVER', cx, y + 7.5, 3.25, 0xff8856);
        centered(o, CAUSES[g.death] || 'END OF THE ROUTE', cx, y + 30, 1.38, 0xcfe5eb);
        const result = 'SCORE ' + g.score + (g.newBest ? '   NEW BEST!' : '');
        centered(o, result, cx, y + 45, Math.min(1.97, 112 / (result.length * 4)), g.newBest ? GOLD : IVORY);
        badge(o, cx - 63, y + 63, 126, 14, GOLD);
        centered(o, 'PRESS TO PLAY AGAIN', cx, y + 66.1, 1.55, INK);
    }
}

function frame(o, g, w, msg, sceneOnly) {
    o.reset(w);
    o.clear(0x448a72);
    const v = new V.View(o, g, w);
    const p = g.player,
        k = p.hop;
    const px = p.fromX + (p.x - p.fromX) * k,
        py = p.fromY + (p.y - p.fromY) * k;
    for (let b = v.far; b >= v.near; b--) {
        if (!v.lane(b)) continue;
        const c = g.column(b),
            near = g.column(b - 1).type,
            far = g.column(b + 1);
        if (c.type === 'grass') verge(v, c, place(b), near, far.type);
        else if (c.type === 'road') road(v, c, near, far);
        else if (c.type === 'water') river(v, g, c, place(b), near, far.type);
        else track(v, g, c);
        boundaries(v, c);
    }
    for (let b = v.far; b >= v.near; b--) {
        if (!v.lane(b)) continue;
        objects(v, g, g.column(b), place(b), px, py);
    }
    // Keep the courier legible even on a log behind a tall truck. The
    // shadow stays on the exact ground footprint during a jump.
    const from = zero(g.column(p.fromX)),
        to = zero(g.column(p.x));
    v.origin(py, px, 0);
    M.hamster(v, g, from + (to - from) * k, k < 0.5 ? from : to);
    weather(v, g);
    if (!sceneOnly) {
        hud(o, g, w);
        overlay(o, g, w, msg);
    }
    return o;
}

module.exports = { Ops: V.Ops, frame, text, textWidth, FIELD_H, OP_CLEAR: V.CLEAR, OP_RECT: V.RECT, OP_QUAD: V.QUAD, FONT };
