'use strict';
// Component tests independent of HMI timing and the socket simulator.
const assert = require('assert');
const path = require('path');
const EventEmitter = require('events');
const { ClusterTheme, texts } = require('../src/cluster.js');
const { Car } = require('../src/car.js');
const { width } = require('../src/glyphs.js');
const assets = path.join(__dirname, '../package/assets');
const cat = require('../package/assets/themes.json').themes;
const logger = { info() {}, warn() {} };
class Fake extends EventEmitter {
    constructor() {
        super();
        this.layers = [];
    }
    image(p) {
        return this.layers.push(Object.assign({}, p));
    }
    set(ref, data) {
        Object.assign(this.layers[ref - 1], data);
    }
    drop(ref) { this.layers[ref - 1].visible = false; }
    pixels() {}
    connect() {}
    close() {}
}
function checkTheme(th) {
    const ct = new ClusterTheme(Fake, { assets, theme: th.id, logger });
    const t = ct.load();
    const alpha = (x, y) => {
        const p = ct.plates.find((q) => x >= q.x && x < q.x + q.img.width && y >= q.y && y < q.y + q.img.height);
        return !p ? 0 : p.img.data[((y - p.y) * p.img.width + x - p.x) * 4 + 3];
    };
    for (let y = 0; y < 720; y += 4) {
        for (let x = 855; x < 1065; x += 4) assert.strictEqual(alpha(x, y), 0, 'Map aperture');
    }
    for (let x = 215; x < 1705; x += 2) assert.strictEqual(alpha(x, 663), 0, 'BMW bottom row');
    for (const k of ['speed', 'rpm']) {
        const s = t[k];
        let sign;
        assert.strictEqual(s.points[0][0], 0);
        assert.strictEqual(s.points[s.points.length - 1][0], s.max);
        for (let i = 1; i < s.points.length; i++) {
            const a = s.points[i - 1],
                b = s.points[i],
                p = s.pivot;
            const delta = (a[1] - p[0]) * (b[2] - p[1]) - (a[2] - p[1]) * (b[1] - p[0]);
            assert(delta && (!sign || sign === Math.sign(delta)), k + ' scale reverses at ' + b[0]);
            sign = Math.sign(delta);
            assert(b[1] >= 0 && b[1] < 1920 && b[2] >= 0 && b[2] < 652, k + ' outside display');
            assert(alpha(Math.round(b[1]), Math.round(b[2])) >= 210, k + ' scale in map cutout at ' + b[0]);
        }
    }
    const probe = { speed: '188', gear: 'D8', range: '888', rpm: '8,888' };
    for (const k of Object.keys(probe)) {
        const r = ct.readouts[k];
        assert(width(r.font, probe[k]) <= r.w, k + ' clipped');
    }
    for (const mode of 'DSM') for (let n = 1; n <= 9; n++) {
        const r = ct.readouts.gear;
        assert(width(r.font, mode + n) <= r.w, mode + n + ' clipped');
    }
    ct.start();
    try {
        const signal = { speedKmh: 60 / 0.621371, gear: 5, stage: 'D', rpm: 2700, rangeKm: 420 };
        ct.update(signal);
        ct.show(true);
        assert.strictEqual(ct.readouts.speed.text, '60');
        assert.strictEqual(ct.readouts.rpm.text, '2,700');
        assert.strictEqual(ct.readouts.gear.text, 'D5');
        const gear = ct.readouts.gear, drivePixels = Buffer.from(gear.img);
        for (const program of ['S', 'M', 'D']) {
            const previous = Buffer.from(gear.img);
            ct.update(Object.assign({}, signal, { program }));
            ct.lastText = 0;
            ct._tick();
            assert.strictEqual(gear.text, program + '5');
            assert(!previous.equals(gear.img), program + ' did not redraw');
        }
        assert(drivePixels.equals(gear.img), 'Returning to drive left old pixels');
        assert.strictEqual(ct.readouts.range.text, '261');
        assert(!ct.showPicker(cat, 0, th.id), 'Park list visible while driving');
        assert(ct.showDrivePicker(cat, 0, th.id));
        const row=ct.cr.layers[ct.pickerRef-1];
        assert(row.y+row.h <= 652 && row.x >= 1100 && row.x+row.w < t.temp.x);
        for(const k of Object.keys(ct.readouts)) {
            const b=ct.readouts[k].def.box;
            assert(b[0]+b[2]<=row.x || b[0]>=row.x+row.w || b[1]+b[3]<=row.y || b[1]>=row.y+row.h, 'row overlaps '+k);
        }
        const bar = ct.bars.rpm;
        for(const i of bar.index) {
            const x=i%bar.width+t.plates[1].x, y=(i/bar.width|0)+t.plates[1].y;
            assert(x<row.x || x>=row.x+row.w || y<row.y || y>=row.y+row.h, 'row overlaps tachometer');
        }
        ct.closePicker();
        ct.update({stage:'P',speedKmh:0, rpm:780});
        assert(!ct.showDrivePicker(cat, 0, th.id));
        const normalCount = Object.keys(ct.refs).length;
        assert(ct.showPicker(cat, cat.indexOf(th), th.id));
        const menu = ct.pickerRef;
        assert(menu && ct.bars.rpm && ct.bars.speed && ct.refs.plate2 && ct.refs.plate && ct.refs.level_fuel && ct.refs.level_temp);
        assert(ct.showPicker(cat, (cat.indexOf(th)+1)%cat.length, th.id));
        assert.strictEqual(ct.pickerRef, menu, 'scroll allocated an extra menu layer');
        ct.cr.emit('refused', 'image', menu, 'memory');
        assert(!ct.pickerRef && !ct.blocked && ct.shown && ct.bars.rpm.count > 0);
        assert.strictEqual(Object.keys(ct.refs).length, normalCount);
        ct.update(signal);
        const fuel = ct.levels.fuel,
            temp = ct.levels.temp;
        assert.strictEqual(fuel.lit, 0);
        assert.strictEqual(temp.shown, '-1|');
        const set = (litres, oilC) => {
            ct.lastLevel = 0;
            ct.update(Object.assign({}, signal, { fuelL: litres, oilC }));
            ct._tick();
        };
        const pixels = fuel.band.idx.length;
        for (const v of [0, 0.25, 0.5, 0.75, 1, 0.5, 0]) {
            set(t.fuel.tankL * v, 50 + 100 * v);
            const expected = v === 0 ? 0 : fuel.band.val.reduce((a, p) => a + Number(p <= v), 0);
            assert.strictEqual(fuel.lit, expected, 'Fuel threshold');
            assert.strictEqual(temp.shown, Math.round(100 * v) + '|' + (v < 0.2 ? 'COLD' : v > 0.8 ? 'HOT' : 'TEMP'));
            if (v === 1) assert.strictEqual(fuel.lit, pixels);
            if (v === 0.5) assert(fuel.lit > 0 && fuel.lit < pixels);
        }
        assert(!fuel.img.some(Boolean), 'Empty fuel channel retained lit pixels');
        set(59, 125);
        const before = Buffer.from(temp.img);
        set(59, 45);
        assert(!before.equals(temp.img), 'Temperature pixels unchanged');
        ct.setGaugeMode('needle');
        for (const k of ['fuel', 'temp']) assert(ct.cr.layers[ct.refs['level_' + k] - 1].visible);
        ct.update({ speedKmh: 0 });
        ct.lastText = ct.lastLevel = 0;
        ct._tick();
        assert.strictEqual(ct.readouts.range.text, '---');
        assert.strictEqual(ct.readouts.rpm.text, '');
        if (!t.rpm.digital) assert(!ct.cr.layers[ct.refs.needle_rpm - 1].visible);
        assert(!ct.bars.speed.count && !ct.bars.rpm.count, 'Gauge fill remained on');
        assert.deepStrictEqual(Object.keys(ct.levels).sort(), ['fuel', 'temp']);
        let error;
        ct.on('failure', (msg) => {
            error = msg;
        });
        ct.cr.emit('refused', 'image', ct.refs.text_speed, 'memory');
        assert(ct.blocked && error && !ct.shown, 'Missing speed must hide overlay');
        ct.show(true);
        assert(!ct.cr.layers.some((l) => l.visible), 'A partial theme reappeared');
        ct.cr.emit('ready');
        ct.show(true);
        assert(ct.shown && !ct.blocked);
        ct.cr.emit('layer', ct.refs.level_fuel, 'error', 'memory');
        assert(ct.blocked && !ct.shown, 'Missing fuel layer must hide overlay');
        ct.show(false);
        assert(!ct.cr.layers.some((l) => l.visible));
        assert.strictEqual(texts(t, { stage: 'R', speedKmh: 0 }).gear, 'R');
    } finally {
        ct.stop();
    }
}
for (const t of cat) {
    try {
        checkTheme(t);
    } catch (e) {
        console.error('FAIL ' + t.id);
        throw e;
    }
}
const car = new Car({}, logger);
for (const key of ['speedKmh', 'rpm']) {
    car._put(key, 53);
    assert(car.fresh(key, car.at[key] + 2499));
    assert(!car.fresh(key, car.at[key] + 2501), 'Notification-only reading stayed fresh');
}
console.log('OK: ' + cat.length + ' instrument sets, scale paths, map, range, fuel sweep, temperature, stale signals');
