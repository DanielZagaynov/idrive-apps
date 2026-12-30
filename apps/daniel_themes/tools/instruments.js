'use strict';
/* Desktop-only instrument construction. Both the printed scale and the
 * runtime track come from the same coordinates. The illustrated pairs have
 * measured points in their own source pixels. Never guess them by symmetry. */
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const christmas = require('../themes/christmas.json');

const W = 1920,
    H = 720,
    rad = Math.PI / 180;
const flip = (x, right) => (right ? W - x : x);
const circle = ([x, y], r, a) => [x + r * Math.cos(a * rad), y + r * Math.sin(a * rad)];
function gradient(c, a, b, colors) {
    const g = c.createLinearGradient(...a, ...b);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
}
function stroke(c, points, width, ink) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.lineWidth = width;
    c.strokeStyle = ink;
    c.stroke();
}
function disc(c, p, r, ink) {
    c.fillStyle = ink;
    c.beginPath();
    c.arc(...p, r, 0, Math.PI * 2);
    c.fill();
}
function halo(c, x, y, r, ink, ratio = 1) {
    c.save();
    c.translate(x, y);
    c.scale(1, ratio);
    const g = c.createRadialGradient(0, 0, r * 0.25, 0, 0, r);
    g.addColorStop(0, ink);
    g.addColorStop(1, ink.slice(0, 7) + '00');
    disc(c, [0, 0], r, g);
    c.restore();
}
function label(c, text, x, y, size, ink, font = 'Arial', weight = 'bold') {
    c.fillStyle = ink;
    c.font = weight + ' ' + size + 'px "' + font + '", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, x, y);
}
function read(x, y, cap, color, stretch = 1, count = 3) {
    const w = Math.ceil(cap * stretch * count * 0.84 + 20),
        h = cap + 24;
    return {
        x,
        y,
        capHeight: cap,
        align: 'center',
        color,
        box: [Math.round(x - w / 2), Math.round(y - h / 2), w, h],
        stretch,
        bold: cap >= 65 ? 2 : 1
    };
}
function readings(t, speed, gear, rpm) {
    t.readouts = {
        speed: read(...speed.slice(0, 3), t.ink, speed[3]),
        gear: read(...gear.slice(0, 3), t.ink, gear[3], 2),
        rpm: read(...rpm, t.ink, 1, 5),
        range: { ...christmas.readouts.range, color: t.ink }
    };
}
function scale(right, pivot, points, margin, digital) {
    const max = right ? 8000 : 180;
    return {
        pivot,
        max,
        margin,
        ...(right ? { redFrom: 7000 } : { unit: 'mph' }),
        ...(digital ? { digital: true } : {}),
        points: points.map(([x, y], i) => [(max * i) / (points.length - 1), +x.toFixed(2), +y.toFixed(2)])
    };
}
function sides(t, cb) {
    [false, true].forEach((right) => {
        t[right ? 'rpm' : 'speed'] = cb(right, (x) => flip(x, right));
    });
}
function unitPair(c, t, x, y, font, size = 21) {
    label(c, 'MPH', x, y, size, t.ink, font);
    label(c, 'RPM', W - x + 53, y, size - 3, t.ink, font);
}
// Smooth intermediate turns without changing any measured numeral or tick.
function smooth(points) {
    const out = [];
    for (let i = 0; i < points.length - 1; i++) {
        const [a, b, d, e] = [
            points[Math.max(0, i - 1)],
            points[i],
            points[i + 1],
            points[Math.min(points.length - 1, i + 2)]
        ];
        for (let k = 0; k < 5; k++) {
            const q = k / 5;
            out.push(
                b.map(
                    (v, j) =>
                        v +
                        0.5 *
                            q *
                            (d[j] - a[j] + q * (2 * a[j] - 5 * v + 4 * d[j] - e[j] + q * (3 * (v - d[j]) + e[j] - a[j])))
                )
            );
        }
    }
    return out.concat([points[points.length - 1]]);
}
async function illustrated(c, t) {
    const img = await loadImage(path.join(__dirname, '..', t.plate));
    const pixel = t.id === 'minecraft' || t.id === 'arcade';
    const space = t.id === 'orbit',
        clock = t.id === 'clockwork';
    if (t.hubs) {
        const [lx, ly, rx, ry, radius] = t.hubs;
        // Leave room around the two lower outside corners for the OEM-sized gauges.
        const dx = t.id === 'tide' ? 111 : 80,
            dy = 12,
            sx = (W - 2 * dx) / img.width,
            sy = 665 / img.height;
        c.drawImage(img, dx, dy, W - 2 * dx, 665);
        const pos = ([x, y]) => [Math.round(dx + sx * x), Math.round(dy + sy * y)];
        t.hubRadius = space ? 54 : Math.round(radius * sx);
        t.speed = scale(false, pos([lx, ly]), smooth(t.left.map(pos)), 33);
        t.rpm = scale(true, pos([rx, ry]), smooth(t.right.map(pos)), 29);
        t.level.inner = clock ? -50 : -43;
        t.rpm.level = space ? { from: '#ffb665', to: '#ff7334' } : undefined;
        t.needle = t.needle || {
            color: clock ? '#73ddff' : space ? '#69e0ff' : pixel ? '#60fffb' : t.id === 'track' ? '#ff4329' : t.ink,
            length: 314,
            base: pixel ? 13 : 11,
            tip: pixel ? 7 : 3
        };
    } else {
        c.drawImage(img, 0, 0, W, H);
    }
    const x = space ? 639 : clock ? 643 : t.id === 'tide' ? 641 : 620;
    const y = t.id === 'arcade' ? 376 : space ? 366 : 357;
    const cap = clock || space || t.id === 'tide' ? 61 : pixel ? 70 : 66;
    readings(t, [x, y, cap, 0.99], [W - x, y, cap], [W - x - 23, y + 63, 23]);
    // Readouts have their own dark recess. Their labels remain when telemetry is absent.
    for (const u of [x, W - x]) {
        halo(c, u, y + 22, 144, '#000000ed', 0.92);
        const trim = t.id === 'track' ? ['#35caff', '#244edf', '#ff2522'] : [t.accent];
        trim.forEach((color, i) => {
            const w = 78 / trim.length;
            stroke(
                c,
                [
                    [u - 39 + i * w, y - 55],
                    [u - 39 + (i + 1) * w, y - 55]
                ],
                pixel ? 5 : 2,
                color
            );
        });
    }
    const multX = t.id === 'minecraft' ? 1344 : 1308;
    halo(c, multX, 232, 91, '#000000d9', 0.36);
    label(c, '× 1000 RPM', multX, 232, 17, t.ink, pixel ? 'Consolas' : 'Arial', 'normal');
    unitPair(c, t, x, y + 63, pixel ? 'Consolas' : clock || t.id === 'tide' || t.id === 'ember' ? 'Georgia' : 'Arial', 22);
}

// Two separate, deep-set binnacles. The tachometer has a different redline
// insert, tick count and sweep from the speedometer.
function round(c, t) {
    const vintage = t.id === 'heritage';
    const cx = vintage ? 407 : 394,
        cy = vintage ? 327 : 325,
        r = vintage ? 246 : 261;
    const font = vintage ? 'Arial Narrow' : 'Arial';
    t.hubRadius = vintage ? 27 : 33;
    t.needle = { length: 265, color: vintage ? '#ff6124' : '#ff3838', base: vintage ? 9 : 14, tip: 4 };
    t.level = { ...t.level, inner: -48, width: vintage ? 5 : 11 };
    sides(t, (right, X) => {
        const p = [X(cx), cy],
            n = right ? 8 : 9;
        const a = (f) => (vintage ? 133 : 146) + f * (vintage ? 274 : 248);
        const ring = (d, ink) => disc(c, p, d, ink);
        const metal = (...colors) => gradient(c, [p[0] - r * 0.28, cy - r], [p[0] + r * 0.28, cy + r], colors);
        ring(r + 14, metal('#131a20', '#404854', '#141a1e', '#080b10'));
        ring(r + 9, metal('#ffffff', '#565f68', '#191d21', '#7a8891', '#d4dee6', '#24292c'));
        ring(r + 6, '#050709');
        ring(r, metal('#131a25', '#070c12', '#11161d'));
        const face = c.createRadialGradient(...p, 1, ...p, r);
        const colors = vintage ? ['#222427', '#202123', '#111214', '#080909'] : ['#062747', '#194b8a', '#041632', '#00030a'];
        colors.forEach((col, i) => face.addColorStop(i / 3, col));
        ring(r - 3, face);
        if (!vintage) {
            for (let i = 0; i < 720; i++) stroke(c, [p, circle(p, r - 60, i / 2)], 0.8, '#94c9ff0d');
            for (const k of [r - 76, r - 80])
                stroke(
                    c,
                    Array.from({ length: 121 }, (_, i) => circle(p, k, a(i / 120))),
                    1.3,
                    '#80c7ff6a'
                );
        }
        const points = [];
        for (let i = 0; i <= n * 5; i++) {
            const f = i / (n * 5),
                major = !(i % 5),
                angle = a(f);
            const col = right && f >= 0.875 ? '#ff3a26' : vintage ? '#ffbb69' : '#effaff';
            const labelPos = circle(p, r - 64, angle);
            points.push(labelPos);
            stroke(c, [circle(p, r - 20, angle), circle(p, r - (major ? 43 : 30), angle)], major ? 5 : 2, col);
            if (major) label(c, String((i / 5) * (right ? 1 : 20)), ...labelPos, vintage ? 29 : 27, col, font);
        }
        label(c, right ? '× 1000 RPM' : 'MPH', p[0], cy - 90, 20, vintage ? '#ffb670' : '#94d9ff', font);
        const hr = t.hubRadius;
        ring(hr + 5, '#040609');
        ring(hr, metal('#c8d1d8', '#25282b', '#101418', '#69727a'));
        ring(hr - 3, '#06080a');
        ring(hr - 6, metal('#333b46', '#0b1013'));
        if (vintage) {
            c.fillStyle = '#060709';
            c.fillRect(p[0] - 67, cy + 56, 134, 84);
            stroke(
                c,
                [
                    [p[0] - 66, cy + 140],
                    [p[0] + 66, cy + 140]
                ],
                2,
                '#575451'
            );
        }
        return scale(right, p, points, 26);
    });
    readings(t, [cx, cy + 98, 48, 0.95], [W - cx, cy + 87, 41], [W - cx, cy + 124, 18]);
    if (vintage) t.readouts.rpm.color = t.accent;
}

// A single large tach on the right, large digital speed on the left.
// This is deliberately asymmetric. There is no unused speedometer hand.
function monza(c, t) {
    const p = [1518, 332];
    t.hubRadius = 24;
    t.needle = { length: 264, color: '#f6ff9d', base: 9, tip: 4 };
    halo(c, ...p, 321, '#282c30');
    const points = [];
    for (let i = 0; i <= 80; i++) {
        const a = 145 + i * 3.1,
            col = i >= 70 ? '#ff3830' : '#f2f6f8';
        const at = circle(p, 225, a);
        points.push(at);
        stroke(c, [circle(p, 277, a), circle(p, i % 10 ? 266 : 248, a)], i % 10 ? 2 : 6, col);
        if (i < 80) stroke(c, [circle(p, 285, a), circle(p, 285, a + 2.6)], 10, i >= 70 ? '#dc281a' : '#323a42');
        if (!(i % 10)) label(c, String(i / 10), ...at, 38, col, 'Arial Narrow');
    }
    disc(c, p, 26, '#505861');
    disc(c, p, 23, '#101318');
    disc(c, p, 9, t.accent);
    t.rpm = scale(true, p, points, 29);
    t.rpm.level = { inner: -67, width: 14 };
    label(c, '× 1000 RPM', p[0], 234, 20, '#dce5e8');
    label(c, 'RPM', p[0] + 54, 458, 17, '#99a5aa');
    t.speed = scale(
        false,
        [396, 400],
        [
            [136, 185],
            [655, 185]
        ],
        0,
        true
    );
    t.speed.level = { inner: -8, width: 16, slots: 36 };
    stroke(
        c,
        [
            [136, 185],
            [655, 185]
        ],
        14,
        '#30393c'
    );
    for (let i = 0; i <= 6; i++) label(c, String(i * 30), 136 + i * 86.5, 151, 22, '#c8d0d4', 'Arial Narrow');
    for (let i = 0; i < 3; i++)
        stroke(
            c,
            [
                [245 + i * 21, 495],
                [262 + i * 21, 462]
            ],
            12,
            ['#697342', '#9cad41', t.accent][i]
        );
    label(c, 'MPH', 386, 478, 32, t.accent, 'Arial', 'italic bold');
    readings(t, [385, 340, 156, 1.04], [1518, 399, 58], [1495, 458, 24]);
}

// OEM-style digital profiles. Rail points are on the actual moving bar.
// Their pivots are only used to project value along the path.
function digital(c, t) {
    const id = t.id;
    const isFlight = id === 'air',
        quiet = id === 'stealth',
        tour = id === 'touring',
        sunset = id === 'sunset';
    t.hubRadius = 0;
    t.level = { ...t.level, inner: -7, width: 14, glow: 6 };
    let x = 432,
        y = 325,
        cap = 104;
    if (isFlight) {
        x = 466;
        cap = 88;
        t.level.slots = 72;
    }
    if (quiet) {
        x = 410;
        y = 315;
        cap = 118;
        t.level.width = 5;
        t.level.inner = -2;
    }
    if (tour) {
        x = 385;
        y = 291;
        cap = 91;
        t.level.width = 10;
        t.level.inner = -5;
    }
    if (sunset) {
        x = 428;
        y = 355;
        cap = 90;
        t.level.slots = 60;
    }
    readings(t, [x, y, cap], [W - x, y, cap - 8], [W - x - 34, y + cap / 2 + 43, 27]);
    sides(t, (right, X) => {
        const n = right ? 8 : 9;
        const point = (f) => {
            if (isFlight) return [X(205), 532 - 432 * f];
            if (quiet) return [X(218 + 384 * f), 481];
            if (tour) return [X(143 + 504 * f), 467 + 45 * Math.sin(f * Math.PI)];
            if (sunset) return circle([X(435), 350], 259, right ? 40 - 157 * f : 140 + 157 * f);
            // An angular, three-section hockey stick. Use true corner points.
            const k = f * 3;
            const knots = [
                [265, 544],
                [116, 347],
                [276, 139],
                [676, 139]
            ];
            const j = Math.min(2, Math.floor(k)),
                a = knots[j],
                b = knots[j + 1];
            return [X(a[0] + (b[0] - a[0]) * (k - j)), a[1] + (b[1] - a[1]) * (k - j)];
        };
        const steps = isFlight || quiet ? 1 : tour || sunset ? n * 6 : 3;
        const pts = Array.from({ length: steps + 1 }, (_, i) => point(i / steps));
        const pivot = [X(435), quiet || tour ? 215 : 350];
        if (isFlight) {
            c.fillStyle = gradient(c, [X(182), 0], [X(603), 0], ['#153137', '#07161b', '#000000']);
            c.fillRect(Math.min(X(182), X(603)), 73, 421, 492);
            stroke(
                c,
                [
                    [X(183), 72],
                    [X(183), 564]
                ],
                2,
                '#739495'
            );
            stroke(
                c,
                [
                    [X(345), 256],
                    [X(560), 256],
                    [X(590), 325],
                    [X(560), 394],
                    [X(345), 394],
                    [X(316), 325],
                    [X(345), 256]
                ],
                3,
                t.accent
            );
        } else if (sunset) {
            const p = [X(435), 350];
            halo(c, ...p, 291, '#48254a');
            const sun = gradient(c, [0, 153], [0, 498], ['#ffb14c', '#ef5552', '#993683', '#3c184c']);
            disc(c, p, 171, sun);
            for (let j = 0; j < 12; j++) {
                c.fillStyle = '#170f24';
                c.fillRect(p[0] - 177, 311 + j * 19, 354, 2 + j * 0.96);
            }
            halo(c, p[0], 367, 191, '#160921f0', 0.77);
            for (let j = 0; j < 16; j++)
                stroke(
                    c,
                    [
                        [X(238 + j * 18), 528],
                        [X(163 + j * 29), 613]
                    ],
                    1,
                    '#d555974f'
                );
            for (let j = 0; j < 6; j++)
                stroke(
                    c,
                    [
                        [X(238 - j * 14), 528 + j * j * 3.35],
                        [X(508 + j * 19), 528 + j * j * 3.35]
                    ],
                    1.5,
                    '#e450915f'
                );
        } else if (tour) {
            halo(c, X(372), 466, 353, right ? '#153c45' : '#133d37', 0.71);
            for (let j = 1; j <= 12; j++)
                stroke(
                    c,
                    pts.map(([px, py], i) => [px, py + j * 6 * Math.sin((Math.PI * i) / (pts.length - 1))]),
                    1.4,
                    '#86eddf2b'
                );
        } else if (!quiet) {
            c.lineJoin = 'round';
            halo(c, X(160), 324, 396, right ? '#451610' : '#36120e', 0.86);
            stroke(c, pts, 35, gradient(c, [0, 118], [0, 563], ['#e2e6ef', '#212327', '#413b38', '#060606']));
            stroke(c, pts, 30, '#0d1016');
            stroke(
                c,
                pts.map(([px, py]) => [px + (right ? 32 : -32), py - 20]),
                2,
                '#d0c5b466'
            );
        }
        stroke(c, pts, t.level.width, quiet ? '#292c32' : '#39444e');
        for (let i = 0; i <= n * 5; i++) {
            const f = i / (n * 5),
                major = !(i % 5),
                [px, py] = point(f);
            const dx = px - pivot[0],
                dy = py - pivot[1],
                len = Math.hypot(dx, dy);
            let ux = -dx / len,
                uy = -dy / len;
            if (quiet || tour) {
                ux = 0;
                uy = 1;
            }
            if (isFlight) {
                ux = right ? -1 : 1;
                uy = 0;
            }
            const along = (d) => [px + d * ux, py + d * uy];
            const tone = right && f >= 0.875 ? '#ff675c' : quiet ? '#89929d' : t.ink;
            if (!quiet || major) stroke(c, [along(13), along(major ? 31 : 21)], major ? 3 : 1.4, tone);
            if (major && (!quiet || !i || i === n * 5))
                label(
                    c,
                    String((i / 5) * (right ? 1 : 20)),
                    ...along(isFlight ? 61 : quiet ? 51 : 56),
                    quiet ? 20 : isFlight ? 26 : 24,
                    tone,
                    isFlight ? 'Consolas' : 'Arial Narrow'
                );
        }
        label(
            c,
            right ? 'RPM' : 'MPH',
            X(right ? x - 49 : x),
            y + cap / 2 + 43,
            22,
            t.ink,
            isFlight ? 'Consolas' : 'Arial',
            'normal'
        );
        // The multiplier belongs to the printed tach scale, not to the live digits.
        if (right) {
            const [px, py] = isFlight
                ? [252, 595]
                : quiet
                  ? [411, 549]
                  : tour
                    ? [388, 601]
                    : sunset
                      ? [434, 490]
                      : [449, 216];
            label(c, '× 1000 RPM', X(px), py, 17, t.ink, 'Arial', 'normal');
        }
        return scale(right, pivot, pts, 0, true);
    });
}

async function instruments(t) {
    const canvas = createCanvas(W, H),
        c = canvas.getContext('2d');
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H);
    t.level = t.level || { inner: -44, width: 10, glow: 7, from: t.accent, to: t.end, red: '#ff4336', alpha: 0.96 };
    if (t.plate) await illustrated(c, t);
    else if (t.layout === 'classic' || t.layout === 'heritage') round(c, t);
    else if (t.layout === 'monza') monza(c, t);
    else if (['air', 'apex', 'touring', 'stealth', 'sunset'].includes(t.layout)) digital(c, t);
    else throw new Error('Unknown layout: ' + t.id);
    t.needle = t.needle || { color: t.ink, length: 300, base: 11, tip: 4 };
    for (const x of [52, W - 52]) halo(c, x, 599, 177, '#000000fa', 1.16);
    const finish =
        t.id === 'minecraft' || t.id === 'arcade'
            ? 'pixel'
            : t.layout || t.id === 'track' || t.id === 'orbit'
              ? 'satin'
              : 'grain';
    t.fuel = { ...christmas.fuel, tint: t.accent, finish };
    t.temp = { ...christmas.temp, tint: t.id === 'orbit' || t.id === 'minecraft' ? t.end : t.accent, finish };
    t.window = {
        cut: [
            { rect: [692, 210, 536, 700], radius: 66, feather: 51 },
            {
                rect: [t.id === 'minecraft' ? 805 : 777, -200, t.id === 'minecraft' ? 310 : 366, 540],
                radius: 44,
                feather: 37
            },
            { rect: [-40, 652, 2000, 200], feather: 8 }
        ]
    };
    return { width: W, height: H, data: Buffer.from(c.getImageData(0, 0, W, H).data) };
}
module.exports = { instruments };
