'use strict';
const fs=require('node:fs'),path=require('node:path');
const {actingSequence}=require('../../web/sequence.js');
const {movement,voice}=require('../../web/features.js');
const {createTrialPredictor}=require('./heads.js');
const raw=path.join(__dirname,'../raw');
const cache=path.join(raw,'abc');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const clips=read(path.join(raw,'speech-v4.json'));
const predict=['A','B','C'].map(name=>createTrialPredictor(read(path.join(cache,'full-'+name+'.json'))));
const all=read(path.join(cache,'windows.json'));
const outputs=predict.map(fn=>all.map(w=>{
  const x=fn(w,w.summary.slice(0,12),w.summary.slice(12));
  return [x.face,x.voice,x.both];
}));
fs.writeFileSync(path.join(cache,'js-check.json'),JSON.stringify(outputs));
const out=fs.openSync(path.join(cache,'prefixes.f32'),'w');
let n=0;
for(const key of Object.keys(clips).sort()){
  const [,,faceStats,voiceStats,faces,sounds,end]=clips[key];
  if(!faceStats||!voiceStats)continue;
  for(let k=16;k>=0;k--){
    const t=end-k*.2;
    const f=faces.filter(p=>p.t<=t+1e-8),s=sounds.filter(p=>p.t<=t+1e-8);
    const a=t-f.at(-1)?.t<=.55&&movement(f),b=t-s.at(-1)?.t<=.65&&voice(s);
    if(!a||!b)continue;
    const seq=actingSequence(f,s,t);
    const row=new Float32Array([n,k,...seq.face.flat(),...seq.voice.flat(),...a,...b]);
    if(row.length!==393||!row.every(Number.isFinite))throw Error(key);
    fs.writeSync(out,Buffer.from(row.buffer));
  }
  n++;
}
fs.closeSync(out);
if(n!==1437)throw Error('Speech count mismatch');
console.log(n,'speech clips checked');
