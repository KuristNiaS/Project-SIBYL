'use strict';

// Both branches use the same reset-after GRU convention as training.
// Reuse buffers between calls, but start each 3.2 second window at zero.
function createActingGRU(model){
  const {steps,hidden:h,params,scale}=model;
  const joined=new Float64Array(5*h+23);
  function normalize(x,stats,i){
    const z=(x-stats.mean[i])/stats.std[i];
    return Math.min(3,Math.max(-3,z));
  }
  function branch(index){
    const offset=index*3;
    const w=params[offset],u=params[offset+1],bias=params[offset+2];
    const stats=scale[index],dim=stats.mean.length;
    const x=new Float64Array(dim),states=new Float64Array(steps*h);
    const gates=new Float64Array(3*h);
    return sequence=>{
      for(let t=0;t<steps;t++){
        const k=t*h;
        for(let i=0;i<dim;i++)x[i]=normalize(sequence[t][i],stats,i);
        for(let j=0;j<3*h;j++){
          let input=bias[j],recurrent=0;
          for(let i=0;i<dim;i++)input+=x[i]*w[j*dim+i];
          if(t)for(let i=0;i<h;i++)recurrent+=states[k-h+i]*u[j*h+i];
          gates[j]=j<2*h?1/(1+Math.exp(-input-recurrent)):
            Math.tanh(input+gates[j-h]*recurrent);
        }
        for(let i=0;i<h;i++){
          const prev=t?states[k-h+i]:0;
          states[k+i]=gates[i]*prev+(1-gates[i])*gates[2*h+i];
        }
      }
      return states;
    };
  }
  const faceNet=branch(0),voiceNet=branch(1);
  return (seq,summary)=>{
    const f=faceNet(seq.face),v=voiceNet(seq.voice);
    for(let i=0;i<h;i++){
      joined[i]=f[(steps-1)*h+i];
      joined[h+i]=v[(steps-1)*h+i];
      let meanF=0,meanV=0,sync=0;
      for(let k=i;k<steps*h;k+=h){
        meanF+=f[k];meanV+=v[k];sync+=f[k]*v[k];
      }
      joined[2*h+i]=meanF/steps;
      joined[3*h+i]=meanV/steps;
      joined[4*h+i]=sync/steps;
    }
    for(let i=0;i<23;i++)joined[5*h+i]=normalize(Math.sqrt(summary[i]),scale[2],i);
    let rating=params[7][0];
    for(let i=0;i<joined.length;i++)rating+=joined[i]*params[6][i];
    return Math.min(5,Math.max(1,rating));
  };
}
if(typeof module!=='undefined')module.exports={createActingGRU};
