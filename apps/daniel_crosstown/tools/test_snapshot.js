'use strict';
const assert = require('assert');
const { Monitor, Observer } = require('../src/monitor.js');
const settle = () => new Promise((r) => setImmediate(r));
async function test() {
    let now = 10000,
        calls = 0,
        resolveRead,
        send,
        handler;
    const m = new Monitor(() => now);
    const sdk = {
        buildTypedProxy(name) {
            const proxy = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve() };
            if (name === 'de.bmw.infotainment.vehicle.A4A') {
                proxy.statusA4AFDRControl = {
                    subscribe(fn) {
                        send = fn;
                    },
                    getValue() {
                        calls++;
                        return handler();
                    }
                };
            }
            return proxy;
        }
    };
    const o = new Observer(sdk, m);
    const request = (ms) => new Promise((r) => o.takeSnapshot(r, ms));
    const setup = () => {
        m.put('state', 5);
        m.put('selection', 3);
        m.put('engine', 0);
        m.put('rpm', 65535);
        m.put('speed', 0);
        m.put('parkBrake', 'NICHT_CODIERT');
    };
    const raw = (v) => ({ statusBrakingDriver: v });
    try {
        o.open();
        await settle();
        assert.deepStrictEqual(await request(), []);
        setup();
        for (let i = 0; i < 30; i++) o.poll();
        await settle();
        assert.strictEqual(calls, 0);
        handler = () => Promise.resolve(raw(0));
        const first = await request();
        assert.strictEqual(calls, 1);
        assert.strictEqual(first[0][3], 'A4A read: 0 / no msgs');
        assert.strictEqual(m.pedals.brakeA4A, null);
        assert.strictEqual(m.value('parkBrake'), null);
        assert.strictEqual(m.rows(null)[2], 'Live inputs hidden');
        for (const v of [null, {}, { controlFunctionBrakeLight: 7 }]) {
            handler = () => v;
            assert((await request())[0][3].includes('no member'));
        }
        handler = () => {
            throw Error('unavailable');
        };
        assert((await request())[0][3].includes('failed'));
        handler = () => Promise.reject(Error('read failed'));
        assert((await request())[0][3].includes('failed'));
        handler = () =>
            new Promise((r) => {
                resolveRead = r;
            });
        const blocked = await request(15);
        assert.strictEqual(blocked[0][3], 'A4A read: timeout / no msgs');
        const n = calls;
        assert.strictEqual((await request())[0][3], 'A4A read: busy / no msgs');
        assert.strictEqual(calls, n);
        resolveRead(raw(4));
        await settle();
        assert.strictEqual(blocked[0][3], 'A4A read: timeout / no msgs');
        assert.strictEqual(m.pedals.brakeA4A, null);
        const fresh = request();
        await settle();
        send(raw(11));
        resolveRead(raw(3));
        const summary = await fresh;
        assert.strictEqual(summary[0][3], 'A4A read: 3 / msg 11');
        assert.strictEqual(m.pedals.brakeA4A.value, 11);
        assert.strictEqual(m.pedals.brakeA4A.packets, 1);
        send(raw(7));
        assert.strictEqual(summary[0][3], 'A4A read: 3 / msg 11');
        handler = () => raw(7);
        assert.strictEqual((await request())[0][3], 'A4A read: 7 / msg 11 > 7');
        handler = () =>
            new Promise((r) => {
                resolveRead = r;
            });
        const lost = request();
        await settle();
        m.put('speed', 1);
        resolveRead(raw(14));
        assert.deepStrictEqual(await lost, []);
        const count = calls;
        assert.deepStrictEqual(await request(), []);
        assert.strictEqual(calls, count);
        setup();
        const old = request();
        await settle();
        now += 1600;
        resolveRead(raw(4));
        assert((await old)[0][3].includes('timeout'));
        setup();
        let delivered = false;
        o.takeSnapshot(() => {
            delivered = true;
        });
        await settle();
        o.close();
        o.open();
        setup();
        resolveRead(raw(4));
        await settle();
        assert.strictEqual(delivered, false);
        assert.strictEqual(m.pedals.brakeA4A, null);
        const before = calls;
        o.takeSnapshot(() => {
            delivered = true;
        });
        o.cancelSnapshot();
        await settle();
        assert.strictEqual(calls, before);
        assert.strictEqual(delivered, false);
        delete o.snapshotFields.brakeA4A.getValue;
        assert((await request())[0][3].includes('unavailable'));
        console.log(
            'On-demand A4A, independent replies, timeout, failure, late data, motion, cancel and reopen passed'
        );
    } finally {
        o.close();
    }
}
test().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
