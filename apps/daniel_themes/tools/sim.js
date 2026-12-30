'use strict';
/**
 * Runs the app (src/themes.js and the real lib/cluster_render_client.js) on
 * the desktop against stand-ins for cluster-render, the car and the HMI,
 * and writes what the cluster would show as PNGs in sim-out/:
 *
 *  - cluster-render: a socket server that speaks PROTOCOL.md's framing
 *    (hello, layer, set, drop, F frames: whole and in rects), refuses what
 *    the service would (a frame of the wrong size, an unknown ref, a message
 *    over 5,529,664 bytes), and composes the visible layers as the service
 *    places them: rect, z, rotation and scale about the pivot, bilinear;
 *  - the car: typed proxies for Vehicle2, CDS and VehicleInformation that
 *    notify on change and answer reads, raw values scaled as the car sends
 *    them; it can go silent (reads fail, nothing notified);
 *  - the HMI: the app's own uiDescription, as tools/sim.js in daniel_hello.
 *
 * It is NOT the car or the real service: it checks the app's logic, its
 * protocol and where its layers land, not how the cluster draws them.
 *
 *   node tools/sim.js
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const EventEmitter = require('events');
const Module = require('module');
const { encode } = require('./pngenc.js');
const { decode } = require('../src/png.js');
const { samplePicture } = require('../src/gallery.js');
const { LABELS, markerPose } = require('../src/gauges.js');

const APP = path.join(__dirname, '..');
const linked = process.argv.indexOf('--linked') >= 0;
const startup = process.argv.indexOf('--startup') >= 0;
const music = process.argv.indexOf('--music') >= 0;
const background = music || process.argv.indexOf('--background') >= 0;
const earlyTap = process.argv.indexOf('--early-tap') >= 0;
const slowHmi = process.argv.indexOf('--slow-hmi') >= 0;
const silentEntry = process.argv.indexOf('--silent-entry') >= 0;
const scenario = (process.argv.find(s => s.indexOf('--case=') === 0) || '').slice(7);
let openCount = 0, mapCount = 0, initCount = 0, onDisplay = false;
const OUT = path.join(APP, 'sim-out');
const PIPE = process.platform === 'win32' ? `\\\\.\\pipe\\daniel_themes_sim_${process.pid}` : path.join(os.tmpdir(), `daniel_themes_sim_${process.pid}.sock`);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'themes-sim-'));
process.env.CLUSTER_RENDER_SOCKET = PIPE;
process.env.MGU_RENDERD_SOCKET = PIPE + '_native_only';
process.env.THEMES_DATA = DATA;
if (background) fs.writeFileSync(path.join(DATA,'settings.json'),JSON.stringify({theme:'christmas',enabled:true,wheelMenu:true,gaugeMode:'fill',glow:true}));
const modeCases = {
    'legacy-off': [{glow:false}, 'needle'],
    'legacy-on': [{glow:true}, 'both'],
    'saved-fill': [{gaugeMode:'fill',glow:true}, 'fill'],
    'saved-needle': [{gaugeMode:'needle',glow:false}, 'needle'],
    'bad-mode': [{gaugeMode:'wrong'}, 'both']
};
if (modeCases[scenario]) fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify(modeCases[scenario][0]));
process.env.THEMES_ASSETS = path.join(APP, 'package', 'assets');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

const problems = [];
const log = [];
const fail = (m) => problems.push(m);

/* ---- cluster-render stand-in ---- */
const MAX_MESSAGE = 5529664;
const layers = new Map();
const stats = { json: 0, frames: 0, frameBytes: 0, hellos: 0 };
const sockets = new Set();
let targetState = '';

function sendJson(sock, obj) {
    const b = Buffer.from(JSON.stringify(obj), 'utf8'), m = Buffer.alloc(5 + b.length);
    m.writeUInt32LE(b.length + 1, 0); m[4] = 0x4a; b.copy(m, 5);
    sock.write(m);
}

function updateTarget(sock) {
    const want = Array.from(layers.values()).some((l) => l.visible && l.have);
    const st = want ? 'shown' : 'released';
    if (st !== targetState) { targetState = st; sendJson(sock, { ev: 'target', target: 'panel', state: st, holder: '', reason: '' }); }
}

function handle(sock, type, body) {
    if (type === 0x4a) {
        stats.json++;
        let m;
        try { m = JSON.parse(body.toString('utf8')); } catch (e) { fail('a J message is not JSON'); return; }
        if (m.op === 'hello') {
            stats.hellos++;
            layers.clear(); targetState = '';
            if (m.proto !== 1) fail(`hello proto ${m.proto}`);
            sendJson(sock, { ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:800x480' });
        } else if (m.op === 'layer') {
            if (m.target !== 'panel') fail(`layer ${m.ref} on ${m.target}, not panel`);
            if (m.kind !== 'image') fail(`layer ${m.ref} is ${m.kind}`);
            if (!(m.iw > 0 && m.ih > 0 && m.iw <= 1920 && m.ih <= 720)) fail(`layer ${m.ref} image ${m.iw}x${m.ih}`);
            layers.set(m.ref, { ref: m.ref, x: m.x, y: m.y, w: m.w, h: m.h, z: m.z || 0, iw: m.iw, ih: m.ih, cls: m.class,
                visible: m.visible === undefined ? 1 : m.visible, rotate: m.rotate || 0, sx: m.sx === undefined ? 1 : m.sx, sy: m.sy === undefined ? 1 : m.sy,
                px: m.px === undefined ? m.w / 2 : m.px, py: m.py === undefined ? m.h / 2 : m.py, img: Buffer.alloc(m.iw * m.ih * 4), have: false });
            sendJson(sock, { ev: 'layer', ref: m.ref, state: 'waiting' });
        } else if (m.op === 'set') {
            const l = layers.get(m.ref);
            if (!l) { fail(`set on unknown ref ${m.ref}`); return; }
            ['visible', 'rotate', 'sx', 'sy', 'px', 'py', 'x', 'y', 'w', 'h', 'z'].forEach((k) => { if (m[k] !== undefined) l[k] = m[k]; });
        } else if (m.op === 'drop') layers.delete(m.ref);
        else fail(`unexpected op ${m.op}`);
        updateTarget(sock);
    } else if (type === 0x46) {
        stats.frames++; stats.frameBytes += body.length;
        const ref = body.readUInt32LE(0), n = body.readUInt16LE(12), l = layers.get(ref);
        if (!l) { fail(`frame for unknown ref ${ref}`); return; }
        let off = 14 + n * 8;
        if (n === 0) {
            const need = l.iw * l.ih * 4;
            if (body.length - off !== need) { fail(`whole frame for ${ref}: ${body.length - off} bytes, not ${need}`); return; }
            body.copy(l.img, 0, off, off + need);
        } else {
            for (let i = 0; i < n; i++) {
                const x = body.readUInt16LE(14 + i * 8), y = body.readUInt16LE(16 + i * 8), w = body.readUInt16LE(18 + i * 8), h = body.readUInt16LE(20 + i * 8);
                if (x + w > l.iw || y + h > l.ih) { fail(`rect ${x},${y} ${w}x${h} outside ${l.iw}x${l.ih}`); return; }
                for (let r = 0; r < h; r++) { body.copy(l.img, ((y + r) * l.iw + x) * 4, off, off + w * 4); off += w * 4; }
            }
            if (off !== body.length) fail(`frame for ${ref}: ${body.length - off} bytes left over`);
        }
        l.have = true;
        updateTarget(sock);
    } else fail(`unexpected message type ${type}`);
}

const server = net.createServer((sock) => {
    sockets.add(sock);
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 5) {
            const len = buf.readUInt32LE(0);
            if (len < 1 || len > MAX_MESSAGE) { fail(`message of ${len} bytes`); sock.destroy(); return; }
            if (buf.length < 4 + len) break;
            const type = buf[4], body = buf.slice(5, 4 + len);
            buf = buf.slice(4 + len);
            handle(sock, type, body);
        }
    });
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => {});
});

/* What the panel shows: black, then every visible layer that has pixels, by z. */
function compose() {
    /* Under the panel: BMW's own cluster (its map, gauges, bottom bar), drawn
     * here as a dim blue checkerboard, so the pictures show where it comes through. */
    const W = 1920, H = 720, out = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4, v = ((x >> 6) + (y >> 6)) & 1 ? 70 : 40;
        out[o] = v; out[o + 1] = v + 10; out[o + 2] = v + 40; out[o + 3] = 255;
    }
    Array.from(layers.values()).filter((l) => l.visible && l.have).sort((a, b) => a.z - b.z || a.ref - b.ref).forEach((l) => {
        // For a 1:1 plate the bilinear weights are exactly [1, 0, 0, 0].
        // Don't make four arrays per pixel while testing the live signal timers.
        if (!l.rotate && l.sx === 1 && l.sy === 1 && l.iw === l.w && l.ih === l.h &&
            Number.isInteger(l.x) && Number.isInteger(l.y) && l.x >= 0 && l.y >= 0 &&
            l.x + l.w <= W && l.y + l.h <= H) {
            for (let y = 0; y < l.h; y++) {
                let src = y * l.w * 4, dst = ((y + l.y) * W + l.x) * 4;
                for (let x = 0; x < l.w; x++, src += 4, dst += 4) {
                    const a = l.img[src + 3] / 255;
                    if (!a) continue;
                    for (let j = 0; j < 3; j++) out[dst+j] = Math.round(l.img[src+j]*a + out[dst+j]*(1-a));
                }
            }
            return;
        }
        const th = l.rotate * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), ox = l.x + l.px, oy = l.y + l.py;
        const kx = l.iw / l.w, ky = l.ih / l.h;
        const corners = [[0, 0], [l.w, 0], [0, l.h], [l.w, l.h]].map((p) => {
            const dx = (p[0] - l.px) * l.sx, dy = (p[1] - l.py) * l.sy;
            return [ox + dx * c - dy * s, oy + dx * s + dy * c];
        });
        const x0 = Math.max(0, Math.floor(Math.min.apply(null, corners.map((p) => p[0])))), x1 = Math.min(W, Math.ceil(Math.max.apply(null, corners.map((p) => p[0]))));
        const y0 = Math.max(0, Math.floor(Math.min.apply(null, corners.map((p) => p[1])))), y1 = Math.min(H, Math.ceil(Math.max.apply(null, corners.map((p) => p[1]))));
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const dx = x + 0.5 - ox, dy = y + 0.5 - oy;
            const lx = (dx * c + dy * s) / l.sx + l.px, ly = (-dx * s + dy * c) / l.sy + l.py;
            const u = lx * kx - 0.5, v = ly * ky - 0.5;
            if (u < -0.5 || v < -0.5 || u > l.iw - 0.5 || v > l.ih - 0.5) continue;
            const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0, px = [0, 0, 0, 0];
            [[u0, v0, (1 - fu) * (1 - fv)], [u0 + 1, v0, fu * (1 - fv)], [u0, v0 + 1, (1 - fu) * fv], [u0 + 1, v0 + 1, fu * fv]].forEach((q) => {
                const qx = Math.min(l.iw - 1, Math.max(0, q[0])), qy = Math.min(l.ih - 1, Math.max(0, q[1])), o = (qy * l.iw + qx) * 4, a = l.img[o + 3] / 255 * q[2];
                px[0] += l.img[o] * a; px[1] += l.img[o + 1] * a; px[2] += l.img[o + 2] * a; px[3] += a;
            });
            if (px[3] <= 0) continue;
            const o = (y * W + x) * 4, a = px[3];
            for (let j = 0; j < 3; j++) out[o + j] = Math.round(px[j] + out[o + j] * (1 - a));
        }
    });
    return out;
}

function snapshot(name) {
    // PNG composition can block this single-process simulator longer than
    // the vehicle signal expiry. Keep all wire checks in a headless run.
    if (process.argv.indexOf('--no-shots') >= 0) return 'checked ' + name;
    fs.writeFileSync(path.join(OUT, name), encode(1920, 720, compose()));
    return path.join('sim-out', name);
}

/* ---- the car stand-in ---- */
const car = { online: true, v: {} };
/* notifyOnly: the manifest asks for the field with "s" (the car's interface
 * database has no getter for it), so every read is refused */
class Attr {
    constructor(get, notifyOnly) { this.get = get; this.subs = []; this.notifyOnly = !!notifyOnly; }
    subscribe(fn) { this.subs.push(fn); return Promise.resolve(); }
    getValue() {
        if (this.notifyOnly) { fail('tried to read a subscription-only field'); return Promise.reject(new Error('no getter')); }
        if (!car.online) return Promise.reject(new Error('timeout'));
        const v = this.get();
        return v === undefined ? Promise.reject(new Error('no value yet')) : Promise.resolve(v);
    }
    notify() { const v = this.get(); if (car.online && v !== undefined) this.subs.forEach((f) => f(v)); }
}
const attrs = {
    statusCarSpeed2: new Attr(() => (car.v.speedKmh === undefined ? undefined : { speedVehicleCentreOfGravity: Math.round(car.v.speedKmh / 0.015625) })),
    statusEngineSpeed2: new Attr(() => (car.v.rpm === undefined ? undefined : { actualValueRPMEngineCrankshaft: Math.round(car.v.rpm / 0.25) })),
    statusGearboxDrive: new Attr(() => (car.v.stage === undefined ? undefined : { statusActualStageDrive: car.v.stage, statusActualGearDrive: car.v.gearWire }), true),
    DataPowerTrain2: new Attr(() => undefined, true),
    dataDisplayGearbox: new Attr(() => car.v.program === undefined ? undefined : { displayProgramGearbox: car.v.program }, true),
    statusSpecialFunctionButton: new Attr(() => car.v.menu, true),
    statusRotarySteps: new Attr(() => car.v.steps, true),
    statusRotaryPress: new Attr(() => car.v.press, true),
    statusRangeTankStatus: new Attr(() => (car.v.fuelL === undefined ? undefined : { fluidLevelFuelTank: car.v.fuelL, range: car.v.rangeKm })),
    statusEngineTemperature: new Attr(() => (car.v.oilC === undefined ? undefined : { temperatureEngineOilDrive: car.v.oilC + 48, temperatureEngineDrive: car.v.oilC + 40 }))
};
const IFACES = {
    'de.bmw.infotainment.vehicle.Vehicle2': ['statusCarSpeed2'],
    'de.bmw.infotainment.vehicle.CDS': ['statusEngineSpeed2', 'statusEngineTemperature'],
    'de.bmw.infotainment.KombiIF': ['statusRangeTankStatus'],
    'de.bmw.infotainment.misc.MDrive': ['dataDisplayGearbox'],
    'de.bmw.infotainment.controlelements.SteeringWheelPushButton': ['statusSpecialFunctionButton', 'statusRotarySteps', 'statusRotaryPress'],
    'de.bmw.infrastructure.VehicleInformation': ['statusGearboxDrive', 'DataPowerTrain2']
};
const someipBuilders = {
    buildTypedProxy(iface, instance) {
        if (!IFACES[iface]) return Promise.reject(new Error(`no proxy for ${iface}`));
        if (instance !== '1') fail(`proxy ${iface} instance ${instance}`);
        const p = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve(), shutdown() {} };
        IFACES[iface].forEach((n) => { p[n] = attrs[n]; });
        return Promise.resolve(p);
    }
};
function drive(v) { Object.assign(car.v, v); Object.keys(attrs).forEach((k) => attrs[k].notify()); }

/* ---- the HMI and oap-sdk stand-ins ---- */
const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'mgu-app.json'), 'utf8'));
const pkgDir = path.join(APP, manifest.tree);
const appDescription = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'application.json'), 'utf8'));
const ui = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'uiDescriptions', 'ID7', 'uiDescription.json'), 'utf8'));
const texts = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'variantGroups', 'Common', 'texts', 'en_GB.json'), 'utf8'));
const logger = {
    info: (m) => log.push(`info  ${m}`), warn: (m) => log.push(`warn  ${m}`),
    error: (m) => { log.push(`error ${m}`); fail(m); }, debug: () => {}
};
const byName = {}, shown = {};
/* The HMI has none of a page's rows until the app pushes them with the
 * state's updateResources(): opened before that, the page is black. */
const pushed = new Set(), openedBlank = [];
let refusePush = 1;                     // this many pushes fail first (an HMI still starting)
Object.keys(ui.containers).forEach((cid) => {
    const c = ui.containers[cid], state = new EventEmitter();
    state.getId = () => Number(cid); state.name = c.name; byName[c.name] = state;
    state.updateResources = () => {
        if (refusePush > 0) {
            refusePush--;
            if(slowHmi) return new Promise(()=>{});
            return Promise.reject(new Error('HMI not ready'));
        }
        pushed.add(c.name);
        return Promise.resolve();
    };
    Object.keys(c.components).forEach((id) => {
        const desc = c.components[id], comp = new EventEmitter(), row = desc.rows[0] || {};
        comp.getId = () => Number(id);
        shown[desc.name] = {};
        Object.keys(row).forEach((cell) => { const v = row[cell]; shown[desc.name][cell] = v.type === 'StringId' ? texts[v.value] : v.value; });
        comp.setValue = (r, cell, value, type) => {
            if (desc.name === 'themesPreview' && cell === 'Graphic') {
                if (type !== 'ResourceId' || !handles.has(value)) fail('invalid preview handle');
                shown.themesPreview.Graphic=value;
                return Promise.resolve();
            }
            if (!Object.prototype.hasOwnProperty.call(row, cell)) return Promise.reject(new Error(`${desc.name} has no cell ${cell}`));
            shown[desc.name][cell] = value;
            return Promise.resolve();
        };
        byName[desc.name] = comp;
    });
});
const rhmi = new EventEmitter();
const handles=new Set();
rhmi.getResourceBundle=()=>({
    createResourceHandles(files){ files.forEach(f=>{decode(fs.readFileSync(f)); handles.add(f);}); return Promise.resolve(); },
    destroyResourceHandles(files){ files.forEach(f=>handles.delete(f)); return Promise.resolve(); }
});
rhmi.flush=()=>Promise.resolve();
const entryStates = {};
let screenQueries = 0;
rhmi.getByName = n => {
    if (scenario === 'cached-page' && n === 'themesWheel') throw new Error('Previous page has no wheel row');
    if (scenario === 'missing-control' && n === 'themesGlow') throw new Error('Missing cached control');
    if (scenario === 'busy-control' && n === 'themesNext') return { getId: () => 27, on() { throw new Error('Busy'); }, setValue() {} };
    if (scenario === 'busy-screen' && ++screenQueries <= 3) throw new Error('No UI description yet');
    return byName[n] || null;
};
rhmi.mapEntryState = (uuid, st) => {
    mapCount++;
    if (scenario === 'busy-map' && mapCount === 1) return Promise.reject(new Error('INVALID_UUID'));
    entryStates[uuid] = st;
    return Promise.resolve();
};
rhmi.openEntryState = (uuid) => {
    openCount++;
    if (silentEntry || scenario === 'cancel') return new Promise(()=>{});
    if (scenario === 'retry' && mapCount < 2) return Promise.reject(new Error('INVALID_COMPONENTID'));
    const st = entryStates[uuid];
    if (st && !pushed.has(st.name)) openedBlank.push(st.name);
    if (st) {
        onDisplay = true;
        if (scenario === 'stack') rhmi.emit('applicationStackChanged', {ROOT_APP:[st.getId()]});
        else st.emit('visible', { visible: true });
    }
    return Promise.resolve();
};
rhmi.openState = name => {
    openCount++;
    if (scenario === 'retry' && mapCount < 2) return Promise.reject(new Error('INVALID_COMPONENTID'));
    onDisplay = true;
    if (!pushed.has(name)) openedBlank.push(name);
    byName[name].emit('visible', {visible:true});
    return Promise.resolve();
};
let availability = null, pushedAtEnable = 0;
/* what the app reported to MainApp, in order: 'active', 'visible', 'hidden' */
const reports = [];
let sdkApp = null;
class OnlineApp extends EventEmitter {
    constructor() {
        super(); sdkApp = this;
        this.rhmiApplication = rhmi; this.appDescription = appDescription; this.startReason = startup && !earlyTap ? 'ENTRY_POINT' : 'AUTOSTART';
        if (scenario) this.startReason = 'AUTOSTART';
        if (scenario === 'late-screen') this.rhmiApplication = null;
        this._initialized = false; this._appStatusService = null;
    }
    start() {
        setImmediate(() => {
            this._appStatusService = {};
            this.emit('appStatusProxyReady');
            if (earlyTap) this.emit('entryPointExecute', appDescription.application.entryPoints[0].uuid);
            setImmediate(()=>this.emit('initialized'));
        });
        return Promise.resolve();
    }
    initialized() {
        initCount++;
        this._initialized = true;
        if (scenario === 'pending-init') return new Promise(()=>{});
        return Promise.resolve();
    }
    getAppId() { return manifest.id; }
    registerActive() { reports.push('active'); return Promise.resolve(); }
    registerHmiVisible() { reports.push('visible'); return Promise.resolve(); }
    unregisterHmiVisible() { reports.push('hidden'); return Promise.resolve(); }
    getLastExecutedEntryPointUuid() { return null; }
    destroyBundles() { return Promise.resolve(); }
    getEntryPoints() {
        return appDescription.application.entryPoints.map((d) => ({
            getDescription: () => d, init: () => Promise.resolve(), setAvailability: (s) => { availability = s; pushedAtEnable = pushed.size; return Promise.resolve(); }
        }));
    }
}
const stubs = {
    'oap-sdk/src/core/OnlineApp.js': OnlineApp,
    'oap-sdk/src/logging/logging': { getSDKLogger: () => logger },
    'oap-sdk/src/someip/someipBuilders': someipBuilders
};
const load = Module._load;
Module._load = function (request) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (/^oap-sdk/.test(request)) throw new Error(`sim.js has no stand-in for ${request}`);
    return load.apply(this, arguments);
};
/* modules require each other as './<file>' (one folder once linked): find them in src/ or lib/ */
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent) {
    if (/^\.\/[\w-]+(\.js)?$/.test(request)) {
        const base = request.replace(/^\.\//, '').replace(/\.js$/, '') + '.js';
        for (const dir of ['src', 'lib']) { const f = path.join(APP, dir, base); if (fs.existsSync(f)) return f; }
    }
    return resolve.apply(this, arguments);
};

/* ---- the run ---- */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A theme is loaded one file per event-loop turn. Wait for its own
// renderer handshake and pixels, even on a busy test machine.
async function waitForTheme(id, expectWheel) {
    const until = Date.now() + 15000;
    while (Date.now() < until) {
        const ct = sdkApp._theme;
        if (ct && ct.theme.id === id && sdkApp._renderer === 'ready' && sdkApp._target === 'shown' &&
            (!expectWheel || sdkApp._wheel.active) && layers.size === layersFor(ct.theme) &&
            Array.from(layers.values()).every(l => l.have)) {
            await wait(260);
            return;
        }
        await wait(50);
    }
    throw new Error('Timed out waiting for ' + id);
}
const visible = () => Array.from(layers.values()).filter((l) => l.visible).length;
const status = () => shown.themesStatus && shown.themesStatus.Text;
const MPH = 1 / 0.621371;
const { aim } = require('../src/cluster.js');
const themeOf = (id) => JSON.parse(fs.readFileSync(path.join(APP, 'package', 'assets', id, 'theme.json'), 'utf8'));
let theme = themeOf('christmas');
// Verify the plate actually received by the renderer after partial uploads,
// including full replay on reconnect and exact restoration when switched off.
function levelAt(g, value) {
    const ct = sdkApp._theme, bar = ct.bars[g], key = g === 'speed' ? 'plate' : 'plate2';
    const layer = layers.get(ct.refs[key]), plate = theme.plates[g === 'speed' ? 0 : 1];
    if (!bar || !layer || layer.x !== plate.x || layer.y !== plate.y) return fail('missing ' + g + ' plate');
    if (!layer.img.equals(bar.pixels)) fail(theme.id + ' ' + g + ' plate pixels disagree on the wire at ' + value);
    const actual = bar.q * theme[g].max / 65535;
    if (Math.abs(actual - value) > (g === 'speed' ? .1 : 4)) fail(g + ' bar at ' + actual + ', expected ' + value);
    if (value > 0 && !bar.count) fail(g + ' bar is empty');
    if (!value) {
        const original = decode(fs.readFileSync(path.join(pkgDir, 'assets', theme.id, plate.file)));
        if (bar.count || !layer.img.equals(original.data)) fail(g + ' plate retained lit pixels');
    }
}

// The producer may have painted a new reading before the server's next
// socket event. Require the exact settled value and the complete received
// picture, with a deadline shorter than the signal expiry.
async function waitForRpm(value, mph) {
    const ct = sdkApp._theme, bar = ct.bars.rpm, ref = ct.refs.plate2;
    const q = Math.round(value * 65535 / theme.rpm.max);
    // The mock BMW transmits integer counts (1/64 km/h). Use the exact
    // value that was sent, e.g. the sample for 50 mph differs by one fill level.
    const wireMph = Math.round(mph * MPH * 64) / (64 * MPH);
    const speedQ = Math.round(Math.min(wireMph / theme.speed.max, 1) * 65535);
    const deadline = Date.now() + 2250;
    while (Date.now() < deadline) {
        const speed = ct.bars.speed, left = layers.get(ct.refs.plate);
        const speedOK = mph == null || (left && speed.q === speedQ &&
            left.img.equals(speed.pixels));
        if (speedOK && bar.q === q && layers.has(ref) && layers.get(ref).img.equals(bar.pixels)) {
            await wait(70);  // allow the final needle transform in the following socket packet
            return;
        }
        await wait(20);
    }
    fail('Did not receive settled gauges at ' + value + ' rpm (q=' + bar.q + ', expected ' + q +
        '; speed q=' + ct.bars.speed.q + ', expected ' + speedQ + ')');
}

function needleAt(g, value) {
    if (theme[g].digital) {
        const want = markerPose(theme, g, value), l = layers.get(sdkApp._theme.refs['needle_' + g]);
        if (!l || !l.visible || l.x !== want.x || l.y !== want.y || Math.abs(l.rotate - want.rotate) > .3)
            fail(theme.id + ' ' + g + ' tape pointer misplaced at ' + value);
        return;
    }
    const want = aim(theme[g], value), l = Array.from(layers.values()).find((layer)=>
        layer.iw===theme.needle.length+16 && layer.ih===24 && layer.x===theme[g].pivot[0]-theme.needle.pivotX);
    if (!l || !l.visible) { fail(`no visible ${g} needle layer`); return; }
    if (Math.abs(l.rotate - want.rotate) > 0.3) fail(`${g} needle at ${l.rotate.toFixed(1)} deg for ${value}, expected ${want.rotate.toFixed(1)}`);
    if (Math.abs(l.sx * theme.needle.length - want.length) > 2) fail(`${g} needle ${Math.round(l.sx * theme.needle.length)} px long for ${value}, expected ${Math.round(want.length)}`);
}
function textInk(box) {   // the readout layer at this box has some opaque pixels
    const l = Array.from(layers.values()).find((x) => x.x === box[0] && x.y === box[1]);
    if (!l) return -1;
    let n = 0;
    for (let i = 3; i < l.img.length; i += 4) if (l.img[i] > 128) n++;
    return n;
}
// Speed and RPM are painted into the instrument plates.
const fuelCount = (t) => (t.fuel ? 1 : 0) + (t.temp ? 1 : 0);   // the fuel and temperature gauges
const layersFor = (t) => (t.plates || [1]).length + fuelCount(t) + (t.speed.digital?1:2) + (t.rpm.digital?1:2) + Object.keys(t.readouts).length;
function step(title) { console.log(`  ${title}: status "${status()}", ${visible()}/${layers.size} layers visible, target ${targetState || '-'}`); }

server.listen(PIPE, () => {
    console.log(`daniel_themes on a stand-in cluster-render (${PIPE})`);
    if (linked) global.themeStubs = stubs;
    require(path.join(APP, linked ? 'sim-out/linked.js' : manifest.modules[0]));
    (startup ? startOnly() : music ? musicWheel() : background ? backgroundWheel() : run()).catch((e) => fail(`sim: ${e.stack || e}`)).then(finish);
});

// Real bundled app and wheel telemetry with a synthetic paired display.
// The separate browser test exercises the OAuth UI and loopback transport.
async function musicWheel(){
    const assert=require('assert');
    const signal=(field,value)=>attrs[field].subs.forEach(f=>f(value));
    const push=(field)=>[1,1,0].forEach(n=>signal(field,n));
    const list=()=>push('statusSpecialFunctionButton'), roll=step=>signal('statusRotarySteps',127+step);
    const click=()=>push('statusRotaryPress');
    const parked={speedKmh:0,stage:'P',gearWire:2,rpm:780};
    const saved=()=>JSON.parse(fs.readFileSync(path.join(DATA,'settings.json'),'utf8'));
    await wait(800);
    const original=sdkApp._gallery;
    let held=false;
    const g=sdkApp._gallery={shown:true,musicOpen:true,connected:true,paint(){},gpu:{
        ready:true,info:{wheel:true},routeWheel(on){held=on;return true;},wheelConfirmed(){return held;}
    }};
    sdkApp._visible=sdkApp._pageVisible=true;
    drive(parked);
    await waitForTheme('christmas',true);
    assert(!sdkApp._music);
    const act=name=>sdkApp._action(name);
    act('musicOn');assert(!saved().songs);
    drive({speedKmh:50,stage:'D',gearWire:5,rpm:1800});
    act('musicPair');assert(!sdkApp._music);
    drive(parked);sdkApp._applyGate();
    await waitForTheme('christmas',true);
    g.musicOpen=true;
    assert(sdkApp._musicParked(), 'parked music prerequisites: '+sdkApp._wheelStatus());
    act('musicPair');
    const m=sdkApp._music;
    assert(m && m.server);
    const until=Date.now()+3500;
    while (!m.pin && Date.now()<until) await wait(20);
    assert(m.pin);
    let status,data;
    const send=(op,b)=>{
        m._dispatch('/'+op,Object.assign({token:m.token},b),{
            writeHead(code){status=code;},end(json){data=JSON.parse(json);}
        });
        return status;
    };
    assert.strictEqual(send('pair',{pin:m.pin}),200);
    assert(m.token && data.token===m.token);
    act('musicOn');assert(saved().songs && saved().wheelMenu);
    sdkApp._visible=sdkApp._pageVisible=g.shown=g.musicOpen=false;
    const mask=Buffer.alloc(384*64,180).toString('base64');
    const frame=seq=>send('frame',{mask,ready:true,seq});
    const ct=sdkApp._theme;
    roll(1);assert.strictEqual(ct.pickerKind,'music');
    const old=m.seq;
    click();assert.strictEqual(m.event.op,'browse');
    roll(4);assert.strictEqual(m.event.turn,4);assert.strictEqual(frame(old),409);
    assert.strictEqual(frame(m.seq),200);
    click();assert.strictEqual(m.event.op,'play');
    assert.strictEqual(send('confirm',{seq:m.seq}),200);
    assert.strictEqual(send('confirm',{seq:m.seq}),409);
    list();assert.strictEqual(ct.pickerKind,'park');assert(!m.showing);
    roll(2);assert.strictEqual(sdkApp._index,2);list();
    assert.strictEqual(sdkApp._index,0);assert(!ct.pickerRef);
    roll(-1);assert.strictEqual(m.event.turn,-1);
    drive({stage:'D',speedKmh:66*MPH,gearWire:6,rpm:2100,program:'S'});
    assert(!ct.pickerRef && !m.showing);
    // Speed is notified just before the new gear, so P at nonzero speed
    // correctly released the lease. Wait for the next confirmed gate.
    sdkApp._applyGate();assert(held && sdkApp._wheel.active);
    roll(1);assert.strictEqual(ct.pickerKind,'music');
    assert.strictEqual(frame(m.seq),200);
    await waitForRpm(2100);
    const row=layers.get(ct.pickerRef);
    assert(row && row.visible && row.img.equals(ct.pickerPixels) && row.y===578);
    assert(!sdkApp._pageVisible && !g.shown && sdkApp._index===0 && saved().theme==='christmas');
    click();const sent=m.seq;
    list();assert.strictEqual(ct.pickerKind,'drive');assert.strictEqual(send('confirm',{seq:sent}),409);
    roll(2);assert.strictEqual(sdkApp._driveIndex,2);assert.strictEqual(sdkApp._index,0);
    list();roll(2);
    assert.strictEqual(frame(m.seq),200);
    click();const pending=m.seq;
    sdkApp._pickerUntil=Date.now()-1;
    assert.strictEqual(send('confirm',{seq:pending}),409);
    sdkApp._applyGate();assert(!ct.pickerRef && !m.showing);
    roll(1);assert.strictEqual(frame(m.seq),200);
    click();const refused=m.seq;
    drive({stage:'R',gearWire:1});assert(!held && !ct.pickerRef && !m.showing);
    assert.strictEqual(send('confirm',{seq:refused}),409);
    drive(parked);sdkApp._applyGate();roll(1);
    assert.strictEqual(ct.pickerKind,'music');
    sdkApp._car.at.speedKmh=Date.now()-4000; sdkApp._applyGate();
    assert(!held && !ct.pickerRef && !m.showing);
    drive(parked);await waitForTheme('christmas',true);
    act('musicOff');assert(!m.server && !m.token && !saved().songs && saved().wheelMenu);
    roll(1);assert.strictEqual(ct.pickerKind,'park');
    assert.strictEqual(sdkApp._index,1);
    list();act('wheelMenu');assert(!held);
    sdkApp._gallery=original;
    original.close();
    step('paired wheel input, session expiry, List priority and background Drive row');
}

async function backgroundWheel(){
    const saved=()=>JSON.parse(fs.readFileSync(path.join(DATA,'settings.json'),'utf8'));
    const signal=(field,value)=>attrs[field].subs.forEach(f=>f(value));
    const press=(field)=>[1,0].forEach(n=>signal(field,n));
    const list=()=>press('statusSpecialFunctionButton');
    const roll=step=>signal('statusRotarySteps',127+step);
    const click=()=>press('statusRotaryPress');
    await wait(800);
    const g=sdkApp._gallery,gpu=g.gpu;
    let held=false, connects=0;
    gpu.connect=()=>{connects++;gpu.ready=true;gpu.info={wheel:true};};
    gpu.routeWheel=on=>{held=on;return true;};
    gpu.wheelConfirmed=()=>held;
    const parked={speedKmh:0,stage:'P',gearWire:2,rpm:780};
    drive(parked);
    await waitForTheme('christmas',true);
    if(!held || connects!==1 || openCount || sdkApp._visible || g.shown || gpu.visible || gpu.grabbing ||
        gpu.claims.length || handles.size) fail('autostart did not reserve just the parked wheel');
    list();roll(1);
    if(!sdkApp._theme.pickerRef || sdkApp._index!==1 || saved().theme!=='christmas')fail('hidden list failed to preview');
    list();
    if(sdkApp._theme.pickerRef || sdkApp._index!==0)fail('hidden list did not cancel');
    roll(1);
    if(!sdkApp._theme.pickerRef)fail('roller did not wake the hidden list');
    click();
    await waitForTheme('tide',true);
    if(openCount || sdkApp._visible || !saved().wheelMenu || saved().theme!=='tide')fail('hidden apply stole focus or lost settings');
    if (saved().gaugeMode !== 'fill' || sdkApp._theme.gaugeMode !== 'fill' ||
        layers.get(sdkApp._theme.refs.needle_rpm).visible || !sdkApp._theme.bars.rpm.count) fail('wheel apply lost fill-only preference');
    // The five-row P sheet closes at the shift. The next list button
    // opens one compact name while driving, with the centre screen closed.
    list();drive({stage:'D',gearWire:3});
    if(!held || sdkApp._theme.pickerRef)fail('Park sheet survived shift or Drive lost wheel');
    theme=themeOf('tide');
    drive({speedKmh:60*MPH,rpm:2100,gearWire:6,program:'S'});
    await waitForRpm(2100);
    list();roll(1);
    const driving = sdkApp._theme, deadline=Date.now()+2000;
    let row;
    while (Date.now()<deadline) {
        row=layers.get(driving.pickerRef);
        if (row && row.have && row.visible && row.img.equals(driving.pickerPixels)) break;
        await wait(25);
    }
    if (!held || !row || !row.visible || !row.img.equals(driving.pickerPixels) ||
        row.y < 570 || row.y + row.h >= 652 || row.w > 410 ||
        sdkApp._driveIndex !== 2 || saved().theme !== 'tide' || sdkApp._index !== 1)
        fail('drive menu not delivered: wheel='+held+', row='+!!row+', index='+sdkApp._driveIndex+
            ', centre='+sdkApp._index+', saved='+saved().theme);
    if (openCount || sdkApp._visible || gpu.visible || gpu.grabbing || gpu.claims.length) fail('Drive took over the centre screen');
    levelAt('speed',60);levelAt('rpm',2100);
    console.log('    ' + snapshot('wheel-drive.png'));
    drive({speedKmh:72*MPH,rpm:3200,program:'M'});roll(3);
    await waitForRpm(3200);
    levelAt('speed',72);levelAt('rpm',3200);
    if (driving.readouts.gear.text !== 'M4' || sdkApp._driveIndex !== 5 || !driving.pickerRef) fail('live gearbox or wheel failed during M/S change');
    list();
    if(driving.pickerRef || sdkApp._driveIndex!==null || saved().theme!=='tide') fail('Drive cancel applied a preview');
    roll(1);
    sdkApp._pickerUntil=Date.now()-1;click();
    if(driving.pickerRef || sdkApp._driveIndex!==null || saved().theme!=='tide') fail('expired wheel selection applied');
    list();roll(-1);click();
    await waitForTheme('christmas',true);
    if (openCount || !held || saved().theme!=='christmas' || saved().gaugeMode!=='fill') fail('moving selection failed');
    list();roll(1);click();
    await waitForTheme('tide',true);
    if (openCount || saved().theme!=='tide' || saved().gaugeMode!=='fill') fail('moving restore failed');
    for (const stop of [{stage:'N',gearWire:2},{stage:'R',gearWire:1}]) {
        list();drive(stop);
        if (held || sdkApp._theme.pickerRef || sdkApp._driveIndex!==null) fail('wheel held in '+stop.stage);
        drive({stage:'D',gearWire:6,program:'D'});sdkApp._applyGate();
        if (!held) fail('wheel did not return in Drive');
    }
    list();sdkApp._car.at.speedKmh=Date.now()-4000;sdkApp._applyGate();
    if (held || sdkApp._theme.pickerRef || sdkApp._theme.shown) fail('Drive did not release after speed loss');
    drive({speedKmh:45*MPH,stage:'D',gearWire:6});await waitForTheme('tide',true);
    list();drive(parked);sdkApp._applyGate();
    if(sdkApp._theme.pickerRef) fail('Drive card remained in Park');
    if(!held)fail('no wheel after returning to Park');
    list();drive({speedKmh:1});
    if(held || sdkApp._theme.pickerRef)fail('held wheel in motion');
    drive(parked);sdkApp._applyGate();list();
    sdkApp._car.at.speedKmh=Date.now()-4000;
    sdkApp._applyGate();
    if(held || sdkApp._theme.pickerRef)fail('stale speed did not release');
    drive(parked);
    await waitForTheme('tide',true);
    sdkApp.emit('entryPointExecute',appDescription.application.entryPoints[0].uuid);
    await wait(180);
    if(!onDisplay || !sdkApp._pageVisible)fail('could not reopen native gallery');
    byName.ST_Themes_Main.emit('visible',{visible:false});
    // A delayed release from the previous target may arrive during page
    // exit. Wait for page settlement and confirmed routing with fresh data.
    drive(parked);
    const exitBy = Date.now() + 2250;
    while ((sdkApp._visible || !held || !sdkApp._canPick()) && Date.now() < exitBy) await wait(25);
    if(sdkApp._visible || !held || gpu.grabbing || gpu.visible || gpu.claims.length)fail('exit did not leave wheel alone');
    list();
    if(!sdkApp._theme.pickerRef)fail('menu unavailable after closing the gallery');
    // Lose speed while that hidden-page menu is up, then restore only
    // the sensor data. No further tile tap or manual routing request.
    sdkApp._car.at.speedKmh = Date.now() - 4000;
    sdkApp._applyGate();
    if (held || sdkApp._theme.pickerRef || sdkApp._theme.shown) fail('hidden stale menu or overlay');
    drive(parked);
    await waitForTheme('tide', true);
    if (sdkApp._visible || !held || gpu.grabbing || gpu.visible) fail('background recovery took over the display');
    list();
    if (!sdkApp._theme.pickerRef) fail('wheel did not recover on fresh parked data');
    // The menu must not suspend the underlying RPM instrument. Inspect
    // the actual patch stream while the application page is hidden.
    theme = themeOf('tide');
    const pickerRef = sdkApp._theme.pickerRef;
    drive({rpm: 1500});
    await waitForRpm(1500);
    if (!layers.has(pickerRef) || !layers.get(pickerRef).visible) fail('lost parked menu during RPM change');
    levelAt('rpm', 1500);
    sdkApp.emit('entryPointExecute',appDescription.application.entryPoints[0].uuid);
    await wait(150);
    g.act('wheelMenu');
    if(held || saved().wheelMenu || sdkApp._theme.pickerRef)fail('switch off did not release the wheel or save');
    sdkApp.emit('changeVisibility',{visible:false});
    sdkApp._applyGate();list();roll(1);click();
    if(held || saved().theme!=='tide' || sdkApp._theme.pickerRef)fail('BMW mode accepted wheel input');
    await sdkApp._preview.close();
    g.close();
    // Allow the final asynchronous drop message to reach the server.
    drive(parked);
    await waitForTheme('tide', false);
    await waitForRpm(780);
    if (layers.has(pickerRef) || visible() !== layersFor(theme) - 4) fail('menu remained or a needle returned after wheel release');
    levelAt('speed', 0);
    levelAt('rpm', 780);
    step('background wheel in Park, Drive, S and M, expiry, reopen and BMW release');
}

async function startOnly() {
    const start=Date.now();
    const entry=appDescription.application.entryPoints[0].uuid;
    if (scenario) {
        await wait(120);
        if (onDisplay || openCount) fail('background launch took over the screen');
        if (scenario === 'visibility') sdkApp.emit('changeVisibility', {visible:true, reason:'ENTRY_POINT'});
        else sdkApp.emit('entryPointExecute',entry);
        if (scenario === 'late-screen') {
            await wait(160);
            sdkApp.rhmiApplication = rhmi;
        }
        if (scenario === 'cancel') {
            await wait(100);
            sdkApp.emit('changeVisibility',{visible:false});
            await wait(1800);
            if(onDisplay || openCount!==1 || sdkApp._visible) fail('returned to the page after leaving');
            return;
        }
    }
    while (!(sdkApp && sdkApp._pageVisible && shown.themesPreview.Graphic) && Date.now()-start<3200) await wait(40);
    if (scenario === 'reentry') {
        for (const event of ['hide','empty','missed']) {
            onDisplay = false;
            if (event==='hide') sdkApp.emit('changeVisibility',{visible:false});
            if (event==='empty') rhmi.emit('applicationStackChanged',{});
            if(event!=='missed' && (sdkApp._pageVisible || sdkApp._visible)) fail('page still marked visible after '+event);
            sdkApp.emit('entryPointExecute',entry);
            await wait(100);
            if (!onDisplay) fail('tile did nothing on return from BMW apps list after '+event);
        }
    }
    if (modeCases[scenario]) {
        const mode = modeCases[scenario][1];
        if (sdkApp._settings.gaugeMode !== mode || shown.themesGlow.Text !== 'Gauges  /  ' + LABELS[mode])
            fail('wrong restored gauge style ' + scenario);
        const file = shown.themesPreview.Graphic;
        if (!file || !fs.readFileSync(file).equals(samplePicture(process.env.THEMES_ASSETS, 'christmas', mode, true, true)))
            fail('wrong restored preview ' + scenario);
    }
    if (initCount !== 1) fail('initialized called '+initCount+' times');
    step((scenario || 'cold launch')+' after '+(Date.now()-start)+' ms');
    if(!onDisplay || !sdkApp._pageVisible || !shown.themesPreview.Graphic || openedBlank.length) fail('tile did not open a populated gallery');
    if(!sdkApp._initialized || availability!=='ENABLED' || reports.indexOf('visible')<0) fail('startup never reported visible');
    if(!pushedAtEnable) fail('tile enabled before accepting page resources');
    if(sdkApp._preview) await sdkApp._preview.close();
    if(sdkApp._gallery) sdkApp._gallery.close();
}

async function run() {
    /* the first push is refused: the tile must still come, and opening it must push again */
    const started = Date.now();
    while ((!stats.hellos || layers.size !== layersFor(theme) || !Array.from(layers.values()).every(l => l.have)) &&
           Date.now() - started < 6500) await wait(40);
    if (!Array.from(layers.values()).every(l => l.have)) fail('first cluster uploads incomplete');
    console.log('  initial panel ready after ' + (Date.now() - started) + ' ms');
    step('started, no car data');
    if (!stats.hellos) fail('the app never said hello to cluster-render');
    if (layers.size !== layersFor(theme)) fail(`${layers.size} layers, expected ${layersFor(theme)} (plates, levels, 2 needles, 2 hubs, readouts)`);
    if (visible()) fail('layers visible before the car sent a speed');
    if (availability !== 'ENABLED') fail(`tile ${availability}`);
    if (!pushedAtEnable) fail('failed first row push was not retried before enabling the tile');
    if (reports[0] !== 'active') fail(`MainApp was not told the app is active at start (reports: ${reports.join(', ')})`);

    /* the tile tapped: the page opens and MainApp hears it is visible (the
     * HMI's "Loading app" waits for that); the page closed: hidden */
    reports.length = 0;
    sdkApp.emit('entryPointExecute', appDescription.application.entryPoints[0].uuid);
    await wait(100);
    step(`tile tapped: reports ${reports.join(', ')}`);
    if (reports.indexOf('visible') < 0 || reports.indexOf('active') < 0) fail('opening the tile did not report the app active and visible');
    if (openedBlank.length) fail(`${openedBlank.join(', ')} opened before its rows were pushed (updateResources): a black page on the car`);
    if (!shown.themesStatus.Text || shown.themesStatus.Text === 'Starting') fail(`the page reads "${shown.themesStatus.Text}" after opening`);
    reports.length = 0;
    byName.ST_Themes_Main.emit('visible', { visible: false });
    await wait(500);
    if (reports.join() !== 'hidden') fail(`closing the page reported: ${reports.join(', ')}`);
    rhmi.emit('applicationStackChanged', { ROOT_APP: {} });
    await wait(50);
    if (reports.join() !== 'hidden,active,visible') fail(`the app back on top reported: ${reports.join(', ')}`);

    byName.ST_Themes_Main.emit('visible',{visible:true});
    if (!shown.themesPreview.Graphic || handles.size !== 1) fail('missing native gallery preview');
    byName.themesPrevious.emit('focus',{value:true});
    if (sdkApp._gallery.nativeFocus!=='previous') fail('component focus not forwarded to gallery');
    rhmi.emit('userEvent',{eventType:'FOCUS',sourceId:byName.themesNext.getId(),parameterMap:{0:'1'}});
    if (sdkApp._gallery.nativeFocus!=='next') fail('raw focus not forwarded to gallery');
    byName.themesPrevious.emit('action',{row:0});
    rhmi.emit('userEvent',{eventType:'ACTION',sourceId:byName.themesPrevious.getId()});
    if (sdkApp._index!==16) fail('previous did not wrap around exactly once');
    byName.themesNext.emit('action',{row:0});
    if (sdkApp._index!==0 || stats.hellos!==1) fail('preview changed the active cluster');
    rhmi.emit('restoreHmi');
    await wait(150);
    if (handles.size!==1 || !pushed.size) fail('preview restore left duplicate handles');
    drive({ speedKmh: 0, rpm: 780, stage: 'P', gearWire: 2, fuelL: 30, rangeKm: 420, oilC: 104 });
    await waitForTheme('christmas', false);
    await waitForRpm(780, 0);
    step('parked, engine idling');
    if (visible() !== layers.size) fail('not all layers visible with a fresh speed');
    if (targetState !== 'shown') fail(`target ${targetState} after showing`);
    needleAt('speed', 0); needleAt('rpm', 780); levelAt('speed', 0); levelAt('rpm', 780);
    console.log(`    ${snapshot('1-parked.png')}`);

    const menu = (field, key, raw) => {
        car.v[key] = raw;
        attrs[field].notify();
        delete car.v[key];
    };
    const button = () => [1, 1, 0].forEach(n => menu('statusSpecialFunctionButton', 'menu', { operationPushButtonSpecialFunction: n }));
    const roll = n => menu('statusRotarySteps', 'steps', { operationStepsKnurlSteeringWheel: 127 + n });
    const press = () => [1, 1, 0].forEach(n => menu('statusRotaryPress', 'press', { operationPushButtonKnurlSteeringWheel: n }));
    const refresh = () => drive({});  // PNG snapshots can block the simulated car's event loop
    refresh();
    button(); roll(1); press();
    if (sdkApp._theme.pickerRef || sdkApp._index !== 0) fail('ungated wheel operated the picker');
    byName.themesNext.emit('action',{ row: 0 });
    await wait(250);
    if (!sdkApp._theme.pickerRef || sdkApp._index !== 1) fail('native browse did not open the parked picker');
    byName.themesPrevious.emit('action',{ row: 0 });
    sdkApp._pickerUntil = Date.now() - 1;
    sdkApp._applyGate();
    if (sdkApp._theme.pickerRef || sdkApp._index !== 0) fail('idle picker did not close cleanly');

    const native = sdkApp._gallery;
    let held = false;
    const gate = { ready: true, info: { wheel: true }, routeWheel(on) { held = on; return true; }, wheelConfirmed() { return held; } };
    sdkApp._gallery = { shown: true, gpu: gate, paint() {} };
    sdkApp._applyGate();
    if(held) fail('wheel reserved before opt-in');
    refresh();
    native.act('wheelMenu');
    if(!JSON.parse(fs.readFileSync(path.join(DATA,'settings.json'),'utf8')).wheelMenu)fail('wheel preference not saved');
    if (!held) fail('wheel route unavailable on parked foreground page');
    button(); roll(-1);
    if (!sdkApp._theme.pickerRef || sdkApp._index !== 16) fail('wheel did not wrap backwards');
    roll(4);
    await wait(250);
    if (sdkApp._index !== 3 || sdkApp._settings.theme !== 'christmas') fail('wheel browsing changed active theme');
    console.log('    ' + snapshot('1-wheel-list.png'));
    refresh();
    button();
    if (sdkApp._index !== 0 || sdkApp._theme.pickerRef) fail('menu cancel did not restore original selection');
    button(); roll(1); press();
    await waitForTheme('tide', true);
    if (sdkApp._settings.theme !== 'tide' || !sdkApp._theme || sdkApp._theme.pickerRef) fail('wheel press failed to apply Koi Tide');
    refresh();
    button(); roll(-1); press();
    await waitForTheme('christmas', true);
    if (sdkApp._settings.theme !== 'christmas' || !sdkApp._theme || sdkApp._theme.pickerRef) fail('wheel press failed to restore Christmas');
    button();
    drive({ stage:'D', gearWire:3 });
    if (!held || sdkApp._theme.pickerRef) fail('shift to Drive failed to close the parked list and retain the wheel');
    drive({ speedKmh: 32 * MPH, rpm: 1400, stage:'D', gearWire:4 });
    const centreIndex = sdkApp._index;
    button(); roll(2);
    if(sdkApp._driveIndex!==2 || sdkApp._index!==centreIndex || sdkApp._theme.pickerKind!=='drive')
        fail('wheel scrolled the centre display in Drive');
    button(); if(sdkApp._driveIndex!==null)fail('Drive menu cancel failed');
    sdkApp._action('browse',1);
    if(sdkApp._theme.pickerRef)fail('centre browsing opened a sheet while moving');
    sdkApp._action('browse',-1);
    native.act('wheelMenu');
    if (held || sdkApp._wheel.active || sdkApp._settings.wheelMenu) fail('switch off did not restore BMW in Drive');
    sdkApp._gallery = native;
    await wait(250);
    if (layers.size !== layersFor(theme)) fail('wrong layer count after picker close');

    drive({ speedKmh: 60 * MPH, rpm: 1800, stage: 'D', gearWire: 5 });
    await waitForRpm(1800, 60);
    step('60 mph, 1,800 rpm, D (the render\'s own values)');
    needleAt('speed', 60); needleAt('rpm', 1800); levelAt('speed', 60); levelAt('rpm', 1800);
    if (textInk(theme.readouts.speed.box) <= 0) fail('the speed readout has no text');
    if (textInk(theme.readouts.gear.box) <= 0) fail('the gear readout has no text');
    console.log(`    ${snapshot('2-60mph.png')}`);

    // A shifter change without a gear change must redraw the same layer.
    const gearText = () => sdkApp._theme.readouts.gear.text;
    if (gearText() !== 'D3') fail('missing D3 without MDrive');
    for (const pair of [['S_MINUS_PROGRAMM', 'S3'], [2, 'M3'], [0, 'D3']]) {
        // PNG composition blocks the test clock on older versions of Node.
        attrs.statusCarSpeed2.notify();
        attrs.statusEngineSpeed2.notify();
        car.v.program = pair[0];
        attrs.dataDisplayGearbox.notify();
        await wait(280);
        if (gearText() !== pair[1]) fail('expected ' + pair[1] + ', got ' + gearText());
        if (sdkApp._theme.readouts.rpm.text !== '1,800') fail('lost rpm while changing program');
        console.log('    ' + snapshot('2-' + pair[1] + '.png'));
    }

    drive({ speedKmh: 180 * MPH, rpm: 7000, stage: 'D', gearWire: 10 });
    await waitForRpm(7000, 180);
    step('180 mph, 7,000 rpm');
    needleAt('speed', 180); needleAt('rpm', 7000); levelAt('speed', 180); levelAt('rpm', 7000);
    console.log(`    ${snapshot('3-180mph.png')}`);

    drive({ speedKmh: 35 * MPH, rpm: 2600, stage: 'R', gearWire: 1 });
    await waitForRpm(2600, 35);
    step('35 mph in R');
    needleAt('speed', 35); needleAt('rpm', 2600); levelAt('speed', 35); levelAt('rpm', 2600);
    console.log(`    ${snapshot('4-35mph-R.png')}`);

    car.online = false;
    await wait(3300);
    step('car silent for 3.3 s');
    if (visible()) fail('the theme stayed on the cluster with a stale speed');
    if (!/no speed/.test(status())) fail(`status "${status()}" while the speed is stale`);

    car.online = true;
    drive({ speedKmh: 50 * MPH, rpm: 2000, stage: 'D', gearWire: 4 });
    await waitForRpm(2000, 50);
    step('car back');
    if (visible() !== layers.size) fail('the theme did not come back with the speed');

    byName.themesToggle.emit('action', { row: 0 });
    await wait(500);
    step('turned off on the page');
    if (visible()) fail('layers visible after Turn theme off');
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')); } catch (e) { /* checked below */ }
    if (!saved || saved.enabled !== false) fail(`settings.json after turning off: ${JSON.stringify(saved)}`);
    if (shown.themesToggle.Text !== 'Turn theme on') fail(`button reads "${shown.themesToggle.Text}"`);
    await wait(450);
    byName.themesToggle.emit('action', { row: 0 });
    await wait(500);
    step('turned on again');
    if (visible() !== layers.size) fail('layers not visible after Turn theme on');

    await wait(450);
    const startTheme = sdkApp._theme, startHellos = stats.hellos;
    for (const mode of ['needle', 'fill', 'both']) {
        byName.themesGlow.emit('action', { row: 0 });
        await wait(520);
        step('gauge style ' + mode);
        if (sdkApp._theme !== startTheme || stats.hellos !== startHellos) fail('mode change reloaded the cluster');
        if (visible() !== layers.size - (mode === 'fill' ? 4 : 0)) fail('unexpected visible layers in ' + mode);
        levelAt('speed', mode === 'needle' ? 0 : 50);
        levelAt('rpm', mode === 'needle' ? 0 : 2000);
        if (mode !== 'fill') { needleAt('speed', 50); needleAt('rpm', 2000); }
        else for (const k of ['needle_speed','needle_rpm','hub_speed','hub_rpm'])
            if (layers.get(startTheme.refs[k]).visible) fail('fill only still showed ' + k);
        saved = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8'));
        if (saved.gaugeMode !== mode || saved.glow !== (mode !== 'needle') || !saved.enabled) fail('style was not saved ' + mode);
        if (shown.themesGlow.Text !== 'Gauges  /  ' + LABELS[mode]) fail('wrong mode label');
        const pic = shown.themesPreview.Graphic;
        if (!pic || !handles.has(pic) || handles.size !== 1 ||
            !fs.readFileSync(pic).equals(samplePicture(process.env.THEMES_ASSETS, theme.id, mode, true, true)))
            fail('native preview or resource handle mismatch in ' + mode);
        console.log('    ' + snapshot('6-' + mode + '.png'));
    }

    /* every theme from the page: its own plate, needles, levels and readouts */
    const list = JSON.parse(fs.readFileSync(path.join(APP, 'package', 'assets', 'themes.json'), 'utf8')).themes;
    for (const t of list.filter((x) => x.id !== 'christmas').concat([{ id: 'christmas' }])) {
        await wait(450);
        const before=stats.hellos;
        byName.themesNext.emit('action',{row:0});
        await wait(80);
        if (before!==stats.hellos || sdkApp._settings.theme===t.id) fail('browsing applied '+t.id);
        const pic=shown.themesPreview.Graphic;
        if (!pic || !handles.has(pic) || handles.size!==1 || !fs.readFileSync(pic).equals(fs.readFileSync(path.join(pkgDir,'assets',t.id,'native.png')))) fail('wrong native preview: '+t.id);
        byName.themesApply.emit('action',{row:0});
        theme = themeOf(t.id);
        drive({ speedKmh: 90 * MPH, rpm: 5500, stage: 'D', gearWire: 6 });
        await waitForTheme(t.id, false);
        step(`picked ${theme.name} at 90 mph, 5,500 rpm`);
        const want = layersFor(theme);
        if (layers.size !== want) fail(`${theme.id}: ${layers.size} layers, expected ${want}`);
        if (visible() !== layers.size || targetState !== 'shown') fail(`${theme.id}: not shown after picking it`);
        needleAt('speed', 90); needleAt('rpm', 5500); levelAt('speed', 90); levelAt('rpm', 5500);
        if (textInk(theme.readouts.speed.box) <= 0) fail(`${theme.id}: the speed readout has no text`);
        let picked = null;
        try { picked = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')); } catch (e) { /* checked below */ }
        if (!picked || picked.theme !== theme.id) fail(`settings.json after picking ${theme.id}: ${JSON.stringify(picked)}`);
        if (shown.themesApply.Text!=='Selected: '+theme.name) fail('wrong Apply label for '+theme.id);
        for (const k of ['rpm','range','gear']) if (textInk(theme.readouts[k].box)<=0) fail(theme.id+' missing '+k);
        const current=sdkApp._theme;
        if (!current || current.levels.fuel.lit<1 || current.levels.temp.shown!=='54|TEMP') fail(theme.id+' missing corner gauges');
        if (!current || current.readouts.range.text!=='261') fail(theme.id+' incorrect range');
        if (theme.id !== 'christmas') console.log(`    ${snapshot(`7-${theme.id}.png`)}`);
    }
    drive({ speedKmh: 50 * MPH, rpm: 2000, stage: 'D', gearWire: 4 });
    await wait(600);

    // Losing the speed readout must release the overlay.
    const cr=sdkApp._theme;
    const refuse=ref=>sockets.forEach(sock=>sendJson(sock,{ev:'error',op:'layer',ref,reason:'memory'}));
    refuse(cr.refs.text_speed);
    await wait(350);
    if(visible() || !/could not load/.test(status())) fail('essential layer failure left incomplete instruments visible');
    const hellos = stats.hellos;
    sockets.forEach((s) => s.destroy());
    await waitForTheme('christmas', false);
    await waitForRpm(2000, 50);
    step('cluster-render restarted');
    if (stats.hellos <= hellos) fail('the client did not reconnect');
    if (layers.size !== layersFor(theme) || !Array.from(layers.values()).every((l) => l.have)) fail('layers or their pixels not made again after the restart');
    if (visible() !== layers.size || targetState !== 'shown') fail('not shown again after the restart');
    needleAt('speed', 50); levelAt('speed', 50); levelAt('rpm', 2000);
    console.log('    '+snapshot('5-after-restart-50mph.png'));
    await sdkApp._preview.close();
    sdkApp._gallery.close();
    if (handles.size) fail('leaked preview handles');
}

function finish() {
    console.log(`  protocol: ${stats.hellos} hello(s), ${stats.json} JSON messages, ${stats.frames} frames, ${(stats.frameBytes / 1048576).toFixed(1)} MiB of pixels`);
    if (problems.length) {
        console.log(log.map((l) => `    ${l}`).join('\n'));
        console.error(problems.map((p) => `  FAIL ${p}`).join('\n'));
        process.exitCode = 1;
    } else console.log('  ok');
    try { fs.unlinkSync(path.join(DATA,'settings.json')); fs.rmdirSync(DATA); } catch (e) { /* temp */ }
    setTimeout(() => process.exit(), 50);
}
