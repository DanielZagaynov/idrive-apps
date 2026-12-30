'use strict';
const fs = require('fs');
const path = require('path');
const { decode } = require('./png.js');

const WIDTH = 320, HEIGHT = 208, STEP = 31, ROW_TOP = 32;
const firstRow = (i, count) => Math.max(0, Math.min(count - 5, i - 2));

function picture(base, list, index, active) {
    const img = decode(fs.readFileSync(path.join(base, list[index].id, 'picker.png')));
    if (img.width !== WIDTH || img.height !== HEIGHT) throw new Error('Unexpected picker dimensions');
    const row = list.findIndex(t => t.id === active) - firstRow(index, list.length);
    if (row >= 0 && row < 5) {
        // Small check beside the applied theme. Highlight follows browsing.
        const y = ROW_TOP + STEP * row + 16;
        for (let i = 0; i < 12; i++) {
            const dy = i < 4 ? i : 8 - i;
            for (let k = -1; k <= 1; k++) img.data.writeUInt32BE(0xf9ffffff, ((y + dy + k) * WIDTH + 289 + i) * 4);
        }
    }
    return img.data;
}

const MEMBERS = {
    menu: 'operationPushButtonSpecialFunction',
    steps: 'operationStepsKnurlSteeringWheel',
    press: 'operationPushButtonKnurlSteeringWheel'
};

// Debounce the two switches independently. A detent count is relative to
// 127 on every notification, unlike the centre controller's absolute dial.
class Wheel {
    constructor() {
        this.down = { menu: false, press: false };
        this.gpu = null;
        this.active = false;
    }

    release() {
        if (this.gpu) this.gpu.routeWheel(false);
        this.gpu = null;
        this.active = false;
    }

    // Called by the app's existing 250 ms visibility/telemetry check.
    tick(gpu, now) {
        if (this.gpu && (gpu !== this.gpu || !gpu.ready || !gpu.info || !gpu.info.wheel)) this.release();
        if (!gpu || !gpu.ready || !gpu.info || !gpu.info.wheel || this.failed === gpu.info) return;
        if (!this.gpu) {
            this.since = now;
            this.last = null;
            this.gpu = gpu;
        }
        if (this.last === null || now - this.last >= 450) {
            if (!gpu.routeWheel(true)) { this.release(); return; }
            this.last = now;
        }
        const confirmed = gpu.wheelConfirmed(now);
        if (!confirmed && (this.active || now - this.since > 1000)) {
            this.failed = gpu.info;
            this.release();
            return;
        }
        this.active = confirmed;
    }

    input(key, v, now) {
        const raw = v && typeof v === 'object' ? v[MEMBERS[key]] : v;
        let action;
        if (key === 'steps') {
            if (!Number.isInteger(raw) || raw === 127 || raw < 103 || raw > 151) return null;
            action = raw - 127;
        } else {
            const pressed = raw === 1 || raw === 'TASTER_GEDRUECKT' || raw === 'RAENDELRAD_GEDRUECKT';
            if (!pressed && raw !== 0 && raw !== 2 && raw !== 'KEINE_AKTION' &&
                raw !== 'INIT__S__KEINE_BETAETIGUNG' && raw !== 'KEINE_BETAETIGUNG' &&
                raw !== 'TASTER_NICHT_GEDRUECKT' && raw !== 'RAENDELRAD_NICHT_GEDRUECKT') return null;
            const edge = pressed && !this.down[key];
            this.down[key] = pressed;
            if (!edge) return null;
            action = key;
        }
        return this.active && this.gpu && this.gpu.wheelConfirmed(now) ? action : null;
    }
}

module.exports = { picture, firstRow, WIDTH, HEIGHT, ROW_TOP, STEP, Wheel };
