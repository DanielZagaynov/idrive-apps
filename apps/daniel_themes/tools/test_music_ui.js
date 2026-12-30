'use strict';
// Desktop QA. Run with playwright-core and CHROME_PATH set to Chrome or Edge.
// Every non-loopback request is intercepted. No account or audio is used.
const assert=require('assert');
const path=require('path'),fs=require('fs');
const {chromium}=require('playwright-core');
const {MusicLink}=require('../src/music.js');
const {encode}=require('./pngenc.js');
const assets=path.resolve(__dirname,'../package/assets'), out=path.resolve(__dirname,'../sim-out');
if (!fs.existsSync(out)) fs.mkdirSync(out);
let active=true, frames=0, plays=0, accepted, browser, page, errors=[], calls=[], phone='test-phone', disabled=false;
const service=new MusicLink(assets,{parked:()=>true,live:()=>active,disable(){disabled=true;},changed(){},frame(pixels){
    frames++; accepted=pixels;return active;
}});
const wait=n=>new Promise(r=>setTimeout(r,n));
async function until(test,what) {
    const start=Date.now();
    while (!test() && Date.now()-start<25000) await wait(60);
    if (!test()) {
        const info=page?await page.locator('#notice').textContent():'';
        throw Error('Timeout '+what+' in '+service.state+' '+JSON.stringify({frames,errors,info,calls}));
    }
}
const items=[
    ['Ember Crossing','Ida Quill'],['Blue Mile','Open Lanterns'],
    ['The Long Line Home','Silver Observatory'],['Cedar & Salt','New Orchard']
].map(([name,artist],i)=>{
    const id='x'.repeat(21)+i;
    return {track:{id,type:'track',uri:'spotify:track:'+id,name,artists:[{name:artist}],album:{images:[]}}};
});
let playing=0;
const fakeClient='1'.repeat(32);
async function intercept(route) {
    const req=route.request(),u=new URL(req.url());
    if (u.origin==='http://127.0.0.1:43827') {
        if (req.headers().authorization) errors.push('Unexpected authorization header to car');
        if ((req.postData()||'').includes('fake-spotify')) errors.push('Spotify token sent to car');
        return route.continue();
    }
    const allow={'access-control-allow-origin':'http://127.0.0.1:43827',
        'access-control-allow-methods':'POST, GET, OPTIONS, PUT',
        'access-control-allow-headers':'authorization, content-type'};
    if (req.method()==='OPTIONS') return route.fulfill({status:204,headers:allow});
    calls.push(req.method()+' '+u.pathname);
    const json=data=>route.fulfill({status:200,contentType:'application/json',headers:allow,body:JSON.stringify(data)});
    if (u.origin==='https://accounts.spotify.com' && u.pathname==='/authorize') {
        const p=u.searchParams;
        assert.strictEqual(p.get('client_id'),fakeClient);
        assert.strictEqual(p.get('code_challenge_method'),'S256');
        assert.strictEqual(p.get('redirect_uri'),'http://127.0.0.1:43827/callback');
        return route.fulfill({status:302,headers:{location:p.get('redirect_uri')+'?code=demo&state='+encodeURIComponent(p.get('state'))}});
    }
    if (u.origin==='https://accounts.spotify.com' && u.pathname==='/api/token') {
        assert(req.postData().includes('code_verifier='));
        return json({access_token:'fake-spotify-access',refresh_token:'fake-spotify-refresh',expires_in:3600});
    }
    if (u.origin==='https://api.spotify.com') {
        assert.strictEqual(req.headers().authorization,'Bearer fake-spotify-access');
        if (u.pathname==='/v1/me/tracks') return json({items,offset:0,total:items.length});
        if (u.pathname==='/v1/me/player') return json({item:items[playing].track,is_playing:true,
            device:{name:'Demo phone',is_restricted:false,id:phone,type:'Smartphone',is_active:true}});
        if (u.pathname==='/v1/me/player/play') {
            assert.strictEqual(req.method(),'PUT');
            assert.strictEqual(u.searchParams.get('device_id'),'test-phone');
            const uris=JSON.parse(req.postData()).uris;
            assert.deepStrictEqual(uris,[items[1].track.uri]);
            plays++;playing=1;
            return route.fulfill({status:204,headers:allow});
        }
    }
    errors.push('Unexpected host or route '+u.origin+u.pathname);
    await route.abort();
}
async function main() {
    service.open();
    await until(()=>service.state==='pair','loopback listener');
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,
        args:['--disable-background-networking'],timeout:60000});
    const context=await browser.newContext({viewport:{width:405,height:866},serviceWorkers:'block'});
    await context.route('**/*',intercept);
    page=await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if (m.type()==='error' && !m.text().includes('Failed to load resource')) errors.push(m.text().slice(0,140));});
    const root='http://127.0.0.1:43827/';
    await page.goto(root);
    await page.screenshot({path:path.join(out,'music-browser.png'),fullPage:true});
    await page.locator('#client').fill(fakeClient);
    await page.locator('#sign button').click();
    await page.locator('#device').filter({hasText:'Demo phone'}).waitFor();
    assert.strictEqual(page.url(),root);
    assert.strictEqual(await page.evaluate(()=>sessionStorage.length+localStorage.length),0);
    await page.locator('#pin').fill(service.pin);
    await page.locator('#pairButton').click();
    await until(()=>service.state==='ready','pairing');
    assert(service.roll(1,true));
    await until(()=>service.ready && frames===1,'first frame');
    assert.strictEqual(plays,0);
    assert(service.roll(1,false));
    await until(()=>service.ready && frames===2,'next frame');
    assert.strictEqual(plays,0);
    assert.strictEqual(await page.locator('#choice a').textContent(),'Blue Mile');
    assert.strictEqual(await page.locator('#current a').textContent(),'Ember Crossing');
    assert.strictEqual(await page.locator('#choice a').getAttribute('href'),'https://open.spotify.com/track/'+items[1].track.id);
    fs.writeFileSync(path.join(out,'music-row.png'),encode(384,64,accepted));
    fs.writeFileSync(path.join(out,'music-row.rgba'),accepted);
    await page.screenshot({path:path.join(out,'music-browser-connected.png'),fullPage:true});
    assert(service.click());
    assert(!service.click());
    await until(()=>plays===1 && frames>=4,'single press and now playing');
    assert.strictEqual(await page.locator('#current a').textContent(),'Blue Mile');
    assert(service.roll(1,false));
    await until(()=>service.ready,'third title');
    phone='other';
    assert(service.click());
    await until(()=>frames>=6,'refused device change');
    assert.strictEqual(plays,1);
    assert((await page.locator('#notice').textContent()).includes('paired phone'));
    service.closeRow();
    await page.locator('#end').click();
    await until(()=>!service.token && !service.server,'disconnect');
    assert(disabled);
    assert.deepStrictEqual(errors,[]);
    console.log('Browser OK: real loopback pairing, mocked OAuth and library, '+frames+' row frames, one deliberate playback request, changed device refused, no token stored or sent to BMW.');
}
main().catch(async e=>{
    if (page && !page.isClosed()) {
        try {console.error('Browser messages',errors.slice(0,3),await page.locator('#notice').textContent({timeout:1200}));} catch (_) {}
    }
    console.error(e);process.exitCode=1;
}).finally(async()=>{service.stop();if(browser) await browser.close();});
