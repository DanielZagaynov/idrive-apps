'use strict';
const fs = require('fs');
const assert = require('assert');
const { Wheel, firstRow, layout, STRIP, drivePicture, difference } = require('../src/picker.js');
const { RenderClient, SOCKETS } = require('../src/mgu_render_client.js');
const manifest = require('../package/manifest.json').proxies;
for (const gear of ['D','S','M']) for (const speedKmh of [0,1,60,119.5,205])
    assert.strictEqual(layout({stage:'D',program:gear,speedKmh}),'drive');
assert.strictEqual(layout({stage:'P',speedKmh:0}),'park');
for (const data of [{stage:'P',speedKmh:1},{stage:'D',speedKmh:5,gear:-1},{stage:'N',speedKmh:0},
    {stage:'R',speedKmh:2},{stage:'D'},{speedKmh:72},{stage:'D',speedKmh:NaN},{stage:'D',speedKmh:-1},{}])
    assert.strictEqual(layout(data),null);
const assets=require('path').join(__dirname,'../package/assets');
const list=require('../package/assets/themes.json').themes;
let last = drivePicture(assets, list, 0, 'christmas');
const orig = fs.readFileSync;
try {
    fs.readFileSync = () => {throw Error('read on Drive turn');};
    for (let i=1; i<=list.length; i++) {
        const next=drivePicture(assets,list,i%list.length,'christmas');
        assert.strictEqual(next.length,4*STRIP.w*STRIP.h);
        const change=difference(last,next,STRIP.w,STRIP.h);
        assert(change.data.length);
        if (!change.rects) change.data.copy(last);
        else {
            let off=0;
            for(const r of change.rects) {
                const len=4*r.w*r.h;
                change.data.copy(last,r.y*STRIP.w*4,off,off+len);
                off+=len;
            }
        }
        assert(last.equals(next),'partial row mismatch');
        last=next;
    }
} finally {fs.readFileSync=orig;}
const wheel = new Wheel();
const gpu = new RenderClient('picker-test');
const packets = [];
gpu._write = b => { packets.push([b.readUInt32LE(0), b.readUInt32LE(8)]); return true; };
gpu.ready = true;
let stamp = 0;
const exists = fs.existsSync, stat = fs.statSync;
const shared = '/run/mgu-renderd/renderd.sock';
function ready(endpoint, caps, count) {
    gpu.endpoint = endpoint;
    const msg = Buffer.alloc(count * 4);
    msg.writeUInt32LE(1, 0);
    msg.writeUInt32LE(1, 4);
    msg.writeUInt32LE(caps, 8);
    gpu._event(0x4d520101, msg);
}
try {
    const fields = manifest['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].attributes;
    assert.deepStrictEqual(fields, { statusSpecialFunctionButton: 's', statusRotarySteps: 's', statusRotaryPress: 's' });
    for (let i = 0; i < 17; i++) {
        const first = firstRow(i, 17);
        assert(first >= 0 && first <= 12 && first <= i && i - first < 5);
    }
    fs.existsSync = () => false;
    ready(shared, 67, 13);
    assert(!gpu.routeWheel(true));
    if (!process.env.MGU_RENDERD_SOCKET) assert.strictEqual(SOCKETS[0], shared, 'Prefer wheel renderer when both are running');
    for (const installed of ['/var/opt/mgu-renderd/mgu-renderd','/var/opt/idrive7-renderd/current/mgu-renderd']) {
        fs.existsSync = p => p === installed;
        ready(shared, 67, 13);
        assert(gpu.info.wheelRenderer && gpu.info.wheel && !gpu.info.fingers, 'missed ' + installed);
    }
    fs.statSync = p => {
        assert.strictEqual(p, '/run/mgu-renderd/wheelgate');
        return { mtime: new Date(stamp) };
    };
    // Store releases including a 13-word READY with multitouch bit 64.
    for (const fixture of [['/run/mgu-render/render.sock', 67, 13], [shared, 67, 27], [shared, 195, 13], [shared, 3, 13]]) {
        ready(fixture[0], fixture[1], fixture[2]);
        assert(!gpu.routeWheel(true));
        wheel.tick(gpu, 5000);
        assert(!wheel.active && !packets.length);
    }
    ready(shared, 67, 13);
    assert(gpu.info.wheel && !gpu.info.fingers);
    wheel.tick(gpu, 5000);
    assert(!wheel.active);
    assert.strictEqual(wheel.input('menu', 1, 5000), null);
    assert.strictEqual(wheel.input('menu', 0, 5010), null);
    stamp = 5210;
    wheel.tick(gpu, 5250);
    assert(wheel.active);
    assert.strictEqual(wheel.input('menu', 'TASTER_GEDRUECKT', 5260), 'menu');
    assert.strictEqual(wheel.input('menu', 1, 5270), null);
    assert.strictEqual(wheel.input('menu', 'KEINE_AKTION', 5280), null);
    assert.strictEqual(wheel.input('steps', {operationStepsKnurlSteeringWheel: 125}, 5290), -2);
    assert.strictEqual(wheel.input('steps', 128, 5300), 1);
    for (const raw of [0, 127, 255, null, 'SIGNAL_UNGUELTIG', {}, 127.5]) assert.strictEqual(wheel.input('steps', raw, 5320), null);
    assert.strictEqual(wheel.input('press', {operationPushButtonKnurlSteeringWheel:'RAENDELRAD_GEDRUECKT'}, 5350), 'press');
    assert.strictEqual(wheel.input('press', 3, 5360), null);
    assert.strictEqual(wheel.input('press', 1, 5370), null);
    wheel.tick(gpu, 5500);
    assert.strictEqual(wheel.input('menu', 1, 6000), null);
    wheel.tick(gpu, 6000);
    assert(!wheel.active && !wheel.gpu);
    assert.deepStrictEqual(packets[0],[0x4d520006, 1]);
    assert.deepStrictEqual(packets[packets.length-1],[0x4d520006, 0]);
    const count = packets.length;
    wheel.tick(gpu, 6200);
    assert.strictEqual(packets.length, count);
    ready(shared, 67, 13);
    stamp = 6350;
    wheel.tick(gpu, 6400);
    assert(wheel.active);
    wheel.tick(null, 6450);
    assert(!wheel.active);
    assert.deepStrictEqual(packets[packets.length-1],[0x4d520006, 0]);
} finally {
    fs.existsSync = exists;
    fs.statSync = stat;
}
console.log('OK: wheel event edges, list bounds, Store multitouch, renderer confirmation, release and reconnect');
