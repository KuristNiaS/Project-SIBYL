'use strict';
// Render vector-only overlays locally at the time of export.
(()=>{
const style="#fixedHud,#hud {font-family:\"Arial Narrow\",\"Liberation Sans Narrow\",Arial,sans-serif;font-weight:bold;fill:#e1e6ef;text-shadow:0 0 3px #daeeff65,0 1px 2px #0007}\n#fixedHud {isolation:isolate;contain:paint;transform:translateZ(0);filter:blur(.36px)}\n#area,#logo {filter:blur(.42px)}\n#readout {opacity:.83}\n#stage:is(.measured,.compare) #dial {fill:#0aa5b9}\n#readout,#records {filter:blur(.55px)}\n#stage.compare .clipState,#stage:not(.compare) .stillState {display:none}\n.num {font:italic 900 25px Arial,sans-serif;font-size:inherit;font-variant-numeric:tabular-nums}\n#value{font-size:25px}\n#fixedHud .num{font-size:47px}\n.italic{font-style:italic}\n#mark {filter:drop-shadow(0 0 4px red)}\n#badge,#dossier{opacity:.84}\n#photo {filter:grayscale(.76) brightness(1.19)}\n#qt {opacity:.82;fill:#e0e7eb;filter:drop-shadow(0 0 3px #091424cc) blur(.42px)}\n#switchIcon {filter:drop-shadow(0 1px 2px #081629b3) blur(.6px)}\n#labels {font-weight:400;font-synthesis:none}\n#labels text:nth-child(n+4) {font-family:\"Arial Narrow\",Arial,sans-serif;font-weight:700}\n#stage:not(.measured) #signal,\n#stage.measured :is(#qt,#mark,#records),\n#stage.measured #upper > :not(circle) {display:none}\n#stage.measured #signal {font-variant-numeric:tabular-nums}\n";
function wrap(inner,cls=''){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1024 576" id="stage" class="'+cls+'"><style>'+style+'</style>'+inner+'</svg>';
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
const base=document.getElementById('fixedHud').outerHTML;
window.exportLayers={story:wrap(base),signal:wrap(base,'measured'),style};
})();
