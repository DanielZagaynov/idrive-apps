'use strict';
// Render an actual first frame at sample telemetry, offline. No fake data or
// preview pictures are ever fed to the vehicle signal or cluster client.
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const sharp = require('sharp');
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const { ClusterTheme } = require('../src/cluster.js');
const assets = path.join(__dirname, '../package/assets');
const out = path.join(__dirname, '../sim-out');
const themes = () => JSON.parse(fs.readFileSync(path.join(assets, 'themes.json'))).themes;

class Surface extends EventEmitter {
    constructor() {
        super();
        this.layers = new Map();
    }
    connect() {}
    close() {}
    image(options) {
        const id = this.layers.size + 1;
        this.layers.set(id, { ...options, buf: Buffer.alloc(options.w * options.h * 4) });
        return id;
    }
    set(id, props) {
        Object.assign(this.layers.get(id), props);
    }
    pixels(id, rects, data) {
        const l = this.layers.get(id);
        if (!rects) return data.copy(l.buf);
        let k = 0;
        for (const r of rects)
            for (let y = r.y; y < r.y + r.h; y++, k += 4 * r.w) {
                data.copy(l.buf, 4 * (y * l.w + r.x), k, k + 4 * r.w);
            }
    }
    compose() {
        const canvas = createCanvas(1920, 720),
            c = canvas.getContext('2d');
        c.fillStyle = '#030509';
        c.fillRect(0, 0, 1920, 720);
        // Illustrate the see-through map aperture only in the preview.
        c.save();
        c.beginPath();
        c.rect(615, 106, 690, 514);
        c.clip();
        c.translate(960, 363);
        c.rotate(-0.32);
        const map = c.createRadialGradient(0, 0, 26, 0, 0, 300);
        map.addColorStop(0, '#16212c');
        map.addColorStop(1, '#030509');
        c.fillStyle = map;
        c.fillRect(-510, -510, 1020, 1020);
        function road(points, color, w) {
            c.beginPath();
            points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
            c.lineWidth = w;
            c.strokeStyle = color;
            c.stroke();
        }
        for (let i = -7; i <= 7; i++) {
            const v = i * 41;
            road(
                [
                    [-340, v],
                    [-80, v],
                    [-15, v - 24],
                    [370, v - 24]
                ],
                '#27303a',
                2
            );
            road(
                [
                    [v, -390],
                    [v, -110],
                    [v + 34, 25],
                    [v + 34, 390]
                ],
                '#27303a',
                2
            );
        }
        road(
            [
                [-185, -350],
                [-150, -100],
                [-24, 18],
                [-18, 170],
                [70, 320]
            ],
            '#424d55',
            6
        );
        road(
            [
                [-24, 18],
                [-51, -101],
                [-13, -146],
                [205, -146],
                [360, -184]
            ],
            '#489af8',
            7
        );
        c.rotate(0.32);
        c.translate(-19, 26);
        road(
            [
                [-17, 15],
                [0, -22],
                [17, 15],
                [0, 7],
                [-17, 15]
            ],
            '#f6ffff',
            3
        );
        c.fillStyle = '#458aff';
        c.fill();
        c.restore();
        for (const l of Array.from(this.layers.values()).sort((a, b) => a.z - b.z)) {
            if (!l.visible) continue;
            const layer = createCanvas(l.w, l.h);
            layer.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(l.buf), l.w, l.h), 0, 0);
            const px = l.px || 0,
                py = l.py || 0;
            c.save();
            c.translate(l.x + px, l.y + py);
            c.rotate(((l.rotate || 0) * Math.PI) / 180);
            c.scale(l.sx || 1, l.sy || 1);
            c.drawImage(layer, -px, -py);
            c.restore();
        }
        return canvas;
    }
}
function sample(id, mph = 68, rpm = 3250, gear = 4, mode = 'both') {
    const ct = new ClusterTheme(Surface, { assets, theme: id, logger: { info() {}, warn: console.warn } });
    ct.load();
    ct.setGaugeMode(mode);
    ct.start();
    try {
        ct.update({ speedKmh: mph / 0.621371, rpm, gear, stage: 'D', fuelL: 38, rangeKm: 455, oilC: 99 });
        ct.show(true);
        return ct.cr.compose();
    } finally {
        ct.stop();
    }
}
async function previews() {
    fs.mkdirSync(out, { recursive: true });
    const list = themes(),
        sheet = createCanvas(1440, Math.ceil(list.length / 2) * 294),
        ctx = sheet.getContext('2d');
    ctx.fillStyle = '#0a0f17';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    for (const [i, th] of list.entries()) {
        const canvas = sample(th.id);
        const png = canvas.toBuffer('image/png');
        fs.writeFileSync(path.join(out, 'preview-' + th.id + '.png'), png);
        const x = (i % 2) * 720,
            y = Math.floor(i / 2) * 294;
        ctx.drawImage(canvas, x, y, 720, 270);
        ctx.font = 'bold 15px Arial';
        ctx.fillStyle = '#eee';
        ctx.fillText(th.name, x + 12, y + 285);
        await sharp(png)
            .resize(864, 324)
            .png({ palette: true, colours: 256, dither: 0.42, effort: 6 })
            .toFile(path.join(assets, th.id, 'preview.png'));
    }
    fs.writeFileSync(path.join(out, 'collection.jpg'), sheet.toBuffer('image/jpeg', 93));
}
module.exports = { sample, previews, Surface };
if (require.main === module)
    previews().catch((e) => {
        console.error(e);
        process.exitCode = 1;
    });
