'use strict';

// The decoder and its seekable file stay here. Downstream code sees only one
// small pixel buffer plus timing metadata per callback, never the source URL.
class VideoFrames {
  constructor(video, consume, needPixels = () => true) {
    this.video = video;
    this.consume = consume;
    this.needPixels = needPixels;
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    this.ctx = canvas.getContext('2d', {willReadFrequently:true});
    this.native = typeof video.requestVideoFrameCallback === 'function';
    this.handle = null;
  }

  start() {
    if (this.handle !== null) return;
    const v = this.video;
    let previous = -1;
    const schedule = () => {
      this.handle = this.native ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    const tick = (now, meta) => {
      schedule();
      if (v.paused || v.seeking || v.readyState < 2 || !v.videoWidth) return;
      const time = meta?.mediaTime ?? v.currentTime;
      if (!this.native && time === previous) return;
      previous = time;
      if (!this.needPixels()) {
        this.consume({time, now});
        return;
      }
      // Match the centred, cover-fitted 16:9 image shown underneath the SVG.
      const w = Math.min(v.videoWidth, v.videoHeight*16/9);
      const h = w*9/16;
      const ctx = this.ctx;
      ctx.drawImage(v, (v.videoWidth-w)/2, (v.videoHeight-h)/2, w, h, 0, 0, 96, 54);
      this.consume({time, now, pixels:ctx.getImageData(0,0,96,54).data});
    };
    schedule();
  }

  stop() {
    if (this.handle === null) return;
    if (this.native) this.video.cancelVideoFrameCallback(this.handle);
    else cancelAnimationFrame(this.handle);
    this.handle = null;
  }
}

// A lightweight, causal example for the asynchronous analysis channel.
// The timer simulates inference latency. All measurements are local.
function rollingSummary(samples, signal, delay) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const changes = samples.filter(s => s.change !== null);
      const average = changes.reduce((sum,s) => sum+s.change,0)/Math.max(1,changes.length);
      resolve({average});
    },delay);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, {once:true});
  });
}

class StreamPipeline {
  constructor(analyze = rollingSummary) {
    this.analyze = analyze;
    this.delay = 0;
    this.reset();
  }

  reset() {
    this.job?.abort();
    this.job = this.pending = this.summary = this.previous = this.latest = null;
    this.samples = [];
    this.started = null;
    this.requested = -Infinity;
    this.count = this.skipped = this.expired = 0;
    this.failed = false;
  }

  push({time, now, pixels}) {
    if (this.latest && time === this.latest.time) return this.latest;
    // Discontinuities include looping, manual seeks and resuming live input.
    if (this.latest && (time < this.latest.time || time-this.latest.time > 1)) this.reset();
    this.started ??= time;
    let total=0, diff=0;
    const gray = new Uint8Array(pixels.length/4);
    for (let i=0,j=0; i<pixels.length; i+=4,j++) {
      const y = (54*pixels[i]+183*pixels[i+1]+19*pixels[i+2]+128) >> 8;
      gray[j]=y;
      total+=y;
      if (this.previous) diff+=Math.abs(y-this.previous[j]);
    }
    const scale = 100/(255*gray.length);
    const point = {time, now, light:total*scale, change:this.previous ? diff*scale : null};
    this.previous=gray;
    this.samples.push(point);
    while (this.samples.length>360 || time-this.samples[0].time>3) this.samples.shift();
    this.count++;
    this.latest=point;
    if (time-this.requested >= .5-1e-6 && this.samples.length>1) {
      this.requested=time;
      // At most one running request and one pending snapshot. Never build a backlog.
      if (this.pending) this.skipped++;
      this.pending=this.samples.map(({time,light,change})=>({time,light,change}));
      this.dispatch();
    }
    return point;
  }

  async dispatch() {
    if (this.job || !this.pending) return;
    const batch=this.pending;
    this.pending=null;
    const end=batch.at(-1).time;
    const controller = new AbortController();
    this.job=controller;
    try {
      const result=await this.analyze(batch,controller.signal,this.delay);
      if (this.job!==controller) return;
      this.failed=false;
      if (this.latest.time-end <= 2) this.summary={...result,time:end};
      else this.expired++;
    } catch {
      if (this.job===controller) this.failed=true;
    } finally {
      if (this.job===controller) {
        this.job=null;
        this.dispatch();
      }
    }
  }

  get currentSummary() {
    return this.summary && this.latest.time-this.summary.time <= 2 ? this.summary : null;
  }
}

if (typeof module !== 'undefined') module.exports = {StreamPipeline};
