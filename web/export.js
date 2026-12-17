'use strict';

// Export only local file playback. Every frame comes from the same presentation
// callback as the preview. The recorder never requests screen or camera access.
let exportJob=null, layersPromise, downloadURL;
const outputDialog=document.getElementById('output');
function loadLayers(){
  if(!layersPromise){
    layersPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.onload=()=>resolve(window.exportLayers);
      script.onerror=()=>{
        layersPromise=null;
        reject(new Error(tr("Cannot read assets/export-layers.js. Check the project folder.")));
      };
      script.src='assets/export-layers.js';
      document.head.appendChild(script);
    });
  }
  return layersPromise;
}
async function decodeLayer(url){
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}
function makeSurface(width,height){
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas.getContext('2d',{alpha:false});
}
function recordingFormat(audio){
  const types=audio?['video/mp4;codecs=avc1.42E01F,mp4a.40.2','video/webm;codecs=vp8,opus']:
    ['video/mp4;codecs=avc1.42E01F','video/webm;codecs=vp8'];
  return types.find(type=>window.MediaRecorder?.isTypeSupported(type));
}
function discardOutput(){
  if(downloadURL)URL.revokeObjectURL(downloadURL);
  downloadURL=null;
  el('download').removeAttribute('href');
}
function outputMessage(title,info,description,action){
  el('outputTitle').textContent=title;
  el('outputInfo').textContent=info;
  el('outputNote').textContent=description;
  el('quality').hidden=action!=='start';
  el('startRender').hidden=action!=='start';
  el('download').hidden=action!=='save';
  outputDialog.showModal();
  sync();
}
function chooseOutput(){
  if(!source||isLive()||comparing||exportJob)return;
  discardOutput();
  if(!recordingFormat(false)||!video.captureStream||!HTMLCanvasElement.prototype.captureStream){
    outputMessage(tr("Export unavailable"),tr("Use desktop Chrome or Edge."),'');
    return;
  }
  const mode=simMode()?tr('Simulation'):faceMode()?tr("Tracking · Automatic selection from the start"):measured?tr("Video data"):expanded?tr("Story · Full profile"):tr("Story");
  const voice=simMode()&&el('announce').checked&&Number(el('cueVolume').value)>0;
  outputMessage(tr("Export"),mode+'　／　'+formatTime(video.duration).slice(0,-4)+
    (voice?'　／　'+tr('System tones included'):''),
    tr("Keep this page in front. Export runs at normal speed with available audio. Files are held in memory. Tracking exports use temporary IDs only."),'start');
}
class VideoExport {
  constructor(){
    // A fresh decoder keeps the preview playhead intact. Reusing captureStream
    // on an ended player can give a silent audio track on subsequent exports.
    this.player=document.createElement('video');
    this.player.muted=true;
    this.stats=new StreamPipeline();
    this.stats.delay=pipeline.delay;
    this.tracking=faceMode();
    if(simMode())this.scene=new SceneInput(this.player,source==='av-demo.mp4');
    if(this.scene&&el('announce').checked&&Number(el('cueVolume').value)>0){
      this.voiceSettings=simulation.voiceSettings();
    }
    this.reader=new VideoFrames(this.player,frame=>this.frame(frame),()=>!this.tracking);
    this.controller=new AbortController();
    const lite=el('quality').value==='540';
    this.width=lite?960:1280;
    this.height=lite?540:720;
    this.fps=lite?24:30;
    this.ctx=makeSurface(this.width,this.height);
    this.buffer=makeSurface(this.width,this.height);
    if(this.scene){
      // Bake the preview's lens tint just once, independently of the HUD.
      const {width:w,height:h}=this;
      const layer=document.createElement('canvas');
      layer.width=w;layer.height=h;
      const c=layer.getContext('2d');
      const tint=c.createLinearGradient(0,0,0,h);
      tint.addColorStop(0,'#04132140');
      tint.addColorStop(.58,'#07162014');
      tint.addColorStop(1,'#01182152');
      c.fillStyle=tint;
      c.fillRect(0,0,w,h);
      c.scale(w,h);
      const shade=c.createRadialGradient(.49,.41,0,.49,.41,.76);
      shade.addColorStop(.25,'#09293312');
      shade.addColorStop(.68,'#03172538');
      shade.addColorStop(1,'#02081099');
      c.fillStyle=shade;
      c.fillRect(0,0,1,1);
      this.tint=layer;
    }
    this.chunks=[];
    this.last=-Infinity;
  }
  async start(){
    const signal=this.controller.signal;
    try{
      sync();
      outputDialog.close();
      el('recording').hidden=false;
      el('progressText').textContent=tr("Preparing overlay");
      el('progress').value=0;
      document.addEventListener('visibilitychange',()=>{
        if(document.hidden)this.cancel(tr("Export canceled because the page went into the background."));
      },{signal});
      const layers=await loadLayers();
      this.base=await decodeLayer(measured||this.tracking&&!this.scene?layers.signal:layers.story);
      if(!measured){
        
      }
      if(signal.aborted)return;
      // Inline only vector definitions. The PNG-dependent layers are cached
      // separately so the recording canvas stays origin-clean even on file://.
      const defs=el('fixedHud').querySelector('defs').cloneNode(true);
      defs.querySelector('image')?.remove();
      defs.querySelector('#numberMask').remove();
      defs.querySelector('#wordMask').remove();
      const style=layers.style+'#stage.tracking #dial{fill:#06bbc9} #stage.tracking #readout{filter:none;opacity:.96} #stage.tracking #crop{filter:grayscale(.65) brightness(1.16)}'+
        (this.scene?'#stage.tracking #readout{opacity:.87;filter:blur(.4px);text-shadow:0 1px 3px #000,0 0 4px #09161e} #readout>circle:nth-child(2){opacity:.34} #stateLabel{font-size:8px} #verdict{font-size:13px}':'');
      this.prefix='<svg xmlns="http://www.w3.org/2000/svg" id="stage" class="'+(measured?'measured':this.tracking?'tracking':'')+
        '" width="'+this.width+'" height="'+this.height+'" viewBox="0 0 1024 576"><style>'+style+'</style>'+defs.outerHTML;
      const player=this.player;
      await new Promise((resolve,reject)=>{
        // A detached video can fire loadeddata before its first decoded
        // picture has reached the compositor. Seek before sampling frame 0.
        player.addEventListener('loadeddata',()=>{player.currentTime=0},{once:true,signal});
        player.addEventListener('seeked',resolve,{once:true,signal});
        player.addEventListener('error',()=>reject(new Error(tr("Cannot decode video."))),{once:true,signal});
        signal.addEventListener('abort',reject,{once:true});
        player.src=source;
      });
      if(signal.aborted)return;
      player.addEventListener('error',()=>this.cancel(tr("Video decoding interrupted.")),{signal});
      if(this.tracking){
        // Prime the first frame before recording. The preview retains its own IDs.
        shownTrack=null;
        await new Promise((resolve,reject)=>{
          this.session=new FaceSession(player,this.scene?'detail':model,s=>{
            if(signal.aborted)return;
            if(s.state==='ERROR')return this.cancel(tr("Face model unavailable. Export stopped."));
            if(s.ms===null)return;
            paintFaces(s);
            resolve();
          });
          this.session.rate=Number(el('rate').value);
          this.session.capturePortrait=!this.scene;
          if(this.scene)this.session.maxSide=session.maxSide;
          signal.addEventListener('abort',reject,{once:true});
        });
      }else paint(0,false,this.stats);
      this.scene?.reset();
      await this.compose();
      if(signal.aborted)return;
      el('stage').append(this.ctx.canvas);
      el('stage').classList.add('rendering');
      this.hasAudio=player.webkitAudioDecodedByteCount>0;
      if(!this.hasAudio){
        const probe=player.captureStream();
        this.hasAudio=probe.getAudioTracks().length>0;
        probe.getTracks().forEach(track=>track.stop());
      }
      const sourceAudio=this.hasAudio;
      this.hasAudio=sourceAudio||!!this.voiceSettings;
      this.mime=recordingFormat(this.hasAudio);
      if(!this.mime)throw new Error(tr("Unsupported audio and video codecs."));
      this.stream=this.ctx.canvas.captureStream(this.fps);
      if(this.hasAudio){
        this.audio=new AudioContext();
        const sink=this.audio.createMediaStreamDestination();
        const program=this.audio.createGain();
        program.connect(sink);
        if(sourceAudio){
          const node=this.audio.createMediaElementSource(player);
          node.connect(program);
          if(this.scene&&!this.scene.demo)this.scene.readAudio=listen(this.audio,node);
        }
        if(this.voiceSettings){
          const buffers=await loadCues(this.audio);
          if(signal.aborted)return;
          const {interval,volume}=this.voiceSettings;
          this.scene.cues=new Announcer(this.audio,sink,program,buffers,interval,volume);
        }
        // This graph has no speaker output. Only the recorder receives sound.
        player.muted=false;
        this.stream.addTrack(sink.stream.getAudioTracks()[0]);
        await this.audio.resume();
        if(signal.aborted)return;
      }
      this.recorder=new MediaRecorder(this.stream,{mimeType:this.mime,videoBitsPerSecond:this.height===540?3000000:6000000});
      this.recorder.ondataavailable=e=>{if(e.data.size&&!signal.aborted)this.chunks.push(e.data)};
      this.recorder.onerror=()=>this.cancel(tr("Encoding failed. Try a shorter clip."));
      this.recorder.onstop=()=>{
        if(signal.aborted)return;
        if(!player.ended||!this.chunks.length)return this.cancel(tr("Export stopped early. Try again."));
        const file=new Blob(this.chunks,{type:this.mime});
        const ext=this.mime.includes('mp4')?'mp4':'webm';
        const filename=el('render').dataset.title+'-Sibyl.'+ext;
        this.restore();
        downloadURL=URL.createObjectURL(file);
        el('download').href=downloadURL;
        el('download').download=filename;
        outputMessage(tr("Export complete"),ext.toUpperCase()+'　／　'+(file.size/1048576).toFixed(2)+' MB　／　'+
          (this.hasAudio?tr("With audio"):tr("No audio")),tr("Save the video before closing."),'save');
      };
      player.addEventListener('ended',()=>{
        if(this.recorder.state!=='inactive')this.recorder.stop();
      },{once:true,signal});
      player.addEventListener('waiting',()=>{
        this.scene?.cues?.stop();
        if(this.recorder.state==='recording')this.recorder.pause();
      },{signal});
      player.addEventListener('playing',()=>{
        if(this.recorder.state==='paused')this.recorder.resume();
      },{signal});
      this.reader.start();
      await player.play();
      if(signal.aborted)return;
      this.recorder.start(1000);
      this.stream.getVideoTracks()[0].requestFrame?.();
    }catch(e){
      if(!signal.aborted)this.cancel(tr("Cannot start export. ")+e.message);
    }
  }
  async compose(){
    const player=this.player;
    const {width,height}=this;
    const w=Math.min(player.videoWidth,player.videoHeight*16/9),h=w*9/16;
    if(this.held){
      this.ctx.drawImage(player,(player.videoWidth-w)/2,(player.videoHeight-h)/2,w,h,0,0,width,height);
      this.ctx.drawImage(this.held,0,0);
      return;
    }
    if(this.tracking){
      const view=this.session.view;
      this.buffer.fillStyle='#11171b';
      this.buffer.fillRect(0,0,width,height);
      this.buffer.drawImage(player,view.x*width,view.y*height,view.w*width,view.h*height);
    }else this.buffer.drawImage(player,(player.videoWidth-w)/2,(player.videoHeight-h)/2,w,h,0,0,width,height);
    if(this.tint)this.buffer.drawImage(this.tint,0,0);
    this.buffer.drawImage(this.base,0,0,width,height);
    const hud=el('hud').cloneNode(true);
    hud.querySelector(measured||this.tracking||this.card?'#records':'#badge').remove();
    if(!this.tracking)hud.querySelector('#faceLayer').remove();
    if(!measured)hud.querySelector('#signal').remove();
    if(expanded&&!measured&&!this.tracking)hud.querySelector('#photo')?.remove();
    const masks='<defs>'+el('numberMask').outerHTML+el('wordMask').outerHTML+'</defs>';
    const xml=this.prefix+masks+hud.outerHTML+'</svg>';
    const image=await decodeLayer('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml));
    if(this.controller.signal.aborted)return;
    this.ctx.drawImage(this.buffer.canvas,0,0);
    this.ctx.drawImage(image,0,0);
    if(this.card)this.ctx.drawImage(this.card,0,0,width,height);
    if(!this.tracking&&!measured&&this.last>=3.5){
      this.held=document.createElement('canvas');
      this.held.width=width;
      this.held.height=height;
      const layer=this.held.getContext('2d');
      for(const item of [this.base,image,this.card])if(item)layer.drawImage(item,0,0,width,height);
    }
  }
  frame(frame){
    if(measured)this.stats.push(frame);
    this.session?.sample(frame.time);
    this.scene?.sample(frame.time);
    if(this.busy||Math.floor(frame.time*this.fps+.001)<=Math.floor(this.last*this.fps+.001))return;
    this.busy=true;
    this.last=frame.time;
    if(!this.tracking)paint(this.last,false,this.stats);
    el('progress').value=this.last/this.player.duration;
    el('progressText').textContent=tr("Exporting　")+Math.floor(100*el('progress').value)+'%';
    this.compose().catch(()=>this.cancel(tr("Overlay failed. Export stopped."))).finally(()=>{this.busy=false});
  }
  restore(){
    hudFollow.clear();
    this.controller.abort();
    this.session?.close();
    if(this.tracking)shownTrack=null;
    exportJob=null;
    if(this.recorder&&this.recorder.state!=='inactive')this.recorder.stop();
    this.stream?.getTracks().forEach(track=>track.stop());
    this.scene?.cues?.close();
    this.audio?.close();
    this.reader.stop();
    this.player.pause();
    this.player.removeAttribute('src');
    this.player.load();
    this.ctx.canvas.remove();
    el('stage').classList.remove('rendering');
    el('recording').hidden=true;
    this.stats.reset();
    paint(elapsed);
    wake();
  }
  cancel(message=tr("Export canceled")){
    if(this.controller.signal.aborted)return;
    this.restore();
    sync();
    note(message);
  }
}
document.getElementById('render').onclick=chooseOutput;
document.getElementById('closeOutput').onclick=()=>outputDialog.close();
document.getElementById('startRender').onclick=()=>{
  exportJob=new VideoExport();
  exportJob.start();
};
document.getElementById('cancelRender').onclick=()=>exportJob?.cancel();
outputDialog.onclose=()=>{
  if(exportJob)return;
  discardOutput();
  sync();
  wake();
};
