'use strict';
// A bounded, user-started diagnostic. No controls can be mapped from this.
const catalog = require('./pedals.js');
const { PedalSources } = require('./pedal_sources.js');
const { fields } = require('./monitor.js');

const MAX_MS = 7000;
const MANUAL_MS = 30000;
function blocked(reason) {
    return ['Check stopped', reason, 'Leave pedals untouched', 'Polling off'];
}
function describe(m, access, pages) {
    const first = pages[0];
    const gas = m.pedals.gasLine(m);
    const quality = m.pedals.gas && m.pedals.gas.quality;
    const qualifier = quality == null ? '' : ' / q ' + String(quality).slice(0, 14);
    const dsc = m.pedals.brakeDsc;
    const trace =
        dsc && dsc.recent.length && dsc.recent.every(Number.isInteger) ? dsc.recent.slice(-4).join(' > ') : null;
    const dscRow = trace
        ? 'DSC: ' +
          trace +
          ' / ' +
          dsc.changes +
          ' changes / ' +
          dsc.packets +
          ' msgs' +
          (first[2].includes('(old)') ? ' (old)' : '')
        : first[2];
    const signals = m.samples;
    const last = (k) => (signals[k] && signals[k].v != null ? signals[k].v : '?');
    const gear = last('selection') !== '?' ? last('selection') : last('stage');
    return [
        ('Gas: ' + access + ' / ' + gas + qualifier).slice(0, 60),
        dscRow.slice(0, 60),
        first[3].slice(0, 60),
        'Gear ' + gear + ' / ' + last('state') + ' / RPM ' + last('rpm') + ' / park brake ' + last('parkBrake')
    ];
}
class QuickCheck {
    constructor(observer, clock) {
        this.observer = observer;
        this.m = observer.monitor;
        this.clock = clock || { setTimeout, clearTimeout };
    }
    start(done) {
        this.stop();
        const o = this.observer,
            m = this.m,
            c = this.clock;
        const run = (this.run = {});
        const finish = (rows) => {
            if (this.run !== run) return;
            this.stop();
            done(rows);
        };
        const expired = () => finish(blocked('No fresh stationary result'));
        run.deadline = c.setTimeout(expired, MAX_MS);
        o.open(true);
        const seek = () => {
            if (this.run !== run) return;
            if (m.hadConflict || m.conflict()) return finish(blocked('Conflicting vehicle state'));
            if (!m.canInspectPedals()) {
                if (run.started) return finish(blocked('Stationary status lost'));
                run.tick = c.setTimeout(seek, 100);
                return;
            }
            if (!run.started) {
                run.started = true;
                const source = new PedalSources(fields, true);
                run.access = 'access unknown';
                run.cancel = catalog.scan(source, (error, data) => {
                    if (this.run !== run || run.taking) return;
                    run.scanDone = true;
                    if (!error && data.sources.gas.access) run.access = data.sources.gas.access;
                });
            }
            if (!run.taking && ((run.scanDone && run.enough) || run.cutoff)) {
                run.taking = true;
                if (run.cancel) run.cancel();
                o.takeSnapshot((pages) => {
                    if (this.run !== run) return;
                    if (m.hadConflict) return finish(blocked('Conflicting vehicle state'));
                    if (!pages.length || !m.canInspectPedals()) return expired();
                    finish(describe(m, run.access, pages));
                });
            }
            if (this.run === run) run.tick = c.setTimeout(seek, 100);
        };
        run.minimum = c.setTimeout(() => {
            run.enough = true;
        }, 1800);
        run.maxScan = c.setTimeout(() => {
            run.cutoff = true;
        }, 4800);
        run.setup = c.setTimeout(() => {
            if (!run.started) expired();
        }, 3000);
        seek();
    }
    stop() {
        const run = this.run;
        if (!run) return;
        this.run = null;
        for (const key of ['deadline', 'tick', 'minimum', 'maxScan', 'setup']) this.clock.clearTimeout(run[key]);
        if (run.cancel) run.cancel();
        this.observer.close();
    }
}
module.exports = { QuickCheck, MAX_MS, MANUAL_MS };
