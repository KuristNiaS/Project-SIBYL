'use strict';
const {actingSequence}=require('../web/sequence.js');
const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(rows.map(([,,face,voice,points,sound,t])=>
  ({...actingSequence(points,sound,t),summary:face.concat(voice)}))));
