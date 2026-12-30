'use strict';
/* Runs in the personal companion browser. Keep access and refresh tokens
 * in memory. Only PKCE state needs to survive the round trip to Spotify. */
(function (root) {
    const REDIRECT = 'http://127.0.0.1:43827/callback';
    const SCOPES = ['user-library-read','user-read-playback-state','user-modify-playback-state'];
    const ACCOUNT = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1';
    const PAGE = 50, TTL = 60000;
    const text = s => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,240) : '';
    const short = (s, n) => s.length > n ? s.slice(0,n-1)+'…' : s;
    function fail(message) { throw new Error(message); }
    function track(t) {
        if (!t || t.type !== 'track' || !/^[A-Za-z0-9]{22}$/.test(t.id) || t.uri !== 'spotify:track:'+t.id ||
            t.is_local || t.is_playable === false || t.restrictions || !text(t.name)) return null;
        const images = t.album && t.album.images;
        const cover = Array.isArray(images) && images.find(i => i && /^https:\/\/i\.scdn\.co\/image\/[0-9a-z]+$/i.test(i.url));
        const artist = Array.isArray(t.artists) ? t.artists.map(a=>text(a && a.name)).filter(Boolean).join(', ') : '';
        return { id:t.id, title:text(t.name), artist, uri:t.uri, href:'https://open.spotify.com/track/'+t.id,
            cover:cover ? cover.url : '' };
    }
    function phone(p) {
        const d = p && p.device;
        if (!d || d.is_active !== true || !d.id || d.is_restricted !== false ||
            d.is_private_session || String(d.type).toLowerCase() !== 'smartphone')
            fail('Start Spotify on your phone');
        return { id:d.id, name:short(text(d.name)||'Phone',50), current:track(p.item),
            playing:p.is_playing === true, blocked:p.currently_playing_type === 'ad' };
    }
    function b64(bytes) {
        return btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    }
    async function authorize(client, crypto) {
        if (!/^[a-fA-F0-9]{32}$/.test(client)) fail('Check the client ID');
        const state=b64(crypto.getRandomValues(new Uint8Array(32)));
        const verifier=b64(crypto.getRandomValues(new Uint8Array(64)));
        const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
        const params = new URLSearchParams({
            response_type:'code',client_id:client,redirect_uri:REDIRECT,scope:SCOPES.join(' '),
            state,code_challenge_method:'S256',code_challenge:challenge
        });
        return { url:ACCOUNT+'/authorize?'+params.toString(), saved:{client,state,verifier,issued:Date.now()} };
    }

    class Api {
        constructor(send) {
            this.send=send;
            this.closed=false;
            this.retryAt=0;
        }
        close() {
            this.closed=true;
            this.access=this.refresh=this.client='';
        }
        async exchange(params,saved) {
            if (!saved || !params.get('code') || !saved.state || saved.state !== params.get('state') ||
                !saved.verifier || Date.now()-saved.issued>600000 || !/^[a-fA-F0-9]{32}$/.test(saved.client))
                fail('Restart Spotify sign-in');
            this.client=saved.client;
            await this.tokens({grant_type:'authorization_code', code:params.get('code'), redirect_uri:REDIRECT,
                code_verifier:saved.verifier});
        }
        async fetch(url,method,headers,body) {
            if (this.closed) fail('Disconnected');
            if (Date.now()<this.retryAt) fail('Spotify busy. Try later');
            const controller = new AbortController();
            const timer=setTimeout(()=>controller.abort(),6000);
            try {
                const r=await this.send(url,{method,headers,body,signal:controller.signal,cache:'no-store',
                    credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
                if (this.closed) fail('Disconnected');
                if (r.status===429) {
                    this.retryAt=Date.now()+Math.max(1,Number(r.headers.get('retry-after'))||30)*1000;
                    fail('Spotify busy. Try later');
                }
                if (r.status===204) return {status:r.status,data:null};
                return {status:r.status,data:r.ok ? await r.json() : null};
            } catch(e) {
                if (this.closed) fail('Disconnected');
                if (this.retryAt>Date.now()) fail('Spotify busy. Try later');
                fail('Check your connection');
            } finally { clearTimeout(timer); }
        }
        async tokens(params) {
            const result=await this.fetch(ACCOUNT+'/api/token','POST',{'Content-Type':'application/x-www-form-urlencoded'},
                new URLSearchParams(Object.assign({client_id:this.client},params)).toString());
            const t=result.data;
            if (this.closed || !t || !t.access_token || !t.expires_in || (t.scope && !SCOPES.every(x=>t.scope.split(' ').includes(x))))
                fail('Sign in again on companion');
            this.access=t.access_token;
            this.refresh=t.refresh_token||this.refresh;
            this.until=Date.now()+t.expires_in*1000-60000;
        }
        async renew() {
            if (this.renewing) return this.renewing;
            if (!this.refresh) fail('Sign in again on companion');
            this.renewing=this.tokens({grant_type:'refresh_token',refresh_token:this.refresh});
            try { await this.renewing; } finally { this.renewing=null; }
        }
        async request(path,body,allow) {
            if (!this.access || this.closed) fail('Sign in again on companion');
            if (Date.now()>=this.until) await this.renew();
            for (let attempt=0; attempt<2; attempt++) {
                const before=this.access;
                if (body && (!allow || !allow())) fail('Selection expired');
                const result=await this.fetch(API+path,body?'PUT':'GET', {
                    Authorization:'Bearer '+before, 'Content-Type':'application/json'
                },body ? JSON.stringify(body) : undefined);
                if (result.status===401 && !attempt && !body) {
                    if (before===this.access) await this.renew();
                    continue;
                }
                if (result.status===401) fail('Sign in again on companion');
                if (result.status===403) fail('Check Premium and app access');
                if (result.status===404) fail('Start Spotify on your phone');
                if (result.status!==200 && result.status!==204) fail('Spotify unavailable');
                return result.data;
            }
        }
        async active() { return phone(await this.request('/me/player')); }
        async page(offset) {
            const data=await this.request('/me/tracks?limit='+PAGE+'&offset='+offset);
            if (!data || !Number.isInteger(data.total) || data.total<0 || !Array.isArray(data.items) ||
                data.offset!==offset || data.items.length>PAGE) fail('Check your Liked Songs');
            return { offset, total:data.total, at:Date.now(), songs:data.items.map(i=>track(i && i.track)) };
        }
        async play(device,selected,allow) {
            const item=track({type:'track',id:selected.id,uri:selected.uri,name:selected.title});
            if (!item || !device) fail('Unavailable track');
            return this.request('/me/player/play?device_id='+encodeURIComponent(device),{uris:[item.uri]},allow);
        }
    }

    // Pages are memory-only. Multiple wheel turns share one request and the
    // most recent turn supersedes any outstanding selection or click.
    class Library {
        constructor(api, bridge, display) {
            this.api=api;
            this.bridge=bridge;
            this.display=display;
            this.pages=new Map();
            this.loading=new Map();
            this.seq=-1;
            this.list=-1;
            this.index=0;
        }
        async bind() {
            const state=await this.api.active();
            this.device=state.id;
            this.player=state;
            return state;
        }
        clear() {
            this.seq=-1;
            this.pages.clear();
            this.loading.clear();
            this.player=this.bound=this.displayed=null;
            this.device=null;
            this.api.close();
        }
        async page(start) {
            const cached=this.pages.get(start);
            if (cached && Date.now()-cached.at<TTL) return cached;
            if (this.loading.has(start)) return this.loading.get(start);
            if (this.loading.size>=3) fail('Turn again to browse');
            const p=this.api.page(start);
            this.loading.set(start,p);
            try {
                const page=await p;
                if (!this.device) fail('Disconnected');
                this.pages.delete(start);
                this.pages.set(start,page);
                if (this.pages.size>3) this.pages.delete(this.pages.keys().next().value);
                return page;
            } finally { this.loading.delete(start); }
        }
        async status() {
            const state=await this.api.active();
            if (!this.device || state.id!==this.device) fail('Return to the paired phone');
            if (state.blocked) fail('Playback is restricted');
            return state;
        }
        async initial() {
            const data=await Promise.all([this.status(),this.page(0)]);
            const player=data[0], page=data[1];
            if (!page.total) fail('No Liked Songs yet');
            const index=player.current ? page.songs.findIndex(t=>t && t.id===player.current.id) : -1;
            const start=index>=0 ? index : this.index<page.total ? this.index : 0;
            return {player,total:page.total,start};
        }
        async show(event, view, ready) {
            if (this.seq!==event.seq) return;
            this.display(view);
            await this.bridge.frame(event.seq,view,ready);
        }
        async accept(e) {
            if (!e || !Number.isSafeInteger(e.seq) || e.seq<=this.seq || !this.device) return;
            this.seq=e.seq;
            const chosen=this.displayed;
            this.displayed=null;
            if (e.op==='close') {
                this.bound=null;
                this.display({player:this.player,closed:true});
                return;
            }
            const live=()=>this.seq===e.seq && !!this.device;
            try {
                if (e.op==='browse') {
                    if (!Number.isSafeInteger(e.turn)) return;
                    if (!this.bound || e.list!==this.list) {
                        this.list=e.list;
                        this.bound=this.initial();
                    }
                    const seed=await this.bound;
                    if (!live()) return;
                    const index=((seed.start+e.turn)%seed.total+seed.total)%seed.total;
                    const page=await this.page(Math.floor(index/PAGE)*PAGE);
                    if (!live()) return;
                    if (page.total!==seed.total) {
                        this.pages.clear();this.index=0;this.bound=null;
                        fail('Library changed. Reopen');
                    }
                    this.index=index;
                    this.player=seed.player;
                    const song=page.songs[index-page.offset];
                    const view={player:this.player,song,index,total:seed.total,message:song?'':'Unavailable track'};
                    // Assign before waiting for the frame acknowledgement. An immediate
                    // press may reach the poll beside that acknowledgement.
                    if (song) this.displayed={seq:e.seq,list:e.list,view};
                    await this.show(e,view,!!song);
                } else if (e.op==='play' && chosen && chosen.seq===e.selected && chosen.list===e.list) {
                    const view=chosen.view;
                    const device=await this.status();
                    if (!live()) return;
                    if (!await this.bridge.confirm(e.seq) || !live()) return;
                    const until=Date.now()+800;
                    await this.api.play(device.id,view.song,()=>live() && Date.now()<until);
                    if (!live()) return;
                    await this.show(e,Object.assign({},view,{message:'Sent to '+device.name}),false);
                    await new Promise(resolve=>setTimeout(resolve,550));
                    if (!live()) return;
                    const current=await this.status();
                    if (!live()) return;
                    this.player=current;
                    this.bound=Promise.resolve({player:current,start:((view.index-e.turn)%view.total+view.total)%view.total,total:view.total});
                    if (current.playing && current.current && current.current.id===view.song.id)
                        await this.show(e,{player:current,song:view.song,message:'Playing on '+current.name},false);
                }
            } catch (err) {
                if (!live()) return;
                this.displayed=null;
                if (e.op==='browse') this.bound=null;
                const message=short(String(err.message||'Companion unavailable'),50);
                try { await this.show(e,{message},false); } catch (_) { /* no stale replay */ }
            }
        }
    }
    const kit={Api,Library,authorize,track,phone,REDIRECT,SCOPES};
    if (typeof module==='object' && module.exports) module.exports=kit;
    else root.WheelSongs=kit;
})(typeof window==='object' ? window : {});
