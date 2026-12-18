'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {actingSequence}=require('../web/sequence.js');
const features=require('../web/features.js');
const {SceneMeter,fictionalIndex,stableFusion}=require('../web/scene.js');
const model=require('../web/acting-v3.js');
const predict=require('../web/gru.js').createActingGRU(model);

const opening=Array.from({length:25},(_,i)=>({t:i/8,v:[.01+i*.005,.39+i*.002,.08-i*.001,.16+i*.001]}));
const closing=opening.map((p,i)=>({t:p.t,v:opening[24-i].v}));
const sound=Array.from({length:30},(_,i)=>({t:i/10,v:[-32+8*Math.sin(i),540+i*10,1950-i*3,.8,90+5*Math.cos(i/5)]}));
const summary=points=>[...features.movement(points),...features.voice(sound)];

test('V3 display suppresses unsupported spikes but allows sustained high readings',()=>{
  let level=3.615;
  for(let i=0;i<40;i++){
    const next=stableFusion(level,3.615,3.601,4.199,.1);
    assert.ok(Math.abs(next-level)<=.030001);
    level=next;
  }
  assert.ok(fictionalIndex(level)>57&&fictionalIndex(level)<80);
  for(let i=0;i<40;i++)level=stableFusion(level,4.6,4.5,4.7,.1);
  assert.ok(fictionalIndex(level)>300);
  assert.ok(stableFusion(level,3.4,null,null,.6)>=level-.06);
  assert.equal(stableFusion(level,null,3.5,null,.1),null);
});

test('switching into V3 starts from each single reading and preserves raw model output',()=>{
  for(const input of ['voice','face']){
    const meter=new SceneMeter('v3',input);
    let calls=0;
    meter.predictBoth=()=>{calls++;return 4.85};
    for(let i=0;i<20;i++){
      meter.face(i/10,7,opening[i].v);
      meter.push(i/10,sound[i].v);
    }
    assert.equal(calls,0);
    const single=meter.read(input).score;
    meter.setVersion('v3','auto');
    assert.equal(meter.read('auto').score,single);
    meter.face(2,7,opening[20].v);
    meter.push(2,sound[20].v);
    const stable=meter.read('auto');
    assert.ok(Math.abs(stable.score-single)<=10.1);
    assert.equal(stable.both,4.85);
    meter.setVersion('v3','auto',false);
    assert.equal(meter.read('auto').score,fictionalIndex(4.85));
    meter.setVersion('v3','auto',true);
    assert.deepEqual(meter.read('auto'),stable);
    assert.equal(calls,2);
    meter.silence();
    assert.equal(meter.read('auto').score,meter.read('face').score);
    meter.face(2.1,8,opening[0].v);
    assert.equal(meter.read('auto').score,null);
  }
});

test('V3 ramps when the audio window becomes valid, expires and returns',()=>{
  const meter=new SceneMeter('v3');
  meter.predictBoth=()=>5;
  const modes=[];
  let previous=null;
  for(let i=0;i<40;i++){
    const t=i/10;
    meter.face(t,5,[.015,.35,.07,.19]);
    meter.push(t,(i>=10&&i<20)||i>=30?sound[i%30].v:null);
    const {mode,score}=meter.read('auto');
    if(score==null)continue;
    if(modes.at(-1)!==mode)modes.push(mode);
    if(previous!=null)assert.ok(Math.abs(score-previous)<=10.1);
    previous=score;
  }
  assert.deepEqual(modes,['face','both','face','both']);
  meter.push(12,null);
  assert.equal(meter.read('auto').score,null);
});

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
  const meter=new SceneMeter('v3');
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
