'use strict';
/**
 * link.js - requests to the car's body controller through the head unit's
 * own diagnostic transport (InternalTasu), one at a time.
 *
 * Follows kit/runtime/diag.js and signals.js of idrive7-apps, Copyright (c)
 * 2026 cauliflowermossgrape, MIT License (LICENSE-idrive7-apps.txt).
 *
 * Only two services can leave here: 22 (read) and 2E (write), and only with
 * the interior light identifiers in lamps.js. Everything else throws.
 */
const fs = require('fs');
const path = require('path');
const { BUSES } = require('./lamps.js');

const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const TESTER = 0xf2, BODY = 0x40;
const BUSY_TRIES = 10, BUSY_MS = 20;

/* The car's own SOME/IP module: not part of the oap-sdk, so not a name the
 * Store's linker knows. The bundle hands a name it does not have to the
 * car's require, which is how the oap-sdk itself gets it. */
const carRequire = require;
const NATIVE = 'someip';

const bytes = (b) => (b && b.data ? bytes(b.data) : b && typeof b.length === 'number' ? Array.prototype.slice.call(b) : []);
/* The native calls run from a fresh tick: inside a promise chain next to the SDK's own they can deadlock. */
const tick = (fn) => new Promise((resolve, reject) => setImmediate(() => {
    try { Promise.resolve(fn()).then(resolve, reject); } catch (e) { reject(e); }
}));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function allowed(sid, data) {
    const id = (x) => data[0] === x[0] && data[1] === x[1];
    return (sid === 0x22 && data.length === 2 && BUSES.some((b) => id(b.read))) ||
        (sid === 0x2e && data.length === 9 && BUSES.some((b) => id(b.write)));
}

class Link {
    constructor(logger, someip) {
        this.log = logger; this.someip = someip || null;
        this.proxy = null; this.available = false; this.waiting = null;
    }

    open() {
        const file = IFACE.replace(/\./g, '_') + '.json';
        const dir = process.env.DANCING_SOMEIP || path.join(__dirname, '..', '..', 'someipInterfaces');
        return tick(() => {
            const cfg = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
            if (!this.someip) this.someip = carRequire(NATIVE);
            return this.someip.buildProxy(cfg, INSTANCE);
        }).then((p) => tick(() => p.init()).then(() => p))
            .then((p) => tick(() => p.subscribe({ name: 'sendTasuResponse', onReceive: (v) => this._reply(v) }))
                .then(() => tick(() => p.subscribeToAvailability((a) => { this.available = !!a; })))
                .then(() => {
                    if (p.isAvailable && p.isAvailable()) this.available = true;
                    this.proxy = p;
                    this.log.info(`light link ready (available ${this.available})`);
                }));
    }

    _reply(v) {
        const b = bytes(v && v.udsResponse), w = this.waiting;
        // a 9-byte header: [2] 7F refused by the transport, [6] the unit that answered; then its answer
        if (!w || b.length < 10 || b[2] === 0x7f || b[6] !== BODY) return;
        const u = b.slice(9);
        if (u[0] === 0x7f && u[1] === w.sid) {
            if (u[2] === 0x78) w.more();              // still working on it
            else w.done(u);
        } else if (u[0] === w.sid + 0x40 && u[1] === w.data[0] && u[2] === w.data[1]) w.done(u);
    }

    /* -> the body controller's answer (6E.. / 62.. or 7F..), null when none came. */
    request(sid, data, ms, pendingMs) {
        if (!allowed(sid, data)) return Promise.reject(new Error('not an interior light request'));
        if (!this.proxy) return Promise.reject(new Error('no light link'));
        if (this.waiting) return Promise.reject(new Error('one request at a time'));
        let timer;
        const answer = new Promise((resolve) => {
            const done = (u) => { clearTimeout(timer); this.waiting = null; resolve(u); };
            const arm = (t) => { clearTimeout(timer); timer = setTimeout(() => done(null), t); };
            this.waiting = { sid, data, done, more: () => arm(pendingMs || ms), arm };
        });
        const w = this.waiting;
        const send = (attempt) => tick(() => this.proxy.callMethod('sendTasuRequest', {
            sourceAddress: TESTER, targetAddress: BODY, serviceID: sid, subroutineID: 0,
            udsDataLength: data.length, udsData: Buffer.from(data), deadlockTime: 0
        }, 5000)).then((r) => {
            const verdict = r && typeof r === 'object' ? r.TasuErrorEnum || Object.keys(r).map((k) => r[k]).find((x) => typeof x === 'string') : r;
            const s = verdict === undefined || verdict === null ? 'NO_ERROR' : String(verdict);
            if (/^(NO_ERROR|REQUEST_PENDING|0|1)$/.test(s)) return undefined;
            if (!/NOT_ACCEPTED|BUSY/i.test(s) || attempt >= BUSY_TRIES) throw new Error(`transport: ${s}`);
            return wait(BUSY_MS * (attempt + 1)).then(() => send(attempt + 1));
        });
        return send(0).then(() => {
            if (this.waiting === w) w.arm(ms);
            return answer;
        }, (e) => { w.done(null); throw e; });
    }
}

module.exports = { Link, IFACE, INSTANCE, allowed };
