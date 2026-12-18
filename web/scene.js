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
const gatedPredict=typeof module==='undefined'
  ? (typeof actingV4!=='undefined'&&typeof createActingGRU==='function'?createActingGRU(actingV4):null)
  : require('./gru.js').createActingGRU(require('./acting-v4.js'));
const v4Available=!!(buildSequence&&gatedPredict);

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

// Presentation only. The two V1 estimates are independent reference points,
// not inputs to the GRU. Keep small differences and soften large upward ones.
function stableFusion(previous,face,voice,both,dt){
  if(face==null)return null;
  let target=face;
  if(both!=null&&voice!=null){
    // Preserve the quiet end of the scale through its 32-point anchor.
    const upper=Math.max(3.25,face,voice), excess=Math.max(0,both-upper);
    // Half the everyday scale's 3.65 -> 3.95 interval (60 -> 100).
    target=excess ? upper+excess/(1+excess/.15) : both;
  }
  // At the steepest scale slope, .30 rating/s is 10 points per 100 ms.
  const step=.30*Math.min(dt,.2);
  const start=previous??face;
  return start+Math.max(-step,Math.min(step,target-start));
}

// Only one transient window exists. Track IDs are used solely to discard
// the old window on a switch. They never enter a model or a saved record.
class SceneMeter {
  constructor(version='v4',input='auto',scale='everyday',stable=true){
    this.scale=scale;
    this.reset();
    this.setVersion(version,input,stable);
  }
  setVersion(version,input=this.input,stable=this.stable){
    const next=version==='v4'&&v4Available?'v4':
      (version==='v4'||version==='v3')&&v3Available?'v3':version!=='v1'&&v2Available?'v2':'v1';
    // Keep both traces in sync so a paused A/B comparison is reversible.
    this.stable=stable;
    if(next===this.version&&input===this.input)return;
    const previous=this.input==='auto' ? (stable?this.result.display:null)??this.result.both??this.result.face
      : this.result[this.input];
    const changedHeads=next!==this.version&&(next==='v4'||this.version==='v4');
    this.version=next;
    this.input=input;
    // Reuse the same live window, but never blend V1 heads with V4 states.
    if(changedHeads){
      this.result={};
      if(this.time!=null)this.estimate(0);
    }else if(next==='v4'){
      this.mixHeads();
    }else{
      this.result.both=input==='auto'&&this.fused?this.predictBoth(this.fused):null;
    }
    this.result.display=(next==='v3'||next==='v4')&&this.result.both!=null ? previous??this.result.face : null;
    if(next==='v4'&&changedHeads)this.result.display=this.result.both;
    this.history=[];
  }
  predictStreams(face,voice){
    return gatedPredict(buildSequence(this.faces,this.sounds,this.time),face,voice);
  }
  mixHeads(){
    const r=this.result;
    r.both=this.input==='auto'&&r.weight!=null ? r.weight*r.face+(1-r.weight)*r.voice : null;
  }
  estimate(dt){
    const {face,voice}=this.features;
    const r=this.result;
    const smooth=(prev,p)=>p==null||prev==null?p:prev+(p-prev)*(1-Math.exp(-dt/.34));
    if(this.version==='v4'){
      // Smooth the two independent estimates and their mixing coefficient
      // before fusion, keeping the joint rating between both live readings.
      const p=face||voice?this.predictStreams(face,voice):{face:null,voice:null,weight:null};
      for(const key of ['face','voice','weight'])r[key]=smooth(r[key],p[key]);
      this.mixHeads();
    }else{
      for(const key of ['face','voice']){
        const x=this.features[key];
        r[key]=smooth(r[key],x?predictActing(weights[key],x):null);
      }
      r.both=smooth(r.both,this.input==='auto'&&this.fused?this.predictBoth(this.fused):null);
    }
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
    this.features={face:null,voice:null};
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
    this.features.voice=null;
    this.result.weight=null;
    this.sounds=[];
    this.result.voice=this.result.both=this.result.display=null;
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
    this.features={face,voice};
    const previous=this.result.display??this.result.face;
    this.estimate(dt);
    const r=this.result;
    // Once fused, ramp back to the face on brief audio gaps. Pure face
    // playback stays identical to Face only until sound first arrives.
    r.display=(this.version==='v3'||this.version==='v4')&&this.input==='auto'&&(r.both!=null||r.display!=null)
      ? stableFusion(previous,r.face,r.voice,r.both,dt) : null;
    // A falling signal must not leave a stale elevated reading above both heads.
    if(this.version==='v4'&&r.both!=null)r.display=Math.min(r.display,Math.max(r.face,r.voice));
    if(r.both==null&&r.display===r.face)r.display=null;
    this.history.push({t,...this.result});
    while(t-this.history[0].t>5)this.history.shift();
    return true;
  }
  read(input,withTrend=true){
    const mode=r=>input==='auto'?(r.both!=null?'both':'face'):input;
    const value=r=>{
      const p=input==='auto'&&this.stable ? r.display??r[mode(r)] : r[mode(r)];
      return fictionalIndex(p,this.scale);
    };
    return {score:value(this.result),mode:mode(this.result),...this.result,
      trend:withTrend?this.history.map(p=>[this.time-p.t,value(p)]):null};
  }
}
if(typeof module!=='undefined')module.exports={SceneMeter,predictActing,fictionalIndex,bandFor,stableFusion};
