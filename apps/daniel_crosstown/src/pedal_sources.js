'use strict';
// A local definition is evidence about the interface, never a pedal state.
// Inspect only the three declared fields. No calls to the signal providers.
const names = ['gas', 'brakeDsc', 'brakeA4A'];
function reference(value) {
    return typeof value === 'string' && value.length <= 200 ? value : '';
}
function code(value) {
    if (typeof value === 'string' && /^(?:0x[0-9a-f]+|[0-9]{1,10})$/i.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function note(labels, raw, label) {
    const n = code(raw);
    if (n === null || typeof label !== 'string' || !/^[A-Za-z_][A-Za-z0-9_. -]{0,79}$/.test(label)) return;
    if (labels.has(n) && labels.get(n) !== label) labels.set(n, null);
    else if (labels.size < 64) labels.set(n, label);
}
function collectLabels(labels, descriptor) {
    // Never infer values from array indices, byte positions or ordering.
    for (const key of ['values', 'enumValues', 'enumerators', 'literals', 'enumeration', 'enum', 'members']) {
        if (key === 'members' && !/enum/i.test(descriptor.type || '')) continue;
        const entries = descriptor[key];
        if (!entries || typeof entries !== 'object') continue;
        for (const k of Object.keys(entries).slice(0, 128)) {
            const item = entries[k];
            if (item && typeof item === 'object') {
                const n = item.value === undefined ? item.code : item.value;
                note(labels, n, item.name || item.label || (!Array.isArray(entries) ? k : null));
            } else if (!Array.isArray(entries)) {
                note(labels, k, item);
                note(labels, item, k);
            }
        }
    }
}
function access(field) {
    const has = (x) => x === true || (x && code(typeof x === 'object' ? x.id : x) > 0);
    const read = has(field.getter);
    const notify = has(field.notifier);
    if (read) return notify ? 'read + notify' : 'read';
    if (field.getter) return code(field.getter.id) === 0 ? 'getter id 0' : 'getter unclear';
    return notify || field.notifier ? 'notify only' : 'no read listed';
}
class PedalSources {
    constructor(fields, accessOnly = false) {
        this.accessOnly = accessOnly;
        this.sources = Object.create(null);
        this.labels = new Map();
        this.pass = 0;
        for (const iface of Object.keys(fields)) {
            for (const field of Object.keys(fields[iface])) {
                const [key, member] = fields[iface][field];
                if (names.includes(key)) this.sources[key] = { iface, field, member };
            }
        }
    }
    next() {
        const s = this.sources;
        this.pass++;
        if (this.pass === 1) {
            this.targets = new Set(names.map((k) => s[k].iface));
            return 'interfaces';
        }
        if (this.pass === 2) {
            if (this.accessOnly) return null;
            this.targets = new Set(names.map((k) => s[k].record).filter(Boolean));
            return this.targets.size ? 'datatypes' : null;
        }
        const ref = s.brakeDsc.ref;
        if (this.pass === 3 && ref && !/^(?:[us]?int(?:8|16|32|64)|bool(?:ean)?|byte)$/i.test(ref)) {
            this.targets = new Set([ref]);
            return 'datatypes';
        }
        return null;
    }
    add(section, key, obj) {
        if (this.pass === 3) {
            if (key === this.sources.brakeDsc.ref) collectLabels(this.labels, obj);
            return;
        }
        for (const name of names) {
            const s = this.sources[name];
            if (section === 'interfaces' && key === s.iface) {
                const field = obj.fields && obj.fields[s.field];
                if (field) {
                    s.access = access(field);
                    s.record = reference(field.dataRef);
                }
            } else if (section === 'datatypes' && s.record === key && Array.isArray(obj.members)) {
                const m = obj.members.find((v) => v && v.name === s.member);
                if (m) {
                    s.ref = reference(m.dataRef);
                    s.type = reference(m.type) || s.ref;
                    if (name === 'brakeDsc') collectLabels(this.labels, m);
                }
            }
        }
    }
    page(sample) {
        const line = (title, key) => {
            const s = this.sources[key];
            const tail = (s.type || '')
                .split('.')
                .pop()
                .replace(/[^A-Za-z0-9_]/g, '')
                .slice(0, 24);
            return title + ': ' + (s.access || 'field missing') + (tail ? ' / ' + tail : '');
        };
        const n = sample ? code(sample.value) : null;
        const label = this.labels.get(n);
        return [
            line('DSC brake', 'brakeDsc'),
            line('Gas', 'gas'),
            line('A4A brake', 'brakeA4A'),
            this.limit
                ? 'Partial lookup: record too large'
                : n === null
                  ? 'DSC: no numeric sample'
                  : 'DSC code ' + n + ': ' + (label ? label.slice(0, 38) : 'no confirmed label')
        ];
    }
}
module.exports = { PedalSources };
