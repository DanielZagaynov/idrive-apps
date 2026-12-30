'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const path = require('path');
const { Arcade, catalog } = require('../src/library.js');
const { RenderClient } = require('../src/mgu_render_client.js');
const { Covers } = require('../src/covers.js');
const { Ops } = require('../src/draw.js');
const inspect = require('./inspect_frame.js');
const assets = path.join(__dirname, '..', 'package', 'assets', 'library');
const op = new Ops();
const w = (1692 * 132) / 544;
assert.strictEqual(new Set(catalog.map(d => d.id)).size, 12);
assert.strictEqual(new Arcade({ best: 41 }).records.lanehop, 41);
assert.strictEqual(new Arcade({ best: 19, scores: { lanehop: 42 } }).records.lanehop, 42);
const invalid = new Arcade({ best: '42', scores: { skypost: Infinity, tidal: -100 }, last: 'old' });
assert.strictEqual(invalid.index, 0);
assert(Object.keys(invalid.records).every(k => invalid.records[k] === 0));

let seed = 245;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const controls = ['press', 'press', 'press', 'left', 'right', 'back', 'forward'];
let count = 0,
    max = 0;
for (const d of catalog) {
    const a = new Arcade({ last: d.id, best: 7 }, 1234);
    for (const width of [268, 324, w, 480]) {
        inspect(a.draw(op, width).words());
        a.tap(width / 2, 66, width);
        assert(!a.menu && a.current.state === 'ready');
        inspect(a.draw(op, width).words());
        a.tap(width - 18, 121, width);
        assert(a.menu);
    }
    a.input('press');
    const g = a.current;
    a.input('press');
    for (let i = 0; i < 360; i++) {
        if (i % 9 === 0)
            a.input(controls[Math.floor(random() * controls.length)], 'dial', 1 + Math.floor(random() * 4));
        if (i % 51 === 0) a.tap(random() * w, 5 + random() * 95, w);
        a.update(i % 90 === 0 ? 0.37 : 1 / 30);
        const width = [268, 365, w, 456][i % 4];
        const words = a.draw(op, width).words();
        try {
            inspect(words);
        } catch (e) {
            throw new Error(d.title + ' frame ' + i + ' ' + e.message);
        }
        count++;
        max = Math.max(max, words.byteLength);
        assert(Number.isSafeInteger(g.score) && g.score >= 0 && g.best >= 0);
        if (i === 109) {
            const t = g.time,
                x = g.score;
            a.pause(true);
            a.input('press');
            a.update(5);
            a.input('menu');
            assert(!a.menu && g.time === t && g.score === x);
            a.pause(false);
        }
        if (i === 211 && g.state === 'playing') {
            a.home();
            a.input('right');
            a.input('press');
            a.update(0.1);
            assert(g.paused && !a.current.paused);
            a.home();
            a.input('left');
            a.input('press');
            assert.strictEqual(a.current, g);
        }
        if (g.state === 'over' && g.time - g.deadAt > 0.75) a.input('press');
    }
    a.home();
    const record = a.snapshot(),
        restored = new Arcade(JSON.parse(JSON.stringify(record)));
    assert.strictEqual(restored.def.id, d.id);
    assert.deepStrictEqual(restored.snapshot(), record);
    assert(record.scores[d.id] >= g.score && record.best >= 7);
}
console.log('Validated ' + count + ' native frames and records in four aspect ratios. Max ' + max + ' bytes.');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function frameWrites() {
    const gpu = new RenderClient('daniel_lanehop', console),
        writes = [];
    gpu.ready = gpu.native = gpu.connected = true;
    gpu.placement = {};
    gpu.sock = {
        write(b, flush) {
            writes.push({ b, flush });
            return true;
        }
    };
    gpu.frameWords(new Uint32Array([1, 0x123456ff]));
    gpu.frameWords(new Uint32Array([1, 0x998877ff]));
    assert.strictEqual(writes[0].b.readUInt32LE(12), 0x123456ff, 'overwrote in-flight frame');
    assert.strictEqual(writes[1].b.readUInt32LE(12), 0x998877ff);
    writes[0].flush();
    gpu.frameWords(new Uint32Array([1, 0xabcdef01]));
    assert.strictEqual(writes[2].b.buffer, writes[0].b.buffer, 'flushed buffer was not reused');
    assert.strictEqual(writes[1].b.readUInt32LE(12), 0x998877ff, 'outstanding frame changed');
    writes[1].flush();
    writes[2].flush();
}
frameWrites();

async function idle(bank) {
    const until = Date.now() + 5000;
    while (bank.busy && Date.now() < until) await wait(5);
    assert(!bank.busy, 'assets failed to settle');
}
async function brokenArt(gpu) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'games-poster-test-'));
    const raw = fs.readFileSync(path.join(assets, '1.bin'));
    const header = raw.slice(0, 8);
    const file = path.join(temp, '1.bin');
    const validLength = 864 * 328 * 4 + 20;
    const invalid = [
        Buffer.alloc(6),
        Buffer.alloc(15, 255),
        raw.slice(0, 19),
        Buffer.concat([header, zlib.deflateSync(Buffer.alloc(validLength - 1))]),
        Buffer.concat([header, zlib.deflateSync(Buffer.alloc(validLength + 100000))])
    ];
    try {
        for (const item of invalid) {
            fs.writeFileSync(file, item);
            let errors = 0;
            const bank = new Covers(
                gpu,
                {
                    warn() {
                        errors++;
                    }
                },
                temp
            );
            bank.mode = 'test';
            bank.keep(new Set([1]));
            await idle(bank);
            assert.strictEqual(errors, 1);
            assert(!bank.decoded.size && !bank.imageById.size);
        }
    } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(temp);
    }
    console.log('Rejected invalid dimensions, truncated, short and oversized artwork without losing the library.');
}
async function covers() {
    const a = new Arcade({ best: 40 }, 245);
    const gpu = new RenderClient('daniel_lanehop', console);
    const bank = (gpu.kit = new Covers(gpu, console, assets));
    const live = new Map();
    let peak = 0,
        peakGPU = 0,
        uploads = 0,
        rss = 0;
    gpu.ready = gpu.native = true;
    gpu.placement = {};
    gpu._write = (b, flushed) => {
        const type = b.readUInt32LE(0);
        if (type === 10) {
            const id = b.readUInt32LE(8),
                w = b.readUInt32LE(12),
                h = b.readUInt32LE(16);
            assert(!live.has(id));
            assert.strictEqual(w * h * 4 + 20, b.length);
            live.set(id, w * h * 4);
            uploads++;
        } else if (type === 11) assert(live.delete(b.readUInt32LE(8)));
        else if (type === 7) inspect(new Uint32Array(b.buffer, b.byteOffset + 8, (b.length - 8) / 4), live);
        if (flushed) flushed();
        return true;
    };
    const frame = () => {
        bank.focus(a);
        a.update(1 / 30);
        assert(gpu.frame(a.draw(op, w, bank)));
        let size = 0;
        bank.decoded.forEach(img => {
            size += img.packet.length;
        });
        peak = Math.max(peak, size);
        peakGPU = Math.max(peakGPU, gpu.imageBytes);
        rss = Math.max(rss, process.memoryUsage().rss);
    };
    frame();
    await idle(bank);
    frame();
    assert(live.has(1) && live.has(112) && live.has(102) && live.has(501) && live.has(502));
    const loaded = uploads;
    for (let i = 0; i < 10; i++) frame();
    assert.strictEqual(uploads, loaded, 'static gallery retransmitted a texture');
    for (let i = 0; i < 36; i++) {
        a.input('right');
        frame();
        await idle(bank);
        frame();
        assert(live.has(a.def.art));
    }
    for (let i = 0; i < 100; i++) {
        a.input(random() > 0.4 ? 'right' : 'left', 'dial', Math.ceil(random() * 12));
        frame();
        if (i % 9 === 0) await wait(1);
    }
    await idle(bank);
    frame();
    assert(live.has(a.def.art));
    assert(peak < 18 * 1048576 && peakGPU < 8 * 1048576, 'cover cache grew without bound');
    assert(uploads < 165, 'unexpected uploads while turning');
    const warm = bank.imageById.get(a.def.art);
    bank.release();
    assert(!live.size && !bank.imageById.size);
    frame();
    assert.strictEqual(bank.imageById.get(a.def.art), warm, 'quick return decoded the same cover twice');
    frame();
    a.input('press');
    frame();
    a.input('press');
    frame();
    await idle(bank);
    assert(!live.size && !bank.imageById.size && !gpu.imageBytes);
    a.home();
    frame();
    bank.release();
    await idle(bank);
    assert(!live.size && !bank.imageById.size, 'late cover revived a hidden page');
    console.log(
        '136 turns, ' +
            uploads +
            ' image uploads. Peak CPU covers ' +
            (peak / 1048576).toFixed(2) +
            ' MiB, GPU ' +
            (peakGPU / 1048576).toFixed(2) +
            ' MiB, desktop RSS ' +
            (rss / 1048576).toFixed(1) +
            ' MiB.'
    );
    let warnings = 0;
    const absent = new Covers(
        gpu,
        {
            warn: () => {
                warnings++;
            }
        },
        path.join(assets, 'absent')
    );
    absent.focus(a);
    await idle(absent);
    assert(warnings > 0 && !absent.imageById.size);
    inspect(a.draw(op, w, absent).words());
    assert(!op.images.size);
    a.input('press');
    a.input('press');
    a.update(1 / 30);
    inspect(a.draw(op, w, absent).words());
    console.log('Missing artwork still leaves a playable library. Cover calls released cleanly.');
    await brokenArt(gpu);
}
covers().catch(e => {
    console.error(e);
    process.exitCode = 1;
});
