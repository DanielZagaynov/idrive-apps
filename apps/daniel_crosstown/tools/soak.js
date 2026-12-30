'use strict';
// Accelerated one-hour idle page plus high-rate inputs, with the vehicle disconnected.
const assert = require('assert');
const { Monitor } = require('../src/monitor.js');
const app = require('../mgu-app.json');
const fs = require('fs'),
    path = require('path');
app.modules.forEach((file) => {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    if (file === 'src/pedals.js') {
        assert(!code.includes('readFileSync') && !code.includes('new Index('));
        assert(/highWaterMark:\s*16384/.test(code));
    } else assert(!/createReadStream|someip-interfaces\.json|readFileSync/.test(code));
});
let t = 100000;
const m = new Monitor(() => t);
const gas = { actualValueAngleAcceleratorPedal: 0, qualifierActualValueAngleAcceleratorPedal: 1 },
    driver = { statusBrakingDriver: 0 };
const a = { actualValueSteeringAngleDriver: 65407 },
    b = { actualValueSteeringAngleDriver: 32767 };
let peak = 0;
const start = process.memoryUsage().rss;
let detail;
for (let i = 0; i < 720000; i++) {
    t += 5;
    if (i % 200 === 0) {
        m.put('state', 5);
        m.put('selection', 3);
        m.put('speed', 0);
        m.put('engine', 0);
        m.put('parkBrake', 'NICHT_CODIERT');
        m.put('rpm', 65535);
    }
    m.controls.accept('angle', a);
    m.controls.accept('alternate', b);
    m.pedals.accept('gas', gas);
    m.put('gas', gas.actualValueAngleAcceleratorPedal);
    m.pedals.accept('brakeDsc', driver);
    m.pedals.accept('brakeA4A', driver);
    if (i % 100 === 0) {
        m.controls.accept('roll', 127);
        m.controls.accept('menu', 0);
        m.controls.pages(m);
    }
    m.observeSteering('angle', a);
    m.put('angle', a.actualValueSteeringAngleDriver);
    m.observeSteering('alternate', b);
    m.put('alternate', b.actualValueSteeringAngleDriver);
    if (i % 60000 === 0) detail = Object.freeze(m.inputSnapshot());
    if (i % 100 === 0) {
        assert.strictEqual(m.pedals.pages(m).length, 2);
        assert.strictEqual(m.rows(detail).length, 4);
        assert.strictEqual(m.rows(null)[2], 'Live inputs hidden');
        assert.strictEqual(m.passivePage(), null);
        peak = Math.max(peak, process.memoryUsage().rss);
    }
}
for (const k of ['angle', 'alternate']) {
    assert.strictEqual(m.count(k), 720000);
    assert.strictEqual(m.samples[k].peak, 200);
    assert.strictEqual(m.samples[k].events.length, 500);
    assert.strictEqual(m.samples[k].high - m.samples[k].low, 0);
}
assert.strictEqual(m.samples.rpm.rejected, 3600);
assert.strictEqual(m.samples.parkBrake.rejected, 3600);
assert.strictEqual(m.pedals.brakeDsc.packets, 720000);
assert.strictEqual(m.pedals.brakeA4A.changes, 0);
assert.strictEqual(m.count('gas'), 720000);
m.reset();
assert.strictEqual(m.count('angle'), 0);
console.log(
    'One simulated hour, 1,440,000 steering and 2,160,000 pedal notifications, 7200 refreshes passed. Desktop RSS start/peak MiB:',
    (start / 1048576).toFixed(1),
    (peak / 1048576).toFixed(1)
);
