'use strict';
// Desktop helper. No SSH commands run until the owner starts this program.
// OpenSSH handles the host key and interactive authentication.
const {spawn}=require('child_process');
const readline=require('readline');
const http=require('http');
const net=require('net');
const endpoint='http://127.0.0.1:43827/';

function args(host,port) {
    if (typeof host!=='string' || host.length>254 || !/^(?:[a-zA-Z0-9_][\w.-]*@)?[a-zA-Z0-9_][\w.-]*$/.test(host))
        throw Error('Use an SSH alias or user@hostname. Enter the port separately.');
    if (port && (!/^\d{1,5}$/.test(String(port)) || Number(port)<1 || Number(port)>65535))
        throw Error('Use a port from 1 through 65535.');
    const argv=['-N','-T','-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=15',
        '-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2','-o','ForwardAgent=no',
        '-L','127.0.0.1:43827:127.0.0.1:43827'];
    if (port) argv.push('-p',String(port));
    return argv.concat(host);
}
function free() {
    return new Promise((ok,no)=>{
        const listener=net.createServer();
        listener.once('error',()=>no(Error('Port 43827 is busy. Close the previous tunnel and try again.')));
        listener.listen(43827,'127.0.0.1',()=>listener.close(ok));
    });
}
function check() {
    return new Promise(resolve=>{
        const req=http.get(endpoint,{agent:false},res=>{
            let html='';
            res.on('data',b=>{ if (html.length<8192) html+=b; });
            res.on('error',()=>resolve(false));
            res.on('end',()=>resolve(res.statusCode===200 && html.includes('Cluster Themes') && html.includes('/spotify.js')));
        });
        req.setTimeout(2000,()=>req.destroy());
        req.on('error',()=>resolve(false));
    });
}
async function main() {
    console.log('Cluster Themes 0.6  /  Liked Songs');
    console.log('Park first. Open Wheel menu, wait for Wheel menu ready, then select Liked Songs and Pair companion.');
    console.log('Use your existing SSH login to the BMW. Keep your credentials private.');
    let host=process.argv[2],port=process.argv[3];
    if (!host) {
        const io=readline.createInterface({input:process.stdin,output:process.stdout});
        const ask=q=>new Promise(resolve=>io.question(q,s=>resolve(s.trim())));
        host=await ask('BMW SSH alias or user@host > ');
        port=await ask('SSH port (Enter uses your normal settings) > ');
        io.close();
    }
    const argv=args(host,port);
    await free();
    const ssh=spawn(process.platform==='win32'?'ssh.exe':'ssh',argv,{stdio:'inherit',shell:false});
    let done=false,opened=false;
    const exit=()=>{
        if (!done) ssh.kill();
        done=true;
    };
    ssh.once('error',()=>{done=true;process.exitCode=1;console.error('OpenSSH could not start. Check that ssh is installed.');});
    ssh.once('exit',code=>{
        if (!done && code!==0) {
            process.exitCode=1;
            console.error('SSH closed. Check the BMW connection, credentials and permission to forward a local port.');
        }
        done=true;
    });
    process.once('SIGINT',exit);
    process.once('SIGTERM',exit);
    console.log('After SSH connects, leave this window open. Press Ctrl+C to close the tunnel.');
    const start=Date.now();
    while (!done && !opened && Date.now()-start<300000) {
        await new Promise(r=>setTimeout(r,1500));
        if (done || !await check() || done) continue;
        opened=true;
        console.log('Companion available at '+endpoint);
        const program=process.platform==='win32'?'rundll32.exe':process.platform==='darwin'?'open':'xdg-open';
        const params=process.platform==='win32'?['url.dll,FileProtocolHandler',endpoint]:[endpoint];
        const browser=spawn(program,params,{shell:false,stdio:'ignore',windowsHide:true});
        browser.on('error',()=>console.log('Open '+endpoint+' in a browser on this computer.'));
        browser.unref();
    }
    if (!opened && !done) {
        exit();
        throw Error('Pairing timed out. Start a fresh code in Cluster Themes and retry.');
    }
}
if (require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={args};
