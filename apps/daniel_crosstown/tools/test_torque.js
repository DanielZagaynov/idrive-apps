'use strict';
const assert = require('assert');
const { Reader, pages, candidate } = require('../src/torque');
const { Monitor } = require('../src/monitor');
const db = {
    unrelated: { stuff: { message: 'abc"{}[]\\def' } },
    interfaces: {
        'de.bmw.chassis.SteeringAngle': {
            fields: { ActualSteeringAngleDriver: { notifier: { id: 2 }, dataRef: 'DriverState' } }
        },
        'example.Powertrain': {
            fields: { torqueCrankshaft: { notifier: true }, wheelTorque: { notifier: true } }
        },
        'example.Steering': {
            fields: {
                targetSteeringTorque: { notifier: true },
                motorTorque: { notifier: true },
                steeringTorqueRequest: { getter: { id: 22 } },
                steeringTorqueCommand: { setter: { id: 3 } },
                steeringTorque: { getter: { id: 0 } },
                handMoment: { getter: { id: 9 } },
                steeringTorqueLimit: { notifier: true },
                driverTorque: { setter: { id: 12 } }
            },
            methods: { getSteeringTorque: {} }
        },
        'example.Drive': { fields: { angle: { notifier: true, dataRef: 'Other' } } }
    },
    datatypes: {
        DriverState: { extends: 'SteeringBase', members: [{ name: 'heading', dataRef: 'UInt16' }] },
        SteeringBase: {
            members: [
                { name: 'actualDriverTorque', dataRef: 'SInt16' },
                { name: 'self', dataRef: 'DriverState' }
            ]
        },
        Other: { members: [{ name: 'unrelated', dataRef: 'Torque' }] },
        Torque: { members: [{ name: 'engineTorque', dataRef: 'UInt16' }] }
    }
};
for (const pretty of [0, 2]) {
    const str = JSON.stringify(db, null, pretty);
    for (const size of [1, 2, 3, 7, 33, 200, 32768]) {
        const r = new Reader();
        for (let i = 0; i < str.length; i += size) r.feed(str.slice(i, i + size));
        const result = r.finish();
        assert.strictEqual(result.known, true);
        assert.deepStrictEqual(
            result.results.map((x) => x.member || x.field),
            ['actualDriverTorque', 'handMoment']
        );
        assert.strictEqual(pages(null, result).length, 2);
    }
}
const bad = new Reader();
bad.feed('{"interfaces":{');
assert.throws(() => bad.finish());
assert(pages('Access denied')[0][0].includes('Access denied'));
const empty = new Reader();
empty.feed('{"interfaces":{"example":{"fields":{}}}}');
assert(pages(null, empty.finish())[0][0].includes('No named'));
assert(candidate('example', 'AVL_STMOM_DV_ACT'));
assert(!candidate('Steering', 'TAR_STMOM_DV_ACT'));
assert(!candidate('Steering', 'actualValueSteeringAngleDriver'));
const m = new Monitor();
m.observeSteering('angle', { angle: 25, requestedSteeringTorque: 1, engineTorque: 50 });
assert.strictEqual(m.passivePage(), null);
m.observeSteering('alternate', { actualDriverTorque: -2 });
m.observeSteering('alternate', { actualDriverTorque: 3 });
assert(m.passivePage()[2].includes('span 5'));
m.clearCounts();
assert.strictEqual(m.passivePage(), null);
const large = new Reader();
large.feed('{"interfaces":{');
for (let i = 0; i < 1800; i++)
    large.feed((i ? ',' : '') + '"Example' + i + '":' + JSON.stringify(db.interfaces['example.Steering']));
large.feed('},"datatypes":{');
for (let i = 0; i < 6000; i++)
    large.feed((i ? ',' : '') + '"Record' + i + '":' + JSON.stringify(db.datatypes.DriverState));
large.feed('}}');
const result = large.finish();
assert.strictEqual(result.interfaces, 1800);
assert.strictEqual(result.results.length, 32);
console.log(
    'Torque lookup passed: 14 stream splits, fault paths, driver vs command names, passive samples, large schema.'
);
const { PassThrough } = require('stream');
const { readStream } = require('../src/torque');
const stream = new PassThrough();
stream.setEncoding('utf8');
let passed = 0;
readStream(stream, (error, data) => {
    assert.ifError(error);
    assert.strictEqual(data.results.length, 2);
    passed++;
});
stream.end(JSON.stringify(db));
const denied = new PassThrough();
readStream(denied, (error) => {
    assert.strictEqual(error, 'Access denied');
    passed++;
});
denied.emit('error', { code: 'EACCES' });
const stopped = new PassThrough();
const cancel = readStream(stopped, () => assert.fail('canceled lookup ran'));
cancel();
process.on('exit', () => assert.strictEqual(passed, 2));
