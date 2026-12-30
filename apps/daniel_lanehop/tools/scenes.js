'use strict';
// Art direction for the offline box covers and desktop screenshots only.
// The illustrations, perspective, props and characters come from the
// corresponding engines. No screenshot or network input is used.
const draw = require('../src/draw');
const { Paint } = require('../src/art');
const { create, catalog } = require('../src/catalog');
const { autoplay, paint } = require('./preview');
const { createCanvas, ImageData } = require('@napi-rs/canvas');

function sample(i) {
    const id = catalog[i].id;
    const g = create(i, 0, 20261123 + i * 41);
    g.press();
    function advance(frames) {
        for (let j = 0; j < frames; j++) g.update(1 / 60);
    }
    switch (id) {
        case 'lanehop':
            autoplay(g, 31);
            g.player.face = 'back';
            break;
        case 'highrise':
            for (let k = 0; k < 8; k++) {
                while (g.phase < 0) g.update(1 / 60);
                g.press();
            }
            advance(35);
            g.flash = 0;
            break;
        case 'skypost':
            advance(36);
            g.press();
            advance(19);
            break;
        case 'nightshift':
            advance(48);
            break;
        case 'deepcatch':
            g.press();
            advance(49);
            break;
        case 'pocketputt':
            g.x = 42;
            g.y = 59;
            g.aim = Math.atan2(g.pinY - g.y, g.pinX - g.x);
            break;
        case 'signal':
            advance(78);
            g.press();
            advance(65);
            break;
        case 'orchard':
            g.body = [
                [14, 5],
                [13, 5],
                [12, 5],
                [11, 5],
                [10, 5],
                [10, 6],
                [10, 7],
                [9, 7],
                [8, 7],
                [7, 7],
                [6, 7]
            ];
            g.apple = [17, 5];
            break;
        case 'moondrop':
            advance(101);
            g.move('right');
            g.move('right');
            g.press();
            advance(5);
            g.x = 34;
            g.y = 55;
            break;
        case 'tidal':
            advance(101);
            break;
        case 'pairs':
            for (const k of [2, 4, 7, 8])
                g.cards.forEach((v, j) => {
                    if (v === k) g.match.add(j);
                });
            g.up = [9];
            g.cursor = 10;
            break;
        case 'powergrid':
            for (let n = 0; n < 24 && g.lit.size < 14; n++) {
                let best = g.lit.size,
                    j = -1,
                    m = 0;
                for (let k = 0; k < 32; k++) {
                    const old = g.tiles[k];
                    for (let r = 0; r < 3; r++) {
                        const v = g.tiles[k];
                        g.tiles[k] = ((v * 2) & 15) | (v >> 3);
                        g.power();
                        if (g.lit.size > best) {
                            best = g.lit.size;
                            j = k;
                            m = g.tiles[k];
                        }
                    }
                    g.tiles[k] = old;
                }
                if (j < 0) {
                    g.board();
                    continue;
                }
                g.cursor = j;
                g.tiles[j] = m;
                g.power();
            }
            break;
    }
    if (g.state !== 'playing') throw Error('Choose a live scene for ' + id + ' (' + g.death + ')');
    return g;
}

function canvasOf(words, w, h, images) {
    const pixels = paint(words, h / 132, w, h, images);
    const target = createCanvas(w, h);
    target
        .getContext('2d')
        .putImageData(
            new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), w, h),
            0,
            0
        );
    return target;
}
function scene(i) {
    const o = new draw.Ops().reset(576),
        p = new Paint(o, 576),
        g = sample(i);
    if (i === 0) draw.frame(o, g, p.w, null, true);
    else {
        p.cover = true;
        const write = p.txt.bind(p);
        p.txt = (label, x, y, k, color, align) => {
            if (catalog[i].id === 'signal' && Math.abs(x - p.cx) < 6) write(label, x, y, k, color, align);
        };
        g.draw(p);
    }
    return canvasOf(o.words(), 2880, 660);
}
module.exports = { sample, canvasOf, scene };
