'use strict';

// These are three synthesized tones, never a speaker or person ID.
function cueName(score){
  if(!Number.isFinite(score))return null;
  return score<100?'under':score>=300?'over':'update';
}

let cueFiles;
function loadCues(context){
  cueFiles??=Promise.all(['under','update','over'].map(async name=>{
    const response=await fetch('voice/'+name+'.wav');
    if(!response.ok)throw new Error('Voice file unavailable');
    return [name,await context.decodeAudioData(await response.arrayBuffer())];
  })).then(Object.fromEntries).catch(error=>{cueFiles=null;throw error});
  return cueFiles;
}

class Announcer {
  constructor(context,destination,program,buffers,interval,volume){
    this.context=context;
    this.program=program;
    this.buffers=buffers;
    this.output=context.createGain();
    this.output.connect(destination);
    this.output.gain.value=volume;
    this.interval=interval;
    this.last=-Infinity;
    this.id=null;
    this.candidate=null;
    this.current=null;
  }
  duck(level){
    const gain=this.program.gain,t=this.context.currentTime;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(level,t,level===1 ? .08 : .025);
  }
  stop(){
    this.candidate=this.id=null;
    if(!this.current)return;
    const node=this.current;
    this.current=null;
    node.onended=null;
    node.stop();
    node.disconnect();
    this.duck(1);
  }
  close(){
    this.stop();
    this.output.disconnect();
  }
  // Use the output clock so playback speed and seeking cannot shorten the interval.
  tick(id,score,remaining=Infinity){
    const now=this.context.currentTime;
    if(id!==this.id)this.stop();
    const name=cueName(score);
    if(id==null||!name||this.context.state!=='running'||this.output.gain.value===0){
      this.stop();
      return;
    }
    this.id=id;
    if(this.candidate!==name){
      this.candidate=name;
      this.since=now;
    }
    if(this.current||now-this.since<.8||now-this.last<this.interval)return;
    const buffer=this.buffers[name];
    if(remaining<buffer.duration+.1)return;
    const node=this.context.createBufferSource();
    node.buffer=buffer;
    node.connect(this.output);
    node.onended=()=>{
      node.disconnect();
      if(this.current!==node)return;
      this.current=null;
      this.duck(1);
    };
    this.duck(.32);
    node.start();
    this.current=node;
    this.last=now;
  }
}
if(typeof module!=='undefined')module.exports={Announcer,cueName};
