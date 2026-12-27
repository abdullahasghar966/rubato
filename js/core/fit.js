import { Curve } from './curve.js';
import { springAt, springCurve } from './spring.js';

/** Derivative-free minimiser (Nelder–Mead). Small, and good enough for 3–4 unknowns. */
export function minimise(f, start, step, iterations = 220) {
  const n = start.length;
  let simplex = [start.slice()];
  for (let i = 0; i < n; i++) {
    const p = start.slice();
    p[i] += step[i];
    simplex.push(p);
  }
  let pts = simplex.map((x) => ({ x, y: f(x) }));
  const blend = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  for (let it = 0; it < iterations; it++) {
    pts.sort((a, b) => a.y - b.y);
    if (pts[n].y - pts[0].y < 1e-12) break;
    const worst = pts[n];
    const mid = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) mid[j] += pts[i].x[j] / n;
    const tryAt = (k) => { const x = blend(mid, worst.x, k); return { x, y: f(x) }; };
    const mirrored = tryAt(-1);
    if (mirrored.y < pts[0].y) {
      const further = tryAt(-2);
      pts[n] = further.y < mirrored.y ? further : mirrored;
    } else if (mirrored.y < pts[n - 1].y) {
      pts[n] = mirrored;
    } else {
      const nearer = mirrored.y < worst.y ? tryAt(-0.5) : tryAt(0.5);
      if (nearer.y < Math.min(mirrored.y, worst.y)) pts[n] = nearer;
      else pts = pts.map((p, i) => { if (!i) return p; const x = blend(pts[0].x, p.x, 0.5); return { x, y: f(x) }; });
    }
  }
  pts.sort((a, b) => a.y - b.y);
  return pts[0];
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * The spring that best explains a performance: natural frequency, damping ratio
 * and a short delay, since a hand takes longer to get going than a spring does.
 */
export function fitSpring(curve) {
  const T = curve.duration;
  // Look well past the end, and care more there: a spring still drifting after
  // the hand has stopped feels slower than the hand was.
  const n = 110;
  const span = T * 1.8;
  const target = Array.from({ length: n + 1 }, (_, i) => curve.at((span * i) / n));
  const read = ([lw, z, d]) => ({ omega: Math.exp(clamp(lw, 0.7, 5)), zeta: clamp(z, 0.18, 2.2), delay: clamp(d, 0, T * 0.5) });
  const cost = (x) => {
    const s = read(x);
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      const t = (span * i) / n;
      const e = springAt(t - s.delay, s) - target[i];
      sum += e * e * (t > T ? 30 : 1);
    }
    // Hold the search inside the ranges `read` clamps to.
    const stray = Math.max(0, -x[2]) + Math.max(0, x[2] - T * 0.5) + Math.max(0, 0.18 - x[1]) + Math.max(0, x[1] - 2.2);
    return sum / n + stray * stray;
  };
  let best = null;
  for (const z of [0.45, 0.75, 1, 1.4]) {
    for (const d of [0.02, 0.2]) {
      const rough = minimise(cost, [Math.log(5 / T), z, d * T], [0.5, 0.25, T * 0.08]);
      // A second, smaller simplex shakes the first loose if it collapsed early.
      const r = minimise(cost, rough.x, [0.15, 0.1, T * 0.03]);
      if (!best || r.y < best.y) best = r;
    }
  }
  return read(best.x);
}

/** Solve a CSS cubic-bezier for progress at time fraction `x`. */
export function bezierAt(x, [x1, y1, x2, y2]) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let lo = 0, hi = 1, u = x;
  for (let i = 0; i < 24; i++) {
    const v = 1 - u;
    const bx = 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u;
    if (Math.abs(bx - x) < 1e-6) break;
    if (bx < x) lo = u; else hi = u;
    u = (lo + hi) / 2;
  }
  const v = 1 - u;
  return 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u;
}

/** Closest four-number CSS bezier over the same duration. */
export function fitBezier(curve) {
  const n = 60;
  const target = Array.from({ length: n + 1 }, (_, i) => curve.at((curve.duration * i) / n));
  const read = ([a, b, c, d]) => [clamp(a, 0, 1), clamp(b, -1.5, 2.5), clamp(c, 0, 1), clamp(d, -1.5, 2.5)];
  const cost = (p) => {
    const q = read(p);
    let sum = 0;
    for (let i = 0; i <= n; i++) sum += (bezierAt(i / n, q) - target[i]) ** 2;
    return sum / n + p.reduce((s, v, i) => s + (v - q[i]) ** 2, 0);
  };
  let best = null;
  for (const s of [[0.4, 0, 0.2, 1], [0.3, 1.2, 0.6, 1], [0.5, -0.1, 0.1, 1.1]]) {
    const r = minimise(cost, s, [0.2, 0.3, 0.2, 0.3], 260);
    if (!best || r.y < best.y) best = r;
  }
  return read(best.x);
}

export const bezierCurve = (b, duration, offset = 0) => Curve.from((t) => bezierAt(t / duration, b), duration, 241, offset);

/**
 * Fewest stops that stay within `tolerance` of the curve everywhere
 * (Ramer–Douglas–Peucker, measured vertically because that is what the eye sees).
 * @returns {{x:number, p:number}[]} x is the fraction of the duration
 */
export function toStops(curve, tolerance = 0.004) {
  const s = curve.samples;
  const last = s.length - 1;
  const keep = new Set([0, last]);
  const split = (a, b) => {
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const line = s[a] + ((s[b] - s[a]) * (i - a)) / (b - a);
      const d = Math.abs(s[i] - line);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance) { keep.add(at); split(a, at); split(at, b); }
  };
  split(0, last);
  return [...keep].sort((a, b) => a - b).map((i) => ({ x: i / last, p: s[i] }));
}

/** Turn stops back into a curve, to measure what an exported value really does. */
export function stopsCurve(stops, duration, offset = 0) {
  let k = 0;
  return Curve.from((t) => {
    const x = t / duration;
    while (k < stops.length - 2 && stops[k + 1].x < x) k++;
    const a = stops[k], b = stops[k + 1];
    return a.p + ((b.p - a.p) * (x - a.x)) / (b.x - a.x);
  }, duration, 241, offset);
}

export { springCurve };
