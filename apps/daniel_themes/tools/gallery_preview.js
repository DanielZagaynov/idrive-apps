'use strict';
/* Replays the carousel's actual draw ops into a PNG. The fallback uses the
 * same artwork with native RHMI buttons instead of painted controls. */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const { Pictures, draw, W, H } = require('../src/gallery.js');
const { MODES, LABELS } = require('../src/gauges.js');
const assets = path.join(__dirname, '../package/assets');
const out = path.join(__dirname, '../sim-out');

function raster(words, bank) {
    const canvas = createCanvas(W, H),
        c = canvas.getContext('2d');
    const f = new Float32Array(words.buffer, words.byteOffset, words.length);
    let i = 0;
    function color() {
        return '#' + words[i++].toString(16).padStart(8, '0');
    }
    function rect() {
        c.beginPath();
        c.roundRect(f[i++], f[i++], f[i++], f[i++], f[i++]);
    }
    while (i < words.length) {
        const op = words[i++];
        if (op === 1) {
            c.fillStyle = color();
            c.fillRect(0, 0, W, H);
        } else if (op === 4) {
            rect();
            c.fillStyle = color();
            c.fill();
        } else if (op === 9) {
            c.beginPath();
            c.moveTo(f[i++], f[i++]);
            c.lineTo(f[i++], f[i++]);
            c.lineWidth = f[i++];
            c.lineCap = 'round';
            c.strokeStyle = color();
            c.stroke();
        } else if (op === 18) {
            const k = i;
            rect();
            const img = bank.imageById.get(words[i++]);
            if (!img || img.w > 1024 || img.h > 1024) throw Error('Invalid renderer image');
            const bm = createCanvas(img.w, img.h);
            bm.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
            c.save();
            c.clip();
            c.drawImage(bm, f[k], f[k + 1], f[k + 2], f[k + 3]);
            c.restore();
        } else throw new Error('Unsupported gallery op ' + op);
    }
    return canvas;
}

async function gallery() {
    const themes = JSON.parse(fs.readFileSync(path.join(assets, 'themes.json'))).themes;
    const labels = {};
    function label(id, text, size = 27, color = '#f2f7ff', weight = 'bold') {
        const font = weight + ' ' + size + 'px "Segoe UI", sans-serif';
        const ctx = createCanvas(1, 1).getContext('2d');
        ctx.font = font;
        const canvas = createCanvas(Math.ceil(ctx.measureText(text).width) + 10, Math.ceil(size * 1.55));
        const c = canvas.getContext('2d');
        c.font = font;
        c.fillStyle = color;
        c.textBaseline = 'middle';
        c.fillText(text, 5, canvas.height / 2);
        labels[id] = canvas.toBuffer('image/png').toString('base64');
    }
    const two = (n) => String(n).padStart(2, '0');
    themes.forEach((t, i) => {
        label(t.id, t.name, 43);
        label('count' + i, two(i + 1) + '   /   ' + two(themes.length), 26, '#abbdd1');
    });
    const captions = {
        preview: 'Preview',
        live: 'On the cluster',
        stock: 'BMW gauges',
        waiting: 'Waiting for data',
        loading: 'Loading theme',
        failed: 'Theme unavailable'
    };
    for (const k in captions) label(k, captions[k], 23, '#c0cddd', 'normal');
    label('current', 'Selected');
    label('enable', 'Turn theme on');
    label('apply', 'Apply theme');
    label('toggle', 'Cluster');
    label('gauges', 'Gauges', 20, '#b1c5dc', 'normal');
    MODES.forEach(mode => label('mode_' + mode, LABELS[mode], 26));
    label('wheelMenu','Wheel menu',25);
    label('wheel', 'Wheel menu ready', 22, '#8bf0cd', 'bold');
    const wheelText = {
        wheelDisabled:'BMW media controls',
        wheelRenderer:'GPU renderer needed', wheelGate:'Update Controller gate',
        wheelSignals:'No wheel connection', wheelNoHold:'BMW has the controls',
        wheelGear:'Waiting for gear', wheelWait:'Wheel connecting',
        wheelList:'List unavailable', wheelOff:'Enable cluster first', wheelPosition:'Use Park or Drive'
    };
    for(const key in wheelText) label(key,wheelText[key],22,'#ffbd83','normal');
    label('wheelTitle','Steering wheel menu',36);
    label('wheelHow','Turn on Wheel menu for the steering wheel list button.',26,'#cfdaeb','normal');
    label('wheelUse1','Press the three-line list button to open or cancel.',26,'#cfdaeb','normal');
    label('wheelUse2','Roll to browse. Press the roller to apply the theme.',26,'#cfdaeb','normal');
    label('wheelUse3','Drive shows one name. Park shows five. Switch off for BMW media.',25,'#afc0d8','normal');
    label('wheelSource','MGU Store source    cauliflowermossgrape/idrive7-apps',25,'#cfdaeb','normal');
    label('wheelTools','GPU renderer 2.1.20+   and   Controller gate 1.3.0+',26,'#cfdaeb','bold');
    label('wheelRestart','Restart iDrive after updates. Set up the wheel while parked.',25,'#afc0d8','normal');
    label('wheelBack','Back to gallery',24);
    fs.writeFileSync(path.join(assets, 'gallery.json'), JSON.stringify(labels));
    const bank = new Pictures(assets);
    for (const [index, t] of themes.entries()) {
        const state = { themes, index, active: 'christmas', enabled: true, gaugeMode: 'both', status: 'live', focus: 'apply',
            wheelMenu:false, wheelStatus:'wheelDisabled' };
        const canvas = raster(draw(bank, state, 0).words(), bank);
        const png = canvas.toBuffer('image/png');
        if (index === 1) {
            fs.writeFileSync(path.join(out, 'gallery.png'), png);
            for(const wheelStatus of ['wheel','wheelRenderer']){
                const view=Object.assign({},state,{wheelMenu:true,wheelStatus,focus:'wheelMenu',help:wheelStatus!=='wheel'});
                fs.writeFileSync(path.join(out,wheelStatus+'.png'),raster(draw(bank,view,0).words(),bank).toBuffer('image/png'));
            }
        }
        if (process.argv.indexOf('--labels') >= 0) continue;
        await sharp(png)
            .extract({ left: 0, top: 80, width: W, height: 378 })
            .resize(960, 227)
            .png({ palette: true, colours: 256, dither: 0.3, effort: 6 })
            .toFile(path.join(assets, t.id, 'native.png'));
    }
}
module.exports = { raster, gallery };
if (require.main === module)
    gallery().catch((e) => {
        console.error(e);
        process.exitCode = 1;
    });
