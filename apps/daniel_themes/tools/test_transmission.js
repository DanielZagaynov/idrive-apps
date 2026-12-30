'use strict';
const assert = require('assert');
const { Car } = require('../src/car.js');
const { texts } = require('../src/cluster.js');
const manifest = require('../package/manifest.json');
const theme = { speed: { unit: 'mph' } };
const gearbox = 'de.bmw.infotainment.misc.MDrive';
const drive = 'de.bmw.infrastructure.VehicleInformation';
const car = new Car({}, { info() {}, warn(s) { throw new Error(s); } });
const mode = raw => car._value(gearbox, 'dataDisplayGearbox', { displayProgramGearbox: raw }, false);
const shift = (stage, gear) => car._value(drive, 'statusGearboxDrive',
    { statusActualStageDrive: stage, statusActualGearDrive: gear }, false);
const powertrain = raw => car._value(drive, 'DataPowerTrain2', { statusGearSelectionDrive: raw }, false);
const expect = label => assert.strictEqual(texts(theme, car.data()).gear, label);
assert.strictEqual(manifest.proxies[gearbox].attributes.dataDisplayGearbox, 's');

mode('S_MINUS_PROGRAMM');
expect('');
shift('D', 'G4');
expect('S4');
shift(4, 7);
expect('S5');
powertrain('_6');
expect('S6');
assert(car.fresh('program', car.at.program + 600000), 'Stable program expired between events');
mode('M_MINUS_PROGRAMM');
expect('M6');
powertrain(7);
expect('M3');
mode('D_MINUS_PROGRAMM');
expect('D3');
for (const raw of [1, '1', 'S']) { mode(raw); expect('S3'); }
for (const raw of [2, '2', 'M']) { mode(raw); expect('M3'); }
for (const raw of [0, '0', 'D', 255, null, 'SPORT', undefined]) { mode(1); mode(raw); expect('D3'); }
car._value(gearbox, 'dataDisplayGearbox', { actualValueModeDrivingExperience: 1, gear: 2 }, false);
expect('D3');
for (const stage of ['P', 'N', 'R']) {
    mode('S');
    shift(stage);
    expect(stage);
    assert(!car.fresh('program'));
    shift('D', 'G3');
    expect('D3');
}
shift('D', 'N_OR_P');
mode('S');
expect('S');
mode('M');
expect('M');
powertrain('NP');
expect('');
powertrain('P');
powertrain('NP');
expect('P');
mode('M');
expect('P');
powertrain('R');
expect('R');
powertrain('_1');
expect('D1');
car._put('speedKmh', 0);
mode('M');
car.at.program = car.at.speedKmh = Date.now() - Car.STALE_MS - 100;
car._put('speedKmh', 0);
expect('D1');
car.at.speedKmh -= Car.STALE_MS + 100;
mode(1);
car._put('speedKmh', 0);
expect('S1');
console.log('OK: independent D/S/M, both gear sources, P/R/N, invalid and absent mode, reconnect');
