'use strict';
const {createActingGRU}=require('../web/gru.js');
const [model,windows]=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const predict=createActingGRU(model);
process.stdout.write(JSON.stringify(windows.map(w=>{
  const p=predict(w,w.summary.slice(0,12),w.summary.slice(12));
  return [p.face,p.voice,p.both,p.weight];
})));
