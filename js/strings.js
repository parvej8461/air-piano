const PENTATONIC = [0, 2, 4, 7, 9];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const MAX_STRINGS = 11;

export function midiToName(midi) {
  return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
}

function noteForIndex(i) {
  const octave = Math.floor(i / PENTATONIC.length);
  return 60 + octave * 12 + PENTATONIC[i % PENTATONIC.length];
}

export class StringInstrument {
  constructor() {
    this.strings = [];
  }

  get isFull() {
    return this.strings.length >= MAX_STRINGS;
  }

  addString(points) {
    const index = this.strings.length;
    const simplified = simplifyPath(points);
    const string = {
      points: simplified,
      length: pathLength(simplified),
      midi: noteForIndex(index),
      hue: (index * 47 + 195) % 360,
      pluck: null,
      cooldownUntil: 0,
    };
    this.strings.push(string);
    return string;
  }

  clear() {
    this.strings = [];
  }

  pluck(string, point, velocity, now, audio) {
    string.pluck = { time: now, amp: 8 + velocity * 14, x: point.x, y: point.y };
    string.cooldownUntil = now + 130;
    audio.playNote(string.midi, velocity);
  }

  findPluck(prev, cur, now) {
    for (const string of this.strings) {
      if (now < string.cooldownUntil) continue;
      for (let i = 0; i < string.points.length - 1; i++) {
        if (segmentsIntersect(prev, cur, string.points[i], string.points[i + 1])) {
          return string;
        }
      }
    }
    return null;
  }

  draw(ctx, now) {
    for (const string of this.strings) {
      const sampled = resamplePath(string.points, string.length);
      const wave = waveOffset(string, now);
      const stroke = wave
        ? sampled.map((p, i) => offsetPoint(p, sampled, i, wave(string.length * (i / (sampled.length - 1)))))
        : sampled;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = `hsla(${string.hue}, 100%, 65%, 0.9)`;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = `hsla(${string.hue}, 100%, 62%, 0.55)`;
      ctx.lineWidth = 6;
      tracePath(ctx, stroke);
      ctx.stroke();

      ctx.shadowBlur = 6;
      ctx.strokeStyle = `hsla(${string.hue}, 100%, 88%, 0.95)`;
      ctx.lineWidth = 2;
      tracePath(ctx, stroke);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function waveOffset(string, now) {
  if (!string.pluck) return null;
  const age = (now - string.pluck.time) / 1000;
  if (age > 1.2) {
    string.pluck = null;
    return null;
  }
  const env = Math.exp(-4 * age);
  return (s) => string.pluck.amp * env * Math.sin(s * 0.09 - age * 42);
}

function offsetPoint(p, sampled, i, amount) {
  const prev = sampled[Math.max(0, i - 1)];
  const next = sampled[Math.min(sampled.length - 1, i + 1)];
  const tx = next.x - prev.x;
  const ty = next.y - prev.y;
  const len = Math.hypot(tx, ty) || 1;
  return { x: p.x + (-ty / len) * amount, y: p.y + (tx / len) * amount };
}

function tracePath(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    const midX = (points[i - 1].x + points[i].x) / 2;
    const midY = (points[i - 1].y + points[i].y) / 2;
    ctx.quadraticCurveTo(points[i - 1].x, points[i - 1].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

export function drawDraft(ctx, points) {
  if (points.length < 2) {
    if (points.length === 1) {
      ctx.save();
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#6cf';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(points[0].x, points[0].y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return;
  }
  ctx.save();
  ctx.setLineDash([10, 8]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.shadowColor = '#6cf';
  ctx.shadowBlur = 16;
  ctx.lineWidth = 3;
  tracePath(ctx, simplifyPath(points));
  ctx.stroke();
  ctx.restore();
}

function simplifyPath(points) {
  const out = [points[0]];
  for (const p of points) {
    const last = out[out.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= 6) out.push(p);
  }
  return out;
}

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return Math.max(total, 1);
}

function resamplePath(points, length) {
  const count = Math.min(80, Math.max(8, Math.round(length / 12)));
  const step = length / (count - 1);
  const out = [{ ...points[0] }];
  let target = step;
  let acc = 0;
  for (let i = 1; i < points.length && out.length < count; i++) {
    const ax = points[i - 1].x;
    const ay = points[i - 1].y;
    const bx = points[i].x;
    const by = points[i].y;
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen === 0) continue;
    while (out.length < count && acc + segLen >= target) {
      const t = (target - acc) / segLen;
      out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t });
      target += step;
    }
    acc += segLen;
  }
  while (out.length < count) out.push({ ...points[points.length - 1] });
  return out;
}

function segmentsIntersect(p1, p2, p3, p4) {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return false;
}

function cross(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}
