'use strict';
/*
 * Lane Hop's little mountain mail route. Coordinates are in grid cells.
 * The models share the projection in view.js with their contact shadows
 * and the surfaces their wheels, paws and tracks are resting on.
 */
const V = require('./view.js');
const sun = V.sun,
    shade = V.shade;
const GLASS = 0x25425d,
    GLINT = 0x96dbeb,
    TYRE = 0x182035;
const IVORY = 0xfff7db,
    RED = 0xf03432;
const PAINT = [0x3185ea, 0xff5246, 0xffc12b, 0xeff6ff, 0x17b9a9, 0xff7938];
const CARGO = [0xffbd27, 0xe9f0ef, 0x189da5];

/* Wheel, tyre and a small machined alloy centre. */
function wheel(v, x, y, r) {
    v.front(x, y, 0.018, r * 1.84, r * 1.7, TYRE);
    v.front(x, y, 0, r * 1.25, r * 2, TYRE);
    v.front(x, y, r * 0.42, r * 1.03, r * 1.04, 0xb6c8ce);
    v.front(x, y, r * 0.64, r * 0.54, r * 0.5, 0x596e7f);
}

// A little winged envelope appears on the courier's pack and parcel fleet.
function mail(v, x, y, z, w, h, paper) {
    v.front(x, y, z, w, h, paper);
    const l = x - w / 2,
        r = x + w / 2,
        b = z + h * 0.43,
        t = z + h;
    v.face([l, y, t], [x, y, b], [x, y, b - h * 0.13], [l, y, t - h * 0.13], 0xd07542);
    v.face([x, y, b], [r, y, t], [r, y, t - h * 0.13], [x, y, b - h * 0.13], 0xd07542);
}

// Timber bunks, refrigerated delivery box or a faceted alpine milk tank.
function cargo(v, x, w, tone, index, dir) {
    if (index % 3 === 2) {
        v.box(x, 0, 0.242, w, 0.834, 0.109, tone);
        for (let j = 0; j < 3; j++) {
            for (let k = 0; k < 3 - j; k++) {
                const a = x + 0.032 * ((k + j) % 2) - 0.021,
                    y = (1 - 0.5 * j - k) * 0.244,
                    z = 0.351 + 0.211 * j;
                const len = w - 0.065,
                    bark = (k + j) % 2 ? 0xb66e42 : 0xcf8951;
                v.box(a, y, z, len, 0.232, 0.219, bark, shade(bark, 0.281), 0xffce80);
                if (dir < 0) v.side(a + len / 2, y, z + 0.052, 0.109, 0.11, 0xc47740);
            }
        }
        for (let i = -1; i <= 1; i += 2) {
            const at = x + w * i * 0.298;
            v.box(at, -0.382, 0.337, 0.088, 0.063, 0.602, tone);
            v.top(at, 0, 1.016, 0.074, 0.211, 0x464052);
            v.face(
                [at - 0.037, -0.106, 1.016],
                [at + 0.037, -0.106, 1.016],
                [at + 0.037, -0.356, 0.581],
                [at - 0.037, -0.356, 0.581],
                0x464052
            );
        }
        return;
    }
    if (index % 3 === 1) {
        const a = x - w / 2,
            b = x + w / 2;
        v.box(x, 0, 0.228, w, 0.58, 0.858, 0xfbffff, 0x95b1c4, 0xadc1cf);
        v.box(x, 0, 0.365, w, 0.819, 0.541, 0xe9f5f5, 0xdcebf0, 0x98b5c7);
        v.face([a, -0.41, 0.901], [b, -0.41, 0.901], [b, -0.29, 1.086], [a, -0.29, 1.086], 0xf7fffd);
        v.face([a, -0.41, 0.369], [b, -0.41, 0.369], [b, -0.29, 0.241], [a, -0.29, 0.241], 0x92a7bc);
        v.front(x, -0.412, 0.457, w, 0.117, 0x1d82cb);
        v.front(x, -0.412, 0.614, w, 0.04, 0x55bbef);
        for (let k = -1; k <= 1; k += 2) {
            const u = x + w * k * 0.351;
            v.front(u, -0.412, 0.32, 0.053, 0.633, 0x6c8398);
            v.top(u, 0, 1.093, 0.059, 0.575, 0xb7c7d9);
        }
        v.box(x, 0.016, 1.086, 0.29, 0.244, 0.084, 0x4483ae);
        return;
    }
    v.box(x, 0, 0.25, w, 0.84, 0.85, sun(tone, 0.28), tone, shade(tone, 0.31));
    v.top(x, 0, 1.105, w - 0.055, 0.79, IVORY, 0.21);
    v.front(x, -0.425, 0.28, w, 0.09, shade(tone, 0.2));
    v.front(x, -0.425, 1.015, w, 0.063, IVORY, 0.76);
    for (let k = -1; k <= 1; k += 2) v.front(x + w * k * 0.48, -0.43, 0.3, 0.035, 0.74, 0xffffed, 0.51);
    mail(v, x + 0.15, -0.44, 0.486, 0.63, 0.39, IVORY);
    for (let i = 0; i < 3; i++) v.front(x - 0.4 - i * 0.04, -0.44, 0.53 + i * 0.12, 0.29 - i * 0.054, 0.054, 0xde542e);
}

// European forward-control tractor with a high roof and a short wheelbase.
function lorry(v, x, L, dir, index) {
    const end = x + L / 2,
        cab = x + dir * (L / 2 - 0.353),
        box = x - dir * 0.38;
    const w = L - 0.76,
        tone = CARGO[index % 3],
        paint = [0xd93b35, 0x257cdc, 0x10b5ac][index % 3];
    v.shadow(x, 0, 0, L, 0.73, 0.26);
    v.box(x, 0, 0.1, L, 0.67, 0.17, 0x3d5060);
    cargo(v, box, w, tone, index, dir);
    v.box(cab, 0, 0.2, 0.68, 0.79, 0.62, paint);
    v.box(cab - 0.02 * dir, 0, 0.82, 0.59, 0.77, 0.18, sun(paint, 0.22));
    v.top(cab - 0.03 * dir, 0, 1.007, 0.29, 0.45, shade(paint, 0.14));
    v.front(cab + 0.045 * dir, -0.4, 0.53, 0.43, 0.29, GLASS);
    v.front(cab + 0.112 * dir, -0.4, 0.72, 0.28, 0.08, GLINT);
    v.front(cab - 0.095 * dir, -0.41, 0.441, 0.115, 0.036, 0x18354a);
    v.front(cab, -0.4, 0.33, 0.68, 0.059, IVORY);
    v.box(cab + 0.29 * dir, -0.45, 0.55, 0.065, 0.163, 0.126, 0x2b3956);
    v.box(cab + 0.278 * dir, 0, 0.822, 0.111, 0.82, 0.059, shade(paint, 0.211));
    for (let i = -1; i <= 1; i += 2) v.box(cab - 0.222 * dir, 0.281 * i, 1.008, 0.072, 0.089, 0.056, 0xffae20);
    if (dir > 0) {
        v.side(end, 0, 0.52, 0.73, 0.31, GLASS);
        v.side(end, 0, 0.704, 0.71, 0.07, GLINT);
        v.side(end, 0, 0.235, 0.46, 0.208, TYRE);
        v.side(end, 0, 0.31, 0.45, 0.035, 0x889399);
        v.side(end, 0, 0.11, 0.77, 0.067, 0xb4c4c8);
        for (let k = -1; k <= 1; k += 2) v.side(end, k * 0.303, 0.234, 0.12, 0.099, IVORY);
    } else {
        for (let k = -1; k <= 1; k += 2) {
            if (index % 3 === 0) v.side(end, k * 0.1, 0.28, 0.029, 0.78, shade(tone, 0.54));
            v.side(end, k * 0.31, 0.17, 0.15, 0.099, RED);
        }
    }
    wheel(v, cab, -0.393, 0.143);
    wheel(v, box - 0.46 * dir, -0.418, 0.138);
    wheel(v, box - 0.133 * dir, -0.418, 0.138);
}

/* German traffic. A long hood and twin grilles on the sport saloon,
 * touring estate and boxy classic. A rear-engine coupe has rounded lamps
 * and a wing, and the short hatch has a red belt across its grille. */
function vehicle(v, x, it, dir, index) {
    const L = it.len - 0.095;
    if (it.len > 2) {
        lorry(v, x, L, dir, index);
        return;
    }
    const model = index % 6;
    const estate = model === 1,
        classic = model === 2,
        coupe = model === 3,
        hatch = model === 4;
    const paint = PAINT[it.color % 6],
        body = shade(paint, 0.14);
    const d = coupe ? 0.752 : 0.706,
        sy = -d / 2,
        end = x + L / 2;
    const deck = coupe ? 0.301 : hatch ? 0.407 : classic ? 0.382 : 0.369;
    const roof = deck + (estate ? 0.294 : hatch ? 0.318 : coupe ? 0.171 : classic ? 0.259 : 0.232);
    const glassW = estate ? 0.807 : hatch ? 0.733 : classic ? 0.581 : coupe ? 0.436 : 0.531;
    const cab = x - dir * (estate ? 0.15 : hatch ? 0.168 : coupe ? 0.023 : 0.091);
    const front = cab + (dir * glassW) / 2,
        rear = cab - (dir * glassW) / 2;
    const nose = front + dir * (classic ? 0.128 : coupe ? 0.248 : 0.195);
    const tail = rear - dir * (estate || hatch ? 0.074 : coupe ? 0.218 : 0.124);
    const width = glassW / 2;
    v.shadow(x, 0, 0, L, d, 0.16);
    v.box(x, 0, 0.074, L, d, deck - 0.074, sun(paint, 0.132), body, shade(paint, 0.31));
    v.front(x, sy, 0.088, L, 0.055, shade(paint, 0.52));
    v.front(x, sy, deck - 0.055, L, 0.029, sun(paint, 0.45));
    // Sloped near window, quarter glass and visible end glass.
    v.face([tail, sy, deck], [nose, sy, deck], [front, sy + 0.065, roof], [rear, sy + 0.065, roof], GLASS);
    v.face(
        [tail, sy, deck],
        [nose, sy, deck],
        [nose - dir * 0.043, sy + 0.021, deck + 0.047],
        [tail + dir * 0.036, sy + 0.021, deck + 0.047],
        0x49829e
    );
    const p = cab - dir * (estate ? 0.134 : 0.051);
    v.face([p, sy, deck], [p + 0.05, sy, deck], [p + 0.05, sy + 0.063, roof], [p, sy + 0.063, roof], body);
    if (estate) v.front(cab - 0.28 * dir, sy, deck, 0.032, roof - deck + 0.042, TYRE);
    const f = Math.max(front, rear),
        b = Math.max(nose, tail);
    v.face([b, sy, deck], [b, -sy, deck], [f, -sy - 0.062, roof], [f, sy + 0.062, roof], GLASS);
    const m = b * 0.4 + f * 0.6;
    v.face(
        [m, sy + 0.046, deck * 0.4 + roof * 0.6],
        [m, -sy - 0.046, deck * 0.4 + roof * 0.6],
        [f, -sy - 0.061, roof],
        [f, sy + 0.061, roof],
        0x6ca5be
    );
    // Far sloping glass. Its bottom is partly hidden by the roof.
    const u = cab - width,
        t = Math.min(nose, tail);
    v.face([t, sy, deck], [t, -sy, deck], [u, -sy - 0.062, roof], [u, sy + 0.062, roof], 0x355675);
    v.top(cab, 0, roof, glassW + 0.022, d - 0.109, sun(paint, 0.22));
    v.top(cab, 0.236, roof + 0.006, glassW - 0.034, 0.033, sun(paint, 0.64));
    v.top(x + dir * (L / 2 - 0.122), 0, deck + 0.009, 0.192, d - 0.172, paint);
    // Tailgate, upper belt and C-pillar: the little kick back into the
    // window is easiest to see on the saloon and the classic two-door.
    const bmw = !coupe && !hatch;
    if (bmw) {
        const kick = tail + dir * 0.131;
        v.face(
            [tail, sy, deck],
            [kick, sy, deck],
            [kick - dir * 0.072, sy + 0.03, deck + 0.079],
            [tail + dir * 0.039, sy + 0.03, deck + 0.079],
            body
        );
        v.front(x - dir * 0.232, sy - 0.004, deck - 0.089, 0.098, 0.019, shade(body, 0.43));
        v.top(x + dir * 0.521, -0.183, deck + 0.014, 0.23, 0.026, sun(paint, 0.55));
        v.top(x + dir * 0.521, 0.183, deck + 0.014, 0.23, 0.026, sun(paint, 0.55));
        if (!classic && !estate) {
            v.top(cab - 0.034 * dir, 0, roof + 0.009, 0.213, 0.337, 0x466984);
            v.top(cab - 0.064 * dir, 0.044, roof + 0.012, 0.085, 0.336, 0x688da6);
            v.top(x - 0.612 * dir, 0, deck + 0.014, 0.043, d * 0.903, sun(paint, 0.417));
        }
    }
    if (estate) {
        for (let k = -1; k <= 1; k += 2) v.box(cab, k * 0.195, roof, 0.635, 0.032, 0.05, 0x405063);
        v.box(cab, 0, roof + 0.044, 0.54, 0.365, 0.094, 0xfdf8e8, 0x7e8f9b, 0x596676);
        v.box(cab - 0.04 * dir, 0, roof + 0.138, 0.398, 0.302, 0.042, 0xfff9e5, 0xdce6e7);
        v.top(cab - 0.093 * dir, 0, roof + 0.181, 0.15, 0.069, 0x7395ab);
    } else if (model === 5) {
        v.top(cab, 0, roof + 0.008, glassW - 0.039, d - 0.135, 0x25364e);
        v.top(cab, 0.122, roof + 0.012, glassW - 0.046, 0.064, 0x465d73);
        for (let i = 0; i < 3; i++) {
            const color = [0x54b5fd, 0x27368d, 0xed3041][i];
            v.front(x - 0.139 + i * 0.089, sy, 0.147, 0.09, 0.148, color);
            v.top(x + dir * 0.534, -0.103 + 0.066 * i, deck + 0.014, 0.254, 0.067, color);
        }
        v.box(x - dir * (L / 2 - 0.052), 0, deck, 0.07, d * 0.912, 0.052, TYRE);
    } else if (coupe) {
        // Low fastback with a contrasting air-cooled engine deck and wing.
        for (let i = 0; i < 3; i++) v.top(x - dir * (0.448 + 0.047 * i), 0, deck + 0.018, 0.027, d * 0.61, 0x344159);
        for (let k = -1; k <= 1; k += 2) {
            v.box(x - dir * 0.594, k * 0.208, deck, 0.052, 0.046, 0.087, TYRE);
            v.box(x + dir * 0.536, k * 0.262, deck, 0.273, 0.178, 0.061, sun(paint, 0.3), paint);
            v.top(x + dir * 0.619, k * 0.264, deck + 0.071, 0.109, 0.121, 0xfff8cb);
        }
        v.box(x - dir * 0.613, 0, deck + 0.084, 0.124, d * 0.977, 0.047, TYRE);
    } else if (classic) {
        v.box(x - dir * 0.612, 0, deck, 0.107, d * 0.906, 0.069, body);
        v.front(x, sy - 0.011, 0.187, L, 0.039, TYRE);
        v.top(cab + dir * 0.027, 0, roof + 0.013, 0.339, 0.423, shade(paint, 0.137));
        v.top(cab + dir * 0.033, 0, roof + 0.014, 0.309, 0.398, sun(paint, 0.16));
    } else if (hatch) {
        v.top(cab - dir * 0.337, 0, roof + 0.021, 0.114, d - 0.041, TYRE);
        v.top(cab - dir * 0.31, 0, roof + 0.023, 0.085, d - 0.039, shade(paint, 0.14));
        v.front(x, sy, 0.143, L * 0.88, 0.041, 0xeb3445);
        v.front(x + 0.231 * dir, sy, 0.189, 0.059, 0.162, 0xe7333d);
    }
    // Recessed front grilles and the small blue and white bonnet detail
    // remain visible on the far end even when travelling to the left.
    if (bmw) {
        const lip = x + dir * (L / 2 - 0.024),
            badge = x + dir * (L / 2 - 0.103);
        for (let k = -1; k <= 1; k += 2) {
            v.top(lip, k * 0.087, deck + 0.028, 0.057, 0.14, TYRE);
            v.top(badge, k * 0.018, deck + 0.019, 0.043, 0.035, k === 1 ? 0x168afe : IVORY);
        }
    }
    // Split intakes, four lights and rear plate. The far end is occluded.
    if (dir > 0) {
        if (hatch || coupe) {
            v.side(end, 0, 0.148, 0.459, 0.091, TYRE);
            if (hatch) v.side(end, 0, 0.256, 0.669, 0.046, RED);
        } else {
            for (let k = -1; k <= 1; k += 2) v.side(end, 0.088 * k, classic ? 0.193 : 0.174, 0.141, classic ? 0.157 : 0.198, TYRE);
            v.side(end, 0, 0.122, 0.499, 0.042, TYRE);
        }
        for (let k = -1; k <= 1; k += 2) {
            if (classic) {
                v.side(end, k * 0.25, 0.19, 0.172, 0.161, TYRE);
                for (let q = 0; q < 2; q++) v.side(end, k * (0.208 + 0.084 * q), 0.229, 0.063, 0.084, IVORY);
            } else v.side(end, k * 0.249, deck - 0.119, 0.162, 0.084, IVORY);
            v.top(end - 0.059, k * 0.245, deck + 0.012, coupe ? 0.102 : 0.057, 0.123, IVORY);
        }
    } else {
        v.side(end, 0, 0.17, 0.202, 0.075, IVORY);
        if (coupe || hatch) v.side(end, 0, 0.245, 0.669, 0.054, RED);
        else
            for (let k = -1; k <= 1; k += 2) {
                v.side(end, k * 0.236, 0.267, 0.202, 0.065, 0xd62038);
                v.side(end, k * 0.302, 0.199, 0.073, 0.081, 0xf73d45);
                v.top(end - 0.031, k * 0.244, deck + 0.012, 0.059, 0.187, 0xcf2733);
            }
    }
    v.front(x - dir * (L / 2 - 0.061), sy, deck - 0.111, 0.12, 0.083, 0xb72137);
    v.front(x + dir * (L / 2 - 0.05), sy, deck - 0.106, 0.097, 0.073, 0xfff7bd);
    v.front(cab + dir * 0.053, sy, deck - 0.097, 0.115, 0.025, shade(body, 0.45));
    v.box(nose - dir * 0.096, sy - 0.017, deck, 0.102, 0.088, 0.049, paint);
    wheel(v, x - L * 0.299, sy - 0.014, 0.134);
    wheel(v, x + L * 0.299, sy - 0.014, 0.134);
}

/* The route moves through pasture, copper woodland, snow and blossom. */
const PLACES = [
    {
        grass: [0xa7df65, 0x9ddb61],
        edge: 0x61ac52,
        soil: 0xbd8251,
        dark: 0x679e43,
        leaf: [0x5ec34f, 0x73c837, 0x25ac69, 0xffba39],
        pine: [0x219665, 0x30ae74, 0x10846f],
        water: [0x22b7d9, 0x18aad7],
        flower: 0xffeb63,
        mote: 0xffffdc
    },
    {
        grass: [0xffcf6b, 0xf5c661],
        edge: 0xd59141,
        soil: 0xa75c3d,
        dark: 0xb47737,
        leaf: [0xf46737, 0xfa9234, 0xffc129, 0xc84338],
        pine: [0x147d72, 0x4c9d6d, 0x318774],
        water: [0x31bbcb, 0x25afca],
        flower: 0xf75739,
        mote: 0xff7537
    },
    {
        grass: [0xe1f5ff, 0xd4eefa],
        edge: 0xa7d5e5,
        soil: 0x819cb6,
        dark: 0x91c4e4,
        leaf: [0xbde9fe, 0x99d9fb, 0xd2f7ff, 0xb2ddf8],
        pine: [0x217890, 0x2e81a1, 0x429ab4],
        water: [0x3fbbdf, 0x27aad4],
        flower: 0x809ee9,
        mote: 0xffffff,
        snow: true
    },
    {
        grass: [0xacea8e, 0x9ee78f],
        edge: 0x63bb83,
        soil: 0xae7773,
        dark: 0x53b076,
        leaf: [0xff8cad, 0xffabbf, 0xe678aa, 0xd388d6],
        pine: [0x34a896, 0x49b194, 0x347f7c],
        water: [0x35bddd, 0x2cacd4],
        flower: 0xfa609a,
        mote: 0xffcee6
    }
];

function tree(v, x, kind, n, place, short) {
    const h = (n % 43) / 43;
    if (kind === 2) {
        const stone = place.snow ? 0xf7fbff : 0xb4c7cd;
        v.shadow(x, 0, 0, 0.655, 0.614, 0.14);
        v.box(x - 0.08, 0.024, 0, 0.56, 0.56, 0.385, stone);
        v.box(x + 0.225, -0.08, 0, 0.298, 0.398, 0.232, shade(stone, 0.08));
        v.top(x - 0.16, 0.057, 0.387, 0.33, 0.084, sun(stone, 0.5));
        return;
    }
    const pine = kind === 1;
    const tall = (0.9 + 0.24 * h) * (1 - 0.47 * short);
    const w = 0.774 + h * 0.092;
    const wood = place.snow ? 0x6f5762 : 0xa16a41;
    const trunk = (pine ? 0.34 : 0.474) * tall;
    v.shadow(x, -0.02, 0, w * 0.86, 0.62, (pine ? 0.56 : 0.439) * (1 - 0.56 * short));
    v.box(x, 0, 0, 0.208, 0.219, trunk + 0.072, wood);
    if (pine) {
        const leaf = place.pine[(n >>> 5) % 3];
        for (let j = 0; j < 3; j++) {
            const side = w * (1 - j * 0.256),
                z = trunk + j * tall * 0.336;
            const tint = sun(leaf, j * 0.152);
            v.box(x, 0, z, side, side, 0.393 * tall, tint, shade(tint, 0.19), shade(tint, 0.38));
            if (place.snow) v.box(x, -0.01, z + 0.346 * tall, side + 0.036, side + 0.042, 0.08, 0xf6fdff, 0xc3eaff, 0x9cbdda);
        }
    } else {
        const leaf = place.leaf[(n >>> 6) % 4];
        const dy = n & 4 ? 0.037 : -0.055;
        v.box(x, 0, trunk, w, w * 0.854, 0.573 * tall, leaf, shade(leaf, 0.179), shade(leaf, 0.354));
        v.box(x - 0.096, dy, trunk + 0.563 * tall, w * 0.717, w * 0.657, (0.217 + h * 0.138) * tall, sun(leaf, 0.17));
        if (n & 2) v.box(x + 0.27, -0.266, trunk + 0.038, w * 0.447, w * 0.489, 0.345 * tall, sun(leaf, 0.09));
        if ((n & 9) === 1) {
            v.box(x - 0.199, -w * 0.44, trunk + 0.207, 0.137, 0.111, 0.134, 0xff6846);
            v.box(x + 0.155, -w * 0.45, trunk + 0.102, 0.105, 0.116, 0.121, 0xff9b37);
        }
    }
}

// Outside the playable columns only. Sloped roofs catch the same sun as
// the cars, with a ridge cap, chimneys, timber siding, shutters and a flag.
function cabin(v, x, n, place, time) {
    const roof = place.snow ? 0xf3fbff : n & 1 ? 0xe35339 : 0x265e86;
    const gable = n & 1 ? 0xf7e2ac : 0xe5b067;
    v.shadow(x, 0, 0, 1.88, 0.888, 0.62);
    v.box(x, 0, 0, 1.73, 0.806, 1.047, gable, gable, shade(gable, 0.34));
    v.front(x, -0.413, 0, 1.76, 0.114, 0xa06446);
    for (let k = -1; k <= 1; k += 2) {
        v.front(x + k * 0.546, -0.421, 0.343, 0.347, 0.411, 0x704442);
        v.front(x + k * 0.546, -0.426, 0.39, 0.27, 0.314, 0x69c4d2);
        v.front(x + k * 0.546, -0.43, 0.39, 0.041, 0.314, IVORY);
        v.front(x + k * 0.546, -0.43, 0.566, 0.27, 0.027, IVORY);
        v.box(x + k * 0.546, -0.463, 0.29, 0.439, 0.12, 0.087, 0xac6549);
    }
    v.front(x, -0.425, 0, 0.35, 0.72, 0x965134);
    v.front(x, -0.428, 0.372, 0.228, 0.221, 0xffcf64);
    v.box(x, -0.47, 0.778, 1.83, 0.183, 0.105, 0xa95435);
    const l = x - 1.02,
        r = x + 1.02;
    v.face([r, 0.559, 1], [r, -0.558, 1], [r, 0, 1.628], [r, 0, 1.628], shade(roof, 0.427));
    v.face([l, 0, 1.63], [r, 0, 1.63], [r, -0.566, 1], [l, -0.566, 1], roof);
    v.front(x, -0.566, 0.924, 2.04, 0.093, shade(roof, 0.299));
    v.box(x, 0, 1.577, 2.035, 0.089, 0.08, sun(roof, 0.215));
    v.box(x + 0.521, 0.026, 1.433, 0.239, 0.245, 0.406, 0xa65a4d);
    v.box(x + 0.521, 0.026, 1.839, 0.295, 0.303, 0.102, 0xe4d5c5);
    const t = (time * 0.61 + (n % 10) * 0.1) % 1;
    v.top(x + 0.522 + t * 0.3, 0.026, 2 + t * 0.544, 0.109 + 0.155 * t, 0.11 + 0.109 * t, 0xfff3df, 0.66 * (1 - t));
    v.box(x - 0.769, -0.426, 0, 0.049, 0.046, 1.798, 0xfff3d4);
    v.front(x - 0.597, -0.426, 1.558, 0.327, 0.229, RED);
    v.front(x - 0.599, -0.432, 1.649, 0.175, 0.044, 0xffffff);
    v.front(x - 0.599, -0.432, 1.591, 0.045, 0.155, 0xffffff);
}

function fence(v, x) {
    v.shadow(x, 0, 0, 0.16, 0.896, 0.103);
    v.box(x, 0, 0.131, 0.086, 0.977, 0.127, 0xf7dfaa);
    for (let k = -1; k <= 1; k += 2) {
        v.box(x, k * 0.4, 0, 0.123, 0.131, 0.397, IVORY);
        v.box(x, k * 0.4, 0.376, 0.123, 0.131, 0.071, 0xcf7453);
    }
}

/* Cedar floats, with sawn ends, bark, rings and moving whitewater. */
function log(v, x, w, dir, t, n) {
    const bob = 0.023 * Math.sin(t * 4 + n);
    const z = -0.134 + bob,
        top = 0.088 + bob;
    const bark = n & 1 ? 0xd28546 : 0xbe7543;
    const wake = x - (dir * w) / 2;
    v.top(x + 0.022, -0.073, -0.148, w + 0.136, 0.811, 0x115e93, 0.55);
    v.top(x, -0.336, -0.145, w - 0.123, 0.07, 0xadf9ff, 0.548);
    for (let j = 0; j < 3; j++) {
        const a = (t * 1.34 + j / 3 + n * 0.07) % 1;
        v.top(wake - dir * (0.03 + a * 0.443), (j - 1) * 0.21 - 0.06, -0.135, 0.33 - a * 0.184, 0.072, 0xecffff, 1 - a);
    }
    v.box(x, 0, z, w - 0.053, 0.689, 0.219, bark, shade(bark, 0.29), 0xffc577);
    v.side(x + (w - 0.053) / 2, -0.008, z + 0.059, 0.421, 0.112, 0xd08341);
    v.side(x + (w - 0.053) / 2, 0, z + 0.09, 0.191, 0.054, 0xfad088);
    for (let k = -1; k <= 1; k += 2) {
        v.top(x + k * (w / 2 - 0.115), 0, top, 0.106, 0.696, 0xf6b561);
        v.front(x + k * (w / 2 - 0.115), -0.345, z, 0.106, 0.213, 0xbf723b);
    }
    v.top(x, 0.203, top, w - 0.29, 0.06, sun(bark, 0.39));
    v.top(x - w * 0.093, -0.113, top, w * 0.521, 0.042, shade(bark, 0.21));
    v.top(x + w * 0.267, 0.023, top, w * 0.142, 0.047, shade(bark, 0.26));
    v.box(x - dir * w * 0.249, 0.041, top, 0.198, 0.141, 0.068, 0xf9bc70);
    v.top(x + dir * w * 0.49, -0.295, -0.117, 0.089, 0.122, 0xe9ffff);
}

/* Signal lamps and striped crossbucks beyond each verge. */
function signal(v, x, t, phase, dir) {
    const flash = Math.floor(phase * 6) % 2;
    const on = t.warning;
    v.shadow(x, -0.152, 0, 0.211, 0.259, 0.373);
    v.box(x, -0.155, 0, 0.145, 0.159, 1.329, 0x384761);
    for (let i = 0; i < 3; i++) v.front(x, -0.237, 0.18 + 0.28 * i, 0.152, 0.129, IVORY);
    v.box(x, -0.173, 0.93, 0.733, 0.188, 0.432, 0x303a4a);
    v.box(x, -0.203, 1.36, 0.798, 0.266, 0.066, 0x516079);
    for (let i = 0; i < 2; i++) {
        const xx = x - 0.168 + i * 0.336;
        const lit = on && flash === i;
        if (lit) v.front(xx, -0.28, 0.906, 0.472, 0.493, 0xff332b, 0.4);
        v.front(xx, -0.281, 1.034, 0.211, 0.209, lit ? 0xff351f : 0x6b3441);
        if (lit) v.front(xx, -0.282, 1.09, 0.107, 0.112, 0xffdf90);
    }
    // White crossbuck above the lamps.
    for (let k = -1; k <= 1; k += 2) {
        const i = 0.265 * k,
            y = -0.15;
        v.face([x - i, y, 1.372], [x - i, y, 1.495], [x + i, y, 1.84], [x + i, y, 1.728], IVORY);
    }
    v.front(x, -0.15, 1.54, 0.15, 0.116, RED);
    if (on) v.top(x + dir * 0.551, 0, 0.009, 0.578, 0.863, 0xff5428, 0.27);
}

function train(v, x, L, dir) {
    // L is the collision length. The gaps between cars are couplers.
    const count = Math.max(3, Math.round(L / 3.9)),
        len = L / count;
    v.shadow(x, 0, 0, L, 0.86, 0.22);
    v.box(x, 0, 0.112, L - 0.013, 0.711, 0.464, 0x354458);
    for (let i = 0; i < count; i++) {
        const mid = x - L / 2 + len * (i + 0.5),
            w = len - 0.091;
        if (!v.visible(mid, w / 2)) continue;
        const tip = dir > 0 ? i === count - 1 : i === 0;
        const shell = 0xfff5db;
        v.box(mid, 0, 0.227, w, 0.826, 0.759, shell, 0xf8f2e4, 0xd0d8df);
        v.front(mid, -0.416, 0.316, w, 0.149, 0xed4733);
        v.front(mid, -0.417, 0.539, w, 0.313, 0x2a4960);
        v.top(mid, 0, 0.988, w, 0.676, 0xdd4936);
        v.top(mid, 0.222, 0.994, w, 0.084, 0xff7555);
        const win = w / 7;
        for (let j = 0; j < 7; j++) {
            const a = mid - w / 2 + win * (j + 0.5);
            v.front(a, -0.419, 0.597, win - 0.112, 0.186, 0x75b5c9);
            v.front(a, -0.419, 0.719, win - 0.112, 0.049, 0xb5e4ed);
        }
        for (let j = -1; j <= 1; j += 2) {
            v.box(mid + j * w * 0.261, 0, 0.995, 0.447, 0.396, 0.078, 0x607289);
            v.front(mid + j * w * 0.307, -0.414, 0.071, 0.557, 0.13, TYRE);
        }
        v.front(mid - dir * w * 0.358, -0.421, 0.259, 0.334, 0.624, 0xe74838);
        v.front(mid - dir * w * 0.358, -0.423, 0.551, 0.215, 0.246, 0x2c4763);
        if (tip) {
            const head = mid + dir * (w / 2 - 0.416);
            v.box(head, 0, 0.251, 0.852, 0.841, 0.754, 0xff6744, 0xee432a, 0xc23527);
            v.front(head, -0.427, 0.541, 0.556, 0.332, GLASS);
            v.front(head, -0.429, 0.75, 0.543, 0.088, GLINT);
            v.front(head + dir * 0.253, -0.43, 0.342, 0.193, 0.092, IVORY);
            v.top(head + dir * 0.28, 0, 1.011, 0.204, 0.691, GLASS);
            if (dir > 0) {
                v.side(head + 0.426, 0, 0.52, 0.78, 0.36, GLASS);
                v.side(head + 0.427, 0, 0.344, 0.627, 0.083, 0xffeb8a);
            }
        }
    }
}

/* A cinnamon hamster carrying the mail. The paws tuck in mid-flight and
 * touch down before the pack settles. The far ear and scarf move separately. */
function hamster(v, g, base, ground) {
    const p = g.player,
        time = g.time;
    const over = g.state === 'over',
        age = time - g.deadAt;
    const splash = g.death === 'water' || g.death === 'drift';
    if (over && splash) {
        const t = Math.min(1, age * 1.52);
        for (let i = 0; i < 10; i++) {
            const a = (Math.PI * i) / 5,
                r = 0.16 + 0.69 * t,
                h = Math.sin(t * Math.PI) * (0.37 + 0.079 * (i % 5));
            const s = 0.168 * (1 - t) + 0.032;
            v.box(Math.cos(a) * r, Math.sin(a) * r, -0.081 + h, s, s, s, 0xe6feff);
            v.top(Math.cos(a) * r, Math.sin(a) * r, -0.107, 0.233, 0.065, 0xfbffff, 1 - t);
        }
        return;
    }
    const air = Math.sin(Math.PI * p.hop);
    const land = p.hop < 1 ? 0 : Math.max(0, 1 - (time - g.landedAt) / 0.18);
    const rest = p.hop >= 1 ? 0.018 * Math.sin(time * 4.5) : 0;
    const bounce = air * 0.556;
    const lift = base + bounce;
    const stretch = 1 + air * 0.145 - 0.18 * land + rest;
    const w = 0.863 - 0.074 * air + 0.078 * land;
    const h = 1.031 * stretch;
    const side = p.face === 'left' ? -1 : p.face === 'right' ? 1 : 0;
    const front = p.face === 'back';
    const fur = 0xffab47,
        ginger = 0xdf732e,
        toast = 0x9d492c,
        pink = 0xff9279,
        eye = 0x291f30;
    const scarf = 0x008593;
    v.shadow(0, -0.026, ground, 0.729 - air * 0.18, 0.561 - air * 0.14, 0.243 + air * 0.13);
    if (over) {
        const t = Math.min(age / 0.46, 1);
        v.box(0, 0, ground, 1.029, 0.619, 0.111, fur);
        v.box(-0.064, 0.004, ground + 0.102, 0.534, 0.391, 0.098, 0xed4130);
        v.top(-0.064, 0.004, ground + 0.201, 0.31, 0.177, IVORY);
        for (let j = 0; j < 6; j++) {
            const a = j * 1.048 + 0.49,
                r = 0.24 + 0.586 * t;
            const s = 0.161 - 0.103 * t;
            v.top(Math.cos(a) * r, Math.sin(a) * r, ground + 0.195 + Math.sin(t * Math.PI) * 0.581, s, s, IVORY, 1 - t);
        }
        return;
    }
    if (land > 0 && g.score > 0) {
        for (let j = -1; j <= 1; j += 2) {
            v.top(j * (0.69 - land * 0.318), -0.095, ground + 0.066, 0.135 * land + 0.043, 0.103, IVORY, land);
            v.top(j * (0.496 - land * 0.128), -0.393, ground + 0.033, 0.096, 0.084, IVORY, land);
        }
    }
    const z = lift + 0.077,
        peak = z + h;
    // Assemble from feet up so the scarf never paints over the face.
    for (let i = -1; i <= 1; i += 2) v.box(i * 0.243, -0.227 - air * 0.114, lift + air * 0.041, 0.238, 0.302, 0.166, pink, 0xef8853, toast);
    v.box(0, 0, z, w * 0.881, 0.609, h * 0.54, fur, 0xf38a35, ginger);
    v.box(0, -0.101, z + 0.02, w * 0.682, 0.513, h * 0.314, 0xffdd99, IVORY, 0xecaa60);
    // Loose ends of the scarf lift in the air, independently of the head.
    const flap = 0.046 * Math.sin(time * 9) + air * 0.135;
    const end = side ? -side : -1;
    v.box(0, -0.012, z + 0.235 * stretch, w + 0.015, 0.724, 0.148, 0x40d2c3, scarf, 0x005573);
    v.box(end * 0.432, -0.252, z + 0.261 + flap, 0.328, 0.159, 0.13, 0x25c4c4, scarf, 0x085478);
    v.box(end * 0.573, -0.231, z + 0.298 + flap * 1.2, 0.1, 0.141, 0.11, 0x6feedd, 0x08a496);
    // Chubby cheeks and a raised orange crown, with a pale blaze.
    const chin = z + h * 0.405;
    v.box(0, 0.015, chin, w, 0.668, h * 0.595, fur, 0xf88d35, ginger);
    v.box(0, 0.012, peak - 0.028, w - 0.136, 0.564, 0.085, 0xffbf5e, fur, ginger);
    v.top(-0.024, 0.009, peak + 0.059, 0.166, 0.569, 0xffe39f);
    for (let k = -1; k <= 1; k += 2) {
        const u = k * (w * 0.415 + air * 0.018),
            a = peak - 0.085 + Math.sin(time * 5.1 + k) * 0.018;
        v.box(u, 0.058, a, 0.263, 0.227, 0.286, 0xffab55, toast, 0xb4532d);
        v.front(u, -0.058, a + 0.05, 0.154, 0.156, front ? 0xff9c8d : 0xf78c44);
        v.top(u, 0.055, a + 0.288, 0.146, 0.121, 0xffbe79);
    }
    const blink = (time + 0.12) % 3.36 < 0.102;
    if (front) {
        v.box(0, -0.326, chin, w + 0.029, 0.161, 0.193, 0xffdc98, 0xfff2cf, 0xf7bb5d);
        v.front(-0.022, -0.329, peak - h * 0.352, 0.161, h * 0.372, 0xffd58a);
        for (let i = -1; i <= 1; i += 2) {
            v.front(i * 0.224, -0.344, z + h * 0.714, 0.107, blink ? 0.024 : 0.149, eye);
            if (!blink) v.front(i * 0.224 - 0.017, -0.345, z + h * 0.804, 0.037, 0.045, 0xffffff);
            v.front(i * 0.308, -0.413, z + h * 0.524, 0.103, 0.053, pink);
        }
        v.box(0, -0.386, z + h * 0.483, 0.318, 0.137, 0.16, IVORY, 0xffefc7);
        v.box(0, -0.456, z + h * 0.602, 0.108, 0.092, 0.09, 0x77382e, 0x552431);
    } else if (side) {
        v.front(side * 0.218, -0.345, z + h * 0.703, 0.111, blink ? 0.025 : 0.154, eye);
        if (!blink) v.front(side * 0.218 - 0.014, -0.347, z + h * 0.799, 0.041, 0.041, 0xffffff);
        v.box(side * (w * 0.472), -0.157, z + h * 0.433, 0.187, 0.378, 0.155, IVORY, 0xffefc7);
        v.box(side * (w * 0.5 + 0.075), -0.117, z + h * 0.571, 0.085, 0.139, 0.082, eye);
        v.box(-side * w * 0.478, 0, z + 0.089, 0.196, 0.614, h * 0.517, 0xff6942, 0xbf3030, 0xde3823);
        v.front(-side * w * 0.23, -0.36, z + 0.19, 0.083, h * 0.512, 0xc53b32);
    } else {
        v.front(0, -0.326, chin + 0.116, w * 0.971, 0.104, 0xec772b);
        v.box(0, -0.36, z + 0.072, 0.569, 0.179, h * 0.506, 0xff6843, 0xe73e2c, 0xad2c2d);
        v.front(0, -0.458, z + 0.097, 0.562, 0.044, 0xba3020);
        mail(v, 0, -0.46, z + 0.151, 0.36, h * 0.282, IVORY);
        v.box(0, -0.423, z - 0.047, 0.164, 0.13, 0.139, IVORY, 0xffdfaa);
    }
}

module.exports = { PLACES, vehicle, train, signal, tree, cabin, fence, hamster, log };
