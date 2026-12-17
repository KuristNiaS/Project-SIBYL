'use strict';

// Convert irregular, time-stamped observations to 16 causal 200 ms intervals.
// Only motion relative to this window, pitch changes and relative levels survive.
function actingSequence(faces,sounds,end){
  const steps=16,dt=.2,start=end-steps*dt;
  const slot=t=>Math.max(0,Math.min(steps-1,Math.ceil((t-start)/dt-1e-7)-1));
  const within=p=>p.t>=start-1e-7&&p.t<=end+1e-7;
  const face=Array.from({length:steps},()=>Array(13).fill(0));
  const voice=Array.from({length:steps},()=>Array(10).fill(0));
  const visible=faces.filter(within), audible=sounds.filter(within);
  const mean=(rows,j)=>rows.reduce((s,p)=>s+p.v[j],0)/Math.max(1,rows.length);
  const center=[0,1,2,3].map(j=>mean(visible,j));
  let prev=null;
  for(const p of visible){
    const row=face[slot(p.t)];
    const delta=prev?p.t-prev.t:0;
    for(let j=0;j<4;j++){
      const speed=delta>.01&&delta<=.35?(p.v[j]-prev.v[j])/delta:0;
      row[j]+=p.v[j]-center[j];
      row[4+j]+=speed;
      row[8+j]+=Math.abs(speed);
    }
    row[12]++;
    prev=p;
  }
  for(const row of face){
    if(!row[12])continue;
    for(let j=0;j<12;j++)row[j]/=row[12];
    row[12]=1;
  }
  const level=mean(audible,0),pitch=mean(audible.filter(p=>p.v[4]!=null),4);
  prev=null;
  for(const p of audible){
    const row=voice[slot(p.t)];
    const [db,zcr,flux,period,f0]=p.v;
    const near=prev&&p.t-prev.t<=.22;
    row[0]+=db-level;
    row[1]+=Math.log1p(zcr);
    row[2]+=Math.log1p(flux);
    row[3]+=period;
    if(f0!=null){
      row[4]+=f0-pitch;
      row[5]++;
      if(near&&prev.v[4]!=null)row[6]+=f0-prev.v[4];
    }
    if(near){
      row[7]+=db-prev.v[0];
      row[8]+=Math.abs(db-prev.v[0]);
    }
    row[9]++;
    prev=p;
  }
  for(const row of voice){
    if(!row[9])continue;
    for(let j=0;j<9;j++)row[j]/=row[9];
    row[9]=1;
  }
  return {face,voice};
}
if(typeof module!=='undefined')module.exports={actingSequence};
