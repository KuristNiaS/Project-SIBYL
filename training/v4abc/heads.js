'use strict';
// Research only. The deployed A path is the actual production predictor.
function createTrialPredictor(model){
  const lib=typeof module==='undefined'?{createActingBranches,createActingGRU}:require('../../web/gru.js');
  if(!model.variant)return lib.createActingGRU(model);
  if(!['B','C'].includes(model.variant))throw Error('Invalid experimental head');
  const {hidden:h,steps,scale,params:p}=model;
  const {faceNet,voiceNet,normalize}=lib.createActingBranches(model);
  const z=new Float64Array(4*h+23),h1=new Float64Array(64),h2=new Float64Array(32);
  const clamp=x=>Math.min(5,Math.max(1,x));
  function branch(states,stats,start,offset,j){
    for(let i=0;i<h;i++){
      z[start+i]=states[(steps-1)*h+i];
      let sum=0;
      for(let k=i;k<states.length;k+=h)sum+=states[k];
      z[start+h+i]=sum/steps;
    }
    for(let i=0;i<stats.length;i++)
      z[start+2*h+i]=normalize(Math.sqrt(stats[i]),scale[2],offset+i);
    const n=2*h+stats.length;
    let rating=p[j+1][0],logit=p[j+1][1]??0;
    for(let i=0;i<n;i++){
      rating+=p[j][i]*z[start+i];
      if(model.variant==='C')logit+=p[j][n+i]*z[start+i];
    }
    return {rating:clamp(rating),logit};
  }
  function relu(x,w,b,out){
    for(let i=0,j=0;i<b.length;i++){
      let a=b[i];
      for(let k=0;k<x.length;k++)a+=x[k]*w[j++];
      out[i]=Math.max(0,a);
    }
  }
  return (seq,face,voice)=>{
    const a=face&&branch(faceNet(seq.face),face,0,0,6);
    const b=voice&&branch(voiceNet(seq.voice),voice,2*h+12,12,8);
    if(!a||!b)return {face:a?.rating??null,voice:b?.rating??null,both:null,weight:null};
    relu(z,p[10],p[11],h1);
    relu(h1,p[12],p[13],h2);
    let y=p[15][0];
    for(let i=0;i<h2.length;i++)y+=p[14][i]*h2[i];
    const weight=model.variant==='B'?null:.15+.70/(1+Math.exp(b.logit-a.logit-y));
    return {face:a.rating,voice:b.rating,weight,
      both:weight==null?clamp(y):weight*a.rating+(1-weight)*b.rating};
  };
}
if(typeof module!=='undefined')module.exports={createTrialPredictor};
