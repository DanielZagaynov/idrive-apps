'use strict';
/**
 * car.js - speed, engine rpm, gear, fuel in the tank and range from the car's SOME/IP fields, scaled
 * as BMW scales them (the same fields and factors as idrive7-apps'
 * kit/runtime/car.js), with how fresh each one is.
 *
 *   const car = new Car(someipBuilders, logger);
 *   car.on('change', () => car.data());   // { speedKmh, rpm, gear, stage, program, fuelL, rangeKm, oilC, coolantC }
 *   car.fresh('speedKmh')                 // read within STALE_MS
 *   car.start(); ... car.stop();
 *
 * Fields notify only on change, so a car standing still sends nothing new.
 * The fields are therefore also read once a second (POLL_MS): a value is
 * fresh while a read or a notification came within STALE_MS. Where a field
 * has no getter (every read fails), its notifications alone count, and a
 * value seen once stays fresh for gear. Speed and rpm always expire.
 *
 * The gear fields have no getter on the car (iDrive 7 interface database):
 * package/manifest.json asks for them with "s", notifications only.
 * Interfaces and fields must be in package/manifest.json (tools/check.js
 * checks that).
 */
const EventEmitter = require('events');

const STALE_MS = 2500;
const POLL_MS = 1000;

/* raw * factor + offset; raw === invalid (or >= invalidFrom) is no value */
const SCALE = {
    speed: { factor: 0.015625, offset: 0, invalid: 65535 },
    rpm: { factor: 0.25, offset: 0, invalid: 65535 }
};
/* A hybrid's stopped engine leaves its run-down value as the signal; below this it is stopped. */
const ENGINE_STOPPED_RPM = 400;

/* statusActualGearDrive: names or wire numbers (G1 = 3 ... G10 = 12, R = 1, N_OR_P = 2) */
const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
const gearOf = (x) => (typeof x === 'number' ? (x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined) : GEARS[x]);
/* statusActualStageDrive: P = 1, R = 2, N = 3, D = 4 */
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
/* MDrive.dataDisplayGearbox is the transmission program. The separate
 * driving experience switch (e.g. SPORT) says nothing about D vs S. */
function programOf(raw) {
    switch (raw) {
    case 0: case '0': case 'D': case 'D_MINUS_PROGRAMM': return 'D';
    case 1: case '1': case 'S': case 'S_MINUS_PROGRAMM': return 'S';
    case 2: case '2': case 'M': case 'M_MINUS_PROGRAMM': return 'M';
    default: return undefined;
    }
}
/* DataPowerTrain2.statusGearSelectionDrive: N = 1, R = 2, P = 3, NP = 4, _1 = 5 ... _9 = 13 */
function selectionOf(x) {
    const n = typeof x === 'number' ? x : ({ N: 1, R: 2, P: 3, NP: 4 })[x] || (/^_\d$/.test(String(x)) ? 4 + Number(String(x).slice(1)) : undefined);
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (n === 4) return { stage: undefined, gear: 0 };
    if (n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return undefined;
}

function scaled(kind, raw) {
    const c = SCALE[kind];
    if (typeof raw !== 'number' || raw < 0 || raw >= c.invalid) return null;
    return raw * c.factor + c.offset;
}

const VEHICLE2 = 'de.bmw.infotainment.vehicle.Vehicle2';
const CDS = 'de.bmw.infotainment.vehicle.CDS';
const VEHICLE_INFO = 'de.bmw.infrastructure.VehicleInformation';
const MDRIVE = 'de.bmw.infotainment.misc.MDrive';
const WHEEL = 'de.bmw.infotainment.controlelements.SteeringWheelPushButton';
const KOMBI = 'de.bmw.infotainment.KombiIF';

/* Engine temperatures: raw - 48 deg C, 255 none (as idrive7-apps' live_data). */
const temp = (raw) => (typeof raw === 'number' && raw !== 255 && raw >= 0 ? raw - 48 : null);

/* interface -> field -> (car, value) */
const FIELDS = {
    [VEHICLE2]: {
        statusCarSpeed2: (car, v) => car._put('speedKmh', scaled('speed', v && v.speedVehicleCentreOfGravity))
    },
    [CDS]: {
        statusEngineSpeed2: (car, v) => {
            const r = scaled('rpm', v && v.actualValueRPMEngineCrankshaft);
            car._put('rpm', r !== null && r < ENGINE_STOPPED_RPM ? 0 : r);
        },
        statusEngineTemperature: (car, v) => {
            car._put('oilC', temp(v && v.temperatureEngineOilDrive));
            car._put('coolantC', temp(v && v.temperatureEngineDrive));
        }
    },
    /* the cluster's own fuel figures (as idrive7-apps' live_data): litres
     * in the tank (255: none) and range in km (4095: none) */
    [KOMBI]: {
        statusRangeTankStatus: (car, v) => {
            const l = v && v.fluidLevelFuelTank, r = v && v.range;
            if (typeof l === 'number' && l >= 0 && l < 255) car._put('fuelL', l);
            if (typeof r === 'number' && r >= 0 && r < 4095) car._put('rangeKm', r);
        }
    },
    [WHEEL]: {
        statusSpecialFunctionButton: (car, v) => car.emit('wheel', 'menu', v),
        statusRotarySteps: (car, v) => car.emit('wheel', 'steps', v),
        statusRotaryPress: (car, v) => car.emit('wheel', 'press', v)
    },
    [MDRIVE]: {
        dataDisplayGearbox: (car, v) => {
            const program = programOf(v && v.displayProgramGearbox);
            if (program === undefined) car._forget('program');
            else car._put('program', program);
        }
    },
    [VEHICLE_INFO]: {
        statusGearboxDrive: (car, v) => {
            const s = STAGES[v && v.statusActualStageDrive], g = gearOf(v && v.statusActualGearDrive);
            car._transmission(s, g);
        },
        DataPowerTrain2: (car, v) => {
            const sel = selectionOf(v && v.statusGearSelectionDrive);
            if (!sel) return;
            // NP cannot distinguish neutral from park. Keep an explicit
            // P or N, but never carry a previous forward program into NP.
            if (!sel.stage) {
                car._forget('program');
                if (car.values.stage !== 'P' && car.values.stage !== 'N') car._forget('stage');
            }
            car._transmission(sel.stage, sel.gear);
        }
    }
};

class Car extends EventEmitter {
    constructor(someipBuilders, logger, opts) {
        super();
        this.sb = someipBuilders;
        this.log = logger;
        this.opts = opts || {};
        this.values = {};
        this.at = {};                 // key -> last time it came (ms)
        this.readable = {};           // key -> a getter has answered at least once
        this.proxies = [];
        this.timer = null;
        this.stopped = false;
        this.wheelReady = false;
        this.loggedRaw = {};
    }

    start() {
        Object.keys(FIELDS).forEach((iface) => this._watch(iface));
        this.timer = setInterval(() => this._poll(), this.opts.pollMs || POLL_MS);
    }

    stop() {
        this.stopped = true;
        this.wheelReady = false;
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.proxies.forEach((p) => { try { if (p.proxy.shutdown) p.proxy.shutdown(); } catch (e) { /* going anyway */ } });
        this.proxies = [];
    }

    data() {
        const v = this.values;
        return { speedKmh: v.speedKmh, rpm: v.rpm, gear: v.gear, stage: v.stage, program: v.program, fuelL: v.fuelL, rangeKm: v.rangeKm, oilC: v.oilC, coolantC: v.coolantC };
    }

    /* Speed and RPM time out even on a notification-only interface.
     * A gear selection can remain constant without any further events. */
    fresh(key, now) {
        const t = this.at[key];
        if (t === undefined) return false;
        if (key !== 'speedKmh' && key !== 'rpm' && !this.readable[key]) return true;
        return (now === undefined ? Date.now() : now) - t <= STALE_MS;
    }

    _watch(iface) {
        const fields = FIELDS[iface];
        let proxy;
        Promise.resolve()
            .then(() => this.sb.buildTypedProxy(iface, '1'))
            .then((p) => { proxy = p; return p.init(); })
            .then(() => proxy.waitUntilAvailable())
            .then(() => {
                if (this.stopped) return undefined;
                this.proxies.push({ iface, proxy });
                this.log.info(`car: ${iface.split('.').pop()} available`);
                return Promise.all(Object.keys(fields).map((f) => {
                    const attr = proxy[f];
                    if (!attr || typeof attr.subscribe !== 'function') {
                        this.log.warn(`car: ${iface.split('.').pop()}.${f} missing from the typed proxy (manifest.json?)`);
                        return undefined;
                    }
                    return Promise.resolve(attr.subscribe((v) => this._value(iface, f, v, false)))
                        .then(() => iface === WHEEL ? true : this._read(iface, proxy, f))
                        .catch((e) => this.log.warn(`car: subscribe ${f}: ${e && e.message}`));
                })).then(result => {
                    if (iface === WHEEL && !this.stopped) this.wheelReady = result.every(ok => ok === true);
                });
            })
            .catch((e) => this.log.warn(`car: ${iface} unavailable: ${e && e.message}`));
    }

    _read(iface, proxy, f) {
        if (iface === MDRIVE || iface === VEHICLE_INFO || iface === WHEEL) return Promise.resolve();
        const attr = proxy[f];
        if (!attr || typeof attr.getValue !== 'function') return Promise.resolve();
        return Promise.resolve(attr.getValue())
            .then((v) => this._value(iface, f, v, true))
            .catch(() => { /* no getter, or the car is gone: freshness tells */ });
    }

    _poll() {
        this.proxies.forEach((p) => Object.keys(FIELDS[p.iface]).forEach((f) => this._read(p.iface, p.proxy, f)));
    }

    _value(iface, field, v, fromRead) {
        if (this.stopped) return;
        if (iface !== WHEEL && !this.loggedRaw[field]) {   // what a car sends, once each, for the log
            this.loggedRaw[field] = true;
            let s;
            try { s = JSON.stringify(v); } catch (e) { s = String(v); }
            this.log.info(`car: first ${field}: ${s && s.length > 200 ? s.slice(0, 200) + '...' : s}`);
        }
        this._fromRead = fromRead;
        try { FIELDS[iface][field](this, v); } catch (e) { this.log.warn(`car: ${field}: ${e && e.message}`); }
        this._fromRead = false;
    }

    _transmission(stage, gear) {
        // Both gear sources report D for all forward programs. Only an
        // exit from drive cancels S/M without a new program notification.
        if (stage === 'P' || stage === 'N' || stage === 'R' || gear === -1) {
            this._forget('program');
            if (!stage) stage = 'R';
            gear = stage === 'R' ? -1 : 0;
        }
        this._put('stage', stage);
        this._put('gear', gear);
    }

    _forget(key) {
        if (this.at[key] === undefined) return;
        delete this.values[key];
        delete this.at[key];
        delete this.readable[key];
        this.emit('change', key, undefined);
    }

    _put(key, value) {
        if (value === null || value === undefined || (typeof value === 'number' && !isFinite(value))) return;
        // A program may stay unchanged for the whole drive. Drop it after
        // a lost feed unless a new program arrived during reconnection.
        if (key === 'speedKmh' && this.at.speedKmh !== undefined && !this.fresh('speedKmh') &&
            this.at.program <= this.at.speedKmh) this._forget('program');
        const changed = this.values[key] !== value;
        this.values[key] = value;
        this.at[key] = Date.now();
        if (this._fromRead) this.readable[key] = true;
        if (changed) this.emit('change', key, value);
    }
}

Car.STALE_MS = STALE_MS;
Car.FIELDS = FIELDS;
Car.selectionOf = selectionOf;
Car.gearOf = gearOf;
module.exports = { Car };
