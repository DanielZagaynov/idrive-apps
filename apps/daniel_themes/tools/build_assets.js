'use strict';
/**
 * Makes what the car loads, from each theme in themes/*.json, into
 * package/assets/ (committed: the car does not run this):
 *
 *   <theme>/plate_1.png, plate_2.png   the artwork without needles or readouts
 *                           (1920x720, cut at the middle into a left and a right
 *                           half, each cropped to where it shows),
 *                           see-through where the cluster's own map and gauges
 *                           should show (theme "window", seeThrough below)
 *                           (theme "plate"; until that file exists, the render
 *                           itself, marked plateIsRender: tools/check.js fails then)
 *   <theme>/needle.png      the needle, pointing right from its pivot
 *   <theme>/hub_speed.png, hub_rpm.png   the artwork's hub caps, cut from the plate
 *   <theme>/glyphs.json[.gz]  readout characters at the target size, with a shadow
 *   <theme>/{native,preview}.png  sample cluster previews for the HMI
 *   gallery.json            pre-rendered type for the centre screen
 *   <theme>/bar_{speed,rpm}.bin    calibrated fill coordinates and stencils
 *   <theme>/theme.json      what src/cluster.js needs of the theme
 *   themes.json, fonts/OFL-Barlow.txt
 *   rhmiData/.../images/themes_icon.png   the tile: a corner of the first theme's render
 *
 *   node tools/build_assets.js [--fonts <idrive7-apps>/kit/runtime/fonts] [--ffmpeg <path>]
 *
 * Run npm ci --prefix tools on a current Node installation first.
 * Needs ffmpeg (images in) and idrive7-apps' baked Barlow atlas
 * (kit/runtime/fonts/gear_barlow.json, OFL), by default from a checkout
 * next to this repository.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const zlib = require('zlib');
const { decode } = require('../src/png.js');
const sharp = require('sharp');
const { instruments } = require('./instruments.js');
const { encode } = require('./pngenc.js');

const APP = path.join(__dirname, '..');
const OUT = path.join(APP, 'package', 'assets');
const ICON = path.join(APP, 'package', 'rhmiData', 'variantGroups', 'Common', 'images', 'themes_icon.png');
const argv = process.argv.slice(2);
const arg = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };

const FONTS = path.resolve(arg('--fonts') || process.env.THEMES_FONTS ||
    path.join(APP, '..', '..', '..', 'ref-idrive7-apps', 'kit', 'runtime', 'fonts'));
const ATLAS_SIZE = 200;              // gear_barlow's 200 px size: capitals and digits 140 px tall
const ATLAS_CAP = 140;
const CHARS = { speed: '0123456789', gear: 'PRNDSM0123456789', rpm: '0123456789,', range: '0123456789-' };

function ffmpegPath() {
    const given = arg('--ffmpeg') || process.env.FFMPEG;
    if (given) return given;
    const r = cp.spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
    if (r.status === 0) return 'ffmpeg';
    const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
    try {
        for (const d of fs.readdirSync(winget).filter((n) => /FFmpeg/i.test(n))) {
            const base = path.join(winget, d);
            for (const sub of fs.readdirSync(base)) {
                const exe = path.join(base, sub, 'bin', 'ffmpeg.exe');
                if (fs.existsSync(exe)) return exe;
            }
        }
    } catch (e) { /* none there */ }
    throw new Error('ffmpeg not found: install it or pass --ffmpeg <path>');
}

function ffmpeg(args) {
    const r = cp.spawnSync(ffmpegPath(), ['-v', 'error', '-y'].concat(args), { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr}`);
}

function rgbOf(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }

/* ---- the needle: a tapered red bar from its pivot to the right, lit from above ---- */
function needle(def) {
    const pad = 12, L = def.length, W = L + pad + 4, H = 24, cy = H / 2, SS = 4;
    const spine = def.spine && rgbOf(def.spine);
    const base = rgbOf(def.color), hi = base.map((c) => Math.min(255, Math.round(c + (255 - c) * 0.35))), lo = base.map((c) => Math.round(c * 0.62));
    const img = Buffer.alloc(W * H * 4);
    const half = (x) => { const t = Math.max(0, Math.min(1, (x - pad) / L)); return (def.base / 2) * (1 - t) + (def.tip / 2) * t; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let cover = 0, edge = 0, shade = 0;
        for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
            const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
            let h, inside;
            if (px < pad) { h = def.base / 2; inside = Math.hypot(px - pad, py - cy) <= h; }       // round base under the hub
            else if (px <= pad + L) { h = half(px); inside = Math.abs(py - cy) <= h; }
            else { h = def.tip / 2; inside = Math.hypot(px - pad - L, py - cy) <= h; }             // round tip
            if (!inside) continue;
            cover++;
            const v = (py - cy) / Math.max(h, 0.5);                                                // -1 top .. 1 bottom
            shade += v;
            if (Math.abs(v) > 0.72) edge++;
        }
        if (!cover) continue;
        const v = shade / cover, e = edge / cover, o = (y * W + x) * 4;
        for (let j = 0; j < 3; j++) {
            const lit = v < 0 ? base[j] + (hi[j] - base[j]) * Math.min(1, -v * 1.4) : base[j] + (lo[j] - base[j]) * Math.min(1, v);
            // A slim luminous inlay separates the pointer from gold dial markings.
            const inlay = spine && x > pad && x < pad + L - 14 ? Math.max(0, 1 - Math.abs(v) * 2.6) : 0;
            const shade = inlay ? lit + (spine[j] - lit) * inlay : lit;
            img[o + j] = Math.round(shade * (1 - e * 0.45));
        }
        img[o + 3] = Math.round(255 * cover / (SS * SS));
    }
    return { width: W, height: H, data: img, pivotX: pad, pivotY: cy };
}

/* ---- a hub cap: a disc of the plate around the pivot, soft-edged ---- */
function hub(plate, cx, cy, r) {
    const S = 2 * r, img = Buffer.alloc(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const d = Math.hypot(x + 0.5 - r, y + 0.5 - r), a = Math.max(0, Math.min(1, r - d));
        if (a <= 0) continue;
        const sx = Math.round(cx - r + x), sy = Math.round(cy - r + y), si = (sy * plate.width + sx) * 4, o = (y * S + x) * 4;
        plate.data.copy(img, o, si, si + 3);
        img[o + 3] = Math.round(255 * a);
    }
    return { width: S, height: S, data: img };
}

/* ---- glyphs: the atlas's, box-filtered down to the readout's size ---- */
function loadAtlas() {
    const file = path.join(FONTS, 'gear_barlow.json');
    if (!fs.existsSync(file)) throw new Error(`no ${file}: pass --fonts <idrive7-apps>/kit/runtime/fonts`);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const s = j.sizes.find((x) => x.size === ATLAS_SIZE);
    return { s, alpha: zlib.inflateSync(Buffer.from(s.alpha, 'base64')) };
}

/* Box-filters an alpha map by kx across and ky down. */
function resample(src, sw, sh, kx, ky) {
    const w = Math.max(1, Math.ceil(sw * kx)), h = Math.max(1, Math.ceil(sh * ky)), out = Buffer.alloc(w * h);
    const n = Math.max(2, Math.ceil(1 / Math.min(kx, ky)) + 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            const sx = Math.floor((x + (i + 0.5) / n) / kx), sy = Math.floor((y + (j + 0.5) / n) / ky);
            if (sx < sw && sy < sh) sum += src[sy * sw + sx];
        }
        out[y * w + x] = Math.round(sum / (n * n));
    }
    return { w, h, a: out };
}

/* Thickens strokes by r px (a round max filter), the map growing by r on each side. */
function embolden(a, w, h, r) {
    if (!(r > 0)) return { w, h, a, grow: 0 };
    const R = Math.ceil(r), W = w + 2 * R, H = h + 2 * R, out = Buffer.alloc(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let m = 0;
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
            const d = Math.hypot(dx, dy);
            if (d > r + 0.5) continue;
            const sx = x - R + dx, sy = y - R + dy;
            if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
            const v = a[sy * w + sx] * Math.min(1, r + 0.5 - d);   // soft edge on the last half pixel
            if (v > m) m = v;
        }
        out[y * W + x] = Math.round(m);
    }
    return { w: W, h: H, a: out, grow: R };
}

function blur(a, w, h, R) {
    const W = w + 2 * R, H = h + 2 * R;
    let m = new Float32Array(W * H);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[(y + R) * W + x + R] = a[y * w + x];
    for (let pass = 0; pass < 2; pass++) {
        const t = new Float32Array(W * H), u = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let s = 0;
            for (let d = -R; d <= R; d++) { const xx = x + d; if (xx >= 0 && xx < W) s += m[y * W + xx]; }
            t[y * W + x] = s / (2 * R + 1);
        }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let s = 0;
            for (let d = -R; d <= R; d++) { const yy = y + d; if (yy >= 0 && yy < H) s += t[yy * W + x]; }
            u[y * W + x] = s / (2 * R + 1);
        }
        m = u;
    }
    const out = Buffer.alloc(W * H);
    for (let i = 0; i < out.length; i++) out[i] = Math.min(255, Math.round(m[i]));
    return { w: W, h: H, a: out };
}

/* The comma Barlow's baked atlas lacks: a round dot with a tail, at the readout's size. */
function comma(cap) {
    const r = Math.max(1.5, cap * 0.1), tail = cap * 0.2, w = Math.ceil(2 * r + 2), h = Math.ceil(2 * r + tail), SS = 4, a = Buffer.alloc(w * h);
    const cx = r + 1, cy = r;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let c = 0;
        for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
            const px = x + (i + 0.5) / SS, py = y + (j + 0.5) / SS;
            const inDot = Math.hypot(px - cx, py - cy) <= r;
            const t = (py - cy) / (tail + r);                      // the tail: leaning left, thinning
            const inTail = py > cy && t <= 1 && Math.abs(px - (cx + r * 0.3 - t * r * 1.1)) <= r * 0.55 * (1 - t * 0.7);
            if (inDot || inTail) c++;
        }
        a[y * w + x] = Math.round(255 * c / (SS * SS));
    }
    return { w, h, ox: 0, oy: -Math.round(2 * r), adv: Math.round(2 * r + cap * 0.12), a };
}

/* A readout's glyphs: def.capHeight tall, def.stretch (1) times as wide, strokes def.bold px heavier. */
function font(atlas, def, chars) {
    const cap = def.capHeight, stretch = def.stretch || 1, bold = def.bold || 0;
    // bold grows the ink `bold` px on every side: scale to cap - 2 * bold so the capitals end cap tall
    const k = (cap - 2 * bold) / ATLAS_CAP, R = Math.max(2, Math.round(cap * 0.06)), glyphs = {};
    for (const ch of chars) {
        let g;
        if (ch === ',') g = comma(cap);
        else {
            const src = atlas.s.glyphs[ch.charCodeAt(0)];
            if (!src) throw new Error(`gear_barlow has no '${ch}'`);
            let kx = k * stretch;
            // Fit the wider M beside the widest digit in the existing layer.
            // Keep the other glyphs and the renderer's image budget unchanged.
            if (ch === 'M') {
                const digit = Math.max(...Array.from('123456789', c => atlas.s.glyphs[c.charCodeAt(0)][6]));
                const room = def.box[2] - Math.round(digit * kx + 2 * bold) - 6;
                kx = Math.min(kx, (room - 2 * bold) / src[6]);
            }
            const bm = Buffer.alloc(src[2] * src[3]);
            for (let y = 0; y < src[3]; y++) atlas.alpha.copy(bm, y * src[2], (src[1] + y) * atlas.s.atlasW + src[0], (src[1] + y) * atlas.s.atlasW + src[0] + src[2]);
            const r = resample(bm, src[2], src[3], kx, k);
            // the emboldened map is padded by e.grow; its ink sits `bold` right of the pen and on the baseline
            const e = embolden(r.a, r.w, r.h, bold), b = Math.round(bold);
            g = { w: e.w, h: e.h, ox: Math.round(src[4] * kx) - e.grow + b, oy: Math.round(src[5] * k) - e.grow - b,
                adv: Math.round(src[6] * kx + 2 * bold), a: e.a };
        }
        const s = blur(g.a, g.w, g.h, R);
        glyphs[ch] = { w: g.w, h: g.h, ox: g.ox, oy: g.oy, adv: g.adv, a: g.a.toString('base64'),
            s: { w: s.w, h: s.h, ox: g.ox - R, oy: g.oy - R, a: s.a.toString('base64') } };
    }
    return { capHeight: cap, pad: R, shadow: { dx: Math.round(cap * 0.03), dy: Math.max(1, Math.round(cap * 0.05)), alpha: 0.6 }, glyphs };
}

/* Where the plate lets the cluster show through (alpha 0): the panel is
 * drawn over the whole cluster, so whatever of the plate stays opaque hides
 * the map (Maps on cluster or BMW's own), the fuel and temperature gauges,
 * the gear and the bottom bar. A theme's "window":
 *
 *   keep    shapes the plate shows in; anything outside them is see-through.
 *           Without it the whole plate is kept, unless "cut" is missing too:
 *           then each gauge's disc is kept (its pivot to its farthest
 *           number, plus "ring" px, 70 by default).
 *   cut     shapes made see-through inside what is kept.
 *   feather px over which an edge fades (24); a shape's own "feather" overrides it.
 *
 * Shapes: {"circle": [cx, cy, r]}, {"ellipse": [cx, cy, rx, ry]},
 * {"rect": [x, y, w, h], "radius": r}, in cluster pixels. */
function shapeDistance(s, x, y) {      // < 0 inside, px
    if (s.circle) return Math.hypot(x - s.circle[0], y - s.circle[1]) - s.circle[2];
    if (s.ellipse) {
        const [cx, cy, rx, ry] = s.ellipse;
        return (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
    }
    if (s.rect) {
        const [rx, ry, w, h] = s.rect, r = Math.min(s.radius || 0, w / 2, h / 2);
        const qx = Math.abs(x - (rx + w / 2)) - (w / 2 - r), qy = Math.abs(y - (ry + h / 2)) - (h / 2 - r);
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    throw new Error(`window shape ${JSON.stringify(s)}: not a circle, ellipse or rect`);
}

function windowOf(t) {
    const w = t.window || {};
    if (w.keep || w.cut) return { keep: w.keep || null, cut: w.cut || [], feather: w.feather || 24 };
    const disc = (g) => {
        const sc = t[g], far = Math.max.apply(null, sc.points.map((p) => Math.hypot(p[1] - sc.pivot[0], p[2] - sc.pivot[1])));
        return { circle: [sc.pivot[0], sc.pivot[1], Math.round(far + (w.ring == null ? 70 : w.ring))] };
    };
    return { keep: [disc('speed'), disc('rpm')], cut: [], feather: w.feather || 24 };
}

function seeThrough(plate, t) {
    const win = windowOf(t), f = win.feather;
    /* 1 well inside a shape, 0 at its edge and outside: an edge fades inwards */
    const inside = (shapes, x, y) => shapes.reduce((m, s) => Math.max(m, Math.max(0, Math.min(1, -shapeDistance(s, x, y) / (s.feather || f)))), 0);
    for (let y = 0; y < plate.height; y++) {
        for (let x = 0; x < plate.width; x++) {
            const keep = win.keep ? inside(win.keep, x + 0.5, y + 0.5) : 1;
            const a = keep * (1 - inside(win.cut, x + 0.5, y + 0.5));
            const o = (y * plate.width + x) * 4 + 3;
            plate.data[o] = Math.round(plate.data[o] * a);
        }
    }
}

/* The plate cut into its left and right halves (at column 'mid'), each
 * cropped to where it is not see-through: the clear middle and edges cost
 * the renderer no picture memory. */
function splitPlate(plate, mid) {
    const W = plate.width, H = plate.height;
    return [[0, mid], [mid, W]].map((cols, i) => {
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = cols[0]; x < cols[1]; x++) {
            if (plate.data[(y * W + x) * 4 + 3] === 0) continue;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        if (x1 < 0) return null;
        const w = x1 - x0 + 1, h = y1 - y0 + 1, data = Buffer.alloc(w * h * 4);
        for (let y = 0; y < h; y++) plate.data.copy(data, y * w * 4, ((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4);
        return { file: `plate_${i + 1}.png`, x: x0, y: y0, img: { width: w, height: h, data } };
    }).filter(Boolean);
}

/* A theme's fuel gauge from its bake (theme "fuel": bake, x, y, tankL): three
 * panels stacked, the gauge empty, the gauge full, and per pixel of that the
 * fuel % from which it shows (red; alpha 0: never). The empty gauge goes on the
 * plate (after the window, so it shows whole) over dark where it fills; the full one and the levels,
 * cropped to where they change, go to fuel_fill.png and fuel_vals.png. */
/* A bake made at n times the cluster size, back to it: the pictures by
 * averaging each n x n block (weighted by alpha, so edges stay clean), each
 * pixel's % as the mean of those it covers that fill. */
function shrinkBake(img, n) {
    if (n === 1) return img;
    const W = img.width / n, H = img.height / 3 / n, SW = img.width, SH = img.height / 3, out = Buffer.alloc(W * H * 3 * 4);
    for (let k = 0; k < 3; k++) {
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                let r = 0, g = 0, b = 0, a = 0, vs = 0, vn = 0;
                for (let j = 0; j < n; j++) {
                    for (let i = 0; i < n; i++) {
                        const o = ((k * SH + y * n + j) * SW + x * n + i) * 4, al = img.data[o + 3];
                        if (k === 2) { if (al) { vs += img.data[o]; vn++; } continue; }
                        r += img.data[o] * al; g += img.data[o + 1] * al; b += img.data[o + 2] * al; a += al;
                    }
                }
                const d = ((k * H + y) * W + x) * 4;
                if (k === 2) { if (vn) { out[d] = Math.round(vs / vn); out[d + 3] = 255; } continue; }
                if (!a) continue;
                out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); out[d + 3] = Math.round(a / (n * n));
            }
        }
    }
    return { width: W, height: H * 3, data: out };
}

function bakeGauge(plate, f, dir, name) {
    const img = shrinkBake(decode(fs.readFileSync(path.join(APP, f.bake))), f.supersample || 1), W = img.width, H = img.height / 3, px = (k, x, y) => ((k * H + y) * W + x) * 4;
    // Reuse the owner's gauge geometry and thresholds. Preserve the red
    // reserve and blue/cold markers while anodising the wood to match.
    if (f.tint) {
        const color = rgbOf(f.tint);
        for (let i = 0; i < 2 * W * H * 4; i += 4) {
            const r = img.data[i], g = img.data[i+1], b = img.data[i+2];
            if (!img.data[i+3] || (i < W*H*4 && (b > r || (r > 130 && g < r * .23)))) continue;
            let v = Math.min(1, r / 217), mix = Math.max(0, (b - 100) / 155);
            if (i >= W*H*4 && f.finish !== 'grain') {
                const x = (i/4) % W, y = Math.floor(i/4/W) - H;
                const pct = img.data[i + W*H*4];
                const rim = Math.max(0, (r + g - 350) / 160);
                mix = rim * .8;
                v = .41 + pct * .004 + rim * .45;
                if (f.finish === 'pixel') {
                    const a = Math.floor(x / 8), b = Math.floor(y / 8);
                    v = .45 + ((a*31 + b*23 + a*b*7) % 13) * .034 + rim * .35;
                    if (x%8===0 || y%8===0) v *= .56;
                    else if(y%8===1) v += .13;
                }
                v = Math.min(1, v);
            }
            for (let j = 0; j < 3; j++) img.data[i+j] = Math.round((color[j] * (1 - mix) + 255 * mix) * v);
        }
    }
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    /* frames (the temperature gauge's pointer and words): pictures pasted over
     * the fill; the gauge's layer covers them too */
    const meta = f.framesMeta ? JSON.parse(fs.readFileSync(path.join(APP, f.framesMeta), 'utf8')) : null;
    const rects = meta ? meta.pointer.concat(Object.keys(meta.words).map((k) => meta.words[k])) : [];
    rects.forEach((r) => { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w - 1); y1 = Math.max(y1, r.y + r.h - 1); });
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const s = px(0, x, y), a = img.data[s + 3] / 255, cx = f.x + x, cy = f.y + y;
            const fills = img.data[px(2, x, y) + 3] ? img.data[px(1, x, y) + 3] / 255 : 0;
            if (img.data[px(2, x, y) + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
            if (cx < 0 || cy < 0 || cx >= plate.width || cy >= plate.height) continue;
            const d = (cy * plate.width + cx) * 4;
            if (fills) {   // dark where it is empty, as in the design, as soft as the fill's own edge (the right side fades)
                const ab0 = plate.data[d + 3] / 255, ao0 = fills + ab0 * (1 - fills), dk = f.tint ? [9, 14, 20] : [18, 11, 7];
                for (let k = 0; k < 3; k++) plate.data[d + k] = Math.round((dk[k] * fills + plate.data[d + k] * ab0 * (1 - fills)) / ao0);
                plate.data[d + 3] = Math.round(ao0 * 255);
            }
            if (!a) continue;
            const ab = plate.data[d + 3] / 255, ao = a + ab * (1 - a);
            for (let k = 0; k < 3; k++) plate.data[d + k] = Math.round((img.data[s + k] * a + plate.data[d + k] * ab * (1 - a)) / ao);
            plate.data[d + 3] = Math.round(ao * 255);
        }
    }
    if (f.x + x0 < 0 || f.y + y0 < 0 || f.x + x1 >= plate.width || f.y + y1 >= plate.height) throw new Error(`${name}: the gauge's fill is off the cluster`);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, fill = Buffer.alloc(w * h * 4), vals = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        img.data.copy(fill, y * w * 4, px(1, x0, y0 + y), px(1, x0 + w, y0 + y));
        img.data.copy(vals, y * w * 4, px(2, x0, y0 + y), px(2, x0 + w, y0 + y));
    }
    writePng(path.join(dir, `${name}_fill.png`), { width: w, height: h, data: fill });
    writePng(path.join(dir, `${name}_vals.png`), { width: w, height: h, data: vals });
    const out = Object.assign({}, f, { fill: `${name}_fill.png`, vals: `${name}_vals.png`, x: f.x + x0, y: f.y + y0 });
    ['note', 'bake', 'supersample', 'framesMeta', 'tint', 'finish'].forEach((k) => delete out[k]);
    if (meta) {
        fs.copyFileSync(path.join(APP, f.frames), path.join(dir, `${name}_frames.png`));
        const at = (r) => ({ x: r.x - x0, y: r.y - y0, w: r.w, h: r.h, ay: r.ay });   // in the layer
        out.frames = `${name}_frames.png`;
        out.pointer = meta.pointer.map(at);
        out.words = {};
        Object.keys(meta.words).forEach((k) => { out.words[k] = at(meta.words[k]); });
    }
    return out;
}

function writePng(file, img) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encode(img.width, img.height, img.data));
}

async function buildTheme(src, atlas) {
    const t = JSON.parse(fs.readFileSync(src, 'utf8'));
    const dir = path.join(OUT, t.id);
    fs.mkdirSync(dir, { recursive: true });
    const plateSrc = t.plate || t.layout || t.render;
    const plateIsRender = !!t.render && plateSrc === t.render;
    let plate;
    if (t.id === 'christmas') {
        ffmpeg(['-i', path.join(APP, plateSrc), '-vf', 'scale=1920:720:flags=lanczos', '-pix_fmt', 'rgba', '-frames:v', '1', path.join(dir, 'plate.png')]);
        plate = decode(fs.readFileSync(path.join(dir, 'plate.png')));
        fs.unlinkSync(path.join(dir, 'plate.png'));
    } else plate = await instruments(t);
    const n = needle(t.needle);
    if (t.hubRadius) writePng(path.join(dir, 'needle.png'), n);
    for (const g of ['speed','rpm']) {
        if (!t[g].digital) writePng(path.join(dir, 'hub_' + g + '.png'), hub(plate, ...t[g].pivot, t.hubRadius));
    }
    seeThrough(plate, t);
    const fuel = t.fuel ? bakeGauge(plate, t.fuel, dir, 'fuel') : undefined;
    const temp = t.temp ? bakeGauge(plate, t.temp, dir, 'temp') : undefined;
    const plates = splitPlate(plate, Math.round((t.speed.pivot[0] + t.rpm.pivot[0]) / 2));
    for (const p of plates) {
        if (t.id === 'christmas') writePng(path.join(dir,p.file),p.img);
        else {
            const {width,height,data}=p.img;
            await sharp(data,{raw:{width,height,channels:4}})
                .png({palette:true,colours:256,dither:.21,effort:5,compressionLevel:9})
                .toFile(path.join(dir,p.file));
        }
    }
    const fonts = {};
    Object.keys(t.readouts).forEach((k) => { fonts[k] = font(atlas, t.readouts[k], CHARS[k]); });
    // Compress the readout alpha maps on disk. No extra dependency on the head unit.
    const glyphFile = t.id === 'christmas' ? 'glyphs.json' : 'glyphs.json.gz';
    const glyphData = JSON.stringify(fonts);
    fs.writeFileSync(path.join(dir, glyphFile), t.id === 'christmas' ? glyphData : zlib.gzipSync(glyphData,{level:9}));
    const runtime = {
        id: t.id, name: t.name, plateIsRender, ...(t.id !== 'christmas' ? {glyphFile} : {}), plates: plates.map((p) => ({ file: p.file, x: p.x, y: p.y })),
        speed: t.speed, rpm: t.rpm, hubRadius: t.hubRadius, readouts: t.readouts, level: t.level, fuel, temp,
        needle: Object.assign({}, t.needle, { pivotX: n.pivotX, pivotY: n.pivotY })
    };
    const json = JSON.stringify(runtime, null, 2);
    const compact = json.replace(/\[\s+([-\d.]+),\s+([-\d.]+),\s+([-\d.]+)\s+\]/g,'[$1, $2, $3]');
    fs.writeFileSync(path.join(dir, 'theme.json'), (t.id === 'christmas' ? json : compact) + '\n');
    return { t, plateSrc, plateIsRender };
}

async function main() {
    const atlas = loadAtlas();
    const srcs = fs.readdirSync(path.join(APP, 'themes')).filter((f) => f.endsWith('.json')).sort();
    const order = ['christmas','tide','apex','orbit','minecraft','monza','clockwork','touring','arcade','classic','ember','air','glacier','heritage','track','stealth','sunset'];
    const built = [];
    for (const f of srcs.sort((a,b)=>order.indexOf(a.slice(0,-5))-order.indexOf(b.slice(0,-5)))) {
        const item = await buildTheme(path.join(APP,'themes',f),atlas);
        built.push(item);
        console.log('Built ' + item.t.id);
    }
    const themes = built.map(({t}) => ({id:t.id,name:t.name,accent:t.accent || '#ffba50'}));
    fs.writeFileSync(path.join(OUT,'themes.json'),JSON.stringify({themes},null,2)+'\n');
    fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });
    fs.copyFileSync(path.join(FONTS, 'OFL-Barlow.txt'), path.join(OUT, 'fonts', 'OFL-Barlow.txt'));
    fs.mkdirSync(path.dirname(ICON), { recursive: true });
    require('./build_bars.js').buildBars();
    await require('./preview.js').previews();
    await require('./build_picker.js').buildPicker();
    await require('./gallery_preview.js').gallery();
    const first = built.find(({t})=>t.id==='christmas').t;      // its "icon" (a square picture), else a corner of its render
    ffmpeg(['-i', path.join(APP, first.icon || first.render), '-vf', first.icon ? 'scale=140:140:flags=lanczos' : 'scale=1920:720:flags=lanczos,crop=420:420:40:110,scale=140:140:flags=lanczos', '-pix_fmt', 'rgb24', '-frames:v', '1', ICON]);
    built.forEach((b) => console.log(`${b.t.id}: plate from ${b.plateSrc}${b.plateIsRender ? '  (NOT a clean plate: the render, with its painted needles and numbers)' : ''}`));
    console.log(`wrote ${path.relative(APP, OUT)} and the tile icon`);
}

main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
});
