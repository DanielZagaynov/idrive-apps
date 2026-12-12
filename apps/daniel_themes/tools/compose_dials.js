'use strict';
/**
 * Builds a theme's plate from separate dial pictures (each a square PNG
 * with a see-through background, e.g. art/christmas_speedo.png), for a
 * theme whose themes/<id>.json has "compose":
 *
 *   "compose": {
 *     "out": "assets/christmas_plate.png",        the plate it writes (1920x720 RGBA)
 *     "dials": [{"src": "art/christmas_speedo.png", "x": 60, "y": 1, "size": 640}, ...],
 *     "backdrop": {"color": "#000000", "rects": [[x, y, w, h], ...], "feather": 28}
 *   }
 *
 * The backdrop goes under the dials and hides BMW's own gauges around them
 * (the panel is drawn over the whole cluster); outside it and the dials the
 * plate is see-through, so the cluster's map and bottom row show.
 * Then run node tools/build_assets.js as usual.
 *
 *   node tools/compose_dials.js [theme-id ...]   (default: every theme with "compose")
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { decode } = require('../src/png.js');
const { encode } = require('./pngenc.js');

const APP = path.join(__dirname, '..');
const W = 1920, H = 720;

function ffmpegPath() {
    const given = process.env.FFMPEG;
    if (given) return given;
    if (cp.spawnSync('ffmpeg', ['-version']).status === 0) return 'ffmpeg';
    const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
    for (const d of fs.readdirSync(winget).filter((n) => /FFmpeg/i.test(n))) {
        for (const sub of fs.readdirSync(path.join(winget, d))) {
            const exe = path.join(winget, d, sub, 'bin', 'ffmpeg.exe');
            if (fs.existsSync(exe)) return exe;
        }
    }
    throw new Error('ffmpeg not found: install it or set FFMPEG');
}

/* The dial at size x size, RGBA, resized by ffmpeg (lanczos). */
function loadDial(src, size, tmp) {
    const r = cp.spawnSync(ffmpegPath(), ['-y', '-loglevel', 'error', '-i', path.join(APP, src), '-vf', `scale=${size}:${size}:flags=lanczos`,
        '-pix_fmt', 'rgba', '-frames:v', '1', tmp], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ffmpeg on ${src}: ${r.stderr}`);
    const img = decode(fs.readFileSync(tmp));
    fs.unlinkSync(tmp);
    return img;
}

function rectDistance(r, x, y) {       // < 0 inside, px
    const qx = Math.abs(x - (r[0] + r[2] / 2)) - r[2] / 2, qy = Math.abs(y - (r[1] + r[3] / 2)) - r[3] / 2;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}

function compose(t) {
    const c = t.compose, out = Buffer.alloc(W * H * 4);
    const b = c.backdrop;
    if (b) {
        const n = parseInt((b.color || '#000000').slice(1), 16), f = b.feather || 24;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const a = b.rects.reduce((m, r) => Math.max(m, Math.max(0, Math.min(1, -rectDistance(r, x + 0.5, y + 0.5) / f))), 0);
                if (!a) continue;
                const o = (y * W + x) * 4;
                out[o] = n >> 16 & 255; out[o + 1] = n >> 8 & 255; out[o + 2] = n & 255; out[o + 3] = Math.round(a * 255);
            }
        }
    }
    c.dials.forEach((d, i) => {
        const img = loadDial(d.src, d.size, path.join(APP, `.compose_${t.id}_${i}.png`));
        for (let y = 0; y < img.height; y++) {
            const cy = d.y + y;
            if (cy < 0 || cy >= H) continue;
            for (let x = 0; x < img.width; x++) {
                const cx = d.x + x;
                if (cx < 0 || cx >= W) continue;
                const s = (y * img.width + x) * 4, o = (cy * W + cx) * 4, a = img.data[s + 3] / 255;
                if (!a) continue;
                const ab = out[o + 3] / 255, ao = a + ab * (1 - a);     // source over
                for (let k = 0; k < 3; k++) out[o + k] = Math.round((img.data[s + k] * a + out[o + k] * ab * (1 - a)) / ao);
                out[o + 3] = Math.round(ao * 255);
            }
        }
    });
    fs.writeFileSync(path.join(APP, c.out), encode(W, H, out));
    console.log(`${t.id}: wrote ${c.out}`);
}

const want = process.argv.slice(2);
fs.readdirSync(path.join(APP, 'themes')).filter((f) => f.endsWith('.json')).sort().forEach((f) => {
    const t = JSON.parse(fs.readFileSync(path.join(APP, 'themes', f), 'utf8'));
    if (t.compose && (!want.length || want.indexOf(t.id) >= 0)) compose(t);
});
