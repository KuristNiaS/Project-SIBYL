import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Tracker, frameBox} from '../web/tracker.mjs';

const box = x => ({x,y:0.2,w:0.16,h:0.25,points:[[x+0.08,0.3]]});

test('reordered detections keep their IDs and smooth small movements', () => {
  const tracker = new Tracker();
  const first = tracker.step([box(0.7),box(0.2)],0);
  assert.deepEqual(first.map(t=>t.id),[1,2]);
  const next = tracker.step([box(0.21),box(0.69)],0.1);
  assert.deepEqual(next.map(t=>t.id),[1,2]);
  assert.ok(next[0].x > 0.2 && next[0].x < 0.21);
  assert.ok(next[1].x > 0.69 && next[1].x < 0.7);
});

test('only visible tracks are drawn and a short dropout preserves ID', () => {
  const tracker = new Tracker();
  tracker.step([box(0.15)],0);
  assert.deepEqual(tracker.step([],0.1),[]);
  assert.equal(tracker.step([box(0.19)],0.3)[0].id,1);
  assert.equal(tracker.step([box(0.2)],1.2)[0].id,2);
});

test('a distant new face cannot inherit a missing target ID', () => {
  const tracker = new Tracker();
  tracker.step([box(0.1)],0);
  const next = tracker.step([box(0.68)],0.1);
  assert.deepEqual(next.map(t=>t.id),[2]);
  const both = tracker.step([box(0.67),box(0.12)],0.2);
  assert.deepEqual(both.map(t=>t.id),[1,2]);
});

test('one-to-one assignment when two detections are close', () => {
  const tracker = new Tracker();
  tracker.step([box(0.1)],0);
  const pair = tracker.step([box(0.18),box(0.105)],0.1);
  assert.equal(pair.length,2);
  assert.ok(pair[0].x < 0.11);
  assert.equal(pair[1].id,2);
});

test('padded boxes are clipped to the frame', () => {
  const rect = frameBox({x:-0.05, y:0, w:0.5, h:1});
  assert.equal(rect.x,0);
  assert.equal(rect.y,0);
  assert.equal(rect.h,1);
  assert.ok(rect.w > 0.45 && rect.w < 1);
});
