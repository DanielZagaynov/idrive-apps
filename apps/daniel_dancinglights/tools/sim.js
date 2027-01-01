'use strict';
/**
 * Runs the real app on the PC against stand-ins for the oap-sdk, the page
 * and a G20 M340i's 20 lights (7 on bus 1, 13 on bus 2, 11-byte records, as
 * that car reports them). Each light command takes 200 ms, one at a time, as
 * on the car. Drives it and says what each light did and how fast.
 * It is not BMW's SDK, and not the car.
 *
 *   node tools/sim.js [--linked <mgu-store checkout>]   --linked: the bundle the Store's builder makes
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');
const Module = require('module');
const L = require('../src/lamps.js');
const { IFACE } = require('../src/link.js');

const APP = path.join(__dirname, '..'), read = (f) => JSON.parse(fs.readFileSync(path.join(APP, f), 'utf8'));
const manifest = read('mgu-app.json'), appDescription = read('package/rhmiData/application.json');
const ui = read('package/rhmiData/uiDescriptions/ID7/uiDescription.json');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dancing-'));
process.env.DANCING_DATA = path.join(tmp, 'data');
process.env.DANCING_SOMEIP = tmp;
fs.writeFileSync(path.join(tmp, IFACE.replace(/\./g, '_') + '.json'), '{}');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [], warnings = [];
const logger = { info: (m) => { if (process.env.VERBOSE) console.log('   ', m); }, warn: (m) => warnings.push(m), error: (m) => problems.push(m), debug() {} };

/* ---- the car's lights ---- */
const LOCS = [[0x0f, 0x0e, 0x0c, 0x12, 0x22, 0x10, 0x04], [0x15, 0x17, 0x13, 0x1d, 0x03, 0x08, 0x07, 0x05, 0x0b, 0x01, 0x21, 0x09, 0x02]];
const lamps = [];
LOCS.forEach((b, bus) => b.forEach((loc, i) => lamps.push(Object.assign(L.lamp(bus, i + 1, loc), { v: 'car' }))));
const car = { writes: 0, silent: false, busyNext: false, inFlight: 0, last: 0 };
function answer(sid, d) {
    if (sid === 0x22) {
        const bus = d[0] === 0xda ? 0 : 1;
        let b = [0x62].concat(d);
        for (let i = 0; i < 26; i++) b = b.concat(LOCS[bus][i] !== undefined ? [LOCS[bus][i], 0x78, 0, 0xfe, 0x64, 0, 0, 0, 0, 0, 3] : [0xff, 0xff, 0xff, 0xff, 0x7f, 3, 7, 7, 7, 7, 3]);
        return b.concat([2]);
    }
    const bus = d[0] === 0xda ? 0 : 1;
    lamps.filter((l) => l.bus === bus && (d[2] === 0 || l.nad === d[2])).forEach((l) => { l.v = d[3] ? (d[4] ? 'lit' : 'dark') : 'car'; });
    car.writes++;
    return [0x6e, d[0], d[1]];
}
let onReply;
const someip = { buildProxy: (cfg, inst) => {
    assert.strictEqual(inst, 'SystemFunctionsInternalTasuInst1');
    return Promise.resolve({ init: () => Promise.resolve(), isAvailable: () => true, subscribeToAvailability: (f) => f(true),
        subscribe: (o) => { assert.strictEqual(o.name, 'sendTasuResponse'); onReply = o.onReceive; return Promise.resolve(); },
        callMethod: (name, q) => {
            assert.strictEqual(name, 'sendTasuRequest');
            assert.strictEqual(q.targetAddress, 0x40); assert.strictEqual(q.udsDataLength, q.udsData.length);
            if (car.busyNext) { car.busyNext = false; return Promise.resolve({ TasuErrorEnum: 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED' }); }
            if (car.inFlight) problems.push('two requests at once');
            car.inFlight++; car.last = Date.now();
            const d = Array.from(q.udsData);
            setTimeout(() => {
                car.inFlight--;
                if (car.silent) return;
                // another app's answer first: it must be ignored
                onReply({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x62, 1, 2]), errorCode: 'NO_ERROR' });
                onReply({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x40, 0, 0].concat(answer(q.serviceID, d))), errorCode: 'NO_ERROR' });
            }, 200);
            return Promise.resolve({ TasuErrorEnum: 'NO_ERROR' });
        } });
} };

/* ---- the signals and the page ---- */
const subs = {}, values = {};
const send = (f, v) => { values[f] = v; (subs[f] || []).forEach((s) => s(v)); };
const rpm = (v) => send('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: v * 4 });
const mph = (v) => send('statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(v * 1.609344 * 64) });
const pedal = (v) => send('AngleAcceleratorPedal', { actualValueAngleAcceleratorPedal: v });
const state = (v) => send('VehicleCondition', { statusConditionVehicle: v });
const asked = read('package/manifest.json').proxies;
const someipBuilders = { buildTypedProxy: (iface) => {
    const p = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve(), shutdown() {} };
    Object.keys(asked[iface].attributes).forEach((f) => { p[f] = { subscribe: (fn) => { (subs[f] = subs[f] || []).push(fn); return Promise.resolve(); },
        getValue: () => (values[f] ? Promise.resolve(values[f]) : Promise.reject(new Error('none'))) }; });
    return Promise.resolve(p);
} };
const byName = {}, shown = {};
let pushed = false, tile = null, inited = false, entry = null;
Object.keys(ui.containers).forEach((cid) => {
    const c = ui.containers[cid], st = byName[c.name] = new EventEmitter();
    st.updateResources = () => { pushed = true; return Promise.resolve(); };
    Object.keys(c.components).forEach((id) => {
        const d = c.components[id], comp = byName[d.name] = new EventEmitter();
        comp.getId = () => Number(id);
        comp.setValue = (r, cell, v) => { if (!(cell in d.rows[0])) return Promise.reject(new Error(`${d.name} has no ${cell}`)); shown[d.name] = v; return Promise.resolve(); };
    });
});
const rhmi = new EventEmitter();
Object.assign(rhmi, { getByName: (n) => byName[n] || null, mapEntryState: (u, s) => { entry = s; return Promise.resolve(); },
    openEntryState: () => { entry.emit('visible', { visible: true }); return Promise.resolve(); } });
let app;
class OnlineApp extends EventEmitter {
    constructor() { super(); app = this; this.rhmiApplication = rhmi; this.appDescription = appDescription; this.startReason = 'AUTOSTART'; }
    start() { setImmediate(() => this.emit('initialized')); return Promise.resolve(); }
    initialized() { inited = true; return Promise.resolve(); }
    registerActive() {} registerHmiVisible() {} unregisterHmiVisible() {}
    getLastExecutedEntryPointUuid() { return null; }
    destroyBundles() { return Promise.resolve(); }
    getEntryPoints() { return appDescription.application.entryPoints.map((d) => ({ getDescription: () => d, init: () => Promise.resolve(),
        setAvailability: (s) => { if (!pushed) problems.push('tile enabled before the page rows were pushed (black page)'); tile = s; return Promise.resolve(); } })); }
}
const stubs = { 'oap-sdk/src/core/OnlineApp.js': OnlineApp, 'oap-sdk/src/logging/logging': { getSDKLogger: () => logger }, 'oap-sdk/src/someip/someipBuilders': someipBuilders, someip };
const load = Module._load;
Module._load = function (r) { return Object.prototype.hasOwnProperty.call(stubs, r) ? stubs[r] : load.apply(this, arguments); };

/* ---- helpers ---- */
const ring = (n) => lamps.filter((l) => l.ring === n);
const lit = () => lamps.filter((l) => l.v === 'lit').length;
const reach = () => [1, 2, 3, 4].map((n) => { const r = ring(n); return `${r.filter((l) => l.v === 'lit').length}/${r.length}`; }).join(' ');
const upTo = (n) => lamps.every((l) => l.v === (l.ring <= n ? 'lit' : 'dark'));
async function until(what, fn, max) {
    const t = Date.now();
    while (!fn()) { if (Date.now() - t > max) { problems.push(`${what}: not within ${max} ms (rings lit ${reach()})`); return; } await sleep(10); }
    console.log(`  ${what.padEnd(58)} ${String(Date.now() - t).padStart(5)} ms   rings lit ${reach()}`);
}
const ok = (c, what) => { if (c) console.log(`  ${what}`); else problems.push(what); };
/* rpm moving over ms, a sample every 50 ms */
async function rev(from, to, ms) { for (let t = 0; t <= ms; t += 50) { rpm(from + (to - from) * t / ms); await sleep(50); } }
const press = (n) => byName[n].emit('action', {});

function entryFile() {
    const i = process.argv.indexOf('--linked');
    if (i < 0) return path.join(APP, manifest.modules[0]);
    const store = path.resolve(process.argv[i + 1]), linker = require(path.join(store, 'tools/oap_link.js'));
    const fixture = require(path.join(store, 'tools/test/synthetic_donor.js')).bundle(), start = fixture.indexOf('({1:[function(');
    assert(start > 0);
    global.stubs = stubs;
    const deps = {}, mods = manifest.sdk.map((n, k) => { deps[n] = k + 2; return `${k + 2}:[function(require,module,exports){module.exports=global.stubs[${JSON.stringify(n)}];},{}]`; });
    mods.unshift(`1:[function(require,module,exports){},${JSON.stringify(deps)}]`);
    const donor = path.join(tmp, 'donor.js'), tgz = path.join(tmp, 'app.tgz');
    fs.writeFileSync(donor, `${fixture.slice(0, start)}({${mods.join(',')}},{},[1]);\n`);
    linker.build(APP, tgz, { donors: [donor] });
    const js = path.join(tmp, 'app.js');
    fs.writeFileSync(js, linker.untar(fs.readFileSync(tgz)).find((f) => f.name === 'javascript/app.js').data);
    console.log('  (the bundle the Store\'s builder makes)');
    return js;
}

async function main() {
    console.log(`${manifest.id} ${manifest.version}, a simulated M340i`);
    require(entryFile());
    await sleep(100);
    ok(inited && tile === 'ENABLED' && pushed, 'the tile is ready and the page has its rows');
    state(5); rpm(0); mph(0); pedal(0);
    await sleep(900);
    ok(!car.last && lamps.every((l) => l.v === 'car'), 'engine off: nothing sent, the car\'s own light');
    await rhmi.openEntryState('x'); await sleep(50);
    ok(/Ready/.test(shown.dancinglightsStatus), `page: "${shown.dancinglightsStatus}"`);

    state('FAHREN'); rpm(750);
    await until('engine on: 20 lights found, all dark', () => upTo(0), 4000);
    ok(JSON.parse(fs.readFileSync(path.join(process.env.DANCING_DATA, 'settings.json'), 'utf8')).lamps.length === 20, 'the 20 lights are remembered for the next start');
    car.busyNext = true; pedal(300);
    await rev(750, 1450, 600);
    await until('light press, 1450 rpm: the centre', () => upTo(1), 1500);
    await rev(1450, 2000, 500);
    await until('2000 rpm: the whole dash', () => upTo(2), 2000);
    pedal(4000);
    const t = Date.now(); rev(2000, 5500, 700);
    await until('slammed: everywhere', () => upTo(4), 2500);
    ok(Date.now() - t < 1300, `from the slam to everywhere: ${Date.now() - t} ms`);
    pedal(0);
    await until('let go at 5500 rpm: back to the centre', () => upTo(1), 1500);
    await rev(5500, 750, 600);
    await until('idling: dark', () => upTo(0), 1500);
    mph(82); rpm(1900); pedal(0);
    await until('82 mph, foot off: everywhere', () => upTo(4), 1500);
    mph(78); await sleep(700); ok(upTo(4), '78 mph: still everywhere');
    mph(70); await until('70 mph: back to the centre', () => upTo(1), 1500);
    ok(/Dancing: centre. 20 lights/.test(shown.dancinglightsStatus) || (await sleep(600), /Dancing: centre. 20 lights/.test(shown.dancinglightsStatus)), `page: "${shown.dancinglightsStatus}"`);

    rpm(750); mph(0); await until('stopped: dark', () => upTo(0), 1500);
    const w0 = car.writes; await sleep(1500); ok(car.writes === w0, 'steady: nothing sent');
    press('dancinglightsToggle'); await until('Turn off: the car\'s own light', () => lamps.every((l) => l.v === 'car'), 2000);
    press('dancinglightsShow'); await until('Show me: everywhere at its peak', () => upTo(4), 9500);
    await until('Show me over: the car\'s own light', () => lamps.every((l) => l.v === 'car'), 8000);
    press('dancinglightsToggle'); await until('Turn on: dark again', () => upTo(0), 2000);

    state(12); rpm(0); await until('engine off: the car\'s own light', () => lamps.every((l) => l.v === 'car'), 2000);
    await sleep(900); const last = car.last; await sleep(1200); ok(car.last === last, 'then nothing sent, so the car can sleep');

    state(10); rpm(3000); mph(30); await until('driving again: found at once from memory', () => lit() > 0, 1500);
    car.silent = true; rpm(750); await sleep(7500);
    ok(/not taking light changes/.test(shown.dancinglightsStatus) || warnings.length > 0, 'a car that stops answering: a pause and a warning');
    car.silent = false;
    ok(problems.length === 0, 'no request overlapped another');
    app.emit('shutdown', 'test'); await sleep(10);
}
const exit = process.exit;
let code = 0;
process.exit = () => {
    if (!lamps.every((l) => l.v === 'car')) problems.push('shutdown left lights changed');
    else console.log('  shut down: the car\'s own light');
    done();
};
function done() {
    if (problems.length) { console.log(problems.map((p) => `  FAIL ${p}`).join('\n')); code = 1; } else console.log('  ok');
    try { fs.rmdirSync(tmp, { recursive: true }); } catch (e) { /* temp */ }
    exit(code);
}
main().catch((e) => { problems.push(e.stack); done(); });
