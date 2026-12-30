'use strict';
const { catalog, create } = require('./catalog.js');
const { Paint, clamp, wrap, mix } = require('./art.js');
const draw = require('./draw.js');
const count = catalog.length;
const ink = 0x091220,
    white = 0xf5f9ff;
const scoreOf = n => (Number.isSafeInteger(n) && n >= 0 ? Math.min(9999999, n) : 0);
const two = n => (n < 10 ? '0' : '') + n;
const coverWidth = w => Math.min(216, w * 0.546);
const inReturn = (x, y, w) => x >= w - 44 && y >= 110;

function image(p, bank, id, x, y, w, h, r) {
    const img = bank && bank.imageById.get(id);
    if (!img) return false;
    p.o.image(img, x, y, w, h, r);
    return true;
}

function fallback(p, d, x, y, w, h, side) {
    p.round(x, y, w, h, 4, mix(ink, d.accent, 0.16));
    if (!side) {
        p.txt(d.tag, x + w / 2, y + h * 0.25, 1.37, d.accent, 'center');
        p.round(x + w * 0.45, y + h * 0.43, w * 0.1, 0.6, 0.3, d.accent);
    }
    p.txt(
        d.title,
        x + w / 2,
        y + h * (side ? 0.4 : 0.54),
        Math.min(side ? 1.57 : 2.8, (w * 0.87) / (d.title.length * 4)),
        white,
        'center'
    );
}

function menu(p, a, bank) {
    const i = a.index,
        c = p.cx,
        d = catalog[i],
        w = p.w,
        tint = d.accent;
    const mid = coverWidth(w),
        h = (mid * 82) / 216,
        margin = Math.max(7, (w - 400) / 2);
    const wing = Math.min(84, (w - mid) / 2 - margin - 8),
        y = 65;
    p.clear(0x09111d);
    p.fade(0, 132, mix(0x101826, tint, 0.055), 0x060c15, 36);
    p.box(0, 21, w, 0.28, 0xc7e4ff, 0.14);
    if (!image(p, bank, 501, margin, 2, 73, 16, 0)) p.txt('Games', margin, 5, 2.18, white);
    const best = a.records[d.id];
    if (best > 0) {
        p.txt('BEST ' + best, w - margin - 50, 7.3, 1.23, tint, 'right');
        p.box(w - margin - 44, 5.2, 0.35, 10, 0xe7f1ff, 0.25);
    }
    p.txt(two(i + 1), w - margin - 39, 6.1, 1.61, white);
    p.txt('/ ' + two(count), w - margin, 7.3, 1.19, 0xb5c4d5, 'right');
    for (const sign of [-1, 1]) {
        const j = wrap(i + sign, count),
            adj = catalog[j],
            height = (wing * 65) / 84;
        const x = sign < 0 ? margin : w - margin - wing;
        const off = y - height / 2;
        p.round(x - 0.7, off - 0.7, wing + 1.4, height + 1.4, 4.7, 0x394465);
        if (!image(p, bank, adj.art + 100, x, off, wing, height, 4)) fallback(p, adj, x, off, wing, height, true);
        p.round(x, off, wing, height, 4, 0x081526, 0.24);
        if (a.resumable(j)) p.dot(x + wing - 5, off + 5, 1.46, adj.accent);
        const u = x + wing / 2,
            cy = y + height / 2 + 6;
        p.line(u - 1.2 * sign, cy - 1.6, u + 1.2 * sign, cy, 0.58, 0x9daec5);
        p.line(u + 1.2 * sign, cy, u - 1.2 * sign, cy + 1.6, 0.58, 0x9daec5);
    }
    const x = c - mid / 2,
        top = y - h / 2;
    const strength = Math.max(0, 1 - a.age / 0.18);
    p.round(x - 2.4, top - 2.4, mid + 4.8, h + 4.8, 6.8, tint, 0.08 + strength * 0.1);
    p.round(x - 0.8, top - 0.8, mid + 1.6, h + 1.6, 4.9, tint);
    if (!image(p, bank, d.art, x, top, mid, h, 4.25)) fallback(p, d, x, top, mid, h, false);
    if (a.resumable(i)) {
        p.round(x + mid - 49, top + 4, 45, 10, 2.1, ink, 0.89);
        p.dot(x + mid - 44, top + 9, 1.55, tint);
        p.txt('PAUSED', x + mid - 39.5, top + 6.1, 1.17, white);
    }
    for (let n = 0; n < count; n++) {
        const dx = (n - (count - 1) / 2) * 6.6 + (n === i ? 0 : n < i ? -1.8 : 1.8);
        if (n === i) p.round(c + dx - 3.65, 110.7, 7.3, 1.95, 1, tint);
        else p.dot(c + dx, 111.67, 0.91, 0x627288);
    }
    const resume = a.resumable(i);
    if (!image(p, bank, resume ? 503 : 502, c - 90, 115.1, 180, 14.4, 0)) {
        p.txt('TURN TO BROWSE   PRESS TO ' + (resume ? 'RESUME' : 'PLAY'), c, 119, 1.19, white, 'center');
    }
}

function returnButton(p) {
    const x = p.w - 39.5,
        y = 114;
    p.round(x, y, 36, 14.4, 3.5, ink, 0.88);
    for (let i = 0; i < 4; i++)
        p.round(x + 3.3 + (i % 2) * 3.5, y + 3.95 + Math.floor(i / 2) * 3.5, 2.85, 2.85, 0.52, white);
    p.txt('GAMES', x + 12.55, y + 4.5, 1.05, white);
}
function hud(p, g, d, bank) {
    const c = p.cx;
    function badge(x, title, n, accent) {
        p.round(x, 3.5, 44, 16, 3.5, ink, 0.87);
        p.txt(title, x + 3, 6.1, 0.89, accent);
        p.txt(n, x + 40.7, 10.85, 1.26, white, 'right');
    }
    badge(3.5, 'SCORE', g.score, d.accent);
    badge(p.w - 47.5, 'BEST', g.best, 0xffce72);
    if (g.state === 'ready') {
        const box = Math.min(222, p.w - 92),
            h = box / 8.6;
        p.round(c - box / 2, 128 - h, box, h, 4.5, 0x071323, 0.96);
        if (!image(p, bank, 200 + d.art, c - box / 2, 128 - h, box, h, 4.5)) {
            p.txt('PRESS TO START', c, 128 - h + 3.5, 1.39, d.accent, 'center');
            p.txt(d.hint, c, 128 - h * 0.43, Math.min(1.02, (box - 8) / (d.hint.length * 4)), white, 'center');
        }
    }
    if (g.state === 'over' && g.time - g.deadAt > 0.32) {
        p.box(0, 0, p.w, 132, 0x010612, 0.32);
        p.round(c - 76, 28, 152, 80, 6, 0x040d16, 0.36);
        p.round(c - 76, 25, 152, 80, 6, ink, 0.97);
        p.txt(d.title, c, 33, 1.38, d.accent, 'center');
        const reason = g.death || 'FINISHED';
        p.txt(reason, c, 46, Math.min(2.43, 134 / (4 * reason.length)), white, 'center');
        const line = 'SCORE ' + g.score + (g.newBest ? '   NEW BEST!' : '   BEST ' + g.best);
        p.txt(line, c, 65, Math.min(1.51, 134 / (line.length * 4)), g.newBest ? 0xffdc8a : 0xb9cce3, 'center');
        p.round(c - 61, 81, 122, 16, 3.1, d.accent);
        p.txt('PRESS TO PLAY AGAIN', c, 85.5, 1.36, ink, 'center');
    }
}

class Arcade {
    constructor(data, seed) {
        data = data || {};
        this.seed = seed;
        this.index = Math.max(
            0,
            catalog.findIndex(d => d.id === data.last)
        );
        this.records = {};
        this.sessions = [];
        this.menu = true;
        this.paused = false;
        this.age = 0;
        this.dirty = false;
        for (const d of catalog) this.records[d.id] = scoreOf(data.scores && data.scores[d.id]);
        this.records.lanehop = Math.max(this.records.lanehop, scoreOf(data.best));
    }
    get def() {
        return catalog[this.index];
    }
    get current() {
        return this.sessions[this.index];
    }
    resumable(i) {
        return !!(this.sessions[i] && this.sessions[i].state === 'playing');
    }
    collect() {
        const g = this.current;
        if (!g) return;
        const best = scoreOf(Math.max(g.best, g.score));
        if (best > this.records[this.def.id]) {
            this.records[this.def.id] = best;
            this.dirty = true;
        }
    }
    snapshot() {
        this.collect();
        return { best: this.records.lanehop, last: this.def.id, scores: Object.assign({}, this.records) };
    }
    play() {
        if (this.paused || !this.menu) return;
        const g =
            this.current || (this.sessions[this.index] = create(this.index, this.records[this.def.id], this.seed));
        if (g.state === 'over') {
            const best = this.records[this.def.id];
            g.reset();
            g.best = best;
        }
        g.pause(false);
        this.menu = false;
        this.age = 0;
        this.dirty = true;
    }
    home() {
        if (this.menu) return;
        this.collect();
        this.current.pause(true);
        this.menu = true;
        this.age = 0;
    }
    pause(on) {
        this.paused = !!on;
        if (this.current) this.current.pause(this.menu || this.paused);
    }
    input(dir, source, n) {
        if (this.paused) return;
        if (dir === 'menu') return this.home();
        if (this.menu) {
            if (dir === 'press') return this.play();
            const step = dir === 'left' || dir === 'forward' ? -1 : 1;
            this.index = wrap(this.index + step * (n || 1), count);
            this.age = 0;
            return;
        }
        const g = this.current;
        if (dir === 'press') g.press();
        else if (this.def.id === 'orchard' && source !== 'dial' && g.state === 'playing') g.face(dir);
        else {
            const multi = ['powergrid', 'pairs', 'pocketputt', 'moondrop', 'deepcatch', 'tidal', 'nightshift'];
            const steps = multi.indexOf(this.def.id) >= 0 ? Math.min(8, n || 1) : 1;
            for (let i = 0; i < steps; i++) g.move(dir);
        }
        this.collect();
    }
    tap(x, y, w) {
        if (this.paused) return;
        const c = w / 2;
        if (this.menu) {
            const b = coverWidth(w) / 2;
            return this.input(x < c - b ? 'left' : x > c + b ? 'right' : 'press', 'touch');
        }
        if (inReturn(x, y, w)) return this.home();
        if (this.current.state === 'playing') {
            const id = this.def.id;
            if (id === 'pairs' || id === 'powergrid') {
                const card = id === 'pairs',
                    cols = card ? 6 : 8,
                    rows = card ? 3 : 4;
                const ix = Math.floor((x - c) / (card ? 34 : 24) + cols / 2),
                    iy = Math.floor((y - (card ? 66 : 65)) / (card ? 30 : 24) + rows / 2);
                if (ix < 0 || ix >= cols || iy < 0 || iy >= rows) return;
                this.current.cursor = iy * cols + ix;
            }
            if (id === 'tidal' && y > 78) {
                this.current.desired = clamp(x - c, -80, 80);
                if (this.current.live) return;
            }
            if (id === 'deepcatch' && y < 34) {
                this.current.goal = clamp(x - c, -105, 105);
                return;
            }
        }
        this.input('press', 'touch');
    }
    swipe(dx, dy) {
        if (Math.abs(dx) > Math.abs(dy)) {
            const right = this.menu ? dx < 0 : dx > 0;
            this.input(right ? 'right' : 'left', 'touch');
        } else this.input(dy < 0 ? 'forward' : 'back', 'touch');
    }
    update(dt) {
        if (this.paused) return;
        this.age += dt;
        if (this.menu) return;
        const end = this.current.update(dt);
        this.collect();
        return end;
    }
    draw(o, w, bank) {
        const p = new Paint(o.reset(w), w);
        if (this.menu) menu(p, this, bank);
        else {
            const g = this.current;
            if (this.def.id === 'lanehop') draw.frame(o, g, w);
            else {
                g.draw(p);
                g.paintFx(p);
                hud(p, g, this.def, bank);
            }
            returnButton(p);
        }
        return o;
    }
}
module.exports = { Arcade, catalog, create };
