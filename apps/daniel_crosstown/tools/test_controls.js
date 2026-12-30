'use strict';
const assert = require('assert');
const { Monitor } = require('../src/monitor.js');
const { kind, wheel, wheelFields } = require('../src/controls.js');
const { inspect } = require('./controls_catalog.js');
const m = new Monitor();
const c = m.controls;
const access = require('../package/manifest.json').proxies[wheel];
assert.deepStrictEqual(Object.keys(access.attributes), Object.keys(wheelFields));
for (const k of Object.keys(wheelFields)) assert.strictEqual(access.attributes[k], 's');
assert(!access.methods);
for (const k of [
    'statusActualGearDrive',
    'statusContactHandBrake',
    'parkingBrake',
    'brakeLamp',
    'brakeTemperature',
    'brakePedalRequest',
    'statusGearSelectionDrive'
])
    assert.strictEqual(kind(k), null);
for (const v of [127, 128, 126, 129, 255, null, -1, undefined, '', '254.5']) c.accept('roll', v);
assert.strictEqual(c.up, 3);
assert.strictEqual(c.down, 1);
for (const v of [0, 1, 1, 3, 1, 0, 'RAENDELRAD_GEDRUECKT', 'INIT__S__KEINE_BETAETIGUNG']) c.accept('click', v);
assert.strictEqual(c.btn.click.presses, 2);
for (const v of ['SIGNAL_UNGUELTIG', 'KEINE_AKTION', 'TASTER_GEDRUECKT', 'TASTER_GEDRUECKT'])
    c.accept('menu', { operationPushButtonSpecialFunction: v }, 'operationPushButtonSpecialFunction');
assert.strictEqual(c.btn.menu.presses, 1);
for (let i = 0; i < 5; i++)
    c.accept('selection', {
        statusGearSelectionDrive: i,
        other: { shiftPaddleLeft: i % 2 },
        brakePedalStatus: i % 2
    });
const snap = c.pages(m);
assert.strictEqual(snap.length, 4);
assert(snap[0][2].includes('4 changes') && snap[0][3].includes('4 changes'));
m.clearCounts();
assert.strictEqual(c.pages(m).length, 2);
assert.strictEqual(c.up, 0);
assert.strictEqual(c.down, 0);
const found = inspect({
    interfaces: {
        test: {
            fields: { status: { notifier: { id: 1 }, dataRef: 'A' }, brakePedal: { setter: { id: 8 } } },
            events: { shiftPaddleDown: {} }
        }
    },
    datatypes: {
        A: { extends: 'B', members: [{ name: 'value', dataRef: 'A' }] },
        B: { members: [{ name: 'footBrake', dataRef: 'x' }] }
    }
});
assert.strictEqual(found.length, 2);
assert.strictEqual(found[0].member, 'footBrake');
assert.strictEqual(found[1].mode, 'broadcast');
console.log(
    'Wheel events, duplicate suppression, invalid data, passive candidates, read-only catalog and reset passed'
);
