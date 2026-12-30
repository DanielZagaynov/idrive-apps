'use strict';
const assert = require('assert');
const { Monitor, Observer, fields, decode } = require('../src/monitor');
const manifest = require('../package/manifest.json');
const pkg = require('../package/package.json');
const catalog = require('../../../mgu-repo.json');
const entry = catalog.components.filter((c) => c.id === pkg.name);
assert.strictEqual(entry.length, 1);
assert.deepStrictEqual(entry[0].mguHmi, ['ID7']);
assert.strictEqual(entry[0].path, 'apps/' + pkg.name);
Object.keys(fields).forEach((iface) => {
    const p = manifest.proxies[iface];
    assert.deepStrictEqual(Object.keys(p.attributes).sort(), Object.keys(fields[iface]).sort());
    Object.keys(fields[iface]).forEach((k) =>
        assert.strictEqual(p.attributes[k], fields[iface][k][2] ? 'rs' : 's')
    );
    assert(!p.methods);
});
let now = 10000;
const m = new Monitor(() => now);
const ready = {
    engine: 'MOTOR_AUS',
    stage: 'P',
    selection: 3,
    state: 5,
    parkBrake: 2,
    speed: 0,
    rpm: 0,
    angle: 0xcd7f,
    gas: 123
};
function load(extra) {
    m.reset();
    const data = Object.assign({}, ready, extra);
    Object.keys(data).forEach((k) => m.put(k, data[k]));
}
const hidden = () => assert.strictEqual(m.rows(false)[2], 'Live inputs hidden');
hidden();
load();
assert(m.rows(false)[2].includes('-50 raw'));
for (const k of ['stage', 'selection', 'state', 'parkBrake', 'speed', 'rpm']) {
    for (const invalid of [null, undefined, false, {}, Infinity, NaN, 65535, -1, 0.5]) {
        load({ [k]: invalid });
        hidden();
    }
}
for (const change of [
    { rpm: 1 },
    { speed: 1 },
    { stage: 'D' },
    { selection: 'R' },
    { selection: 'NP' },
    { stage: 3 },
    { state: 7 },
    { state: 8 },
    { state: 10 },
    { state: 12 },
    { parkBrake: 1 }
]) {
    load(change);
    hidden();
}
load();
now += 2499;
assert(m.rows(false)[3].includes('stale') === false);
now++;
hidden();
assert(m.snapshot()[0].includes('old'));
const snap = m.snapshot();
assert.deepStrictEqual(m.rows(snap), snap);
m.put('speed', 1);
assert.strictEqual(m.rows(snap)[2], 'Live inputs hidden');
load({ selection: 'D' });
assert.strictEqual(m.rows(snap)[2], 'Live inputs hidden');
load({ state: 10 });
assert.strictEqual(m.rows(snap)[2], 'Live inputs hidden');
load();
now--;
hidden();
load();
m.put('gas', 4001);
assert(m.rows(false)[3].includes('invalid'));
assert.strictEqual(decode('angle', 0xf97f), -6);
assert.strictEqual(decode('angle', 32767), null);
assert.strictEqual(decode('gas', 4000), 4000);
load({ angle: null, alternate: 32772 });
assert(m.rows(false)[2].includes('5 raw'));
m.clearCounts();
assert.strictEqual(m.count('alternate'), 0);
for (let i = 0; i < 25; i++) {
    now += 50;
    m.put('gas', i);
}
assert.strictEqual(m.samples.gas.peak, 20);
m.reset();
m.put('rpm', 65535);
m.put('parkBrake', undefined);
for (let i = 0; i < 1000; i++) m.put('angle', 0xf97f);
assert.strictEqual(m.inputSnapshot()[0], 'Wheel A: 1000 valid / span 0');
m.put('angle', 0x0380);
m.put('alternate', 32769);
assert.strictEqual(m.inputSnapshot()[0], 'Wheel A: 1001 valid / span 10');
assert.strictEqual(m.inputSnapshot()[1], 'Wheel B: 1 valid / span 0');
assert(m.inputSnapshot()[3].includes('no member'));
m.put('gas', 65535);
assert(m.inputSnapshot()[2].includes('invalid 65535'));
m.put('gas', 0);
assert(m.inputSnapshot()[2].includes('1 valid / span 0 / 1 bad'));
const frozen = Object.freeze(m.inputSnapshot());
for (let i = 0; i < 500; i++) m.rows(frozen).push('button');
assert.strictEqual(frozen.length, 4);
load({ engine: 'MOTOR_LAEUFT' });
hidden();
load({ engine: null });
hidden();
load({ engine: 1 });
hidden();
assert.strictEqual(decode('alternate', 32767), 0);
assert.strictEqual(decode('angle', 0xff7f), 0);
assert.strictEqual(decode('alternate', 65535), null);
assert.strictEqual(decode('angle', 65535), null);
const settle = () => new Promise((r) => setImmediate(r));
async function race() {
    let resolve, send;
    const sdk = {
        buildTypedProxy(name) {
            if (!name.endsWith('.Vehicle2')) throw Error('Unavailable');
            return {
                init() {},
                waitUntilAvailable() {},
                statusCarSpeed2: {
                    subscribe(cb) {
                        send = cb;
                    },
                    getValue() {
                        return new Promise((r) => {
                            resolve = r;
                        });
                    }
                }
            };
        }
    };
    m.reset();
    const o = new Observer(sdk, m);
    try {
        o.open();
        await settle();
        send({ speedVehicleCentreOfGravity: 64 });
        resolve({ speedVehicleCentreOfGravity: 0 });
        await settle();
        assert.strictEqual(m.value('speed'), 64);
        o.poll();
        await settle();
        o.close();
        o.open();
        resolve({ speedVehicleCentreOfGravity: 0 });
        await settle();
        assert.strictEqual(m.value('speed'), null);
        o.close();
        send({ speedVehicleCentreOfGravity: 0 });
        assert.strictEqual(m.value('speed'), null);
    } finally {
        o.close();
    }
}
race()
    .then(() =>
        console.log('Manifest, decoding, freshness, conflicts, event rate, delayed reads and lifecycle passed')
    )
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    });
