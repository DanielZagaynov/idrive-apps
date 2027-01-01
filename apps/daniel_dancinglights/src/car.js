'use strict';
/**
 * car.js - rpm, speed, the accelerator and the car's state, from its SOME/IP
 * fields through the oap-sdk. Every interface and field is in
 * package/manifest.json (tools/check.js checks that).
 *
 *   car.on('rpm' | 'kmh' | 'pedal' | 'state', value)
 */
const EventEmitter = require('events');
const POLL_MS = 1000;        // fields notify on change only: rpm and speed are read as well

/* The car's state: 1-3 left and locked, 5 someone inside, 7 ignition, 8 starting, 10 ready to drive, 12 stopping. */
const STATES = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const number = (x, below) => (typeof x === 'number' && x >= 0 && x < below ? x : undefined);
const times = (x, f) => (x === undefined ? undefined : x * f);
function state(v) {
    const x = v && v.statusConditionVehicle, n = typeof x === 'number' ? x : STATES[x];
    return n >= 1 && n <= 12 ? n : undefined;
}

const FIELDS = {
    'de.bmw.infotainment.vehicle.CDS': { statusEngineSpeed2: ['rpm', (v) => {
        const r = times(number(v && v.actualValueRPMEngineCrankshaft, 65535), 0.25);
        return r !== undefined && r < 400 ? 0 : r;          // a stopped engine leaves its run-down value
    }, true] },
    'de.bmw.infotainment.vehicle.Vehicle2': { statusCarSpeed2: ['kmh', (v) => times(number(v && v.speedVehicleCentreOfGravity, 65535), 0.015625), true] },
    'de.bmw.powertrain.AcceleratorPedal': { AngleAcceleratorPedal: ['pedal', (v) => number(v && v.actualValueAngleAcceleratorPedal, 65535)] },
    'de.bmw.infrastructure.VehicleCondition': { VehicleCondition: ['state', state], vehicleConditionNoCrc: ['state', state] }
};

class Car extends EventEmitter {
    constructor(builders, logger) {
        super();
        this.sb = builders; this.log = logger; this.proxies = []; this.seen = {}; this.stopped = false;
    }

    start() {
        Object.keys(FIELDS).forEach((iface) => this._watch(iface));
        this.timer = setInterval(() => this.proxies.forEach((p) => this._read(p)), POLL_MS);
    }

    stop() {
        this.stopped = true;
        clearInterval(this.timer);
        this.proxies.forEach((p) => { try { if (p.proxy.shutdown) p.proxy.shutdown(); } catch (e) { /* going anyway */ } });
    }

    _watch(iface) {
        const short = iface.split('.').pop();
        let proxy;
        Promise.resolve().then(() => this.sb.buildTypedProxy(iface, '1'))
            .then((p) => { proxy = p; return p.init(); })
            .then(() => proxy.waitUntilAvailable())
            .then(() => {
                if (this.stopped) return undefined;
                const entry = { iface, proxy };
                this.proxies.push(entry);
                return Promise.all(Object.keys(FIELDS[iface]).map((f) => {
                    if (!proxy[f] || typeof proxy[f].subscribe !== 'function') { this.log.warn(`car: no ${short}.${f}`); return undefined; }
                    return Promise.resolve(proxy[f].subscribe((v) => this._value(iface, f, v)))
                        .catch((e) => this.log.warn(`car: subscribe ${f}: ${e && e.message}`));
                })).then(() => this._read(entry));
            })
            .catch((e) => this.log.warn(`car: ${short} unavailable: ${e && e.message}`));
    }

    _read(p) {
        Object.keys(FIELDS[p.iface]).forEach((f) => {
            if (!FIELDS[p.iface][f][2] || !p.proxy[f] || typeof p.proxy[f].getValue !== 'function') return;
            Promise.resolve().then(() => p.proxy[f].getValue()).then((v) => this._value(p.iface, f, v), () => { /* notifications remain */ });
        });
    }

    _value(iface, f, raw) {
        if (this.stopped) return;
        const key = FIELDS[iface][f][0], v = FIELDS[iface][f][1](raw);
        if (!this.seen[f]) { this.seen[f] = true; this.log.info(`car: first ${f}: ${String(JSON.stringify(raw)).slice(0, 200)}`); }
        if (v !== undefined) this.emit(key, v);
    }
}

module.exports = { Car, FIELDS };
