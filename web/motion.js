'use strict';
const el = id => document.getElementById(id);
function hudText(id,value){
  const node=el(id);
  if(node.textContent!==value)node.textContent=value;
}
function attr(id,key,value){
  const element=el(id);
  if(element.getAttribute(key)!==String(value)) element.setAttribute(key,value);
}
const move = (id, x, y) => attr(id,'transform','translate('+x+' '+y+')');
const clamp = x => Math.max(0,Math.min(x,1));
const lerp = (a,b,k) => a+(b-a)*k;
const video = el('footage');
const still = {name:'DEMO', jp:'デモ', code:'00475-AECJ-30157-1', birth:'2092年4月1日生 20歳', src:'assets/field.svg'};
let comparing=false, paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
let speed=1, source='';
const stopped = () => paused || comparing || !!exportJob || el('gallery').open || el('output').open || el('library').open || document.hidden;
const reader = new VideoFrames(video, present, () => false);
let session, FaceSession, model='lite', showPoints=false;
const rateLimit={face:10,sim:8,eco:6};
try{el('eco').checked=localStorage.getItem('sibyl.eco')==='on'}catch{}
function rateProfile(){
  return simMode()?(el('eco').checked?'eco':'sim'):'face';
}
function applyRateProfile(){
  const profile=rateProfile();
  document.body.dataset.eco=profile==='eco'?'on':'off';
  if(session)session.maxSide=profile==='eco'?384:profile==='sim'?480:640;
  el('rate').max=profile==='eco'?6:20;
  el('rate').value=rateLimit[profile];
  el('rate').oninput();
}
let camera=null, cameraTicket=0;
const simMode = () => !!source && !comparing && el('mode').value==='sim';
const faceMode = () => simMode() || (!!source && !comparing && el('mode').value==='face');
const demoFile = () => el('mode').value==='sim'?'av-demo.mp4':'demo.mp4';
let monitoring=false;
const isLive = () => !!source && typeof source !== 'string';

function formatTime(t) {
  const ms=Math.floor(t*1000);
  return String(Math.floor(ms/60000)).padStart(2,'0')+':'+
    String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}

function present(frameData) {
  if(!faceMode()||stopped())return;
  if(simMode())simulation.sample(frameData.time);
  session.sample(frameData.time);
}

function refreshTracking(s){
  if(!faceMode()||exportJob||s!==session)return;
  peopleBook.observe(s);
  paintFaces(s);
  hudText('lock',s.pin?tr("Unpin ")+trackId(s.pin):tr("Auto"));
  const fps=video.paused?0:s.times.filter(t=>t>performance.now()-1000).length;
  if(monitoring)hudText('metrics','CPU · '+s.faces.length+tr(" faces · ")+fps+' FPS · '+(s.ms===null?tr("Scanning"):s.ms.toFixed(1)+' ms · '+s.analysisSide+' px'));
  if(s.state==='ERROR')note(tr("Detection failed. Try another model or a WebGL 2 enabled browser."));
}
function disposeTracking(){
  hudFollow.clear();
  session?.close();
  session=null;
  shownTrack=null;
  attr('crop','href','');
  el('boxes').replaceChildren();
}
function resetTracking(){
  hudFollow.clear();
  if(!session)return;
  session.clear();
  refreshTracking(session);
}
function setOverlay() {
  const track=faceMode();
  attr('hud','display',track||comparing?'inline':'none');
  el('stage').classList.toggle('tracking',track);
  el('stage').classList.toggle('simulation',simMode());
  attr('faceLayer','display',track?'inline':'none');
  attr('records','display',track?'none':'inline');
  if(track&&!session){
    session=new FaceSession(video,simMode()?'detail':model,refreshTracking);
    session.capturePortrait=!simMode();
    applyRateProfile();
  }else if(!track&&!comparing&&session)disposeTracking();
  if(!track){
    hudFollow.clear();
    attr('mark','display','inline');
    attr('readout','display','inline');
  }
  for(const id of ['model','points','lock','rateControl'])el(id).hidden=!track;
  el('model').hidden=!track||simMode();
  el('ecoControl').hidden=!simMode();
  el('timeline').hidden=!source||isLive()||comparing;
  if(!simMode()){
    el('readLabel').textContent=track?'TRACKING ID':'CRIME COEFFICIENT:';
    el('readUnit').textContent=track?'':'~ 30';
    attr('value','textLength',comparing?51:63);
    attr('readLabel','textLength',track?56:67);
    el('stateLabel').textContent=track?'STATUS:':'TARGET:';
  }
  simulation.update();
  el('mode').hidden=el('stats').hidden=!source||comparing;
  el('render').hidden=!source||isLive()||comparing;
  el('monitor').hidden=!monitoring||!source||comparing;
  el('stats').setAttribute('aria-pressed',String(monitoring));
  if(track)refreshTracking(session);
}
function svgNode(parent,tag,props) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(props)) n.setAttribute(k,v);
  el(parent).appendChild(n);
  return n;
}
// The rim, tick marks and map blips stay in screen space.
for(let i=0;i<120;i++){
  svgNode('ticks','path',{d:'M0 -395v'+(i%3===0?29:19),transform:'rotate('+i*3+')',
    stroke:'#bdc4cb',opacity:i%3===0?.11:.08,'stroke-width':4});
}
const blips=[
  [81,523,5],[99,542,2],[125,524,6],[124,493,2],[168,492,3],[179,514,5],
  [195,512,2],[221,526,2.5],[233,557,2],[253,568,2],[180,571,2],
  [228,611,5],[251,613,3],[263,617,2],[178,645,4],[246,684,2],[204,714,3],[119,717,3]
];
for(const [x,y,r] of blips) svgNode('map','circle',{
  cx:x*.8-129,cy:y*.8-486,r:r*.8,fill:'#2cc8de',opacity:r>=4?.54:.38
});
function record(person){
  el('name').textContent=person.name;
  el('jpName').textContent=person.jp;
  el('code').textContent=person.code;
  el('born').textContent=person.birth;
  el('badgeId').textContent='ID: '+person.code;
  attr('photo','href',person.src);
  el('scene').src=person.src;
}
// Five fixed label slots. Only the type moves during the brief page change.
const slots=[
  [-107,51,39,101],[-43,13,15,41],[-11,0,14,47],[-51,74,15,42],[-23,90,14,62]
];
let lastLabelFrame=-1;
function paintLabels(frame) {
  const f=frame<26 ? 0 : Math.min(34,frame);
  if(f===lastLabelFrame)return;
  lastLabelFrame=f;
  // Keep the same glyphs on screen after the roll, including in recordings.
  const k=clamp((f-27)/6);
  const dest=[3,0,1,4,2];
  Array.from(el('labels').children).forEach((label,i)=>{
    const from=slots[i], to=slots[dest[i]];
    const blend=key=>lerp(from[key],to[key],k);
    label.setAttribute('x',blend(0));
    label.setAttribute('y',blend(1));
    label.setAttribute('font-size',blend(2));
    label.setAttribute('textLength',blend(3));
    label.setAttribute('lengthAdjust','spacingAndGlyphs');
    const blink=(i===0 && f>=26 && f<29)||(i===1 && f===33);
    label.setAttribute('opacity',blink ? .15 : (i===4 && k>0 && k<1) ? 0 : .68+.32*clamp((blend(2)-16)/23));
  });
}
function paintComparison(){
  record(still);
  move('readout',640,210);
  move('mark',506,133);
  attr('numberReveal','width',105);
  attr('wordReveal','width',85);
  attr('numberFlash','opacity',0);
  attr('wordFlash','opacity',0);
  attr('mark','opacity',.78);
  paintLabels(0);
  move('records',742,209);
  attr('records','opacity',1);
  attr('sweep','height',300);
  attr('badge','visibility','visible');
  hudText('value','24.7');
  hudText('verdict','Not Target');
}
function note(msg) {
  clearTimeout(note.timer);
  el('notice').textContent=msg;
  note.timer=setTimeout(()=>el('notice').textContent='',2800);
}
function sync(){
  el('play').textContent=paused?tr("Play"):tr("Pause");
  el('play').disabled=!source||comparing;
  el('restart').disabled=el('speed').disabled=!source||comparing||isLive();
  el('speed').textContent=isLive()?'1×':speed+'×';
  video.hidden=!source||comparing;
  el('scene').hidden=!comparing;
  setOverlay();
  if(stopped()||!source) {
    reader.stop();
    video.pause();
  } else {
    reader.start();
    video.play().catch(e=>{if(e.name==='NotAllowedError'){paused=true;sync();note(tr("Press Play to continue."))}});
  }
}
function split(){
  const p=el('split').value+'%';
  el('original').style.clipPath='inset(0 calc(100% - '+p+') 0 0)';
  el('cut').style.left=p;
}
function compare(){
  hudFollow.clear();
  comparing=!comparing;
  el('stage').classList.toggle('compare',comparing);
  el('compare').textContent=comparing?tr("Back"):tr("Compare");
  el('compare').classList.toggle('active',comparing);
  for(const id of ['split','original','cut']) el(id).hidden=!comparing;
  sync();
  if(comparing){split();paintComparison()}
}
function clearSource(){
  simulation.close();
  peopleBook.reset();
  cameraTicket++;
  stopCamera();
  exportJob?.cancel();
  el('output').close();
  reader.stop();
  disposeTracking();
  video.pause();
  video.onended=null;
  video.srcObject=null;
  video.removeAttribute('src');video.load();
  if(typeof source==='string' && source.startsWith('blob:')) URL.revokeObjectURL(source);
  source='';
  video.loop=true;
  sync();
}
function restart(){
  if(comparing||isLive())return;
  reader.stop();
  resetTracking();
  paused=false;
  if(source)video.currentTime=0;
  sync();
}
function useSource(input){
  const sample=input==='demo.mp4'||input==='av-demo.mp4';
  if(!sample && !(input instanceof Blob) && !(input instanceof MediaStream && input.getVideoTracks().length))
    throw new TypeError(tr("Select a video file or stream."));
  if(comparing)compare();
  clearSource();
  wake();
  note('');
  scrubbing=false;
  if(el('mode').value!=='sim')el('mode').value='face';
  paused=false;
  el('metrics').textContent=tr("Waiting for video");
  if(input instanceof Blob || sample){
    source=sample?input:URL.createObjectURL(input);
    el('sourceName').textContent=input.name||tr("Demo");
    el('seek').value=0;
    el('render').disabled=true;
    el('render').dataset.title=(input.name||'Demo').replace(/\.[^.]+$/,'');
    video.src=source;video.playbackRate=speed;
  } else {
    source=input;
    video.loop=false;video.playbackRate=1;
    video.srcObject=input;
    video.onended=()=>{if(source===input){clearSource();restart();note(tr("Stream ended."))}};
  }
  sync();
}
// Only release streams opened by this page. Host-provided streams belong to the caller.
function stopCamera(){
  camera?.getTracks().forEach(t=>t.stop());
  camera=null;
  el('camera').textContent=tr("Camera");
  el('camera').setAttribute('aria-pressed','false');
}
el('camera').onclick=async()=>{
  if(camera){useSource(demoFile());return}
  const ticket=++cameraTicket;
  el('camera').disabled=true;
  try{
    const stream=await navigator.mediaDevices.getUserMedia({
      video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:24,max:30}},audio:false
    });
    if(ticket!==cameraTicket || exportJob || document.hidden || document.querySelector('dialog[open]')){
      stream.getTracks().forEach(t=>t.stop());
      return;
    }
    useSource(stream);
    camera=stream;
    stream.getVideoTracks()[0].onended=()=>{if(camera===stream)useSource(demoFile())};
    el('camera').textContent=tr("Stop camera");
    el('camera').setAttribute('aria-pressed','true');
    note(tr("Camera on. Pausing keeps it connected. Choose Stop camera to disconnect."));
  }catch{
    note(tr("Camera unavailable. Check the device and browser permissions."));
  }finally{
    el('camera').disabled=false;
  }
};
window.addEventListener('pagehide',()=>{cameraTicket++;simulation.close();stopCamera();disposeTracking()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.SibylInput = {connect:useSource, disconnect:()=>{if(comparing)compare();clearSource();restart()}};
el('file').onchange=()=>{
  const file=el('file').files[0];
  if(!file)return;
  useSource(file);
  el('file').value='';
  note(tr("Click a face to pin it. Press A for automatic selection."));
};
video.onseeking=()=>{if(source){simulation.reset();resetTracking()}};
video.onseeked=()=>{
  if(faceMode())session.sample(video.currentTime,true);
  if(simMode())simulation.sample(video.currentTime);
};
video.ontimeupdate=()=>{
  if(!source||isLive())return;
  el('clock').textContent=formatTime(video.currentTime).slice(0,-4);
  if(!scrubbing)el('seek').value=video.currentTime;
};
video.onloadeddata=video.ondurationchange=()=>{
  el('render').disabled=!video.videoWidth||!Number.isFinite(video.duration);
  if(Number.isFinite(video.duration)){
    el('duration').textContent=formatTime(video.duration).slice(0,-4);
    el('seek').max=video.duration;
  }
  if(faceMode())session.sample(video.currentTime);
  if(simMode())simulation.sample(video.currentTime);
};
let scrubbing=false;
el('seek').oninput=()=>{
  scrubbing=true;
  el('clock').textContent=formatTime(Number(el('seek').value)).slice(0,-4);
};
el('seek').onchange=()=>{
  scrubbing=false;
  if(Number.isFinite(video.duration))video.currentTime=Number(el('seek').value);
};
video.onerror=()=>{if(source && video.error){clearSource();restart();note(tr("Cannot decode video. Try MP4 or WebM."))}};
el('load').onclick=()=>el('file').click();
el('mode').onchange=()=>{
  disposeTracking();
  setOverlay();
  note('');
};
el('sample').onclick=()=>useSource(demoFile());
el('stage').onclick=e=>{
  if(!faceMode()||exportJob)return;
  const r=el('stage').getBoundingClientRect();
  const face=session.hit((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
  if(face)session.select(face.id);
};
el('lock').onclick=()=>{
  if(session.pin)session.select(null);
  else if(session.primary)session.select(session.primary.id);
  else note(tr("No face detected."));
};
el('model').onclick=()=>{
  model=model==='lite'?'detail':'lite';
  el('model').textContent=model==='lite'?tr("Lite · 6"):tr("Detail · 478");
  disposeTracking();setOverlay();
};
el('eco').onchange=()=>{
  try{localStorage.setItem('sibyl.eco',el('eco').checked?'on':'off')}catch{}
  applyRateProfile();
  simulation.reset();
};
el('rate').oninput=()=>{
  rateLimit[rateProfile()]=Number(el('rate').value);
  el('rateText').textContent=el('rate').value+' FPS';
  if(session)session.rate=Number(el('rate').value);
};
el('points').onclick=()=>{
  showPoints=!showPoints;
  el('points').setAttribute('aria-pressed',String(showPoints));
  paintFaces(session);
};
el('stats').onclick=()=>{monitoring=!monitoring;setOverlay()};
el('compare').onclick=compare;
el('split').oninput=split;
el('restart').onclick=restart;
el('speed').onclick=()=>{
  speed=({'1':.5,'0.5':.25,'0.25':2,'2':1})[speed];
  el('speed').textContent=speed+'×';
  video.playbackRate=speed;
};
el('play').onclick=()=>{
  paused=!paused;sync();
  if(paused&&faceMode())session.sample(video.currentTime,true);
};
el('expand').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{note(tr("Use F11 for full screen."))}
};
document.onfullscreenchange=()=>el('expand').textContent=document.fullscreenElement?tr("Exit full screen"):tr("Full screen");
function galleryLabels(){
  el('frames').replaceChildren();
  for(const f of frames){
  const fig=document.createElement('figure');
  fig.innerHTML='<a target="_blank" rel="noopener" href="'+f.file+'"><img loading="lazy" src="'+f.file+'" alt="'+tr(f.name)+'"></a><figcaption>'+tr(f.name)+'<a href="'+f.url+'" target="_blank" rel="noopener noreferrer">'+tr('Source ↗')+'</a></figcaption>';
  el('frames').appendChild(fig);
  }
}
galleryLabels();
document.addEventListener('sibyl-language',()=>{
  note('');
  galleryLabels();
  el('camera').textContent=tr(camera?'Stop camera':'Camera');
  el('compare').textContent=tr(comparing?'Back':'Compare');
  el('model').textContent=tr(model==='lite'?'Lite · 6':'Detail · 478');
  el('people').textContent=tr(el('autoEnroll').checked?'Profiles · Auto':'Profiles');
  el('expand').textContent=tr(document.fullscreenElement?'Exit full screen':'Full screen');
  if(source==='demo.mp4'||source==='av-demo.mp4')el('sourceName').textContent=tr('Demo');
  el('play').textContent=tr(paused?'Play':'Pause');
  setOverlay();
});
el('browse').onclick=()=>{el('gallery').showModal();sync()};
el('close').onclick=()=>el('gallery').close();
el('gallery').onclose=()=>{sync();wake()};
let idle;
function wake(){
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle=setTimeout(()=>{if(document.body.dataset.layout==='immersive'&&!comparing&&!paused&&!document.querySelector('#strip:hover,#topbar:hover'))document.body.classList.add('idle')},2400);
}
document.addEventListener('pointermove',wake);
document.addEventListener('pointerdown',wake);
el('strip').addEventListener('click',e=>{if(e.detail)e.target.blur();wake()});
document.addEventListener('visibilitychange',sync);
document.onkeydown=e=>{
  if(exportJob){if(e.key==='Escape') exportJob.cancel();return}
  if(el('output').open||el('library').open)return;
  wake();
  if(e.repeat||e.ctrlKey||e.altKey||e.metaKey||el('gallery').open)return;
  if(e.key==='Escape'&&comparing){compare();return}
  if(e.key==='Escape'){workspaceView('immersive');return}
  if(e.target.matches('input,select')||(e.key===' '&&e.target.tagName==='BUTTON'))return;
  if(e.key.toLowerCase()==='w'){workspaceView(document.body.dataset.layout==='workspace'?'immersive':'workspace');return}
  if(e.key.toLowerCase()==='a'&&faceMode()){session.select(null);return}
  const id=({' ':'play',r:'restart',f:'expand'})[e.key.toLowerCase()];
  if(id&&!el(id).hidden){e.preventDefault();el(id).click()}
};
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{
  e.preventDefault();
  const file=e.dataTransfer.files[0];
  if(file&&!exportJob&&!document.querySelector('dialog[open]'))useSource(file);
});
simulation.init();
workspaceView('immersive');
peopleBook.init();
import('./face-session.mjs').then(module=>{
  FaceSession=module.FaceSession;
  useSource(demoFile());
  if(document.body.dataset.layout==='immersive')document.body.classList.add('idle');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){paused=true;sync()}
}).catch(error=>{
  console.error(error);
  note(tr("Run start.cmd and open the page in Chrome or Edge."));
});
