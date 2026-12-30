'use strict';
// Each plate keeps its alpha, cutouts and printed scale. The offline builder
// assigns a crossing value and a position across the channel to every pixel.
// Only changed sections are uploaded when the needle moves.
const zlib = require('zlib');
const TOP = 65535;

function unpack(packed, img, scale) {
    const w = img.width,
        h = img.height;
    if (
        packed.length <= 24 ||
        packed.toString('ascii', 0, 4) !== 'BAR1' ||
        packed.readUInt16LE(4) !== w ||
        packed.readUInt16LE(6) !== h ||
        packed.readUInt32LE(20) !== scale.max ||
        img.data.length !== w * h * 4
    ) {
        throw Error('bar and plate do not match');
    }
    const n = packed.readUInt32LE(8),
        length = packed.readUInt32LE(12);
    if (!n || n > w * h || length < n * 4 || length > n * 10) throw Error('bad bar size');
    const src = zlib.inflateSync(packed.slice(24));
    if (src.length !== length) throw Error('short bar');
    const index = new Uint32Array(n),
        value = new Uint16Array(n),
        depth = new Uint8Array(n);
    const coverage = new Uint8Array(n),
        ends = new Uint32Array(TOP + 1);
    let count = 0,
        last = 0;
    for (let j = 0; j < length;) {
        const y = src.readUInt16LE(j),
            x = src.readUInt16LE(j + 2),
            run = src.readUInt16LE(j + 4);
        j += 6;
        if (!run || y >= h || x + run > w || j + 4 * run > length || count + run > n || y * w + x < last)
            throw Error('bad bar run');
        last = y * w + x + run;
        let q = 0,
            d = 0;
        for (let i = last - run; i < last; i++, j += 4) {
            q = (q + src[j] + (src[j + 1] << 8)) & TOP;
            d = (d + src[j + 2]) & 255;
            if (!q || !src[j + 3]) throw Error('bad bar sample');
            ends[q]++;
            index[count] = i;
            value[count] = q;
            depth[count] = d;
            coverage[count++] = src[j + 3];
        }
    }
    if (count !== n) throw Error('incomplete bar');
    // Stable counting sort. These are starting offsets until the paint
    // arrays are filled, after which ends[q] counts all samples <= q.
    let sum = 0;
    for (let q = 0; q <= TOP; q++) {
        const size = ends[q];
        ends[q] = sum;
        sum += size;
    }
    return { n, index, value, depth, coverage, ends, color: packed.readUInt32LE(16) };
}

// Little-endian RGBA8. Preserve the exact alpha of the original instrument.
function tint(base, rgb, alpha) {
    const inv = 1 - alpha;
    return (
        (base & 0xff000000) |
        Math.round((base & 255) * inv + ((rgb >> 16) & 255) * alpha) |
        (Math.round(((base >> 8) & 255) * inv + ((rgb >> 8) & 255) * alpha) << 8) |
        (Math.round(((base >> 16) & 255) * inv + (rgb & 255) * alpha) << 16)
    );
}

// Polished outer lip, solid enamel underneath the scale, dark inside bevel.
// Minecraft has a stepped cross section along its faceted bezel.
function material(color, stepped) {
    const shades = new Uint32Array(256);
    for (let i = 0; i < shades.length; i++) {
        const d = i / 255;
        const tone = stepped
            ? d < 0.18
                ? 1
                : d < 0.45
                  ? 0.79
                  : d < 0.87
                    ? 0.56
                    : 0.32
            : d < 0.085
              ? 1
              : d > 0.94
                ? 0.28
                : 0.42 + 0.56 * Math.pow(1 - d, 1.6);
        const sheen = d < 0.045 ? (stepped ? 0.56 : 0.68 * (1 - d / 0.045)) : 0;
        const channel = (k) => Math.round(((color >> k) & 255) * tone * (1 - sheen) + 255 * sheen);
        shades[i] = (channel(16) << 16) | (channel(8) << 8) | channel(0);
    }
    return shades;
}

class Bar {
    constructor(packed, img, scale, id) {
        const s = unpack(packed, img, scale);
        this.width = img.width;
        this.pixels = img.data;
        this.face = new Uint32Array(this.pixels.buffer, this.pixels.byteOffset, img.width * img.height);
        this.max = scale.max;
        this.ends = s.ends;
        this.index = new Uint32Array(s.n);
        this.base = new Uint32Array(s.n);
        this.lit = new Uint32Array(s.n);
        this.cap = new Uint32Array(s.n);
        const stepped = id === 'minecraft';
        // Leave contrast behind the engraved red ticks at the top of the
        // round dials. Other scales have pale digits in the red sector.
        const redTicks = ['monza', 'heritage', 'classic', 'sunset', 'apex'].indexOf(id) >= 0;
        const body = material(s.color, stepped),
            red = material(redTicks ? 0xb50b20 : 0xff2815, stepped);
        const redline = scale.redFrom ? Math.round((TOP * scale.redFrom) / scale.max) : TOP + 1;
        for (let i = 0; i < s.n; i++) {
            const q = s.value[i],
                k = this.ends[q]++,
                original = this.face[s.index[i]];
            const d = s.depth[i],
                a = s.coverage[i] / 255;
            this.index[k] = s.index[i];
            this.base[k] = original;
            this.lit[k] = tint(original, (q >= redline ? red : body)[d], a * 0.96);
            this.cap[k] = tint(original, d > 236 ? 0xb5c8d0 : 0xf6fbff, a);
        }
        let length = 0;
        const p = scale.points;
        for (let i = 1; i < p.length; i++) length += Math.hypot(p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
        this.span = Math.max(1, Math.round((TOP * (stepped ? 8 : 6)) / length));
        this.q = this.count = this.head = 0;
    }

    update(cr, ref, value) {
        const q = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(1, value / this.max)) * TOP) : 0;
        if (q === this.q) return;
        const n = this.ends[q],
            head = this.ends[Math.max(0, q - this.span)];
        const from = Math.min(head, this.head),
            to = Math.max(n, this.count);
        this.q = q;
        if (n === this.count && head === this.head) return;
        this.count = n;
        this.head = head;
        // Divide long sweeps into at most eight small boxes along the arc
        // (cluster-render allows 16). A normal tick only touches the tip.
        const rects = [],
            w = this.width;
        let bytes = 0;
        const chunk = Math.ceil(this.index.length / 8);
        for (let lo = from; lo < to; lo += chunk) {
            const hi = Math.min(to, lo + chunk);
            let x0 = w,
                y0 = 720,
                x1 = -1,
                y1 = -1;
            for (let k = lo; k < hi; k++) {
                const i = this.index[k],
                    next = k >= n ? this.base[k] : k >= head ? this.cap[k] : this.lit[k];
                if (next === this.face[i]) continue;
                this.face[i] = next;
                const x = i % w,
                    y = (i / w) | 0;
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
            if (x1 < 0) continue;
            const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
            rects.push(box);
            bytes += box.w * box.h * 4;
        }
        if (!bytes) return;
        const data = Buffer.allocUnsafe(bytes);
        let pos = 0;
        for (const r of rects) {
            const row = r.w * 4;
            for (let y = r.y; y < r.y + r.h; y++) {
                const offset = 4 * (y * w + r.x);
                this.pixels.copy(data, pos, offset, offset + row);
                pos += row;
            }
        }
        cr.pixels(ref, rects, data);
    }
}

module.exports = { Bar };
