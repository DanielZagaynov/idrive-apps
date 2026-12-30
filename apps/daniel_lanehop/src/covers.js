'use strict';
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { catalog } = require('./catalog.js');
const { wrap } = require('./art.js');
const { newImage, premultiply } = require('./mgu_render_client.js');
const packaged = path.join(__dirname, '..', 'assets', 'library');
const root =
    process.env.LANEHOP_ASSETS ||
    (fs.existsSync(packaged) ? packaged : path.join(__dirname, '..', 'package', 'assets', 'library'));

function dimensions(id) {
    if (id === 501) return [365, 80];
    if (id === 502 || id === 503) return [900, 72];
    if (id > 0 && id <= catalog.length) return [864, 328];
    if (id > 100 && id <= 100 + catalog.length) return [336, 260];
    if (id > 200 && id <= 200 + catalog.length) return [860, 100];
    return null;
}

// Priority always follows the current selection. Disk I/O and decompression
// happen outside the controller handler. Keep at most three large posters
// on the GPU. Reuse immutable decoded pixels for the lifetime of the session
// so turning past the same game doesn't drive repeated allocation and GC.
// The menu can also draw every title with native primitives alone.
class Covers {
    constructor(gpu, log, folder) {
        this.root = folder || root;
        this.gpu = gpu;
        this.log = log;
        this.imageById = new Map();
        this.decoded = new Map();
        this.desired = new Set();
        this.failed = new Set();
        this.mode = null;
        this.busy = false;
    }
    focus(a) {
        const i = a.index,
            n = catalog.length;
        const resume = a.menu && a.resumable(i);
        const mode = a.menu ? 'list' + i + (resume ? 'R' : '') : a.current.state === 'ready' ? 'intro' + i : 'play';
        if (mode === this.mode) return;
        this.mode = mode;
        const need = new Set(),
            at = d => catalog[wrap(i + d, n)].art;
        if (a.menu) {
            [
                at(0),
                100 + at(-1),
                100 + at(1),
                501,
                resume ? 503 : 502,
                at(1),
                at(-1),
                100 + at(0),
                100 + at(2),
                100 + at(-2)
            ].forEach(id => need.add(id));
            // Side cards reappear every two turns. Keep the ones already
            // decoded until play starts rather than uploading each twice.
            this.imageById.forEach((img, id) => {
                if (id > 100 && id < 200) need.add(id);
            });
        } else if (a.current.state === 'ready' && i !== 0) need.add(200 + at(0));
        this.keep(need);
    }
    keep(need) {
        clearTimeout(this.expiry);
        this.desired = need;
        for (const id of need) {
            if (this.decoded.has(id)) this.imageById.set(id, this.decoded.get(id));
        }
        this.imageById.forEach((img, id) => {
            if (need.has(id)) return;
            this.gpu.dropImage(img);
            this.imageById.delete(id);
        });
        this.next();
    }
    release() {
        this.mode = null;
        this.keep(new Set());
        // Back, app switching and renderer reconnects may lead straight
        // back here. Free the CPU cache too once the app has stayed hidden.
        this.expiry = setTimeout(() => this.decoded.clear(), 60000);
        this.expiry.unref();
    }
    next() {
        if (this.busy) return;
        let id = 0;
        for (const key of this.desired) {
            if (!this.imageById.has(key) && !this.failed.has(key)) {
                id = key;
                break;
            }
        }
        if (!id) return;
        this.busy = true;
        const done = (err, item) => {
            this.busy = false;
            if (err) {
                this.failed.add(id);
                this.log.warn('Games poster ' + id + ': ' + err.message);
            } else if (item && this.mode !== null) {
                this.decoded.set(id, item);
                if (this.desired.has(id)) this.imageById.set(id, item);
            }
            this.next();
        };
        fs.readFile(path.join(this.root, id + '.bin'), (err, packed) => {
            if (!this.desired.has(id)) return done();
            if (err || packed.length < 9 || packed.length > 1500000) return done(err || new Error('Bad file size'));
            const w = packed.readUInt32LE(0),
                h = packed.readUInt32LE(4);
            const expected = dimensions(id);
            if (!expected || w !== expected[0] || h !== expected[1]) return done(new Error('Bad poster dimensions'));
            // One byte of slack makes a valid packet fit in one decode,
            // without triggering a second large allocation on Node 8.
            const size = w * h * 4 + 20;
            const decoder = zlib.createInflate({ chunkSize: size + 1 });
            let packet,
                complete = false;
            const finish = (error, image) => {
                if (complete) return;
                complete = true;
                // Node 8 may still be writing inside the data callback.
                process.nextTick(() => decoder.destroy());
                done(error, image);
            };
            decoder.on('error', finish);
            decoder.on('data', chunk => {
                if (complete) return;
                if (packet || chunk.length !== size) return finish(new Error('Invalid pixel count'));
                packet = chunk;
            });
            decoder.on('end', () => {
                if (complete) return;
                if (!packet) return finish(new Error('Incomplete pixels'));
                const item = newImage(id, w, h, packet);
                if (id >= 200) premultiply(item.data, item.data);
                finish(null, item);
            });
            decoder.end(packed.slice(8));
        });
    }
}
module.exports = { Covers, dimensions };
