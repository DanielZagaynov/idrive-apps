'use strict';
/* Offline desktop test. Fabricated Spotify responses, no audio or account.
 * Node 20+ for Web Crypto, AbortController and URLSearchParams.
 */
const assert=require('assert');
const {webcrypto,createHash}=require('crypto');
const {Api,Library,track,phone,authorize,REDIRECT,SCOPES}=require('../package/assets/music/spotify.js');
const {args}=require('./music_tunnel.js');

const song=i=>{
    const id=('b'.repeat(22)+i).slice(-22);
    return {type:'track',name:'Example '+i,id,uri:'spotify:track:'+id,
        artists:[{name:'Fictional artist'}],album:{images:[{url:'https://i.scdn.co/image/aaff99'}]}};
};
const player=(n=0,changes={})=>({is_playing:true,item:song(n),
    device:Object.assign({type:'Smartphone',id:'paired',name:'Phone',is_active:true,is_restricted:false},changes)});
const response=(status,data,delay)=>({status,ok:status>=200&&status<300,
    json:async()=>data,headers:{get:()=>delay}});
const serial=(list,seen)=>async(url,options)=>{
    assert(url.startsWith('https://api.spotify.com/v1/') || url==='https://accounts.spotify.com/api/token');
    assert.strictEqual(options.redirect,'error');
    seen.push({url,options});
    if (!list.length) throw Error('Unexpected request');
    return list.shift();
};
function remote(list,seen) {
    const api=new Api(serial(list,seen));
    api.access='a';api.refresh='r';api.client='d'.repeat(32);api.until=Date.now()+300000;
    return api;
}
async function authTest() {
    const client='d'.repeat(32);
    const auth=await authorize(client,webcrypto);
    const u=new URL(auth.url),p=u.searchParams;
    assert.strictEqual(u.origin,'https://accounts.spotify.com');
    assert.strictEqual(p.get('redirect_uri'),REDIRECT);
    assert.strictEqual(p.get('scope'),SCOPES.join(' '));
    assert.strictEqual(p.get('code_challenge_method'),'S256');
    assert(!u.search.includes(auth.saved.verifier));
    assert.strictEqual(p.get('code_challenge'),createHash('sha256').update(auth.saved.verifier).digest('base64url'));
    const seen=[],list=[response(200,{access_token:'one',refresh_token:'two',expires_in:3300})];
    const api=new Api(serial(list,seen));
    const params=new URLSearchParams({code:'xyz',state:'different'});
    await assert.rejects(api.exchange(params,auth.saved),/Restart/);
    params.set('state',p.get('state'));
    await assert.rejects(api.exchange(params,Object.assign({},auth.saved,{issued:Date.now()-660000})),/Restart/);
    assert.strictEqual(seen.length,0);
    await api.exchange(params,auth.saved);
    assert(!seen[0].options.body.includes('client_secret'));
    assert.strictEqual(new URLSearchParams(seen[0].options.body).get('code_verifier'),auth.saved.verifier);
    list.push(response(401),response(200,{access_token:'rotated',refresh_token:'new',expires_in:3600}),response(200,player()));
    assert.strictEqual((await api.active()).id,'paired');
    assert.strictEqual(api.refresh,'new');
    assert.strictEqual(seen[3].options.headers.Authorization,'Bearer rotated');
    api.until=0;
    list.push(response(200,{access_token:'third',expires_in:3600}),response(200,player()),response(200,player(4)));
    await Promise.all([api.active(),api.active()]);
    assert.strictEqual(seen.filter(r=>r.url.includes('accounts.')).length,3);
    assert.strictEqual(api.refresh,'new');
    api.close();
    assert(!api.access && !api.refresh && !api.client);
    await assert.rejects(api.active(),/Sign in/);
}
async function errorsTest(){
    const seen=[],api=remote([response(204),response(403),response(404),response(204),response(401),response(429,null,'7')],seen);
    await assert.rejects(api.active(),/phone/);
    await assert.rejects(api.page(0),/Premium/);
    await assert.rejects(api.active(),/phone/);
    await assert.rejects(api.play('paired',track(song(2)),()=>false),/expired/);
    await api.play('paired',track(song(2)),()=>true);
    assert.strictEqual(seen[3].options.method,'PUT');
    assert.strictEqual(seen[3].url,'https://api.spotify.com/v1/me/player/play?device_id=paired');
    assert.deepStrictEqual(JSON.parse(seen[3].options.body),{uris:[song(2).uri]});
    await assert.rejects(api.play('paired',track(song(2)),()=>true),/Sign in/);
    assert.strictEqual(seen.length,5,'a playback command was retried');
    await assert.rejects(api.page(0),/busy/);
    await assert.rejects(api.active(),/busy/);
    assert.strictEqual(seen.length,6);
    for (const bad of [{is_active:false},{is_private_session:true},{is_restricted:true},{id:null},{type:'Computer'},
        {type:'Speaker'},{type:'TV'}]) assert.throws(()=>phone(player(12,bad)),/phone/);
    for (const bad of [{type:'episode'},{is_local:true},{is_playable:false},{id:'test'},{uri:'spotify:track:bad'},
        {name:null},{restrictions:{reason:'market'}}]) assert.strictEqual(track(Object.assign(song(2),bad)),null);
    assert.strictEqual(track(null),null);
    const badImage=song(1);badImage.album.images[0].url='https://other.host/a.png';
    assert.strictEqual(track(badImage).cover,'');
}
function deferred() {
    let finish;
    const promise=new Promise(resolve=>{finish=resolve;});
    return {promise,finish};
}
async function libraryTest(){
    const frames=[],requests=[],clicks=[];
    let total=177,bound='paired',hold=null,delayed=null,canConfirm=true;
    const api={
        async active(){
            if (delayed) await delayed.promise;
            return phone(player(49,{id:bound}));
        },
        async page(offset){
            requests.push(offset);
            if (hold && offset===50) await hold.promise;
            return {at:Date.now(),offset,total,songs:Array.from({length:Math.min(50,total-offset)},(_,i)=>track(song(offset+i)))};
        },
        async play(device,item,allow){assert(allow());clicks.push([device,item]);},
        close(){}
    };
    const bridge={async confirm(){return canConfirm;},async frame(seq,view,ready){frames.push({seq,view,ready});}};
    const lib=new Library(api,bridge,()=>{});
    await lib.bind();
    const browse=(seq,turn,list=1)=>lib.accept({op:'browse',seq,list,turn});
    const play=(seq,sel)=>lib.accept({op:'play',seq,selected:sel,list:1});
    await browse(1,0);assert.strictEqual(frames[0].view.index,49);
    hold=deferred();
    const busy=browse(2,1);
    await new Promise(r=>setImmediate(r));
    await browse(3,55);
    assert.strictEqual(frames[1].view.index,104);
    hold.finish();await busy;
    assert.strictEqual(frames.length,2,'stale page replaced the latest selection');
    assert.deepStrictEqual(requests,[0,50,100]);
    await browse(4,-50);assert.strictEqual(frames[2].view.index,176);
    assert.strictEqual(lib.pages.size,3);
    await browse(5,128);assert.strictEqual(frames[3].view.index,0);
    assert.strictEqual(clicks.length,0);
    delayed=deferred();
    const late=play(6,5);await lib.accept({op:'close',seq:7});delayed.finish();await late;delayed=null;
    assert.strictEqual(clicks.length,0);
    await browse(8,2);bound='other';await play(9,8);
    assert(frames.at(-1).view.message.includes('paired phone'));assert.strictEqual(clicks.length,0);
    bound='paired';await browse(10,1);canConfirm=false;await play(11,10);
    assert.strictEqual(clicks.length,0);
    canConfirm=true;await browse(12,1);await play(13,2);
    assert.strictEqual(clicks.length,0);
    await browse(14,1);await play(15,14);
    assert.strictEqual(clicks.length,1);
    assert.strictEqual(clicks[0][1].id,song(50).id);
    await play(16,14);assert.strictEqual(clicks.length,1);
    lib.pages.clear();total=0;await browse(17,0,2);
    assert(frames.at(-1).view.message.includes('No Liked Songs'));
    lib.clear();assert(!lib.device && !lib.pages.size);
}
async function run() {
    await authTest(); await errorsTest(); await libraryTest();
    assert.strictEqual(args('owner@example.local','22').at(-1),'owner@example.local');
    assert(args('my-bmw').includes('127.0.0.1:43827:127.0.0.1:43827'));
    for(const bad of ['-test','has a space','a/b','foo@-flag','a\nb','u@a:b','']) assert.throws(()=>args(bad));
    for(const port of ['-x','2222 abc','0','65536']) assert.throws(()=>args('car',port));
    console.log('Companion OK: PKCE, refresh, 204/401/403/404/429, phones only, 177-track paging, stale requests, click confirmation, SSH arguments.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
