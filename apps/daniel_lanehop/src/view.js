'use strict';
/*
 * The diorama is an orthographic projection of the game's grid. Local x
 * goes across the road, y goes to the next lane, z rises off the surface.
 * Nothing here depends on a browser, fonts, files or a texture upload.
 */
const G = require('./game.js');
const FIELD_H = 132;
const AX = 19.88,
    AY = 3.61,
    BX = 6.24,
    BY = -12.63,
    UP = 15.9;
const CLEAR = 1,
    RECT = 2,
    QUAD = 15;

function ink(c, opacity) {
    return ((c << 8) | (opacity === undefined ? 255 : Math.round(opacity * 255))) >>> 0;
}

function mix(a, b, t) {
    const r = (a >>> 16) + ((b >>> 16) - (a >>> 16)) * t;
    const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
    const blue = (a & 255) + ((b & 255) - (a & 255)) * t;
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(blue);
}

const sideTint = 0x132449;
const sun = (c, k) => mix(c, 0xfff6cf, k);
const shade = (c, k) => mix(c, sideTint, k);

/* Float coordinates and integer opcodes/colours share the same wire buffer. */
class Ops {
    constructor() {
        this.n = 0;
        this.images = new Set();
        this._grow(32768);
    }
    _grow(words) {
        const f = new Float32Array(words);
        if (this.f) f.set(this.f.subarray(0, this.n));
        this.f = f;
        this.u = new Uint32Array(f.buffer);
    }
    reset(w) {
        this.n = 0;
        this.images.clear();
        this.w = w;
        return this;
    }
    // Native rounded rectangles and pictures have the same geometry payload.
    tile(op, x, y, w, h, radius, value) {
        if (w <= 0 || h <= 0 || x > this.w || x + w < 0 || y > FIELD_H || y + h < 0) return;
        const n = this.n;
        if (n + 7 > this.f.length) this._grow(this.f.length * 2);
        this.u[n] = op;
        this.f[n+1] = x;
        this.f[n+2] = y;
        this.f[n+3] = w;
        this.f[n+4] = h;
        this.f[n+5] = Math.min(radius, w/2, h/2);
        this.u[n+6] = value;
        this.n += 7;
    }
    round(x,y,w,h,r,c,a) { this.tile(4,x,y,w,h,r,ink(c,a)); }
    image(img,x,y,w,h,r) {
        this.tile(18,x,y,w,h,r||0,img.imageId);
        this.images.add(img.imageId);
    }
    clear(c) {
        this.u[this.n++] = CLEAR;
        this.u[this.n++] = ink(c);
    }
    rect(x, y, w, h, c, a) {
        if (w <= 0 || h <= 0 || x > this.w || x + w < 0 || y > FIELD_H || y + h < 0) return;
        const n = this.n;
        if (n + 6 > this.f.length) this._grow(this.f.length * 2);
        this.u[n] = RECT;
        this.f[n + 1] = x;
        this.f[n + 2] = y;
        this.f[n + 3] = w;
        this.f[n + 4] = h;
        this.u[n + 5] = ink(c, a);
        this.n = n + 6;
    }
    quad(x0, y0, x1, y1, x2, y2, x3, y3, c, a) {
        if (
            (y0 < 0 && y1 < 0 && y2 < 0 && y3 < 0) ||
            (y0 > FIELD_H && y1 > FIELD_H && y2 > FIELD_H && y3 > FIELD_H) ||
            (x0 < 0 && x1 < 0 && x2 < 0 && x3 < 0) ||
            (x0 > this.w && x1 > this.w && x2 > this.w && x3 > this.w)
        )
            return;
        const n = this.n;
        if (n + 10 > this.f.length) this._grow(this.f.length * 2);
        const f = this.f;
        this.u[n] = QUAD;
        f[n + 1] = x0;
        f[n + 2] = y0;
        f[n + 3] = x1;
        f[n + 4] = y1;
        f[n + 5] = x2;
        f[n + 6] = y2;
        f[n + 7] = x3;
        f[n + 8] = y3;
        this.u[n + 9] = ink(c, a);
        this.n = n + 10;
    }
    words() {
        return this.u.subarray(0, this.n);
    }
}

class View {
    constructor(ops, g, w) {
        this.o = ops;
        this.w = w;
        this.row = g.camX + G.CAM_BEHIND;
        const follow = Math.max(0.46, Math.min(1, 1.66 - w / 343));
        const center = Math.floor(G.WIDTH / 2);
        this.cx = center + (g.camY - center) * follow;
        this.cy = g.camY;
        // Keep the player below centre and leave a little room to look ahead.
        this.mx = w * 0.5 - 7;
        this.my = 92;
        this.near = Math.floor(this.row) - 11;
        this.far = Math.ceil(this.row) + 13;
        this.origin(0, 0, 0);
    }
    origin(x, y, z) {
        this.x = this.mx + AX * (x - this.cx) + BX * (y - this.row);
        this.y = this.my + AY * (x - this.cy) + BY * (y - this.row) - UP * z;
    }
    /* Set the origin to one lane. Inverse-project the viewport onto it
       so off-screen trees and road markings don't cost any draw calls. */
    lane(b) {
        this.origin(0, b, 0);
        this.lo = Math.floor(-this.x / AX) - 1;
        this.hi = Math.ceil((this.w - this.x) / AX) + 1;
        return this.y + AY * this.hi > -12 && this.y + AY * this.lo < FIELD_H + 43;
    }
    visible(x, extra) {
        return (
            x >= this.lo - extra && x <= this.hi + extra && this.y + x * AY > -10 - extra * AY && this.y + x * AY < FIELD_H + 39 + extra * AY
        );
    }
    // The native QUAD shader shades its screen bounding box. A single
    // diagonal strip across the entire scene would cover far more pixels
    // than the strip itself. Small adjacent sections bound that cost.
    band(x, y, z, w, d, c, a, vertical) {
        const count = Math.ceil(w / 2.48),
            span = w / count;
        const overlap = a === undefined ? 0.016 : 0.002;
        for (let i = 0; i < count; i++) {
            const left = i > 0 ? overlap : 0,
                right = i < count - 1 ? overlap : 0;
            const pos = x - w / 2 + span * (i + 0.5) + (right - left) / 2;
            if (vertical) this.front(pos, y, z, span + left + right, d, c, a);
            else this.top(pos, y, z, span + left + right, d, c, a);
        }
    }
    // A centred rectangle on the floor, or on any parallel plane.
    top(x, y, z, w, d, c, a) {
        if (w > 4.5) return this.band(x, y, z, w, d, c, a, false);
        const u = this.x + AX * x + BX * y,
            v = this.y + AY * x + BY * y - UP * z;
        const i = (AX * w) / 2,
            j = (AY * w) / 2,
            k = (BX * d) / 2,
            l = (BY * d) / 2;
        this.o.quad(u - i - k, v - j - l, u + i - k, v + j - l, u + i + k, v + j + l, u - i + k, v - j + l, c, a);
    }
    // Vertical faces use z at the bottom edge.
    front(x, y, z, w, h, c, a) {
        if (w > 4.5) return this.band(x, y, z, w, h, c, a, true);
        const u = this.x + AX * x + BX * y,
            v = this.y + AY * x + BY * y - UP * z;
        const i = (AX * w) / 2,
            j = (AY * w) / 2,
            k = UP * h;
        this.o.quad(u - i, v - j, u + i, v + j, u + i, v + j - k, u - i, v - j - k, c, a);
    }
    side(x, y, z, d, h, c, a) {
        const u = this.x + AX * x + BX * y,
            v = this.y + AY * x + BY * y - UP * z;
        const i = (BX * d) / 2,
            j = (BY * d) / 2,
            k = UP * h;
        this.o.quad(u - i, v - j, u + i, v + j, u + i, v + j - k, u - i, v - j - k, c, a);
    }
    // A raised cuboid with consistent sun from the upper left. Extend the
    // vertical faces just under the lid to close antialiased seams.
    box(x, y, z, w, d, h, color, front, side) {
        this.front(x, y - d / 2, z, w, h + 0.012, front === undefined ? shade(color, 0.21) : front);
        this.side(x + w / 2, y, z, d, h + 0.012, side === undefined ? shade(color, 0.39) : side);
        this.top(x, y, z + h, w, d, color);
    }
    // Four arbitrary 3D corners, for sloping roofs, windscreens and pennants.
    face(a, b, c, d, color, alpha) {
        const u = this.x,
            v = this.y;
        this.o.quad(
            u + AX * a[0] + BX * a[1],
            v + AY * a[0] + BY * a[1] - UP * a[2],
            u + AX * b[0] + BX * b[1],
            v + AY * b[0] + BY * b[1] - UP * b[2],
            u + AX * c[0] + BX * c[1],
            v + AY * c[0] + BY * c[1] - UP * c[2],
            u + AX * d[0] + BX * d[1],
            v + AY * d[0] + BY * d[1] - UP * d[2],
            color,
            alpha
        );
    }
    shadow(x, y, z, w, d, length) {
        this.top(x + length * 0.55, y - length * 0.27, z, w + length, d + length * 0.53, 0x173555, 0.21);
        this.top(x + 0.028, y - 0.02, z, w * 0.96, d * 0.95, 0x192947, 0.25);
    }
}

module.exports = { Ops, View, mix, sun, shade, AX, AY, BX, BY, UP, FIELD_H, CLEAR, RECT, QUAD };
