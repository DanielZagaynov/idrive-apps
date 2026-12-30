'use strict';
// Desktop only. Generate a filmstrip of the real cluster compositor using a
// fixed clock and example telemetry. No renderer socket or car is connected.
const fs = require('fs');
const path = require('path');
const { ClusterTheme } = require('../src/cluster.js');
const { Surface } = require('./preview.js');
const assets = path.join(__dirname, '../package/assets');
const out = process.argv[2] || path.join(__dirname, '../sim-out/drive');
const FPS = 30;
const duration = 5;
const scenes = [
    [
        'christmas',
        'S',
        [
            [0, 0, 780, 1],
            [0.18, 0, 900, 1],
            [0.65, 9, 2160, 1],
            [1.85, 32, 6350, 1],
            [2.03, 33, 4250, 2],
            [3.2, 49, 6300, 2],
            [3.4, 51, 4240, 3],
            [4.82, 67, 5520, 3],
            [5, 69, 5620, 3]
        ]
    ],
    [
        'minecraft',
        'S',
        [
            [0, 21, 2730, 2],
            [1.95, 50, 6520, 2],
            [2.14, 51, 4180, 3],
            [3.8, 72, 5870, 3],
            [4, 73, 4650, 4],
            [5, 78, 4900, 4]
        ]
    ],
    [
        'tide',
        'D',
        [
            [0, 43, 2690, 4],
            [1.16, 56, 3560, 4],
            [1.34, 57, 2760, 5],
            [2.84, 67, 3260, 5],
            [3.1, 68, 2510, 6],
            [4.98, 48, 1780, 6],
            [5, 48, 1780, 6]
        ]
    ],
    [
        'orbit',
        'M',
        [
            [0, 37, 3040, 3],
            [1.6, 61, 5010, 3],
            [2.5, 73, 6010, 3],
            [2.67, 74, 4620, 4],
            [3.5, 80, 5020, 4],
            [4.14, 72, 4520, 4],
            [4.32, 70, 3370, 5],
            [5, 58, 2780, 5]
        ]
    ]
];

function signal(keys, program, t) {
    const i = keys.findIndex((k) => k[0] > t);
    const a = keys[i - 1],
        b = keys[i],
        blend = (t - a[0]) / (b[0] - a[0]);
    const mix = (k) => a[k] + blend * (b[k] - a[k]);
    return {
        speedKmh: mix(1) / 0.621371,
        rpm: mix(2),
        stage: 'D',
        program,
        gear: blend < 0.52 ? a[3] : b[3],
        oilC: 98,
        fuelL: 38,
        rangeKm: 455
    };
}

function scene([id, program, keys], number) {
    const ct = new ClusterTheme(Surface, { assets, theme: id, logger: { info() {}, warn: console.warn } });
    const theme = ct.load(),
        clock = Date.now;
    ct.start();
    clearInterval(ct.timer);
    try {
        let now = 100000;
        Date.now = () => now;
        for (let i = 0; i < FPS * duration; i++) {
            const frame = number * FPS * duration + i;
            now = 100000 + Math.round((i * 1000) / FPS);
            if (i % 3 === 0) ct.update(signal(keys, program, i / FPS));
            if (!i) ct.show(true);
            else ct._tick();
            const canvas = ct.cr.compose();
            // This footer marks offline footage only. The BMW bottom row
            // stays transparent in the actual app.
            const c = canvas.getContext('2d');
            c.save();
            c.fillStyle = '#a4afbc';
            c.textAlign = 'right';
            c.font = '600 18px "Segoe UI",Arial';
            c.fillText('SIMULATION', 935, 692);
            c.fillStyle = '#778491';
            c.fillRect(959, 674, 2, 20);
            c.textAlign = 'left';
            c.fillStyle = '#f3f6fb';
            c.font = '600 24px "Segoe UI",Arial';
            c.fillText(theme.name, 985, 693);
            c.restore();
            fs.writeFileSync(
                path.join(out, 'frame_' + String(frame).padStart(4, '0') + '.jpg'),
                canvas.toBuffer('image/jpeg', 98)
            );
            if (global.gc && i % 9 === 8) global.gc();
        }
        console.log(id + ' rendered (' + (number + 1) * FPS * duration + ' frames)');
    } finally {
        Date.now = clock;
        ct.stop();
    }
}

fs.mkdirSync(out, { recursive: true });
scenes.forEach(scene);
