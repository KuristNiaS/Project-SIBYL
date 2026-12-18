'use strict';

function paintScene(meter,input){
  const {score,voice,face,mode,trend}=meter.read(input,monitoring);
  const color=score==null?'#96bdc5':score>=300?'#e62066':score>=100?'#0aa9cf':'#c8a627';
  el('dial').style.fill=color;
  hudText('readLabel',tr('CRIME COEFFICIENT')+':');
  hudText('value',score==null?'—':score.toFixed(1));
  hudText('stateLabel',tr('SIMULATION'));
  hudText('readUnit',score==null?'':'~ '+(score<100?Math.ceil(score/10)*10:Math.floor(score/50)*50));
  hudText('verdict',tr(bandFor(score)));
  attr('value','textLength',score==null?20:score<100?51:63);
  attr('readLabel','textLength',67);
  if(!monitoring)return;
  const version=mode==='both'||meter.version==='v4'?meter.version.toUpperCase():'V1';
  hudText('modelSource',score==null?tr('WAITING'):
    version+' · '+tr(mode==='both'?'FACE + VOICE':mode==='voice'?'VOICE':'FACE'));
  hudText('coefficient',score==null?'—':score.toFixed(1));
  attr('coefficient','font-size',score==null?26:score<100?24:20);
  attr('coefficient','fill',color);
  attr('meterArc','stroke',color);
  attr('meterArc','stroke-dasharray',(score||0)/4.5+' 100');
  for(const [name,value] of [['audio',voice],['motion',face]]){
    hudText(name+'Pct',value==null?'—':value.toFixed(2)+' / 5');
    attr(name+'Bar','width',(129*(value||0)/5).toFixed(1));
  }
  attr('sceneCurve','d',trend.map(([age,value],i)=>value==null?'':
    (i&&trend[i-1][1]!=null?'L':'M')+(244-age*25.8).toFixed(1)+' '+(124-value*.06).toFixed(1)).join(' '));
}

function listen(context,node){
  const analyzer=context.createAnalyser();
  analyzer.fftSize=4096;
  const buffer=new Float32Array(analyzer.fftSize);
  node.connect(analyzer);
  return ()=>{
    analyzer.getFloatTimeDomainData(buffer);
    return actingFeatures.audioFrame(buffer,context.sampleRate);
  };
}
class SceneInput {
  constructor(player,demo){
    this.player=player;
    this.demo=demo;
    this.settings=el('inputs').value;
    this.meter=new SceneMeter(el('fusion').value,this.settings,el('displayScale').value,el('stableFusion').checked);
  }
  reset(){
    this.cues?.stop();
    this.meter.reset();
    this.draw();
  }
  draw(){paintScene(this.meter,this.settings)}
  observe(s){
    const f=s.primary;
    if(this.cues&&this.cues.id!==(f?.id??null))this.cues.stop();
    const track=f&&s.tracker.tracks.find(t=>t.id===f.id);
    const points=track?.latestPoints||track?.points;
    const v=points?.length===478?actingFeatures.geometry(actingFeatures.mesh.map(i=>
      [points[i][0]*this.player.videoWidth,points[i][1]*this.player.videoHeight])):null;
    const previous=this.meter.time;
    this.meter.face(s.last,f?.id??null,v);
    // Only redraw for a reset. Otherwise the next 10 Hz meter tick paints it.
    if(previous!==null&&this.meter.time===null)this.draw();
  }
  sample(time){
    const prev=this.meter.time;
    if(this.player.readyState<2 || (prev!==null&&time>=prev&&time-prev<.099))return;
    const sound=this.demo ? demoLevels[Math.floor(time*10)] : this.readAudio?.();
    if(!this.meter.push(time,sound))return;
    this.draw();
    if(!this.cues)return;
    if(this.player.paused||this.player.seeking||(this.player===video&&stopped())){
      this.cues.stop();
      return;
    }
    const remaining=(this.player.duration-time)/this.player.playbackRate;
    this.cues.tick(this.meter.id,this.meter.read(this.settings,false).score,remaining);
  }
}

const simulation=(()=>{
  let scene,context,gain,fileNode,mic,micNode,ticket=0;
  let program,cues,voiceTicket=0;
  function voiceSettings(){
    return {interval:Number(el('cueInterval').value),volume:Number(el('cueVolume').value)/100};
  }
  async function toggleVoice(){
    const request=++voiceTicket;
    cues?.close();
    cues=null;
    if(scene)scene.cues=null;
    if(!el('announce').checked)return;
    try{
      const ctx=audioContext();
      const buffers=await loadCues(ctx);
      if(request!==voiceTicket)return;
      const {interval,volume}=voiceSettings();
      cues=new Announcer(ctx,ctx.destination,program,buffers,interval,volume);
      if(scene)scene.cues=cues;
    }catch{
      if(request!==voiceTicket)return;
      el('announce').checked=false;
      note(tr('Audio unavailable.'));
    }
  }
  function initVoice(){
    const interval=el('cueInterval'),volume=el('cueVolume');
    el('announce').checked=false;
    el('announce').onchange=toggleVoice;
    try{
      const seconds=localStorage.getItem('sibyl.cueInterval');
      if([...interval.options].some(o=>o.value===seconds))interval.value=seconds;
      volume.value=localStorage.getItem('sibyl.cueVolume')??'75';
    }catch{}
    el('volumeText').value=volume.value+'%';
    interval.onchange=()=>{
      if(cues)cues.interval=Number(interval.value);
      try{localStorage.setItem('sibyl.cueInterval',interval.value)}catch{}
    };
    volume.oninput=()=>{
      el('volumeText').value=volume.value+'%';
      if(cues){
        cues.output.gain.value=Number(volume.value)/100;
        if(volume.value==='0')cues.stop();
      }
    };
    volume.onchange=()=>{try{localStorage.setItem('sibyl.cueVolume',volume.value)}catch{}};
    for(const event of ['pause','waiting','ended'])video.addEventListener(event,()=>cues?.stop());
  }
  function soundLabel(){
    const enabled=!!gain?.gain.value;
    el('sound').textContent=tr(enabled?'Sound on':'Sound off');
    attr('sound','aria-pressed',String(enabled));
    el('mic').textContent=tr(mic?'Mic on':'Mic off');
    attr('mic','aria-pressed',String(!!mic));
    el('micStatus').hidden=!mic;
  }
  function stopMic(){
    ticket++;
    mic?.getTracks().forEach(track=>track.stop());
    micNode?.disconnect();
    mic=micNode=null;
    if(scene&&isLive()){
      scene.readAudio=null;
      scene.meter.silence();
      scene.draw();
    }
    el('mic').disabled=false;
    soundLabel();
  }
  function close(){
    cues?.stop();
    stopMic();
    if(gain){
      gain.gain.value=0;
      fileNode.disconnect();
    }
    video.muted=true;
    scene=null;
    setMix(false);
    soundLabel();
  }
  function audioContext(){
    if(!context){
      context=new AudioContext();
      program=context.createGain();
      program.connect(context.destination);
    }
    if(context.state!=='running')context.resume().catch(()=>note(tr('Audio unavailable.')));
    return context;
  }
  // The media element can be attached only once, even across file changes.
  // Muting the downstream gain leaves the analyser running.
  function connectFile(){
    fileNode.disconnect();
    fileNode.connect(gain);
    scene.readAudio=listen(context,fileNode);
  }
  function fileAudio(){
    try{
      const ctx=audioContext();
      if(!gain){
        fileNode=ctx.createMediaElementSource(video);
        gain=ctx.createGain();
        gain.gain.value=0;
        gain.connect(program);
      }
      if(!scene.readAudio)connectFile();
      video.muted=false;
      return true;
    }catch{
      note(tr('Audio unavailable.'));
      return false;
    }
  }
  async function toggleMic(){
    if(mic){stopMic();return}
    const request=++ticket;
    el('mic').disabled=true;
    try{
      const ctx=audioContext();
      const input=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true},video:false});
      if(request!==ticket||!simMode()||!isLive()||document.hidden){
        input.getTracks().forEach(track=>track.stop());
        return;
      }
      mic=input;
      micNode=ctx.createMediaStreamSource(mic);
      scene.readAudio=listen(ctx,micNode);
      mic.getAudioTracks()[0].onended=()=>{if(mic===input)stopMic()};
      soundLabel();
    }catch{
      if(request===ticket){stopMic();note(tr('Microphone unavailable. Check permissions.'))}
    }finally{
      if(request===ticket)el('mic').disabled=false;
    }
  }
  function controls(){
    cues?.stop();
    el('fusion').disabled=!v4Available&&((!v3Available&&!v2Available)||el('inputs').value!=='auto');
    el('stableControl').hidden=el('inputs').value!=='auto'||!['v3','v4'].includes(el('fusion').value);
    if(scene){
      scene.settings=el('inputs').value;
      scene.meter.scale=el('displayScale').value;
      scene.meter.setVersion(el('fusion').value,scene.settings,el('stableFusion').checked);
      scene.draw();
    }
  }
  function setMix(open){
    el('mixer').hidden=!open;
    attr('mix','aria-expanded',String(open));
  }
  function update(){
    const active=simMode();
    if(!active||stopped())cues?.stop();
    el('mix').hidden=!active;
    el('sound').hidden=!active||isLive();
    el('mic').hidden=!active||!isLive();
    el('people').hidden=false;
    attr('simHud','display',active&&monitoring?'inline':'none');
    if(!active){
      if(scene)close();
      el('dial').style.removeProperty('fill');
      return;
    }
    if(!scene){
      scene=new SceneInput(video,source==='av-demo.mp4');
      if(document.body.dataset.layout==='workspace')setMix(true);
      scene.cues=cues;
      if(!isLive()&&!scene.demo)fileAudio();
      scene.sample(video.currentTime);
    }
    if(document.hidden&&isLive())stopMic();
    soundLabel();
    if(!exportJob)scene.draw();
  }
  function init(){
    initVoice();
    el('mix').onclick=()=>setMix(el('mixer').hidden);
    el('mic').onclick=toggleMic;
    el('sound').onclick=()=>{
      if(fileAudio()){
        gain.gain.value=gain.gain.value?0:1;
        soundLabel();
      }
    };
    el('inputs').onchange=controls;
    const stable=el('stableFusion');
    try{stable.checked=localStorage.getItem('sibyl.stableFusion')!=='off'}catch{}
    stable.onchange=()=>{
      try{localStorage.setItem('sibyl.stableFusion',stable.checked?'on':'off')}catch{}
      controls();
    };
    const scale=el('displayScale');
    try{scale.value=localStorage.getItem('sibyl.scale')==='original'?'original':'everyday'}catch{}
    scale.onchange=()=>{
      try{localStorage.setItem('sibyl.scale',scale.value)}catch{}
      controls();
    };
    el('fusion').querySelector('[value="v4"]').disabled=!v4Available;
    el('fusion').querySelector('[value="v3"]').disabled=!v3Available;
    el('fusion').querySelector('[value="v2"]').disabled=!v2Available;
    if(!v4Available)el('fusion').value=v3Available?'v3':v2Available?'v2':'v1';
    el('fusion').onchange=controls;
    controls();
  }
  function reset(){
    if(!scene)return;
    if(!isLive()&&scene.readAudio)connectFile();
    scene.reset();
  }
  return {init,update,close,reset,setMix,voiceSettings,sample:t=>scene?.sample(t),observe:s=>scene?.observe(s)};
})();
