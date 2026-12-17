const test=require('node:test');
const assert=require('node:assert/strict');
const {Announcer,cueName}=require('../web/announcer.js');

function setup(){
  const played=[],levels=[];
  const context={
    currentTime:0,state:'running',
    createGain:()=>({gain:{},connect(){},disconnect(){}}),
    createBufferSource:()=>({
      connect(){},disconnect(){},
      start(){played.push([context.currentTime,this.buffer.key])},
      stop(){this.stopped=true}
    })
  };
  const program={gain:{cancelScheduledValues(){},setTargetAtTime(x){levels.push(x)}}};
  const clips=Object.fromEntries(['under','update','over'].map(key=>[key,{duration:2.5,key}]));
  const voice=new Announcer(context,{},program,clips,10,.75);
  const tick=(time,id=1,score=40,remaining=Infinity)=>{
    context.currentTime=time;
    voice.tick(id,score,remaining);
  };
  return {voice,tick,played,levels};
}

test('Japanese cues match the three display bands and ignore missing values',()=>{
  assert.deepEqual([null,NaN,0,99.9,100,299.9,300,450].map(cueName),
    [null,null,'under','under','update','update','over','over']);
});

test('stable reading, minimum start interval and adjustable repeats',()=>{
  const {voice,tick,played,levels}=setup();
  tick(0);tick(.7);tick(.8);
  assert.deepEqual(played,[[.8,'under']]);
  assert.deepEqual(levels,[.32]);
  voice.current.onended();
  assert.equal(levels.at(-1),1);
  tick(4,1,150);tick(10.7,1,180);tick(10.8,1,110);
  voice.current.onended();
  voice.interval=5;
  tick(15.7,1,160);tick(15.8,1,160);
  assert.deepEqual(played,[[.8,'under'],[10.8,'update'],[15.8,'update']]);
});

test('a different or missing face stops speech without bypassing the cooldown',()=>{
  const {voice,tick,played}=setup();
  tick(0);tick(1);
  const first=voice.current;
  tick(1.2,2,340);
  assert.ok(first.stopped&&!voice.current);
  tick(3,2,340);tick(11,2,340);
  assert.deepEqual(played,[[1,'under'],[11,'over']]);
  tick(11.2,null,340);
  assert.equal(voice.current,null);
  tick(21,2,340);tick(21.5,2,45);tick(22,2,340);
  tick(23,2,null);
  assert.equal(played.length,2);
});

test('no overlap, no clipped ending, pause and mute stop pending speech',()=>{
  const {voice,tick,played}=setup();
  tick(0);tick(1,1,50,2);
  assert.equal(played.length,0);
  tick(2);tick(14);
  assert.equal(played.length,1);
  voice.stop();
  tick(15);
  assert.equal(played.length,1);
  voice.output.gain.value=0;
  tick(16);
  assert.equal(played.length,1);
  voice.close();
});
