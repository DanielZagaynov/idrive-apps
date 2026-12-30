'use strict';
const { Round } = require('./round.js');
const { clamp, wrap, mix, hash } = require('./art.js');

// Alternating rails cut a real X/Z footprint. The discarded lip keeps the
// original surface colour and falls separately from the supported tower.
const FLOORS = [0x30547e, 0x277dab, 0x35b4b9, 0x62d5b6, 0xb3df8f, 0xffd274, 0xff9b69, 0xfc7871, 0xda6293, 0x995ba4];
class HighRise extends Round {
    init() {
        this.floors = [];
        for (let i = -6; i <= 0; i++) this.floors.push({ x: 0, z: 0, w: 44, d: 44, n: i });
        this.pieces = [];
        this.height = 0;
        this.phase = 0;
        this.combo = 0;
        this.flash = 0;
        this.spawn();
    }
    spawn() {
        const top = this.floors[this.floors.length - 1];
        this.axis = this.score % 2 ? 'z' : 'x';
        this.next = Object.assign({}, top, { n: top.n + 1 });
        this.phase = this.score ? -Math.PI / 2 : 0;
        this.next[this.axis] += Math.sin(this.phase) * 54;
    }
    control(dir, first) {
        if (first || (dir !== 'press' && dir !== 'forward')) return;
        const top = this.floors[this.floors.length - 1],
            m = this.next;
        const a = this.axis,
            size = a === 'x' ? 'w' : 'd',
            diff = m[a] - top[a];
        let amount = Math.abs(diff);
        if (amount >= top[size] - 0.35) {
            this.pieces.push(Object.assign({ vy: 3, shift: Math.sign(diff) * 28, axis: a, drop: 0 }, m));
            this.next = null;
            this.finish('MISSED THE ROOF');
            return;
        }
        if (amount < 2.1) {
            m[a] = top[a];
            this.combo++;
            this.flash = 0.52;
            if (this.combo % 3 === 0) m[size] = Math.min(44, m[size] + 3);
            this.burst(0, 59, 0xffed9c, 18);
        } else {
            this.combo = 0;
            const cut = Object.assign({ vy: 2, shift: Math.sign(diff) * 26, axis: a, drop: 0 }, m);
            cut[size] = amount;
            cut[a] += (Math.sign(diff) * (m[size] - amount)) / 2;
            this.pieces.push(cut);
            m[a] -= diff / 2;
            m[size] -= amount;
        }
        this.floors.push(m);
        if (this.floors.length > 15) this.floors.shift();
        this.points(1);
        this.spawn();
    }
    step(h) {
        this.phase += h * (1.45 + Math.min(2.1, this.score * 0.055));
        const top = this.floors[this.floors.length - 1];
        this.next[this.axis] = top[this.axis] + 54 * Math.sin(this.phase);
        this.height += (this.score - this.height) * Math.min(1, 8 * h);
        this.flash = Math.max(0, this.flash - h);
        for (const chunk of this.pieces) {
            chunk.vy += 170 * h;
            chunk.drop += chunk.vy * h;
            chunk[chunk.axis] += chunk.shift * h;
        }
        this.pieces = this.pieces.filter(b => b.drop < 110);
    }
    draw(p) {
        const t = this.time,
            w = p.w,
            c = p.cx;
        p.clear(0x352f64);
        p.fade(0, 87, 0x373577, 0xf79984);
        p.fade(83, 49, 0xf79984, 0xf5bb85);
        p.sun(c + 85, 48, 21, 0xffde96);
        for (let i = 0; i < 6; i++) {
            const x = wrap(i * 89 + t * 2, w + 80) - 40,
                y = 25 + hash(i + 3) * 36;
            p.oval(x, y, 16 + 7 * hash(i), 1.3, 0xffded4, 0.34);
            p.oval(x - 7, y - 1.6, 7, 1.2, 0xffded4, 0.33);
        }
        const rise = Math.min(28, this.height * 2.5);
        p.ridge(81 + rise, 27, 19, 0xbf7188, 0, 276);
        for (let j = 0; j < 3; j++) {
            const b = [0x925e83, 0x57416a, 0x282b50][j];
            for (let i = 0, x = -8; x < w; i++) {
                const n = i + 100 * j,
                    ww = 9 + hash(n + 12) * 13;
                const y = 65 + j * 16 + rise + hash(n + 90) * 28 - (i % 7 ? 0 : 16);
                p.box(x, y, ww, 100, b);
                p.box(x, y, ww * 0.23, 100, mix(b, 0xff8c65, 0.26));
                if (i % 3 === 1) {
                    p.box(x + ww * 0.35, y - 4, ww * 0.5, 5, b);
                    p.box(x + ww * 0.6, y - 11, 0.68, 8, b);
                }
                if (j > 0)
                    for (let r = 0; r < 10; r++)
                        for (let k = 1; k < 4; k++)
                            if (hash(32 * n + 8 * r + k) > 0.68)
                                p.box(x + (ww * k) / 4, y + 3 + r * 4, 1.9, 1.25, 0xffc085, 0.8);
                x += ww - 0.1;
            }
        }
        const top = this.floors[this.floors.length - 1];
        const drawBlock = (b, moving) => {
            const x = c + (b.x - b.z - top.x + top.z) * 1.05,
                y = 74 + (b.x + b.z - top.x - top.z) * 0.34 + (this.height - b.n) * 7 + (b.drop || 0);
            const w = b.w * 1.05,
                d = b.d * 1.05,
                h = b.w * 0.34,
                l = b.d * 0.34;
            const A = x + (d - w) / 2,
                B = y - (h + l) / 2,
                C = A + w,
                D = B + h,
                E = C - d,
                F = D + l,
                G = A - d,
                H = B + l;
            if (B > 134 || F < -8) return;
            const color = FLOORS[wrap(b.n + 8, FLOORS.length)];
            const glass = (x1, y1, x2, y2, shade) => {
                p.q(x1, y1, x2, y2, x2, y2 + 7.15, x1, y1 + 7.15, shade);
                p.q(x1, y1 + 0.7, x2, y2 + 0.7, x2, y2 + 1.45, x1, y1 + 1.45, 0x100f31, 0.4);
                const num = Math.floor(Math.abs(x2 - x1) / 5);
                for (let i = 0; i < num; i++) {
                    const f = (i + 0.22) / num,
                        g = (i + 0.8) / num;
                    const a = x1 + f * (x2 - x1),
                        c = x1 + g * (x2 - x1),
                        t = y1 + f * (y2 - y1) + 2.3,
                        u = y1 + g * (y2 - y1) + 2.3;
                    const lit = hash(i + b.n * 28) > 0.72;
                    p.q(a, t, c, u, c, u + 2.85, a, t + 2.85, lit ? 0xffec9c : 0x11213f, lit ? 0.94 : 0.54);
                }
            };
            glass(G, H, E, F, mix(color, 0x11153f, 0.25));
            glass(E, F, C, D, mix(color, 0x15112e, 0.52));
            p.q(A, B, C, D, E, F, G, H, mix(color, 0xfff5e9, 0.29));
            p.line(G, H, E, F, 0.7, 0xfff4e7, 0.76);
            p.line(E, F, C, D, 0.7, 0xfff4e7, 0.58);
            if (moving) {
                p.line(G, H, A, B, 0.96, 0xfff2ce);
                p.line(A, B, C, D, 0.96, 0xfff2ce);
                p.line(G, H, E, F, 1.05, 0xfff2ce);
                p.line(E, F, C, D, 1.05, 0xfff2ce);
            }
        };
        this.floors.forEach(b => drawBlock(b, false));
        this.pieces.forEach(b => drawBlock(b, false));
        if (this.next) drawBlock(this.next, true);
        if (this.flash > 0) p.txt('PERFECT ' + this.combo, c, 27 + this.flash * 5, 1.7, 0xffedb6, 'center');
    }
}

function plane(p, x, y, pitch, t) {
    const cos = Math.cos(pitch),
        sin = Math.sin(pitch);
    const X = (a, b) => x + cos * a - sin * b,
        Y = (a, b) => y + sin * a + cos * b;
    const line = (u, v, a, b, d, c) => p.line(X(u, v), Y(u, v), X(a, b), Y(a, b), d, c);
    line(-9, 0, -11, -5, 3, 0xb9392e);
    line(-10, -3, -11, -5, 3.1, 0xffce57);
    line(-11, -1, 5, 0, 3.8, 0xcc3428);
    line(-9, 0.4, 6, 1, 1, 0xffcc4d);
    p.dot(X(1, -2), Y(1, -2), 3.15, 0x172d42);
    p.dot(X(1.6, -2.7), Y(1.6, -2.7), 2.1, 0x94e5f6);
    line(-5, 0, 8, 0, 4.7, 0xf35430);
    line(-2, 2, 2, -5, 0.7, 0x4a2f34);
    line(4, 2, 2, -5, 0.7, 0x4a2f34);
    line(-5, -5, 6.5, -5, 1.9, 0xffb22e);
    line(-3, 2.2, 7, 2.2, 2.1, 0xffbc41);
    line(7.2, -2.4, 7.2, 2.4, 2.4, 0x263757);
    const b = 6 * Math.cos(t * 48);
    line(9, -b, 9, b, 0.85, 0xfcf7ce);
    p.dot(X(9, 0), Y(9, 0), 1.5, 0xf7452a);
    line(1, 2, 2, 4.5, 0.9, 0x533530);
    p.dot(X(2, 4.5), Y(2, 4.5), 1.55, 0x152536);
    p.dot(X(2, 4.5), Y(2, 4.5), 0.62, 0xe5cc95);
}

class SkyPost extends Round {
    init() {
        this.y = 62;
        this.v = 0;
        this.distance = 0;
        this.gates = [];
        this.lastGap = 65;
        for (let i = 0; i < 6; i++) this.addGate(27 + i * 71);
    }
    addGate(x) {
        const y = clamp(this.lastGap + (this.random() - 0.5) * 57, 34, 97);
        this.lastGap = y;
        this.gates.push({ x, y, r: Math.max(18.8, 25 - this.score * 0.19), passed: false, bonus: false });
    }
    control(dir) {
        if (dir === 'press' || dir === 'forward') this.v = -55;
    }
    step(h) {
        this.v = Math.min(82, this.v + 145 * h);
        this.y += this.v * h;
        const d = (36 + Math.min(19, this.score * 0.72)) * h;
        this.distance += d;
        if (this.y < 5 || this.y > 124) return this.finish('OUT OF AIRSPACE');
        for (const g of this.gates) {
            g.x -= d;
            const dx = g.x + 56,
                dy = Math.abs(g.y - this.y);
            if (Math.abs(dx) < 15.5 && dy > g.r - 3.75) return this.finish('CLIPPED A BEACON');
            if (Math.abs(dx) < 2 && dy < 6 && !g.bonus) {
                this.points(1);
                g.bonus = true;
                this.burst(-56, this.y, 0xffd95c);
            }
            if (dx < -15.5 && !g.passed) {
                this.points(1);
                g.passed = true;
            }
        }
        if (this.gates[0].x < -260) {
            this.gates.shift();
            this.addGate(this.gates[this.gates.length - 1].x + 71);
        }
    }
    draw(p) {
        p.clear(0x288fc9);
        p.fade(0, 118, 0x2186c5, 0xfff6ca, 45);
        p.sun(p.cx + 98, 31, 14, 0xfff7c7);
        for (let i = 0; i < 10; i++)
            p.cloud(
                wrap(i * 71 - this.distance * 0.18 + this.time * 0.6, p.w + 50) - 25,
                12 + hash(i + 5) * 51,
                0.65 + hash(i + 8) * 0.5,
                0xe7f8ff
            );
        p.ridge(98, 26, 52, 0x6fabc1, this.distance * 0.18, 66, 0xf2fcff);
        p.ridge(109, 21, 39, 0x447f9a, this.distance * 0.3, 90, 0xc2e7ed);
        p.ridge(115, 18, 20, 0x296578, this.distance * 0.44, 731);
        p.fade(111, 21, 0x85d9da, 0x27899e, 10);
        for (let i = 0; i < 45; i++)
            p.box(
                wrap(i * 68 - this.distance * 0.8, p.w),
                111 + hash(i + 9) * 21,
                2 + hash(i) * 11,
                0.57,
                0xfff7cb,
                0.46
            );
        const tower = (x, y, dir) => {
            const end = dir > 0 ? 132 : 0;
            const by = (a, h) => (dir > 0 ? y + a : y - a - h);
            p.box(x - 7, Math.min(end, y), 14, Math.abs(end - y), 0x304159);
            p.box(x - 5, Math.min(end, y), 8, Math.abs(end - y), 0x52768a);
            for (let i = 0; i < Math.abs(end - y) - 6; i += 10) {
                p.line(x - 5, y + dir * i, x + 5, y + dir * (i + 10), 1.3, 0x25445c);
                p.line(x + 5, y + dir * i, x - 5, y + dir * (i + 10), 1.3, 0x25445c);
            }
            p.box(x - 10, by(0, 7), 20, 7, 0x7d3436);
            p.box(x - 10, by(0, 5), 20, 5, 0xff5a38);
            for (let i = -9; i < 7; i += 7)
                p.q(x + i, y, x + i + 3.2, y, x + i + 6, y + dir * 5, x + i + 2.8, y + dir * 5, 0xfff4d8);
            p.box(x - 10, by(0, 1), 20, 1, 0xffd29e);
            p.box(x - 8, by(9, 3), 16, 3, 0xf5b22f);
        };
        for (const g of this.gates) {
            const x = p.cx + g.x;
            if (x < -14 || x > p.w + 14) continue;
            tower(x, g.y - g.r, -1);
            tower(x, g.y + g.r, 1);
            if (!g.bonus) {
                p.dot(x, g.y, 9, 0xffe07a, 0.19);
                p.ring(x, g.y, 6, 1.5, 0xffc238);
                p.ring(x, g.y, 5.1, 0.6, 0xfff3ac);
                p.box(x - 2.4, g.y - 1.6, 4.8, 3.2, 0xffffeb);
                p.line(x - 2.4, g.y - 1.6, x, g.y + 0.2, 0.6, 0xe48934);
                p.line(x + 2.4, g.y - 1.6, x, g.y + 0.2, 0.6, 0xe48934);
            }
        }
        const y = this.state === 'ready' ? 62 + Math.sin(this.time * 2.6) * 3 : this.y;
        for (let i = 1; i < 8; i++)
            p.dot(
                p.cx - 65 - i * 2.4,
                y + Math.sin(i + this.time * 5) * 1.5,
                0.4 + i * 0.2,
                0xffffe6,
                0.68 - i * 0.074
            );
        plane(p, p.cx - 56, y, clamp(this.v / 160, -0.32, 0.4), this.time);
    }
}
module.exports = { HighRise, SkyPost };
