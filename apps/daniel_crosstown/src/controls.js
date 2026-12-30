'use strict';
// ID7 right thumbwheel notifications. Do not poll a step event or capture factory input.
const wheel = 'de.bmw.infotainment.controlelements.SteeringWheelPushButton';
const wheelFields = {
    statusSpecialFunctionButton: ['menu', 'operationPushButtonSpecialFunction'],
    statusRotarySteps: ['roll', 'operationStepsKnurlSteeringWheel'],
    statusRotaryPress: ['click', 'operationPushButtonKnurlSteeringWheel']
};
function button(value) {
    if (value === 1 || value === 'TASTER_GEDRUECKT' || value === 'RAENDELRAD_GEDRUECKT') return true;
    if (
        value === 0 ||
        value === 2 ||
        value === 'KEINE_AKTION' ||
        value === 'INIT__S__KEINE_BETAETIGUNG' ||
        value === 'TASTER_NICHT_GEDRUECKT' ||
        value === 'RAENDELRAD_NICHT_GEDRUECKT'
    )
        return false;
    return null;
}
function member(record, name) {
    if (!record || typeof record !== 'object') return record;
    if (Object.prototype.hasOwnProperty.call(record, name)) return record[name];
    const keys = Object.keys(record);
    return keys.length === 1 ? record[keys[0]] : undefined;
}
// Only explicit physical-control names are candidates. A shift in selected
// gear, parking brake, brake lamp, or generic vehicle deceleration is not one.
function kind(name) {
    const s = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
        /request|command|target|parking|parkbrake|handbrake|handbremse|feststell|brakelight|brakelamp|wear|temperature/.test(
            s
        )
    )
        return null;
    if (
        /paddleshift|shiftpaddle|gearpaddle|paddleup|paddledown|paddleleft|paddleright|schaltwipp|schaltpadd|lenkradschalt|wippschalter/.test(
            s
        )
    )
        return 'paddle';
    if (/brakepedal|pedalbrake|footbrake|bremspedal|fussbremse|pedaltravelbrake/.test(s)) return 'foot';
    return null;
}
class Controls {
    constructor() {
        this.reset();
    }
    reset() {
        this.sources = Object.create(null);
        this.hints = Object.create(null);
        this.btn = { menu: {}, click: {}, roll: {} };
        this.up = 0;
        this.down = 0;
    }
    accept(key, record, expected) {
        if (record && typeof record === 'object') {
            if (!this.sources[key]) {
                const list = [];
                const inspect = (value, path) => {
                    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
                    for (const k of Object.keys(value).slice(0, 64)) {
                        const p = path.concat(k),
                            tag = kind(k);
                        if (tag && list.length < 6) list.push({ tag, path: p, name: k.slice(0, 55) });
                        if (p.length < 2) inspect(value[k], p);
                    }
                };
                inspect(record, []);
                this.sources[key] = list;
            }
            for (const item of this.sources[key]) {
                let x = record;
                for (const k of item.path) x = x && typeof x === 'object' ? x[k] : undefined;
                if (!(Number.isFinite(x) || typeof x === 'boolean' || (typeof x === 'string' && x.length < 80)))
                    continue;
                const id = key + '.' + item.path.join('.');
                if (!this.hints[id])
                    this.hints[id] = { name: item.name, tag: item.tag, source: key, changes: 0, prev: x };
                const hit = this.hints[id];
                if (x !== hit.prev) hit.changes++;
                hit.prev = x;
            }
        }
        const b = this.btn[key];
        if (!b) return;
        let raw = member(record, expected);
        if (raw && typeof raw === 'object') raw = member(raw, expected);
        if (key === 'roll') {
            if (typeof raw === 'string' && /^\d{1,3}$/.test(raw)) raw = Number(raw);
            if (!Number.isInteger(raw) || raw < 0 || raw >= 255) {
                b.invalid = true;
                return;
            }
            b.seen = true;
            if (raw > 127) this.up += raw - 127;
            if (raw < 127) this.down += 127 - raw;
        } else {
            const pressed = button(raw);
            if (pressed === null) {
                b.invalid = true;
                return;
            }
            if (pressed && !b.held) b.presses = (b.presses || 0) + 1;
            b.held = pressed;
            b.seen = true;
        }
    }
    pages(monitor) {
        const status = (k) =>
            this.btn[k].seen
                ? String(this.btn[k].presses || 0)
                : this.btn[k].invalid
                  ? 'invalid'
                  : monitor.connections[k] || 'waiting';
        const steps = this.btn.roll.seen ? '+' + this.up + ' / -' + this.down : status('roll');
        const hits = Object.keys(this.hints).map((k) => this.hints[k]);
        const summary = (tag) => {
            const records = hits.filter((h) => h.tag === tag);
            return !records.length
                ? tag === 'foot'
                    ? 'see Pedal readings'
                    : 'no named input'
                : records.length + ' possible / ' + records.reduce((sum, h) => sum + h.changes, 0) + ' changes';
        };
        const gas = monitor.samples.gas;
        const pedal =
            gas && gas.count
                ? gas.count + ' valid / span ' + (gas.high - gas.low)
                : gas
                  ? 'invalid ' + gas.reason
                  : monitor.connections.gas || 'waiting';
        const pages = [
            [
                'Right roller: ' + steps,
                'Roller click: ' + status('click') + ' / Menu: ' + status('menu'),
                'Paddles: ' + summary('paddle'),
                'Foot brake: ' + summary('foot')
            ],
            [
                'Gas: ' + pedal,
                'Gas rejected: ' + ((gas && gas.rejected) || 0),
                'Foot brake: ' + summary('foot'),
                'Stationary test only'
            ]
        ];
        for (const hit of hits.slice(0, 6))
            pages.push([
                hit.tag === 'foot' ? 'Possible foot brake' : 'Possible paddle',
                hit.name,
                'Source: ' + hit.source + ' / changes ' + hit.changes,
                'Unverified signal'
            ]);
        return pages;
    }
}
module.exports = { Controls, button, kind, wheel, wheelFields };
