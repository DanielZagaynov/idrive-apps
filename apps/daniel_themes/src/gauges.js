'use strict';
// Three mutually exclusive choices. Old versions only saved the bar switch.
const MODES = ['needle', 'fill', 'both'];
const LABELS = { needle: 'Needle only', fill: 'Fill only', both: 'Both' };

function savedMode(s) {
    return MODES.indexOf(s.gaugeMode) >= 0 ? s.gaugeMode : s.glow === false ? 'needle' : 'both';
}

function nextMode(mode) {
    return MODES[(MODES.indexOf(mode) + 1) % MODES.length];
}

// The same interpolation drives a round hand and a marker on a digital tape.
function point(scale, value) {
    const p = scale.points, last = p.length - 1;
    const val = Math.max(p[0][0], Math.min(p[last][0], Number.isFinite(value) ? value : 0));
    let i = 0;
    while (i < last - 1 && val > p[i + 1][0]) i++;
    const span = p[i + 1][0] - p[i][0], t = span ? (val - p[i][0]) / span : 0;
    return {
        x: p[i][1] + (p[i + 1][1] - p[i][1]) * t,
        y: p[i][2] + (p[i + 1][2] - p[i][2]) * t
    };
}

function aim(scale, value) {
    const p = point(scale, value);
    const dx = p.x - scale.pivot[0], dy = p.y - scale.pivot[1];
    return { rotate: Math.atan2(dy, dx) * 180 / Math.PI, length: Math.max(0, Math.hypot(dx, dy) - (scale.margin || 0)) };
}

// Digital scales have no central hub. Move a compact tapered pointer along
// the printed scale with its tip towards the tick marks, clear of the digits.
// Only its transform changes at run time, the texture is uploaded once.
const MARKER = { w: 42, h: 20, px: 28, py: 10 };
function markerPose(theme, key, value) {
    const s = theme[key], p = point(s, value);
    let angle;
    switch (theme.id) {
        case 'air': angle = key === 'speed' ? 0 : 180; break;
        case 'monza': angle = -90; break;
        case 'touring':
        case 'stealth': angle = 90; break;
        default: angle = Math.atan2(s.pivot[1] - p.y, s.pivot[0] - p.x) * 180 / Math.PI;
    }
    return { x: Math.round(p.x) - MARKER.px, y: Math.round(p.y) - MARKER.py, rotate: Math.round(angle * 100) / 100 };
}

function markerPixels(color) {
    const ink = parseInt(color.slice(1), 16);
    const data = Buffer.alloc(MARKER.w * MARKER.h * 4);
    for (let x = 1; x < MARKER.w - 1; x++) {
        const half = 8.5 - 7 * (x - 1) / (MARKER.w - 3);
        for (let y = 0; y < MARKER.h; y++) {
            const edge = half - Math.abs(y + .5 - MARKER.py);
            if (edge <= 0) continue;
            const outline = edge < 1.6 || x === 1 || x === MARKER.w - 2;
            const rgb = outline ? 0x07101a : y < MARKER.py ? 0xffffff : ink;
            data.writeUInt32BE((rgb * 256 + Math.round(255 * Math.min(edge, 1))) >>> 0, 4 * (y * MARKER.w + x));
        }
    }
    return data;
}

module.exports = { MODES, LABELS, savedMode, nextMode, aim, MARKER, markerPose, markerPixels };
