'use strict';
const {createActingGRU}=require('../web/gru.js');
const [model,windows]=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const predict=createActingGRU(model);
process.stdout.write(JSON.stringify(windows.map(w=>predict(w,w.summary))));
