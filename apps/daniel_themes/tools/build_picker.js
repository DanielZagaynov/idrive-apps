'use strict';
// Five visible themes, rendered at build time so the car only decodes one
// small picture per detent. The active marker is added by the application.
const fs = require('fs');
const zlib = require('zlib');
const sharp = require('sharp');
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const base = path.join(__dirname, '../package/assets');
const { WIDTH, HEIGHT, firstRow, ROW_TOP, STEP, CARD_W, CARD_H } = require('../src/picker.js');

async function buildPicker() {
    const list = JSON.parse(fs.readFileSync(path.join(base, 'themes.json'))).themes;
    const images = await Promise.all(list.map(t => loadImage(path.join(base, t.id, 'preview.png'))));
    const entries=[];
    for (let index = 0; index < list.length; index++) {
        const canvas = createCanvas(WIDTH, HEIGHT), c = canvas.getContext('2d');
        const start = firstRow(index, list.length);
        function rect(x,y,w,h,color) { c.fillStyle=color; c.fillRect(x,y,w,h); }
        function label(str,x,y,px,color,bold) {
            c.fillStyle=color;
            c.font=(bold ? 'bold ' : '')+px+'px "Segoe UI",sans-serif';
            c.textBaseline='middle';
            c.fillText(str,x,y);
        }
        function gradient(a,b,y,h) {
            const g=c.createLinearGradient(0,y,0,y+h);
            g.addColorStop(0,a); g.addColorStop(1,b); return g;
        }
        rect(0,0,WIDTH,HEIGHT,'#080b10');
        rect(0,0,WIDTH,32,gradient('#282e37','#11141a',0,32));
        label('Cluster Themes',12,16,19,'#ff9b51',true);
        label(String(index+1).padStart(2,'0')+' / '+list.length,226,17,14,'#e2e6eb',false);
        rect(287,6,22,21,'#e9edf1');
        label('P',293,16,16,'#15191f',true);
        rect(0,31,WIDTH,1,'#cfd5dc');
        for (let i = 0; i < 5; i++) {
            const pos=start+i, selected=pos===index, y=ROW_TOP+i*STEP;
            rect(0,y,WIDTH-8,STEP,gradient(selected?'#ed5a22':'#323840',selected?'#a31f09':'#22272f',y,STEP));
            rect(0,y,WIDTH-8,1,selected?'#ffbb69':'#40464f');
            if (selected) rect(0,y,4,STEP,'#ffca84');
            rect(10,y+4,59,23,'#090b0e');
            c.drawImage(images[pos],11,y+5,57,21);
            label(list[pos].name,80,y+15,17,selected?'#ffffff':'#e0e6eb',selected);
        }
        rect(313,ROW_TOP,5,5*STEP,'#292c32');
        const thumb=Math.round(5*STEP*5/list.length);
        rect(313,ROW_TOP+Math.round((5*STEP-thumb)*start/(list.length-5)),5,thumb,'#d9dee5');
        rect(0,HEIGHT-21,WIDTH,1,'#757c85');
        label('Scroll to browse',10,HEIGHT-11,13,'#bcc6d0',false);
        label('Press to apply',218,HEIGHT-11,13,'#ffb177',true);
        fs.writeFileSync(path.join(base,list[index].id,'picker.png'),canvas.toBuffer('image/png'));
        const card=await sharp(path.join(base,list[index].id,'preview.png')).resize(CARD_W,CARD_H)
            .removeAlpha().ensureAlpha().raw().toBuffer();
        entries.push(card,Buffer.from(c.getImageData(0,0,WIDTH,HEIGHT).data));
    }
    fs.writeFileSync(path.join(base,'browse.bin'),zlib.deflateSync(Buffer.concat(entries),{level:9}));
}
if (require.main===module) buildPicker().catch(e=>{ console.error(e); process.exitCode=1; });
module.exports={ buildPicker };
