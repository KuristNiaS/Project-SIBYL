const test=require('node:test');
const assert=require('node:assert/strict');
const {predictMLP}=require('../web/mlp.js');
const model=require('../web/acting-v2.js');
const ridge=require('../web/acting-model.js');
const {SceneMeter,predictActing}=require('../web/scene.js');

test('V2 contains only the 23 → 32 → 16 → 1 network and feature scaling',()=>{
  assert.equal(model.center.length,23);
  assert.equal(model.scale.length,23);
  assert.ok(model.scale.every(n=>n>0));
  assert.deepEqual(model.layers.map(l=>[l.w.length,l.b.length]),[[736,32],[512,16],[16,1]]);
  assert.ok(model.layers.every(l=>[...l.w,...l.b].every(Number.isFinite)));
});

test('optimized MLP matches an independent dense forward pass across successive calls',()=>{
  for(const multiplier of [1,0,10,.5,1]){
    const x=model.center.map((c,i)=>(c*multiplier+i*.001)**2);
    let input=x.map((a,i)=>Math.max(-3,Math.min(3,(Math.sqrt(a)-model.center[i])/model.scale[i])));
    for(const layer of model.layers){
      input=layer.b.map((b,i)=>{
        const start=i*input.length;
        const sum=input.reduce((a,v,j)=>a+v*layer.w[start+j],b);
        return layer.b.length===1?Math.max(1,Math.min(5,sum)):Math.max(0,sum);
      });
    }
    assert.ok(Math.abs(predictMLP(model,x)-input[0])<1e-10);
  }
});

test('switching between V1 and V2 keeps the window and clears stale predictions',()=>{
  const meter=new SceneMeter('v2');
  assert.equal(meter.version,'v2');
  for(let i=0;i<32;i++){
    meter.face(i/10,3,[.03*(i%3),.4,.05,.09]);
    meter.push(i/10,[-26+i%4,790,2030,.83,90+i%5]);
  }
  assert.equal(meter.fused.length,23);
  const x=meter.fused;
  const single=meter.read('face').score;
  meter.setVersion('v1');
  assert.equal(meter.read('auto').both,predictActing(ridge.both,x));
  assert.equal(meter.read('auto').trend.length,0);
  meter.setVersion('v2');
  assert.equal(meter.read('auto').both,predictMLP(model,x));
  assert.equal(meter.read('face').score,single);
  assert.equal(meter.read('auto',false).trend,null);
  meter.silence();
  meter.setVersion('v1');
  assert.equal(meter.read('auto').score,single);
  assert.equal(meter.read('voice').score,null);
  meter.face(3.2,4,[.04,.4,.05,.09]);
  meter.setVersion('v2');
  assert.equal(meter.read('auto').score,null);
});
