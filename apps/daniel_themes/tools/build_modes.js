'use strict';
// Build the two alternate sample looks as sparse differences against the
// existing 256-colour previews. No extra full-size artwork on the car.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const sharp = require('sharp');
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const { indexed } = require('../src/png.js');
const { ClusterTheme } = require('../src/cluster.js');
const { Surface } = require('./preview.js');
const assets = path.join(__dirname, '../package/assets');

async function images(canvas) {
    const data = await sharp(canvas.toBuffer('image/png')).resize(864, 324).ensureAlpha().raw().toBuffer();
    const card = createCanvas(864, 324);
    card.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), 864, 324), 0, 0);
    // Same card and crop as gallery_preview.js. Only the centre changes.
    const strip = createCanvas(1600, 378);
    strip.getContext('2d').drawImage(card, 376, 17, 848, 318);
    const small = await sharp(strip.toBuffer('image/png')).resize(960, 227).ensureAlpha().raw().toBuffer();
    return [data, small];
}

function diff(base, both, wanted) {
    const { palette, px } = base;
    if (px.length * 4 !== wanted.length || both.length !== wanted.length) throw Error('sample size mismatch');
    const edits = Buffer.alloc(px.length);
    for (let i = 0; i < px.length; i++) {
        const k = 4 * i, r = wanted[k], g = wanted[k + 1], b = wanted[k + 2];
        if (Math.max(Math.abs(r - both[k]), Math.abs(g - both[k + 1]), Math.abs(b - both[k + 2])) < 3) continue;
        let best = Infinity, match = 0;
        for (let j = 0; j < 256; j++) {
            const a = r - palette[3 * j], c = g - palette[3 * j + 1], d = b - palette[3 * j + 2];
            const error = a * a * 3 + c * c * 4 + d * d * 2;
            if (error < best) { best = error; match = j; }
        }
        edits[i] = px[i] ^ match;
    }
    if (!edits.some(Boolean)) throw Error('empty style changes');
    return zlib.deflateSync(edits, { level: 9 });
}

async function buildModes() {
    let size = 0;
    for (const t of JSON.parse(fs.readFileSync(path.join(assets, 'themes.json'))).themes) {
        const dir = path.join(assets, t.id);
        const bases = ['preview', 'native'].map(k => indexed(fs.readFileSync(path.join(dir, k + '.png'))));
        const ct = new ClusterTheme(Surface, { assets, theme: t.id, logger: { info() {}, warn(e) { throw Error(e); } } });
        ct.load();
        ct.start();
        try {
            // Identical sample to preview.js. No simulation data is installed.
            ct.update({ speedKmh: 68 / 0.621371, rpm: 3250, gear: 4, stage: 'D', fuelL: 38, rangeKm: 455, oilC: 99 });
            ct.show(true);
            const both = await images(ct.cr.compose());
            const packed = [];
            for (const mode of ['needle', 'fill']) {
                ct.setGaugeMode(mode);
                const next = await images(ct.cr.compose());
                bases.forEach((base, i) => packed.push(diff(base, both[i], next[i])));
            }
            const head = Buffer.alloc(24);
            head.write('MOD1');
            let off = head.length;
            packed.forEach((data, i) => { head.writeUInt32LE(off, 4 + 4 * i); off += data.length; });
            head.writeUInt32LE(off, 20);
            fs.writeFileSync(path.join(dir, 'modes.bin'), Buffer.concat([head].concat(packed)));
            size += off;
            console.log(t.id, off);
        } finally { ct.stop(); }
    }
    console.log('Mode previews ' + (size / 1024).toFixed(1) + ' KiB total');
}
module.exports = { buildModes };
if (require.main === module) buildModes().catch(e => { console.error(e); process.exitCode = 1; });
