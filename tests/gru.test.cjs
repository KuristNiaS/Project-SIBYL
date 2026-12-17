'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {actingSequence}=require('../web/sequence.js');
const features=require('../web/features.js');
const {SceneMeter}=require('../web/scene.js');
const model=require('../web/acting-v3.js');
const predict=require('../web/gru.js').createActingGRU(model);

const opening=Array.from({length:25},(_,i)=>({t:i/8,v:[.01+i*.005,.39+i*.002,.08-i*.001,.16+i*.001]}));
const closing=opening.map((p,i)=>({t:p.t,v:opening[24-i].v}));
const sound=Array.from({length:30},(_,i)=>({t:i/10,v:[-32+8*Math.sin(i),540+i*10,1950-i*3,.8,90+5*Math.cos(i/5)]}));
const summary=points=>[...features.movement(points),...features.voice(sound)];

test('direction survives temporal encoding even when V2 descriptors coincide',()=>{
  const a=summary(opening),b=summary(closing);
  assert.ok(a.every((x,i)=>Math.abs(x-b[i])<1e-10));
  const f=actingSequence(opening,sound,3),r=actingSequence(closing,sound,3);
  assert.ok(f.face[5][4]>0&&r.face[5][4]<0);
  assert.deepEqual(f.voice,r.voice);
  const first=predict(f,a),second=predict(r,b);
  assert.ok(Math.abs(first-second)>.001);
  assert.equal(first,predict(f,a),'a different sequence cannot contaminate the next call');
});

test('window is causal, positions silence explicitly and ignores constant level and pitch offsets',()=>{
  const seq=actingSequence(opening,sound,3);
  const outliers=[{t:-1,v:[0,0,0,0,0]},{t:4,v:[100,100,100,100,100]}];
  assert.deepEqual(actingSequence([...opening,...outliers],[...sound,...outliers],3),seq);
  const shifted=actingSequence(opening,sound.map(({t,v})=>({t,v:v.map((x,i)=>i===0||i===4?x+10:x)})),3);
  assert.ok(seq.voice.flat().every((v,i)=>Math.abs(v-shifted.voice.flat()[i])<1e-10));
  const partial=actingSequence([],sound.slice(-4),3);
  assert.ok(partial.face.flat().every(v=>v===0));
  assert.ok(partial.voice[0].every(v=>v===0));
  assert.equal(partial.voice.at(-1)[9],1);
  assert.ok(partial.voice.flat().every(Number.isFinite));
});

test('V3 is bounded, supports switching and never uses stale audio or a previous track',()=>{
  assert.ok(model.params.flat().length<20000);
  const meter=new SceneMeter();
  assert.equal(meter.version,'v3');
  for(let i=0;i<30;i++){
    meter.face(i/10,7,opening[Math.floor(.8*i)].v);
    meter.push(i/10,sound[i].v);
  }
  assert.equal(meter.read('auto').mode,'both');
  const expected=predict(actingSequence(meter.faces,meter.sounds,meter.time),meter.fused);
  assert.ok(expected>=1&&expected<=5);
  meter.setVersion('v2');
  meter.setVersion('v3','face');
  assert.equal(meter.result.both,null);
  meter.setVersion('v3','auto');
  assert.equal(meter.result.both,expected);
  meter.silence();
  assert.equal(meter.read('auto').mode,'face');
  meter.face(3,8,opening[0].v);
  assert.equal(meter.read('auto').score,null);
  assert.equal(meter.sounds.length,0);
});
