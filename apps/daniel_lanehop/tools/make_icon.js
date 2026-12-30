'use strict';
const path = require('path');
const fs = require('fs');
const { createCanvas } = require('@napi-rs/canvas');

function gamepad(ctx, x, y, w, body, buttons) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w / 100, w / 100);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(31, 9);
    ctx.bezierCurveTo(18, 6, 10, 12, 6, 28);
    ctx.bezierCurveTo(2, 43, -4, 64, 6, 70);
    ctx.bezierCurveTo(15, 76, 24, 66, 32, 55);
    ctx.lineTo(68, 55);
    ctx.bezierCurveTo(76, 66, 85, 76, 94, 70);
    ctx.bezierCurveTo(104, 64, 98, 43, 94, 28);
    ctx.bezierCurveTo(90, 12, 82, 6, 69, 9);
    ctx.bezierCurveTo(58, 12, 42, 12, 31, 9);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    const pill = (x1, y1, w1, h, r) => {
        ctx.beginPath();
        ctx.roundRect(x1, y1, w1, h, r);
        ctx.fill();
    };
    pill(16, 29, 25, 7, 2);
    pill(25, 20, 7, 25, 2);
    [
        [67, 37],
        [78, 27]
    ].forEach(([u, v], i) => {
        ctx.beginPath();
        ctx.arc(u, v, 5.1, 0, Math.PI * 2);
        ctx.fill();
        if (buttons) {
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = buttons[i];
            ctx.fill();
            ctx.globalCompositeOperation = 'destination-out';
        }
    });
    ctx.restore();
}

function writeIcon() {
    const icon = createCanvas(140, 140),
        ctx = icon.getContext('2d');
    gamepad(ctx, 6, 18, 128, '#f6f9ff');
    const out = path.join(__dirname, '../package/rhmiData/variantGroups/Common/images/lanehop_icon.png');
    fs.writeFileSync(out, icon.toBuffer('image/png'));
}
if (require.main === module) writeIcon();
module.exports = { gamepad, writeIcon };
