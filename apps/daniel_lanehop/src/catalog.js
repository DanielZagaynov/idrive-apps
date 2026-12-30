'use strict';
const { Game } = require('./game.js');
const { HighRise, SkyPost } = require('./sky.js');
const { NightShift, MoonDrop } = require('./driving.js');
const { TidalBreak, PocketPutt } = require('./sports.js');
const { Orchard, PowerGrid, Pairs } = require('./puzzles.js');
const { SignalLock, DeepCatch } = require('./shore.js');

// Stable text IDs survive a reorder. The first one also reads the old
// Lane Hop score. All controls work with a dial and its push button.
const catalog = [
    ['lanehop', 'Lane Hop', 'CROSSING', 0xffce56, Game, 'Press to hop. Turn to move sideways. Tilt to hop any way.'],
    [
        'highrise',
        'High Rise',
        'STACKING',
        0xffaa72,
        HighRise,
        'Press to place each floor. Line up the edges to keep the roof wide.'
    ],
    [
        'skypost',
        'Sky Post',
        'FLIGHT',
        0x72e6ff,
        SkyPost,
        'Press to climb. Fly between the beacons and through gold rings.'
    ],
    [
        'nightshift',
        'Night Shift',
        'RACING',
        0xff7bb3,
        NightShift,
        'Turn to change lanes. Press for boost. Follow the cyan rings.'
    ],
    [
        'deepcatch',
        'Deep Catch',
        'FISHING',
        0x60f3d3,
        DeepCatch,
        'Turn to steer. Press to drop or lift. Avoid the pink jellyfish.'
    ],
    [
        'pocketputt',
        'Pocket Putt',
        'MINI GOLF',
        0xb3ed72,
        PocketPutt,
        'Turn to aim. Press to charge, then press again to putt.'
    ],
    [
        'signal',
        'Signal Lock',
        'TIMING',
        0xff815c,
        SignalLock,
        'Press inside the bright arc. Hit the white center for a bonus.'
    ],
    [
        'orchard',
        'Orchard',
        'SNAKE',
        0xffcf68,
        Orchard,
        'Turn left or right to steer. Eat the apples. Press for a quick step.'
    ],
    [
        'moondrop',
        'Moon Drop',
        'LANDING',
        0xb4b2ff,
        MoonDrop,
        'Turn to tilt. Press for thrust. Land upright with both speeds green.'
    ],
    [
        'tidal',
        'Tidal Break',
        'BRICK BREAKER',
        0x75e7fb,
        TidalBreak,
        'Turn to move the paddle. Press to serve or bounce the ball up.'
    ],
    ['pairs', 'Pairs', 'MEMORY', 0xffb9ba, Pairs, 'Turn to choose a card. Press to flip it. Match all nine pairs.'],
    [
        'powergrid',
        'Power Grid',
        'PUZZLE',
        0x6cf7cb,
        PowerGrid,
        'Turn to choose a tile. Press to rotate. Connect all 32 nodes.'
    ]
].map((a, index) => ({ id: a[0], title: a[1], tag: a[2], accent: a[3], Type: a[4], hint: a[5], art: index + 1 }));

function create(index, best, seed) {
    const def = catalog[index];
    const g = def.Type === Game ? new Game(seed) : new def.Type(best, seed);
    g.best = best || 0;
    return g;
}

module.exports = { catalog, create };
