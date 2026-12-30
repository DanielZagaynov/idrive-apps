'use strict';
/* Vehicle2 supplies speed in 1/64 km/h. The menu is independent of this
 * connection. Playing always needs a current, valid stationary reading. */
const someipBuilders = require('oap-sdk/src/someip/someipBuilders');

const VEHICLE = 'de.bmw.infotainment.vehicle.Vehicle2';
const PARKED_KMH = 0;
const FRESH_MS = 3000;
const POLL_MS = 1000;

class Speed {
    constructor(log, now, onChange) {
        this.log = log;
        this.now = now || Date.now;
        this.onChange = onChange || (() => {});
        this.reading = null;
        this.proxy = null;
        this.sequence = 0;
        this.running = false;
    }

    start() {
        if (this.running) return;
        this.running = true;
        this._connect();
        this.timer = setInterval(() => this.poll(), POLL_MS);
    }

    _connect() {
        // Use the same typed interface as Cluster Themes. Some SDK versions
        // only expose buildTypedProxy. A failed service must not stop HMI setup.
        Promise.resolve().then(() => {
            if (typeof someipBuilders.buildTypedProxy !== 'function') {
                return someipBuilders.buildAndInitTypedProxy(VEHICLE, '1', 10000);
            }
            return someipBuilders.buildTypedProxy(VEHICLE, '1')
                .then((p) => Promise.resolve(p.init()).then(() => p.waitUntilAvailable()).then(() => p));
        }).then((p) => {
            if (!this.running) {
                if (p.shutdown) return p.shutdown();
                return;
            }
            if (!p.statusCarSpeed2) throw new Error('Vehicle2.statusCarSpeed2 unavailable');
            this.proxy = p;
            this.log.info('speed: connected');
            const attr = p.statusCarSpeed2;
            if (typeof attr.subscribe === 'function') {
                Promise.resolve().then(() => attr.subscribe((v) => {
                    if (p === this.proxy) this._receive(v, ++this.sequence, this.now());
                })).catch((err) => this.log.warn('speed notifications unavailable: ' + err.message));
            }
            return this.poll();
        }).catch((err) => {
            if (!this.running) return;
            this.log.warn('speed: ' + err.message + ', retrying');
            this.retry = setTimeout(() => this._connect(), 5000);
        });
    }

    _receive(sample, sequence, at) {
        // A delayed getter must not overwrite a later movement notification,
        // or make a value fresh merely because an old request just completed.
        if (!this.running || sequence !== this.sequence) return;
        const raw = sample && sample.speedVehicleCentreOfGravity;
        this.reading = Number.isInteger(raw) && raw >= 0 && raw < 65535
            ? { kmh: raw / 64, at } : null;
        this.onChange();
    }

    poll() {
        const attr = this.proxy && this.proxy.statusCarSpeed2;
        if (!attr || typeof attr.getValue !== 'function') return Promise.resolve();
        const sequence = ++this.sequence, at = this.now();
        return Promise.resolve().then(() => attr.getValue())
            .then((v) => this._receive(v, sequence, at), () => {}); // expires even if reads fail
    }

    fresh() {
        if (!this.reading) return false;
        const age = this.now() - this.reading.at;
        return age >= 0 && age < FRESH_MS;
    }

    parked() { return this.fresh() && this.reading.kmh === PARKED_KMH; }

    kmh() { return this.fresh() ? this.reading.kmh : null; }

    stop() {
        this.running = false;
        this.reading = null;
        clearInterval(this.timer);
        clearTimeout(this.retry);
        const p = this.proxy;
        this.proxy = null;
        if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
    }
}

module.exports = { Speed, PARKED_KMH, FRESH_MS };
