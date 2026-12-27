/**
 * A motion, stored as progress (0 = start, 1 = destination) at evenly spaced
 * moments. Progress may leave 0..1: below 0 is anticipation, above 1 overshoot.
 */
export class Curve {
  /**
   * @param {ArrayLike<number>} samples progress values, first to last
   * @param {number} duration seconds
   * @param {number} [offset] where this curve starts relative to the take it came from
   */
  constructor(samples, duration, offset = 0) {
    this.samples = Float64Array.from(samples);
    this.duration = duration;
    this.offset = offset;
  }

  /** Sample any function of time into a curve. */
  static from(fn, duration, count = 241, offset = 0) {
    const s = new Float64Array(count);
    for (let i = 0; i < count; i++) s[i] = fn((i / (count - 1)) * duration);
    return new Curve(s, duration, offset);
  }

  /** Progress at `t` seconds. Rests at 0 before the start and 1 after the end. */
  at(t) {
    if (t <= 0) return 0;
    if (t >= this.duration) return 1;
    const s = this.samples;
    const x = (t / this.duration) * (s.length - 1);
    const i = Math.floor(x);
    return s[i] + (s[i + 1] - s[i]) * (x - i);
  }

  /** Progress per second at `t`. */
  velocity(t) {
    const h = this.duration / (this.samples.length - 1);
    return (this.at(t + h) - this.at(t - h)) / (2 * h);
  }

  /** The numbers a motion designer asks about. */
  stats() {
    let peak = 0, peakAt = 0, max = 1, maxAt = this.duration, min = 0, minAt = 0;
    const n = this.samples.length;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * this.duration;
      const p = this.samples[i];
      const v = Math.abs(this.velocity(t));
      if (v > peak) { peak = v; peakAt = t; }
      if (p > max) { max = p; maxAt = t; }
      if (p < min) { min = p; minAt = t; }
    }
    return { peak, peakAt, overshoot: max - 1, overshootAt: maxAt, windup: -min, windupAt: minAt };
  }
}

/** Largest and root-mean-square gap between two curves on a shared clock. */
export function distance(a, b) {
  const end = Math.max(a.offset + a.duration, b.offset + b.duration);
  const start = Math.min(a.offset, b.offset);
  let worst = 0, sum = 0;
  const n = 240;
  for (let i = 0; i <= n; i++) {
    const t = start + ((end - start) * i) / n;
    const d = Math.abs(a.at(t - a.offset) - b.at(t - b.offset));
    worst = Math.max(worst, d);
    sum += d * d;
  }
  return { worst, rms: Math.sqrt(sum / (n + 1)) };
}
