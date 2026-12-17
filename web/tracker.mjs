// Coordinates are relative to the source, independent of the display size.
const center = (box, dim, size) => box[dim] + box[size] / 2;
const cx = box => center(box, 'x', 'w');
const cy = box => center(box, 'y', 'h');

function distance(track, box, now) {
  const dt = Math.min(0.3, now - track.last);
  const dx = (cx(box) - cx(track) - dt * track.vx) / track.w;
  const dy = (cy(box) - cy(track) - dt * track.vy) / track.h;
  const size = Math.abs(Math.log(box.w / track.w)) + Math.abs(Math.log(box.h / track.h));
  return Math.hypot(dx, dy) + 0.35 * size;
}

function update(track, box, now) {
  const dt = Math.max(0.02, now - track.last);
  const vx = (cx(box) - cx(track)) / dt;
  const vy = (cy(box) - cy(track)) / dt;
  // Suppress small detector fluctuations without dragging behind large motions.
  const movement = Math.hypot(vx * dt / track.w, vy * dt / track.h);
  const alpha = Math.min(1, 0.45 + 3 * movement + Math.max(0, dt - 0.15));
  const smooth = (a, b) => a + (b - a) * alpha;
  for (const k of ['x', 'y', 'w', 'h']) track[k] = smooth(track[k], box[k]);
  track.vx = 0.5 * (vx + track.vx);
  track.vy = 0.5 * (vy + track.vy);
  track.latestPoints = box.points;
  track.points = box.points.map(([x,y], i) => [
    smooth(track.points[i][0], x), smooth(track.points[i][1], y)
  ]);
  track.last = now;
}

export class Tracker {
  tracks = [];
  next = 1;

  step(boxes, now) {
    this.tracks = this.tracks.filter(t => now >= t.last && now - t.last <= 0.65);
    const matches = [];
    for (const t of this.tracks) {
      for (const box of boxes) {
        const cost = distance(t, box, now);
        if (cost < 0.92) matches.push({t, box, cost});
      }
    }
    const used = new Set(), visible = new Set();
    for (const {t, box} of matches.sort((a,b) => a.cost - b.cost)) {
      if (used.has(box) || visible.has(t)) continue;
      update(t, box, now);
      used.add(box);
      visible.add(t);
    }
    for (const box of [...boxes].sort((a,b) => a.x - b.x)) {
      if (used.has(box)) continue;
      const track = {...box, id: this.next++, last: now, vx: 0, vy: 0};
      this.tracks.push(track);
      visible.add(track);
    }
    // Keep temporarily missing tracks in memory, never paint a stale box.
    return this.tracks.filter(t => visible.has(t));
  }
}

export function frameBox(t) {
  const x = Math.max(0, t.x - t.w * 0.13);
  const y = Math.max(0, t.y - t.h * 0.29);
  const w = Math.min(1, t.x + t.w * 1.13) - x;
  const h = Math.min(1, t.y + t.h * 1.14) - y;
  return {x,y,w,h};
}
