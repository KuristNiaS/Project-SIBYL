'use strict';
const {fictionalIndex}=require('../web/scene.js');
const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const report={};
for(const scale of ['original','everyday']){
  report[scale]=rows.map(row=>row.map(value=>fictionalIndex(value,scale)));
}
process.stdout.write(JSON.stringify(report));
