'use strict';
const { Round } = require('./round.js');
const { clamp, hash, mix, TAU } = require('./art.js');
const coral = [0xff695d, 0xffa046, 0xffdc69, 0x82e7a6, 0x69dcf3];
function seabed(p, t) {
    p.clear(0x104464);
    p.fade(0, 132, 0x0e9bab, 0x102148, 50);
    for (let j = 0; j < 7; j++) {
        const x = hash(j + 28) * p.w + Math.sin(t * 0.66 + j) * 4;
        p.q(x, 0, x + 8, 0, x - 31, 131, x - 63, 131, 0xc1ffff, 0.055);
    }
    p.ridge(132, 18, 23, 0x153657, 0, 125);
    p.ridge(140, 21, 20, 0x111d40, 0, 423);
    for (let i = 0; i < 11; i++) {
        const x = (i % 2 === 0 ? 1 : -1) * (105 + hash(32 + i) * 88) + p.cx,
            h = 7 + hash(21 + i) * 29;
        for (let j = 0; j < 3; j++) {
            let a = x + (j - 1) * 3,
                b = 132;
            for (let k = 0; k < 6; k++) {
                const nx = x + (j - 1) * (3 + k * 0.5) + Math.sin(t * 1.2 + k * 0.76 + j) * 2.2,
                    ny = b - h / 6;
                p.line(a, b, nx, ny, 3 - k * 0.32, j === 0 ? 0x13a193 : 0x1f686c);
                a = nx;
                b = ny;
            }
        }
    }
}
class TidalBreak extends Round {
    init() {
        this.lives = 3;
        this.level = 1;
        this.pad = this.desired = 0;
        this.cool = 0;
        this.makeWall();
        this.serve();
    }
    makeWall() {
        this.wall = [];
        for (let j = 0; j < 5; j++)
            for (let i = 0; i < 11; i++) {
                if (this.level % 3 === 2 && (i + j) % 5 === 2) continue;
                if (this.level % 3 === 0 && Math.abs(i - 5) + j < 4) continue;
                this.wall.push({
                    x: (i - 5) * 17.5,
                    y: 24 + j * 7.65,
                    color: coral[j],
                    hp: this.level > 1 && (i + j) % 6 === 0 ? 2 : 1
                });
            }
    }
    serve() {
        this.x = this.pad;
        this.y = 109;
        this.live = false;
        this.vx = this.vy = 0;
        this.trail = [];
    }
    control(dir) {
        if (dir === 'left' || dir === 'right')
            this.desired = clamp(this.desired + (dir === 'left' ? -1 : 1) * 9.5, -80, 80);
        else if (!this.live) {
            this.live = true;
            this.vx = this.pad > 0 ? -34 : 34;
            this.vy = -68;
        } else if ((dir === 'press' || dir === 'forward') && this.cool <= 0) {
            this.cool = 5.5;
            this.vy = -Math.abs(this.vy);
            this.burst(this.x, this.y, 0x6afffb, 7);
        }
    }
    step(h) {
        this.cool = Math.max(0, this.cool - h);
        this.pad += clamp(this.desired - this.pad, -h * 260, h * 260);
        if (!this.live) {
            this.x = this.pad;
            return;
        }
        this.trail.push({ x: this.x, y: this.y });
        if (this.trail.length > 8) this.trail.shift();
        const lastX = this.x,
            lastY = this.y;
        this.x += this.vx * h;
        this.y += this.vy * h;
        if (Math.abs(this.x) > 96) {
            this.x = clamp(this.x, -96, 96);
            this.vx *= -1;
        }
        if (this.y < 17) {
            this.y = 17;
            this.vy = Math.abs(this.vy);
        }
        if (this.vy > 0 && this.y >= 110 && lastY < 110 && Math.abs(this.x - this.pad) < 20) {
            const a = clamp((this.x - this.pad) / 19, -1, 1) * 1.06;
            const speed = Math.min(126, 76 + this.level * 5 + this.score / 30);
            this.vx = speed * Math.sin(a);
            this.vy = -speed * Math.cos(a);
            this.y = 109.9;
            this.burst(this.x, 111, 0xffe8ac, 4);
        }
        if (this.y > 134) {
            if (--this.lives === 0) return this.finish('OUT OF ORBS');
            this.serve();
            return;
        }
        for (let i = 0; i < this.wall.length; i++) {
            const b = this.wall[i],
                dx = this.x - b.x,
                dy = this.y - b.y;
            if (Math.abs(dx) > 10.2 || Math.abs(dy) > 5.15) continue;
            if (Math.abs(lastX - b.x) >= 10.2 && Math.abs(lastY - b.y) < 5.15) {
                this.vx *= -1;
                this.x = lastX;
            } else {
                this.vy *= -1;
                this.y = lastY;
            }
            this.points(5);
            this.burst(b.x, b.y, b.color);
            if (--b.hp === 0) this.wall.splice(i, 1);
            if (!this.wall.length) {
                this.points(50);
                this.level++;
                this.makeWall();
                this.serve();
            }
            break;
        }
    }
    draw(p) {
        const c = p.cx;
        seabed(p, this.time);
        for (let i = 0; i < 52; i++) {
            const x = p.w * hash(i + 33) + Math.sin(this.time * 1.8 + i) * 1.6,
                y = 132 - ((hash(i + 71) * 132 + this.time * (3 + (i % 10))) % 132);
            p.ring(x, y, 0.49 + hash(i + 7) * 1.28, 0.29, 0xbffcff, 0, TAU, 0.44);
        }
        p.round(c - 101, 12, 202, 123, 4, 0x04213f, 0.5);
        p.box(c - 99, 14, 198, 1, 0x8cf0e8, 0.7);
        for (const d of [-1, 1]) {
            p.box(c + d * 99 - 1, 14, 2, 117, 0x48babc);
            for (let j = 0; j < 11; j++) p.box(c + d * 99 - 1, 18 + 11 * j, 2, 3, 0x92f1d9);
        }
        for (const b of this.wall) {
            const x = c + b.x - 8.1,
                y = b.y - 3;
            p.round(x, y + 1, 16.2, 6, 1.3, mix(b.color, 0x071537, 0.63));
            p.round(x, y, 16.2, 5.65, 1.3, b.color);
            p.box(x + 1, y + 0.5, 14, 0.8, 0xfff6ce, 0.7);
            p.line(x + 1.7, y + 4.7, x + 5, y + 1.2, 1.7, 0xffffff, 0.14);
            if (b.hp === 2) p.box(x + 5, y + 2.5, 6, 1, 0x283951);
        }
        this.trail.forEach((u, i) => p.dot(c + u.x, u.y, 0.8 + i * 0.17, 0x95fff6, 0.1 + i * 0.08));
        p.dot(c + this.x, this.y, 4.3, 0x9cfcff, 0.17);
        p.dot(c + this.x, this.y, 2.15, 0xeafff8);
        const x = c + this.pad;
        p.round(x - 18, 112, 36, 5.2, 2.4, 0xd76034);
        p.round(x - 18, 112, 36, 3.55, 1.7, 0xffbd54);
        p.round(x - 15, 112.2, 30, 1, 0.5, 0xfff5b5);
        if (p.cover) return;
        for (let i = 0; i < this.lives; i++) p.dot(c - 15 + i * 5, 8, 1.5, 0xb3faff);
        p.round(c + 5, 6.6, 28, 2.8, 1.2, 0x1c304a);
        p.round(c + 5, 6.6, (1 - this.cool / 5.5) * 28, 2.8, 1.2, 0xa6ffea);
        if (!this.live && this.state === 'playing') p.txt('PRESS TO SERVE', c, 83, 1.35, 0xffffff, 'center');
    }
}

// Course coordinates are relative to the centre of the display. Every
// hole has a clear bank shot or a gap at least six ball diameters wide.
const COURSES = [
    [-85, 84, 82, 43, []],
    [
        -89,
        53,
        88,
        86,
        [
            [-21, 16, 13, 59],
            [29, 72, 11, 44]
        ]
    ],
    [-87, 90, 91, 44, [[-52, 65, 102, 10]]],
    [
        -80,
        46,
        88,
        45,
        [
            [-33, 16, 11, 56],
            [19, 16, 11, 56],
            [-5, 97, 11, 19]
        ]
    ],
    [
        -87,
        57,
        86,
        87,
        [
            [-64, 40, 11, 77],
            [-10, 16, 11, 65],
            [44, 45, 11, 72]
        ]
    ],
    [
        -90,
        90,
        81,
        84,
        [
            [-49, 69, 98, 10],
            [-9, 80, 16, 36],
            [-11, 16, 20, 29]
        ]
    ]
];
class PocketPutt extends Round {
    init() {
        this.hole = 0;
        this.shots = 0;
        this.course();
    }
    course() {
        const b = COURSES[this.hole];
        this.x = b[0];
        this.y = b[1];
        this.pinX = b[2];
        this.pinY = b[3];
        this.blocks = b[4];
        this.vx = this.vy = 0;
        this.aim = Math.atan2(this.pinY - this.y, this.pinX - this.x);
        this.strokes = 0;
        this.mode = 'aim';
        this.power = 0;
        this.sunk = 0;
    }
    control(dir, first) {
        if (this.mode === 'roll' || this.sunk > 0) return;
        if (dir === 'left' || dir === 'right') this.aim += ((dir === 'left' ? -1 : 1) * Math.PI) / 36;
        else if (dir === 'back') {
            this.mode = 'aim';
            this.power = 0;
        } else if (!first) {
            if (this.mode === 'aim') {
                this.mode = 'charge';
                this.chargedAt = this.time;
                this.power = 0.08;
            } else {
                const speed = 27 + this.power * 153;
                this.vx = Math.cos(this.aim) * speed;
                this.vy = Math.sin(this.aim) * speed;
                this.mode = 'roll';
                this.shots++;
                this.strokes++;
                this.power = 0;
            }
        }
    }
    step(h) {
        if (this.sunk > 0) {
            this.sunk -= h;
            if (this.sunk <= 0) {
                if (++this.hole === COURSES.length) {
                    this.hole--;
                    this.finish('COURSE COMPLETE');
                } else this.course();
            }
            return;
        }
        if (this.mode === 'charge')
            this.power = 0.08 + 0.92 * (1 - Math.abs(1 - (((this.time - this.chargedAt) * 1.12) % 2)));
        if (this.mode !== 'roll') return;
        for (let tick = 0; tick < 3; tick++) {
            const dt = h / 3;
            this.x += this.vx * dt;
            this.y += this.vy * dt;
            if (this.x < -104 || this.x > 104) {
                this.x = clamp(this.x, -104, 104);
                this.vx *= -0.79;
            }
            if (this.y < 19 || this.y > 113) {
                this.y = clamp(this.y, 19, 113);
                this.vy *= -0.79;
            }
            for (const b of this.blocks) {
                const dx = this.x - clamp(this.x, b[0], b[0] + b[2]),
                    dy = this.y - clamp(this.y, b[1], b[1] + b[3]);
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d >= 2.1 || !d) continue;
                const nx = dx / d,
                    ny = dy / d,
                    v = this.vx * nx + this.vy * ny;
                this.x += nx * (2.11 - d);
                this.y += ny * (2.11 - d);
                if (v < 0) {
                    this.vx -= 1.8 * v * nx;
                    this.vy -= 1.8 * v * ny;
                }
            }
            const r = Math.sqrt(
                (this.x - this.pinX) * (this.x - this.pinX) + (this.y - this.pinY) * (this.y - this.pinY)
            );
            const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
            if (r < 4 && speed < 84) {
                this.sunk = 1.2;
                this.mode = 'aim';
                this.vx = this.vy = 0;
                this.x = this.pinX;
                this.y = this.pinY;
                this.points(Math.max(12, 120 - this.strokes * 12));
                this.burst(this.x, this.y, 0xffef79, 24);
                return;
            }
            const factor = Math.max(0, 1 - (57 * dt) / Math.max(0.01, speed));
            this.vx *= factor;
            this.vy *= factor;
            if (speed < 1.2) {
                this.vx = this.vy = 0;
                this.mode = 'aim';
                this.aim = Math.atan2(this.pinY - this.y, this.pinX - this.x);
                break;
            }
        }
    }
    draw(p) {
        const c = p.cx;
        p.clear(0x185346);
        for (let i = 0; i < 157; i++) {
            const x = hash(i + 2) * p.w,
                y = hash(i + 66) * 133;
            if (Math.abs(x - c) < 110 && y > 13 && y < 117) continue;
            const r = 5 + hash(i + 98) * 10;
            p.dot(x, y + 4, r + 1, 0x0e3938, 0.65);
            p.dot(x, y, r, 0x287052);
            p.dot(x - 1, y - 2, r * 0.81, i % 2 ? 0x448941 : 0x42984f);
            p.dot(x - 2, y - 5, r * 0.43, 0x80b34b, 0.56);
        }
        p.round(c - 113, 11, 226, 113, 13, 0x103b32);
        p.round(c - 111, 12, 222, 108, 12, 0xffd49c);
        p.round(c - 109, 14, 218, 104, 11, 0x93613c);
        p.round(c - 106, 17, 212, 98, 8, 0x56ad62);
        for (let j = 0; j < 10; j++) p.box(c - 99 + j * 20, 17, 10, 98, 0x8cca63, 0.35);
        p.dot(c + this.pinX, this.pinY, 15, 0xa3d766, 0.62);
        p.dot(c + this.pinX, this.pinY, 3.9, 0x0b372f);
        p.box(c + this.pinX - 0.38, this.pinY - 22, 0.85, 22, 0xf9eee2);
        p.tri(
            c + this.pinX,
            this.pinY - 23,
            c + this.pinX + 10,
            this.pinY - 19,
            c + this.pinX,
            this.pinY - 15,
            0xff4e39
        );
        for (const b of this.blocks) {
            const x = c + b[0],
                y = b[1];
            p.round(x + 1.6, y + 2, b[2], b[3], 1, 0x144c35, 0.5);
            p.round(x, y, b[2], b[3], 1, 0x844628);
            p.round(x, y - 1.6, b[2], b[3] - 1, 1, 0xe39157);
            p.box(x + 1, y - 1.5, b[2] - 2, 1, 0xffdb9b);
            for (let j = 3; j < b[2]; j += 8) for (let k = 3; k < b[3]; k += 8) p.dot(x + j, y + k - 2, 0.58, 0x995331);
        }
        const x = c + this.x,
            y = this.y;
        if (this.mode !== 'roll' && !this.sunk) {
            const a = this.aim,
                l = this.mode === 'charge' ? 8 + this.power * 53 : 35;
            for (let i = 6; i < l; i += 4) {
                const xx = this.x + i * Math.cos(a),
                    yy = y + i * Math.sin(a);
                if (Math.abs(xx) > 104 || yy > 113 || yy < 19) break;
                p.dot(c + xx, yy, 0.84, 0xffffef, 0.94);
            }
            const d = 5 + this.power * 7;
            p.line(
                x - d * Math.cos(a) + 4 * Math.sin(a),
                y - d * Math.sin(a) - 4 * Math.cos(a),
                x - d * Math.cos(a) - 4 * Math.sin(a),
                y - d * Math.sin(a) + 4 * Math.cos(a),
                2.3,
                0x2d3845
            );
        }
        if (!this.sunk) {
            p.dot(x + 1.2, y + 1.7, 2.35, 0x10422b, 0.48);
            p.dot(x, y, 2.3, 0xc8d9d5);
            p.dot(x - 0.38, y - 0.36, 1.89, 0xffffff);
        } else p.txt('SUNK IN ' + this.strokes, c, 61, 2.1, 0xfff9bc, 'center');
        p.txt('HOLE ' + (this.hole + 1) + '/6   SHOTS ' + this.strokes, c, 4, 1.15, 0xfef5d9, 'center');
        if (this.mode === 'charge') {
            p.round(c - 57, 120, 114, 9, 3, 0x122f31);
            for (let i = 0; i < 11; i++)
                p.box(c - 54 + i * 10, 122, 8, 5, i < 11 * this.power ? mix(0xcaf266, 0xff653c, i / 10) : 0x315b4b);
        } else
            p.txt(this.mode === 'roll' ? 'ROLLING' : 'TURN TO AIM   PRESS FOR POWER', c, 122, 1.15, 0xffefbe, 'center');
    }
}
module.exports = { TidalBreak, PocketPutt };
