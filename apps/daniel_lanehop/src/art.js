'use strict';
// A small drawing vocabulary over the same 132-unit field and two primitives
// used by Lane Hop. Every scene is a new command stream on each update.
const { text, textWidth, FIELD_H } = require('./draw.js');
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (v, n) => ((v % n) + n) % n;
function mix(a, b, t) {
    t = clamp(t, 0, 1);
    const lerp = (x, y) => Math.round((x & 255) * (1 - t) + (y & 255) * t);
    return (lerp(a >> 16, b >> 16) << 16) | (lerp(a >> 8, b >> 8) << 8) | lerp(a, b);
}
function hash(n) {
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

class Paint {
    constructor(o, w) {
        this.o = o;
        this.w = w;
        this.cx = w / 2;
        this.h = FIELD_H;
    }
    clear(c) {
        this.o.clear(c);
    }
    box(x, y, w, h, c, a) {
        this.o.rect(x, y, w, h, c, a);
    }
    q(x, y, u, v, r, s, j, k, c, a) {
        this.o.quad(x, y, u, v, r, s, j, k, c, a);
    }
    tri(x, y, u, v, r, s, c, a) {
        this.q(x, y, u, v, r, s, r, s, c, a);
    }
    line(x, y, u, v, width, c, a) {
        const len = Math.sqrt((u - x) * (u - x) + (v - y) * (v - y));
        if (len < 0.0001) return;
        const k = width / (2 * len),
            dx = (y - v) * k,
            dy = (u - x) * k;
        this.q(x + dx, y + dy, u + dx, v + dy, u - dx, v - dy, x - dx, y - dy, c, a);
    }
    oval(x, y, rx, ry, c, a) {
        if (x + rx < 0 || x - rx > this.w || y + ry < 0 || y - ry > this.h || rx < 0.015 || ry < 0.015) return;
        const slices = rx > 14 || ry > 14 ? 20 : rx > 4 || ry > 4 ? 10 : 6;
        let px = 0,
            py = -ry;
        for (let i = 1; i <= slices; i++) {
            const t = (i * Math.PI) / slices,
                nx = Math.sin(t) * rx,
                ny = -Math.cos(t) * ry;
            this.q(x - px, y + py, x + px, y + py, x + nx, y + ny, x - nx, y + ny, c, a);
            px = nx;
            py = ny;
        }
    }
    dot(x, y, r, c, a) {
        this.o.round(x - r, y - r, 2 * r, 2 * r, r, c, a);
    }
    ring(x, y, r, w, c, start, end, a) {
        const from = start === undefined ? 0 : start,
            to = end === undefined ? TAU : end;
        const n = Math.max(3, Math.ceil(Math.abs(to - from) * Math.max(2, Math.sqrt(r) * 2)));
        let u = Math.cos(from),
            v = Math.sin(from);
        for (let i = 1; i <= n; i++) {
            const t = from + ((to - from) * i) / n,
                s = Math.cos(t),
                h = Math.sin(t);
            this.q(
                x + u * r,
                y + v * r,
                x + s * r,
                y + h * r,
                x + s * (r - w),
                y + h * (r - w),
                x + u * (r - w),
                y + v * (r - w),
                c,
                a
            );
            u = s;
            v = h;
        }
    }
    round(x, y, w, h, r, c, a) {
        this.o.round(x, y, w, h, r, c, a);
    }
    fade(y, h, top, bottom, n) {
        const bands = n || 36;
        for (let i = 0; i < bands; i++)
            this.box(0, y + (h * i) / bands, this.w, h / bands + 0.08, mix(top, bottom, i / (bands - 1)));
    }
    txt(s, x, y, k, c, align) {
        s = String(s);
        const width = textWidth(s, k);
        text(this.o, s, x - (align === 'center' ? width / 2 : align === 'right' ? width : 0), y, k, c);
    }
    sun(x, y, r, c) {
        for (let i = 4; i > 0; i--) this.dot(x, y, r + i * 4, c, 0.035 * i);
        this.dot(x, y, r, c);
    }
    stars(t, n) {
        for (let i = 0; i < n; i++) {
            const x = hash(99 + i) * this.w,
                y = hash(555 + i) * this.h;
            const a = 0.55 + 0.35 * Math.sin(i + t * 1.7);
            this.box(x, y, 0.65, 0.65, 0xe1fbff, a);
            if (i % 12 === 3) {
                this.box(x - 1, y, 2.7, 0.5, 0xffffff, a);
                this.box(x, y - 1, 0.5, 2.7, 0xffffff, a);
            }
        }
    }
    cloud(x, y, k, c) {
        this.oval(x, y, 15 * k, 2.9 * k, c);
        this.dot(x - 5 * k, y - 2 * k, 4.6 * k, c);
        this.dot(x + 2 * k, y - 3 * k, 6.4 * k, c);
        this.dot(x + 8 * k, y - 1 * k, 3.2 * k, c);
    }
    ridge(y, step, h, c, dx, seed, snow) {
        for (let j = -1; j < this.w / step + 2; j++) {
            const n = j + Math.floor(dx / step) + seed;
            const x = j * step - wrap(dx, step),
                a = y - h * hash(n),
                b = y - h * hash(n + 1);
            const base = Math.max(this.h, y + 1);
            this.q(x, a, x + step + 0.1, b, x + step + 0.1, base, x, base, c);
            if (snow && a < b) this.tri(x, a, x + step * 0.4, a + 0.4 * (b - a), x, a + 4, snow);
        }
    }
}
module.exports = { Paint, TAU, clamp, mix, hash, wrap };
