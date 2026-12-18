'use strict';
(async function run(){
  const send=result=>fetch('/benchmark',{method:'POST',body:JSON.stringify(result)});
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const assert=(ok,msg)=>{if(!ok)throw new Error(msg)};
  const until=async fn=>{
    for(let i=0;i<120;i++){
      if(fn())return;
      await wait(70);
    }
    throw new Error('Timeout: '+fn+' / '+el('notice').textContent);
  };
  function bench(predict,xs,n=5000){
    let sum=0;
    for(let i=0;i<Math.min(2000,n);i++)sum+=predict(xs[i%xs.length]);
    const rounds=[];
    for(let k=0;k<7;k++){
      const start=performance.now();
      for(let i=0;i<n;i++)sum+=predict(xs[i%xs.length]);
      rounds.push((performance.now()-start)*1000/n);
    }
    assert(Number.isFinite(sum),'prediction');
    return rounds.sort((a,b)=>a-b)[3];
  }
  try{
    const xs=[],windows=[],detection=[],sides=[];
    const streams=SceneMeter.prototype.predictStreams;
    SceneMeter.prototype.predictStreams=function(face,voice){
      if(face&&voice){
        const x=face.concat(voice);
        xs.push(x);
        windows.push({x,face,voice,faces:this.faces.slice(),sounds:this.sounds.slice(),time:this.time});
      }
      return streams.call(this,face,voice);
    };
    await until(()=>session?.primary&&video.currentTime>.4);
    assert(el('fusion').value==='v4'&&v4Available&&v3Available&&v2Available,'Missing V4/V3/V2');
    assert([...el('mode').options].map(o=>o.value).join(',')==='sim,face','available modes');
    const receive=session.receive.bind(session);
    session.receive=data=>{
      if(Number.isFinite(data.ms))detection.push(data.ms);
      receive(data);
      if(Number.isFinite(data.ms))sides.push(session.analysisSide);
    };
    async function measure(){
      xs.length=windows.length=detection.length=sides.length=0;
      const q=video.getVideoPlaybackQuality(),start=performance.now();
      await wait(7000);
      const seconds=(performance.now()-start)/1000, end=video.getVideoPlaybackQuality();
      assert(xs.length>0&&detection.length>0,'No model activity');
      return {
        seconds, frames:end.totalVideoFrames-q.totalVideoFrames,
        dropped:end.droppedVideoFrames-q.droppedVideoFrames, faceSamples:detection.length,
        faceMeanMs:detection.reduce((a,b)=>a+b)/detection.length,
        detectionMsPerSecond:detection.reduce((a,b)=>a+b)/seconds,
        fusionCalls:xs.length, rateLimit:session.rate, maxSide:session.maxSide,
        sampledSides:[...new Set(sides)]
      };
    }
    const stats={standard:await measure()};
    await until(()=>session?.primary&&lastLabelFrame===34);
    const qtLabels=Array.from(el('labels').children);
    assert(el('qt').getBoundingClientRect().width>0&&getComputedStyle(el('qt')).visibility==='visible','QT panel after lock');
    assert(qtLabels.length===5&&qtLabels[1].textContent==='QT-02'&&qtLabels[1].getAttribute('font-size')==='39','QT-02 settled slot');
    el('stats').click();
    el('eco').click();
    assert(session.maxSide===384&&session.rate===6,'eco profile');
    assert(localStorage.getItem('sibyl.eco')==='on','persist eco');
    el('stats').click();
    el('restart').click();
    await until(()=>session?.primary&&video.currentTime>.4&&video.currentTime<2);
    stats.eco=await measure();
    el('stats').click();
    el('mix').click();
    await until(()=>el('modelSource').textContent.startsWith('V4 · FACE + VOICE'));
    el('play').click();
    assert(el('displayScale').value==='everyday','everyday by default');
    assert(!el('announce').checked&&el('cueInterval').value==='10','voice defaults');
    const buffers=await loadCues(new OfflineAudioContext(1,24000,24000));
    for(const key of ['under','update','over']){
      assert(buffers[key].duration>2&&buffers[key].duration<3,'Japanese clip '+key);
    }
    el('cueInterval').value='15';
    el('cueInterval').dispatchEvent(new Event('change'));
    assert(localStorage.getItem('sibyl.cueInterval')==='15','persist voice interval');
    el('cueVolume').value='55';
    el('cueVolume').dispatchEvent(new Event('input'));
    el('cueVolume').dispatchEvent(new Event('change'));
    assert(localStorage.getItem('sibyl.cueVolume')==='55'&&el('volumeText').value==='55%','voice volume');
    assert(!new VideoExport().voiceSettings,'voice opt-in');
    el('announce').checked=true;
    const opts=new VideoExport().voiceSettings;
    assert(opts.interval===15&&opts.volume===.55,'voice export settings');
    el('announce').checked=false;
    const before=Number(el('coefficient').textContent);
    assert(el('stableFusion').checked&&!el('stableControl').hidden,'stable V4 default');
    el('stableFusion').click();
    assert(!new VideoExport().scene.meter.stable,'export comparison');
    el('stableFusion').click();
    assert(new VideoExport().scene.meter.stable&&Number(el('coefficient').textContent)===before,'restore stable V4');
    for(const key of ['original','everyday']){
      el('displayScale').value=key;
      el('displayScale').dispatchEvent(new Event('change'));
      assert(localStorage.getItem('sibyl.scale')===key,'remember scale');
      assert(new VideoExport().scene.meter.scale===key,'export scale');
      if(key==='everyday')assert(Number(el('coefficient').textContent)===before,'same window');
    }
    const version=value=>{
      el('fusion').value=value;
      el('fusion').dispatchEvent(new Event('change'));
      assert(el('modelSource').textContent.startsWith(value.toUpperCase()),'version '+value);
      const output=new VideoExport();
      assert(output.scene.meter.version===value,'export selection');
    };
    version('v1');version('v2');version('v3');version('v4');
    el('language').click();
    assert(document.documentElement.lang==='ja'&&el('fusion').getAttribute('aria-label')==='統合モデル','Japanese');
    assert(el('ecoControl').textContent.includes('省電力'),'Japanese eco');
    assert(el('stableControl').textContent.includes('表示の安定化'),'Japanese stability');
    assert(el('displayScale').selectedOptions[0].textContent==='日常','Japanese scale');
    assert((el('voiceControls').textContent.includes('日本語音声')||el('voiceControls').textContent.includes('システム音'))&&
      el('cueInterval').selectedOptions[0].textContent==='15 秒','Japanese interval');
    el('language').click();
    el('inputs').value='face';
    el('inputs').dispatchEvent(new Event('change'));
    assert(!el('fusion').disabled&&el('modelSource').textContent==='V4 · FACE','face mode');
    assert(el('stableControl').hidden,'hide stabilization for single inputs');
    el('eco').click();
    assert(session.maxSide===480&&session.rate===8,'restore profile');
    assert(localStorage.getItem('sibyl.eco')==='off','restore preference');
    stats.ridgeMedianUs=bench(x=>predictActing(weights.both,x),xs);
    stats.mlpMedianUs=bench(x=>predictMLP(actingV2,x),xs);
    stats.gruWithSequenceMedianUs=bench(({x,faces,sounds,time})=>
      recurrentPredict(buildSequence(faces,sounds,time),x),windows,150);
    stats.v4WithSequenceMedianUs=bench(({face,voice,faces,sounds,time})=>
      gatedPredict(buildSequence(faces,sounds,time),face,voice).both,windows,150);
    await send(stats);
  }catch(e){await send({error:e.message,stack:e.stack})}
})();
