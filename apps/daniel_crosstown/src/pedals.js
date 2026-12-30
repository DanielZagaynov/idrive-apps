'use strict';
// On-demand name filter. Keep only a small set of pedal names, never a graph
// of the vehicle catalog. No sensor is queried or added to the manifest here.
const fs = require('fs');
const FILE = '/etc/oap/someip/someip-interfaces.json';
const GROUPS = ['Foot brake', 'Accelerator', 'Brake proxy'];
const clean = (v) =>
    String(v || '')
        .replace(/[^A-Za-z0-9_.]/g, '')
        .slice(0, 150);
function group(value) {
    const s = value.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (
        /parkbrake|parkingbrake|handbrake|feststell|handbremse|brakewear|brakepad|regenerative|regenbrake|temperature|target|request|command|sollwert|brakeassist/.test(
            s
        )
    )
        return -1;
    if (/brakepedal|pedalbrake|footbrake|bremspedal|fussbremse|pedalbremse|brkped|pedbrk|pedaltravelbrake/.test(s))
        return 0;
    if (
        /acceleratorpedal|pedalaccelerator|accelped|gaspedal|fahrpedal|pedalgas|pedalposition|pedalangle|pedalwert|pedalgeber|acceleratorposition/.test(
            s
        )
    )
        return 1;
    if (
        /brakepressure|pressurebrake|bremsdruck|brkpres|brakeswitch|brakingdriver|brakedriver|bremslicht|brakelight|brakelamp|brakecontact|brakeoperation|brakeactuation|brakeapplied|brakeactivation|brakepressed|statusbrake|bremsebetaetigt|driverbrak/.test(
            s
        )
    )
        return 2;
    return -1;
}
class Matches {
    constructor() {
        this.types = new Map();
        this.list = [[], [], []];
        this.fields = 0;
        this.known = false;
        this.limit = false;
        this.sections = ['datatypes', 'interfaces'];
    }
    next() {
        return this.sections.shift();
    }
    add(section, key, o) {
        if (section === 'datatypes') {
            if (!Array.isArray(o.members)) return;
            for (const m of o.members) {
                const name = clean(m.name),
                    index = group(name);
                if (index < 0) continue;
                if (!this.types.has(key) && this.types.size >= 80) {
                    this.limit = true;
                    continue;
                }
                const found = this.types.get(key) || [];
                if (found.length < 6) found.push({ name, index });
                else this.limit = true;
                this.types.set(key, found);
            }
            return;
        }
        for (const cat of ['fields', 'events']) {
            const fields = o[cat] || {};
            for (const field of Object.keys(fields)) {
                const d = fields[field];
                if (!d) continue;
                const read = d.getter && d.getter.id;
                const mode =
                    cat === 'events'
                        ? 'event'
                        : d.notifier
                          ? read
                              ? 'read + notify'
                              : 'notify'
                          : read
                            ? 'read'
                            : null;
                if (!mode) continue;
                this.fields++;
                if (key === 'de.bmw.powertrain.AcceleratorPedal' && field === 'AngleAcceleratorPedal')
                    this.known = true;
                const members = this.types.get(d.dataRef) || [];
                const direct = group(
                    field +
                        ' ' +
                        String(d.dataRef || '')
                            .split('.')
                            .pop()
                );
                const add = (i, name) => {
                    const bucket = this.list[i];
                    if (bucket.length >= 8) {
                        this.limit = true;
                        return;
                    }
                    bucket.push([
                        GROUPS[i] + ' / ' + mode,
                        clean(key).replace(/^de\.bmw\./, ''),
                        clean(field),
                        name || 'Name only - unverified'
                    ]);
                };
                if (direct >= 0 && !members.some((m) => m.index === direct)) add(direct, '');
                members.forEach((m) => add(m.index, m.name));
            }
        }
    }
    pages() {
        const [foot, gas, other] = this.list;
        const pages = [
            [
                'Pedal names / ' + this.fields + ' entries',
                'Foot brake: ' + foot.length + ' / Gas: ' + gas.length,
                'Other brake: ' + other.length + (this.limit ? ' / limited' : ''),
                this.known ? 'Known gas field found' : 'Gas reference missing'
            ]
        ];
        return pages.concat(foot, gas, other);
    }
}
// Read a single shallow record at a time, skipping all nonmatching types.
// The second walk joins directly referenced types even if the file starts with interfaces.
class Filter {
    constructor(section, matches) {
        this.matches = matches;
        this.target = section;
        this.depth = 0;
        this.key = '';
        this.part = '';
        this.total = 0;
        this.records = 0;
    }
    feed(s) {
        this.total += s.length;
        if (this.total > 48 * 1024 * 1024) throw Error('size');
        let start = this.collect ? 0 : -1;
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (this.quoted) {
                if (this.escaped) this.escaped = false;
                else if (c === '\\') this.escaped = true;
                else if (c === '"') this.quoted = false;
                else if (this.depth <= 2 && this.key.length < 200) this.key += c;
                continue;
            }
            if (c === '"') {
                this.quoted = true;
                this.key = '';
                continue;
            }
            if (c === '{' || c === '[') {
                if (this.depth === 1) this.section = this.key;
                if (
                    this.depth === 2 &&
                    this.section === this.target &&
                    c === '{' &&
                    (!this.matches.targets || this.matches.targets.has(this.key))
                ) {
                    this.record = this.key;
                    this.collect = true;
                    start = i;
                }
                this.depth++;
            } else if (c === '}' || c === ']') {
                if (--this.depth < 0) throw Error('format');
                if (this.depth === 2 && this.collect) {
                    const record = this.part + s.slice(start, i + 1);
                    this.records++;
                    if (record.length > 262144) this.matches.limit = true;
                    else if (
                        this.matches.targets ||
                        this.target === 'interfaces' ||
                        /pedal|brak|brems|brk|pedacc/i.test(record)
                    )
                        this.matches.add(this.target, this.record, JSON.parse(record));
                    this.part = '';
                    start = -1;
                    this.collect = false;
                    if (this.matches.targets) {
                        this.matches.targets.delete(this.record);
                        if (!this.matches.targets.size) {
                            this.finished = true;
                            return;
                        }
                    }
                }
                if (this.depth === 1 && this.section === this.target) {
                    this.finished = true;
                    return;
                }
            }
        }
        if (this.collect) this.part += s.slice(start);
        if (this.part.length > 262144) {
            this.collect = false;
            this.part = '';
            this.matches.limit = true;
        }
    }
}
function scan(results, done, open) {
    let stream = null,
        stopped = false,
        timer,
        delay;
    function stop(error) {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        clearTimeout(delay);
        if (stream) stream.destroy();
        if (error !== 'cancel') done(error, results);
    }
    function run(section) {
        const reader = new Filter(section, results);
        let complete = false;
        let file;
        try {
            file = stream = open ? open() : fs.createReadStream(FILE, { encoding: 'utf8', highWaterMark: 16384 });
        } catch (e) {
            return Promise.resolve().then(() => stop('Catalog unavailable'));
        }
        const finish = () => {
            if (stopped || complete) return;
            complete = true;
            file.destroy();
            if (!reader.finished) return stop('Unexpected catalog format');
            const next = results.next();
            if (next) delay = setTimeout(() => run(next), 5);
            else stop();
        };
        file.on('error', () => {
            if (!complete) stop('Catalog unavailable');
        });
        file.on('data', (chunk) => {
            if (stopped || complete) return;
            try {
                reader.feed(chunk);
            } catch (e) {
                stop('Catalog format or size');
                return;
            }
            if (reader.finished) {
                finish();
                return;
            }
            file.pause();
            delay = setTimeout(() => {
                if (!stopped && !complete) file.resume();
            }, results.accessOnly ? 1 : 6);
        });
        file.on('end', finish);
    }
    timer = setTimeout(() => stop('Time limit'), 30000);
    run(results.next());
    return () => stop('cancel');
}
function lookup(done, open) {
    return scan(
        new Matches(),
        (error, results) =>
            done(
                error
                    ? [['Pedal search stopped', error, 'No live signals added', 'Leave controls alone']]
                    : results.pages()
            ),
        open
    );
}
module.exports = { lookup, scan, group, Matches, Filter };
