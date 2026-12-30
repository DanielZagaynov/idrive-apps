'use strict';
const assert = require('assert');
const { Monitor, fields } = require('../src/monitor.js');
const proxies = require('../package/manifest.json').proxies;
const brakeSources = [
    ['de.bmw.chassis.VehicleStabilizationManagement', 'StabilizationManagement', 'brakeDsc'],
    ['de.bmw.infotainment.vehicle.A4A', 'statusA4AFDRControl', 'brakeA4A']
];
for (const [iface, field, key] of brakeSources) {
    const once = key === 'brakeA4A';
    assert.deepStrictEqual(proxies[iface], { instances: ['1'], attributes: { [field]: once ? 'rs' : 's' } });
    assert.deepStrictEqual(fields[iface][field], [key, 'statusBrakingDriver'].concat(once ? ['snapshot'] : []));
}
assert.deepStrictEqual(proxies['de.bmw.powertrain.AcceleratorPedal'].attributes, { AngleAcceleratorPedal: 's' });
let now = 10000;
const m = new Monitor(() => now);
const p = m.pedals;
const first = () => p.pages(m)[0];
const gas = (v) => {
    p.accept('gas', v);
    m.put('gas', v.actualValueAngleAcceleratorPedal);
};
const parked = { speed: 0, selection: 3, state: 5, engine: 0, rpm: 65535, parkBrake: 'NICHT_CODIERT' };
function load(changes) {
    m.reset();
    const values = Object.assign({}, parked, changes);
    for (const k of Object.keys(values)) m.put(k, values[k]);
}
assert.strictEqual(m.canInspectPedals(), false);
for (const conflict of [
    { speed: 1 },
    { speed: 65535 },
    { rpm: 1 },
    { selection: 'D' },
    { stage: 'R' },
    { state: 10 },
    { parkBrake: 1 },
    { engine: 1 },
    { engine: 2 },
    { engine: null }
]) {
    load(conflict);
    assert.strictEqual(m.canInspectPedals(), false);
}
load();
assert.strictEqual(m.canInspectPedals(), true);
assert.strictEqual(m.rows(null)[2], 'Live inputs hidden');
now += 2500;
assert.strictEqual(m.canInspectPedals(), false);
m.put('engine', 0);
assert.strictEqual(m.canInspectPedals(), false);
m.put('speed', 0);
assert.strictEqual(m.canInspectPedals(), true);
Object.assign(m.connections, { gas: 'no packets', brakeDsc: 'field missing', brakeA4A: 'subscribe error' });
assert.deepStrictEqual(first(), [
    'Gas actual: no packets',
    'Gas qualifier: -',
    'DSC brake: field missing',
    'A4A brake: subscribe error'
]);
gas({ actualValueAngleAcceleratorPedalVirtual: 64, aliveAngleAcceleratorPedal: 8, cRCAngleAcceleratorPedal: 3 });
assert.strictEqual(m.value('gas'), null);
assert.strictEqual(first()[0], 'Gas actual: invalid no member / 1 msg');
assert.strictEqual(p.pages(m)[1][1], 'Virtual gas raw: 64');
gas({ actualValueAngleAcceleratorPedal: 4095, qualifierActualValueAngleAcceleratorPedal: 'INVALID' });
assert.strictEqual(first()[0], 'Gas actual: invalid 4095 / 2 msgs');
assert.strictEqual(first()[1], 'Gas qualifier: INVALID');
assert.strictEqual(p.pages(m)[1][1], 'Virtual gas raw: no member');
gas({ actualValueAngleAcceleratorPedal: 0, qualifierActualValueAngleAcceleratorPedal: 0 });
assert.strictEqual(first()[0], 'Gas actual: 0 raw / 3 msgs');
assert.strictEqual(first()[1], 'Gas qualifier: 0');
assert.strictEqual(m.count('gas'), 1);
assert.strictEqual(m.samples.gas.rejected, 2);
p.accept('brakeDsc', { controlFunctionBrakeLight: true, statusBrakePedalSetup: 1 });
assert(first()[2].includes('no member'));
p.accept('brakeA4A', { statusBrakingDriver: false });
for (let i = 0; i < 1000; i++) p.accept('brakeDsc', { statusBrakingDriver: 0, counter: i });
const frozen = first();
assert.strictEqual(frozen[2], 'DSC brake: 0 / 0 changes / 1001 msgs');
assert.strictEqual(frozen[3], 'A4A brake: false / 0 changes / 1 msg');
p.accept('brakeDsc', { statusBrakingDriver: 1 });
assert.strictEqual(first()[2], 'DSC brake: 1 / 1 change / 1002 msgs');
assert.strictEqual(frozen[2], 'DSC brake: 0 / 0 changes / 1001 msgs');
assert.strictEqual(p.brakeA4A.changes, 0);
assert.strictEqual(m.value('parkBrake'), null);
assert.strictEqual(m.rows(null)[2], 'Live inputs hidden');
for (const value of [NaN, Infinity, {}, [], '\nhello', 'A'.repeat(1024), null]) {
    p.accept('brakeDsc', { statusBrakingDriver: value });
    assert(first()[2].includes('unreadable'));
}
p.accept('brakeDsc', { statusBrakingDriver: 'UNKNOWN' });
assert.strictEqual(p.brakeDsc.changes, 1);
assert.strictEqual(p.brakeDsc.packets, 1010);
now += 2500;
assert(first()[0].includes('old') && first()[2].includes('old') && first()[3].includes('old'));
m.clearCounts();
assert.strictEqual(p.gas, null);
assert.strictEqual(p.brakeA4A, null);
assert.strictEqual(p.brakeDsc, null);
assert.strictEqual(m.count('gas'), 0);
console.log(
    'Read-only brake sources, actual vs virtual gas, counters, missing data, stale snapshots and reset passed'
);
