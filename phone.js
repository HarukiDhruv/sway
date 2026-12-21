const el=id=>document.getElementById(id);
const statusLine=text=>el('status').textContent=text;
let paired=false;
function controls(){
  el('send').textContent=document.body.dataset.mode==='error'?'Retry send':'Send manually';
  const selected=el('file').files.length>0;
  el('send').disabled=el('motion').disabled=!paired || busy || !selected;
  el('file').disabled=busy;
  el('forget').hidden=!paired || busy;
  document.querySelector('.meter').hidden=!busy;
  el('connection').textContent=paired?'Windows paired':'Pairing required';
  document.body.classList.toggle('paired',paired);
}
let busy=false, cancelled=false, request;
async function refresh(){
  const button=el('refresh');
  let feedback=el('files-status');
  if(!feedback){
    feedback=document.createElement('p');
    feedback.id='files-status';
    feedback.setAttribute('role','status');
    button.after(feedback);
  }
  button.disabled=true;
  feedback.textContent='Checking the laptopâ€¦';
  try {
  const res=await fetch('/files',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(res.status===401){paired=false;controls();throw Error('Scan the pairing QR on Windows with your iPhone Camera, then approve this phone on the laptop.');}
  if(!res.ok) throw Error(await res.text());
  paired=true;controls();el('files').replaceChildren();
  const names=await res.json();
  for(const name of names){
    const link=document.createElement('a'), item=document.createElement('li');
    link.href='/download?name='+encodeURIComponent(name);
    link.textContent='Download '+name.replace(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-/i,'');
    link.style.overflowWrap='anywhere';
    item.append(link);el('files').append(item);
  }
  feedback.textContent=names.length?'Tap a file to download.':'No files yet. Place a file in the Windows outgoing folder.';
  } catch(error){
    feedback.textContent=error.name==='TimeoutError'?'Laptop did not respond. Check the connection and try again.':error.message;
    throw error;
  } finally {button.disabled=false;}
}
async function start(){
  const code=location.hash.slice(1);
  if(code){
    statusLine('Approve the pairing request on your laptop.');
    const res=await fetch('/pair',{method:'POST',headers:{Authorization:'Bearer '+code}});
    if(!res.ok) throw Error(await res.text());
    history.replaceState(null,'','/');
  }
  await refresh();statusLine('Choose a file to send to your laptop.');controls();
}
el('refresh').onclick=()=>refresh().catch(e=>statusLine(e.message));
el('cancel').onclick=()=>{cancelled=true;request?.abort();};
el('send').onclick=()=>sendFile('manual');
async function sendFile(trigger){
  armed=false;
  const file=el('file').files[0];
  if(!file || busy) return;
  busy=true;controls();document.body.dataset.mode='sending';cancelled=false;el('send').disabled=true;el('cancel').disabled=false;
  try{
    if(trigger==='flick'){
      const signal=await fetch('/gesture',{method:'POST'});
      if(!signal.ok) throw Error(await signal.text());
    }
    statusLine('Checking file integrityâ€¦');el('progress').value=0;
    const hash=await hashwasm.createSHA256();hash.init();
    for(let offset=0;offset<file.size;offset+=1048576){
      if(cancelled) throw Error('Cancelled');
      hash.update(new Uint8Array(await file.slice(offset,offset+1048576).arrayBuffer()));
    }
    if(cancelled) throw Error('Cancelled');
    statusLine('Sending '+file.name);
    await new Promise((resolve,reject)=>{
      request=new XMLHttpRequest();request.open('POST','/receive?name='+encodeURIComponent(file.name));
      request.setRequestHeader('X-Flux-Trigger',trigger);
      request.setRequestHeader('X-SHA256',hash.digest());
      request.upload.onprogress=e=>{if(e.lengthComputable) el('progress').value=e.loaded/e.total;};
      request.onload=()=>request.status===201?resolve():reject(Error(request.responseText));
      request.onerror=()=>reject(Error('Connection interrupted. Tap Retry send to try again.'));
      request.onabort=()=>reject(Error('Cancelled'));request.send(file);
    });
    document.body.dataset.mode='done';statusLine('Received and verified on Windows');el('progress').value=1;
  }catch(e){document.body.dataset.mode='error';statusLine(e.message);}finally{request=null;busy=false;controls();el('cancel').disabled=true;}
};
start().catch(e=>statusLine(e.message));
let armed = false;
let detector = flickDetector();
el('motion').onclick = async () => {
  if (!el('file').files.length || busy || el('send').disabled) return statusLine('Pair and select a file first.');
  try {
    const sensor = window.DeviceMotionEvent;
    if (!sensor || (sensor.requestPermission && await sensor.requestPermission() !== 'granted')) {
      return statusLine('Motion is unavailable. Tap Send manually.');
    }
    detector = flickDetector();
    armed = true;document.body.dataset.mode='armed';
    statusLine('Flick sideways once to send.');
  } catch { statusLine('Motion is unavailable. Tap Send manually.'); }
};
window.addEventListener('devicemotion', event => {
  if (armed && !busy && detector(performance.now(), event.acceleration, event.rotationRate)) {
    armed = false;
    sendFile('flick');
  }
});
el('file').addEventListener('change', () => {
  armed=false;document.body.dataset.mode='idle';
  const file=el('file').files[0];
  el('chosen').textContent=file?.name || 'Choose a file';
  el('size').textContent=file?new Intl.NumberFormat().format(file.size)+' bytes':'Photo, video or document';
  if(paired) statusLine(file?'Ready to send.':'Choose a file to send to your laptop.');
  controls();
});
el('forget').onclick=async()=>{
  if(!confirm('Forget this laptop? Pairing again requires a fresh QR.'))return;
  try{
    const result=await fetch('/forget',{method:'POST'});
    if(!result.ok)throw Error(await result.text());
    location.reload();
  }catch(error){statusLine(error.message);}
};
document.addEventListener('visibilitychange', () => { if (document.hidden) armed = false; });
