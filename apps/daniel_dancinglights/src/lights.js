'use strict';
/**
 * lights.js - finds the car's ambient lights, then keeps them at the level
 * dance.js asks for, one write at a time.
 *
 * The lights are ours only while the car is ready to drive (or "Show me"
 * runs). Otherwise they are given back to the car and nothing is sent, so
 * the car can sleep. If the app dies, every light returns to the car's own
 * colour by itself within HOLD_S (60 s).
 */
const L = require('./lamps.js');
const { Dance, show } = require('./dance.js');

const IDLE_MS = 40, OFF_MS = 400;
const FAILS = 4, PAUSE_MS = 10000;       // writes failing in a row: a pause
const FIND_TRIES = 2;
const LINK_AGAIN_MS = 15000;
const SIGNALS_MS = 60000;                // no rpm or speed for this long: not driving, whatever the last state said
const ENGINE_MS = 180000;                // a car that never tells its state: driving this long after the engine last ran
const MOVING_KMH = 5;

class Lights {
    constructor(o) {
        this.link = o.link; this.log = o.logger; this.save = o.save || (() => {});
        this.now = o.now || Date.now;
        this.lamps = L.restore(o.known);
        this.enabled = !!o.enabled; this.lit = o.lit;
        this.dance = new Dance();
        this.shown = new Map();
        this.held = false;                // some light has a colour of ours
        this.error = ''; this.whileMoving = false;
        this.writes = 0; this.fails = 0; this.pauseTill = 0; this.finds = 0; this.findAt = 0; this.linkAt = 0;
        this.kmh = 0; this.state = undefined; this.signalAt = null; this.engineAt = null;
        this.showAt = null; this.showDance = null;
        this.stopping = false; this.linked = false;
    }

    /* ---- what the car says ---- */
    rpm(v) { const t = this.now(); this.signalAt = t; if (v > 0) this.engineAt = t; this.dance.rpm(v, t); }
    speed(v) { this.signalAt = this.now(); this.kmh = v; this.dance.speed(v); }
    pedal(v) { this.dance.pedal(v); }
    condition(n) { if (n !== this.state) this.log.info(`car state ${n}`); this.state = n; }

    get driving() {
        const t = this.now();
        if (this.signalAt === null || t - this.signalAt > SIGNALS_MS) return false;
        if (this.state !== undefined) return this.state === 10;
        return this.engineAt !== null && t - this.engineAt < ENGINE_MS;
    }
    get showing() { return this.showAt !== null; }

    startShow() { this.showAt = this.now(); this.showDance = new Dance(); this.pauseTill = 0; }

    level() {
        const t = this.now();
        if (this.showAt !== null) {
            const s = show(t - this.showAt);
            if (s) {
                this.showDance.rpm(s.rpm, t); this.showDance.pedal(s.pedal);
                return this.showDance.update(t);
            }
            this.showAt = null;
        }
        return this.dance.update(t);
    }

    /* ---- the loop ---- */
    start() { this.loop = this._run(); return this.loop; }

    /* Resolves once the lights are given back. */
    stop() { this.stopping = true; return this.loop || Promise.resolve(); }

    _run() {
        const again = () => {
            if (this.stopping) return this.held && this.linked ? this._giveBack() : undefined;
            return this._step().catch((e) => { this._failed(e.message); return IDLE_MS; })
                .then((ms) => new Promise((r) => setTimeout(r, ms))).then(again);
        };
        return Promise.resolve().then(again);
    }

    /* One thing at most, then how long to wait before the next (ms). */
    _step() {
        const t = this.now(), ms = (n) => Promise.resolve(n);
        const level = this.level();
        const ours = this.showing || (this.enabled && this.driving);
        if (!ours) {
            if (!this.held) return ms(OFF_MS);
            return this._giveBack().then(() => OFF_MS);
        }
        if (!this.linked) {
            if (t < this.linkAt) return ms(OFF_MS);
            this.linkAt = t + LINK_AGAIN_MS;
            return this.link.open().then(() => { this.linked = true; this.error = ''; return 0; },
                (e) => { this.error = `no light link (${e.message})`; this.log.warn(this.error); return OFF_MS; });
        }
        if (t < this.pauseTill) return ms(OFF_MS);
        if (!this.lamps.length) return t < this.findAt ? ms(OFF_MS) : this._find();
        const w = L.next(this.lamps, this.shown, level, this.lit, t);
        if (!w) return ms(IDLE_MS);
        const moving = this.kmh > MOVING_KMH;
        return this.link.request(0x2e, w.data, 1500).then((r) => {
            if (!r || r[0] !== 0x6e) { this._failed(r ? `refused (${(r[2] || 0).toString(16)})` : 'no answer', moving); return IDLE_MS; }
            if (!this.writes) this.log.info('first light write taken');
            if (moving && this.whileMoving !== 'yes') { this.whileMoving = 'yes'; this.log.info(`light write taken at ${Math.round(this.kmh)} km/h`); }
            this.writes++; this.fails = 0; this.error = ''; this.held = true;
            const at = this.now();
            w.lamps.forEach((l) => this.shown.set(l, { key: w.v.key, at }));
            return 0;
        }, (e) => { this._failed(e.message, moving); return IDLE_MS; });
    }

    _failed(why, moving) {
        this.error = `the car did not take a light change: ${why}`;
        if (++this.fails < FAILS) return;
        this.fails = 0;
        this.pauseTill = this.now() + PAUSE_MS;
        this.shown.clear();
        if (moving && this.whileMoving !== 'yes') this.whileMoving = 'no';
        this.log.warn(`${this.error}, at ${Math.round(this.kmh)} km/h; waiting ${PAUSE_MS / 1000} s`);
    }

    _find() {
        const read = (bus) => this.link.request(0x22, L.BUSES[bus].read, 15000, 15000)
            .then((r) => { if (r && r[0] === 0x7f) this.log.info(`lights: bus ${bus + 1} refused ${(r[2] || 0).toString(16)}`); return L.parse(bus, r) || []; },
                (e) => { this.log.warn(`lights: bus ${bus + 1}: ${e.message}`); return []; });
        this.finds++;
        return read(1).then((two) => read(0).then((one) => {
            const found = two.concat(one);
            // both buses, or what there is on the last try
            if ((two.length && one.length) || (found.length && this.finds >= FIND_TRIES)) {
                this.lamps = found; this.shown.clear(); this.error = '';
                this.log.info(`lights: ${found.length} found: ${found.map((l) => `${l.name} ${l.ring}`).join(', ')}`.slice(0, 900));
                this.save(two.length && one.length ? found.map((l) => ({ bus: l.bus, nad: l.nad, loc: l.loc })) : null);
            } else if (this.finds >= FIND_TRIES) {
                this.log.warn('lights: not listed by the car, using each bus as one light');
                this.lamps = L.blind(); this.shown.clear();
            } else this.findAt = this.now() + 3000;
            return 0;
        }));
    }

    /* Forget the lights and look for them again. */
    lookAgain() { this.lamps = []; this.finds = 0; this.findAt = 0; this.shown.clear(); }

    /* The car's own colour back on both buses, twice: a taken write is no proof every lamp heard it. */
    _giveBack() {
        const one = (bus) => this.link.request(0x2e, L.giveBack(bus), 1500).then((r) => !!r && r[0] === 0x6e, () => false);
        this.held = false; this.shown.clear();
        return one(1).then((a) => one(0).then((b) => one(1).then((c) => one(0).then((d) => {
            this.log.info(`lights given back to the car (${(a || c) && (b || d) ? 'taken' : 'not confirmed; they return within a minute'})`);
        }))));
    }
}

module.exports = { Lights };
