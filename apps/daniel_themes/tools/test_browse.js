'use strict';
// Exercise actual renderer uploads. Compare the PNG fallback with a second
// pass through the preloaded, GPU-resident previews. Timings are desktop only.
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { RenderClient } = require('../src/mgu_render_client.js');
const { Pictures, draw } = require('../src/gallery.js');
const picker = require('../src/picker.js');
const assets = path.join(__dirname,'../package/assets');
const list = require('../package/assets/themes.json').themes;
const state = {themes:list,index:0,active:'christmas',status:'live',enabled:true,gaugeMode:'both',
    wheelStatus:'wheel',fast:true,focus:'apply'};
const originals = list.map((t,i)=>picker.picture(assets,list,i,state.active));
function run(cached) {
    const bank = new Pictures(assets);
    const gpu = new RenderClient('test',console,{kit:bank});
    gpu.ready=gpu.native=true;
    gpu.placement={};
    let uploaded=0, peak=0, sent=0, reads=0, prev=originals[0];
    gpu._write = b => {
        if (b.readUInt32LE(0) === 10) uploaded+=b.length;
        return true;
    };
    const read=fs.readFileSync;
    fs.readFileSync = function() { reads++; return read.apply(this, arguments); };
    let result;
    try {
        for(let lap=0; lap<2; lap++) {
            uploaded=sent=reads=0;
            const start = process.hrtime();
            for(let n=1; n<=list.length; n++) {
                const i=state.index=n%list.length;
                const frame=draw(bank,state,0);
                assert(gpu.frame(frame));
                peak=Math.max(peak,gpu.imageBytes);
                bank.prune(frame.images,gpu);
                const img=picker.picture(assets,list,i,state.active);
                assert(img.equals(originals[i]), 'Picker differs from packaged artwork at '+i);
                const diff=picker.difference(prev,img);
                const merged=Buffer.from(prev);
                if(!diff.rects) diff.data.copy(merged);
                else {
                    let offset=0;
                    for(const rect of diff.rects) {
                        const width=4*picker.WIDTH;
                        diff.data.copy(merged,rect.y*width,offset,offset+width*rect.h);
                        offset+=width*rect.h;
                    }
                }
                assert(merged.equals(img),'Scroll left stale pixels at '+i);
                sent+=cached ? diff.data.length : img.length;
                prev=img;
            }
            const elapsed=process.hrtime(start);
            result={ms:(elapsed[0]*1000+elapsed[1]/1e6).toFixed(1), reads, uploaded, sent, peak};
        }
    } finally {
        fs.readFileSync=read;
        bank.prune(null,gpu);
    }
    return result;
}
const before=run(false);
picker.warm(assets,list,err=>{
    if(err) throw err;
    const after=run(true);
    console.log('17 turns on desktop, PNG fallback vs warm cache',before,after);
    assert.strictEqual(after.reads,0);
    assert(after.uploaded < before.uploaded / 8);
    assert(after.sent < before.sent);
    assert(after.peak < 10*1048576);
    for(const t of list) {
        const saved=picker.cached(assets,t.id);
        assert(saved && saved.preview.opaque && saved.preview.data.length===picker.CARD_W*picker.CARD_H*4);
    }
    const checkMenus=()=>{
        assert(!picker.cached(assets,list[0].id));
        const read=fs.readFileSync;
        try {
            fs.readFileSync=()=>{throw new Error('A hidden wheel turn read from disk');};
            list.forEach((t,i)=>assert(picker.picture(assets,list,i,state.active).equals(originals[i])));
        } finally { fs.readFileSync=read; }
        picker.cool();
    };
    picker.cool(true);
    checkMenus();
    picker.warmList(assets,list,e=>{
        if(e)throw e;
        checkMenus();
        console.log('Parked wheel list: all 17 previews match both after closing and after a cold launch, zero disk reads on turns');
    });
});
