'use strict';
const { clamp, TAU } = require('./art.js');

// A new game starts only on deliberate input. Physics runs at a fixed
// step, capped after a slow frame. Pausing freezes every timer and particle.
class Round {
    constructor(best, seed) {
        this.best = best || 0;
        this.seed = (seed || Date.now()) >>> 0;
        this.paused = false;
        this.reset();
    }
    reset() {
        this.score = this.time = this.tail = this.deadAt = 0;
        this.state = 'ready';
        this.death = '';
        this.newBest = false;
        this.effects = [];
        this.init();
    }
    random() {
        this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
        return this.seed / 4294967296;
    }
    points(n) {
        this.score = Math.max(0, this.score + n);
        if (this.score > this.best) {
            this.best = this.score;
            this.newBest = true;
        }
    }
    finish(why) {
        if (this.state !== 'playing') return;
        this.death = why;
        this.deadAt = this.time;
        this.state = 'over';
    }
    burst(x, y, c, count) {
        for (let i = 0; i < (count || 10) && this.effects.length < 55; i++) {
            const t = this.random() * TAU,
                v = 10 + this.random() * 26;
            this.effects.push({
                x,
                y,
                dx: Math.cos(t) * v,
                dy: Math.sin(t) * v - 12,
                c,
                life: 0.3 + this.random() * 0.42
            });
        }
    }
    paintFx(p) {
        for (const e of this.effects) p.box(e.x + p.cx, e.y, 1.6, 1.6, e.c, Math.min(e.life * 5, 1));
    }
    pause(on) {
        this.paused = !!on;
    }
    press() {
        this.move('press');
    }
    move(dir) {
        if (this.paused) return;
        if (this.state === 'over') {
            if (dir !== 'press' || this.time - this.deadAt < 0.55) return;
            this.reset();
        }
        const first = this.state === 'ready';
        this.state = 'playing';
        this.control(dir, first);
    }
    update(dt) {
        if (this.paused) return;
        const before = this.state;
        this.tail += clamp(dt, 0, 0.125);
        const h = 1 / 60;
        while (this.tail + 1e-9 >= h) {
            this.tail -= h;
            this.time += h;
            if (this.state === 'playing') this.step(h);
            for (let i = this.effects.length - 1; i >= 0; i--) {
                const e = this.effects[i];
                e.x += e.dx * h;
                e.y += e.dy * h;
                e.dy += 55 * h;
                e.life -= h;
                if (e.life <= 0) this.effects.splice(i, 1);
            }
        }
        if (before !== 'over' && this.state === 'over') return this.death;
    }
    step() {}
}
module.exports = { Round };
