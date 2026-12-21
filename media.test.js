const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {openVerified}=require('./media');

test('automatic opening requires matching media type and enabled settings',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'flux-media-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const jpeg=Buffer.from('ffd8ffe000104a464946000100','hex');
  const video=Buffer.from('000000186674797069736f6d0000020069736f6d6d703432','hex');
  const settings=path.join(dir,'settings.json'), opened=[];
  for(const [name,contents] of [['photo.jpg',jpeg],['video.mp4',video],['photo.jpg.exe',jpeg],
      ['script.png',Buffer.from('This is plain text')],['wrong.mp4',jpeg],['unknown.bin',video]]){
    const file=path.join(dir,name);
    await fs.writeFile(file,contents);
    await openVerified(file,settings,f=>opened.push(path.basename(f)));
  }
  assert.deepEqual(opened,['photo.jpg','video.mp4']);
  await fs.writeFile(settings,'{"autoOpen":false}');
  await openVerified(path.join(dir,'photo.jpg'),settings,()=>assert.fail('Disabled viewer launched'));
});
