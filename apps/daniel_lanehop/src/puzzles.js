'use strict';
const { Round } = require('./round.js');
const { hash, wrap, TAU, mix } = require('./art.js');
const STEP = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1]
];
const DIR = { right: 0, back: 1, left: 2, forward: 3 };
const shift = (i, d, w, h) => wrap(i + ({ left: -1, right: 1, back: w, forward: -w }[d] || 0), w * h);

class Orchard extends Round {
    init() {
        this.body = [
            [11, 5],
            [10, 5],
            [9, 5],
            [8, 5],
            [7, 5]
        ];
        this.dir = 0;
        this.next = 0;
        this.clock = 0;
        this.apple = [18, 5];
        this.bonus = false;
    }
    control(dir, first) {
        if (dir === 'press') {
            if (!first) this.clock = 0.25;
        } else if (dir === 'left' || dir === 'right') this.next = wrap(this.dir + (dir === 'right' ? 1 : -1), 4);
        else this.face(dir);
    }
    face(dir) {
        const n = DIR[dir];
        if (n !== undefined && n !== (this.dir + 2) % 4) this.next = n;
    }
    step(h) {
        this.clock += h;
        if (this.clock < Math.max(0.094, 0.226 - this.score * 0.003)) return;
        this.clock = 0;
        this.dir = this.next;
        const head = this.body[0],
            x = head[0] + STEP[this.dir][0],
            y = head[1] + STEP[this.dir][1];
        if (x < 0 || x >= 25 || y < 0 || y >= 11) return this.finish('INTO THE HEDGE');
        const eat = x === this.apple[0] && y === this.apple[1];
        if (!eat) this.body.pop();
        if (this.body.some(v => v[0] === x && v[1] === y)) return this.finish('TIED IN A KNOT');
        this.body.unshift([x, y]);
        if (eat) {
            this.points(this.bonus ? 3 : 1);
            this.burst((x - 12) * 9.4, 67 + (y - 5) * 9.4, 0xff8a46, 8);
            const free = [];
            for (let i = 0; i < 275; i++) {
                if (!this.body.some(b => b[1] * 25 + b[0] === i)) free.push(i);
            }
            if (!free.length) return this.finish('GARDEN COMPLETE');
            const k = free[Math.floor(this.random() * free.length)];
            this.apple = [k % 25, Math.floor(k / 25)];
            this.bonus = this.body.length % 5 === 4;
        }
    }
    draw(p) {
        const c = p.cx;
        p.clear(0x224d35);
        for (let i = 0; i < 150; i++) {
            const x = p.w * hash(i + 80),
                y = 132 * hash(i + 170);
            if (Math.abs(c - x) < 118 && y > 16 && y < 118) continue;
            const r = 3 + 8 * hash(i + 3);
            p.dot(x, y + 2, r, 0x183d31);
            p.dot(x, y, r, i % 2 ? 0x3c793d : 0x579349);
            p.oval(x - 1, y - r * 0.4, r * 0.61, r * 0.32, 0x9bcb56, 0.58);
            if (i % 4 === 1) {
                p.dot(x, y, 1.7, 0xe94731);
                p.dot(x - 0.63, y - 0.54, 0.53, 0xffb763);
            }
        }
        p.round(c - 123, 11, 246, 112, 5, 0x572f25);
        p.round(c - 122, 11, 244, 109, 5, 0xd59453);
        p.round(c - 120, 13, 240, 107, 4, 0x835f32);
        const X = x => c + (x - 12) * 9.4,
            Y = y => 67 + (y - 5) * 9.4;
        for (let j = 0; j < 11; j++)
            for (let i = 0; i < 25; i++) {
                p.box(X(i) - 4.7, Y(j) - 4.7, 9.46, 9.46, (i + j) % 2 ? 0x92c94f : 0x9dd650);
                if (hash(i * 12 + j) > 0.78) {
                    p.line(X(i) - 2, Y(j) + 1, X(i) - 3, Y(j) - 1, 0.7, 0x75b742);
                    p.line(X(i) - 2, Y(j) + 1, X(i) - 1, Y(j) - 1.7, 0.7, 0x75b742);
                }
            }
        const a = X(this.apple[0]),
            b = Y(this.apple[1]);
        p.oval(a + 0.6, b + 2.8, 3.8, 1.6, 0x475c26, 0.47);
        p.dot(a, b, 3.85, this.bonus ? 0xffae29 : 0xee3031);
        p.dot(a - 1.2, b - 1.3, 1.17, 0xffd4a1);
        p.line(a, b - 2, a + 0.8, b - 5.6, 0.9, 0x6c4229);
        p.oval(a + 2.2, b - 4.1, 2.25, 1.1, 0x237031);
        for (let i = this.body.length - 1; i >= 0; i--) {
            const cell = this.body[i],
                x = X(cell[0]),
                y = Y(cell[1]);
            const col = i % 2 ? 0x4283b3 : 0x245f9f;
            if (i) {
                const prev = this.body[i - 1];
                p.line(x, y, X(prev[0]), Y(prev[1]), 6.7, col);
            }
            p.dot(x, y + 1.1, 4, 0x133859);
            p.dot(x, y, 4.05, col);
            p.oval(x - 0.4, y - 1.9, 2.3, 0.85, 0x73c9dc);
            if (!i)
                for (const d of [-1, 1]) {
                    const dx = STEP[this.dir][0],
                        dy = STEP[this.dir][1];
                    const xx = x + dx * 1.8 + dy * d * 2.15,
                        yy = y + dy * 1.8 - dx * d * 2.15;
                    p.dot(xx, yy, 1.75, 0xfffcdf);
                    p.dot(xx + dx * 0.51, yy + dy * 0.51, 0.79, 0x162442);
                }
        }
    }
}

// Every board starts as a connected spanning tree. Scrambling its rotations
// gives a known solution and a player can power the board in any order.
const DR = [-8, 1, 8, -1],
    DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
function neighbor(i, d) {
    const j = i + DR[d];
    return j < 0 || j >= 32 || (d === 1 && i % 8 === 7) || (d === 3 && i % 8 === 0) ? -1 : j;
}
const turn = m => ((m * 2) & 15) | (m >> 3);
class PowerGrid extends Round {
    init() {
        this.level = 1;
        this.board();
    }
    board() {
        this.cursor = 0;
        this.moves = 0;
        this.solved = 0;
        const cells = (this.tiles = new Array(32).fill(0));
        const visited = new Set([0]),
            stack = [0];
        while (stack.length) {
            const i = stack[stack.length - 1],
                opts = [];
            for (let d = 0; d < 4; d++) {
                const j = neighbor(i, d);
                if (j >= 0 && !visited.has(j)) opts.push(d);
            }
            if (!opts.length) {
                stack.pop();
                continue;
            }
            const d = opts[Math.floor(this.random() * opts.length)],
                j = neighbor(i, d);
            cells[i] |= 1 << d;
            cells[j] |= 1 << ((d + 2) % 4);
            stack.push(j);
            visited.add(j);
        }
        for (let i = 0; i < 32; i++) {
            if (i > 0 && this.random() > 0.22 + this.level * 0.16) continue;
            const k = 1 + Math.floor(this.random() * 3);
            for (let j = 0; j < k; j++) cells[i] = turn(cells[i]);
        }
        this.power();
        if (this.lit.size === 32) {
            cells[0] = turn(cells[0]);
            this.power();
        }
    }
    power() {
        const queue = [0];
        this.lit = new Set(queue);
        while (queue.length) {
            const i = queue.pop();
            for (let d = 0; d < 4; d++) {
                const j = neighbor(i, d);
                if (j < 0 || this.lit.has(j)) continue;
                if (this.tiles[i] & (1 << d) && this.tiles[j] & (1 << ((d + 2) % 4))) {
                    this.lit.add(j);
                    queue.push(j);
                }
            }
        }
    }
    control(dir, first) {
        if (this.solved) return;
        if (dir !== 'press') this.cursor = shift(this.cursor, dir, 8, 4);
        else if (!first) {
            this.tiles[this.cursor] = turn(this.tiles[this.cursor]);
            this.moves++;
            this.power();
            if (this.lit.size === 32) {
                this.points(Math.max(20, 200 - this.moves));
                this.solved = 1.6;
                this.burst(0, 65, 0x83ffda, 35);
            }
        }
    }
    step(h) {
        if (this.solved > 0 && (this.solved -= h) <= 0) {
            if (++this.level > 4) {
                this.level = 4;
                this.finish('POWER RESTORED');
            } else this.board();
        }
    }
    draw(p) {
        const c = p.cx;
        p.clear(0x0a1323);
        p.fade(0, 132, 0x0b1b2b, 0x14233a);
        for (const d of [-1, 1])
            for (let i = 0; i < 10; i++) {
                const x = c + d * (110 + hash(i + 55) * 70),
                    y = 16 + i * 11;
                p.line(c + d * 88, y, x, y, 0.58, 0x225469);
                p.line(x, y, x + 10 * d, y - 8, 0.58, 0x225469);
                p.dot(x + 10 * d, y - 8, 1.3, 0x39868a);
            }
        for (let i = 0; i < 32; i++) {
            const x = c + ((i % 8) - 3.5) * 24,
                y = 65 + (Math.floor(i / 8) - 1.5) * 24;
            const live = this.lit.has(i),
                picked = this.cursor === i,
                mask = this.tiles[i];
            if (picked) p.round(x - 12, y - 12, 24, 24, 4, 0xffbe46);
            p.round(x - 10.6, y - 10.6, 21.2, 21.2, 2.8, live ? 0x174a52 : 0x243c54);
            const wire = live ? 0x66ffd7 : 0x6f859a;
            for (let d = 0; d < 4; d++)
                if (mask & (1 << d)) {
                    const u = x + DX[d] * 12,
                        v = y + DY[d] * 12;
                    p.line(x, y, u, v, 5, 0x051b29);
                    p.line(x, y, u, v, 2.6, wire);
                }
            p.dot(x, y, 4.2, 0x0b2432);
            p.ring(x, y, 3.65, 1.33, wire);
            if (live) p.dot(x, y, 1.22, 0xe3fff3);
            if (!i) {
                p.dot(x, y, 5, 0xffbf52);
                p.line(x - 2, y, x + 2, y, 1, 0x101b26);
                p.line(x, y - 2, x, y + 2, 1, 0x101b26);
            }
        }
        p.txt(this.lit.size + '/32 ON', c, 5.6, 1.25, 0x82ffda, 'center');
        p.txt(
            this.solved ? 'CONNECTED' : 'GRID ' + this.level + '   TURNS ' + this.moves,
            c,
            119,
            1.32,
            this.solved ? 0x88ffd0 : 0xcbddee,
            'center'
        );
    }
}

function mark(p, x, y, id) {
    const c = [0xffc94a, 0xec5378, 0x47c2b3, 0x809af4, 0xd183e4, 0xec8334, 0x2b9cc7, 0x6caa51, 0xf34c3c][id];
    if (id === 0) {
        for (let i = 0; i < 8; i++) {
            const a = (i * TAU) / 8;
            p.line(x + Math.cos(a) * 5.2, y + Math.sin(a) * 5.2, x + Math.cos(a) * 7.5, y + Math.sin(a) * 7.5, 1.4, c);
        }
        p.dot(x, y, 4, c);
    } else if (id === 1) {
        p.dot(x - 3, y - 2, 3.8, c);
        p.dot(x + 3, y - 2, 3.8, c);
        p.tri(x - 6.55, y - 0.5, x + 6.55, y - 0.5, x, y + 6.8, c);
    } else if (id === 2) {
        p.q(x, y - 7, x + 6, y, x, y + 7, x - 6, y, c);
        p.tri(x, y - 7, x + 6, y, x, y + 7, 0x1c818a);
    } else if (id === 3) {
        p.dot(x, y, 6.7, c);
        p.dot(x + 2.4, y - 2.4, 5.1, 0xffefce);
    } else if (id === 4) {
        for (let i = 0; i < 6; i++) p.dot(x + Math.sin((i * TAU) / 6) * 4, y + Math.cos((i * TAU) / 6) * 4, 3, c);
        p.dot(x, y, 2.8, 0xffc43a);
    } else if (id === 5) {
        p.tri(x - 7, y + 5, x + 1, y - 7, x + 7, y + 5, c);
        p.tri(x - 3, y + 3, x + 1, y - 4, x + 4, y + 3, 0xffca62);
    } else if (id === 6) {
        p.oval(x + 1, y, 6.7, 4.4, c);
        p.tri(x - 8, y - 4.5, x - 3, y, x - 8, y + 4.5, c);
        p.dot(x + 4, y - 0.6, 0.83, 0xfffcce);
    } else if (id === 7) {
        p.box(x - 1, y - 1, 2, 8, 0x724530);
        p.tri(x, y - 8, x + 6, y + 3, x - 6, y + 3, c);
    } else {
        p.dot(x, y, 5.8, c);
        p.oval(x + 3, y - 5, 3.1, 1.4, 0x65a93f);
        p.dot(x - 2, y - 1, 1.46, 0xff9678);
    }
}

class Pairs extends Round {
    init() {
        this.level = 1;
        this.board();
    }
    board() {
        this.cards = Array.from({ length: 18 }, (_, i) => i % 9);
        for (let i = 17; i >= 1; i--) {
            const j = Math.floor(this.random() * (i + 1)),
                v = this.cards[i];
            this.cards[i] = this.cards[j];
            this.cards[j] = v;
        }
        this.match = new Set();
        this.up = [];
        this.wait = 0;
        this.cursor = 0;
        this.moves = 0;
    }
    control(dir, first) {
        if (dir !== 'press') this.cursor = shift(this.cursor, dir, 6, 3);
        else if (!first && !this.wait && !this.match.has(this.cursor) && this.up.indexOf(this.cursor) < 0) {
            this.up.push(this.cursor);
            if (this.up.length === 2) {
                this.moves++;
                if (this.cards[this.up[0]] === this.cards[this.up[1]]) {
                    this.up.forEach(k => this.match.add(k));
                    this.up = [];
                    this.points(10);
                    this.burst(
                        ((this.cursor % 6) - 2.5) * 34,
                        66 + (Math.floor(this.cursor / 6) - 1) * 30,
                        0xffdb69,
                        12
                    );
                    if (this.match.size === 18) {
                        this.wait = 1.5;
                        this.points(Math.max(0, 80 - 3 * this.moves));
                    }
                } else this.wait = 0.86;
            }
        }
    }
    step(h) {
        if (this.wait > 0 && (this.wait = Math.max(0, this.wait - h)) === 0) {
            this.up = [];
            if (this.match.size === 18) {
                if (this.level === 3) this.finish('ALL PAIRS FOUND');
                else {
                    this.level++;
                    this.board();
                }
            }
        }
    }
    draw(p) {
        const c = p.cx;
        p.clear(0x47345b);
        p.fade(0, 132, 0x663e71, 0x2c254c);
        for (let i = 0; i < 65; i++) {
            const x = hash(i + 8) * p.w,
                y = hash(i + 471) * 132;
            p.dot(x, y, hash(i) * 14, 0xffd2b9, 0.044);
        }
        for (let i = 0; i < 18; i++) {
            const x = c + ((i % 6) - 2.5) * 34,
                y = 66 + (Math.floor(i / 6) - 1) * 30;
            const ok = this.match.has(i),
                face = ok || this.up.indexOf(i) >= 0;
            const focused = this.cursor === i;
            p.round(x - 15, y - 10.8, 30, 25.9, 3.2, 0x271c3c, 0.8);
            if (focused) p.round(x - 16.6, y - 14.1, 33.2, 28.2, 4.3, 0xffce54);
            p.round(x - 15, y - 12.5, 30, 25, 3.1, face ? 0xffefce : 0xe2becd);
            if (face) {
                mark(p, x, y, this.cards[i]);
                if (ok) {
                    p.dot(x + 10, y - 8.4, 2.6, 0x218467);
                    p.line(x + 8.5, y - 8, x + 9.65, y - 6.95, 0.6, 0xeefff4);
                    p.line(x + 9.6, y - 7, x + 11.35, y - 9.6, 0.6, 0xeefff4);
                }
            } else {
                p.round(x - 14, y - 11.5, 28, 23, 2.6, focused ? 0xab5177 : 0x704678);
                p.q(x, y - 8, x + 9, y, x, y + 8, x - 9, y, 0x996294);
                p.q(x, y - 5, x + 5.5, y, x, y + 5, x - 5.5, y, 0xd5a2af);
                p.dot(x, y, 2.4, 0xffceb9);
                for (const a of [-1, 1]) for (const b of [-1, 1]) p.dot(x + a * 10.5, y + b * 7.8, 0.71, 0xf4abc3);
            }
        }
        p.txt('DECK ' + this.level + '   ' + this.match.size / 2 + '/9 PAIRS', c, 7, 1.22, 0xffeccd, 'center');
        p.txt('TURNS ' + this.moves, c, 118.5, 1.25, 0xe7cedf, 'center');
    }
}
module.exports = { Orchard, PowerGrid, Pairs };
