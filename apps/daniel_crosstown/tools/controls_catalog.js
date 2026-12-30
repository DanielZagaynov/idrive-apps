'use strict';
// Desktop only. Report names and availability from an existing exported schema.
// No connection to the vehicle, subscriptions, diagnostic or control calls.
const { kind } = require('../src/controls.js');
function inspect(db) {
    if (!db || !db.interfaces || !db.datatypes) throw Error('Expected ID7 interface catalog');
    const matches = [];
    function check(iface, field, mode, member, type) {
        const label = [iface.split('.').pop(), field, member, type].join(' ');
        if (
            !kind(label) &&
            !/steeringwheelpushbutton|mflbutton|multifunctionsteering|shiftrocker|paddle|schaltwipp|brakepressure|bremsdruck|brakepedal|pedalbrake|acceleratorpedal|fahrpedal|gaspedal|brakeswitch|pedaltravel|bremslichtschalter/i.test(
                label
            )
        )
            return;
        matches.push({ iface, field, mode, member, type });
    }
    for (const [iface, spec] of Object.entries(db.interfaces)) {
        for (const group of ['fields', 'events']) {
            for (const [field, d] of Object.entries(spec[group] || {})) {
                const mode =
                    group === 'events'
                        ? 'broadcast'
                        : d.notifier
                          ? 'notification'
                          : d.getter && d.getter.id
                            ? 'getter'
                            : null;
                if (!mode) continue;
                check(iface, field, mode, '', d.dataRef);
                function walk(ref, path, seen) {
                    if (!ref || seen.has(ref) || seen.size > 10) return;
                    const type = db.datatypes[ref];
                    if (!type) return;
                    const next = new Set(seen);
                    next.add(ref);
                    for (const k of ['extends', 'baseType', 'elementDataRef', 'dataRef'])
                        walk(type[k], path, next);
                    for (const m of type.members || []) {
                        const name = path ? path + '.' + m.name : m.name;
                        check(iface, field, mode, name, m.dataRef);
                        walk(m.dataRef, name, next);
                    }
                }
                walk(d.dataRef, '', new Set());
                for (const arg of Array.isArray(d.arguments) ? d.arguments : []) {
                    check(iface, field, mode, arg.name, arg.dataRef);
                    walk(arg.dataRef, arg.name, new Set());
                }
            }
        }
    }
    return matches;
}
if (require.main === module) {
    if (!process.argv[2]) throw Error('Supply a local catalog path');
    const found = inspect(JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(found, null, 2));
}
module.exports = { inspect };
