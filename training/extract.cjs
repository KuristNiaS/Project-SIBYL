'use strict';
// Each line represents one acted utterance. V3 also needs the timed descriptors.
const {createInterface}=require('node:readline');
const features=require('../web/features.js');
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
console.log(JSON.stringify(features.openFace));
lines.on('line',line=>{
  const {face,pcm,rate}=JSON.parse(line);
  const raw=Buffer.from(pcm,'base64');
  const audio=new Float32Array(raw.length/2);
  for(let i=0;i<audio.length;i++)audio[i]=raw.readInt16LE(2*i)/32768;
  const frames=[];
  const start=Math.max(0,audio.length/rate-3.2);
  for(let i=Math.round(.1*rate);i<=audio.length;i+=Math.round(.1*rate)){
    if(i/rate<start)continue;
    const v=features.audioFrame(audio.subarray(i-Math.round(rate*.08),i),rate);
    if(v)frames.push({t:i/rate,v});
  }
  const points=face.filter(([t])=>t>=start).map(([t,p])=>({t,v:features.geometry(p)})).filter(f=>f.v);
  const result=[features.movement(points),features.voice(frames)];
  if(process.argv.includes('--sequences'))result.push(points,frames,audio.length/rate);
  console.log(JSON.stringify(result));
});
