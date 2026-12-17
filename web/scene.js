'use strict';

const acting = typeof module==='undefined' ? actingFeatures : require('./features.js');
const weights = typeof module==='undefined' ? actingModel : require('./acting-model.js');
const neuralWeights = typeof module==='undefined'
  ? (typeof actingV2==='undefined'?null:actingV2) : require('./acting-v2.js');
const neuralPredict = typeof module==='undefined'
  ? (typeof predictMLP==='function'?predictMLP:null) : require('./mlp.js').predictMLP;
const v2Available=!!(neuralWeights&&neuralPredict);
const buildSequence=typeof module==='undefined'
  ? (typeof actingSequence==='function'?actingSequence:null) : require('./sequence.js').actingSequence;
const recurrentPredict=typeof module==='undefined'
  ? (typeof actingV3!=='undefined'&&typeof createActingGRU==='function'?createActingGRU(actingV3):null)
  : require('./gru.js').createActingGRU(require('./acting-v3.js'));
const v3Available=!!(buildSequence&&recurrentPredict);

function predictActing(model,x){
  let rating=model.bias;
  for(let i=0;i<model.weights.length;i++){
    const z=(Math.sqrt(x[i])-model.center[i])/model.scale[i];
    rating+=model.weights[i]*Math.min(3,Math.max(-3,z));
  }
  return Math.min(5,Math.max(1,rating));
}

// Display anchors only, not training labels. Leave room below 100 for calm readings.
const everydayScale=[[1,0],[2.75,15],[3.25,32],[3.65,60],[3.95,100],[4.55,300],[5,450]];
function fictionalIndex(rating,scale='everyday'){
  if(!Number.isFinite(rating))return null;
  const r=Math.min(5,Math.max(1,rating));
  if(scale==='original')return Math.round(Math.max(0,r-2.75)*2000)/10;
  for(let i=1;i<everydayScale.length;i++){
    const [b,high]=everydayScale[i];
    if(r>b)continue;
    const [a,low]=everydayScale[i-1];
    return Math.round(10*(low+(high-low)*(r-a)/(b-a)))/10;
  }
}
const bandFor=n=>n==null?'Scanning':n<100?'Below limit':n<300?'Elevated':'Critical';

// Only one transient window exists. Track IDs are used solely to discard
// the old window on a switch. They never enter a model or a saved record.
class SceneMeter {
  constructor(version='v3',input='auto',scale='everyday'){
    this.scale=scale;
    this.reset();
    this.setVersion(version,input);
  }
  setVersion(version,input=this.input){
    const next=version==='v3'&&v3Available?'v3':version!=='v1'&&v2Available?'v2':'v1';
    if(next===this.version&&input===this.input)return;
    this.version=next;
    this.input=input;
    // Keep the current window when switching, discard the old model's smoothing.
    this.result.both=input==='auto'&&this.fused?this.predictBoth(this.fused):null;
    this.history=[];
  }
  predictBoth(features){
    if(this.version==='v3'){
      const seq=buildSequence(this.faces,this.sounds,this.time);
      return recurrentPredict(seq,features);
    }
    return this.version==='v2'?neuralPredict(neuralWeights,features):predictActing(weights.both,features);
  }
  reset(){
    this.fused=null;
    this.id=null;
    this.time=null;
    this.faces=[];
    this.sounds=[];
    this.history=[];
    this.result={};
  }
  face(t,id,v){
    const last=this.faces.at(-1)?.t;
    if(id!==this.id||t<last||t-last>.55){
      this.reset();
      this.id=id;
    }
    if(id!=null&&v&&t!==this.faces.at(-1)?.t)this.faces.push({t,v});
  }
  silence(){
    this.fused=null;
    this.sounds=[];
    this.result.voice=this.result.both=null;
    this.history=[];
  }
  push(t,audio){
    if(t<this.faces.at(-1)?.t-.1)this.reset();
    if(this.time!==null&&(t<this.time-.05||t-this.time>.8))this.reset();
    if(this.time!==null&&t-this.time<.099)return false;
    const dt=this.time===null?0:t-this.time;
    this.time=t;
    if(audio)this.sounds.push({t,v:audio});
    for(const list of [this.sounds,this.faces]){
      while(list.length&&t-list[0].t>3.2)list.shift();
    }
    const face=t-this.faces.at(-1)?.t<=.55?acting.movement(this.faces):null;
    const voice=t-this.sounds.at(-1)?.t<=.65?acting.voice(this.sounds):null;
    this.fused=face&&voice?[...face,...voice]:null;
    const inputs={face,voice,both:this.input==='auto'?this.fused:null};
    for(const key of Object.keys(inputs)){
      const prev=this.result[key];
      const p=!inputs[key]?null:key==='both'?this.predictBoth(inputs[key]):predictActing(weights[key],inputs[key]);
      this.result[key]=p==null||prev==null?p:prev+(p-prev)*(1-Math.exp(-dt/.34));
    }
    this.history.push({t,...this.result});
    while(t-this.history[0].t>5)this.history.shift();
    return true;
  }
  read(input,withTrend=true){
    const mode=r=>input==='auto'?(r.both!=null?'both':'face'):input;
    const value=r=>{
      const p=r[mode(r)];
      return fictionalIndex(p,this.scale);
    };
    return {score:value(this.result),mode:mode(this.result),...this.result,
      trend:withTrend?this.history.map(p=>[this.time-p.t,value(p)]):null};
  }
}
if(typeof module!=='undefined')module.exports={SceneMeter,predictActing,fictionalIndex,bandFor};
