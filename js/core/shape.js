import { Curve } from './curve.js';
import { springCurve } from './spring.js';

/**
 * Turn raw pointer samples into a performance: smooth out sensor jitter, drop
 * the stillness either side, and pin the ends to exactly 0 and 1.
 * @param {{t:number, p:number}[]} raw seconds and progress, in order
 */
export function perform(raw) {
  const pts = raw.filter((s, i) => i === 0 || s.t > raw[i - 1].t);
  // Slow or stuttering pointers need a wider window to see enough neighbours.
  const gaps = pts.slice(1).map((s, i) => s.t - pts[i].t).sort((a, b) => a - b);
  const sigma = Math.min(0.045, Math.max(0.013, 1.2 * gaps[Math.floor(gaps.length * 0.8)]));
  const first = pts[0].t, last = pts[pts.length - 1].t;

  // Local quadratic regression: smooths like a blur but keeps peaks at full height.
  let from = 0;
  const smooth = (t) => {
    while (from < pts.length - 1 && pts[from].t < t - sigma * 3) from++;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
    for (let i = from; i < pts.length && pts[i].t < t + sigma * 3; i++) {
      const d = (pts[i].t - t) / sigma;
      const w = Math.exp(-0.5 * d * d);
      s0 += w; s1 += w * d; s2 += w * d * d; s3 += w * d ** 3; s4 += w * d ** 4;
      y0 += w * pts[i].p; y1 += w * d * pts[i].p; y2 += w * d * d * pts[i].p;
    }
    const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
    if (Math.abs(det) > 1e-3 * s0 ** 3) return (y0 * (s2 * s4 - s3 * s3) - s1 * (y1 * s4 - s3 * y2) + s2 * (y1 * s3 - s2 * y2)) / det;
    // Too few neighbours for a parabola (a dropped frame): join the dots.
    let i = pts.findIndex((q) => q.t >= t);
    if (i <= 0) return i === 0 ? pts[0].p : pts[pts.length - 1].p;
    const a = pts[i - 1], b = pts[i];
    return a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
  };

  const n = Math.max(24, Math.ceil((last - first) * 480));
  const dense = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) dense[i] = smooth(first + ((last - first) * i) / n);
  const curve = trim(dense, last - first, 0);
  // The performance defines its own clock: `lead` is the stillness that was cut.
  curve.lead = curve.offset;
  curve.offset = 0;
  return curve;
}

/** Cut stillness from both ends, then spread the tiny leftover error along the curve. */
function trim(s, duration, offset, eps = 0.004) {
  const n = s.length - 1;
  let a = 0, b = n;
  while (a < n - 2 && Math.abs(s[a + 1]) < eps) a++;
  while (b > a + 2 && Math.abs(s[b - 1] - 1) < eps) b--;
  const T = ((b - a) / n) * duration;
  const e0 = s[a], e1 = s[b] - 1;
  return Curve.from((t) => {
    const u = t / T;
    const x = a + u * (b - a);
    const i = Math.min(b - 1, Math.floor(x));
    return s[i] + (s[i + 1] - s[i]) * (x - i) - e0 * (1 - u) - e1 * u;
  }, T, 241, offset + (a / n) * duration);
}

/**
 * Apply the three controls to a performance.
 *  clean       0..1  hand → the spring that best explains it
 *  exaggerate  0..1  more wind-up and follow-through
 *  tempo       ×     1 is as performed, 2 is twice as fast
 *
 * Exaggeration is the "cartoon animation filter" (Wang, Drucker, Agrawala and
 * Cohen, SIGGRAPH 2006): subtract a smoothed copy of the acceleration, and
 * anticipation and overshoot appear where an animator would draw them.
 */
export function shape(hand, spring, { clean, exaggerate, tempo }) {
  const ideal = springCurve(spring, spring.delay);
  const mixAt = (t) => {
    const h = hand.at(t);
    return clean === 0 ? h : h + (ideal.at(t - ideal.offset) - h) * clean;
  };
  const end = clean === 0 ? hand.duration : Math.max(hand.duration, ideal.offset + ideal.duration);

  let out;
  if (exaggerate < 0.005) {
    const n = 480;
    out = trim(Float64Array.from({ length: n + 1 }, (_, i) => mixAt((end * i) / n)), end, 0, clean === 0 ? 0 : 0.0035);
  } else {
    const sigma = hand.duration * 0.13;
    const pad = sigma * 3;
    const span = end + pad * 2;
    const n = 420;
    const dt = span / n;
    const base = Float64Array.from({ length: n + 1 }, (_, i) => mixAt(i * dt - pad));
    const r = Math.ceil((sigma * 3) / dt);
    const kernel = Array.from({ length: r + 1 }, (_, i) => Math.exp(-0.5 * ((i * dt) / sigma) ** 2));
    const total = kernel.reduce((s, k, i) => s + (i ? 2 * k : k), 0);
    // Hands start sharply and land softly, so an even gain would be nearly all
    // wind-up. Weight it towards the landing.
    const gain = (p) => exaggerate * (0.7 + 2.3 * Math.min(1, Math.max(0, p)) ** 2);
    const sharp = base.map((v, i) => {
      let blur = 0;
      for (let j = -r; j <= r; j++) blur += kernel[Math.abs(j)] * (i + j < 0 ? 0 : i + j > n ? 1 : base[i + j]);
      return v + gain(v) * (v - blur / total);
    });
    out = trim(sharp, span, -pad, 0.0035);
  }
  out.duration /= tempo;
  out.offset /= tempo;
  return out;
}
