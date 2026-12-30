'use strict';
// Run on the car's Node 8 baseline. This exercises real decoded plates,
// applying only the transmitted patches to an independent receiver.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const EventEmitter = require('events');
const { Bar } = require('../src/bars.js');
const { decode } = require('../src/png.js');
const { ClusterTheme, aim } = require('../src/cluster.js');
const assets = path.join(__dirname, '../package/assets');
const list = require('../package/assets/themes.json').themes;
const reports = [];
const TOP = 65535;

class Receiver extends EventEmitter {
    constructor() {
        super();
        this.layers = [];
        this.last = 0;
        this.sent = 0;
        this.updates = 0;
    }
    image(info) {
        return this.layers.push(Object.assign({ data: Buffer.alloc(info.w * info.h * 4) }, info));
    }
    pixels(ref, rects, data) {
        const l = this.layers[ref - 1];
        if (!rects) return data.copy(l.data);
        assert(rects.length && rects.length <= 8);
        let off = 0;
        this.updates++;
        this.last = data.length;
        this.sent += data.length;
        for (const r of rects) {
            assert(r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= l.w && r.y + r.h <= l.h);
            for (let y = r.y; y < r.y + r.h; y++) {
                data.copy(l.data, (y * l.w + r.x) * 4, off, off + r.w * 4);
                off += r.w * 4;
            }
        }
        assert.strictEqual(off, data.length);
    }
    set(ref, state) {
        Object.assign(this.layers[ref - 1], state);
    }
    connect() {}
    close() {}
}

function checkBar(t, key, plate, read) {
    const scale = t[key],
        id = t.id + ' ' + key;
    const packed = read('bar_' + key + '.bin'),
        img = decode(read(plate.file));
    const bar = new Bar(packed, img, scale, t.id),
        w = img.width;
    const untouched = Buffer.from(img.data),
        receiver = new Receiver();
    const ref = receiver.image({ w, h: img.height });
    receiver.pixels(ref, null, untouched);
    const pixels = receiver.layers[0].data;
    const radial = !scale.digital || t.id === 'apex' || t.id === 'sunset';
    const pts = scale.points,
        start = pts[0],
        end = pts[pts.length - 1];
    const count = bar.index.length;
    assert(count && bar.ends[0] === 0 && bar.ends[TOP] === count);
    let last = 0;
    for (let q = 1; q <= TOP; q++) {
        assert(bar.ends[q] >= last);
        last = bar.ends[q];
    }
    let painted = 0;
    for (let i = 0; i < count; i++) {
        const index = bar.index[i],
            x = plate.x + (index % w),
            y = plate.y + ((index / w) | 0);
        const px = bar.base[i];
        assert(x < 855 || x >= 1065, id + ' intrudes into map');
        assert(y < 652, id + ' intrudes into information row');
        assert(px >>> 24 > 105 && px >>> 24 === bar.lit[i] >>> 24 && px >>> 24 === bar.cap[i] >>> 24);
        assert((px & 255) < 175 || ((px >>> 8) & 255) < 175 || ((px >>> 16) & 255) < 175, id + ' changed light type');
        if (bar.lit[i] !== px) painted++;
    }
    assert(painted > count * 0.98, id + ' hardly changed');
    const sweep = [
        0,
        0.002,
        0.07,
        0.32,
        0.35,
        0.47,
        0.75,
        0.875,
        0.94,
        0.998,
        1,
        1.1,
        0.54,
        0.49,
        0.05,
        0,
        0.3,
        NaN,
        0.45,
        -1,
        0.4,
        undefined
    ];
    for (const f of sweep) {
        const fraction = Number.isFinite(f) ? Math.min(1, Math.max(f, 0)) : 0;
        const v = scale.max * f;
        bar.update(receiver, ref, v);
        const updates = receiver.updates;
        bar.update(receiver, ref, v);
        assert.strictEqual(receiver.updates, updates, 'resent unchanged reading');
        assert.strictEqual(bar.q, Math.round(fraction * TOP));
        assert(pixels.equals(img.data), id + ' partial uploads are missing pixels');
        if (!fraction) {
            assert(pixels.equals(untouched) && !bar.count, id + ' retained a trail at zero');
            continue;
        }
        if (fraction === 1) assert.strictEqual(bar.count, count, id);
        assert(bar.count && bar.head < bar.count, id + ' no moving tip at ' + f);
        const angle = (aim(scale, fraction * scale.max).rotate * Math.PI) / 180;
        let distance = Infinity;
        for (let k = 0; k < count; k++) {
            const i = bar.index[k],
                expected = k >= bar.count ? bar.base[k] : k >= bar.head ? bar.cap[k] : bar.lit[k];
            if (bar.face[i] !== expected) throw Error(id + ' wrong shade at ' + k + ' for ' + f);
            if (k < bar.head || k >= bar.count) continue;
            const x = plate.x + (i % w) + 0.5,
                y = plate.y + ((i / w) | 0) + 0.5;
            // Distance to the actual needle ray, or the calibrated line on a tape.
            const dx = x - scale.pivot[0],
                dy = y - scale.pivot[1];
            const d = radial
                ? Math.abs(Math.cos(angle) * dy - Math.sin(angle) * dx)
                : Math.abs(
                      start[1] === end[1]
                          ? y - (start[2] + (end[2] - start[2]) * fraction)
                          : x - (start[1] + (end[1] - start[1]) * fraction)
                  );
            distance = Math.min(d, distance);
        }
        assert(distance < 2, id + ' leading edge missed needle by ' + distance.toFixed(2) + ' pixels at ' + f);
    }
    const jumps = [];
    bar.update(receiver, ref, scale.max * 0.1);
    for (let step = 1; step <= 80; step++) {
        receiver.last = 0;
        bar.update(receiver, ref, scale.max * (0.1 + step / 100));
        jumps.push(receiver.last);
    }
    const mean = jumps.reduce((a, b) => a + b, 0) / jumps.length;
    assert(mean < 55000, id + ' too much traffic: ' + mean);
    reports.push({ id, count, mean, peak: Math.max.apply(null, jumps) });
    if (t.id === 'christmas') {
        const mismatch = Buffer.from(packed);
        mismatch.writeUInt16LE(1, 4);
        assert.throws(() => new Bar(mismatch, img, scale, t.id), /do not match/);
        assert.throws(() => new Bar(packed.slice(0, 25), img, scale, t.id));
        const raw = zlib.inflateSync(packed.slice(24));
        raw.writeUInt16LE(w, 2);
        const invalid = Buffer.concat([packed.slice(0, 24), zlib.deflateSync(raw)]);
        assert.throws(() => new Bar(invalid, img, scale, t.id), /bad bar run/);
    }
}

function testLoss() {
    const warnings = [];
    const ct = new ClusterTheme(Receiver, {
        theme: 'christmas',
        assets,
        logger: {
            info() {},
            warn(msg) {
                warnings.push(msg);
            }
        }
    });
    const read = fs.readFileSync;
    try {
        fs.readFileSync = function (name) {
            if (/bar_speed\.bin$/.test(name)) throw Error('no asset');
            return read.apply(this, arguments);
        };
        ct.load();
    } finally {
        fs.readFileSync = read;
    }
    try {
        assert(!ct.bars.speed && ct.bars.rpm && warnings.length === 1);
        ct.start();
        ct.update({ speedKmh: 100, rpm: 4100, stage: 'D', gear: 4 });
        ct.show(true);
        assert(ct.shown && ct.bars.rpm.count && ct.readouts.speed.text === '62');
        ct.setGaugeMode('fill');
        assert(ct.cr.layers[ct.refs.needle_speed - 1].visible, 'missing bar should keep speed needle');
        assert(!ct.cr.layers[ct.refs.needle_rpm - 1].visible && ct.bars.rpm.count, 'intact RPM ignored fill only');
        ct.setGaugeMode('needle');
        assert.strictEqual(ct.bars.rpm.count, 0);
        ct.setGaugeMode('both');
        assert(ct.bars.rpm.count, 'did not restore live reading');
        ct.update({ speedKmh: 0, stage: 'P', rpm: NaN });
        ct.lastText = 0;
        ct._tick();
        assert.strictEqual(ct.bars.rpm.count, 0, 'RPM remained after loss of signal');
        assert.strictEqual(ct.glide.speed, 0);
        assert.strictEqual(ct.readouts.rpm.text, '');
        assert(!ct.cr.layers[ct.refs.needle_rpm - 1].visible);
        ct.show(false);
        ct.update({ speedKmh: 80, rpm: 2100 });
        ct.show(true);
        assert.strictEqual(ct.bars.rpm.q, Math.round((2100 / ct.theme.rpm.max) * TOP));
        assert(ct.cr.layers[ct.refs.plate2 - 1].data.equals(ct.bars.rpm.pixels));
    } finally {
        ct.stop();
    }
}

for (const th of list) {
    const read = (name) => fs.readFileSync(path.join(assets, th.id, name));
    const t = JSON.parse(read('theme.json').toString('utf8'));
    for (const key of ['speed', 'rpm']) checkBar(t, key, t.plates[key === 'speed' ? 0 : 1], read);
}
testLoss();
const mean = reports.reduce((s, r) => s + r.mean, 0) / reports.length;
const peak = Math.max.apply(
    null,
    reports.map((r) => r.peak)
);
console.log(
    'OK: ' +
        reports.length +
        ' gauges. Rise, fall, alignment, data loss, decals and dirty rectangles. ' +
        'One percent step: ' +
        (mean / 1024).toFixed(1) +
        ' KiB mean, ' +
        (peak / 1024).toFixed(1) +
        ' KiB peak.'
);
