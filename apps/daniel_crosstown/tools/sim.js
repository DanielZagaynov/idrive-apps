'use strict';
// Exercise the actual ID7 screen and entry point with a local mock SDK.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const EventEmitter = require('events');
const Module = require('module');

const APP = path.join(__dirname, '..');
const hmiArg = 'ID7';
const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'mgu-app.json'), 'utf8'));
const pkgDir = path.join(APP, manifest.tree);
const appDescription = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'application.json'), 'utf8'));
const ui = JSON.parse(
    fs.readFileSync(path.join(pkgDir, 'rhmiData', 'uiDescriptions', hmiArg, 'uiDescription.json'), 'utf8')
);
const texts = JSON.parse(
    fs.readFileSync(path.join(pkgDir, 'rhmiData', 'variantGroups', 'Common', 'texts', 'en_GB.json'), 'utf8')
);

const problems = [];
const log = [];
const logger = {
    info: (m) => log.push(`info  ${m}`),
    warn: (m) => {
        log.push(`warn  ${m}`);
        problems.push(m);
    },
    error: (m) => {
        log.push(`error ${m}`);
        problems.push(m);
    },
    debug: () => {}
};

/* ---- the HMI stand-in ---- */
const byName = {};
const shown = {}; // component name -> { cell: text }
Object.keys(ui.containers).forEach((cid) => {
    const c = ui.containers[cid];
    const state = new EventEmitter();
    state.updateResources = () => Promise.resolve();
    state.getId = () => Number(cid);
    state.name = c.name;
    byName[c.name] = state;
    Object.keys(c.components).forEach((id) => {
        const desc = c.components[id];
        const comp = new EventEmitter();
        const row = desc.rows[0] || {};
        comp.getId = () => Number(id);
        shown[desc.name] = {};
        Object.keys(row).forEach((cell) => {
            const v = row[cell];
            if (v.type === 'StringId') shown[desc.name][cell] = texts[v.value];
            else if (v.type === 'Text') shown[desc.name][cell] = v.value;
        });
        comp.setValue = (r, cell, value) => {
            if (r !== 0) return Promise.reject(new Error(`row ${r}: the component has one row`));
            if (!Object.prototype.hasOwnProperty.call(row, cell)) {
                return Promise.reject(new Error(`${desc.name} (${desc.type}) has no cell ${cell} on ${hmiArg}`));
            }
            shown[desc.name][cell] = value;
            return Promise.resolve();
        };
        comp.setProperty = () => Promise.resolve();
        byName[desc.name] = comp;
    });
});

const rhmi = new EventEmitter();
let openState = null;
const entryStates = {};
rhmi.getByName = (name) => byName[name] || null;
rhmi.mapEntryState = (uuid, state) => {
    entryStates[uuid] = state;
    return Promise.resolve();
};
rhmi.openEntryState = (uuid) => {
    const state = entryStates[uuid];
    if (!state) return Promise.reject(new Error(`no state mapped to entry point ${uuid}`));
    openState = state;
    state.emit('visible', { visible: true });
    return Promise.resolve();
};

/* ---- the oap-sdk stand-in ---- */
let instance,
    activeReports = 0,
    visibleReports = 0,
    hiddenReports = 0;
let availability = null;
let initializedCalled = false;
class OnlineApp extends EventEmitter {
    constructor() {
        super();
        instance = this;
        this.rhmiApplication = rhmi;
        this.appDescription = appDescription;
        this.startReason = 'ENTRY_POINT';
    }
    start() {
        setImmediate(() => this.emit('initialized'));
        return Promise.resolve();
    }
    initialized() {
        initializedCalled = true;
        return Promise.resolve();
    }
    getAppId() {
        return manifest.id;
    }
    registerActive() {
        activeReports++;
    }
    registerHmiVisible() {
        visibleReports++;
    }
    unregisterHmiVisible() {
        hiddenReports++;
    }
    getLastExecutedEntryPointUuid() {
        return null;
    }
    destroyBundles() {
        return Promise.resolve();
    }
    getEntryPoints() {
        return appDescription.application.entryPoints.map((d) => ({
            getDescription: () => d,
            init: () => Promise.resolve(),
            setAvailability: (s) => {
                availability = s;
                return Promise.resolve();
            }
        }));
    }
}
const { fields } = require('../src/monitor');
const sinks = {},
    packets = {};
const sdk = {
    buildTypedProxy(name, instance) {
        assert.strictEqual(instance, '1');
        const p = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve() };
        Object.keys(fields[name]).forEach((field) => {
            const attr = fields[name][field];
            p[field] = {
                subscribe: (fn) => {
                    packets[attr[0]] = fn;
                    sinks[attr[0]] = (x) => fn({ [attr[1]]: x });
                }
            };
            if (attr[2]) p[field].getValue = () => Promise.resolve({ [attr[1]]: attr[0] === 'parkBrake' ? 2 : 0 });
        });
        return p;
    }
};
const stubs = {
    'oap-sdk/src/someip/someipBuilders': sdk,
    'oap-sdk/src/core/OnlineApp.js': OnlineApp,
    'oap-sdk/src/logging/logging': { getSDKLogger: () => logger }
};
const load = Module._load;
Module._load = function (request) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (/^oap-sdk/.test(request)) throw new Error(`sim.js has no stand-in for ${request}: add it to stubs`);
    return load.apply(this, arguments);
};
let now = 1e6;
Date.now = () => now;

/* ---- the run ---- */
const settle = () => new Promise((r) => setTimeout(r, 10));
const page = (title) => {
    const lines = [];
    Object.keys(ui.containers).forEach((cid) => {
        const c = ui.containers[cid];
        if (!openState || c.name !== openState.name) return;
        Object.keys(c.components).forEach((id) => {
            const d = c.components[id];
            if (d.properties.Visible && d.properties.Visible.value === 0) return;
            const cells = shown[d.name];
            const t = cells.Text !== undefined ? cells.Text : cells.PrimaryText;
            lines.push(`    ${d.type.padEnd(7)} ${d.name.padEnd(28)} ${JSON.stringify(t)}`);
        });
    });
    console.log(`  ${title}\n${lines.join('\n')}`);
};
const press = (name, twice) => {
    now += 600;
    byName[name].emit('action', { row: 0 });
    if (twice) rhmi.emit('userEvent', { eventType: 'ACTION', sourceId: byName[name].getId(), parameterMap: {} });
};
const expect = (name, cell, want) => {
    const got = shown[name] && shown[name][cell];
    if (got !== want) problems.push(`${name}.${cell} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
};
async function run() {
    require(path.join(APP, manifest.modules[0]));
    await settle();
    assert(initializedCalled);
    assert.strictEqual(availability, 'ENABLED');
    await rhmi.openEntryState(appDescription.application.entryPoints[0].uuid);
    await settle();
    assert.strictEqual(Object.keys(sinks).length, 0);
    assert(!instance._observer.active);
    expect('crosstownReadings', 'Text', 'Quick pedal check');
    expect('crosstownSources', 'Text', 'Start diagnostics (30 s)');
    press('crosstownSources', true);
    await settle();
    assert.strictEqual(Object.keys(sinks).length, 15);
    sinks.stage('P');
    sinks.state('WOHNEN');
    sinks.angle(0xf97f);
    sinks.gas(800);
    rhmi.emit('restoreHmi');
    await settle();
    page('Simulated standby');
    expect('crosstownWheel', 'Text', 'Wheel: -6 raw   |   peak 1/s');
    expect('crosstownGas', 'Text', 'Accelerator: 800 raw   |   peak 1/s');
    press('crosstownMore', true);
    await settle();
    expect('crosstownWheel', 'Text', 'Gas: 1 valid / span 0');
    sinks.gas(700);
    rhmi.emit('restoreHmi');
    await settle();
    expect('crosstownWheel', 'Text', 'Gas: 1 valid / span 0');
    press('crosstownMore');
    await settle();
    expect('crosstownGas', 'Text', 'Engine status: off');
    press('crosstownReset');
    await settle();
    expect('crosstownGas', 'Text', 'Accelerator: waiting');
    sinks.state(10);
    rhmi.emit('restoreHmi');
    await settle();
    expect('crosstownWheel', 'Text', 'Live inputs hidden');
    now += 3000;
    rhmi.emit('restoreHmi');
    await settle();
    expect('crosstownStatus', 'Text', 'Waiting for speed');
    sinks.state(5);
    sinks.selection(3);
    sinks.rpm(65535);
    sinks.parkBrake('NICHT_CODIERT');
    sinks.speed(0);
    for (let i = 0; i < 100; i++) sinks.angle(((255 - (i % 4)) << 8) | 127);
    press('crosstownMore');
    await settle();
    page('Invalid RPM and parking brake');
    expect('crosstownStatus', 'Text', 'Wheel A: 100 valid / span 3');
    expect('crosstownState', 'Text', 'Wheel B: no packets');
    expect('crosstownWheel', 'Text', 'Gas: no packets');
    expect('crosstownGas', 'Text', 'RPM bad 65535 / park brake bad NICHT_CODIERT');
    press('crosstownTorque', true);
    await settle();
    expect('crosstownStatus', 'Text', 'Passive steering check');
    expect('crosstownState', 'Text', 'No torque member observed');
    press('crosstownTorque');
    await settle();
    expect('crosstownTorque', 'Text', 'Check steering torque');
    sinks.roll(129);
    sinks.roll(126);
    sinks.click(1);
    sinks.click(1);
    sinks.click(0);
    sinks.menu('TASTER_GEDRUECKT');
    sinks.gas(4095);
    press('crosstownInputs', true);
    await settle();
    page('Wheel and pedals');
    expect('crosstownStatus', 'Text', 'Right roller: +2 / -1');
    expect('crosstownState', 'Text', 'Roller click: 1 / Menu: 1');
    expect('crosstownWheel', 'Text', 'Paddles: no named input');
    expect('crosstownGas', 'Text', 'Foot brake: see Pedal readings');
    press('crosstownInputs');
    await settle();
    expect('crosstownStatus', 'Text', 'Gas: invalid 4095');
    press('crosstownInputs');
    await settle();
    expect('crosstownInputs', 'Text', 'Wheel and pedals');
    sinks.speed(0);
    sinks.engine(0);
    sinks.selection(3);
    sinks.state(5);
    packets.gas({
        actualValueAngleAcceleratorPedal: 4095,
        qualifierActualValueAngleAcceleratorPedal: 'INVALID',
        actualValueAngleAcceleratorPedalVirtual: 75,
        gradientActualValueAngleAcceleratorPedal: 7,
        aliveAngleAcceleratorPedal: 3
    });
    sinks.brakeDsc(0);
    sinks.brakeDsc(0);
    sinks.brakeA4A('A');
    sinks.brakeA4A('B');
    press('crosstownReadings', true);
    await settle();
    page('Simulated pedal readings');
    expect('crosstownStatus', 'Text', 'Gas actual: invalid 4095 / 2 msgs');
    expect('crosstownState', 'Text', 'Gas qualifier: INVALID');
    expect('crosstownWheel', 'Text', 'DSC brake: 0 / 0 changes / 2 msgs');
    expect('crosstownGas', 'Text', 'A4A read: 0 / msg A > B');
    expect('crosstownReadings', 'Text', 'More pedal data');
    sinks.gas(1200);
    sinks.brakeDsc(1);
    instance._render(false);
    await settle();
    expect('crosstownStatus', 'Text', 'Gas actual: invalid 4095 / 2 msgs');
    expect('crosstownWheel', 'Text', 'DSC brake: 0 / 0 changes / 2 msgs');
    press('crosstownReadings');
    await settle();
    expect('crosstownStatus', 'Text', 'Gas: no in-range samples / 2 rejected');
    expect('crosstownState', 'Text', 'Virtual gas raw: 75');
    expect('crosstownWheel', 'Text', 'Gradient: 7 / Alive: 3');
    expect('crosstownGas', 'Text', 'Brake packets: DSC 2 / A4A 2');
    press('crosstownReadings');
    await settle();
    expect('crosstownReadings', 'Text', 'Pedal readings');
    expect('crosstownWheel', 'Text', 'Live inputs hidden');
    sinks.speed(0);
    sinks.engine(0);
    press('crosstownReadings');
    await settle();
    expect('crosstownStatus', 'Text', 'Gas actual: 1200 raw / 3 msgs');
    sinks.speed(3);
    instance._render(false);
    await settle();
    expect('crosstownWheel', 'Text', 'Live inputs hidden');
    sinks.speed(0);
    instance._render(false);
    await settle();
    expect('crosstownStatus', 'Text', 'Pedal readings unavailable');
    press('crosstownReset');
    await settle();
    assert.strictEqual(instance._monitor.pedals.brakeDsc, null);
    assert.strictEqual(instance._readings, null);
    const pedals = require('../src/pedals');
    let checks = 0;
    pedals.lookup = (cb) => {
        checks++;
        const handle = setImmediate(() =>
            cb([
                ['Pedal names / 2 entries', 'Foot brake: 1 / Gas: 1', 'Other brake: 0', 'Known gas field found'],
                ['Foot brake / notify', 'Example', 'Demo', 'Unverified']
            ])
        );
        return () => clearImmediate(handle);
    };
    sinks.speed(0);
    sinks.engine(0);
    sinks.state(5);
    sinks.selection(3);
    press('crosstownPedals', true);
    await settle();
    expect('crosstownState', 'Text', 'Foot brake: 1 / Gas: 1');
    press('crosstownPedals');
    await settle();
    expect('crosstownWheel', 'Text', 'Demo');
    press('crosstownPedals');
    await settle();
    press('crosstownPedals');
    await settle();
    assert.strictEqual(checks, 1);
    press('crosstownReset');
    await settle();
    instance._pedalCache = null;
    let cancelled = 0;
    pedals.lookup = () => () => {
        cancelled++;
    };
    sinks.speed(0);
    sinks.engine(0);
    press('crosstownPedals');
    await settle();
    sinks.speed(2);
    instance._render(false);
    await settle();
    assert.strictEqual(cancelled, 1);
    press('crosstownReset');
    await settle();
    sinks.speed(0);
    sinks.engine(0);
    press('crosstownPedals');
    await settle();
    press('crosstownReadings');
    await settle();
    assert.strictEqual(cancelled, 2);
    expect('crosstownStatus', 'Text', 'Gas actual: no packets');
    expect('crosstownWheel', 'Text', 'DSC brake: no packets');
    expect('crosstownGas', 'Text', 'A4A read: 0 / no msgs');
    press('crosstownReset');
    await settle();
    let sourceScans = 0;
    pedals.scan = (data, done) => {
        sourceScans++;
        data.sources.gas.access = 'read + notify';
        data.sources.brakeDsc.access = 'notify only';
        data.labels.set(7, 'EXAMPLE');
        const handle = setImmediate(() => done(null, data));
        return () => clearImmediate(handle);
    };
    sinks.engine(0);
    sinks.speed(0);
    sinks.brakeDsc(7);
    press('crosstownSources', true);
    await settle();
    page('Simulated pedal definitions');
    expect('crosstownStatus', 'Text', 'DSC brake: notify only');
    expect('crosstownState', 'Text', 'Gas: read + notify');
    expect('crosstownWheel', 'Text', 'A4A brake: field missing');
    expect('crosstownGas', 'Text', 'DSC code 7: EXAMPLE');
    expect('crosstownSources', 'Text', 'Back to overview');
    expect('crosstownPedals', 'Text', 'Find pedal signals');
    sinks.brakeDsc(9);
    press('crosstownSources');
    await settle();
    press('crosstownSources');
    await settle();
    assert.strictEqual(sourceScans, 1);
    expect('crosstownGas', 'Text', 'DSC code 9: no confirmed label');
    sinks.speed(1);
    instance._render(false);
    await settle();
    expect('crosstownWheel', 'Text', 'Live inputs hidden');
    sinks.speed(0);
    sinks.engine(0);
    sinks.brakeDsc(7);
    press('crosstownReadings');
    await settle();
    expect('crosstownStatus', 'Text', 'Gas actual: no packets / read + notify');
    expect('crosstownState', 'Text', 'DSC recent: 7 > 9 > 7');
    press('crosstownReset');
    await settle();
    press('crosstownSources');
    await settle();
    expect('crosstownGas', 'Text', 'DSC: no numeric sample');
    instance._sourceCache = null;
    press('crosstownReset');
    await settle();
    let sourceCancel = 0;
    pedals.scan = () => () => {
        sourceCancel++;
    };
    sinks.speed(0);
    sinks.engine(0);
    press('crosstownSources');
    await settle();
    expect('crosstownSources', 'Text', 'Cancel search');
    expect('crosstownStatus', 'Text', 'Checking pedal sources');
    instance.emit('appStatusProxyReady');
    await settle();
    assert(activeReports > 0 && visibleReports > 0);
    instance.emit('changeVisibility', { visible: false });
    await settle();
    assert(!instance._observer.active && hiddenReports === 1);
    assert.strictEqual(sourceCancel, 1);
    assert.strictEqual(instance._sourceCheck, false);
    sinks.brakeA4A('IGNORED');
    sinks.gas(4000);
    assert.strictEqual(instance._monitor.pedals.brakeA4A, null);
    assert.strictEqual(instance._monitor.pedals.gas, null);
    openState.emit('visible', { visible: true });
    await settle();
    assert(!instance._observer.active);
    expect('crosstownReadings', 'Text', 'Quick pedal check');
    const originalTimer = global.setTimeout;
    let expire;
    global.setTimeout = (cb, ms, ...args) => {
        if (ms === 30000) expire = cb;
        return originalTimer(cb, ms, ...args);
    };
    try {
        press('crosstownSources');
    } finally {
        global.setTimeout = originalTimer;
    }
    await settle();
    assert.strictEqual(instance._mode, 'manual');
    assert(instance._observer.active);
    expire();
    await settle();
    assert.strictEqual(instance._mode, 'idle');
    assert(!instance._observer.active && !instance._tick && !instance._observer.timer);
    pedals.scan = (data, cb) => {
        assert(data.accessOnly);
        data.sources.gas.access = 'notify only';
        const task = setImmediate(() => cb(null, data));
        return () => clearImmediate(task);
    };
    press('crosstownReadings', true);
    await settle();
    assert.strictEqual(instance._mode, 'quick');
    expect('crosstownReadings', 'Text', 'Cancel check');
    sinks.state(5);
    sinks.selection(3);
    sinks.parkBrake('NICHT_CODIERT');
    sinks.rpm(65535);
    sinks.brakeDsc(8);
    sinks.brakeDsc(9);
    sinks.brakeDsc(8);
    for (let i = 0; i < 60 && instance._mode === 'quick'; i++) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(instance._mode, 'result');
    assert(!instance._observer.timer && !instance._observer.active);
    expect('crosstownStatus', 'Text', 'Gas: notify only / no packets');
    expect('crosstownState', 'Text', 'DSC: 8 > 9 > 8 / 2 changes / 3 msgs');
    expect('crosstownWheel', 'Text', 'A4A read: 0 / no msgs');
    expect('crosstownGas', 'Text', 'Gear P / standby / RPM ? / park brake ?');
    expect('crosstownReadings', 'Text', 'Clear result - polling off');
    page('Quick pedal check (simulated)');
    sinks.brakeDsc(7);
    await settle();
    assert(!instance._monitor.pedals.brakeDsc);
    sinks.engine(2);
    await settle();
    assert.strictEqual(instance._mode, 'idle');
    assert(!instance._result && !instance._observer.active);
    press('crosstownReadings');
    await settle();
    assert(instance._observer.active);
    press('crosstownReadings');
    await settle();
    assert(!instance._observer.active && !instance._quick.run);
    press('crosstownReadings');
    await settle();
    instance.emit('changeVisibility', { visible: false });
    await settle();
    assert(!instance._observer.active && !instance._quick.run);
    openState.emit('visible', { visible: true });
    await settle();
    assert(!instance._observer.active && !instance._tick);
    const comp = byName.crosstownGas,
        original = comp.setValue;
    let calls = 0,
        release;
    comp.setValue = () => {
        calls++;
        return new Promise((r) => {
            release = r;
        });
    };
    for (let i = 0; i < 1000; i++) instance._render(true);
    await settle();
    assert.strictEqual(calls, 1);
    release();
    comp.setValue = original;
    await settle();
    openState.emit('visible', { visible: false });
    await new Promise((r) => setTimeout(r, 200));
    assert.deepStrictEqual(problems, []);
    console.log('ID7 UI, duplicate action, reset, ready, stale and hide checks passed');
}
run().catch((e) => {
    console.error(e);
    process.exit(1);
});
