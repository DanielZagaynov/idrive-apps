'use strict';
const assert = require('assert');
const { Monitor, Observer, fields } = require('../src/monitor.js');
const { QuickCheck, MAX_MS, MANUAL_MS } = require('../src/quick.js');
const catalog = require('../src/pedals.js');
const { PassThrough } = require('stream');

class Clock {
    constructor() {
        this.time = 10000;
        this.tasks = [];
    }
    setTimeout(fn, delay) {
        const event = { fn, at: this.time + delay };
        this.tasks.push(event);
        return event;
    }
    clearTimeout(event) {
        this.tasks = this.tasks.filter((t) => t !== event);
    }
    advance(ms) {
        const end = this.time + ms;
        while (this.tasks.length) {
            this.tasks.sort((a, b) => a.at - b.at);
            if (this.tasks[0].at > end) break;
            const event = this.tasks.shift();
            this.time = event.at;
            event.fn();
        }
        this.time = end;
    }
}
const scan = catalog.scan;
assert.strictEqual(MAX_MS, 7000);
assert.strictEqual(MANUAL_MS, 30000);
function exercise(scenario) {
    const c = new Clock();
    const m = new Monitor(() => c.time);
    const results = [];
    let requests = 0,
        opens = 0,
        closes = 0,
        scans = 0,
        cancelled = 0,
        after;
    const emit = () => {
        m.put('speed', 0);
        m.put('engine', 0);
        m.put('selection', 3);
        m.put('state', 5);
        m.put('rpm', 65535);
        m.put('parkBrake', 'NICHT_CODIERT');
    };
    const o = {
        monitor: m,
        open(short) {
            assert(short);
            opens++;
            this.active = true;
        },
        close() {
            this.active = false;
            closes++;
            m.reset();
        },
        takeSnapshot(cb) {
            requests++;
            assert(this.active && m.canInspectPedals());
            if (scenario === 'stall') {
                after = cb;
                return;
            }
            if (scenario === 'during') {
                m.put('engine', 2);
                m.put('engine', 0);
            }
            cb(m.pedals.pages(m, { brakeA4A: { value: '5' } }));
        }
    };
    catalog.scan = (data, done) => {
        scans++;
        assert(data.accessOnly);
        data.sources.gas.access = 'notify only';
        if (scenario !== 'slow') done(scenario === 'failed' ? 'catalog unavailable' : null, data);
        let stopped = false;
        return () => {
            if (!stopped) cancelled++;
            stopped = true;
        };
    };
    const quick = new QuickCheck(o, c);
    quick.start((rows) => results.push(rows));
    if (scenario !== 'empty') emit();
    if (scenario === 'moving') m.put('speed', 3);
    if (scenario === 'brief') {
        m.put('speed', 1);
        m.put('speed', 0);
    }
    c.advance(200);
    if (scenario === 'cancel') quick.stop();
    if (scenario === 'conflict') m.put('state', 10);
    if (o.active) {
        m.connections.gas = 'no packets';
        for (let i = 0; i < 1000; i++) m.pedals.accept('brakeDsc', { statusBrakingDriver: 6 });
        if (scenario === 'change')
            for (const v of [6, 8, 6]) m.pedals.accept('brakeDsc', { statusBrakingDriver: v });
        if (scenario === 'invalid') {
            m.pedals.accept('gas', { qualifierActualValueAngleAcceleratorPedal: 0 });
            m.put('gas', 4095);
        }
    }
    for (let i = 0; i < 9; i++) {
        c.advance(1000);
        if (o.active && scenario !== 'empty') emit();
    }
    if (after) after([['late']]);
    assert.strictEqual(opens, 1);
    assert.strictEqual(closes, 1);
    assert(!o.active);
    assert.strictEqual(scans, cancelled);
    assert.strictEqual(c.tasks.length, 0);
    assert.strictEqual(m.pedals.brakeDsc, null);
    assert.strictEqual(results.length, scenario === 'cancel' ? 0 : 1);
    assert.strictEqual(requests, ['cancel', 'moving', 'brief', 'conflict', 'empty'].includes(scenario) ? 0 : 1);
    if (!results.length) return;
    const rows = results[0];
    assert.strictEqual(rows.length, 4);
    assert(rows.every((v) => typeof v === 'string' && v.length <= 60));
    if (['stall', 'moving', 'brief', 'during', 'empty', 'conflict'].includes(scenario)) {
        assert.strictEqual(rows[0], 'Check stopped');
        assert.strictEqual(rows[3], 'Polling off');
        return;
    }
    assert.strictEqual(rows[2], 'A4A read: 5 / no msgs');
    assert(rows[3].includes('Gear P / standby / RPM ? / park brake ?'));
    if (scenario === 'normal') assert.strictEqual(rows[0], 'Gas: notify only / no packets');
    if (scenario === 'invalid') assert.strictEqual(rows[0], 'Gas: notify only / invalid 4095 / q 0');
    if (scenario === 'change') assert(rows[1].includes('6 > 8 > 6 / 2 changes'));
    if (scenario === 'slow' || scenario === 'failed') assert(rows[0].includes('access unknown'));
}
for (const scenario of [
    'normal',
    'empty',
    'cancel',
    'moving',
    'brief',
    'during',
    'conflict',
    'stall',
    'change',
    'invalid',
    'slow',
    'failed'
])
    exercise(scenario);
catalog.scan = scan;

const settle = () => new Promise((r) => setImmediate(r));
async function integration() {
    const m = new Monitor();
    const calls = {},
        sinks = {},
        proxies = [];
    const sdk = {
        buildTypedProxy(name) {
            proxies.push(name);
            const p = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve() };
            for (const f in fields[name]) {
                const [key, member] = fields[name][f];
                p[f] = {
                    subscribe(fn) {
                        sinks[key] = (v) => fn({ [member]: v });
                    },
                    getValue() {
                        calls[key] = (calls[key] || 0) + 1;
                        return Promise.resolve({ [member]: key === 'parkBrake' ? 2 : 0 });
                    }
                };
            }
            return p;
        }
    };
    let reads = 0;
    catalog.scan = (data, cb) =>
        scan(data, cb, () => {
            reads++;
            const file = new PassThrough();
            file.setEncoding('utf8');
            file.end(
                JSON.stringify({
                    interfaces: {
                        'de.bmw.powertrain.AcceleratorPedal': {
                            fields: { AngleAcceleratorPedal: { notifier: { id: 7 } } }
                        }
                    }
                })
            );
            return file;
        });
    const o = new Observer(sdk, m);
    const quick = new QuickCheck(o);
    try {
        assert.strictEqual(proxies.length, 0);
        const result = new Promise((resolve) => quick.start(resolve));
        await settle();
        assert(!sinks.angle && !sinks.roll);
        assert.strictEqual(Object.keys(sinks).length, 10);
        sinks.selection(3);
        sinks.state(5);
        sinks.brakeDsc(8);
        const rows = await result;
        assert.strictEqual(reads, 1);
        assert.strictEqual(rows[0], 'Gas: notify only / no packets');
        assert.strictEqual(rows[2], 'A4A read: 0 / no msgs');
        assert.strictEqual(calls.rpm, 1);
        assert.strictEqual(calls.parkBrake, 1);
        assert.strictEqual(calls.brakeA4A, 1);
        assert(!calls.gas && !calls.brakeDsc);
        assert(!o.active && !o.timer && !quick.run);
        const previous = JSON.stringify(calls);
        for (let i = 0; i < 500; i++) {
            sinks.brakeDsc(1);
            o.poll();
        }
        await settle();
        assert.strictEqual(JSON.stringify(calls), previous);
        assert.strictEqual(m.pedals.brakeDsc, null);
        let cleared = 0;
        o.onConflict = () => cleared++;
        sinks.speed(0);
        assert.strictEqual(cleared, 0);
        sinks.speed(5);
        assert.strictEqual(cleared, 1);
        o.open();
        await settle();
        assert.strictEqual(Object.keys(sinks).length, 15);
        assert.strictEqual(new Set(proxies).size, proxies.length);
        console.log(
            'Quick check passed: zero reads on launch, timed stop, one access scan, separate brake read, no repeat reads after result, motion and cancel. Mock query counts',
            previous
        );
    } finally {
        quick.stop();
        o.close();
        catalog.scan = scan;
    }
}
integration().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
