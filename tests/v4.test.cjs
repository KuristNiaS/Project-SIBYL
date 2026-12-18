'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SceneMeter,fictionalIndex}=require('../web/scene.js');
const {createActingGRU}=require('../web/gru.js');
const model=require('../web/acting-v4.js');

test('each V4 head is independent, the gate remains bounded, missing heads are never invented',()=>{
  const predict=createActingGRU(model);
  const seq={face:Array.from({length:16},()=>Array(13).fill(.1)),
    voice:Array.from({length:16},()=>Array(10).fill(.2))};
  const face=Array(12).fill(.02),voice=Array(11).fill(4);
  const p=predict(seq,face,voice);
  assert.ok(p.weight>=.15&&p.weight<=.85);
  assert.ok(p.both>=Math.min(p.face,p.voice)&&p.both<=Math.max(p.face,p.voice));
  assert.deepEqual(predict({face:seq.face},face,null),{face:p.face,voice:null,both:null,weight:null});
  assert.deepEqual(predict({voice:seq.voice},null,voice),{voice:p.voice,face:null,both:null,weight:null});
  assert.deepEqual(predict(seq,face,voice),p);
  assert.equal(model.params.flat().length,2914);
});

test('V4 cannot cross the upper single reading after smoothing or switching inputs',()=>{
  const meter=new SceneMeter();
  assert.equal(meter.version,'v4');
  let seen=0;
  for(let i=0;i<90;i++){
    meter.face(i/10,7,[.015+i%4*.01,.35,.07,.19]);
    meter.push(i/10,i>=42&&i<55?null:[-41+i%9,700,2300,.85,91+i%5]);
    const {score,face,voice,both}=meter.read('auto');
    if(both==null)continue;
    seen++;
    assert.ok(both<=Math.max(face,voice)+1e-9&&both>=Math.min(face,voice)-1e-9);
    assert.ok(score<=fictionalIndex(Math.max(face,voice)));
    if(i===30||i===62){
      const single=i===30?'face':'voice';
      const before=meter.read(single).score;
      meter.setVersion('v4',single);
      assert.equal(meter.read(single).score,before);
      meter.setVersion('v4','auto');
      assert.equal(meter.read('auto').score,before);
    }
  }
  assert.ok(seen>55);
  meter.setVersion('v3');
  meter.setVersion('v4');
  assert.ok(Number.isFinite(meter.read('auto').both));
  meter.silence();
  assert.equal(meter.read('auto').mode,'face');
  assert.equal(meter.read('voice').score,null);
  meter.face(9,8,[0,0,0,0]);
  assert.equal(meter.read('auto').score,null);
});
