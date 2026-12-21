const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { networkInterfaces } = require('node:os');
const QR = require('qrcode');

const root = __dirname;
const token = () => crypto.randomBytes(32).toString('hex');
function filename(name) {
  if (!name || name.length > 160 || /[<>:"/\\|?*\x00-\x1f]/.test(name) ||
      /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) {
    throw Error('Choose a Windows-compatible filename');
  }
  return name;
}

function createReceiver({tls, inbox, outbox, origin, approve, trustFile, onVerified = () => {}, notify = () => {}}) {
  let code = token(), expires = Date.now() + 300000;
  let trusted, used = false, busy = false;
  if (trustFile && fs.existsSync(trustFile)) trusted=JSON.parse(fs.readFileSync(trustFile,'utf8'));
  const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
  const server = https.createServer(tls, async (req,res) => {
    const url = new URL(req.url,'https://localhost');
    const reply = (status,body) => {res.writeHead(status); res.end(body);};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'; object-src 'none'");
    try {
      if (req.headers.origin && req.headers.origin !== origin) return reply(403,'Origin rejected');
      const assets = {'/':'index.html','/phone.js':'phone.js','/style.css':'style.css',
        '/motion.js':'motion.js','/sha.js':'node_modules/hash-wasm/dist/sha256.umd.min.js'};
      if (req.method==='GET' && Object.hasOwn(assets,url.pathname)) {
        res.setHeader('Content-Type',url.pathname==='/'?'text/html':url.pathname.endsWith('.css')?'text/css':'text/javascript');
        return reply(200,await fsp.readFile(path.join(root,assets[url.pathname])));
      }
      if (url.pathname==='/pair' && req.method==='POST') {
        if (used || Date.now()>expires || req.headers.authorization!=='Bearer '+code) return reply(403,'Scan a fresh pairing code');
        used=true;
        if (!await approve()) return reply(403,'Pairing declined');
        const session=token();
        const record={hash:digest(session),expires:Date.now()+30*86400000};
        if (trustFile) {
          fs.writeFileSync(trustFile+'.tmp',JSON.stringify(record),{mode:0o600});
          fs.renameSync(trustFile+'.tmp',trustFile);
        }
        trusted=record;
        res.setHeader('Set-Cookie','flux='+session+'; Max-Age=2592000; Secure; HttpOnly; SameSite=Strict; Path=/');
        return reply(200,'Paired');
      }
      const supplied=req.headers.cookie?.match(/(?:^|;\s*)flux=([a-f0-9]{64})(?:;|$)/)?.[1];
      if (!supplied || !trusted || trusted.expires<=Date.now() || digest(supplied)!==trusted.hash) return reply(401,'Pair this device first');
      if(req.method==='POST' && url.pathname==='/forget'){
        if(trustFile) fs.rmSync(trustFile,{force:true});
        trusted=null;
        res.setHeader('Set-Cookie','flux=; Max-Age=0; Secure; HttpOnly; SameSite=Strict; Path=/');
        return reply(204,'');
      }
      if (req.method==='POST' && url.pathname==='/gesture') {
        if (busy) return reply(409,'Receiver busy');
        notify({state:'detected'});
        return reply(204,'');
      }
      if (req.method==='POST' && url.pathname==='/receive') {
        const name=filename(url.searchParams.get('name'));
        const size=Number(req.headers['content-length']);
        const expected=req.headers['x-sha256'];
        if (!Number.isSafeInteger(size)||size<0||size>16*1024**3||!(/^[a-f0-9]{64}$/).test(expected || '')) return reply(400,'Invalid size or checksum');
        if (busy) return reply(409,'Receiver busy');
        busy=true;
        const id=crypto.randomUUID(), temp=path.join(inbox,id+'.part');
        try {
          const hash=crypto.createHash('sha256');
          const started=performance.now();
          let bytes=0,last=started;
          const sender=/iPhone/i.test(req.headers['user-agent'] || '')?'iPhone':'Paired device';
          const update=()=>notify({state:'receiving',name,sender,size,bytes,
            speed:bytes*1000/Math.max(1,performance.now()-started)});
          update();
          const meter=new Transform({transform(chunk,enc,cb){
            hash.update(chunk);
            bytes+=chunk.length;
            if (performance.now()-last>=100 || bytes===size) {update();last=performance.now();}
            cb(null,chunk);
          }});
          await pipeline(req,meter,fs.createWriteStream(temp,{flags:'wx'}));
          if (hash.digest('hex')!==expected) {
            notify({state:'error',name,message:'Checksum mismatch. Retry from the phone.'});
            await fsp.rm(temp);
            return reply(422,'Integrity check failed');
          }
          await fsp.rename(temp,path.join(inbox,id+'-'+name));
          notify({state:'completed',name,sender,saved:id+'-'+name});
          Promise.resolve().then(()=>onVerified(path.join(inbox,id+'-'+name))).catch(e=>console.warn('Saved file; viewer unavailable:',e.message));
          console.log('Verified upload:', size, 'bytes;', req.headers['x-flux-trigger']==='flick'?'phone-reported flick':'manual');
          return reply(201,'Received and SHA-256 verified');
        } catch (error) {
          notify({state:'error',name,message:'Transfer interrupted. Retry from the phone.'});
          throw error;
        } finally {busy=false; await fsp.rm(temp,{force:true});}
      }
      if (req.method==='GET' && url.pathname==='/files') {
        const files=await fsp.readdir(outbox,{withFileTypes:true});
        return reply(200,JSON.stringify(files.filter(f=>f.isFile()).map(f=>f.name)));
      }
      if (req.method==='GET' && url.pathname==='/download') {
        const name=filename(url.searchParams.get('name')), file=path.join(outbox,name);
        if (!(await fsp.lstat(file)).isFile()) return reply(404,'Unavailable');
        res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(name));
        res.setHeader('Content-Type','application/octet-stream');
        res.setHeader('Content-Length',(await fsp.stat(file)).size);
        return await pipeline(fs.createReadStream(file),res);
      }
      reply(404,'Unknown endpoint');
    } catch {if (!res.headersSent && !res.destroyed) reply(400,'Transfer failed. Check the filename, connection and available disk space.'); else res.destroy();}
  });
  return {server,code,renew(){code=token();expires=Date.now()+300000;used=false;return code;}};
}

async function main() {
  const data=process.env.FLUX_DATA || root;
  const host=process.env.FLUX_HOST || '127.0.0.1';
  const local=Object.values(networkInterfaces()).flat().some(n=>n?.address===host);
  if (!local || !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) throw Error('Select a local private IPv4 address');
  const origin='https://'+host+':8443';
  const inbox=path.join(data,'received'), outbox=path.join(data,'outgoing');
  for (const dir of [inbox,outbox]) await fsp.mkdir(dir,{recursive:true});
  const tls=fs.existsSync(path.join(data,'.local/server.pfx'))?{pfx:await fsp.readFile(path.join(data,'.local/server.pfx')),minVersion:'TLSv1.2'}:{key:await fsp.readFile(path.join(data,'.local/server.key')),cert:await fsp.readFile(path.join(data,'.local/server.crt')),minVersion:'TLSv1.2'};
  const stateFile=path.join(data,'.local/overlay.json');
  function notify(event) {
    try {
      fs.writeFileSync(stateFile+'.tmp',JSON.stringify({...event,at:Date.now()}));
      fs.renameSync(stateFile+'.tmp',stateFile);
    } catch (error) {console.warn('Overlay unavailable:',error.code);}
  }
  const desktop=process.env.FLUX_DESKTOP === '1';
  let decision;
  const {server,code,renew}=createReceiver({tls,inbox,outbox,origin,notify,onVerified:file=>require('./media').openVerified(file,path.join(data,'.local/settings.json')),trustFile:path.join(data,'.local/trusted.json'),approve:async()=>{
    if(desktop){console.log('APPROVE');return new Promise(resolve=>{decision=resolve;});}
    const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
    try {return (await rl.question('Authorize the phone that just scanned this QR? [yes/no] ')).trim()==='yes';} finally {rl.close();}
  }});
  server.listen(8443,host,async()=>{
    notify({state:'idle'});
    if (process.platform==='win32') require('node:child_process').spawn('powershell.exe',
      ['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',path.join(root,'overlay.ps1'),String(process.pid)],
      {windowsHide:true,stdio:['ignore','ignore','inherit']}).on('error',e=>console.warn(e.message));
    if(desktop){
      const showQR=async()=>console.log('QR '+(await QR.toBuffer(origin+'/#'+renew())).toString('base64'));
      require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
        if(line==='pair')showQR().catch(console.error);
        if(decision && ['yes','no'].includes(line)){decision(line==='yes');decision=null;}
      }).on('close',()=>process.exit());
      console.log('READY');
      if(!fs.existsSync(path.join(data,'.local/trusted.json')))await showQR();
    }else console.log(await QR.toString(origin+'/#'+code,{type:'terminal',small:true}));
  });
}
module.exports={createReceiver};
if (require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
