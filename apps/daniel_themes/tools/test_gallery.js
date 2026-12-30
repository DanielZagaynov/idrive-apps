'use strict';
// Actual mgu-render/1 framing in both directions, in memory. Run under
// Node 8 as well as desktop Node. No renderer or X server needed.
const assert = require('assert');
const path = require('path');
const { Gallery, wrap } = require('../src/gallery.js');
const { nextMode } = require('../src/gauges.js');
const assets = path.join(__dirname, '../package/assets');
const list = require('../package/assets/themes.json').themes;
const state = { themes: list, index: 0, active: 'christmas', status: 'live', enabled: true, gaugeMode: 'both', wheelMenu: false };
const events = [];
const seen = new Map();
let frames = 0,
    peak = 0,
    fallback = 0;
const gallery = new Gallery(
    assets,
    console,
    () => state,
    (action, step) => {
        events.push(action);
        if (action === 'browse') state.index = wrap(state.index + step, list.length);
        if (action === 'apply') state.active = list[state.index].id;
        if (action === 'toggle') state.enabled = !state.enabled;
        if (action === 'glow') state.gaugeMode = nextMode(state.gaugeMode);
        if (action === 'wheelMenu') state.wheelMenu = !state.wheelMenu;
        gallery.paint(step);
    },
    () => fallback++
);
const gpu = gallery.gpu;
gpu.connected = true;
gpu.sock = {
    write(b) {
        const type = b.readUInt32LE(0),
            size = b.readUInt32LE(4);
        assert.strictEqual(size, b.length - 8);
        if (type === 10) {
            const id = b.readUInt32LE(8),
                w = b.readUInt32LE(12),
                h = b.readUInt32LE(16);
            assert(w > 0 && h > 0 && w <= 1024 && h <= 1024 && size === w * h * 4 + 12);
            seen.set(id, w * h * 4);
            peak = Math.max(
                peak,
                Array.from(seen.values()).reduce((a, x) => a + x, 0)
            );
        }
        if (type === 11) seen.delete(b.readUInt32LE(8));
        if (type === 7) {
            frames++;
            const ops = { 1: 2, 4: 7, 9: 7, 18: 7 };
            let i = 8;
            while (i < b.length) {
                const op = b.readUInt32LE(i);
                assert(ops[op], 'Unknown renderer op ' + op);
                if (op === 18) assert(seen.has(b.readUInt32LE(i + 24)), 'Missing image');
                i += 4 * ops[op];
            }
            assert.strictEqual(i, b.length);
        }
        return true;
    },
    destroy() {}
};
function send(type, data) {
    const b = Buffer.alloc(data.length + 8);
    b.writeUInt32LE(type, 0);
    b.writeUInt32LE(data.length, 4);
    data.copy(b, 8);
    gpu._data(b.slice(0, 6));
    gpu._data(b.slice(6));
}
function words(type, values) {
    send(type, Buffer.from(new Uint32Array(values).buffer));
}
function ready(caps) {
    words(0x4d520101, [1, 1, caps, 0, 0, 0, 0, 108, 82, 1790, 638, 1024, 60]);
    words(101, [4, 1920, 720, 1]);
}
let seq = 0;
function knob(pos, press, tilt) {
    const b = Buffer.alloc(8);
    b[0] = ++seq % 256;
    b.writeUInt16BE(pos, 1);
    b[3] = press || 0;
    b[4] = tilt || 0;
    send(0x4d520103, b);
}
function finger(phase, x, y) {
    const b = Buffer.alloc(12);
    b.writeUInt32LE(phase, 0);
    b.writeFloatLE(x, 4);
    b.writeFloatLE(y, 8);
    send(105, b);
}
function tap(x, y) {
    finger(1, x, y);
    finger(3, x, y);
}
function settle() {
    if (gallery.slide) gallery.slide.at -= 300;
    words(102, [frames, 16]);
}
try {
    gallery.show(true);
    assert(!gallery.shown && !gpu.grabbing);
    ready(7);
    assert(gpu.visible && gpu.grabbing && gpu.claims.length === 1 && frames > 0);
    state.wheelStatus = 'wheel';
    gallery.paint();
    tap(1190,40);
    assert(gallery.help);
    tap(801,448);
    assert(!gallery.help);
    Object.assign(state,{music:'off',parked:false,songs:false});
    tap(400,39);assert(!gallery.musicOpen);
    state.parked=true;
    tap(400,39);assert(gallery.musicOpen);
    tap(450,451);assert.strictEqual(events.pop(),'musicPair');
    state.music='pair';state.pin='356712';gallery.paint();
    tap(450,452);assert.strictEqual(events.pop(),'musicCancel');
    state.music='ready';state.pin='';
    tap(450,450);assert.strictEqual(events.pop(),'musicOn');
    state.songs=true;tap(450,451);assert.strictEqual(events.pop(),'musicOff');
    tap(1150,447);assert(!gallery.musicOpen);
    state.parked=false;state.songs=false;state.music='off';
    state.wheelStatus = 'wheelRenderer';
    gallery.paint();
    words(0x4d520102, [1, 1, 1]);
    knob(0);
    knob(65534);
    assert.strictEqual(state.index, 15);
    knob(0);
    assert.strictEqual(state.index, 0);
    knob(500);
    assert.strictEqual(state.index, 0);
    knob(500, 0, 10);
    knob(500, 0, 11);
    assert.strictEqual(state.index, 16);
    knob(500);
    knob(500, 0, 4);
    assert.strictEqual(state.index, 0);
    for (let i = 1; i <= list.length; i++) {
        knob(500 + i);
        settle();
        assert.strictEqual(state.index, i % list.length);
    }
    assert.strictEqual(state.active, 'christmas');
    finger(1, 1200, 200);
    finger(2, 810, 205);
    finger(3, 624, 228);
    assert.strictEqual(state.index, 1);
    finger(1, 620, 200);
    finger(3, 1032, 203);
    assert.strictEqual(state.index, 0);
    tap(1440, 230);
    settle();
    assert.strictEqual(state.index, 1);
    tap(155, 200);
    assert.strictEqual(state.index, 0);
    tap(1333, 200);
    tap(800, 501);
    assert.strictEqual(state.active, 'tide');
    knob(518);
    knob(518, 1);
    knob(518, 2);
    knob(518, 0);
    assert.strictEqual(events.filter((s) => s === 'apply').length, 2);
    assert.strictEqual(state.active, 'apex');
    knob(518, 0, 7);
    knob(518, 1, 0);
    knob(518, 0, 7);
    knob(518, 1, 0);
    assert(!state.enabled && state.gaugeMode === 'needle');
    knob(518, 2, 0);
    assert.strictEqual(state.gaugeMode, 'needle', 'a held press advanced twice');
    knob(518, 0, 0);
    tap(388, 516);
    tap(1100, 511);
    assert(state.enabled && state.gaugeMode === 'fill');
    tap(900, 520);
    assert.strictEqual(state.gaugeMode, 'both');
    assert.strictEqual(state.active, 'apex');
    tap(1340,510);
    assert(state.wheelMenu);
    for (let n=0;n<3;n++) { knob(518,0,7); knob(518,0,0); }
    assert.strictEqual(gallery.focus,'wheelMenu');
    knob(518,1,0);
    knob(518,0,0);
    assert(!state.wheelMenu);
    state.parked=true;
    state.wheelStatus='wheelDisabled';
    knob(518,0,7);knob(518,0,0);
    assert.strictEqual(gallery.focus,'music');
    knob(518,1);knob(518);
    assert(gallery.musicOpen && gallery.musicFocus===2);
    knob(518,1);knob(518);
    assert(!gallery.musicOpen);
    state.wheelStatus='wheel';state.wheelMenu=true;
    for (let n=0;n<4;n++) { knob(518,0,7); knob(518,0,0); }
    knob(518,1);knob(518);
    assert(gallery.musicOpen && gallery.musicFocus===0);
    knob(518,1);knob(518);assert.strictEqual(events.pop(),'musicPair');
    knob(519);assert.strictEqual(gallery.musicFocus,2);
    knob(519,1);knob(519);
    assert(!gallery.musicOpen);
    state.wheelMenu=false;state.parked=false;
    state.wheelStatus='wheelDisabled';
    tap(1180,39);
    assert(gallery.help);
    tap(765,449);
    assert(!gallery.help);
    const before = events.length;
    words(0x4d520102, [1, 1, 0]);
    knob(520);
    tap(1520, 200);
    assert.strictEqual(events.length, before);
    gallery.show(false);
    knob(530);
    tap(1520, 200);
    assert.strictEqual(events.length, before);
    assert(!gpu.visible && !gpu.grabbing && !gpu.claims.length && !seen.size);
    gallery.show(true);
    words(106, []);
    assert(!gpu.grabbing && !gallery.shown && fallback === 1);
    // A touch renderer without a controller gate leaves the knob to RHMI.
    ready(5);
    gallery.show(true);
    assert(gallery.shown && !gpu.grabbing);
    gallery.proxyFocus('previous');
    assert.strictEqual(gallery.focus, 'previous');
    const start = state.index;
    knob(0);
    knob(1);
    assert.strictEqual(state.index, start);
    tap(55, 200);
    settle();
    assert.strictEqual(state.index, wrap(start - 1, list.length));
    assert.strictEqual(gallery.focus, 'previous');
    gallery.proxyFocus('apply');
    for (let i = 0; i < list.length * 2; i++) tap(1470, 200);
    settle();
    assert.strictEqual(state.index, wrap(start - 1, list.length));
    gallery.show(false);
    assert(!seen.size && !gpu.grabbing && !gpu.visible);
    ready(4);
    gallery.show(true);
    assert(!gallery.shown && !gpu.grabbing && !gpu.visible);
    assert(peak < 10 * 1048576, 'Gallery retained too many pictures');
    console.log(
        'Gallery OK: ' +
            frames +
            ' frames, ' +
            (peak / 1048576).toFixed(2) +
            ' MiB peak textures, buttons / swipes / knob / tilt / cover / exit'
    );
} finally {
    gallery.close();
}
