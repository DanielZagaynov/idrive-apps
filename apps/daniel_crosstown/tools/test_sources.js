'use strict';
const assert = require('assert');
const { PassThrough } = require('stream');
const { PedalSources } = require('../src/pedal_sources.js');
const { scan, Filter } = require('../src/pedals.js');
const { fields, Monitor } = require('../src/monitor.js');
const field = (name, ref, get) => ({
    fields: { [name]: { notifier: { id: 100 }, getter: get ? { id: 4 } : undefined, dataRef: ref } }
});
const interfaces = {
    'de.bmw.powertrain.AcceleratorPedal': field('AngleAcceleratorPedal', 'Gas', true),
    'de.bmw.chassis.VehicleStabilizationManagement': field('StabilizationManagement', 'DSC', false),
    'de.bmw.infotainment.vehicle.A4A': field('statusA4AFDRControl', 'A4A', true),
    ignored: field('StabilizationManagement', 'NotDSC', true)
};
const datatypes = {
    NotDSC: { members: [{ name: 'statusBrakingDriver', dataRef: 'Decoy' }] },
    Decoy: { values: { 7: 'WRONG' } },
    ExampleCodes: {
        type: 'enum',
        values: [
            { name: 'EXAMPLE_A', value: 7 },
            { name: 'EXAMPLE_B', value: '0x09' }
        ]
    },
    Gas: { members: [{ name: 'actualValueAngleAcceleratorPedal', dataRef: 'UInt16' }] },
    DSC: {
        members: [
            { name: 'other', dataRef: 'Decoy' },
            { name: 'statusBrakingDriver', dataRef: 'ExampleCodes' }
        ]
    },
    A4A: { members: [{ name: 'statusBrakingDriver', dataRef: 'UInt8' }] }
};
function simulate(db, size) {
    const sources = new PedalSources(fields);
    const text = JSON.stringify(db);
    let section;
    while ((section = sources.next())) {
        const reader = new Filter(section, sources);
        for (let i = 0; i < text.length && !reader.finished; i += size) reader.feed(text.slice(i, i + size));
        assert(reader.finished);
        assert(reader.records <= 3);
    }
    return sources;
}
for (const data of [
    { interfaces, datatypes },
    { datatypes, interfaces }
]) {
    for (const n of [1, 2, 5, 31, 251, 16384]) {
        const s = simulate(data, n);
        assert.deepStrictEqual(s.page({ value: 7 }), [
            'Gas: read + notify / UInt16',
            'DSC brake: notify only / ExampleCodes',
            'A4A brake: read + notify / UInt8',
            'DSC code 7: EXAMPLE_A'
        ]);
        assert.strictEqual(s.page({ value: 9 })[3], 'DSC code 9: EXAMPLE_B');
        assert(s.page({ value: 0 })[3].includes('no confirmed label'));
        assert(s.page(null)[3].includes('no numeric sample'));
    }
}
for (const [descriptor, expected] of [
    [{ values: { 7: 'EXAMPLE' } }, 'EXAMPLE'],
    [{ enumValues: { EXAMPLE: 7 } }, 'EXAMPLE'],
    [{ values: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'WRONG'] }, 'no confirmed label'],
    [
        {
            values: [
                { value: 7, name: 'ONE' },
                { value: 7, name: 'TWO' }
            ]
        },
        'no confirmed label'
    ],
    [{}, 'no confirmed label']
]) {
    const s = simulate({ interfaces, datatypes: Object.assign({}, datatypes, { ExampleCodes: descriptor }) }, 39);
    assert.strictEqual(s.page({ value: 7 })[3], 'DSC code 7: ' + expected);
}
assert(simulate({ interfaces: {} }, 17).page(null)[0].includes('field missing'));
const many = {};
for (let i = 0; i < 11000; i++)
    many['type' + i] = { members: [{ name: 'statusBrakingDriver', dataRef: 'Ignored' }] };
const large = simulate({ datatypes: Object.assign(many, datatypes), interfaces }, 16384);
assert.strictEqual(large.labels.size, 2);
assert.strictEqual(large.page({ value: 9 })[3], 'DSC code 9: EXAMPLE_B');
const emptyGetter = JSON.parse(JSON.stringify(interfaces));
emptyGetter['de.bmw.powertrain.AcceleratorPedal'].fields.AngleAcceleratorPedal.getter = { id: 0 };
assert(simulate({ interfaces: emptyGetter, datatypes }, 9).page(null)[0].includes('getter id 0'));
const simple = Object.assign({}, datatypes, {
    DSC: { members: [{ name: 'statusBrakingDriver', dataRef: 'UInt8' }] }
});
const plain = simulate({ interfaces, datatypes: simple }, 113);
assert.strictEqual(plain.pass, 3);
assert(plain.page({ value: 7 })[3].includes('no confirmed label'));
const monitor = new Monitor();
const p = monitor.pedals;
for (const v of [7, 7, 9, 9, 7]) p.accept('brakeDsc', { statusBrakingDriver: v });
assert.strictEqual(p.pages(monitor)[0][1], 'DSC recent: 7 > 9 > 7');
assert.strictEqual(p.brakeDsc.changes, 2);
monitor.put('gas', 0);
assert.strictEqual(p.pages(monitor)[1][3], 'DSC recent: 7 > 9 > 7');
for (let i = 0; i < 10000; i++) p.accept('brakeDsc', { statusBrakingDriver: i % 2 });
assert.deepStrictEqual(p.brakeDsc.recent, [0, 1, 0, 1, 0, 1]);
p.accept('brakeDsc', {});
assert.strictEqual(p.brakeDsc.recent.length, 0);
monitor.clearCounts();
assert.strictEqual(p.brakeDsc, null);
function open() {
    const stream = new PassThrough();
    stream.setEncoding('utf8');
    stream.end(JSON.stringify({ datatypes, interfaces }));
    return stream;
}
let ok = 0;
scan(
    new PedalSources(fields),
    (err, result) => {
        assert(!err);
        assert.strictEqual(result.labels.get(7), 'EXAMPLE_A');
        ok++;
    },
    open
);
scan(
    new PedalSources(fields),
    (err) => {
        assert.strictEqual(err, 'Catalog unavailable');
        ok++;
    },
    () => {
        throw Error('unavailable');
    }
);
const cancel = scan(new PedalSources(fields), () => assert.fail('cancelled'), open);
cancel();
process.on('exit', () => {
    assert.strictEqual(ok, 2);
    console.log(
        'Targeted field access, explicit DSC labels, ambiguous labels, chunk boundaries, cancellation and bounded status history passed'
    );
});
