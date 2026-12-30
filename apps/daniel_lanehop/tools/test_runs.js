'use strict';
// End-to-end challenges using controller inputs and the normal physics loop.
// No vehicle, graphics service, desktop rendering packages or network needed.
const assert = require('assert');
const { Arcade, catalog } = require('../src/library.js');
const { Ops } = require('../src/draw.js');
const inspect = require('./inspect_frame.js');
const op = new Ops();
const log = message => console.log('  ok  ' + message);
function start(id, seed) {
    const a = new Arcade({ last: id }, seed || 1);
    assert.strictEqual(a.def.id, id);
    a.input('press');
    a.input('press');
    assert.strictEqual(a.current.state, 'playing');
    return a;
}
function run(a, n, player) {
    for (let j = 0; j < n; j++) {
        if (player) player(a.current, j);
        a.update(1 / 30);
        if (j % 29 === 0) inspect(a.draw(op, 410.56).words());
    }
}
function turn(a, n) {
    for (let j = 0; j < Math.abs(n); j++) a.input(n < 0 ? 'left' : 'right', 'dial');
}
function retry(a) {
    assert.strictEqual(a.current.state, 'over');
    const best = a.current.best;
    run(a, 25);
    a.input('press');
    assert.strictEqual(a.current.state, 'playing');
    assert.strictEqual(a.current.best, best);
    assert.strictEqual(a.current.score, 0);
}

const tower = start('highrise');
for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 70 && tower.current.phase < 0; j++) run(tower, 1);
    tower.input('press');
    assert.strictEqual(tower.current.score, i + 1);
}
const before = tower.current.next.w;
while (tower.current.phase < -0.42) tower.update(1 / 60);
tower.input('press');
assert(tower.current.next.w < before && tower.current.pieces.length > 0);
tower.input('press');
assert.strictEqual(tower.current.death, 'MISSED THE ROOF');
retry(tower);
log('24 floors, overhang cuts, miss and restart');

const flight = start('skypost', 3);
run(flight, 1150, g => {
    const gate = g.gates.find(q => q.x > -72);
    if ((g.y > gate.y + 4 && g.v > 0) || (g.y > gate.y - 6 && g.v > 51)) g.press();
});
assert(flight.current.score > 20);
run(flight, 140);
retry(flight);
log('biplane, ring bonuses and landing outside the play area');

for (let seed = 1; seed <= 6; seed++) {
    const race = start('nightshift', seed);
    run(race, 1500, g => {
        const ring = g.rings.find(r => r.z < 1.1);
        if (ring && ring.lane !== g.lane) g.move(ring.lane > g.lane ? 'right' : 'left');
    });
    assert(race.current.state === 'playing' && race.current.score > 140, 'traffic ' + seed);
    race.input('press');
    assert(race.current.boost > 0);
    const moon = start('moondrop', seed);
    run(moon, 1100, g => {
        const dist = g.pad - g.x,
            desired = Math.max(-16, Math.min(16, dist * 0.55)),
            dv = desired - g.vx;
        const angle = Math.abs(dv) < 2 ? 0 : Math.max(-0.8, Math.min(0.8, dv * 0.085));
        if (Math.abs(angle - g.angle) > 0.08) g.move(angle > g.angle ? 'right' : 'left');
        const limit = Math.abs(dist) > g.padW / 2 - 10 ? Math.min(13, (75 - g.y) * 0.8) : 12;
        if (!g.hold && g.vy > limit) g.press();
    });
    assert(moon.current.level >= 3 && moon.current.score >= 90, 'landing ' + seed);
}
const moon = start('moondrop');
run(moon, 160);
retry(moon);
log('six traffic patterns at speed, boost, soft and hard landings');

const fish = start('deepcatch', 3);
run(fish, 1850, g => {
    if (g.mode === 'idle') g.press();
});
assert(fish.current.score > 0 && fish.current.death === 'TIME UP');
retry(fish);
log('fish caught and brought aboard, timer and restart');

const golf = start('pocketputt');
// [five-degree dial steps, charge frames] on each hole. Each stroke uses
// the same aim, power, banks and friction as normal play.
const strokes = [
    [[0, 20]],
    [
        [7, 23],
        [0, 13]
    ],
    [
        [8, 24],
        [0, 14]
    ],
    [
        [12, 22],
        [27, 26],
        [0, 8]
    ],
    [
        [-14, 26],
        [-28, 26],
        [0, 1]
    ],
    [
        [-32, 26],
        [0, 10]
    ]
];
strokes.forEach((shots, i) => {
    for (const move of shots) {
        assert.strictEqual(golf.current.hole, i);
        turn(golf, move[0]);
        golf.input('press');
        run(golf, move[1]);
        golf.input('press');
        for (let j = 0; j < 145 && golf.current.mode === 'roll'; j++) golf.update(1 / 30);
    }
    assert(golf.current.sunk > 0, 'hole ' + (i + 1));
    run(golf, 40);
});
assert.strictEqual(golf.current.death, 'COURSE COMPLETE');
assert.strictEqual(golf.current.score, 564);
retry(golf);
log('all six holes in 13 shots, including banks around obstacles');

const dial = start('signal');
run(dial, 1050, g => {
    if (Math.abs(g.left) < 0.084) g.press();
});
assert(dial.current.hits > 12 && dial.current.lives === 3);
run(dial, 380);
retry(dial);
log('radio target timing, difficulty, three misses and retry');

const garden = start('orchard');
for (let i = 0; i < 7; i++) {
    garden.input('press');
    garden.update(1 / 30);
}
assert.strictEqual(garden.current.score, 1);
turn(garden, -1);
run(garden, 8);
assert.strictEqual(garden.current.dir, 3);
garden.input('left', 'tilt');
run(garden, 8);
assert.strictEqual(garden.current.dir, 2);
garden.input('right', 'tilt');
run(garden, 8);
assert.strictEqual(garden.current.dir, 2);
run(garden, 170);
retry(garden);
log('apple, relative dial turns, absolute tilts and no reversing');

const wall = start('tidal');
run(wall, 1250, (g, j) => {
    const target = g.x + Math.cos(j * 0.05) * 9;
    if (Math.abs(target - g.desired) > 5) turn(wall, target > g.desired ? 1 : -1);
    if (!g.live) g.press();
});
assert(wall.current.score >= 40 && wall.current.state === 'playing');
wall.input('press');
assert(wall.current.cool > 0);
log('paddle returns, wall damage and manual rebound');

const pairs = start('pairs');
for (let level = 1; level <= 3; level++) {
    const g = pairs.current;
    assert.strictEqual(g.level, level);
    const other = g.cards.findIndex(x => x !== g.cards[0]);
    pairs.input('press');
    turn(pairs, other);
    pairs.input('press');
    run(pairs, 29);
    assert(!g.match.size && !g.up.length, 'mismatch failed to close');
    for (let n = 0; n < 9; n++) {
        for (let k = 0; k < 18; k++)
            if (g.cards[k] === n) {
                turn(pairs, k - g.cursor);
                pairs.input('press');
            }
    }
    assert.strictEqual(g.match.size, 18);
    run(pairs, 50);
}
assert.strictEqual(pairs.current.death, 'ALL PAIRS FOUND');
retry(pairs);
log('mismatch, 27 pairs, three complete decks');

// Solve a visible circuit from its connector shapes, then use only dial
// steps and presses to play that solution. No peeking at generation state.
function solution(tiles) {
    const b = [];
    function fit(i) {
        if (i === 32) {
            const nodes = new Set([0]);
            nodes.forEach(k =>
                [-8, 1, 8, -1].forEach((step, j) => {
                    if (b[k] & (1 << j)) nodes.add(k + step);
                })
            );
            return nodes.size === 32;
        }
        let v = tiles[i];
        const tried = new Set();
        while (!tried.has(v)) {
            tried.add(v);
            if (
                !!(v & 1) === !!(i >= 8 && b[i - 8] & 4) &&
                !!(v & 8) === !!(i % 8 && b[i - 1] & 2) &&
                (i % 8 !== 7 || !(v & 2)) &&
                (i < 24 || !(v & 4))
            ) {
                b[i] = v;
                if (fit(i + 1)) return true;
            }
            v = ((v * 2) & 15) | (v >> 3);
        }
        return false;
    }
    assert(fit(0), 'circuit cannot be solved');
    return b;
}
for (let seed = 1; seed <= 12; seed++) {
    const grid = start('powergrid', seed),
        g = grid.current;
    for (let level = 1; level <= 4; level++) {
        assert.strictEqual(g.level, level);
        const target = solution(g.tiles);
        for (let k = 0; k < 32; k++) {
            turn(grid, k - g.cursor);
            for (let n = 0; n < 3 && g.tiles[k] !== target[k]; n++) grid.input('press');
        }
        assert.strictEqual(g.lit.size, 32);
        run(grid, 52);
    }
    assert.strictEqual(g.death, 'POWER RESTORED');
    retry(grid);
}
log('48 solvable circuits completed by controller');
assert.strictEqual(catalog.length, 12);
console.log('All eleven new game challenges passed.');
