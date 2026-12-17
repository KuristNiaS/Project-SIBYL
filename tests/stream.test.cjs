const {test}=require('node:test');
const assert=require('node:assert/strict');
const {StreamPipeline}=require('../web/stream.js');
function send(p,time,value=0) {
  return p.push({time,now:time*1000,pixels:Uint8Array.of(value,value,value,255)});
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('measurements only use the present and past frames',()=>{
  const p=new StreamPipeline();
  assert.equal(send(p,0).change,null);
  assert.equal(send(p,.04,255).change,100);
  assert.equal(send(p,.04).light,100);
  assert.equal(p.count,2);
  assert.equal(send(p,.08,255).change,0);
  for(let i=3;i<600;i++)send(p,i*.04);
  assert.ok(p.samples.length<=76);
  assert.equal(send(p,0,255).change,null);
  assert.equal(p.count,1);
  p.reset();
});
test('a blocked analyzer coalesces work and rejects stale data',async()=>{
  const jobs=[];
  const p=new StreamPipeline((batch,signal)=>new Promise(resolve=>jobs.push({batch,signal,resolve})));
  for(let i=0;i<=30;i++)send(p,i/10);
  assert.equal(jobs.length,1);
  assert.equal(p.count,31);
  assert.ok(p.skipped>0);
  assert.equal(jobs[0].batch.at(-1).time,.1);
  jobs[0].resolve({average:42});await flush();
  assert.equal(p.expired,1);
  assert.equal(p.currentSummary,null);
  assert.equal(jobs[1].batch.at(-1).time,2.6);
  jobs[1].resolve({average:10});await flush();
  assert.equal(p.currentSummary.average,10);
  send(p,3.1);
  p.reset();assert.equal(jobs[2].signal.aborted,true);
  send(p,0);send(p,.1);
  jobs[2].resolve({average:99});await flush();
  assert.equal(p.currentSummary,null);
  jobs[3].resolve({average:1});await flush();
  assert.equal(p.currentSummary.average,1);
});
test('failures allow subsequent work and do not interrupt frame ingestion',async()=>{
  let calls=0;
  const p=new StreamPipeline(async()=>{if(++calls===1)throw Error('unavailable');return {average:3}});
  send(p,0);send(p,.1);await flush();assert.equal(p.failed,true);
  send(p,.7);await flush();assert.equal(p.currentSummary.average,3);
  assert.equal(p.failed,false);
});
