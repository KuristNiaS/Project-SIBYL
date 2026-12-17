'use strict';

// Exact critically damped spring for a piecewise stationary target.
// omega controls response time. Integration is stable across frame rates.
class HudSpring {
  constructor(target,omega=31){
    this.omega=omega;
    this.position=[...target];
    this.target=target;
    this.velocity=target.map(()=>0);
  }
  step(dt){
    const w=this.omega, decay=Math.exp(-w*dt);
    let moving=false;
    for(let i=0;i<this.position.length;i++){
      const d=this.position[i]-this.target[i],v=this.velocity[i];
      const c=v+w*d;
      const offset=(d+c*dt)*decay;
      this.velocity[i]=(v-w*c*dt)*decay;
      this.position[i]=this.target[i]+offset;
      if(Math.abs(offset)>.025||Math.abs(this.velocity[i])>.5)moving=true;
    }
    if(!moving){
      this.position=[...this.target];
      this.velocity.fill(0);
    }
    return moving;
  }
}

// Extrapolate only the displayed translation, never the analysis points or
// box size. Cap the lead at 12 HUD units, then let it decay on stale frames.
class MotionLead {
  update(t,point){
    const dt=t-this.time;
    if(dt===0)return;
    const valid=dt>.015&&dt<=.35;
    this.speed=[0,1].map(i=>{
      const delta=valid?point[i]-this.point[i]:0;
      if(Math.abs(delta)<.5||Math.abs(delta)>65)return 0;
      const v=delta/dt,old=this.speed?.[i]||0;
      return old*v>0 ? .65*v+.35*old : .65*v;
    });
    this.time=t;
    this.point=point;
  }
  at(now){
    const age=Math.max(0,now-this.time);
    const lead=Math.min(.12,age)*Math.min(1,Math.max(0,(.32-age)/.16));
    return this.point.map((p,i)=>i<2?p+Math.max(-12,Math.min(12,this.speed[i]*lead)):p);
  }
}

class HudFollower {
  constructor(){
    this.items=new Map();
    this.tick=this.tick.bind(this);
  }
  clear(){
    if(this.handle)cancelAnimationFrame(this.handle);
    this.handle=null;
    this.items.clear();
    this.owner=null;
  }
  begin(owner){
    if(owner!==this.owner||owner.last<this.frameTime)this.clear();
    this.frameTime=owner.last;
    this.owner=owner;
    this.seen=new Set();
    this.instant=owner.player.paused||matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  aim(key,target,draw,omega){
    this.seen.add(key);
    let item=this.items.get(key);
    if(!item||this.instant||target.some((v,i)=>Math.abs(v-item.position[i])>190)){
      item=new HudSpring(target,omega);
      item.lead=new MotionLead();
      this.items.set(key,item);
    }
    item.lead.update(this.frameTime,target);
    item.target=target;
    item.draw=draw;
    draw(item.position);
  }
  end(){
    for(const key of this.items.keys())if(!this.seen.has(key))this.items.delete(key);
    if(!this.handle&&this.items.size&&!this.instant&&!this.owner.fixedClock){
      this.last=performance.now();
      this.handle=requestAnimationFrame(this.tick);
    }
  }
  tick(now){
    this.handle=null;
    const dt=Math.max(0,(now-this.last)/1000);
    this.last=now;
    if(this.advance(dt)&&!this.owner.fixedClock)this.handle=requestAnimationFrame(this.tick);
  }
  advance(dt){
    let moving=false;
    const player=this.owner.player;
    for(const item of this.items.values()){
      item.target=player.paused||this.instant?item.lead.point:item.lead.at(player.currentTime);
      if(item.step(dt))moving=true;
      item.draw(item.position);
    }
    return moving;
  }
}
const hudFollow=new HudFollower();
if(typeof module!=='undefined')module.exports={HudSpring,MotionLead};
