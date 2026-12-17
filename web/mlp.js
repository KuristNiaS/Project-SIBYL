'use strict';

// Reuse scratch space across serial, synchronous predictions on this thread.
const mlpInput=new Float64Array(23), mlpHidden=new Float64Array(32), mlpLast=new Float64Array(16);
function denseRelu(layer,input,output){
  for(let i=0,k=0;i<output.length;i++){
    let v=layer.b[i];
    for(let j=0;j<input.length;j++)v+=layer.w[k++]*input[j];
    output[i]=Math.max(0,v);
  }
}
function predictMLP(model,x){
  for(let i=0;i<23;i++){
    const z=(Math.sqrt(x[i])-model.center[i])/model.scale[i];
    mlpInput[i]=Math.min(3,Math.max(-3,z));
  }
  denseRelu(model.layers[0],mlpInput,mlpHidden);
  denseRelu(model.layers[1],mlpHidden,mlpLast);
  const output=model.layers[2];
  let y=output.b[0];
  for(let j=0;j<16;j++)y+=output.w[j]*mlpLast[j];
  return Math.min(5,Math.max(1,y));
}
if(typeof module!=='undefined')module.exports={predictMLP};
