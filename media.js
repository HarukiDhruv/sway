const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function supportedMedia(file) {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(64);
    const {bytesRead} = await handle.read(buffer);
    if (bytesRead < 12) return false;
    const ext = path.extname(file).toLowerCase();
    if (ext === '.png') return buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) && buffer.toString('ascii',12,16)==='IHDR';
    if (['.jpg','.jpeg'].includes(ext)) return buffer.readUIntBE(0,3)===0xffd8ff;
    if (ext === '.webp') return buffer.toString('ascii',0,4)==='RIFF' && buffer.toString('ascii',8,12)==='WEBP';
    if (buffer.toString('ascii',4,8)!=='ftyp' || buffer.readUInt32BE(0)<16) return false;
    const brand=buffer.toString('latin1',8,12);
    if (ext==='.mov') return brand==='qt  ';
    if (ext==='.mp4' || ext==='.m4v') return ['isom','iso2','mp41','mp42','M4V ','avc1'].includes(brand);
    return ['.heic','.heif'].includes(ext) && ['heic','heix','mif1'].includes(brand);
  } finally {await handle.close();}
}

// Pass the path as data. PowerShell never evaluates a filename as a command.
function openAssociated(file) {
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; Invoke-Item -LiteralPath $env:FLUX_VERIFIED_MEDIA"],
      {windowsHide:true,stdio:'ignore',env:{...process.env,FLUX_VERIFIED_MEDIA:file}});
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve():reject(Error('Default viewer unavailable')));
  });
}

async function openVerified(file, settings, open=openAssociated) {
  try {
    const config=JSON.parse(await fs.readFile(settings,'utf8'));
    if (config.autoOpen!==true) return;
  } catch(error) {if(error.code!=='ENOENT') return;}
  if (await supportedMedia(file)) await open(file);
}
module.exports={supportedMedia,openVerified};
