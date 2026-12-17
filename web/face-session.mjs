import {Tracker, frameBox} from './tracker.mjs';

// Normalized media rectangle in the 16:9 HUD, matching object-fit:contain.
export function viewport(width, height) {
  const aspect = (width/height) / (16/9);
  const w = Math.min(1,aspect), h = Math.min(1,1/aspect);
  return {x:(1-w)/2, y:(1-h)/2, w, h};
}

export function project(t, view) {
  const rect = frameBox(t);
  const map = b => ({
    x:view.x+b.x*view.w, y:view.y+b.y*view.h, w:b.w*view.w, h:b.h*view.h
  });
  return {id:t.id, ...map(t), rect:map(rect), sourceRect:rect,
    points:t.points.map(([x,y])=>[view.x+x*view.w,view.y+y*view.h])};
}

export function chooseFace(faces, pin, previous) {
  const same = faces.find(f => f.id === (pin ?? previous));
  if (same || pin != null) return same;
  return faces.reduce((best, f) => !best || f.w*f.h > best.w*best.h ? f : best, null);
}

// Adapt only the worker input. A sustained change is required in either
// direction so that a single expensive frame never causes resolution churn.
export class AnalysisBudget {
  level = 0;
  slow = 0;
  fast = 0;
  observe(ms, rate) {
    const period = 1000 / rate;
    this.slow = ms > period * .58 ? this.slow + 1 : 0;
    this.fast = ms < period * .28 ? this.fast + 1 : 0;
    if (this.slow >= 4 || this.fast >= 24) {
      this.level = Math.max(0, Math.min(2, this.level + (this.slow ? 1 : -1)));
      this.slow = this.fast = 0;
    }
  }
  side(maxSide) {
    return Math.min(maxSide, Math.max(320, maxSide - this.level * 80));
  }
}

// Each input has its own time axis and transient IDs. Frames are never queued.
export class FaceSession {
  epoch = 0;
  state = 'INIT';
  busy = false;
  cost = 0;
  rate = 10;
  capturePortrait = true;
  maxSide = 640;
  constructor(player, model, change) {
    this.player = player;
    this.model = model;
    this.change = change;
    this.buffer = new OffscreenCanvas(1,1);
    this.ctx = this.buffer.getContext('2d', {alpha:false});
    this.portrait = document.createElement('canvas');
    this.portrait.width = 112;
    this.portrait.height = 140;
    this.clear();
    this.worker = new Worker('./detect.js');
    this.worker.onmessage = e => this.receive(e.data);
    this.worker.onerror = e => this.fail(e.message);
    this.worker.postMessage({mode:model});
  }

  clear() {
    this.epoch++;
    this.budget = new AnalysisBudget();
    this.cost = 0;
    this.identities = new Map();
    this.tracker = new Tracker();
    this.faces = [];
    this.pin = this.primary = this.lastPhoto = null;
    this.photo = '';
    this.last = this.due = -Infinity;
    this.times = [];
    this.ms = null;
    if (this.state !== 'INIT' && this.state !== 'ERROR') this.state = 'SEARCH';
  }

  fail(error) {
    console.error(error);
    this.worker.terminate();
    this.clear();
    this.state = 'ERROR';
    this.change(this);
  }

  close() {
    this.worker.terminate();
    this.change = () => {};
    this.clear();
    this.state = 'CLOSED';
  }

  sample(time, force = false) {
    const v = this.player, now = performance.now();
    if (this.busy || this.state === 'INIT' || this.state === 'ERROR' || this.state === 'CLOSED' ||
        v.seeking || v.readyState < 2 || !v.videoWidth || document.hidden) return;
    if (time < this.last - .05) this.clear();
    if (!force && (time === this.last || now < this.due || now - this.times.at(-this.rate) < 1000)) return;
    // Never queue work. Under sustained load keep the sampling interval within
    // the 350 ms window used to estimate motion, where the worker permits it.
    const interval = Math.max(1000 / this.rate, Math.min(280, 4 * this.cost));
    this.due = now + interval - (Number.isFinite(this.due) && !force ? Math.min(interval/2, now-this.due) : 0);
    const limit=this.model==='lite'?384:this.maxSide;
    this.analysisSide=this.budget.side(limit);
    const scale=Math.min(1,this.analysisSide/Math.max(v.videoWidth,v.videoHeight));
    const w=Math.max(1,Math.round(v.videoWidth*scale)), h=Math.max(1,Math.round(v.videoHeight*scale));
    if(this.buffer.width!==w || this.buffer.height!==h){
      this.buffer.width=w;
      this.buffer.height=h;
    }
    this.view=viewport(v.videoWidth,v.videoHeight);
    this.ctx.drawImage(v,0,0,w,h);
    const bitmap = this.buffer.transferToImageBitmap();
    this.busy = true;
    this.last = time;
    this.sent = now;
    this.worker.postMessage({time,bitmap,epoch:this.epoch}, [bitmap]);
  }

  receive(data) {
    this.busy = false;
    if (data.error) return this.fail(data.error);
    if (data.ready || data.epoch !== this.epoch) {
      this.state = 'SEARCH';
      this.sample(this.player.currentTime,true);
      this.change(this);
      return;
    }
    const now = performance.now();
    this.times = this.times.filter(t => now-t < 1000);
    this.times.push(now);
    if (this.ms !== null) {
      const elapsed = Math.max(now-this.sent, data.ms);
      this.cost = this.cost ? .8*this.cost + .2*elapsed : elapsed;
      this.budget.observe(elapsed, this.rate);
    }
    this.ms = data.ms;
    // An old frame must not flash a stale box after a long stall or scene cut.
    const late = !this.player.srcObject && this.player.currentTime - data.time > .55;
    this.faces = this.tracker.step(late ? [] : data.faces, data.time)
      .map(t => project(t,this.view));
    this.updateSelection();
  }

  select(id) {
    this.pin = this.pin === id ? null : id;
    this.updateSelection();
  }

  updateSelection() {
    const face = chooseFace(this.faces, this.pin, this.primary?.id);
    this.primary = face;
    this.state = face ? 'LOCKED' : this.pin ? 'LOST' : 'SEARCH';
    if (!face || !this.capturePortrait) {
      this.photo = '';
      this.lastPhoto = null;
    } else if (this.lastPhoto !== face.id || performance.now() - this.photoTime > 800) {
      const v = this.player;
      const w=v.videoWidth,h=v.videoHeight,b=face.sourceRect;
      this.portrait.getContext('2d').drawImage(v,b.x*w,b.y*h,b.w*w,b.h*h,0,0,112,140);
      this.photo = this.portrait.toDataURL('image/jpeg',.8);
      this.lastPhoto = face.id;
      this.photoTime = performance.now();
    }
    this.change(this);
  }

  hit(x,y) {
    return this.faces.find(({rect:b}) => x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h);
  }
}
