'use strict';
const assert = require('assert');
const { Matches, Filter, group, lookup } = require('../src/pedals');
const db = {
    interfaces: {
        'de.bmw.powertrain.AcceleratorPedal': {
            fields: { AngleAcceleratorPedal: { notifier: { id: 2 }, dataRef: 'Gas' } }
        },
        'demo.brakes': {
            fields: {
                mixed: { getter: { id: 2 }, dataRef: 'Status' },
                parkingBrake: { notifier: true },
                brakePedalRequest: { notifier: true },
                brakePedal: { setter: { id: 2 } }
            },
            events: { brakeLight: { id: 3 } }
        },
        unrelated: { fields: { ignored: { dataRef: 'Other', notifier: true } } }
    },
    datatypes: {
        Gas: { members: [{ name: 'actualValueAngleAcceleratorPedal' }] },
        Status: { members: [{ name: 'actualBrakePedalTravel' }] },
        Other: { name: 'abc"{}[]', members: [{ name: 'statusHandBrake' }] }
    }
};
function check(data, n) {
    const results = new Matches();
    for (const section of ['datatypes', 'interfaces']) {
        const r = new Filter(section, results);
        for (let i = 0; i < data.length && !r.finished; i += n) r.feed(data.slice(i, i + n));
        assert(r.finished);
    }
    const p = results.pages();
    assert.strictEqual(p.length, 4);
    assert.strictEqual(p[1][3], 'actualBrakePedalTravel');
    assert.strictEqual(p[2][3], 'actualValueAngleAcceleratorPedal');
    assert.strictEqual(p[3][0], 'Brake proxy / event');
    assert(results.known);
}
for (const n of [1, 2, 3, 5, 63, 127, 16384])
    for (const d of [db, { datatypes: db.datatypes, interfaces: db.interfaces }])
        check(JSON.stringify(d, null, 2), n);
for (const x of [
    'handBrake',
    'parkBrake',
    'parkingBrake',
    'brakePedalRequest',
    'targetBrakePedal',
    'brakeTemperature',
    'brakeWear'
])
    assert.strictEqual(group(x), -1);
assert.strictEqual(group('brakePedalPressed'), 0);
assert.strictEqual(group('brakePressure'), 2);
const { PassThrough } = require('stream');
function source() {
    const s = new PassThrough();
    s.setEncoding('utf8');
    s.end(JSON.stringify(db));
    return s;
}
let ok = 0;
lookup((p) => {
    assert.strictEqual(p.length, 4);
    ok++;
}, source);
const cancel = lookup(() => assert.fail('cancelled search'), source);
cancel();
const missing = new PassThrough();
lookup(
    (p) => {
        assert.strictEqual(p[0][1], 'Catalog unavailable');
        ok++;
    },
    () => missing
);
missing.emit('error', Error('denied'));
process.on('exit', () => assert.strictEqual(ok, 2));
const base = process.memoryUsage().rss;
let peak = base;
const results = new Matches();
for (const section of ['datatypes', 'interfaces']) {
    const r = new Filter(section, results);
    r.feed('{"' + section + '":{');
    const record =
        section === 'interfaces'
            ? { fields: { one: { notifier: true }, two: { notifier: true }, three: { notifier: true } } }
            : {
                  type: 'struct',
                  members: Array.from({ length: 6 }, (_, k) => ({
                      name: 'actualSyntheticSignal' + k,
                      dataRef: 'uint16'
                  }))
              };
    const payload = JSON.stringify(record);
    for (let i = 0; i < (section === 'interfaces' ? 689 : 11000); i++) {
        r.feed((i ? ',' : '') + '"sample' + i + '":' + payload);
        if (i % 100 === 0) peak = Math.max(peak, process.memoryUsage().rss);
    }
    r.feed('}}');
    assert(r.finished);
}
assert.strictEqual(results.types.size, 0);
assert.strictEqual(results.fields, 2067);
console.log(
    'Pedal search passed: split tokens, reordered sections, cancellation, filtering, 11000 types / 689 interfaces; desktop RSS start and sampled peak MiB',
    (base / 1048576).toFixed(1),
    (peak / 1048576).toFixed(1)
);
