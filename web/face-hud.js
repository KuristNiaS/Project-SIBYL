'use strict';
const trackId = id => String(id).padStart(4,'0');
let focusStart = 0, shownTrack = null;
let dialSide=1;
// Reuse the angled dossier. Local matches are for preview only.
const simPaper=document.getElementById('dossier').cloneNode(true);
simPaper.removeAttribute('transform');
simPaper.querySelector('#name').textContent='—';
simPaper.querySelector('#code').textContent='—';
for(const text of simPaper.querySelectorAll('text')){
  if(text.textContent==='INSPECTOR')text.textContent='SIM';
}
const paperCode=simPaper.querySelector('#code'),paperName=simPaper.querySelector('#name');
function shortName(person){
  const chars=Array.from(person?.name||'');
  return chars.slice(0,8).join('')+(chars.length>8?'…':'');
}
for(const node of [simPaper,...simPaper.querySelectorAll('[id]')])node.removeAttribute('id');
document.getElementById('simRecord').appendChild(simPaper);

// Keep the same SVG elements while the set of tracks is stable.
const trackNodes=new Map();
function boxNode(key,type,attrs){
  let node=trackNodes.get(key);
  if(!node||node.parentNode!==el('boxes')){
    node=svgNode('boxes',type,attrs);
    trackNodes.set(key,node);
  }else{
    for(const [k,v] of Object.entries(attrs)){
      if(node.getAttribute(k)!==String(v))node.setAttribute(k,v);
    }
  }
  return node;
}

function paintFaces(session) {
  const sim=simMode();
  if(sim)(exportJob?.scene||simulation).observe(session);
  const main = session.primary;
  hudFollow.begin(session);
  attr('scanPanel','display',sim?'none':'inline');
  attr('simRecord','display',sim&&main&&!monitoring?'inline':'none');
  const person=main&&!exportJob ? session.identities.get(main.id)?.person : null;
  const code=person?'P-'+trackId(person.id):main?'TRK-'+trackId(main.id):'—';
  const alias=shortName(person);
  attr('simRecord','opacity',person?'.86':'.32');
  if(paperName.textContent!==(alias||'—'))paperName.textContent=alias||'—';
  if(paperCode.textContent!==code)paperCode.textContent=code;
  const count = session.faces.length;
  const visible=new Set();
  hudText('scanState',session.state);
  hudText('scanCount',String(count).padStart(2,'0') + (count===1?' FACE':' FACES'));
  attr('trackCard','display',main&&!simMode()?'inline':'none');
  attr('mark','display',main?'inline':'none');
  attr('readout','display',main?'inline':'none');
  attr('crop','href',session.photo);
  for (const f of session.faces) {
    const person = !exportJob&&session.identities.get(f.id)?.person;
    const b = f.rect;
    const active = main === f;
    const color = active ? '#96f9ff' : '#bddee5';
    visible.add('box'+f.id);
    const corners=boxNode('box'+f.id,'path',{fill:'none',stroke:color,'stroke-width':sim?1.1:active?1.8:1.2,
      opacity:sim&&!monitoring?.38:active?.92:.68});
    const label=(!sim||monitoring||person)&&boxNode('label'+f.id,'text',{'font-size':10,fill:color,
      'letter-spacing':1,opacity:active?1:.85});
    if(label){
      visible.add('label'+f.id);
      const title=person?'P-'+trackId(person.id):'TRK '+trackId(f.id);
      if(label.textContent!==title)label.textContent=title;
    }
    hudFollow.aim('box'+f.id,[b.x*1024,b.y*576,b.w*1024,b.h*576],([x,y,w,h])=>{
      const a=Math.min(sim?11:15,w/4,h/4);
      corners.setAttribute('d',`M${x+a} ${y}h-${a}v${a}M${x+w-a} ${y}h${a}v${a}M${x} ${y+h-a}v${a}h${a}M${x+w} ${y+h-a}v${a}h-${a}`);
      if(label){label.setAttribute('x',x+1);label.setAttribute('y',y>17?y-6:y+13)}
    },36);
    if (showPoints) {
      const dense = f.points.length>6;
      const d = f.points.map(([px,py])=>'M'+(px*1024).toFixed(1)+' '+(py*576).toFixed(1)+'h.01').join('');
      visible.add('points'+f.id);
      boxNode('points'+f.id,'path',{d,stroke:color,'stroke-linecap':'round','stroke-width':dense?1.55:3.6,opacity:dense?.76:.97});
    }
  }
  for(const [key,node] of trackNodes){
    if(!visible.has(key)){node.remove();trackNodes.delete(key)}
  }
  if (shownTrack !== main?.id) {
    dialSide=1;
    shownTrack = main?.id;
    focusStart = session.last;
  }
  if (!main) {
    hudFollow.end();
    paintLabels(0);
    return;
  }
  const b = main.rect, cx = (b.x+b.w/2)*1024, cy = (b.y+b.h/2)*576;
  const marker=sim?main.points[10].map((v,i)=>(v+main.points[9][i])/2):main.points[main.points.length===6 ? 2 : 1];
  hudFollow.aim('mark'+main.id,[marker[0]*1024,marker[1]*576],([x,y])=>move('mark',x,y),40);
  const offset = b.w*512 + 71;
  const right = cx+offset;
  const overlaps = session.faces.some(f=>f!==main &&
    Math.abs((f.x+f.w/2)*1024-right)<f.w*512+70 && Math.abs((f.y+f.h/2)*576-cy)<f.h*288+60);
  const left = cx-offset;
  if((right>890||overlaps)&&left>60)dialSide=-1;
  else if((right<840&&!overlaps)||left<=60)dialSide=1;
  const dialX=dialSide===1?right:left;
  hudFollow.aim('dial'+main.id+':'+dialSide,[Math.max(60,Math.min(903,dialX)),Math.max(62,Math.min(507,cy-12))],
    ([x,y])=>move('readout',x,y),26);
  hudFollow.end();
  if(!sim){
    hudText('readLabel',person?'PERSON ID':'TRACKING ID');
    hudText('value',trackId(person?.id ?? main.id));
    hudText('verdict',session.pin ? 'Pinned' : person ? 'Matched' : 'Tracking');
    hudText('trackCode',person?'ID:  P-'+trackId(person.id):'ID:  TRK-'+trackId(main.id));
    hudText('trackMode',alias||(person?'REGISTERED':session.pin?'MANUAL LOCK':'AUTO TRACK'));
    hudText('pointsCount',person ? 'TRK '+trackId(main.id)+'   /   '+person.visits+(person.visits===1?' VISIT':' VISITS') : 'TEMPORARY ID');
    hudText('profileScope',person?'LOCAL PROFILE':'LOCAL SESSION');
  }
  attr('mark','opacity',.75);
  const f = Math.round((session.last-focusStart)*30);
  const complete = session.player.paused || matchMedia('(prefers-reduced-motion: reduce)').matches;
  attr('numberReveal','width',complete?105:105*clamp((f+3)/8));
  attr('wordReveal','width',complete?85:85*clamp((f-4)/9));
  attr('numberFlash','opacity',!complete&&f>=5&&f<9?.56:0);
  attr('wordFlash','opacity',!complete&&f>=12&&f<16?.47:0);
  paintLabels(complete?34:f);
}
