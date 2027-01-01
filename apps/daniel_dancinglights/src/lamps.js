'use strict';
/**
 * lamps.js - the ambient light modules on the body controller's two LIN
 * buses: the bytes to read and write them, how far each is from the centre
 * of the dash, and which write to send next. Pure.
 *
 * The identifiers, record layout and lamp positions come from Ambient config
 * in idrive7-apps, Copyright (c) 2026 cauliflowermossgrape, MIT License
 * (LICENSE-idrive7-apps.txt).
 *
 *   read   22 DA5F (bus 1) / 22 E3D1 (bus 2)
 *   write  2E DA5E / 2E E3D1: NAD (0: every lamp of the bus), on, brightness
 *          0-100, red, green, blue, seconds. After those seconds the lamp
 *          returns to the car's own colour by itself. On at brightness 0 is
 *          dark; all zeros gives the car's colour back at once.
 */
const BUSES = [{ read: [0xda, 0x5f], write: [0xda, 0x5e] }, { read: [0xe3, 0xd1], write: [0xe3, 0xd1] }];
const RECORDS = 26;
const HOLD_S = 60, RENEW_MS = 40000;

/* location code -> [name, across 0 (driver) - 1 (passenger), back 0 (dash) - 1] */
const PLACES = {
    0x01: ['footwell driver front', 0.29, 0.215], 0x02: ['footwell driver rear', 0.29, 0.54],
    0x03: ['footwell passenger front', 0.71, 0.215], 0x04: ['footwell passenger rear', 0.71, 0.54],
    0x05: ['driver front door line', 0.06, 0.35], 0x06: ['driver front door decor', 0.08, 0.35],
    0x07: ['driver front door handle', 0.09, 0.36], 0x08: ['driver front door pocket', 0.09, 0.44],
    0x09: ['driver rear door line', 0.06, 0.64], 0x0a: ['driver rear door decor', 0.08, 0.64],
    0x0b: ['driver rear door pocket', 0.09, 0.72],
    0x0c: ['passenger front door line', 0.94, 0.35], 0x0d: ['passenger front door decor', 0.92, 0.35],
    0x0e: ['passenger front door handle', 0.91, 0.36], 0x0f: ['passenger front door pocket', 0.91, 0.44],
    0x10: ['passenger rear door line', 0.94, 0.64], 0x11: ['passenger rear door decor', 0.92, 0.64],
    0x12: ['passenger rear door pocket', 0.91, 0.72],
    0x13: ['dash line driver', 0.235, 0.15], 0x14: ['dash decor driver', 0.235, 0.17],
    0x15: ['dash line centre', 0.5, 0.15], 0x16: ['dash decor centre', 0.5, 0.17],
    0x17: ['dash line passenger', 0.765, 0.15], 0x18: ['dash decor passenger', 0.765, 0.17],
    0x19: ['B-pillar driver', 0.05, 0.5], 0x1a: ['B-pillar passenger', 0.95, 0.5],
    0x1b: ['driver seat back', 0.3, 0.47], 0x1c: ['passenger seat back', 0.7, 0.47],
    0x1d: ['centre stack tray', 0.5, 0.22], 0x1e: ['console tray', 0.5, 0.42],
    0x1f: ['gear selector left', 0.46, 0.33], 0x20: ['gear selector right', 0.54, 0.33],
    0x21: ['driver rear door handle', 0.09, 0.64], 0x22: ['passenger rear door handle', 0.91, 0.64]
};

const distance = (p) => Math.abs(p[1] - 0.5) + 0.7 * Math.max(0, p[2] - 0.15);
const ringAt = (d) => (d < 0.2 ? 1 : d < 0.4 ? 2 : d < 0.7 ? 3 : 4);

function lamp(bus, nad, loc) {
    const p = PLACES[loc] || [`light ${loc.toString(16)}`, 1, 1];      // unknown: outermost
    const far = distance(p);
    return { bus, nad, loc, name: p[0], far, ring: ringAt(far) };
}

/* Lamps saved at an earlier start, checked: the file could hold anything. */
function restore(list) {
    if (!Array.isArray(list) || !list.length || list.length > 2 * RECORDS) return [];
    const whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
    if (!list.every((l) => l && whole(l.bus, 0, 1) && whole(l.nad, 1, RECORDS) && whole(l.loc, 0, 254))) return [];
    return list.map((l) => lamp(l.bus, l.nad, l.loc));
}

/* One pretend lamp a bus, for a car that takes writes but not the reads:
 * bus 2 (the dash and driver's side) then bus 1. */
const blind = () => [{ bus: 1, nad: 0, loc: 0, name: 'bus 2', far: 0, ring: 1 }, { bus: 0, nad: 0, loc: 0, name: 'bus 1', far: 1, ring: 3 }];

/* A read's reply -> its lamps, or null. Records take 10 bytes, 11 on a G20
 * M340i: the size at which the location codes make sense is used. */
function parse(bus, uds) {
    const id = BUSES[bus].read;
    if (!uds || uds[0] !== 0x62 || uds[1] !== id[0] || uds[2] !== id[1]) return null;
    const odd = (size) => {
        let n = 0;
        for (let i = 0; i < RECORDS && 3 + (i + 1) * size <= uds.length; i++) {
            const loc = uds[3 + i * size];
            if (loc !== 0xff && !PLACES[loc]) n++;
        }
        return n;
    };
    const ten = odd(10), size = ten >= 2 && odd(11) < ten ? 11 : 10;
    const out = [];
    for (let i = 0; i < RECORDS && 3 + i * size + 10 <= uds.length; i++) {
        const loc = uds[3 + i * size];
        if (loc !== 0xff) out.push(lamp(bus, i + 1, loc));
    }
    return out;
}

const DARK = { key: 'dark', rgb: [0, 0, 0], bright: 0 };
const look = (rgb, bright) => ({ key: rgb.join() + '/' + bright, rgb, bright });
const frame = (bus, nad, v) => BUSES[bus].write.concat([nad, 1, v.bright], v.rgb.map((x) => Math.min(0xfe, x)), [HOLD_S]);
const giveBack = (bus) => BUSES[bus].write.concat([0, 0, 0, 0, 0, 0, 0]);

/**
 * The next write towards `level`, or null when every lamp shows what it
 * should. shown: Map(lamp -> { key, at }), what each was last told.
 * Asked again before every write, so a change of mind counts at once.
 *
 * A bus whose lamps all want one thing gets one write to all of them. A bus
 * that must go mostly dark is darkened whole, then its few lit lamps are lit
 * again, when that takes at least three writes fewer. Otherwise lamp by
 * lamp: coming on from the centre out, going off from the outside in.
 */
function next(lamps, shown, level, lit, now) {
    const wants = (l) => (l.ring <= level ? lit : DARK);
    const stale = (l) => { const s = shown.get(l); return !s || s.key !== wants(l).key; };
    const whole = [], on = [], off = [];
    BUSES.forEach((b, bus) => {
        const all = lamps.filter((l) => l.bus === bus), todo = all.filter(stale);
        if (!todo.length) return;
        const litOnes = all.filter((l) => wants(l) !== DARK).length;
        const uniform = litOnes === 0 || litOnes === all.length;
        if (uniform && (todo.length > 1 || all.length === 1)) whole.push({ bus, lamps: all, v: wants(all[0]), n: todo.length });
        else if (!uniform && todo.length - (1 + litOnes) >= 3) whole.push({ bus, lamps: all, v: DARK, n: todo.length });
        else todo.forEach((l) => (wants(l) === DARK ? off : on).push(l));
    });
    if (whole.length) {
        whole.sort((a, b) => b.n - a.n);
        const w = whole[0];
        return { lamps: w.lamps, v: w.v, data: frame(w.bus, 0, w.v) };
    }
    const one = (l) => ({ lamps: [l], v: wants(l), data: frame(l.bus, l.nad, wants(l)) });
    if (on.length) return one(on.sort((a, b) => a.far - b.far)[0]);
    if (off.length) return one(off.sort((a, b) => b.far - a.far)[0]);
    // nothing to change: renew what would run out, oldest first
    const old = lamps.filter((l) => now - shown.get(l).at > RENEW_MS).sort((a, b) => shown.get(a).at - shown.get(b).at)[0];
    if (!old) return null;
    const all = lamps.filter((l) => l.bus === old.bus), v = wants(old);
    return all.every((l) => wants(l) === v) ? { lamps: all, v, data: frame(old.bus, 0, v) } : one(old);
}

module.exports = { BUSES, lamp, restore, blind, parse, look, frame, giveBack, next, DARK, HOLD_S, RENEW_MS };
