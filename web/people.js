'use strict';

// The library is only connected to the live preview. Export sessions have no
// access to names, don't enroll anyone, and don't contribute to visit counts.
const peopleBook = (() => {
  let sourceKey, count=0, busy=null, next=0, error='', timer;
  const crop=document.createElement('canvas');
  crop.width=crop.height=192;
  const context=crop.getContext('2d',{willReadFrequently:true});
  const messages={
    quality:"Choose a clear front view with no overlapping faces.",
    uncertain:"Too close to an existing profile. Try another front view.",
    matched:"Existing profile found", created:"Profile created"
  };
  const code=p=>'P-'+trackId(p.id);
  function node(tag,text,cls) {
    const n=document.createElement(tag);
    if(text)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  async function send(path,body,headers) {
    const response=await fetch('/api/'+path,{
      method:'POST',headers:{'X-Sibyl':'local',...headers},body,
      signal:AbortSignal.timeout(8000)
    });
    const result=await response.json().catch(()=>({error:tr("Restart the updated start.cmd.")}));
    if(!response.ok || result.error)throw new Error(tr(result.error||"Local service unavailable."));
    return result;
  }
  async function manage(op='list',payload={}) {
    const result=await send('people',JSON.stringify({op,...payload}),{'Content-Type':'application/json'});
    count=result.people.length;
    error='';
    return result.people;
  }
  function status(msg) {el('libraryStatus').textContent=msg}
  function reset() {
    clearTimeout(timer);
    sourceKey=crypto.randomUUID();
    next=0;
    el('autoEnroll').checked=false;
    el('people').textContent=tr("Profiles");
  }

  function sample(s,face) {
    const v=s.player,b=face.sourceRect,w=v.videoWidth,h=v.videoHeight;
    const side=Math.min(Math.max(b.w*w,b.h*h)*1.36,w,h);
    if(!side || Math.min(b.w*w,b.h*h)<52)return null;
    const x=Math.min(w-side,Math.max(0,(b.x+b.w/2)*w-side/2));
    const y=Math.min(h-side,Math.max(0,(b.y+b.h/2)*h-side/2));
    context.drawImage(v,x,y,side,side,0,0,192,192);
    return context.getImageData(0,0,192,192).data;
  }

  function getTrack(s,f) {
    if(!s.identities.has(f.id)){
      s.identities.set(f.id,{key:crypto.randomUUID(),next:0,person:null});
    }
    return s.identities.get(f.id);
  }
  async function identify(s,face,mode) {
    const track=getTrack(s,face);
    const pixels=sample(s,face);
    const result=pixels ? await send('scan',pixels,{
      'Content-Type':'application/octet-stream','X-Source':sourceKey,
      'X-Track':track.key,'X-Mode':mode
    }) : {state:'quality'};
    if(s!==session || s.identities.get(face.id)!==track)return;
    if(result.state==='created')count++;
    track.next=performance.now()+(result.person?2300:result.state==='pending'?400:950);
    // Never transfer an old name to a new track or assign it to two live faces.
    if(result.person){
      track.hasMatch=true;
      for(const f of s.faces){
        const peer=s.identities.get(f.id);
        if(peer!==track && peer?.person?.id===result.person.id){
          track.person=null;
          return {state:'uncertain'};
        }
      }
    }
    track.person=result.person||null;
    if(faceMode()&&!exportJob)paintFaces(s);
    return result;
  }

  function observe(s) {
    const now=performance.now(),auto=el('autoEnroll').checked;
    if(s!==session || !faceMode() || simMode() || (!count&&!auto) || busy || error || !s.faces.length ||
        document.hidden || exportJob || document.querySelector('dialog[open]'))return;
    if(now<next){
      clearTimeout(timer);
      timer=setTimeout(()=>observe(s),Math.ceil(next-now));
      return;
    }
    const live=new Set(s.tracker.tracks.map(t=>t.id));
    for(const id of s.identities.keys())if(!live.has(id))s.identities.delete(id);
    // Fair scheduling across visible tracks, one CPU request at a time.
    const f=s.faces.reduce((best,face)=>{
      const track=getTrack(s,face);
      if(track.frame===s.last)return best;
      const due=track.next;
      return due<=now && (!best || due<getTrack(s,best).next) ? face : best;
    },null);
    if(!f)return;
    getTrack(s,f).frame=s.last;
    next=now+260;
    // A change of pose on a known track should never create a second profile.
    busy=identify(s,f,auto&&!paused&&!getTrack(s,f).hasMatch?'auto':'match').catch(e=>{
      error=e.message;
      note(tr("Matching paused · ")+error+tr(" · Refresh Profiles to retry."));
    }).finally(()=>{
      busy=null;
      // A paused video or a still stream may never produce another frame.
      // Drain unprocessed faces from that frame exactly once.
      if(session)observe(session);
    });
  }

  function renderFaces() {
    const list=el('candidates');
    list.replaceChildren();
    const tracking=faceMode()&&!simMode();
    el('enrollTools').hidden=!tracking;
    el('goTracking').hidden=tracking||!source||comparing;
    if(!tracking){
      list.append(node('p',tr("Select Face tracking to enroll.")));
      return;
    }
    if(!faceMode()||!session?.faces.length){
      list.append(node('p',tr("No face to enroll. Pause on a clear face in Tracking mode.")));
      return;
    }
    for(const f of session.faces) {
      const row=node('div',null,'candidate');
      const photo=node('canvas');
      photo.width=84;photo.height=100;
      const r=f.sourceRect, w=video.videoWidth, h=video.videoHeight;
      photo.getContext('2d').drawImage(video,r.x*w,r.y*h,r.w*w,r.h*h,0,0,84,100);
      const person=session.identities.get(f.id)?.person;
      const title=node('div');
      title.append(node('b',person?code(person):'TRK '+trackId(f.id)),
        node('small',person?.name || (person?tr("Enrolled"):tr("Temporary ID"))));
      const enroll=node('button',person?tr("Enrolled"):tr("Enroll"));
      enroll.disabled=!!person;
      enroll.onclick=()=>action(async()=>{
        const result=await identify(session,f,'enroll');
        if(result)status(tr(messages[result.state])+(result.person?' · '+code(result.person):''));
      });
      row.append(photo,title,enroll);
      list.append(row);
    }
  }

  let savedRows=[];
  function renderList(rows=savedRows) {
    savedRows=rows;
    const query=el('findProfile').value.trim().toLocaleLowerCase();
    const order=el('profileOrder').value;
    const results=rows.filter(p=>[code(p),p.name,p.tag].some(value=>value?.toLocaleLowerCase().includes(query)));
    if(order==='name')results.sort((a,b)=>a.name.localeCompare(b.name)||a.id-b.id);
    if(order==='id')results.sort((a,b)=>a.id-b.id);
    if(order==='visits')results.sort((a,b)=>b.visits-a.visits);
    el('total').textContent=' / '+(query?results.length+' / ':'')+rows.length;
    const list=el('profiles');
    list.replaceChildren();
    if(!rows.length)list.append(node('p',tr("No profiles yet. Enroll a face or enable auto-enrollment for this source.")));
    if(rows.length&&!results.length)list.append(node('p',tr("No matching profiles.")));
    for(const p of results) {
      const row=node('div',null,'profile');
      const info=node('div');
      const date=t=>new Date(t*1000).toLocaleString(document.documentElement.lang==='ja'?'ja-JP':'en-GB',{hour12:false});
      info.append(node('b',code(p)+'  ·  '+p.visits+tr(p.visits===1?" visit":" visits")),
        node('small',tr("Last seen  ")+date(p.last_seen)), node('small',tr("First seen  ")+date(p.first_seen)));
      const name=node('input');
      name.value=p.name;
      name.maxLength=24; name.placeholder=tr("Name (optional)");
      name.setAttribute('aria-label',code(p)+tr(" name"));
      const tag=node('input',null,'tag');
      tag.maxLength=32;
      tag.value=p.tag||'';
      tag.placeholder=tr('Tag');
      tag.setAttribute('aria-label',code(p)+' '+tr('Tag'));
      const save=node('button',tr("Save")),remove=node('button',tr("Delete"),'remove');
      save.onclick=()=>action(async()=>{
        await manage('rename',{id:p.id,name:name.value.trim(),tag:tag.value.trim()});
        status(tr("Saved ")+code(p));
      });
      name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save.click()};
      tag.onkeydown=name.onkeydown;
      remove.onclick=()=>{
        if(!confirm(tr("Delete ")+code(p)+tr(" and all associated features and visits? This cannot be undone.")))return;
        action(async()=>{
          await manage('delete',{id:p.id});
          setAuto(false);
          status(tr("Deleted ")+code(p)+tr(" · Auto-enrollment off"));
        });
      };
      row.append(info,name,tag,save,remove);
      list.append(row);
    }
  }

  async function action(work) {
    const dialog=el('library');
    if(dialog.hasAttribute('aria-busy'))return;
    dialog.setAttribute('aria-busy','true');
    status('');
    try {
      await busy;
      if(work)await work();
      const rows=await manage();
      if(session){
        for(const track of session.identities.values()){
          if(track.person)track.person=rows.find(p=>p.id===track.person.id)||null;
        }
        if(faceMode())paintFaces(session);
      }
      if(dialog.open){renderFaces();renderList(rows)}
    }catch(e){status(e.message)}
    finally{dialog.removeAttribute('aria-busy')}
  }
  function setAuto(on) {
    el('autoEnroll').checked=on;
    el('people').textContent=on?tr("Profiles · Auto"):tr("Profiles");
    if(on && session){
      for(const entry of session.identities.values())if(!entry.person)entry.next=0;
    }
  }
  function init() {
    reset();
    manage().then(()=>{if(session)observe(session)}).catch(e=>{error=e.message;note(tr("Profiles unavailable · ")+error)});
    el('people').onclick=()=>{
      el('autoEnroll').disabled=!faceMode()||simMode();
      el('findProfile').value='';
      el('library').showModal();
      sync();
      action();
    };
    el('reloadPeople').onclick=()=>action();
    el('findProfile').oninput=el('profileOrder').onchange=()=>renderList();
    el('goTracking').onclick=()=>{
      el('library').close();
      el('mode').value='face';
      el('mode').dispatchEvent(new Event('change'));
    };
    el('autoEnroll').onchange=e=>{
      setAuto(e.target.checked);
      status(e.target.checked?tr("Clear faces seen twice will be enrolled during playback. Switching sources turns this off."):tr("Auto-enrollment off. Saved faces will still be matched."));
    };
    el('exitLibrary').onclick=()=>el('library').close();
    el('library').onclose=()=>{
      savedRows=[];
      el('profiles').replaceChildren();
      el('candidates').replaceChildren();
      sync();wake();
    };
  }
  function pause(){
    clearTimeout(timer);
    setAuto(false);
  }
  return {init,observe,reset,pause};
})();
