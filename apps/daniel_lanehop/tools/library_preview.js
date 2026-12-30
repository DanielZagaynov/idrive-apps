'use strict';
// Repaint the native frames as the head unit would, with the artwork that
// ships in the app. Only the desktop sheet captions use system fonts.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createCanvas } = require('@napi-rs/canvas');
const { Arcade, catalog } = require('../src/library');
const { Ops } = require('../src/draw');
const { sample, canvasOf } = require('./scenes');
const inspect = require('./inspect_frame');
const root = path.join(__dirname, '..'),
    out = path.join(root, 'sim-out');
const folder = path.join(root, 'package', 'assets', 'library');

function readBank() {
    const imageById = new Map();
    for (const file of fs.readdirSync(folder).filter(f => /^\d+\.bin$/.test(f))) {
        const raw = fs.readFileSync(path.join(folder, file));
        const item = {
            imageId: parseInt(file, 10),
            w: raw.readUInt32LE(0),
            h: raw.readUInt32LE(4),
            data: zlib.inflateSync(raw.slice(8)).slice(20)
        };
        if (item.w * item.h * 4 !== item.data.length) throw Error('Invalid ' + file);
        imageById.set(item.imageId, item);
    }
    return { imageById };
}
function build() {
    fs.mkdirSync(out, { recursive: true });
    const bank = readBank(),
        o = new Ops(),
        W = 1692,
        H = 544;
    const shot = (a, name) => {
        const words = a.draw(o, (W * 132) / H, bank).words();
        inspect(words, bank.imageById);
        const tile = canvasOf(words, W, H, bank.imageById);
        fs.writeFileSync(path.join(out, name + '.png'), tile.toBuffer('image/png'));
        return tile;
    };
    const makeSheet = () => {
        const sheet = createCanvas(1524, 6 * 281 + 12);
        const ctx = sheet.getContext('2d');
        ctx.fillStyle = '#08101b';
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        return ctx;
    };
    const play = makeSheet(),
        start = makeSheet();
    catalog.forEach((d, i) => {
        const a = new Arcade({ last: d.id }, 20261123);
        a.update(0.5);
        if ([0, 1, 3, 4, 11].indexOf(i) >= 0) shot(a, 'library-' + d.id);
        const x = 12 + (i % 2) * 756,
            y = 6 + Math.floor(i / 2) * 281;
        const card = (ctx, tile) => {
            ctx.fillStyle = '#e0e9f9';
            ctx.font = 'bold 21px "Segoe UI", Arial';
            ctx.fillText(d.title, x + 2, y + 25);
            ctx.drawImage(tile, x, y + 35, 744, 239);
        };
        a.play();
        card(start, shot(a, 'ready-' + d.id));
        a.sessions[i] = sample(i);
        card(play, shot(a, 'play-' + d.id));
        if (i === 1) {
            a.home();
            shot(a, 'library-resume');
        }
    });
    fs.writeFileSync(path.join(out, 'games.png'), play.canvas.toBuffer('image/png'));
    fs.writeFileSync(path.join(out, 'intro.png'), start.canvas.toBuffer('image/png'));
    if (process.argv.indexOf('--readme') >= 0) {
        fs.copyFileSync(path.join(out, 'library-lanehop.png'), path.join(root, 'preview.png'));
    }
    console.log('Rendered 12 games and instructions plus library and resume views.');
}
module.exports = { readBank };
if (require.main === module) build();
