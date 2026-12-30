'use strict';
// Read only the local ID7 schema. No service calls or diagnostic requests.
const fs = require('fs');
const FILE = '/etc/oap/someip/someip-interfaces.json';
const safe = (x) =>
    String(x || '')
        .replace(/[^a-zA-Z0-9_.]/g, '')
        .slice(0, 180);
function candidate(context, name) {
    const n = (context + ' ' + name).toLowerCase().replace(/[^a-z0-9]/g, '');
    const value = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!/torque|moment|stmom|strmom|trq|handkraft|lenkkraft/.test(value)) return false;
    if (!/steer|lenk|handwheel|handmoment|torsionbar|stmom|strmom|eps|fahrermoment/.test(n)) return false;
    return !/target|request|command|desired|setpoint|soll|tarstmom|tarqtastrmom|assisttorque|motortorque|enginetorque|crankshaft|wheelbrake|axletorque|torquelimit/.test(
        n
    );
}
// Retain a small graph of type references. Discard unrelated schema properties.
class Index {
    constructor() {
        this.types = new Map();
        this.fields = [];
        this.interfaces = 0;
        this.known = false;
    }
    add(section, key, o) {
        if (!o || typeof o !== 'object') return;
        if (section === 'datatypes') {
            const refs = [];
            [o.extends, o.dataRef, o.elementDataRef, o.baseType].forEach((t) => {
                if (typeof t === 'string') refs.push(['', t]);
            });
            if (Array.isArray(o.members)) o.members.forEach((m) => refs.push([m.name || '', m.dataRef]));
            if (refs.length) this.types.set(key, refs);
        } else if (section === 'interfaces') {
            this.interfaces++;
            const fields = o.fields || {};
            if (
                key === 'de.bmw.chassis.SteeringAngle' &&
                (fields.ActualSteeringAngleDriver || fields.actualSteeringAngleDriverNoCRC)
            )
                this.known = true;
            Object.keys(fields).forEach((f) => {
                const d = fields[f],
                    mode = d.notifier ? 'event' : d.getter && d.getter.id ? 'read' : '';
                if (mode) this.fields.push([key, f, d.dataRef, mode]);
            });
        }
        if (this.fields.length > 30000 || this.types.size > 45000) throw Error('limit');
    }
    finish() {
        const results = [],
            seen = new Set();
        let steps = 0;
        for (const [iface, field, ref, mode] of this.fields) {
            const visited = new Set(),
                context = iface + ' ' + field;
            function hit(member) {
                const id = iface + '|' + field + '|' + member;
                if (seen.has(id) || results.length >= 32) return;
                seen.add(id);
                results.push({ iface: safe(iface), field: safe(field), member: safe(member), mode });
            }
            if (candidate(iface, field)) hit('');
            const walk = (type, path, depth) => {
                if (!type || visited.has(type) || depth > 8) return;
                if (++steps > 350000) throw Error('limit');
                visited.add(type);
                if (candidate(context, type.split('.').pop()) && !candidate(iface, field)) hit(path);
                const refs = this.types.get(type) || [];
                refs.forEach((pair) => {
                    const name = pair[0],
                        next = path && name ? path + '.' + name : path || name;
                    if (name && candidate(context + ' ' + path + ' ' + type, name)) hit(next);
                    walk(pair[1], next, depth + 1);
                });
            };
            walk(ref, '', 0);
        }
        results.sort(
            (a, b) =>
                Number(/driver|fahrer|handwheel/i.test(b.member + b.field)) -
                Number(/driver|fahrer|handwheel/i.test(a.member + a.field))
        );
        return { known: this.known, results, interfaces: this.interfaces, fields: this.fields.length };
    }
}
// Consume one interface/type at a time instead of loading the full catalog into the HMI heap.
class Reader {
    constructor() {
        this.depth = 0;
        this.index = new Index();
        this.total = 0;
        this.part = '';
        this.key = '';
        this.section = '';
    }
    feed(chunk) {
        this.total += chunk.length;
        if (this.total > 48 * 1024 * 1024) throw Error('limit');
        let start = this.collecting ? 0 : -1;
        for (let i = 0; i < chunk.length; i++) {
            const c = chunk[i];
            if (this.quoted) {
                if (this.escape) this.escape = false;
                else if (c === '\\') this.escape = true;
                else if (c === '"') this.quoted = false;
                else if (this.depth <= 2 && this.key.length < 300) this.key += c;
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
                    c === '{' &&
                    (this.section === 'interfaces' || this.section === 'datatypes')
                ) {
                    this.record = this.key;
                    this.collecting = true;
                    start = i;
                }
                this.depth++;
            } else if (c === '}' || c === ']') {
                if (--this.depth < 0) throw Error('format');
                if (this.depth === 2 && this.collecting) {
                    const json = this.part + chunk.slice(start, i + 1);
                    this.index.add(this.section, this.record, JSON.parse(json));
                    this.part = '';
                    this.collecting = false;
                    start = -1;
                }
            }
        }
        if (this.collecting) this.part += chunk.slice(start);
        if (this.part.length > 1024 * 1024) throw Error('limit');
    }
    finish() {
        if (this.depth || this.quoted || !this.index.interfaces) throw Error('format');
        return this.index.finish();
    }
}
function lookup(done) {
    return readStream(fs.createReadStream(FILE, { encoding: 'utf8', highWaterMark: 32768 }), done);
}
function readStream(file, done) {
    const reader = new Reader();
    let ended = false;
    function stop(error, result) {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        file.destroy();
        if (error !== 'cancel') done(error, result);
    }
    const timer = setTimeout(() => stop('Timed out'), 20000);
    file.on('error', (e) =>
        stop(
            e.code === 'EACCES' || e.code === 'EPERM'
                ? 'Access denied'
                : e.code === 'ENOENT'
                  ? 'Catalog unavailable'
                  : 'Read failed'
        )
    );
    file.on('data', (s) => {
        try {
            reader.feed(s);
        } catch (e) {
            stop(e.message === 'limit' ? 'Catalog too large' : 'Unknown format');
        }
    });
    file.on('end', () => {
        if (ended) return;
        try {
            stop(null, reader.finish());
        } catch (e) {
            stop('Unknown format');
        }
    });
    return () => stop('cancel');
}
function pages(error, data) {
    if (error)
        return [
            [
                'Torque lookup: ' + error,
                'No torque reading confirmed',
                'Existing angle data only',
                'No vehicle commands sent'
            ]
        ];
    if (!data.results.length)
        return [
            [
                'No named torque match',
                data.interfaces + ' interfaces / ' + data.fields + ' fields',
                data.known ? 'Steering angle found' : 'Angle reference missing',
                'Torque remains unverified'
            ]
        ];
    return data.results.map((r, i) => [
        'Possible torque ' + (i + 1) + '/' + data.results.length + ' - ' + r.mode,
        r.iface.replace(/^de\.bmw\./, ''),
        r.field,
        r.member || 'Field name only'
    ]);
}
module.exports = { Reader, lookup, pages, candidate, readStream };
