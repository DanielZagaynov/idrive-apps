'use strict';
// These are receipts, never inputs to the vehicle-state checks. Keep only
// bounded scalars. A changing enum is not evidence of a pedal press.
function scalar(value) {
    if (typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.length <= 80 && /^[A-Za-z0-9_.+-]+$/.test(value)) return value;
    return null;
}
function show(value) {
    if (value === null) return 'unreadable';
    if (value === undefined) return 'no member';
    const text = String(value);
    return text.length > 32 ? text.slice(0, 29) + '...' : text;
}
function read(record, key) {
    return record && typeof record === 'object' && Object.prototype.hasOwnProperty.call(record, key)
        ? scalar(record[key])
        : undefined;
}
function age(sample, now) {
    return now < sample.t || now - sample.t >= 2500 ? ' (old)' : '';
}
function sequence(sample, width) {
    const values = sample ? sample.recent.map(show) : [];
    while (values.length > 1 && values.join(' > ').length > width) values.shift();
    return values.join(' > ');
}
// Put the packet count on the first screen when it fits. The second screen
// always has the totals, even when the SDK reports a long enum name.
function withCount(line, count) {
    const full = line + ' / ' + count + (count === 1 ? ' msg' : ' msgs');
    return full.length <= 56 ? full : line;
}
class PedalReadings {
    constructor(now) {
        this.now = now;
        this.reset();
    }
    reset() {
        this.gas = null;
        this.brakeDsc = null;
        this.brakeA4A = null;
    }
    accept(key, record) {
        if (key === 'gas') {
            const gas = this.gas || (this.gas = {});
            gas.quality = read(record, 'qualifierActualValueAngleAcceleratorPedal');
            gas.virtual = read(record, 'actualValueAngleAcceleratorPedalVirtual');
            gas.gradient = read(record, 'gradientActualValueAngleAcceleratorPedal');
            gas.alive = read(record, 'aliveAngleAcceleratorPedal');
            return;
        }
        if (key !== 'brakeDsc' && key !== 'brakeA4A') return;
        const s = this[key] || (this[key] = { packets: 0, changes: 0, recent: [] });
        const v = read(record, 'statusBrakingDriver');
        if (v != null && s.value != null && v !== s.value) s.changes++;
        // A missing value breaks the sequence. Repeated messages do not.
        if (v == null) s.recent.length = 0;
        else if (v !== s.value) {
            if (s.recent.length === 6) s.recent.shift();
            s.recent.push(v);
        }
        s.value = v;
        s.packets++;
        s.t = this.now();
    }
    report(key, record) {
        if (key === 'brakeA4A') return { value: show(read(record, 'statusBrakingDriver')) };
        return { error: 'unavailable' };
    }
    gasLine(monitor) {
        const gas = monitor.samples.gas;
        if (!gas) return monitor.connections.gas || 'waiting';
        return (gas.v === null ? 'invalid ' + gas.reason : gas.v + ' raw') + age(gas, this.now());
    }
    pages(monitor, replies = {}) {
        const now = this.now();
        const link = (key) => monitor.connections[key] || 'waiting';
        const brake = (name, key) => {
            const s = this[key];
            if (!s) return name + ': ' + link(key);
            return withCount(
                name +
                    ': ' +
                    show(s.value) +
                    age(s, now) +
                    ' / ' +
                    s.changes +
                    (s.changes === 1 ? ' change' : ' changes'),
                s.packets
            );
        };
        const gas = monitor.samples.gas;
        const extra = (k) => (this.gas ? show(this.gas[k]) : '-');
        const angle = this.gasLine(monitor);
        const range =
            gas && gas.count
                ? gas.low + ' to ' + gas.high + ' / ' + gas.count + ' in range'
                : 'no in-range samples';
        const dsc = this.brakeDsc;
        const recent = sequence(dsc, 45);
        const history = recent ? 'DSC recent: ' + recent : '';
        const pages = [
            [
                gas ? withCount('Gas actual: ' + angle, gas.count + (gas.rejected || 0)) : 'Gas actual: ' + angle,
                !gas && history ? history : 'Gas qualifier: ' + extra('quality'),
                brake('DSC brake', 'brakeDsc'),
                brake('A4A brake', 'brakeA4A')
            ],
            [
                'Gas: ' + range + ' / ' + ((gas && gas.rejected) || 0) + ' rejected',
                'Virtual gas raw: ' + extra('virtual'),
                'Gradient: ' + extra('gradient') + ' / Alive: ' + extra('alive'),
                'Brake packets: DSC ' +
                    (this.brakeDsc ? this.brakeDsc.packets : 0) +
                    ' / A4A ' +
                    (this.brakeA4A ? this.brakeA4A.packets : 0)
            ]
        ];
        if (history && gas && dsc.changes > 0) pages[1][3] = history;
        if (replies.brakeA4A) {
            const reply = replies.brakeA4A;
            const last = this.brakeA4A;
            const msg = last
                ? ' / msg ' + (sequence(last, 25) || show(last.value)) + age(last, now)
                : ' / no msgs';
            pages[0][3] = ('A4A read: ' + (reply.error || reply.value) + msg).slice(0, 60);
        }
        return pages;
    }
}
module.exports = { PedalReadings };
