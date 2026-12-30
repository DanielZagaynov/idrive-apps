'use strict';
// Exercise style changes on every real theme with the head unit's Node 8.
const assert = require('assert');
const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');
const { ClusterTheme } = require('../src/cluster.js');
const { MODES, savedMode, nextMode, MARKER } = require('../src/gauges.js');
const { decode } = require('../src/png.js');
const { samplePicture } = require('../src/gallery.js');
const assets = path.join(__dirname, '../package/assets');
const list = require('../package/assets/themes.json').themes;

class Panel extends EventEmitter {
    constructor() {
        super();
        this.layers = [null];
        this.writes = 0;
    }
    image(p) { return this.layers.push(Object.assign({}, p)) - 1; }
    set(ref, props) { Object.assign(this.layers[ref], props); this.writes++; }
    pixels(ref, rects, data) {
        if (!rects) this.layers[ref].image = Buffer.from(data);
        this.writes++;
    }
    connect() {}
    close() {}
}
assert.strictEqual(savedMode({}), 'both');
assert.strictEqual(savedMode({glow:false}), 'needle');
assert.strictEqual(savedMode({glow:true}), 'both');
assert.strictEqual(savedMode({gaugeMode:'fill',glow:false}), 'fill');
assert.strictEqual(savedMode({gaugeMode:'off'}), 'both');
assert.strictEqual(savedMode({gaugeMode:'toString',glow:false}), 'needle');
assert.deepStrictEqual(MODES.map(nextMode), ['fill','both','needle']);

function test(t) {
    const ct = new ClusterTheme(Panel, { theme:t.id, assets, logger:{ info(){}, warn(e){ throw Error(e); } } });
    const def = ct.load();
    ct.setGaugeMode('fill');
    ct.start();
    try {
        const data = {speedKmh:68 / 0.621371,rpm:3250,fuelL:40,oilC:99,rangeKm:430,stage:'D',program:'S',gear:4};
        const layer = name => ct.cr.layers[ct.refs[name]];
        ct.update(data);
        ct.show(true);
        const count = ct.cr.layers.length;
        const other = ['level_fuel','level_temp','text_rpm','text_gear','text_speed','text_range','plate','plate2'];
        const snapshot = () => [ct.levels.fuel.lit,ct.levels.temp.shown].concat(Object.keys(ct.readouts).map(k=>ct.readouts[k].text));
        const stable = snapshot();
        assert.strictEqual(ct.readouts.gear.text, 'S4');
        const sweep = ['fill','both','needle','fill','needle','both','fill'];
        const checks = (mode, rpmKnown) => {
            assert.strictEqual(ct.gaugeMode,mode);
            assert.strictEqual(ct.cr.layers.length,count);
            other.forEach(k=>assert(layer(k).visible, 'lost ' + k));
            for (const key of ['speed','rpm']) {
                const known = key !== 'rpm' || rpmKnown;
                const pointer = mode !== 'fill' && known;
                assert.strictEqual(layer('needle_'+key).visible, pointer, key+' pointer in '+mode);
                if (!def[key].digital) assert.strictEqual(layer('hub_'+key).visible, pointer);
                const expected = mode === 'needle' || !known ? 0 : Math.round(ct.glide[key] * 65535 / def[key].max);
                assert.strictEqual(ct.bars[key].q, expected, key + ' value in ' + mode);
                assert.strictEqual(ct.bars[key].count > 0, expected > 0);
            }
        };
        sweep.forEach(mode=>{
            ct.setGaugeMode(mode);
            checks(mode, true);
            assert.deepStrictEqual(snapshot(),stable,'other instruments changed');
            const before = ct.cr.writes;
            ct.setGaugeMode(mode);
            ct._tick();
            assert.strictEqual(ct.cr.writes,before,'duplicate updates for steady readings');
        });
        ct.setGaugeMode('invalid');
        checks('fill',true);
        // Changes while the speed gate has hidden the theme cannot show a layer.
        for (const mode of MODES) {
            ct.show(false);
            ct.setGaugeMode(mode);
            assert(!ct.cr.layers.some(l=>l && l.visible));
            ct.update({speedKmh:0,stage:'P'});
            ct.show(true);
            checks(mode,false);
            assert.strictEqual(ct.readouts.rpm.text,'');
            assert.strictEqual(ct.readouts.speed.text,'0');
            ct.update(data);
            ct.glide.at -= 4000;
            ct._tick();
            checks(mode,true);
            ct.update({speedKmh:0,rpm:NaN});
            ct._tick();
            checks(mode,false);
        }
        for (const key of ['speed','rpm']) {
            const s = def[key];
            if (!s.digital) continue;
            const l = layer('needle_'+key);
            assert(l.image.some((x,i) => (i % 4 === 3) && x > 200));
            // Every printed mark, including zero and the far endpoint.
            ct.setGaugeMode('needle');
            for (const p of s.points) {
                ct.update({speedKmh:key === 'speed' ? p[0]/0.621371 : 0,rpm:key === 'rpm' ? p[0] : 850});
                ct.glide.at -= 4000;
                ct._tick();
                assert(l.visible && Math.abs(l.x + MARKER.px - p[1]) <= .51 && Math.abs(l.y + MARKER.py - p[2]) <= .51,
                    'off scale at ' + key + ' ' + p[0]);
                assert(l.x >= 0 && l.x + l.w < 1920 && l.y >= 0 && l.y + l.h < 652);
            }
        }
        for (const native of [false, true]) {
            const frames = MODES.map(mode=>{
                const file = samplePicture(assets, t.id, mode, native, true);
                return (native ? decode(file) : file).data;
            });
            for (let i=0; i<3; i++) {
                const a=frames[i], b=frames[(i+1)%3];
                let left=0,right=0;
                for (let j=0;j<a.length;j+=4) {
                    if (a.readUInt32LE(j) === b.readUInt32LE(j)) continue;
                    const x = j/4 % (native ? 960 : 864);
                    if (native) assert(x >= 225 && x <= 735,'changed side preview');
                    if (x < (native ? 480 : 432)) left++; else right++;
                }
                assert(left > 5 && right > 5, 'missing change on one side of ' + MODES[i] + ' preview');
            }
        }
    } finally { ct.stop(); }
}
for (const t of list) {
    try { test(t); } catch (e) { console.error(t.id); throw e; }
}
// Damaged optional preview data must not prevent the gallery from opening.
const normal = samplePicture(assets,'christmas','both',false);
const original = fs.readFileSync;
try {
    fs.readFileSync = function(name) {
        if (/modes\.bin$/.test(name)) return Buffer.from('short');
        return original.apply(this,arguments);
    };
    assert(samplePicture(assets,'christmas','fill',false).data.equals(normal.data));
} finally { fs.readFileSync = original; }
console.log('OK: ' + list.length + ' themes x 3 styles, live changes, hidden/reopen, stale RPM, digital marks and 102 previews');
