'use strict';
/**
 * Draws Lane Hop frames on the desktop, the way mgu-render would, into PNGs:
 * it runs src/game.js, builds each frame with src/draw.js and paints its
 * native drawing ops (alpha blended) at the car's embed box size.
 *
 *   node tools/preview.js            sim-out/lanehop-{ready,play,over}.png
 *   node tools/library_preview.js --readme   update the Games README image
 *
 * The box defaults to 1692 x 544 (an iDrive 7 embed box as tools/sim.js
 * reports it); set BOX=WxH to try another.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Game = require('../src/game').Game;
const WIDTH = require('../src/game').WIDTH;
const draw = require('../src/draw');

const APP = path.join(__dirname, '..');
const OUT = path.join(APP, 'sim-out');
const box = (process.env.BOX || '1692x544').split('x').map(Number);

/* ---- a tiny rasteriser for the three ops draw.js uses ---- */
function paint(words, scale, W, H, images) {
    const img = Buffer.alloc(W * H * 4);
    const f = new Float32Array(words.buffer, words.byteOffset, words.length);
    let i = 0;
    const fill = (x0, y0, x1, y1, c) => {
        const r = c >>> 24, g = (c >>> 16) & 255, b = (c >>> 8) & 255, a = (c & 255) / 255;
        x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
        x1 = Math.min(W, Math.round(x1)); y1 = Math.min(H, Math.round(y1));
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const o = (y * W + x) * 4;
                img[o] = img[o] * (1 - a) + r * a;
                img[o + 1] = img[o + 1] * (1 - a) + g * a;
                img[o + 2] = img[o + 2] * (1 - a) + b * a;
                img[o + 3] = 255;
            }
        }
    };
    // Intersect four inward half-planes at the pixel centre, with the same
    // one-pixel coverage ramp as the QUAD shader on the head unit.
    const face = (offset,c) => {
        const p=[];
        let left=W,top=H,right=0,bottom=0,area=0;
        for (let k=0;k<8;k+=2) {
            const x=f[offset+k]*scale, y=f[offset+k+1]*scale;
            p.push(x,y);
            left=Math.min(left,x); right=Math.max(right,x);
            top=Math.min(top,y); bottom=Math.max(bottom,y);
        }
        for (let j=0;j<8;j+=2) area+=p[j]*p[(j+3)%8]-p[j+1]*p[(j+2)%8];
        if (Math.abs(area)<0.000001) return;
        const edges=[];
        for (let j=0;j<8;j+=2) {
            const dx=p[(j+2)%8]-p[j], dy=p[(j+3)%8]-p[j+1];
            const len=Math.sqrt(dx*dx+dy*dy);
            if (len<0.000001) continue;
            const nx=-dy*Math.sign(area)/len, ny=dx*Math.sign(area)/len;
            edges.push([nx,ny,0.5-nx*p[j]-ny*p[j+1]]);
        }
        const r=c>>>24, g=(c>>>16)&255, b=(c>>>8)&255, alpha=(c&255)/255;
        const x0=Math.max(0,Math.floor(left)), y0=Math.max(0,Math.floor(top));
        const x1=Math.min(W,Math.ceil(right)), y1=Math.min(H,Math.ceil(bottom));
        for (let y=y0;y<y1;y++) {
            for (let x=x0;x<x1;x++) {
                let a=alpha;
                for (let j=0;j<edges.length;j++) {
                    const e=edges[j], d=e[0]*(x+0.5)+e[1]*(y+0.5)+e[2];
                    if (d<=0) { a=0; break; }
                    if (d<1) a*=d;
                }
                if (a===0) continue;
                const pos=(y*W+x)*4;
                img[pos]=Math.round(img[pos]*(1-a)+r*a);
                img[pos+1]=Math.round(img[pos+1]*(1-a)+g*a);
                img[pos+2]=Math.round(img[pos+2]*(1-a)+b*a);
            }
        }
    };
    while (i < words.length) {
        const op = words[i];
        if (op === draw.OP_CLEAR) { fill(0, 0, W, H, words[i + 1]); i += 2; }
        else if (op === draw.OP_RECT) {
            const x = f[i + 1] * scale, y = f[i + 2] * scale, w = f[i + 3] * scale, h = f[i + 4] * scale;
            fill(x, y, x + w, y + h, words[i + 5]);
            i += 6;
        } else if(op===4 || op===18) {
            const x=f[i+1]*scale,y=f[i+2]*scale,w=f[i+3]*scale,h=f[i+4]*scale,r=f[i+5]*scale;
            const im=op===18?images.get(words[i+6]):null;
            const packed=words[i+6],col=[packed>>>24,packed>>>16&255,packed>>>8&255,packed&255];
            for(let py=Math.max(0,Math.floor(y));py<Math.min(H,Math.ceil(y+h));py++) {
                const yy=py+0.5-y,dy=Math.max(0,Math.abs(yy-h/2)-h/2+r);
                for(let px=Math.max(0,Math.floor(x));px<Math.min(W,Math.ceil(x+w));px++){
                    const xx=px+0.5-x,dx=Math.max(0,Math.abs(xx-w/2)-w/2+r);
                    if(xx<0 || xx>=w || yy<0 || yy>=h) continue;
                    const v=r>0?Math.min(1,Math.max(0,r+0.5-Math.sqrt(dx*dx+dy*dy))):1;
                    const k=im?(Math.floor(yy/h*im.h)*im.w+Math.floor(xx/w*im.w))*4:0;
                    const data=im?im.data:col,a=v*data[k+3]/255,off=4*(py*W+px);
                    for(let b=0;b<3;b++) img[off+b]=Math.round(a*data[k+b]+(1-a)*img[off+b]);
                    img[off+3]=255;
                }
            }
            i+=7;
        } else if (op === draw.OP_QUAD) { face(i+1,words[i+9]); i+=10; }
        else throw new Error(`preview: op ${op} at word ${i} is not one draw.js should send`);
    }
    return img;
}

function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}
function png(img, W, H) {
    const raw = Buffer.alloc(H * (W * 4 + 1));
    for (let y = 0; y < H; y++) img.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* A player that looks ahead: hops forward when the next column is safe for a moment, else waits or sidesteps. */
function autoplay(g, steps) {
    const safe = (x, y, ahead) => {
        const col = g.column(x);
        if (col.type === 'grass') return !g.treeAt(x, y);
        for (let t = 0; t <= ahead; t += 0.05) {
            const at = g.time + t;
            if (col.type === 'road' && col.items.some((it) => { const top = g.itemY(col, it, at); return y + 0.9 > top && y + 0.1 < top + it.len; })) return false;
            if (col.type === 'water' && !col.items.some((it) => { const left = g.itemY(col, it, at); return y + 0.5 > left + 0.2 && y + 0.5 < left + it.len - 0.2; })) return false;
            if (col.type === 'rail') { const tr = g.train(col, at); if (tr.warning) return false; }
        }
        return true;
    };
    for (let i = 0; i < steps && g.state !== 'over'; i++) {
        g.update(1 / 30);
        const p = g.player;
        if (p.hop < 1) continue;
        const y = Math.round(p.y);
        if (safe(p.x + 1, y, 0.35)) g.move('forward');
        else if (y > 0 && safe(p.x, y - 1, 0.3) && safe(p.x + 1, y - 1, 0.35)) g.move('left');
        else if (y < WIDTH - 1 && safe(p.x, y + 1, 0.3) && safe(p.x + 1, y + 1, 0.35)) g.move('right');
    }
}

function shot(g, name) {
    const W = box[0], H = box[1];
    const scale = H / draw.FIELD_H;
    const ops = draw.frame(new draw.Ops(), g, W / scale);
    const words = ops.words();
    const file = path.join(OUT, `${name}.png`);
    fs.writeFileSync(file, png(paint(words, scale, W, H), W, H));
    console.log(`wrote ${path.relative(process.cwd(), file)} (${words.length} words, ${words.length * 4} bytes a frame)`);
    return file;
}

module.exports = { paint, png, autoplay };
if (require.main === module) {
fs.mkdirSync(OUT, { recursive: true });
shot(Object.assign(new Game(20261123), { best: 37 }), 'lanehop-ready');
// the playing shot: the first world in which the autoplayer is still going after 10 s
let g = null;
for (let seed = 20261123; seed < 20261123 + 200; seed++) {
    g = new Game(seed);
    g.best = 37;
    g.press();
    autoplay(g, 30 * 10);
    if (g.state === 'playing' && g.score >= 8 && g.player.hop >= 1) break;
}
shot(g, 'lanehop-play');
let n = 0;
while (g.state !== 'over' && n++ < 2000) { g.move(['forward', 'left', 'right'][n % 3]); g.update(1 / 30); }
for (let i = 0; i < 30; i++) g.update(1 / 30);
shot(g, 'lanehop-over');
}
