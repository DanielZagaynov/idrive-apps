'use strict';
/*
 * The car is a second display. A personal browser handles Spotify,
 * including sign-in. No web API client, passwords or tokens on the MGU.
 * Expose one local endpoint only while pairing or paired, over the
 * owner's loopback SSH forward. No account or song data goes to disk.
 */
const fs = require('fs');
const path = require('path');
const { STRIP } = require('./picker.js');
const { decode } = require('./png.js');
const PORT = 43827, W = STRIP.w, H = STRIP.h;
const FILES = {
    '/': ['index.html', 'text/html'],
    '/callback': ['index.html', 'text/html'],
    '/brand.svg': ['brand.svg', 'image/svg+xml'],
    '/icon.svg': ['icon.svg', 'image/svg+xml'],
    '/music.css': ['music.css', 'text/css'],
    '/spotify.js': ['spotify.js', 'text/javascript'],
    '/screen.js': ['screen.js', 'text/javascript']
};
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; " +
    "connect-src 'self' https://accounts.spotify.com https://api.spotify.com; " +
    "img-src 'self' https://i.scdn.co https://*.scdn.co; base-uri 'none'; " +
    "form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const empty = () => {};
function reply(res, code, value) {
    if (!res || res.finished || res.destroyed) return;
    res.writeHead(code, {'Content-Type':'application/json'});
    res.end(JSON.stringify(value || {}));
}

// The browser rasterises titles, including non-Latin scripts. Accept a
// single fixed-size alpha plane. Placement, colours and lifetime are local.
function paint(mask) {
    const pixels = Buffer.alloc(W * H * 4);
    for (let i = 0, o = 0; i < W * H; i++, o += 4) {
        const logo = i%W < 46, sub = !logo && i < W * 28, a = mask ? mask[i] : 0;
        pixels[o] = 11 + Math.round((logo ? 244 : sub ? 124 : 238) * a / 255);
        pixels[o+1] = 21 + Math.round((logo ? 234 : sub ? 216 : 230) * a / 255);
        pixels[o+2] = 30 + Math.round((sub ? 161 : 225) * a / 255);
        if (i % W < 4) { pixels[o]=58; pixels[o+1]=218; pixels[o+2]=145; }
        pixels[o+3] = 255;
    }
    return pixels;
}

function message(assets, key) {
    const pixels = paint(), img = decode(fs.readFileSync(path.join(assets, 'music', key + '.png')));
    const dx = Math.floor((W - img.width) / 2), dy = Math.floor((H - img.height) / 2);
    if (dx < 0 || dy < 0) throw Error('Row too large');
    for (let y=0; y<img.height; y++) for (let x=0; x<img.width; x++) {
        const a = (y*img.width+x)*4, b = ((dy+y)*W+x+dx)*4, k=img.data[a+3]/255;
        for (let j=0; j<3; j++) pixels[b+j]=Math.round(img.data[a+j]*k + pixels[b+j]*(1-k));
    }
    return pixels;
}

class MusicLink {
    constructor(assets, callbacks) {
        this.assets = assets;
        this.cb = callbacks;
        this.seq = 0;
        this.list = 0;
        this.sockets = new Set();
        this.state = 'off';
        this.pin = '';
        this.event = { op:'close', seq:0 };
    }

    open(port) {
        this.stop();
        if (!this.cb.parked()) return;
        const server = this.server = require('http').createServer((req,res) => this._request(req,res));
        this.state = 'starting';
        server.maxConnections = 10;
        server.maxHeadersCount = 36;
        server.setTimeout(12500, socket => socket.destroy());
        server.on('connection', s => {
            this.sockets.add(s);
            s.on('close', () => this.sockets.delete(s));
        });
        server.on('error', () => { if (this.server === server) this.stop('error'); });
        server.listen(port === undefined ? PORT : port, '127.0.0.1', () => {
            if (this.server !== server) return;
            if (!this.cb.parked()) { this.stop(); return; }
            this.host = '127.0.0.1:' + server.address().port;
            const n = require('crypto').randomBytes(4).readUInt32BE(0) % 1000000;
            this.pin = ('000000' + n).slice(-6);
            this.until = Date.now() + 300000;
            this.tries = 0;
            this.state = 'pair';
            this.cb.changed();
        });
    }

    stop(reason) {
        const server = this.server;
        this.server = this.token = null;
        this.pin = '';
        this.until = 0;
        this.state = reason || 'off';
        this.closeRow();
        if (!server) return;
        try { server.close(empty); } catch (e) { /* closed */ }
        this.sockets.forEach(s => s.destroy());
        this.sockets.clear();
        this.cb.changed();
    }

    tick(now) {
        if (!this.server) return;
        if (!this.token) {
            if (!this.cb.parked()) this.stop();
            else if (this.until && now >= this.until) this.stop('expired');
        } else if (now - this.last >= 120000) this.stop('expired');
        else if (now - this.last >= 14000 && this.state === 'ready') {
            this.state = 'asleep';
            this.closeRow();
            this.cb.changed();
        }
    }

    _notify(op, extra) {
        this.ready = false;
        this.event = Object.assign({ op, seq:++this.seq, list:this.list, turn:this.turn || 0 }, extra);
        this._answer();
    }

    _answer() {
        clearTimeout(this.timer);
        const wait = this.waiter;
        this.waiter = null;
        reply(wait,200,this.event);
    }

    closeRow() {
        this.showing = false;
        this.grant = false;
        this._notify('close');
    }

    roll(steps, fresh) {
        if (!Number.isInteger(steps) || !steps || Math.abs(steps)>24 || this.state !== 'ready') return false;
        if (fresh || !this.showing) {
            this.list++;
            this.turn = steps > 0 ? steps - 1 : steps;
        } else this.turn += steps;
        this.showing = true;
        this.grant = false;
        this._notify('browse');
        return true;
    }

    click() {
        if (!this.ready || !this.showing || this.state !== 'ready' || !this.cb.live()) return false;
        this.grant = true;
        this.deadline = Date.now() + 3200;
        this._notify('play', { selected:this.seq });
        return true;
    }

    _request(req, res) {
        const server = this.server;
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',CSP);
        res.setHeader('X-Frame-Options','DENY');
        if (!server || !this.host || req.headers.host !== this.host ||
            req.socket.remoteAddress !== '127.0.0.1') return reply(res,403);
        const url = req.url.split('?')[0];
        if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(FILES,url)) {
            const file = FILES[url];
            fs.readFile(path.join(this.assets,'music',file[0]),(err,data) => {
                if (err) return reply(res,404);
                if (this.server !== server || res.destroyed) return;
                res.writeHead(200,{'Content-Type':file[1]+'; charset=utf-8'});
                res.end(data);
            });
            return;
        }
        if (req.method !== 'POST' || req.headers.origin !== 'http://'+this.host ||
            req.headers['content-type'] !== 'application/json' ||
            req.headers['x-wheel'] !== '1') return reply(res,403);
        const size = Number(req.headers['content-length']);
        if (!(size > 0 && size <= (url==='/frame' ? 34000 : 512))) return reply(res,413);
        const chunks = [];
        req.on('error', empty);
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            if (server !== this.server) return reply(res,410);
            try {
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                if (!body || typeof body!=='object') return reply(res,400);
                this._dispatch(url,body,res);
            } catch (e) { reply(res,400); }
        });
    }

    _dispatch(url, b, res) {
        this.tick(Date.now());
        if (url === '/pair') {
            if (!this.pin || !this.cb.parked() || this.token || !this.server) return reply(res,403);
            if (this.pin !== b.pin) {
                reply(res,403);
                if (++this.tries >= 5) this.stop('expired');
                return;
            }
            this.token = require('crypto').randomBytes(32).toString('hex');
            this.state = 'ready';
            this.last = Date.now();
            this.pin = '';
            this.cb.changed();
            return reply(res,200,{ token:this.token, seq:this.seq });
        }
        if (!this.token || b.token !== this.token) return reply(res,401);
        if (url === '/disconnect') {
            reply(res,200);
            if (b.disable === true && this.cb.disable) this.cb.disable();
            this.stop();
            return;
        }
        if (url === '/events') {
            this.last = Date.now();
            if (this.state !== 'ready') { this.state='ready'; this.cb.changed(); }
            if (this.waiter) reply(this.waiter,409);
            this.waiter = res;
            res.on('close', () => { if (this.waiter === res) this.waiter = null; });
            if (b.seq !== this.seq) this._answer();
            else {
                clearTimeout(this.timer);
                this.timer = setTimeout(() => this._answer(), 5000);
            }
            return;
        }
        if (!this.showing || this.state !== 'ready' || b.seq !== this.seq || !this.cb.live())
            return reply(res,409);
        if (url === '/confirm') {
            if (!this.grant || this.event.op !== 'play' || Date.now() >= this.deadline) return reply(res,409);
            this.grant = false;
            return reply(res,200,{ ok:true });
        }
        if (url !== '/frame' || typeof b.mask !== 'string' || b.mask.length !== W*H*4/3)
            return reply(res,400);
        const mask = Buffer.from(b.mask,'base64');
        if (mask.length !== W*H) return reply(res,400);
        const shown = this.cb.frame(paint(mask));
        this.ready = !!(shown && b.ready === true && this.event.op === 'browse');
        reply(res,shown ? 200 : 409);
    }
}

module.exports = { MusicLink, message, paint };
