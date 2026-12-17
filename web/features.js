'use strict';

// Identical feature extraction for training (Node) and playback (browser).
// Points are in pixel coordinates. The two outer eye corners set the scale.
const actingFeatures=(()=>{
  const mesh=[33,263,13,14,61,291,159,145,386,374,105,334];
  const openFace=[36,45,62,66,48,54,37,41,44,46,19,24];
  function geometry(points){
    const d=(i,j)=>Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1]);
    const scale=d(0,1);
    if(!(scale>=12))return null;
    return [d(2,3),d(4,5),(d(6,7)+d(8,9))/2,(d(10,0)+d(11,1))/2].map(x=>x/scale);
  }
  function mean(a){return a.reduce((x,y)=>x+y,0)/a.length}
  function std(a){
    const m=mean(a);
    return Math.sqrt(mean(a.map(x=>(x-m)**2)));
  }
  function quantile(a,q){
    const sorted=[...a].sort((x,y)=>x-y);
    const k=(a.length-1)*q,i=Math.floor(k);
    return sorted[i]+(k-i)*(sorted[Math.ceil(k)]-sorted[i]);
  }
  function spread(a){return quantile(a,.9)-quantile(a,.1)}
  function movement(frames){
    if(frames.length<6||frames.at(-1).t-frames[0].t<.7)return null;
    // Only temporal variation is retained. No static proportions enter the model.
    const features=[];
    for(let j=0;j<4;j++){
      const values=frames.map(p=>p.v[j]);
      const steps=[];
      for(let i=1;i<values.length;i++){
        const dt=frames[i].t-frames[i-1].t;
        if(dt>0&&dt<.35)steps.push(Math.abs(values[i]-values[i-1])/dt);
      }
      if(!steps.length)return null;
      features.push(spread(values),std(values),mean(steps));
    }
    return features;
  }
  function audioFrame(samples,rate){
    // Block-average to roughly 8 kHz. One 50 ms block per observation.
    const step=Math.max(1,Math.round(rate/8000)),hz=rate/step;
    const n=Math.min(Math.floor(samples.length/step),Math.round(hz*.05));
    const x=new Float32Array(n);
    let total=0;
    for(let i=0,k=samples.length-n*step;i<n;i++){
      let v=0;
      for(let j=0;j<step;j++)v+=samples[k++];
      x[i]=v/step;
      total+=x[i];
    }
    let power=0,change=0,flips=0;
    for(let i=0;i<n;i++){
      x[i]-=total/n;
      power+=x[i]*x[i];
      if(i){
        change+=(x[i]-x[i-1])**2;
        flips+=Number(x[i]*x[i-1]<0);
      }
    }
    const db=10*Math.log10(1e-10+power/n);
    if(db< -60)return null;
    // Normalized autocorrelation. Keep the first near-best periodic peak.
    const start=Math.floor(hz/460),end=Math.ceil(hz/72);
    let best=0,lag=0,last=0,prev=0;
    for(let k=start;k<=end;k++){
      let xy=0,xx=0,yy=0;
      for(let i=k;i<n;i++){
        xy+=x[i]*x[i-k];xx+=x[i]**2;yy+=x[i-k]**2;
      }
      const r=xy/Math.sqrt(xx*yy+1e-20);
      if(last>=r&&last>prev&&last>best+.045){best=last;lag=k-1}
      prev=last;last=r;
    }
    return [db,flips*hz/n,Math.sqrt(change/power)*hz,best,best>.52?12*Math.log2(hz/lag):null];
  }
  function voice(frames){
    if(frames.length<5)return null;
    const floor=quantile(frames.map(f=>f.v[0]),.9)-25;
    const active=frames.filter(f=>f.v[0]>floor);
    const pitches=active.map(f=>f.v[4]).filter(x=>x!==null);
    if(active.length<5||pitches.length<3)return null;
    const cols=[0,1,2,3].map(i=>active.map(f=>f.v[i]));
    // Use changes in pitch and level, never absolute pitch or recording gain.
    return [spread(cols[0]),std(cols[0]),...cols.slice(1).flatMap(a=>[mean(a),std(a)]),
      pitches.length/active.length,spread(pitches),std(pitches)];
  }
  return {geometry,mesh,openFace,audioFrame,movement,voice};
})();
if(typeof module!=='undefined')module.exports=actingFeatures;
