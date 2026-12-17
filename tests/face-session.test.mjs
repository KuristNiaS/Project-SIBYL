import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AnalysisBudget, chooseFace, project, viewport} from '../web/face-session.mjs';

test('analysis scales down on sustained load and restores resolution cautiously',()=>{
  const b=new AnalysisBudget();
  for(let i=0;i<3;i++)b.observe(95,8);
  assert.equal(b.side(480),480);
  for(let i=0;i<5;i++)b.observe(95,8);
  assert.equal(b.side(480),320);
  assert.equal(b.side(384),320);
  for(let i=0;i<23;i++)b.observe(12,8);
  assert.equal(b.side(480),320);
  b.observe(12,8);
  assert.equal(b.side(480),400);
  for(let i=0;i<24;i++)b.observe(12,8);
  assert.equal(b.side(480),480);
});

const a = {id:1,x:.25,y:.1,w:.2,h:.25,points:[[.35,.2]]};
const b = {id:2,x:.65,y:.15,w:.25,h:.3,points:[[.75,.25]]};

test('initial selection prefers the largest face and keeps it while visible',()=>{
  assert.equal(chooseFace([a,b],null,null),b);
  assert.equal(chooseFace([a,b],null,1),a);
  assert.equal(chooseFace([b],null,1),b);
});
test('a pin never falls back to another visible ID',()=>{
  assert.equal(chooseFace([a,b],1,2),a);
  assert.equal(chooseFace([b],1,2),undefined);
  assert.equal(chooseFace([],null,null),null);
});
test('16:9 video uses the entire overlay',()=>{
  assert.deepEqual(viewport(768,432),{x:0,y:0,w:1,h:1});
  assert.deepEqual(project(a,viewport(1920,1080)).points,a.points);
});
test('portrait input remains centered and preserves vertical coordinates',()=>{
  const view=viewport(540,960);
  assert.equal(view.w,81/256);
  const face=project(a,view);
  assert.equal(face.points[0][1],.2);
  assert.equal(face.points[0][0],(1-view.w)/2 + .35*view.w);
  assert.ok(face.rect.x>view.x);
  assert.equal(face.sourceRect.x,project(a,viewport(1280,720)).rect.x);
});
test('ultrawide input is letterboxed without clipping either side',()=>{
  const face=project(a,viewport(2560,720));
  assert.equal(face.x,a.x);
  assert.equal(face.y,.3);
  assert.equal(face.h,.125);
});
