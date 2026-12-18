const test=require('node:test');
const assert=require('node:assert/strict');
const {SceneMeter,fictionalIndex,bandFor,predictActing}=require('../web/scene.js');
const {geometry,movement,audioFrame,voice}=require('../web/features.js');
const weights=require('../web/acting-model.js');
const {HudSpring,MotionLead}=require('../web/follow.js');

test('display prediction is bounded and stops after a gap or cut',()=>{
  const lead=new MotionLead();
  lead.update(0,[20,30,90,90]);
  const point=[65,29.9,110,105];
  lead.update(.12,point);
  assert.deepEqual(lead.at(.24),[77,29.9,110,105]);
  assert.deepEqual(lead.at(.45),point);
  lead.update(.6,[91,40]);
  assert.deepEqual(lead.at(.68),[91,40]);
  lead.update(.7,[351,40]);
  assert.deepEqual(lead.at(.79),[351,40]);
});

test('fictional display uses one decimal and exact boundaries',()=>{
  assert.equal(fictionalIndex(1),0);
  assert.equal(fictionalIndex(3.25),32);
  assert.equal(fictionalIndex(3.65),60);
  assert.equal(fictionalIndex(3.95),100);
  assert.equal(fictionalIndex(4.55),300);
  assert.equal(fictionalIndex(3.25,'original'),100);
  assert.equal(fictionalIndex(4.25,'original'),300);
  assert.equal(fictionalIndex(null),null);
  assert.equal(fictionalIndex(NaN),null);
  assert.equal(fictionalIndex(5),450);
  assert.deepEqual([null,99.9,100,299.9,300].map(bandFor),
    ['Scanning','Below limit','Elevated','Elevated','Critical']);
});

test('everyday scale preserves rating order and replays the same window without recalculating features',()=>{
  let previous=0;
  for(let i=0;i<=4000;i++){
    const value=fictionalIndex(1+i/1000);
    assert.ok(value>=previous&&value<=450);
    previous=value;
  }
  const m=new SceneMeter();
  m.time=4;
  m.result={face:3.4,voice:3.5,both:3.65};
  m.history=[{t:3,face:3.25},{t:4,...m.result}];
  assert.equal(m.read('auto').score,60);
  assert.deepEqual(m.read('auto').trend,[[1,32],[0,60]]);
  m.scale='original';
  assert.equal(m.read('auto').score,180);
  assert.deepEqual(m.read('auto').trend,[[1,100],[0,180]]);
  assert.equal(m.read('auto').both,3.65);
  m.reset();
  assert.equal(m.read('auto').score,null);
  assert.equal(m.scale,'original');
});

test('face geometry is translation and scale invariant and ignores still proportions',()=>{
  const p=[[0,0],[100,0],[50,20],[50,24],[22,10],[76,10],[12,7],[12,14],[80,8],[80,14],[8,-15],[90,-16]];
  assert.deepEqual(geometry(p),geometry(p.map(([x,y])=>[2*x+100,2*y+5])));
  const still=v=>movement(Array.from({length:12},(_,i)=>({t:i*.1,v})));
  assert.deepEqual(still([1,2,3,4]),still([5,6,7,8]));
});

test('steady face stays below 100 with silence or modest audio variation on the everyday scale',()=>{
  for(const version of ['v3','v4'])for(const voiced of [false,true]){
    const meter=new SceneMeter(version);
    for(let i=0;i<40;i++){
      meter.face(i/10,1,[.015,.35,.07,.19]);
      meter.push(i/10,voiced?[-35+i%5,750,2200,.85,90+i%3]:null);
    }
    const reading=meter.read('auto');
    assert.equal(reading.mode,voiced?'both':'face');
    assert.ok(Number.isFinite(reading.score)&&reading.score<100);
    if(voiced){
      meter.scale='original';
      assert.equal(meter.read('auto').score,fictionalIndex(reading.display??reading.both,'original'));
      if(version==='v3')assert.ok(meter.read('auto').score>=100);
    }
  }
});

test('silence and insufficient windows cannot produce voice intensity',()=>{
  assert.equal(audioFrame(new Float32Array(4096),48000),null);
  assert.equal(voice([]),null);
  const tone=Float32Array.from({length:4096},(_,i)=>.1*Math.sin(i*2*Math.PI*200/48000));
  assert.ok(Math.abs(audioFrame(tone,48000)[4]-12*Math.log2(200))<.2);
});

test('regression uses square root, standardization, clamping and training intercept',()=>{
  for(const m of Object.values(weights)){
    const x=m.center.map(v=>v*v);
    assert.ok(Math.abs(predictActing(m,x)-m.bias)<1e-6);
  }
  assert.equal(weights.both.weights.length,23);
});

test('fusion, silence, switching faces and moving backwards reset the relevant state',()=>{
  const meter=new SceneMeter();
  for(let i=0;i<40;i++){
    meter.face(i*.1,1,[.01*(i%3),.4,.06,.1]);
    meter.push(i*.1,[-24+i%5,780,2211,.88,90+i%7]);
  }
  assert.equal(meter.read('auto').mode,'both');
  assert.ok(Number.isFinite(meter.read('auto').score));
  assert.ok(meter.faces.length<=33);
  meter.silence();
  assert.equal(meter.read('auto').mode,'face');
  assert.equal(meter.read('voice').score,null);
  meter.face(4,2,[.1,.4,.06,.1]);
  assert.equal(meter.read('auto').score,null);
  meter.push(.1,null);
  assert.equal(meter.faces.length,0);
});

test('display spring accelerates, brakes and settles consistently across frame rates',()=>{
  const simulate=fps=>{
    const s=new HudSpring([0]);
    s.target=[100];
    const steps=[];
    for(let i=0;i<fps/2;i++){
      s.step(1/fps);
      steps.push(s.position[0]);
    }
    assert.ok(steps.every((v,i)=>v<=100&&(!i||v>=steps[i-1])));
    assert.equal(steps.at(-1),100);
    return steps;
  };
  const a=simulate(60),b=simulate(120);
  assert.ok(a[1]-a[0]>a[0]);
  assert.ok(Math.abs(a[5]-b[11])<1e-6);
});
