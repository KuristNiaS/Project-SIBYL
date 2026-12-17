'use strict';

function workspaceView(view){
  const full=view==='workspace',body=document.body;
  body.dataset.layout=view;
  document.querySelectorAll('[data-view]').forEach(b=>{
    b.setAttribute('aria-pressed',String(b.dataset.view===view));
  });
  const get=id=>document.getElementById(id);
  get('quickWorkspace').hidden=full;
  if(full)get('sourcesPane').prepend(get('load'),get('camera'));
  else get('play').before(get('load'),get('camera'));
  if(view==='immersive')body.classList.add('idle');
  else body.classList.remove('idle');
  if(full&&!get('mix').hidden)simulation.setMix(true);
  else if(!full)simulation.setMix(false);
}

(()=>{
  const get=id=>document.getElementById(id);
  const place=(id,...controls)=>get(id).append(...controls.map(get));
  place('utilities','expand','language');
  place('sourcesPane','sample','reset');
  place('libraryPane','people','browse','compare');
  place('outputPane','render');
  place('modePane','mode','lock','model','points','detail');
  place('modelPane','mix','mixer');
  place('performancePane','stats','monitor');
  get('quickWorkspace').onclick=()=>workspaceView('workspace');
  for(const button of document.querySelectorAll('[data-view]')){
    button.onclick=()=>{button.blur();workspaceView(button.dataset.view)};
  }
  get('topbar').addEventListener('click',e=>{if(e.detail)e.target.blur()});
})();
