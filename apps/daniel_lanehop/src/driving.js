'use strict';
const { Round } = require('./round.js');
const { mix, hash, clamp, wrap } = require('./art.js');

const COATS = [0x08b8e8, 0xfbb742, 0xb5c1d9, 0xdd375d, 0x9861ea, 0x30d8b9];
// Tapered arches, split taillamps, inset glass and a dark diffuser. Scale
// and tyre contact point are shared by traffic and the player's coupe.
function coupe(p, x, y, k, color, style) {
    const X = u => x + u * k,
        Y = v => y + v * k;
    const b = (u, v, w, h, c, a) => p.box(X(u), Y(v), w * k, h * k, c, a);
    const trap = (u, v, r, s, c) => p.q(X(-u), Y(v), X(u), Y(v), X(r), Y(s), X(-r), Y(s), c);
    const top = style === 1 ? -16 : style === 2 ? -11 : -13.6;
    p.oval(x, Y(-0.8), 16 * k, 2.8 * k, 0x03061c, 0.7);
    for (const d of [-1, 1]) {
        b(d * 9 - 2.4, -6, 4.8, 6, 0x100f27);
        b(d * 11.7 - 1, -10, 2, 1.5, mix(color, 0x252243, 0.34));
    }
    trap(7.6, top, 12.2, -7, color);
    trap(7.2, top + 0.86, 9.7, -8, 0x171d39);
    trap(6.5, top + 1.45, 8.1, -9, 0x2e426d);
    p.q(X(-6), Y(top + 1.4), X(1), Y(top + 1.4), X(-4), Y(-8.6), X(-8), Y(-8.6), 0xff9ea8, 0.37);
    b(-7.5, top, 15, 0.77, mix(color, 0xffffff, 0.7));
    trap(12.5, -8.5, 11, -1.5, mix(color, 0x080722, 0.24));
    trap(11.9, -8.5, 12.4, -6.4, color);
    b(-10.8, -3.15, 21.6, 2.4, 0x181833);
    b(-9.5, -2.82, 19, 0.45, 0x676583);
    b(-3.1, -4.7, 6.2, 2.45, 0xffefcc);
    b(-2.1, -4.1, 4.3, 0.8, 0x34354a);
    b(-0.85, -6.9, 1.7, 1.6, 0xe6f3ff);
    b(-0.44, -6.8, 0.9, 1.2, 0x3586eb);
    for (const d of [-1, 1]) {
        b(d * 8.2 - 3.6, -6.7, 7.2, 2, 0x631a3a);
        b(d * 8.2 - 3.25, -6.56, 6.5, 1.05, 0xff243e);
        b(d * 8.2 - 3.25, -6.49, 6.5, 0.48, 0xffc697);
        b(d * 10 - 0.5, -6.6, 1, 1.9, 0xff5a49);
        b(d * 7.8 - 1.45, -2.3, 2.9, 1.1, 0x798497);
        b(d * 7.8 - 1, -2, 2, 0.65, 0x060a17);
        if (style === 2) b(d * 6 - 0.6, -10.2, 1.2, 2.4, 0x1b2036);
    }
    if (style === 2) b(-11, -10.5, 22, 0.95, 0x191f36);
}

class NightShift extends Round {
    init() {
        this.lane = 1;
        this.x = 1;
        this.boost = 0;
        this.distance = 0;
        this.traffic = [];
        this.rings = [];
        this.cool = 0;
        this.last = 2;
        for (let i = 0; i < 6; i++) this.row(0.66 - 0.43 * i);
    }
    row(z) {
        const safe = clamp(this.last + (this.random() < 0.5 ? -1 : 1), 0, 3);
        const open = this.last;
        this.last = safe;
        const choices = [0, 1, 2, 3].filter(i => i !== safe && (this.score > 24 || i !== open));
        const n = this.random() < 0.52 ? 1 : 2;
        for (let i = 0; i < Math.min(n, 2); i++) {
            const lane = choices.splice(Math.floor(this.random() * choices.length), 1)[0];
            this.traffic.push({
                z,
                lane,
                style: Math.floor(this.random() * 3),
                c: COATS[Math.floor(this.random() * COATS.length)]
            });
        }
        this.rings.push({ lane: safe, z });
    }
    control(dir, first) {
        if (dir === 'left' || dir === 'right') this.lane = clamp(this.lane + (dir === 'left' ? -1 : 1), 0, 3);
        else if (!first && (dir === 'press' || dir === 'forward') && !this.cool) {
            this.boost = 1.6;
            this.cool = 4.5;
        }
    }
    step(h) {
        this.boost = Math.max(0, this.boost - h);
        this.cool = Math.max(0, this.cool - h);
        const travel = h * (0.245 + Math.min(0.24, this.score * 0.0028)) * (this.boost ? 1.48 : 1);
        this.distance += travel;
        this.x += clamp(this.lane - this.x, -h * 6.6, h * 6.6);
        for (const car of this.traffic) {
            car.z += travel;
            if (Math.abs(car.z - 1) < 0.083 && Math.abs(car.lane - this.x) < 0.59) {
                this.burst((this.x - 1.5) * 39, 103, 0xff753f, 34);
                return this.finish('FENDER BENDER');
            }
            if (car.z > 1.09 && !car.past) {
                car.past = true;
                this.points(this.boost ? 2 : 1);
            }
        }
        this.traffic = this.traffic.filter(q => q.z < 1.5);
        for (const c of this.rings) {
            c.z += travel;
            if (!c.hit && Math.abs(c.z - 1) < 0.072 && Math.abs(c.lane - this.x) < 0.47) {
                c.hit = true;
                this.points(3);
                this.burst((this.x - 1.5) * 39, 100, 0x60f6ff);
            }
        }
        if (this.rings[0].z > 1.5) {
            this.rings.shift();
            this.row(this.rings[this.rings.length - 1].z - 0.43);
        }
    }
    draw(p) {
        const t = this.distance,
            c = p.cx,
            w = p.w;
        p.clear(0x151233);
        p.fade(0, 54, 0x150c3b, 0xec5996, 36);
        p.stars(this.time, 60);
        p.sun(c + 57, 31, 19, 0xff855d);
        for (let i = 0; i < 5; i++) p.box(c + 37, 32 + i * 3.6, 40, 0.75 + i * 0.24, 0x9c3983);
        p.ridge(57, 24, 22, 0x754179, Math.sin(t) * 24, 55);
        for (let k = 0; k < 2; k++) {
            for (let i = 0; i < w / 10 + 4; i++) {
                const x = i * 10 - 23 + Math.sin(t * 0.63) * (4 + k * 8),
                    h = 7 + hash(i + 80 * k) * 26;
                const y = 54 + 5 * k - h,
                    b = k ? 0x1d2443 : 0x423064;
                p.box(x, y, 10.5, 52, b);
                if (i % 4 === 2) {
                    p.box(x + 1, y - 4, 5, 4, b);
                    p.box(x + 3.3, y - 9, 0.55, 7, b);
                    p.box(x + 3.1, y - 9, 0.9, 1, 0xff578e);
                }
                p.box(x, y, 9, 0.6, i % 3 === 1 ? 0xff5b98 : 0x51c7eb, 0.66);
                for (let j = 0; j < 7; j++)
                    if (hash(i * 12 + j * 3) > 0.25)
                        p.box(
                            x + 1 + hash(i + j) * 2,
                            y + 2 + j * 3.6,
                            2 + hash(i * 3 + j) * 4,
                            0.6,
                            j % 3 === 2 ? 0xffc773 : 0x87b8ff,
                            0.7
                        );
            }
        }
        p.box(0, 54, w, 80, 0x181331);
        const center = z => c + Math.sin(t * 1.32 + z) * 29 * (1 - z) * (1 - z);
        const width = z => 6 + 33 * z;
        const X = (i, z) => center(z) + i * width(z);
        const Y = z => 54 + 57 * z * z;
        const strip = (l, r, z, u, color, a) =>
            p.q(X(l, z), Y(z), X(r, z), Y(z), X(r, u), Y(u), X(l, u), Y(u), color, a);
        for (let i = 0; i < 30; i++) {
            const z = i * 0.044,
                u = z + 0.0448;
            strip(-5.6, 5.6, z, u, 0x321540);
            strip(-2.18, 2.18, z, u, mix(0x4c3d6d, 0x161d35, z));
            for (const side of [-1, 1]) {
                strip(side * 2.03, side * 2.07, z, u, 0xf0deed);
                strip(side * 2.15, side * 2.3, z, u, 0xfc4581);
                strip(side * 2.3, side * 2.58, z, u, 0xff5d86, 0.12);
                strip(side * 2.8, side * 3.3, z, u, 0x8a407d, 0.29);
            }
        }
        for (let j = 0; j < 11; j++) {
            const z = wrap(t + j * 0.12, 1.32);
            for (let lane = -1; lane <= 1; lane++) strip(lane - 0.027, lane + 0.027, z, z + 0.06, 0xc0d6ed, 0.8);
        }
        for (let j = 0; j < 6; j++)
            for (const side of [-1, 1]) {
                const z = wrap(t + j * 0.22, 1.32),
                    x = X(side * 2.45, z),
                    y = Y(z),
                    u = x - 19 * z * side,
                    v = y - z * 58;
                if (z < 0.035) continue;
                p.line(x, y, x, v + 5 * z, 2.3 * z, 0x182038);
                p.line(x, v + 5 * z, u, v, 1.9 * z, 0x182038);
                p.line(u, v + z, u + 10 * z * side, v + 3.6 * z, 2.5 * z, 0xffb77b);
                p.oval(u, v, 18 * z, 6 * z, 0xff9950, 0.18);
                p.dot(x, y, 2.5 * z, 0x63e9ff);
            }
        for (const a of this.rings)
            if (a.z > 0.04 && !a.hit) {
                const x = X(a.lane - 1.5, a.z),
                    y = Y(a.z),
                    r = 5.4 * a.z;
                p.dot(x, y - r, r * 1.6, 0x04e3fd, 0.24);
                p.ring(x, y - r, r, r * 0.27, 0x71ffff);
                p.line(x - r * 0.24, y - r, x + r * 0.24, y - r, 0.8, 0xffffcf);
            }
        for (let i = this.traffic.length - 1; i >= 0; i--) {
            const a = this.traffic[i];
            if (a.z < 0.025) continue;
            const x = X(a.lane - 1.5, a.z),
                y = Y(a.z);
            for (const d of [-1, 1]) p.oval(x + d * 8 * a.z, y + 3 * a.z, 3 * a.z, 7 * a.z, 0xff3571, 0.17);
            coupe(p, x, y, 0.09 + a.z * 1.03, a.c, a.style);
        }
        const x = X(this.x - 1.5, 1);
        p.q(x - 13, 104, x + 13, 104, x + 42, 63, x - 42, 63, 0xfffaac, 0.06);
        p.oval(x, 112, 22, 4, 0x35bcff, 0.46);
        coupe(p, x, 111, 1.25, 0x2688f4, 2);
        if (this.boost)
            for (const d of [-1, 1]) {
                p.tri(
                    x + d * 10 - 2,
                    109,
                    x + d * 10 + 2,
                    109,
                    x + d * 10,
                    120 + Math.sin(this.time * 72) * 4,
                    0x66eaff
                );
                p.dot(x + d * 10, 110, 1.5, 0xffffff);
            }
        if (p.cover) return;
        p.round(c - 24, 120, 48, 4, 2, 0x0b0e21);
        p.round(c - 23, 121, 46 * (1 - this.cool / 4.5), 2, 1, 0x76eff8);
    }
}

class MoonDrop extends Round {
    init() {
        this.level = 0;
        this.land();
    }
    land() {
        this.level++;
        this.x = this.level % 2 ? -45 : 45;
        this.y = 28;
        this.vx = 0;
        this.vy = 1;
        this.fuel = 100;
        this.angle = 0;
        this.flame = 0;
        this.pad = (this.level % 2 ? 1 : -1) * (19 + 45 * this.random());
        this.padW = Math.max(22, 46 - this.level * 2);
        this.hold = 0;
    }
    control(dir, first) {
        if (this.hold) return;
        if (dir === 'left' || dir === 'right')
            this.angle = clamp(this.angle + (dir === 'left' ? -1 : 1) * 0.16, -0.96, 0.96);
        else if (dir === 'back') this.angle = 0;
        else if (!first && this.fuel > 0) {
            this.vx += Math.sin(this.angle) * 12;
            this.vy -= Math.cos(this.angle) * 12;
            this.flame = 0.22;
            this.fuel = Math.max(0, this.fuel - 4);
        }
    }
    step(h) {
        if (this.hold > 0) {
            this.hold -= h;
            if (this.hold <= 0) this.land();
            return;
        }
        this.flame = Math.max(0, this.flame - h);
        this.vy += 9 * h;
        this.vx *= 0.999;
        this.y += this.vy * h;
        this.x += this.vx * h;
        if (Math.abs(this.x) > 112 || this.y < 6) return this.finish('LOST IN ORBIT');
        if (this.y >= 103) {
            this.y = 103;
            this.burst(this.x, 109, 0xf3d0ac, 20);
            if (Math.abs(this.x - this.pad) > this.padW / 2 - 4) this.finish('MISSED THE PAD');
            else if (Math.abs(this.vx) > 8 || Math.abs(this.vy) > 14 || Math.abs(this.angle) > 0.38)
                this.finish('HARD LANDING');
            else {
                this.points(30 + this.fuel);
                this.angle = 0;
                this.vy = this.vx = 0;
                this.hold = 1.6;
            }
        }
    }
    draw(p) {
        const c = p.cx,
            t = this.time;
        p.clear(0x0b142c);
        p.fade(0, 110, 0x0b0c24, 0x474377);
        p.stars(t, 122);
        const bx = c + 78,
            by = 37;
        p.sun(bx, by, 24, 0x337ba1);
        p.dot(bx, by, 23, 0x35678c);
        p.oval(bx - 7, by - 9, 11, 5, 0x75c9b2);
        p.oval(bx - 1, by - 2, 8, 7, 0x75c9b2);
        p.oval(bx - 3, by + 6, 4, 6, 0x75c9b2);
        p.oval(bx + 12, by + 11, 4, 3, 0x7ac8b3);
        p.oval(bx + 2, by - 7, 19, 1.6, 0xd4edff, 0.7);
        p.oval(bx - 7, by + 9, 13, 1.3, 0xd4edff, 0.63);
        p.dot(bx + 7, by + 4, 20, 0x172a60, 0.54);
        p.ridge(115, 25, 34, 0x565482, 6, 324);
        p.ridge(120, 18, 28, 0x78749b, 0, 102);
        p.fade(110, 22, 0xb2a3ae, 0x706c91, 14);
        for (let i = 0; i < 35; i++) {
            const x = hash(i + 46) * p.w,
                y = 112 + hash(i + 76) * 21,
                w = hash(i + 81) * 8 + 1;
            p.oval(x, y, w, w * 0.3, 0xc6b7bb);
            p.oval(x, y - 0.65, w, w * 0.28, 0x5a547d);
        }
        const x = c + this.x,
            y = this.y,
            px = c + this.pad,
            w = this.padW;
        p.box(px - w / 2, 109, w, 3.3, 0x182337);
        p.box(px - w / 2, 109, w, 1, 0x50e7af);
        for (const d of [-1, 1]) {
            p.box(px + (d * w) / 2 - 0.6, 104, 1.2, 6, 0x19213e);
            p.dot(px + (d * w) / 2, 104, 1.1, 0xffd862);
            p.dot(px + (d * w) / 2, 104, 3.5, 0xffdc64, 0.3 + Math.sin(t * 6) * 0.2);
            p.txt(d > 0 ? '+' : '+', c + d * 112, 109, 1.1, 0xffac7f, 'center');
        }
        const s = Math.sin(this.angle),
            co = Math.cos(this.angle);
        const X = (a, b) => x + a * co - b * s,
            Y = (a, b) => y + a * s + b * co;
        const line = (a, b, u, v, d, color) => p.line(X(a, b), Y(a, b), X(u, v), Y(u, v), d, color);
        if (this.flame > 0) {
            p.tri(
                X(-2, 4),
                Y(-2, 4),
                X(2, 4),
                Y(2, 4),
                X(0, 11 + this.flame * 20),
                Y(0, 11 + this.flame * 20),
                0xf79c39
            );
            line(0, 4, 0, 10, 1.5, 0xfff6b5);
        }
        for (const d of [-1, 1]) {
            line(d * 3, 1, d * 6, 6, 0.97, 0xffd274);
            line(d * 4, 6, d * 8, 6, 1.4, 0x171a2e);
            line(d * 5, -3, d * 5, 2, 2.7, 0xffa838);
        }
        line(0, -4, 0, -8, 0.6, 0xd9eafa);
        p.dot(X(0, -8), Y(0, -8), 0.9, 0xff785e);
        line(0, -3, 0, 4, 8.3, 0xe5e8f1);
        line(-4, 3.4, 4, 3.4, 1.8, 0x1c293f);
        p.dot(X(0, -2), Y(0, -2), 3.4, 0x23375b);
        p.dot(X(0.4, -2.8), Y(0.4, -2.8), 1.6, 0x86e2ff);
        if (p.cover) return;
        p.txt('FUEL', c - 59, 7, 1, 0xd4e4ff);
        p.box(c - 38, 7, 29, 5, 0x20273e);
        p.box(c - 38, 7, 0.29 * this.fuel, 5, this.fuel < 20 ? 0xff644e : 0xffc241);
        const speed = n => (n < 0 ? '-' : '+') + Math.round(Math.abs(n));
        p.txt('X ' + speed(this.vx), c + 2, 7, 1, Math.abs(this.vx) <= 8 ? 0x80ffb6 : 0xff9563);
        p.txt('Y ' + speed(this.vy), c + 31, 7, 1, Math.abs(this.vy) <= 14 ? 0x80ffb6 : 0xff9563);
        if (this.hold) p.txt('SOFT LANDING', c, 55, 2, 0x80ffb6, 'center');
    }
}
module.exports = { NightShift, MoonDrop };
