'use strict';
(function () {
    const $=id=>document.getElementById(id);
    const { Api,Library,authorize,REDIRECT }=window.WheelSongs;
    const savedKey='ctSpotifyPkce';
    const icon=new Image();
    icon.src='/icon.svg';
    const api=new Api(window.fetch.bind(window));
    const canvas=document.createElement('canvas');
    canvas.width=384; canvas.height=64;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    let token='', stopped=false, pairedId='', lastError=0, library;
    const notice=s=>{ $('notice').textContent=s; };
    function page(which) {
        for (const id of ['auth','pair','connected']) $(id).hidden=id!==which;
        $('end').hidden=which==='auth';
        $('link').textContent=which==='auth'?'SETUP':which==='pair'?'PAIRING':'CONNECTED';
    }
    function current(id,item,heading) {
        const node=$(id);
        node.hidden=!item;
        const a=node.querySelector('a'),img=node.querySelector('img');
        if (!item) {
            a.textContent=''; a.removeAttribute('href');
            node.querySelector('p').textContent='';
            img.removeAttribute('src');
            return;
        }
        node.querySelector('small').textContent=heading;
        node.querySelector('p').textContent=item.artist;
        a.href=item.href;
        a.textContent=item.title;
        img.hidden=!item.cover;
        if (item.cover && img.src!==item.cover) img.src=item.cover;
        if (!item.cover) img.removeAttribute('src');
    }
    function display(view) {
        const p=view.player;
        current('current',p && p.current,p && p.playing?'NOW PLAYING':'PAUSED');
        current('choice',view.song,view.total?'HIGHLIGHTED  ·  '+(view.index+1)+' / '+view.total:'SELECTED');
        notice(view.message||'');
        if (!view.closed) $('instructions').textContent='Roll to browse. Press to play the highlighted track. Press List for themes.';
    }
    function line(value,y,size,strong) {
        ctx.font=(strong?'650 ':'500 ')+size+'px system-ui, sans-serif';
        ctx.textBaseline='middle';
        ctx.fillStyle='#fff';
        const chars=Array.from(value);
        let s=value;
        if (ctx.measureText(s).width>322) {
            let lo=0,hi=chars.length;
            while (hi-lo>1) {
                const m=(lo+hi)>>1;
                if (ctx.measureText(chars.slice(0,m).join('')+'…').width<=322) lo=m;
                else hi=m;
            }
            s=chars.slice(0,lo).join('')+'…';
        }
        ctx.fillText(s,50,y);
    }
    function mask(view) {
        const p=view.player,t=view.song,now=p && p.current;
        ctx.clearRect(0,0,384,64);
        if (icon.complete && icon.naturalWidth) ctx.drawImage(icon,12,17,31,30);
        else throw Error('Spotify icon unavailable');
        line(now ? (p.playing?'Now   ':'Paused   ')+now.title : 'Liked Songs',15,17,false);
        line(view.message || (t?t.title+(t.artist?'  ·  '+t.artist:''):'Loading…'),45,22,true);
        const data=ctx.getImageData(0,0,384,64).data, alpha=new Uint8Array(384*64);
        for (let i=0;i<alpha.length;i++) alpha[i]=data[i*4+3];
        return btoa(String.fromCharCode.apply(null,alpha));
    }

    async function post(path,body) {
        const c=new AbortController(),timeout=setTimeout(()=>c.abort(),9000);
        try {
            const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Wheel':'1'},
                body:JSON.stringify(Object.assign({token},body)),signal:c.signal,
                credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
            if (r.status===409) return null;
            if (r.status===401) throw Error('Session expired');
            if (r.status===403) throw Error('Check the code on the center display');
            if (!r.ok) throw Error('Connection unavailable');
            return await r.json();
        } finally { clearTimeout(timeout); }
    }
    const bridge={
        frame: async (seq,view,ready)=>post('/frame',{seq,mask:mask(view),ready}),
        confirm: async seq=>{
            const r=await post('/confirm',{seq});
            return !!(r && r.ok);
        }
    };
    library=new Library(api,bridge,display);
    async function poll(seq) {
        while (token && !stopped) {
            try {
                const event=await post('/events',{seq});
                if (stopped) break;
                if (!event) throw Error('Companion already open');
                if (lastError) { notice('');lastError=0; }
                if (event.seq<=seq) continue;
                seq=event.seq;
                // Keep receiving cancellation and turn events during network requests.
                library.accept(event).catch(()=>notice('Check the connection to your car.'));
            } catch(err) {
                if (stopped) break;
                if (!lastError) lastError=Date.now();
                notice('Connection interrupted. Reconnecting…');
                if (err.message==='Session expired' || Date.now()-lastError>18000) {
                    disconnect('Connection closed. Pair again while parked.');
                    break;
                }
                await new Promise(r=>setTimeout(r,950));
            }
        }
    }

    function disconnect(message) {
        if (stopped) return;
        stopped=true;
        if (token) post('/disconnect',{disable:true}).catch(()=>{});
        token=pairedId='';
        library.clear();
        current('current',null); current('choice',null);
        $('device').textContent=$('bound').textContent=$('client').value=$('pin').value='';
        sessionStorage.removeItem(savedKey);
        page('auth');
        $('link').textContent='DISCONNECTED';
        notice(message || 'Session cleared. Start a new pairing in the car to reconnect.');
    }
    async function refresh() {
        $('check').disabled=$('pairButton').disabled=true;
        notice('');
        pairedId='';
        try {
            const found=await library.bind();
            if (stopped) return;
            pairedId=found.id;
            $('device').textContent=found.name;
            $('pairButton').disabled=false;
        } catch (e) {
            $('device').textContent='No active phone';
            notice(e.message+'. Then select Refresh.');
        } finally { $('check').disabled=false; }
    }

    $('check').onclick=refresh;
    $('end').onclick=()=>disconnect();
    $('sign').onsubmit=async e=>{
        e.preventDefault();
        try {
            if (!window.crypto || !crypto.subtle || location.origin!==new URL(REDIRECT).origin)
                throw Error('Open this page at http://127.0.0.1:43827 through SSH.');
            const auth=await authorize($('client').value.trim(),crypto);
            sessionStorage.setItem(savedKey,JSON.stringify(auth.saved));
            location.assign(auth.url);
        } catch(err) { notice(err.message); }
    };
    $('attach').onsubmit=async e=>{
        e.preventDefault();
        if (!pairedId || stopped || token) return;
        $('pairButton').disabled=$('check').disabled=true;
        try {
            const active=await library.status();
            if (active.id!==pairedId || stopped) throw Error('Confirm the phone again');
            const result=await post('/pair',{pin:$('pin').value});
            if (!result || !result.token || stopped) throw Error('Pairing expired');
            token=result.token;
            $('pin').value='';
            $('bound').textContent=active.name;
            page('connected');
            display({player:active,closed:true});
            poll(result.seq);
        } catch(err) { notice(err.message); }
        finally { $('pairButton').disabled=$('check').disabled=false; }
    };
    window.addEventListener('pagehide',()=>{
        if (!token) return;
        fetch('/disconnect',{method:'POST',headers:{'Content-Type':'application/json','X-Wheel':'1'},
            body:JSON.stringify({token}),keepalive:true,credentials:'omit',redirect:'error'}).catch(()=>{});
        token='';
        disconnect();
    });
    async function start() {
        if (location.pathname!=='/callback') return;
        const info=new URLSearchParams(location.search);
        history.replaceState(null,'','/');
        try {
            const saved=JSON.parse(sessionStorage.getItem(savedKey)||'null');
            sessionStorage.removeItem(savedKey);
            if (info.has('error')) throw Error('Spotify authorization canceled.');
            notice('Connecting to Spotify…');
            await api.exchange(info,saved);
            page('pair');
            await refresh();
        } catch(err) { notice(err.message); }
    }
    start();
})();
