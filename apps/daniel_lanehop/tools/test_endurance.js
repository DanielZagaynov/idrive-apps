'use strict';
// Run 16 minutes of 30 Hz game time without waiting for real-time ticks.
// Keep the model, image bank, renderer serialization and writes in this
// process. The native GPU, BMW SDK and hardware memory are not simulated.
const assert = require('assert');
const { Arcade, catalog } = require('../src/library.js');
const { RenderClient } = require('../src/mgu_render_client.js');
const { Covers } = require('../src/covers.js');
const { Ops } = require('../src/draw.js');

const op = new Ops(),
    width = (1692 * 132) / 544;
const gpu = new RenderClient('daniel_lanehop', console);
const arcade = new Arcade({ best: 40 }, 245);
const bank = (gpu.kit = new Covers(gpu, console));
gpu.ready = gpu.native = gpu.connected = true;
gpu.placement = {};
gpu.sock = {
    write(b, cb) {
        assert.strictEqual(b.length, b.readUInt32LE(4) + 8);
        if (cb) cb();
        return true;
    }
};

async function settle() {
    const until = Date.now() + 5000;
    while (bank.busy && Date.now() < until) await new Promise(r => setTimeout(r, 2));
    assert(!bank.busy && !bank.failed.size);
}

async function run() {
    let peak = 0,
        frames = 0;
    function frame() {
        arcade.update(1 / 30);
        bank.focus(arcade);
        assert(gpu.frame(arcade.draw(op, width, bank)));
        assert(gpu.imageBytes <= 8 * 1048576);
    }
    for (let j = 0; j < 4; j++) {
        for (let i = 0; i < catalog.length; i++) {
            frame();
            await settle();
            frame();
            arcade.input('press');
            frame();
            await settle();
            frame();
            arcade.input('press');
            for (let k = 0; k < 600; k++) {
                if (k % 8 === 0) arcade.input('press');
                frame();
                frames++;
                if (k % 16 === 0) peak = Math.max(peak, process.memoryUsage().rss);
            }
            arcade.home();
            arcade.input('right');
        }
        bank.release();
        assert.strictEqual(gpu.imageBytes, 0);
        assert.strictEqual(arcade.sessions.length, catalog.length);
    }
    assert(bank.decoded.size <= 3 * catalog.length + 3);
    console.log(
        frames +
            ' play frames, four full library tours. Sampled desktop RSS peak ' +
            (peak / 1048576).toFixed(1) +
            ' MiB. Renderer resources returned to zero on each exit.'
    );
}
run().catch(e => {
    console.error(e);
    process.exitCode = 1;
});
