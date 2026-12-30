'use strict';
const { Round } = require('./round.js');
const { TAU, wrap, mix, clamp, hash } = require('./art.js');

// Match a sweeping radio dial to a coloured arc. A centre hit earns
// extra points. One missed window never costs more than one life.
class SignalLock extends Round {
    init() {
        this.theta = -Math.PI / 2;
        this.sense = 1;
        this.hits = this.combo = this.flash = 0;
        this.lives = 3;
        this.message = '';
        this.target(2);
    }
    target(distance) {
        this.speed = Math.min(4.55, 1.55 + this.hits * 0.112);
        this.span = Math.max(0.32, 0.58 - this.hits * 0.015);
        this.left = distance || 1.9 + this.random() * 3.32;
        this.goal = this.theta + this.sense * this.left;
    }
    judge() {
        const gap = Math.abs(this.left);
        if (gap <= this.span) {
            const perfect = gap <= this.span * 0.29;
            this.combo++;
            this.hits++;
            this.points((perfect ? 20 : 10) + Math.min(10, this.combo - 1));
            this.message = perfect ? 'PERFECT' : 'LOCKED';
            this.burst(37 * Math.cos(this.theta), 66 + 37 * Math.sin(this.theta), 0xffd066, 14);
        } else {
            this.combo = 0;
            this.message = this.left > 0 ? 'EARLY' : 'LATE';
            if (--this.lives === 0) return this.finish('SIGNAL LOST');
        }
        this.sense *= -1;
        this.flash = 0.48;
        this.target();
    }
    control(dir, first) {
        if (!first && dir === 'press' && this.flash < 0.36) this.judge();
    }
    step(dt) {
        this.flash = Math.max(0, this.flash - dt);
        if (this.flash > 0.36) return;
        const d = dt * this.speed;
        this.left -= d;
        this.theta += this.sense * d;
        if (this.left < -this.span - 0.06) this.judge();
    }
    draw(p) {
        const c = p.cx,
            y = 66,
            t = this.time;
        p.clear(0x07132a);
        p.fade(0, 132, 0x07102a, 0x133345);
        for (let i = -25; i <= 25; i++) p.box(c + i * 10, 0, 0.2, 132, 0x82baff, 0.08);
        for (let r = 0; r <= 13; r++) p.box(0, 6 + r * 10, p.w, 0.2, 0x82baff, 0.08);
        const live = Math.abs(this.left) <= this.span;
        const tone = live ? 0xffe081 : 0x79ffd1;
        for (const side of [-1, 1]) {
            for (let i = 0; i < 60; i++) {
                const x = c + side * (55 + i * 2.9);
                const a =
                    1 + Math.abs(Math.sin(i * 0.36 + t * 4)) * (3 + Math.pow(Math.sin(t * 1.5 - i * 0.095), 4) * 18);
                p.round(x - 0.8, y - a, 1.6, a * 2, 0.8, tone, (0.48 - 0.005 * i) * (live ? 1.65 : 1));
            }
            p.line(c + side * 66, 40, c + side * 110, 40, 0.48, tone, 0.4);
            p.line(c + side * 66, 92, c + side * 110, 92, 0.48, tone, 0.4);
        }
        p.txt('CHAIN', c - 88, 30, 1.12, 0xc0e1f8, 'center');
        p.txt('X' + this.combo, c - 88, 96, 1.9, 0xffffff, 'center');
        p.txt('LIVES', c + 88, 30, 1.12, 0xc0e1f8, 'center');
        if (!p.cover)
            for (let i = 0; i < 3; i++)
                p.round(c + 73 + i * 10.5, 97, 8, 4.2, 1.3, i < this.lives ? 0xff9866 : 0x364b5c);
        p.dot(c, y + 2, 54, 0x020918, 0.72);
        p.dot(c, y, 54, 0x203d57);
        p.dot(c, y, 53, 0x0a192d);
        for (let i = 0; i < 72; i++) {
            const a = (TAU * i) / 72,
                u = Math.cos(a),
                v = Math.sin(a),
                r = i % 6 ? 48.9 : 46.5;
            p.line(c + u * r, y + v * r, c + u * 51, y + v * 51, i % 6 ? 0.38 : 1.03, i % 6 ? 0x5c808f : 0xe5f5ff);
        }
        p.dot(c, y, 44, 0x27445e);
        p.dot(c, y, 32, 0x09192b);
        p.ring(c, y, 43, 10, tone, this.goal - this.span, this.goal + this.span, 0.96);
        p.ring(c, y, 43, 10, 0xffffff, this.goal - this.span * 0.29, this.goal + this.span * 0.29, 0.9);
        for (let i = 0; i < 14; i++) {
            const a = this.theta - this.sense * i * 0.049;
            p.dot(c + 38 * Math.cos(a), y + 38 * Math.sin(a), 4 - i * 0.21, 0xfe7b61, 0.67 - i * 0.042);
        }
        const u = Math.cos(this.theta),
            v = Math.sin(this.theta);
        p.line(c + u * 29, y + v * 29, c + u * 46, y + v * 46, 2.4, 0xff725d);
        p.dot(c + u * 38, y + v * 38, 4.4, 0xff7b57);
        p.dot(c + u * 38, y + v * 38, 2.45, 0xfff9d6);
        p.ring(c, y, 27.5, 0.5, 0x416785);
        p.txt(this.hits, c, 54, 2.85, 0xeefaff, 'center');
        p.txt(
            this.flash > 0 ? this.message : live ? 'PRESS' : 'TUNING',
            c,
            73,
            1.14,
            this.flash && !this.combo ? 0xff9e75 : tone,
            'center'
        );
    }
}

const FISH = [0x7ddcff, 0xff8d57, 0x65ecbf, 0xffcf52];
function fish(p, x, y, k, d, s, t) {
    const color = FISH[s],
        dx = d * k;
    const tail = 2.9 * k + Math.sin(t * 7) * k;
    p.tri(x - dx * 3, y, x - dx * 8, y - tail, x - dx * 8, y + tail, color);
    p.tri(x - dx * 3, y - k * 1.8, x - dx * 0.8, y - k * 4.5, x + dx * 1.9, y - k * 2, color);
    p.oval(x, y, 5.8 * k, 3.2 * k, color);
    p.oval(x + dx * 0.6, y + 1.6 * k, 3.75 * k, 1.14 * k, 0xffffd5, 0.68);
    if (s === 1 || s === 3) {
        for (let i = 0; i < 2; i++)
            p.line(x - dx * (i * 2), y - k * 2.72, x - dx * (i * 2 + 1), y + k * 1.55, 1.02 * k, 0xfff8d3);
    }
    p.dot(x + dx * 3, y - 0.5 * k, 1.1 * k, 0xfff9df);
    p.dot(x + dx * 3.3, y - 0.5 * k, 0.65 * k, 0x10284d);
}
function jelly(p, x, y, t) {
    for (let i = 0; i < 4; i++) {
        const q = x - 4 + i * 2.6 + Math.sin(t * 3 + i);
        p.line(x - 4 + i * 2.6, y, q, y + 6 + Math.sin(t * 4 + i), 0.85, 0xef8dff);
    }
    p.dot(x, y - 1, 5.6, 0xf667df, 0.84);
    p.round(x - 6.8, y, 13.6, 2.25, 1.1, 0xffb0fa);
    p.oval(x - 1.3, y - 3.8, 2.3, 1.12, 0xffebf3);
}
class DeepCatch extends Round {
    init() {
        this.x = 0;
        this.goal = 0;
        this.y = 35;
        this.mode = 'idle';
        this.left = 60;
        this.net = null;
        this.flash = 0;
        this.fish = [];
        for (let i = 0; i < 18; i++) {
            const depth = i % 6,
                d = i % 2 ? 1 : -1,
                s = depth > 3 ? (i % 3 === 1 ? 3 : 2) : depth % 2;
            this.fish.push({
                x: -128 + wrap(i * 56, 284),
                base: 47 + depth * 12,
                y: 47 + depth * 12,
                v: d * (11 + s * 4 + this.random() * 10),
                s: i === 4 || i === 9 || i === 14 ? -1 : s,
                k: 0.92 + this.random() * 0.35
            });
        }
    }
    control(dir, first) {
        if (dir === 'left' || dir === 'right') this.goal = clamp(this.goal + (dir === 'left' ? -9 : 9), -105, 105);
        if (first) return;
        if ((dir === 'press' || dir === 'back') && this.mode === 'idle') this.mode = 'sink';
        else if ((dir === 'press' || dir === 'forward') && this.mode === 'sink') this.mode = 'lift';
    }
    step(dt) {
        this.left = Math.max(0, this.left - dt);
        if (!this.left) return this.finish('TIME UP');
        this.flash = Math.max(0, this.flash - dt);
        this.x += clamp(this.goal - this.x, -57 * dt, 57 * dt);
        if (this.mode === 'sink') {
            this.y += 57 * dt;
            if (this.y >= 115) this.mode = 'lift';
        } else if (this.mode === 'lift') {
            this.y = Math.max(35, this.y - (this.net ? 54 : 91) * dt);
            if (this.y <= 35) {
                if (this.net) {
                    const n = [10, 20, 30, 50][this.net.s];
                    this.points(n);
                    this.say = '+' + n;
                    this.flash = 1;
                    this.burst(this.x, 34, 0xffd957);
                    this.net.x = this.net.v < 0 ? 148 : -148;
                    this.net = null;
                }
                this.mode = 'idle';
            }
        }
        for (let i = 0; i < this.fish.length; i++) {
            const f = this.fish[i];
            if (f === this.net) continue;
            f.x = wrap(f.x + f.v * dt + 151, 302) - 151;
            f.y = f.base + Math.sin(this.time * 1.9 + i) * 2.6;
            if (this.mode !== 'idle' && Math.abs(f.x - this.x) < 6.2 * f.k && Math.abs(f.y - this.y) < 4.2 * f.k) {
                if (f.s < 0) {
                    this.burst(this.x, this.y, 0xff77da);
                    this.net = null;
                    this.left = Math.max(0, this.left - 3);
                    this.mode = 'lift';
                    this.say = 'STUNG -3S';
                    this.flash = 1;
                    f.x = f.v < 0 ? 150 : -150;
                } else if (this.mode === 'sink') {
                    this.mode = 'lift';
                    this.net = f;
                }
            }
        }
    }
    draw(p) {
        const c = p.cx,
            t = this.time,
            x = c + this.x,
            bob = 0.86 * Math.sin(t * 2.4);
        p.clear(0x52beca);
        p.fade(0, 33, 0x54cddd, 0xffe8a5, 22);
        p.sun(c + 63, 20, 9, 0xfff6b6);
        p.cloud(c - 67, 15, 0.83, 0xfffeec);
        p.cloud(c + 94, 9, 0.55, 0xf4fff4);
        p.ridge(35, 18, 15, 0x4597a2, 0, 357);
        p.ridge(36, 20, 10, 0x286e80, 0, 196);
        p.fade(32, 100, 0x098f9d, 0x062341, 62);
        for (let i = -6; i < 8; i++) {
            const u = c + i * 40 + 5 * Math.sin(t * 0.39 + i);
            p.q(u, 32, u + 11, 32, u - 18, 124, u - 53, 124, 0x75f4ec, 0.054);
        }
        for (let i = 0; i < 95; i++) {
            const a = hash(i * 3 + 43) * p.w,
                b = 34 + hash(516 + i) * 85;
            p.dot(a + Math.sin(t + i) * 2, b, hash(i + 321) * 0.53 + 0.14, 0xe9fffc, 0.35);
        }
        for (let i = 0; i < 36; i++) {
            const u = p.w * hash(i + 489),
                h = 9 + hash(i + 418) * 8;
            for (let j = -1; j <= 1; j++) {
                const a = u + j * 4,
                    b = 132 - h + (j ? 3 : 0);
                p.line(u, 132, a, b, 1.84, 0x167477);
                p.line(a, b, a + Math.sin(t + i + j) * 2, b - 5, 1.5, 0x299880);
            }
        }
        p.ridge(134, 12, 10, 0x09263a, 0, 64);
        for (let i = 0; i < 42; i++) {
            const u = wrap(p.w * hash(i + 71) + t * 4, p.w);
            p.box(u, 32 + hash(i + 300) * 4, 2 + 8 * hash(i + 120), 0.48, 0xafffe7, 0.6);
        }
        for (const f of this.fish) {
            if (f === this.net) continue;
            if (f.s < 0) jelly(p, c + f.x, f.y, t);
            else fish(p, c + f.x, f.y, f.k, Math.sign(f.v), f.s, t);
        }
        const deck = 31 + bob;
        p.q(x - 23, deck - 4, x + 1, deck - 4, x - 3, deck + 2, x - 20, deck + 2, 0xed5530);
        p.box(x - 23, deck - 5, 24, 1.6, 0xfff4ce);
        p.box(x - 19, deck - 12, 10, 7, 0xffde8a);
        p.box(x - 18, deck - 11, 3.1, 4, 0x185277);
        p.box(x - 13.5, deck - 11, 3.1, 4, 0x185277);
        p.box(x - 21, deck - 14, 13.5, 2, 0xbc4938);
        p.line(x - 15, deck - 14, x - 15, deck - 19, 0.82, 0x145278);
        p.tri(x - 15, deck - 19, x - 21, deck - 17, x - 15, deck - 16, 0xf55a40);
        p.line(x - 6, deck - 5, x, deck - 13, 1.24, 0x502d32);
        p.line(x, deck - 13, x, this.y, 0.41, 0xd9fdeb);
        p.ring(x - 1.6, this.y, 2, 0.63, 0xfff6d3, 0, 3.45);
        if (this.net) fish(p, x, this.y, this.net.k, 1, this.net.s, t);
        if (p.cover) return;
        if (this.flash) p.txt(this.say, x, 15, 1.55, 0x09263a, 'center');
        p.round(c - 17, 3, 34, 10, 3, 0x0a3451, 0.89);
        p.txt(Math.ceil(this.left) + ' SEC', c, 5.3, 1.12, this.left > 10 ? 0xfff9d5 : 0xff9368, 'center');
    }
}
module.exports = { SignalLock, DeepCatch };
