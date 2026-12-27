import { starterTakes, makeTake } from './core/takes.js';
import { shape } from './core/shape.js';
import { bezierCurve, toStops } from './core/fit.js';

/**
 * One shared state, one clock. Everything on the page is a pure function of
 * `app.curve` and `player`, which is why all of it can be scrubbed together.
 */
const listeners = new Map();
export const on = (name, fn) => { (listeners.get(name) ?? listeners.set(name, []).get(name)).push(fn); };
export const emit = (name, detail) => listeners.get(name)?.forEach((fn) => fn(detail));

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const DEFAULTS = { clean: 0.5, exaggerate: 0, tempo: 1 };
const MAX_OWN_TAKES = 4;

export const app = {
  takes: starterTakes(),
  take: null,
  settings: { ...DEFAULTS },
  /** The take after the three controls. */
  result: null,
  /** Compare mode swaps in the browser's default easing at the same length. */
  compare: false,
  count: 0,
  get curve() { return this.compare ? this.plain : this.result; },
};

export function reshape(patch = {}) {
  Object.assign(app.settings, patch);
  app.result = shape(app.take.hand, app.take.spring, app.settings);
  app.plain = bezierCurve([0.25, 0.1, 0.25, 1], app.result.duration, app.result.offset);
  // The page's own buttons and panels use the exported value, as proof it works.
  const root = document.documentElement.style;
  root.setProperty('--you', linearValue(app.result));
  root.setProperty('--you-time', `${Math.round(app.result.duration * 1000)}ms`);
  emit('shape');
}

export function chooseTake(take) {
  app.take = take;
  reshape({ ...DEFAULTS });
  player.restart();
  emit('take');
}

export function addTake(raw, wobble) {
  const take = makeTake(`Take ${++app.count}`, raw, wobble);
  const own = app.takes.filter((t) => !t.starter);
  if (own.length >= MAX_OWN_TAKES) app.takes.splice(app.takes.indexOf(own[0]), 1);
  app.takes.push(take);
  return take;
}

export const round = (x, d = 3) => String(+x.toFixed(d));
export function linearValue(curve, tolerance = 0.004) {
  return `linear(${toStops(curve, tolerance).map(({ x, p }, i, all) => {
    const end = i === 0 || i === all.length - 1;
    return end ? round(p) : `${round(p)} ${round(x * 100, 1)}%`;
  }).join(', ')})`;
}

/** Plays there, rests, plays back, rests. The playhead runs left to right both ways. */
export const player = {
  t: 0,
  back: false,
  playing: false,
  rest: 0.55,
  get value() { const p = app.curve.at(this.t); return this.back ? 1 - p : p; },
  /** Progress per second right now, so soft things can stretch even while scrubbing. */
  get velocity() { const v = this.t > 0 && this.t < app.curve.duration ? app.curve.velocity(this.t) : 0; return this.back ? -v : v; },
  tick(dt) {
    if (!this.playing) return;
    this.t += dt;
    if (this.t > app.curve.duration + this.rest) { this.t = 0; this.back = !this.back; }
    emit('play');
  },
  restart() { this.t = 0; this.back = false; emit('play'); },
  /** Start on the page's own initiative, which people who prefer less motion have declined. */
  invite() { if (!calm.matches) this.toggle(true); },
  toggle(playing = !this.playing) {
    if (playing === this.playing) return;
    this.playing = playing;
    if (playing && this.t >= app.curve.duration) { this.t = 0; }
    emit('playing');
    emit('play');
  },
  scrub(t) {
    this.toggle(false);
    this.back = false;
    this.t = Math.min(app.curve.duration, Math.max(0, t));
    emit('play');
  },
};

/** Things that need the frame clock register here; one rAF drives them all. */
const animated = new Set();
export const eachFrame = (fn) => { animated.add(fn); return () => animated.delete(fn); };
export function startClock() {
  let last = performance.now();
  const frame = (now) => {
    // Clamp so a background tab does not return to a giant leap.
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    player.tick(dt);
    for (const fn of animated) fn(dt, now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Drive `fn(progress)` along a curve. Resolves true when finished, false when stopped. */
export function tween(curve, seconds, fn) {
  let stop;
  const done = new Promise((resolve) => {
    if (calm.matches) { fn(1); resolve(true); stop = () => {}; return; }
    let t = 0;
    const off = eachFrame((dt) => {
      t += dt / seconds;
      fn(t >= 1 ? 1 : curve.at(t * curve.duration));
      if (t >= 1) { off(); resolve(true); }
    });
    stop = () => { off(); resolve(false); };
  });
  return { done, stop };
}
