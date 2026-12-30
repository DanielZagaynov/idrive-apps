'use strict';
// Bake coverage and telemetry coordinates only. The pixels the car displays
// are computed from its own level, the theme palette and the original plate.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { outlines, colors } = require('./rail_profiles.js');
const { decode } = require('../src/png.js');
const root = path.join(__dirname, '..', 'package', 'assets');
const unit = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const TAU = 2 * Math.PI;
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

// Smooth the measured contours independently. A needle is radial, whereas
// the bezel is both curved and nearly flat at the top of the dial.
function contour(points, angular, faceted, delta) {
    const path = [];
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i - 1] || points[i],
            b = points[i],
            c = points[i + 1],
            d = points[i + 2] || c;
        const n = faceted ? 1 : 16;
        for (let j = 0; j < n; j++) {
            const u = j / n;
            path.push(
                b.map(
                    (v, k) =>
                        v +
                        0.5 *
                            u *
                            (c[k] -
                                a[k] +
                                u * (2 * a[k] - 5 * v + 4 * c[k] - d[k] + u * (-a[k] + 3 * v - 3 * c[k] + d[k])))
                )
            );
        }
    }
    const last = points[points.length - 1];
    path.push(last, [last[0] + 150, last[1]]);
    return angular(path.map(([x, y]) => [x + delta, y]));
}

// Convert every pixel's angle to a calibrated value by intersecting the same
// segment as aim(). This supports clockwise and counter-clockwise instruments.
function radial(t, key) {
    const right = key === 'rpm',
        s = t[key],
        id = t.id;
    const view = (x) => (right ? 1920 - x : x);
    const X = view(s.pivot[0]),
        Y = s.pivot[1],
        p = s.points;
    const [start, second] = p.map((q) => [view(q[1]) - X, q[2] - Y]);
    const direction = Math.sign(cross(start, second)),
        origin = Math.atan2(start[1], start[0]);
    const phase = (x, y) => {
        const v = direction * (Math.atan2(y, x) - origin);
        return v < -0.75 ? v + TAU : v > TAU - 0.75 ? v - TAU : v;
    };
    const angular = (list) => list.map(([x, y]) => [x - X, y - Y, phase(x - X, y - Y)]);
    const scale = angular(p.map((q) => [view(q[1]), q[2]])),
        max = scale[scale.length - 1][2];
    function intersection(points, a, x, y) {
        let l = 0,
            h = points.length - 1;
        while (h > l + 1) {
            const m = (h + l) >> 1;
            if (points[m][2] < a) l = m;
            else h = m;
        }
        const [ax, ay] = points[l],
            [bx, by] = points[l + 1];
        const dx = bx - ax,
            dy = by - ay,
            den = x * dy - y * dx;
        return { r: (ax * by - ay * bx) / den, i: l, u: unit((ax * y - ay * x) / den) };
    }
    let outside, inside, ring;
    const profile = outlines[id];
    if (profile) {
        const adjust = right && id === 'christmas' ? 4 : right && id === 'track' ? -4 : 0;
        outside = contour(profile[0], angular, id === 'minecraft', adjust);
        inside = contour(profile[1], angular, id === 'minecraft', adjust);
    } else if (id === 'apex') {
        outside = angular([
            [250, 555],
            [96, 347],
            [266, 124],
            [805, 124]
        ]);
        inside = angular([
            [309, 515],
            [167, 347],
            [301, 177],
            [805, 177]
        ]);
    } else {
        ring = { classic: [251, 181], heritage: [233, 165], monza: [290, 205], sunset: [266, 209] }[id];
        if (!ring) throw new Error('No channel for ' + id);
    }
    const cut = {
        christmas: 766,
        minecraft: 805,
        orbit: 762,
        tide: 778,
        clockwork: 771,
        track: 785,
        glacier: 777,
        ember: 776,
        arcade: 775
    }[id];
    // Precompute radii per ray at less than a quarter pixel resolution.
    const count = Math.ceil(max * 3000),
        inner = new Float64Array(count + 1),
        outer = new Float64Array(count + 1),
        q = new Float64Array(count + 1);
    for (let i = 0; i <= count; i++) {
        const angle = (max * i) / count,
            theta = origin + direction * angle,
            x = Math.cos(theta),
            y = Math.sin(theta);
        const hit = intersection(scale, angle, x, y);
        q[i] = mix(p[hit.i][0], p[hit.i + 1][0], hit.u) / s.max;
        outer[i] = ring ? ring[0] : intersection(outside, angle, x, y).r;
        inner[i] = ring ? ring[1] : intersection(inside, angle, x, y).r;
        if (!(outer[i] - inner[i] > 10 && outer[i] < 850 && inner[i] > 68 && Number.isFinite(q[i]))) {
            throw Error(id + ' ' + key + ' invalid edge at ' + q[i] + ' ' + inner[i] + '..' + outer[i]);
        }
    }
    return (u, v) => {
        const px = view(u),
            x = px - X,
            y = v - Y,
            step = (phase(x, y) * count) / max;
        if (step < 0 || step > count || (cut && px > cut)) return;
        const i = Math.min(count - 1, Math.floor(step)),
            a = step - i;
        const top = mix(outer[i], outer[i + 1], a),
            base = mix(inner[i], inner[i + 1], a);
        const r = Math.sqrt(x * x + y * y);
        if (r > top + 0.5 || r < base - 0.5) return;
        const mask = unit(Math.min(top - r, r - base) + 0.5) * (cut ? unit((cut - px) * 0.2) : 1);
        return [mix(q[i], q[i + 1], a), unit((top - r) / (top - base)), mask];
    };
}

function linear(t, key) {
    const p = t[key].points;
    const [x0, y0] = p[0].slice(1),
        [x1, y1] = p[p.length - 1].slice(1);
    const w = { air: 28, stealth: 11, touring: 24, monza: 20 }[t.id];
    if (!w) throw Error('No bar profile for ' + t.id);
    return (x, y) => {
        const f = x1 === x0 ? (y - y0) / (y1 - y0) : (x - x0) / (x1 - x0);
        if (f < 0 || f > 1) return;
        let d = x1 === x0 ? (x - x0) * (key === 'rpm' ? -1 : 1) : y - y0;
        if (t.id === 'touring') d -= 45 * Math.sin(Math.PI * f);
        const edge = w / 2 - Math.abs(d);
        if (edge < -0.5) return;
        return [f, unit(d / w + 0.5), unit(edge + 0.5)];
    };
}

// Stencil the printed graduations out of the live fill at build time. The
// two-pixel keyline keeps small numbers readable against a bright bar.
function stencil(t, image, plate) {
    const { width: w, height: h, data } = image,
        ink = new Uint8Array(w * h);
    const copper = t.id === 'heritage' || t.id === 'arcade';
    for (let i = 0; i < w * h; i++) {
        const r = data[i * 4],
            g = data[i * 4 + 1],
            b = data[i * 4 + 2];
        let value = Math.min(r * 1.22, g * 1.22, b * 1.72);
        if (copper) value = Math.max(value, Math.min(r, g * 1.6));
        if (r > 145 && r > g * 2 && b < 130) value = Math.max(value, r * 0.88);
        // Keep the pale numerals and stone ticks. Earth, ore and lava
        // behind them are texture, even where orange highlights are bright.
        if (t.id === 'minecraft') {
            value = Math.min(r, g, b * 1.24);
            const x = plate.x + (i % w),
                y = plate.y + Math.floor(i / w);
            if (x > 1230 && x < 1371 && y < 165) {
                // Hot lava behind the four minor graduations is almost
                // white. Only the raised ticks should break through here.
                const tick =
                    y >= 139 &&
                    ((x >= 1245 && x <= 1257) ||
                        (x >= 1281 && x <= 1294) ||
                        (x >= 1317 && x <= 1324) ||
                        (x >= 1344 && x <= 1354));
                if (!tick) value = 0;
            }
            ink[i] = Math.round(255 * unit((value - 111) / 57));
        } else {
            ink[i] = Math.round(255 * unit((value - 76) / 94));
        }
    }
    return (x, y) => {
        const i = y * w + x,
            center = ink[i];
        if (center === 255) return 0;
        const near = Math.max(ink[i - 1] || 0, ink[i + 1] || 0, ink[i - w] || 0, ink[i + w] || 0);
        const rim = Math.max(
            ink[i - 2] || 0,
            ink[i + 2] || 0,
            ink[i - w * 2] || 0,
            ink[i + w * 2] || 0,
            ink[i - w - 1] || 0,
            ink[i - w + 1] || 0,
            ink[i + w - 1] || 0,
            ink[i + w + 1] || 0
        );
        return 1 - Math.max(center, near * 0.86, rim * 0.55) / 255;
    };
}

// Scanline runs hold a 16-bit threshold, the depth across the ribbon and
// edge coverage. Delta coding keeps the files small and avoids geometry
// calculations and comparison sorts on the older head unit.
function bake(t, key, plate, image) {
    const straight = t[key].digital && t.id !== 'apex' && t.id !== 'sunset';
    const point = straight ? linear(t, key) : radial(t, key);
    const { width: w, height: h } = image;
    const mask = stencil(t, image, plate);
    const buf = Buffer.alloc(w * h * 10);
    let end = 0,
        count = 0;
    for (let y = 0; y < h; y++) {
        let run = -1,
            n = 0,
            prev = 0,
            across = 0;
        for (let x = 0; x < w; x++) {
            const sample = point(x + plate.x + 0.5, y + plate.y + 0.5);
            const visible = image.data[(y * w + x) * 4 + 3];
            const coverage = sample ? Math.round(255 * sample[2] * unit((visible - 105) / 100) * mask(x, y)) : 0;
            if (!coverage) {
                run = -1;
                continue;
            }
            if (run === -1) {
                run = end;
                prev = 0;
                across = 0;
                n = 0;
                buf.writeUInt16LE(y, end);
                buf.writeUInt16LE(x, end + 2);
                end += 6;
            }
            const q = Math.max(1, Math.round(sample[0] * 65535)),
                depth = Math.round(sample[1] * 255);
            buf.writeUInt16LE((q - prev) & 65535, end);
            buf[end + 2] = (depth - across) & 255;
            buf[end + 3] = coverage;
            prev = q;
            across = depth;
            end += 4;
            count++;
            buf.writeUInt16LE(++n, run + 4);
        }
    }
    const header = Buffer.alloc(24);
    header.write('BAR1');
    header.writeUInt16LE(w, 4);
    header.writeUInt16LE(h, 6);
    header.writeUInt32LE(count, 8);
    header.writeUInt32LE(end, 12);
    header.writeUInt32LE(parseInt(colors[t.id][key === 'rpm' ? 1 : 0].slice(1), 16), 16);
    header.writeUInt32LE(t[key].max, 20);
    const packed = zlib.deflateSync(buf.slice(0, end), { level: 9 });
    return Buffer.concat([header, packed]);
}
function buildBars(list) {
    let total = 0;
    for (const { id } of JSON.parse(fs.readFileSync(path.join(root, 'themes.json'))).themes) {
        if (list && list.length && !list.includes(id)) continue;
        const folder = path.join(root, id);
        const t = JSON.parse(fs.readFileSync(path.join(folder, 'theme.json')));
        const info = [];
        for (const key of ['speed', 'rpm']) {
            const plate = t.plates[key === 'speed' ? 0 : 1];
            const image = decode(fs.readFileSync(path.join(folder, plate.file)));
            const payload = bake(t, key, plate, image);
            fs.writeFileSync(path.join(folder, 'bar_' + key + '.bin'), payload);
            total += payload.length;
            info.push(payload.readUInt32LE(8) + ' pixels');
        }
        console.log('Calibrated ' + id + ' (' + info.join(', ') + ')');
    }
    console.log('Bar coordinates ' + (total / 1048576).toFixed(2) + ' MiB');
}
module.exports = { buildBars, bake };
if (require.main === module) buildBars(process.argv.slice(2));
