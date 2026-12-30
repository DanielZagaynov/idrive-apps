'use strict';
/* Exercise the projected camera and native protocol on a repeatable
 * 30 Hz run, then cover the outer lanes and less common aspect ratios.
 *   node tools/test_draw.js
 */
const assert = require('assert');
const Game = require('../src/game.js').Game;
const draw = require('../src/draw.js');
const View = require('../src/view.js').View;
const inspect = require('./inspect_frame.js');
const ops = new draw.Ops();
const wide = (draw.FIELD_H * 1692) / 544;
const controls = { f: 'forward', l: 'left', r: 'right' };

// Only input events. The game generates and animates the world and decides
// whether each move succeeds. No position or collision overrides in this run.
const route = [
    '0f 11f 23f 33f 47f 58f 86f 97f 110f 123r 134f 146r',
    '156f 170f 181f 190f 201f 214f 227f 238f 250l 260f 274f 285l',
    '294f 305f 318f 331l 342f 354f 364f 378f 389l 398f 409f 422f',
    '470f 481f 493f 503f 517f 544r 553f 564f 577f 590f 601f 627l',
    '637f 672f 683f 692f 703r 716f 729f 740f 758r 768f 782f 793f',
    '802f 813r 826f 839f 850f 885f 895f 909f 920f 929f 959r 990r',
    '1003f 1014f 1026f 1036f 1050f 1061f 1070f 1081f 1094f'
]
    .join(' ')
    .split(' ');
const input = {};
route.forEach((key) => {
    input[parseInt(key, 10)] = controls[key.slice(-1)];
});
let maxBytes = 0,
    frames = 0;

function check(g, width, message) {
    const words = draw.frame(ops, g, width, message).words();
    inspect(words);
    assert.strictEqual(words[1] & 255, 255, 'Clear is opaque');
    const p = g.player,
        v = new View(ops, g, width);
    v.origin(p.fromY + (p.y - p.fromY) * p.hop, p.fromX + (p.x - p.fromX) * p.hop, 0);
    assert(v.x > 12 && v.x < width - 12, 'Player inside horizontal bounds');
    assert(v.y > 34 && v.y < draw.FIELD_H - 8, 'Player inside vertical bounds');
    maxBytes = Math.max(maxBytes, words.byteLength);
    frames++;
}

const g = new Game(17047),
    control = new Game(17047);
check(g, wide);
const first = new Uint32Array(ops.words());
for (let tick = 0; tick < 1180; tick++) {
    if (input[tick]) {
        assert(g.move(input[tick]), 'Move at ' + tick);
        control.move(input[tick]);
    }
    const why = g.update(1 / 30);
    assert.strictEqual(why, control.update(1 / 30));
    check(g, wide);
    assert.deepStrictEqual(g.player, control.player);
    assert.strictEqual(g.camX, control.camX);
    assert.strictEqual(g.camY, control.camY);
    if (tick % 60 === 0) {
        const before = new Uint32Array(ops.words());
        check(g, wide);
        assert.deepStrictEqual(before, ops.words(), 'Drawing twice should not advance the scene');
    }
}
assert.strictEqual(g.score, 68);
assert.strictEqual(g.death, 'hit');
assert.strictEqual(g.best, g.score);
assert(g.press(), 'Restart');
assert.strictEqual(g.player.x, 0);
assert.strictEqual(g.camY, g.player.y);
assert.strictEqual(g.best, 68);
check(g, wide);
check(new Game(17047), wide);
assert.deepStrictEqual(first, ops.words());

for (const width of [232, 330, 396, wide, 448]) {
    for (const row of [0, 6, 9, 18, 29, 37, 53, 59, 72, 156, 400]) {
        for (const y of [0, 8, 16]) {
            const scene = new Game(17047);
            scene.column(row);
            scene.camX = row - 3;
            scene.camY = y;
            scene.time = row / 9;
            scene.state = 'playing';
            scene.score = row;
            Object.assign(scene.player, { x: row, y, fromX: row, fromY: y });
            check(scene, width);
            check(scene, width, { title: 'PAUSED' });
        }
    }
}
for (const cause of ['hit', 'water', 'drift', 'train']) {
    const lost = new Game(1);
    lost.state = 'over';
    lost.death = cause;
    for (const time of [0.1, 0.43, 0.5, 1.2]) {
        lost.time = time;
        check(lost, wide);
    }
}
assert.throws(() => inspect(first.subarray(0, first.length - 1)), /Invalid op/);
const corrupt = new Uint32Array(first);
new Float32Array(corrupt.buffer)[3] = NaN;
assert.throws(() => inspect(corrupt), /Non-finite/);
console.log('  ok   all seasons and display widths, four endings, restart and unchanged game results');
console.log('  ok   ' + frames + ' frames validated, largest ' + maxBytes + ' bytes');
