'use strict';
// Pure input observer. No vehicle commands, diagnostics, networking or storage.
const { candidate } = require('./torque.js');
const { Controls, wheel, wheelFields } = require('./controls.js');
const { PedalReadings } = require('./pedal_readings.js');
const fields = {
    [wheel]: wheelFields,
    'de.bmw.infotainment.vehicle.Vehicle2': { statusCarSpeed2: ['speed', 'speedVehicleCentreOfGravity', true] },
    'de.bmw.infotainment.vehicle.CDS': {
        statusEngineSpeed2: ['rpm', 'actualValueRPMEngineCrankshaft', true],
        statusEngineStatus: ['engine', 'statusEngineRunDrive', true],
        statusHandBrake: ['parkBrake', 'statusContactHandBrake', true]
    },
    'de.bmw.infrastructure.VehicleInformation': {
        statusGearboxDrive: ['stage', 'statusActualStageDrive'],
        DataPowerTrain2: ['selection', 'statusGearSelectionDrive']
    },
    'de.bmw.infrastructure.VehicleCondition': { VehicleCondition: ['state', 'statusConditionVehicle'] },
    'de.bmw.chassis.SteeringAngle': {
        ActualSteeringAngleDriver: ['angle', 'actualValueSteeringAngleDriver'],
        actualSteeringAngleDriverNoCRC: ['alternate', 'actualValueSteeringAngleDriver']
    },
    'de.bmw.powertrain.AcceleratorPedal': { AngleAcceleratorPedal: ['gas', 'actualValueAngleAcceleratorPedal'] },
    'de.bmw.chassis.VehicleStabilizationManagement': {
        StabilizationManagement: ['brakeDsc', 'statusBrakingDriver']
    },
    'de.bmw.infotainment.vehicle.A4A': { statusA4AFDRControl: ['brakeA4A', 'statusBrakingDriver', 'snapshot'] }
};
const parked = { speed: 0, engine: 'off', stage: 'P', selection: 'P', state: 'standby', parkBrake: 'set', rpm: 0 };
const required = Object.keys(parked);
const enums = {
    stage: { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' },
    selection: { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'N', 2: 'R', 3: 'P' },
    engine: {
        MOTOR_AUS: 'off',
        MOTOR_STARTET: 'starting',
        MOTOR_LAEUFT: 'running',
        0: 'off',
        1: 'starting',
        2: 'running'
    },
    parkBrake: { HANDBREMSE_ANGEZOGEN: 'set', HANDBREMSE_GELOEST: 'off', 2: 'set', 1: 'off' },
    state: {
        WOHNEN: 'standby',
        5: 'standby',
        FAHREN: 'ready',
        10: 'ready',
        1: 'park1',
        2: 'park2',
        PARKEN_BN_NIO: 'park1',
        PARKEN_BN_IO: 'park2',
        8: 'starting',
        12: 'stopping',
        7: 'ignition'
    }
};
function decode(key, x) {
    if (enums[key]) {
        if (typeof x !== 'string' && !Number.isInteger(x)) return null;
        if (key === 'selection' && (/^_[1-9]$/.test(x) || (Number.isInteger(x) && x >= 5 && x <= 13))) return 'D';
        return Object.prototype.hasOwnProperty.call(enums[key], x) ? enums[key][x] : null;
    }
    if (!Number.isInteger(x)) return null;
    if (key === 'angle' || key === 'alternate') {
        if (x < -32768 || x > 65535) return null;
        // ID7 Live Data reference: A swaps bytes, B uses native order.
        // Keep counts relative to nominal center. Scaling is provisional.
        const raw = key === 'angle' ? ((x & 255) << 8) | ((x >>> 8) & 255) : x & 65535;
        const centered = raw - 32767;
        return Math.abs(centered) <= 20478 ? centered : null;
    }
    if (key === 'gas') return x >= 0 && x <= 4000 ? x : null;
    return x >= 0 && x < 65535 ? x : null;
}
class Monitor {
    constructor(now) {
        this.now = now || Date.now;
        this.controls = new Controls();
        this.pedals = new PedalReadings(this.now);
        this.connections = Object.create(null);
        this.reset();
    }
    reset() {
        this.controls.reset();
        this.pedals.reset();
        this.hadConflict = false;
        this.passive = null;
        this.names = Object.create(null);
        this.samples = Object.create(null);
    }
    observeSteering(key, v) {
        if (!v || typeof v !== 'object') return;
        // Consider numeric members only in our two pre-existing angle notifications.
        // Typed records have a fixed set of members for the life of this proxy.
        if (this.names[key] === undefined)
            this.names[key] = Object.keys(v).filter((k) => candidate('SteeringAngle', k));
        const names = this.names[key];
        if (!names.length) return;
        const name = names.find((k) => Number.isFinite(v[k]));
        if (!name) return;
        if (!this.passive) this.passive = { key, name, count: 0, low: v[name], high: v[name] };
        const p = this.passive;
        if (p.key !== key || p.name !== name) return;
        p.count++;
        p.low = Math.min(p.low, v[name]);
        p.high = Math.max(p.high, v[name]);
    }
    passivePage() {
        const p = this.passive;
        return p
            ? [
                  'Unverified member: wheel ' + (p.key === 'angle' ? 'A' : 'B'),
                  p.name.slice(0, 60),
                  p.count + ' numeric / span ' + (p.high - p.low),
                  'Units and meaning unverified'
              ]
            : null;
    }
    clearCounts() {
        this.controls.reset();
        this.pedals.reset();
        this.passive = null;
        ['angle', 'alternate', 'gas'].forEach((k) => {
            delete this.samples[k];
        });
    }
    put(key, raw) {
        const t = this.now(),
            v = decode(key, raw);
        // Retain even a very short conflict for the one-shot check. Manual
        // diagnostics continue to evaluate the latest fresh sample.
        if (required.includes(key) && v !== null && parked[key] !== v) this.hadConflict = true;
        const s = this.samples[key] || (this.samples[key] = { count: 0, peak: 0, first: 0, used: 0 });
        if (v === null) {
            s.rejected = (s.rejected || 0) + 1;
            // Only record a bounded scalar diagnostic, never entire vehicle messages.
            s.reason =
                raw === undefined
                    ? 'no member'
                    : raw === null
                      ? 'empty'
                      : Number.isFinite(raw)
                        ? String(raw).slice(0, 10)
                        : typeof raw === 'string' && /^[A-Z0-9_]+$/.test(raw)
                          ? raw.slice(0, 16)
                          : typeof raw;
        } else if (key === 'angle' || key === 'alternate' || key === 'gas') {
            s.low = s.count ? Math.min(s.low, v) : v;
            s.high = s.count ? Math.max(s.high, v) : v;
        }
        s.v = v;
        s.t = t;
        if (v === null) return;
        s.count++;
        // One fixed-size timestamp buffer per input. No copying on every notification.
        if (key !== 'angle' && key !== 'alternate' && key !== 'gas') return;
        if (!s.events) s.events = new Float64Array(500);
        if (s.used && s.events[(s.first + s.used - 1) % 500] > t) s.used = 0;
        while (s.used && (s.used === 500 || s.events[s.first] <= t - 1000)) {
            s.first = (s.first + 1) % 500;
            s.used--;
        }
        s.events[(s.first + s.used) % 500] = t;
        s.used++;
        s.peak = Math.max(s.peak, s.used);
    }
    value(k) {
        const s = this.samples[k],
            age = s && this.now() - s.t;
        return s && age >= 0 && age < 2500 ? s.v : null;
    }
    // For a frozen diagnostic only. Never use this as a gameplay gate.
    conflict() {
        return required.some((key) => {
            const s = this.samples[key];
            return s && s.v !== null && s.v !== parked[key];
        });
    }
    canInspectPedals() {
        return this.value('speed') === 0 && this.value('engine') === 'off' && !this.conflict();
    }
    // This is a static receipt summary, never a driving or game permission.
    inputSnapshot() {
        const describe = (key) => {
            const s = this.samples[key];
            if (!s) return this.connections[key] || 'waiting';
            if (!s.count) return 'invalid ' + s.reason + ' x' + s.rejected;
            return s.count + ' valid / span ' + (s.high - s.low) + (s.rejected ? ' / ' + s.rejected + ' bad' : '');
        };
        const diagnostic = (key) => {
            const s = this.samples[key];
            if (!s) return 'none';
            if (s.v === null) return 'bad ' + s.reason;
            return this.value(key) === null ? 'old' : 'seen';
        };
        return [
            'Wheel A: ' + describe('angle'),
            'Wheel B: ' + describe('alternate'),
            'Gas: ' + describe('gas'),
            'RPM ' + diagnostic('rpm') + ' / park brake ' + diagnostic('parkBrake')
        ];
    }
    snapshot() {
        const seen = (k) =>
            !this.samples[k]
                ? 'none'
                : this.samples[k].v === null
                  ? 'invalid'
                  : this.value(k) === null
                    ? 'old'
                    : 'seen';
        return [
            'Snapshot: speed ' + seen('speed') + ' / RPM ' + seen('rpm'),
            'State ' + seen('state') + ' / park brake ' + seen('parkBrake'),
            'Gear A ' + seen('stage') + ' / B ' + seen('selection'),
            'Engine status: ' + (this.value('engine') || seen('engine'))
        ];
    }
    rows(detail) {
        const read = (k) => this.value(k);
        const speed = read('speed'),
            rpm = read('rpm'),
            brake = read('parkBrake'),
            state = read('state');
        const gears = ['stage', 'selection']
            .filter((k) => this.samples[k] && this.now() - this.samples[k].t < 2500)
            .map(read);
        const gear = gears.length && gears.every((g) => g === gears[0]) ? gears[0] : null;
        const summary =
            'Gear ' + (gear || '?') + '   |   Park brake ' + (brake || '?') + '   |   ' + (state || 'State ?');
        const engine = read('engine');
        let status = 'Standby observed - read only';
        if (speed === null) status = 'Waiting for speed';
        else if (speed !== 0) status = 'Motion detected - inputs hidden';
        else if (engine && engine !== 'off') status = 'Engine ' + engine;
        else if (rpm === null) status = 'Waiting for engine speed';
        else if (rpm !== 0) status = 'Engine speed above zero';
        else if (engine !== 'off') status = 'Engine status unconfirmed';
        else if (gear !== 'P') status = 'Park unconfirmed';
        else if (brake !== 'set') status = 'Parking brake unconfirmed';
        else if (state !== 'standby') status = 'Standby unconfirmed';
        if (
            detail &&
            (speed === null || speed === 0) &&
            (rpm === null || rpm === 0) &&
            (!engine || engine === 'off') &&
            gears.every((g) => g === null || g === 'P') &&
            (!state || state === 'standby') &&
            brake !== 'off'
        ) {
            return detail.slice();
        }
        if (
            engine !== 'off' ||
            speed !== 0 ||
            rpm !== 0 ||
            gear !== 'P' ||
            brake !== 'set' ||
            state !== 'standby'
        ) {
            return [status, summary, 'Live inputs hidden', 'No game or cluster output'];
        }

        const angle = read('alternate') !== null || !this.samples.angle ? 'alternate' : 'angle';
        const line = (name, k) => {
            const s = this.samples[k],
                val = read(k);
            if (!s) return name + ': waiting';
            return (
                name +
                ': ' +
                (val === null ? (s.v === null ? 'invalid' : 'stale') : val + ' raw') +
                '   |   peak ' +
                s.peak +
                '/s'
            );
        };
        return [status, summary, line('Wheel', angle), line('Accelerator', 'gas')];
    }
    count(k) {
        return this.samples[k] ? this.samples[k].count : 0;
    }
}
// Subscribe once per app process. Ignore hidden-page notifications and late reads.
class Observer {
    constructor(sdk, monitor) {
        this.sdk = sdk;
        this.monitor = monitor;
        this.generation = 0;
        this.readers = [];
        this.snapshotFields = Object.create(null);
        this.inFlight = Object.create(null);
        this.started = new Set();
    }
    open(short = false) {
        if (this.active) return;
        this.onConflict = null;
        this.short = short;
        this.active = true;
        Object.keys(fields).forEach((name) => {
            if (this.started.has(name) || (short && (name === wheel || name === 'de.bmw.chassis.SteeringAngle')))
                return;
            this.started.add(name);
            this.connect(name);
        });
        this.poll();
        this.timer = setInterval(() => this.poll(true), 1000);
    }
    close() {
        this.onConflict = null;
        this.active = false;
        this.cancelSnapshot();
        this.generation++;
        clearInterval(this.timer);
        this.timer = null;
        this.monitor.reset();
    }
    connect(name) {
        const links = this.monitor.connections;
        const mark = (msg) =>
            Object.keys(fields[name]).forEach((f) => {
                links[fields[name][f][0]] = msg;
            });
        mark('connecting');
        let proxy;
        Promise.resolve()
            .then(() => this.sdk.buildTypedProxy(name, '1'))
            .then((p) => {
                proxy = p;
                if (typeof p.on === 'function') p.on('error', () => mark('connection error'));
                return p.init();
            })
            .then(() => proxy.waitUntilAvailable())
            .then(() => {
                if (!this.active) {
                    this.started.delete(name);
                    return;
                }
                Object.keys(fields[name]).forEach((f) => {
                    const a = proxy[f],
                        spec = fields[name][f];
                    links[spec[0]] = 'field missing';
                    if (!a) return;
                    let revision = 0,
                        busy = false;
                    const accept = (v) => {
                        const key = spec[0];
                        if (!this.active) {
                            if (this.onConflict && required.includes(key)) {
                                const value = decode(key, v && typeof v === 'object' ? v[spec[1]] : null);
                                if (
                                    (value !== null && value !== parked[key]) ||
                                    (value === null && (key === 'speed' || key === 'engine'))
                                )
                                    this.onConflict();
                            }
                            return;
                        }
                        if (this.short && (name === wheel || key === 'angle' || key === 'alternate')) return;
                        revision++;
                        const driverBrake = key === 'brakeDsc' || key === 'brakeA4A';
                        try {
                            if (driverBrake || key === 'gas') this.monitor.pedals.accept(key, v);
                            if (driverBrake) return;
                            this.monitor.controls.accept(spec[0], v, spec[1]);
                            if (name === wheel) return;
                            if (spec[0] === 'angle' || spec[0] === 'alternate')
                                this.monitor.observeSteering(spec[0], v);
                            this.monitor.put(spec[0], v && typeof v === 'object' ? v[spec[1]] : null);
                        } catch (e) {
                            if (driverBrake || key === 'gas') this.monitor.pedals.accept(key, null);
                            if (!driverBrake) this.monitor.put(key, null);
                        }
                    };
                    if (typeof a.subscribe === 'function') {
                        links[spec[0]] = 'subscribing';
                        Promise.resolve()
                            .then(() => a.subscribe(accept))
                            .then(() => {
                                links[spec[0]] = 'no packets';
                            })
                            .catch(() => {
                                links[spec[0]] = 'subscribe error';
                            });
                    }
                    if (spec[2] === 'snapshot') {
                        this.snapshotFields[spec[0]] = a;
                        return;
                    }
                    if (spec[2] !== true || typeof a.getValue !== 'function') return;
                    const read = () => {
                        if (busy || !this.active) return;
                        busy = true;
                        const gen = this.generation,
                            before = revision,
                            at = Date.now();
                        Promise.resolve()
                            .then(() => (this.active && gen === this.generation ? a.getValue() : undefined))
                            .then((v) => {
                                const elapsed = Date.now() - at;
                                if (
                                    gen === this.generation &&
                                    before === revision &&
                                    elapsed >= 0 &&
                                    elapsed < 1000
                                )
                                    accept(v);
                            })
                            .catch(() => {})
                            .then(() => {
                                busy = false;
                            });
                    };
                    this.readers.push({ key: spec[0], read });
                    read();
                });
            })
            .catch(() => mark('unavailable'));
    }
    cancelSnapshot() {
        clearTimeout(this.deadline);
        this.current = null;
    }
    // Diagnostic replies stay separate from subscription counters, safety
    // checks and input history. The once-per-second poller never runs these.
    takeSnapshot(done, timeout = 1500) {
        this.cancelSnapshot();
        const m = this.monitor;
        if (!this.active || !m.canInspectPedals()) return done([]);
        const current = (this.current = {});
        const keys = Object.keys(this.snapshotFields);
        let left = keys.length;
        const finish = () => {
            if (this.current !== current) return;
            this.cancelSnapshot();
            done(this.active && m.canInspectPedals() ? m.pedals.pages(m, current) : []);
        };
        if (!left) return finish();
        const at = m.now();
        this.deadline = setTimeout(finish, timeout);
        for (const key of keys) {
            const field = this.snapshotFields[key];
            current[key] = { error: 'timeout' };
            const complete = (result) => {
                if (this.current !== current) return;
                const age = m.now() - at;
                if (age >= 0 && age < timeout) current[key] = result;
                if (!--left) finish();
            };
            if (typeof field.getValue !== 'function' || this.inFlight[key]) {
                complete({ error: this.inFlight[key] ? 'busy' : 'unavailable' });
                continue;
            }
            this.inFlight[key] = true;
            const settle = (result) => {
                this.inFlight[key] = false;
                complete(result);
            };
            Promise.resolve()
                .then(() => {
                    if (this.current !== current || !this.active || !m.canInspectPedals()) return;
                    return field.getValue();
                })
                .then((v) => m.pedals.report(key, v))
                .then(settle, () => settle({ error: 'failed' }));
        }
    }
    poll(repeat = false) {
        this.readers.forEach((entry) => {
            if (repeat && this.short && entry.key !== 'speed' && entry.key !== 'engine') return;
            entry.read();
        });
    }
}
module.exports = { Monitor, Observer, fields, decode };
