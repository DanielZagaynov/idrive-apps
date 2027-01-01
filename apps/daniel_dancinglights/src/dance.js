'use strict';
/**
 * dance.js - how far the light reaches, 0 (dark) to 4 (every light), from
 * rpm, the accelerator and speed. Pure: samples and the time in, level out.
 *
 *   1 the dash centre   2 + whole dash, front footwells   3 + front doors   4 + rear
 *
 * - Follows rpm, looking slightly ahead (LEAD_S x how fast rpm changes), as
 *   the car takes about 0.2 s for each light command.
 * - Foot off the accelerator: back to the centre at once. Only a pedal
 *   reading of exactly 0 is used, and only once the pedal has also been seen
 *   pressed: the signal's scale (and byte order) is not confirmed on this
 *   car, and 0 reads as 0 in any of them.
 * - Over 80 mph: all of it, until under 76.
 */
const ON = [1250, 1700, 2400, 3300];      // rpm at which each ring comes on
const HYST = 150;                         // and this much lower it goes off
const LEAD_S = 0.35, LEAD_UP = 1500, LEAD_DOWN = 1000;
const FAST_KMH = 80 * 1.609344, SLOW_KMH = 76 * 1.609344;
const QUIET_MS = 500;                     // no new rpm for this long: it is steady

class Dance {
    constructor() { this.reset(); }

    reset() {
        this.level = 0; this.fast = false; this.rate = 0;
        this.last = null; this.kmh = 0; this.pressed = false; this.lifted = false;
    }

    rpm(v, now) {
        const l = this.last;
        if (l && now - l.t < 40) { l.v = v; return; }
        if (l && now - l.t < 2000) {
            const r = (v - l.v) / ((now - l.t) / 1000);
            this.rate = 0.5 * this.rate + 0.5 * r;
        } else this.rate = 0;
        this.last = { v, t: now };
    }

    speed(kmh) { this.kmh = kmh; }

    pedal(raw) {
        if (raw > 0) { this.pressed = true; this.lifted = false; } else this.lifted = this.pressed;
    }

    update(now) {
        if (this.kmh >= FAST_KMH) this.fast = true;
        else if (this.kmh < SLOW_KMH) this.fast = false;
        if (this.fast) return (this.level = 4);
        if (!this.last || this.last.v <= 0) return (this.level = 0);
        const rate = now - this.last.t > QUIET_MS ? 0 : this.rate;
        const rpm = this.last.v + Math.max(-LEAD_DOWN, Math.min(LEAD_UP, rate * LEAD_S));
        let n = 0;
        while (n < 4 && rpm >= ON[n] - (n < this.level ? HYST : 0)) n++;
        if (this.lifted) n = Math.min(n, 1);
        return (this.level = n);
    }
}

/* "Show me": a made-up drive, for the parked car. t in ms -> { rpm, pedal, kmh } or null at the end. */
const SHOW = [[0, 750, 0], [1000, 750, 1], [2500, 1500, 1], [4000, 2000, 1], [5000, 2700, 1], [6200, 2700, 1],
    [6600, 5800, 1], [8800, 6300, 1], [8900, 6000, 0], [10800, 1500, 0], [11800, 750, 0], [13000, 750, 0]];
function show(t) {
    for (let i = 1; i < SHOW.length; i++) {
        const a = SHOW[i - 1], b = SHOW[i];
        if (t < b[0]) return { rpm: a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]), pedal: a[2], kmh: 0 };
    }
    return null;
}

module.exports = { Dance, show, ON, FAST_KMH };
