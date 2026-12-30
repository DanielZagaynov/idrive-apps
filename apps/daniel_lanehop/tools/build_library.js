'use strict';
// The vehicle reads pre-rendered RGBA posters. Desktop fonts and the
// drawing package are used only here. Rebuild with npm ci --prefix tools.
const { createCanvas } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { catalog } = require('../src/catalog');
const { scene } = require('./scenes');
const { gamepad, writeIcon } = require('./make_icon');

const assets = path.resolve(__dirname, '../package/assets/library');
const out = path.resolve(__dirname, '../sim-out');
const hex = c => '#' + c.toString(16).padStart(6, '0');
const pad = n => String(n).padStart(2, '0');
const poster = [
    // focus X offset, focus Y, height in game units, titleface, treatment
    [0, 78, 80, 'Franklin Gothic Heavy', 'step'],
    [0, 77, 107, 'Impact', 'architect'],
    [-38, 58, 85, 'Arial Rounded MT Bold', 'flight'],
    [5, 66, 131, 'Franklin Gothic Heavy', 'neon'],
    [2, 65, 125, 'Arial Rounded MT Bold', 'flight'],
    [64, 43, 67, 'Georgia', 'golf'],
    [0, 66, 124, 'Bahnschrift', 'signal'],
    [18, 68, 52, 'Georgia', 'golf'],
    [47, 52, 93, 'Bahnschrift', 'signal'],
    [0, 67, 119, 'Impact', 'step'],
    [-6, 69, 86, 'Georgia', 'golf'],
    [0, 62, 90, 'Franklin Gothic Heavy', 'architect']
];
const font = (size, face = 'Segoe UI', weight = 'bold') => weight + ' ' + size + 'px "' + face + '", Arial, sans-serif';
function label(ctx, text, x, y, max, size, color, face, weight) {
    ctx.font = font(size, face, weight);
    ctx.fillStyle = color;
    const width = ctx.measureText(text).width;
    if (width > max) ctx.font = font((size * max) / width, face, weight);
    ctx.fillText(text, x, y);
}
function save(id, canvas) {
    const { width: w, height: h } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const header = Buffer.alloc(8);
    header.writeUInt32LE(w, 0);
    header.writeUInt32LE(h, 4);
    // Reserve the native renderer's packet header in the decompressed
    // stream so sending the image never requires a second RGBA buffer.
    const rgba = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.length);
    const body = zlib.deflateSync(Buffer.concat([Buffer.alloc(20), rgba]), { level: 9 });
    fs.writeFileSync(path.join(assets, id + '.bin'), Buffer.concat([header, body]));
}
function title(ctx, d, face, style) {
    const accent = hex(d.accent);
    const parts = d.title.split(' '),
        single = parts.length === 1;
    const words = parts.map(t => (style === 'golf' || style === 'flight' ? t : t.toUpperCase()));
    ctx.save();
    ctx.translate(44, 0);
    if (style === 'flight' || style === 'neon') ctx.transform(1, 0, -0.13, 1, 22, 0);
    const thick = style === 'step' || style === 'architect';
    const size = single ? 97 : style === 'architect' ? 104 : 93;
    const lineHeight = style === 'architect' ? 91 : 81;
    let y = single ? 197 : 158;
    for (let j = 0; j < words.length; j++, y += lineHeight) {
        const color = j === 0 ? '#fafcff' : accent;
        const width = single ? 400 : 362;
        ctx.save();
        ctx.shadowColor = style === 'neon' ? accent + '9f' : '#040b18af';
        ctx.shadowBlur = style === 'neon' ? 20 : 12;
        ctx.shadowOffsetY = 6;
        if (thick) label(ctx, words[j], 3, y + 6, width, size, '#071522', face);
        if (style === 'step') label(ctx, words[j], 1, y + 4, width, size, '#a05325', face);
        label(
            ctx,
            words[j],
            0,
            y,
            width,
            size,
            color,
            face,
            style === 'architect' && face === 'Impact' ? 'normal' : 'bold'
        );
        ctx.restore();
    }
    ctx.restore();
}
function art(d, i, src, small) {
    const w = small ? 336 : 864,
        h = small ? 260 : 328;
    const target = createCanvas(w, h),
        ctx = target.getContext('2d');
    const [dx, y, zoom, face, style] = poster[i],
        accent = hex(d.accent);
    const unit = h / zoom,
        cx = w * (small ? 0.5 : 0.701),
        cy = h * (small ? 0.413 : 0.5);
    ctx.fillStyle = '#102136';
    ctx.fillRect(0, 0, w, h);
    // Extend the bottom into the title on square posters.
    const offY = Math.min(0, Math.max(h - unit * 132, cy - y * unit));
    ctx.drawImage(src, cx - (288 + dx) * unit, offY, unit * 576, unit * 132);
    const grad = small ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, 0);
    if (small) {
        grad.addColorStop(0, '#03102c08');
        grad.addColorStop(0.52, '#03102c08');
        grad.addColorStop(0.94, '#030c1df5');
        grad.addColorStop(1, '#030b1cff');
    } else {
        grad.addColorStop(0, '#060d1af9');
        grad.addColorStop(0.26, '#091326ee');
        grad.addColorStop(0.52, '#0c152740');
        grad.addColorStop(0.78, '#0a142000');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    if (small) {
        ctx.textAlign = 'center';
        label(ctx, d.title, w / 2, 230, 292, 40, '#f9fbff');
    } else {
        ctx.fillStyle = accent;
        ctx.fillRect(45, 48, 24, 5);
        label(ctx, d.tag, 81, 59, 304, 23, accent, 'Segoe UI', 'bold');
        title(ctx, d, face, style);
        const arr = d.title.split(' ');
        // Each cover carries a small edition number.
        label(ctx, pad(i + 1), 45, 297, 50, 21, '#ced8e8', 'Consolas');
        ctx.fillStyle = '#b3c6dc87';
        ctx.fillRect(88, 288, 62, 2);
        const bars = style === 'step' ? 4 : arr.length;
        ctx.fillStyle = accent;
        for (let j = 0; j < bars; j++) ctx.fillRect(161 + j * 11, 284, 5, 10);
    }
    return target;
}
function header() {
    const logo = createCanvas(365, 80),
        c = logo.getContext('2d');
    gamepad(c, 1, 3, 91, '#eef6ff', ['#65e8db', '#ffad69']);
    label(c, 'Games', 112, 60, 245, 62, '#ffffff', 'Segoe UI');
    save(501, logo);
    for (let j = 0; j < 2; j++) {
        const bar = createCanvas(900, 72),
            b = bar.getContext('2d');
        b.strokeStyle = '#aec4dc';
        b.lineWidth = 3.1;
        const knob = x => {
            b.beginPath();
            b.arc(x, 36, 19, 0, Math.PI * 2);
            b.stroke();
        };
        knob(103);
        knob(490);
        for (const d of [-1, 1]) {
            b.beginPath();
            b.moveTo(103 + 32 * d, 28);
            b.lineTo(103 + 40 * d, 36);
            b.lineTo(103 + 32 * d, 44);
            b.stroke();
        }
        b.fillStyle = '#e8f5ff';
        b.beginPath();
        b.arc(490, 36, 9, 0, Math.PI * 2);
        b.fill();
        b.fillStyle = '#50617c';
        b.fillRect(432, 20, 2, 32);
        label(b, 'Turn to browse', 164, 48, 250, 33, '#dde9fa', 'Segoe UI', '600');
        label(b, j ? 'Press to resume' : 'Press to play', 530, 48, 298, 33, '#dde9fa', 'Segoe UI', '600');
        save(502 + j, bar);
    }
}
function intro(d) {
    const canvas = createCanvas(860, 100),
        ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    label(ctx, d.title + '    /    Press to start', 430, 39, 800, 34, hex(d.accent));
    label(ctx, d.hint, 430, 79, 826, 29, '#eef4ff', 'Segoe UI', '600');
    save(200 + d.art, canvas);
}
function build() {
    fs.mkdirSync(out, { recursive: true });
    fs.mkdirSync(assets, { recursive: true });
    writeIcon();
    header();
    const sheet = createCanvas(1320, 4 * 174 + 10),
        s = sheet.getContext('2d');
    s.fillStyle = '#091122';
    s.fillRect(0, 0, sheet.width, sheet.height);
    catalog.forEach((d, i) => {
        const src = scene(i);
        const hero = art(d, i, src, false);
        save(d.art, hero);
        save(100 + d.art, art(d, i, src, true));
        intro(d);
        s.drawImage(hero, 6 + (i % 3) * 440, 10 + Math.floor(i / 3) * 174, 428, 162);
    });
    fs.writeFileSync(path.join(out, 'covers.png'), sheet.toBuffer('image/png'));
    const files = fs.readdirSync(assets);
    const total = files.reduce((n, f) => n + fs.statSync(path.join(assets, f)).size, 0);
    console.log(files.length + ' cover and control images, ' + (total / 1048576).toFixed(2) + ' MiB on disk');
}
if (require.main === module) build();
