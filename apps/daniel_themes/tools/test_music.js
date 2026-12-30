'use strict';
// Offline. Only talks to the temporary loopback listener opened by this test.
const assert=require('assert');
const http=require('http');
const path=require('path');
const {MusicLink,paint,message}=require('../src/music.js');
const assets=path.resolve(__dirname,'../package/assets');
let parked=true, live=true, changes=0, accepted, rendered=0;
const link=new MusicLink(assets,{
    parked:()=>parked, live:()=>live,
    changed:()=>changes++,
    frame:pixels=>{ accepted=pixels;rendered++;return live; }
});
async function start() {
    link.open(0);
    await new Promise((ok,no)=>{link.server.once('listening',ok);link.server.once('error',no);});
    assert.strictEqual(link.state,'pair');
    assert.strictEqual(link.server.address().address,'127.0.0.1');
    assert(/^\d{6}$/.test(link.pin));
}
function send(url,data,extra) {
    const body=data===undefined?null:JSON.stringify(data);
    const headers=Object.assign({Host:link.host},body?{'Content-Type':'application/json','X-Wheel':'1',
        'Content-Length':Buffer.byteLength(body),Origin:'http://'+link.host}:{},extra||{});
    return new Promise((resolve,reject)=>{
        const req=http.request({agent:false,method:body?'POST':'GET',hostname:'127.0.0.1',
            port:link.server.address().port,path:url,headers},res=>{
            const chunks=[];
            res.on('data',part=>chunks.push(part));
            res.on('end',()=>{
                const text=Buffer.concat(chunks).toString();
                resolve({status:res.statusCode,data:body?JSON.parse(text):text,headers:res.headers});
            });
        });
        req.setTimeout(8000,()=>req.abort());
        req.on('error',reject);
        req.end(body);
    });
}
async function run(){
    assert(!link.server);
    parked=false;link.open(0);assert(!link.server);
    parked=true;await start();
    for (const file of ['/','/callback?code=unprinted-value&state=test','/screen.js','/spotify.js','/brand.svg','/icon.svg','/music.css']) {
        const r=await send(file);
        assert.strictEqual(r.status,200,file);
        assert.strictEqual(r.headers['cache-control'],'no-store');
        assert(r.headers['content-security-policy'].indexOf("frame-ancestors 'none'")>=0);
        assert(!r.data.includes('unprinted-value'));
        assert(r.data.length>250);
    }
    assert.strictEqual((await send('/../settings.json')).status,403);
    assert.strictEqual((await send('/',undefined,{Host:'other.host'})).status,403);
    assert.strictEqual((await send('/pair',{pin:link.pin},{Origin:'https://other.site'})).status,403);
    assert.strictEqual((await send('/pair',{pin:link.pin},{'X-Wheel':'0'})).status,403);
    for(let i=0;i<4;i++)assert.strictEqual((await send('/pair',{pin:'bad'})).status,403);
    try { await send('/pair',{pin:'bad'}); } catch (e) { assert.strictEqual(e.code,'ECONNRESET'); }
    assert(!link.server && link.state==='expired');
    await start();link.tick(link.until);assert(!link.server && !link.pin);
    await start();parked=false;link.tick(Date.now());assert(!link.server && !link.pin);
    parked=true;await start();
    const pin=link.pin, result=await send('/pair',{pin});
    const token=result.data.token;
    assert.strictEqual(result.status,200);
    assert(token && token.length===64 && !link.pin);
    assert.strictEqual((await send('/pair',{pin})).status,403);
    assert.strictEqual((await send('/events',{token:'bad'})).status,401);
    assert.strictEqual((await send('/events',{token,payload:'x'.repeat(650)})).status,413);
    parked=false;
    const pending=send('/events',{token,seq:result.data.seq});
    assert.strictEqual(link.click(),false);
    assert.strictEqual(link.roll(28,true),false);
    link.roll(1,true);
    const first=(await pending).data;
    assert.strictEqual(first.op,'browse');assert.strictEqual(first.turn,0);
    link.roll(3,false);
    const next=(await send('/events',{token,seq:first.seq})).data;
    assert.strictEqual(next.turn,3);
    assert(!link.click());
    const mask=Buffer.alloc(384*64,255).toString('base64');
    const frame=seq=>send('/frame',{token,seq,mask,ready:true});
    assert.strictEqual((await frame(first.seq)).status,409);
    assert.strictEqual((await send('/frame',{token,seq:next.seq,mask:'bad'})).status,400);
    assert.strictEqual(rendered,0);
    assert.strictEqual((await frame(next.seq)).status,200);
    assert(accepted.equals(paint(Buffer.from(mask,'base64'))));
    assert.strictEqual(accepted.length,384*64*4);
    assert.strictEqual(rendered,1);
    assert(link.click());assert(!link.click());
    const click=(await send('/events',{token,seq:next.seq})).data;
    assert.strictEqual(click.op,'play');assert.strictEqual(click.selected,next.seq);
    const confirm=seq=>send('/confirm',{token,seq});
    assert.strictEqual((await confirm(click.seq)).status,200);
    assert.strictEqual((await confirm(click.seq)).status,409);
    link.roll(-1,false);assert.strictEqual((await frame(link.seq)).status,200);
    assert(link.click());const late=link.seq;link.closeRow();
    assert.strictEqual((await confirm(late)).status,409);
    assert.strictEqual((await frame(late)).status,409);
    link.roll(-1,true);assert.strictEqual(link.event.turn,-1);
    await frame(link.seq);assert(link.click());link.deadline=Date.now()-1;
    assert.strictEqual((await confirm(link.seq)).status,409);
    link.roll(1,true);await frame(link.seq);assert(link.click());
    live=false;assert.strictEqual((await confirm(link.seq)).status,409);live=true;
    link.tick(link.last+14500);assert(!link.click() && link.state==='asleep');
    link.tick(link.last+121000);assert(!link.server && !link.token);
    for (const name of ['waiting','connect']) assert.strictEqual(message(assets,name).length,384*64*4);
    assert(changes>5);
    console.log('Music bridge OK: loopback, PIN, origin, single session, bounds, frames, dormant client, cancelled and single-use presses.');
}
run().then(()=>link.stop(),err=>{link.stop();console.error(err);process.exitCode=1;});
