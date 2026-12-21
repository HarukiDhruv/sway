const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os');
const tls=require('node:https'), crypto=require('node:crypto');
const {createReceiver}=require('./server');
test('authenticated upload, integrity, rejection and reverse download',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'flux-test-'));
  const inbox=path.join(dir,'in'),outbox=path.join(dir,'out');
  await fs.mkdir(inbox);await fs.mkdir(outbox);
  const key=await fs.readFile('.local/server.key'),cert=await fs.readFile('.local/server.crt');
  const ca=await fs.readFile('.local/root.crt'),servername=(await fs.readFile('.local/address','utf8')).trim();
  const events=[];
  const verified=[];
  const options={tls:{key,cert},inbox,outbox,origin:'https://localhost',trustFile:path.join(dir,'trusted.json'),
    approve:async()=>true,notify:event=>events.push(event),onVerified:file=>verified.push(file)};
  let {server,code}=createReceiver(options);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});});
  function call(method,url,headers={},body=Buffer.alloc(0)){
    return new Promise((resolve,reject)=>{
      const req=tls.request({host:'127.0.0.1',port:server.address().port,path:url,method,ca,
        checkServerIdentity:(_,peer)=>require('node:tls').checkServerIdentity(servername,peer),
        headers:{...headers,'Content-Length':body.length}},res=>{
        const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
      });req.on('error',reject);req.end(body);
    });
  }
  assert.equal((await call('GET','/files')).status,401);
  assert.equal((await call('POST','/gesture')).status,401);
  assert.equal(events.length,0);
  assert.equal((await call('GET','/sha.js')).status,200);
  const auth={authorization:'Bearer '+code};
  const paired=await call('POST','/pair',auth);
  assert.equal(paired.status,200);assert.equal((await call('POST','/pair',auth)).status,403);
  const cookie=paired.headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('POST','/gesture',{cookie})).status,204);
  assert.equal(events[0].state,'detected');
  const data=crypto.randomBytes(3*1024*1024+17);
  const headers={cookie,'x-sha256':crypto.createHash('sha256').update(data).digest('hex')};
  assert.equal((await call('POST','/receive?name=sample.bin',headers,data)).status,201);
  assert.equal(events[1].bytes,0);
  assert.equal(events.at(-2).bytes,data.length);
  assert.ok(events.at(-2).speed>0);
  assert.equal(events.at(-1).state,'completed');
  assert.deepEqual(await fs.readFile(path.join(inbox,events.at(-1).saved)),data);
  assert.equal((await call('POST','/receive?name=..%2Fevil',headers,data)).status,400);
  assert.equal((await call('POST','/receive?name=bad',{...headers,'x-sha256':'0'.repeat(64)},data)).status,422);
  assert.equal(events.at(-1).state,'error');
  assert.equal(verified.length,1);
  const names=await fs.readdir(inbox);assert.equal(names.length,1);
  assert.deepEqual(await fs.readFile(path.join(inbox,names[0])),data);
  await fs.writeFile(path.join(outbox,'return.bin'),data);
  assert.deepEqual(JSON.parse((await call('GET','/files',{cookie})).body),['return.bin']);
  assert.deepEqual((await call('GET','/download?name=return.bin',{cookie})).body,data);
  if(process.env.FLUX_TEST_MEDIA){
    const image=await fs.readFile(process.env.FLUX_TEST_MEDIA);
    const name=path.basename(process.env.FLUX_TEST_MEDIA);
    const digest=crypto.createHash('sha256').update(image).digest('hex');
    assert.equal((await call('POST','/receive?name='+encodeURIComponent(name),{cookie,'x-sha256':digest},image)).status,201);
    const opened=[];
    const saved=verified.at(-1), settings=path.join(dir,'settings.json');
    const {openVerified}=require('./media');
    await openVerified(saved,settings,file=>opened.push(file));
    assert.deepEqual(opened,[saved]);
    await fs.writeFile(settings,'{"autoOpen":false}');
    await openVerified(saved,settings,file=>opened.push(file));
    assert.equal(opened.length,1);
    assert.deepEqual(await fs.readFile(saved),image);
  }
  await new Promise(resolve=>server.close(resolve));
  server=createReceiver(options).server;
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  assert.equal((await call('GET','/files',{cookie})).status,200);
  assert.equal((await call('POST','/forget',{cookie})).status,204);
  assert.equal((await call('GET','/files',{cookie})).status,401);
});
