import { app, on, emit, player, eachFrame, tween, calm, addTake, chooseTake } from '../app.js';
import { createRenderer, SheetList } from '../gl/sheets.js';
import { IDENTITY, axisAngle, multiply, normalise, slerp, angleBetween, toMatrix } from '../gl/rotation.js';
import { stepSpring } from '../core/spring.js';
import { Headline } from './headline.js';
import { sound } from './sound.js';

const $ = (s, el = document) => el.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

const buzz = (ms) => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); };

/**
 * The stage is a space with three axes: across (progress), up (lanes) and
 * towards you (time). Face-on you see the motion. Turn it and you see how it
 * unfolds. The turn about (1,1,1) puts time left-to-right and progress
 * upwards, which is an ordinary easing graph of the very same object.
 */
export const VIEWS = {
  front: IDENTITY,
  angle: multiply(axisAngle([1, 0, 0], 24), axisAngle([0, 1, 0], 45)),
  graph: axisAngle([1, 1, 1], 120),
};

const SHEETS_PER_SECOND = 120;
const FILM = 0.5;           // pigment in one exposure
const SOLID = 9;            // pigment in the sheet you hold

export class Stage {
  constructor(root) {
    this.root = root;
    this.renderer = createRenderer($('#sheets', root));
    this.lines = $('#lines', root).getContext('2d');
    this.labels = $('.labels', root);
    this.tile = $('#tile', root);
    this.target = $('.target', root);
    this.headline = new Headline($('.headline', root));
    this.list = new SheetList();
    this.night = false;

    this.mode = 'idle';       // idle | hand | glide | study
    this.q = IDENTITY;
    this.view = 'front';
    this.lanes = 0;           // 0 one lane, 1 hand and result side by side
    this.gather = 0;          // 0 spread through time, 1 collected back at the start
    this.p = 0;
    this.lift = 0;            // vertical give under the finger, px
    this.raw = [];
    this.run = 0;             // cancels stale choreography

    this.bindHand();
    this.bindKeys();
    this.bindOrbit();
    eachFrame((dt) => this.tick(dt));
    on('play', () => { this.dirty = true; });
    on('shape', () => { this.dirty = true; if (this.mode === 'study') this.headline.setCurve(app.curve); });
    this.renderer.onrestore = () => { this.dirty = true; };
    new ResizeObserver(() => this.resize()).observe(root);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.dirty = true; }).observe(root);
  }

  async start() {
    await this.headline.ready();
    this.started = true;
    this.resize();
    this.root.classList.add('ready');
  }

  resize() {
    if (!this.started) return;
    const W = this.root.clientWidth, H = this.root.clientHeight;
    const narrow = W <= 760;         // matches the stacked layout in the stylesheet
    const phone = W < 520;
    const gutter = narrow ? 16 : Math.max(28, W * 0.028);
    this.W = W; this.H = H;
    const top = 64, bottom = narrow ? 150 : 118;
    const room = H - top - bottom;
    this.headline.layout(W - gutter * 2, room, phone);
    const y = top + Math.max(0, (room - this.headline.height) / 2);
    this.headline.el.style.transform = `translate(${gutter}px,${y}px)`;
    this.s = phone ? Math.min(W * 0.27, room * 0.26) : clamp(Math.min(W * 0.15, room * 0.42), 84, 230);
    this.x0 = gutter + this.s / 2;
    this.L = W - gutter * 2 - this.s;
    this.cy = y + this.headline.height / 2;
    this.radius = 100 * 0.17;   // percent of half-width, so it scales with the sheet
    // Where the turned sculpture may sit: clear of the readout and the controls.
    this.frame = narrow
      ? { x: gutter + 6, y: 226, w: W - gutter * 2 - 12, h: H - 226 - 278 }
      : { x: W * 0.06, y: 128, w: W * 0.88, h: H - 128 - 146 };
    const ratio = Math.min(2, Math.max(1, devicePixelRatio || 1));
    this.renderer.resize(W, H, W * H * ratio * ratio > 9e6 ? 1.5 : ratio);
    const c = this.lines.canvas, dpr = Math.min(2, devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    this.dpr = dpr;
    for (const el of [this.tile, this.target]) {
      el.style.width = el.style.height = `${this.s}px`;
      el.style.borderRadius = `${this.s * 0.085}px`;
    }
    this.target.style.transform = `translate(${this.x0 + this.L - this.s / 2}px,${this.cy - this.s / 2}px)`;
    this.dirty = true;
  }

  // ——— Performing ———————————————————————————————————————————————

  bindHand() {
    const { tile } = this;
    let grab = null;
    const read = (e) => {
      const p = (e.clientX - grab.dx - this.root.getBoundingClientRect().left - this.x0) / this.L;
      // The destination is slightly magnetic, so landing does not need surgery.
      const gap = p - 1;
      return { t: e.timeStamp / 1000, p: 1 + gap * smooth(Math.abs(gap) / 0.035) };
    };
    tile.addEventListener('pointerdown', (e) => {
      if (e.button || this.mode === 'study') return;
      e.preventDefault();
      tile.focus({ preventScroll: true });
      this.begin();
      try { tile.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      const box = this.root.getBoundingClientRect();
      grab = { id: e.pointerId, dx: e.clientX - box.left - this.x0 - this.p * this.L, y: e.clientY };
      this.record(read(e));
    });
    tile.addEventListener('pointermove', (e) => {
      if (!grab || e.pointerId !== grab.id || this.mode !== 'hand') return;
      const dy = grab.y - e.clientY;
      this.lift = (Math.sign(dy) * 70 * Math.abs(dy)) / (Math.abs(dy) + 160);
      // Pointers report faster than the screen draws; keep every reading.
      const all = e.getCoalescedEvents?.() ?? [];
      for (const c of all.length ? all : [e]) this.record(read(c));
      const last = this.raw[this.raw.length - 1];
      if (Math.abs(last.p - 1) > 0.012) this.landed = 0;
      else if (!this.landed) this.landed = last.t;
    });
    const release = (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      grab = null;
      if (this.mode === 'hand') this.letGo(e.timeStamp / 1000);
    };
    tile.addEventListener('pointerup', release);
    tile.addEventListener('pointercancel', release);
  }

  /** Hold → to push, ← to wind up. A keyboard can perform too. */
  bindKeys() {
    this.held = new Set();
    this.tile.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft'].includes(e.key) || this.mode === 'study') return;
      e.preventDefault();
      if (this.mode !== 'hand') { this.begin(); this.push = { v: 0, t: performance.now() / 1000 }; this.record({ t: this.push.t, p: this.p }); }
      this.held.add(e.key);
    });
    const up = (e) => {
      if (!this.push || (e.key && !this.held.has(e.key))) return;
      this.held.delete(e.key);
      if (!this.held.size) { this.push = null; if (this.mode === 'hand') this.letGo(); }
    };
    this.tile.addEventListener('keyup', up);
    this.tile.addEventListener('blur', () => { this.held.clear(); up({}); });
  }

  /** Interrupts anything, including the opening demonstration. */
  begin() {
    this.run++;
    this.camera?.stop();
    this.flow?.stop();
    this.q = IDENTITY; this.view = 'front';
    this.mode = 'hand';
    this.lanes = 0; this.gather = 0; this.lift = 0; this.p = 0;
    this.raw = []; this.lifts = []; this.landed = 0;
    this.headline.relax();
    this.root.dataset.mode = 'hand';
    buzz(8);
    emit('begin');
  }

  record({ t, p }) {
    const last = this.raw[this.raw.length - 1];
    if (last && t <= last.t) return;
    this.raw.push({ t, p });
    this.lifts.push(this.lift);
    if (last) {
      const v = (p - last.p) / Math.max(0.004, t - last.t);
      this.headline.imprint(last.p, p, v);
      sound.travel(last.p, p, v);
    }
    this.p = p;
    this.dirty = true;
  }

  speedNow() {
    const last = this.raw[this.raw.length - 1];
    const first = this.raw.find((s) => s.t > last.t - 0.06) ?? this.raw[0];
    return last.t > first.t ? (last.p - first.p) / (last.t - first.t) : 0;
  }

  letGo(at = this.raw[this.raw.length - 1].t) {
    const last = this.raw[this.raw.length - 1];
    // A pause before letting go means the speed is spent.
    const v = at - last.t > 0.08 ? 0 : this.speedNow();
    this.live = { x: this.p, v: clamp(v, -14, 14) };
    this.mode = 'glide';
    this.root.dataset.mode = 'glide';
    this.goal = this.p < 0.1 && v < 0.6 ? 0 : 1;
    // Catch a faster throw with a stiffer spring: it lands sooner, not further.
    this.catch = { omega: clamp(10 + Math.abs(v) * 1.1, 10, 22), zeta: 0.78 };
  }

  glide(dt) {
    let { t } = this.raw[this.raw.length - 1];
    for (let left = dt; left > 1e-5; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      stepSpring(this.live, this.goal, this.catch, h);
      t += h;
      this.record({ t, p: this.live.x });
    }
    this.lift *= Math.exp(-dt * 12);
    if (Math.abs(this.live.x - this.goal) < 0.0025 && Math.abs(this.live.v) < 0.03) this.finish();
  }

  finish() {
    if (this.goal === 0) { this.idle(); emit('missed'); return; }
    this.goal = 1;
    this.push = null;
    const { raw, lifts } = this;
    const t0 = raw[0].t;
    const samples = raw.map((s) => ({ t: s.t - t0, p: s.p }));
    const total = samples[samples.length - 1].t;
    const scale = this.s;
    const wobble = (u) => (lifts[Math.round(clamp(u, 0, 1) * (lifts.length - 1))] ?? 0) / scale;
    if (total < 0.05) return this.idle();
    buzz(14);
    this.p = 1;
    chooseTake(addTake(samples, wobble));
    emit('recorded');
  }

  // ——— Choreography ————————————————————————————————————————————

  /** Put the sheet back at the start, ready to perform. */
  async idle(quick = false) {
    const run = ++this.run;
    player.toggle(false);
    this.root.dataset.mode = 'idle';
    if (this.mode === 'study') {
      if (!quick) this.turn('front');
      this.flow?.stop();
      const { lanes } = this;
      this.flow = tween(app.result, 0.55, (k) => { this.gather = k; this.lanes = lanes * (1 - Math.min(1, k)); this.dirty = true; });
      await this.flow.done;
    } else {
      const from = this.p;
      this.flow?.stop();
      this.flow = tween(app.result, 0.4, (k) => { this.p = from * (1 - k); this.dirty = true; });
      await this.flow.done;
    }
    if (run !== this.run) return;
    this.camera?.stop();
    this.mode = 'idle'; this.q = IDENTITY; this.view = 'front';
    this.p = 0; this.lift = 0; this.raw = []; this.gather = 0; this.lanes = 0;
    this.headline.relax();
    this.dirty = true;
    emit('view');
  }

  /** Show the current take. The camera moves with the take's own easing. */
  async study(view = 'angle', pause = 0) {
    const run = ++this.run;
    const fresh = this.mode !== 'study';
    this.flow?.stop();
    this.mode = 'study';
    this.root.dataset.mode = 'study';
    this.gather = 0;
    this.headline.setCurve(app.curve);
    this.dirty = true;
    if (pause) await new Promise((r) => setTimeout(r, pause));
    if (run !== this.run) return;
    const from = fresh ? 0 : this.lanes;
    this.flow = tween(app.result, Math.max(0.6, app.result.duration * 1.2), (k) => { this.lanes = mix(from, 1, k); this.dirty = true; });
    this.turn(view);
  }

  turn(view) {
    this.camera?.stop();
    this.view = view;
    this.root.dataset.view = view;
    emit('view');
    const from = this.q, to = VIEWS[view];
    this.camera = tween(app.result, Math.max(0.75, app.result.duration * 1.5), (k) => { this.q = k === 1 ? to : slerp(from, to, k); this.dirty = true; });
    return this.camera.done;
  }

  /** The opening: perform once, turn to show what was made, hand it over. */
  async demonstrate() {
    if (calm.matches) return emit('demonstrated');
    let run = ++this.run;
    const alive = () => run === this.run;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(350);
    if (!alive()) return emit('demonstrated');
    this.mode = 'demo';
    this.root.dataset.mode = 'demo';
    this.raw = []; this.lifts = [];
    const { hand } = app.take;
    this.flow = tween({ at: (x) => x, duration: 1 }, hand.duration, (k) => {
      const t = k * hand.duration;
      this.record({ t: t + 1e-6, p: hand.at(t) });
    });
    await this.flow.done;
    if (!alive()) return emit('demonstrated');
    await wait(260);
    if (!alive()) return emit('demonstrated');
    // From here, touching anything means "leave it with me".
    let touched = false;
    const touch = () => { touched = true; };
    addEventListener('pointerdown', touch, true);
    addEventListener('keydown', touch, true);
    await this.study('angle');
    run = this.run;             // `study` starts a new run; this is still ours
    await wait(2600);
    removeEventListener('pointerdown', touch, true);
    removeEventListener('keydown', touch, true);
    if (alive() && !touched) await this.idle();
    emit('demonstrated');
  }

  // ——— Looking around ———————————————————————————————————————————

  bindOrbit() {
    let last = null;
    this.root.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'study' || e.button || e.target.closest('button, input, label, a')) return;
      last = { x: e.clientX, y: e.clientY, id: e.pointerId };
      this.camera?.stop();
    });
    addEventListener('pointermove', (e) => {
      if (!last || e.pointerId !== last.id || this.mode !== 'study') return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      if (!last.moved && Math.hypot(dx, dy) < 4) return;
      last.moved = true;
      last.x = e.clientX; last.y = e.clientY;
      this.q = normalise(multiply(multiply(axisAngle([0, 1, 0], dx * 0.3 + 1e-9), axisAngle([1, 0, 0], dy * 0.3 + 1e-9)), this.q));
      this.root.classList.add('turning');
      if (this.view) { this.view = null; emit('view'); }
      this.dirty = true;
    });
    const end = () => { last = null; this.root.classList.remove('turning'); };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }

  // ——— Drawing ————————————————————————————————————————————————

  tick(dt) {
    if (!this.started) return;
    if (this.mode === 'glide') this.glide(dt);
    if (this.mode === 'hand') {
      const now = performance.now() / 1000;
      if (this.push) {
        const pull = (this.held.has('ArrowRight') ? 11 : 0) - (this.held.has('ArrowLeft') ? 5 : 0);
        this.push.v = clamp(this.push.v + pull * dt, -1.2, 7);
        const p = Math.max(-0.12, this.p + this.push.v * dt);
        this.record({ t: this.raw[this.raw.length - 1].t + dt, p });
        if (p > 0.72) { this.live = { x: p, v: this.push.v }; this.push = null; this.held.clear(); this.letGo(); this.live.v = Math.max(this.live.v, 0); }
      } else if (this.landed && now - this.landed > 0.16) {
        // It has arrived and stayed. No need to wait for the finger to lift.
        this.goal = 1;
        this.finish();
      }
    }
    if (this.dirty && this.visible !== false) { this.dirty = false; this.draw(); }
  }

  /** World → stage pixels, for the view that `draw` just set up. */
  project(x, y, z) {
    const { m, pivot, shift, scale } = this.eye;
    const a = x - pivot[0], b = y - pivot[1], c = z - pivot[2];
    return [
      (m[0] * a + m[1] * b + m[2] * c) * scale + shift[0] + this.W / 2,
      this.H / 2 - ((m[3] * a + m[4] * b + m[5] * c) * scale + shift[1]),
    ];
  }

  look() {
    const m = toMatrix(this.q);
    const study = this.mode === 'study';
    const turned = smooth(angleBetween(this.q, IDENTITY) / 34);
    const { s, L } = this;
    const hand = app.take.hand, result = app.result;
    const T = study ? Math.max(hand.duration, result.offset + result.duration) : 0;
    // As a graph, give time the width it deserves.
    const wide = clamp(1 - angleBetween(this.q, VIEWS.graph) / 40, 0, 1);
    const roomy = (this.L * clamp((this.frame.w / this.frame.h) * 0.92, 0.7, 2.3)) / Math.max(T, 0.1);
    this.perSecond = mix(this.L * 0.95, roomy, smooth(wide));
    const D = T * this.perSecond;
    const pivot = [L / 2, 0, D / 2];
    let scale = 1, shift = [this.x0 + L / 2 - this.W / 2, this.H / 2 - this.cy];
    if (turned > 0) {
      const f = this.frame;
      let lo = [1e9, 1e9], hi = [-1e9, -1e9];
      const include = (x, y, z) => {
        const a = x - pivot[0], c = z - pivot[2];
        const px = m[0] * a + m[1] * y + m[2] * c, py = m[3] * a + m[4] * y + m[5] * c;
        lo = [Math.min(lo[0], px), Math.min(lo[1], py)]; hi = [Math.max(hi[0], px), Math.max(hi[1], py)];
      };
      // Walk both ribbons, then add the corners of the floor.
      for (const [curve, lane] of [[hand, 1], [app.curve, -1]]) {
        for (let i = 0; i <= 24; i++) {
          const t = (i / 24) * curve.duration;
          const x = curve.at(t) * L, z = (t + curve.offset) * this.perSecond;
          for (const e of [-s / 2, s / 2]) for (const y of [0.05, 1.06]) include(x + e, y * lane * s, z);
        }
      }
      for (const x of [0, L]) for (const z of [0, D]) include(x, -s * 1.12, z);
      const fit = Math.min(f.w / (hi[0] - lo[0]), f.h / (hi[1] - lo[1]), 1.4);
      const cx = f.x + f.w / 2 - this.W / 2, cy = this.H / 2 - (f.y + f.h / 2);
      scale = mix(1, fit, turned);
      shift = [mix(shift[0], cx - ((lo[0] + hi[0]) / 2) * fit, turned), mix(shift[1], cy - ((lo[1] + hi[1]) / 2) * fit, turned)];
    }
    // Long takes get wider spacing, not more film: 80 sheets a lane is plenty.
    this.rate = Math.min(SHEETS_PER_SECOND, 80 / Math.max(T, 0.1));
    this.eye = { m, pivot, shift, scale, turned, T, D };
  }

  compose() {
    const { list, s, L, gather } = this;
    list.clear();
    const keep = 1 - Math.min(1, Math.max(0, gather));
    if (this.mode === 'study') {
      const { T } = this.eye;
      const { hand, wobble } = app.take, result = app.curve;
      const { rate } = this;
      const gap = s * 0.55 * this.lanes;
      const squeeze = 1 - gather;
      const film = FILM * (SHEETS_PER_SECOND / rate) ** 0.6 * (0.15 + 0.85 * keep);
      const n = Math.round(T * rate);
      const loose = 1 - app.settings.clean;
      for (let i = 0; i <= n; i++) {
        const t = i / rate, z = t * this.perSecond * squeeze;
        const w = wobble(t / hand.duration) * s;
        if (t <= hand.duration + 1 / rate) list.add(hand.at(t) * L * squeeze, gap + w * keep, z, film, 0);
        const u = t - result.offset;
        if (this.lanes > 0.001 && u >= -1 / rate && u <= result.duration + 1 / rate) {
          list.add(result.at(u) * L * squeeze, -gap + w * loose * keep, z, 0, film * Math.min(1, this.lanes));
        }
      }
      // The sheet riding through its own history.
      const t = player.t + Math.min(0, result.offset);
      const solid = mix(2.2, SOLID, 1 - keep);
      list.add(hand.at(Math.min(t, T)) * L * squeeze, gap, Math.min(t, T) * this.perSecond * squeeze, solid, 0, 1.6, 1 + 0.04 * keep);
      this.moving = 1;
      if (keep > 0) {
        this.moving = 2;
        const u = Math.min(player.t, result.duration);
        list.add(result.at(u) * L * squeeze, -gap, (u + result.offset) * this.perSecond * squeeze, 0, 2.2 * keep * Math.min(1, Math.max(0, this.lanes)), 1.6, 1.04);
      }
      return;
    }
    // Performing: one exposure every 1/120 s of what the hand has done so far.
    const { raw } = this;
    if (raw.length > 1) {
      let k = 0;
      const end = raw[raw.length - 1].t;
      const rate = Math.min(SHEETS_PER_SECOND, 800 / Math.max(0.1, end - raw[0].t));
      let still = 0;
      let last = -9;
      for (let t = raw[0].t; t < end; t += 1 / rate) {
        while (k < raw.length - 2 && raw[k + 1].t < t) k++;
        const a = raw[k], b = raw[k + 1], f = clamp((t - a.t) / (b.t - a.t), 0, 1);
        const p = mix(a.p, b.p, f);
        // Waiting is not moving: stop stacking film once a spot is opaque.
        still = Math.abs(p - last) < 0.0006 ? still + 1 : 0;
        last = p;
        if (still < 10) list.add(p * L, mix(this.lifts[k], this.lifts[k + 1], f), 0, FILM, 0);
      }
    }
    list.add(this.p * L, this.lift, 0, SOLID, 0);
  }

  /** Everything that shapes the ribbons but not the sheets riding along them. */
  stillKey() {
    const { clean, exaggerate, tempo } = app.settings;
    return [...this.q, this.lanes, this.gather, app.take.id, clean, exaggerate, tempo, app.compare, this.W, this.H].join();
  }

  draw() {
    this.look();
    this.compose();
    const { m, pivot, shift, scale, turned } = this.eye;
    this.renderer.draw(this.list, {
      matrix: m, pivot, shift, scale, night: this.night, radius: this.radius,
      half: [this.s / 2, this.s / 2, (this.perSecond / this.rate) * 0.34],
    }, this.mode === 'study' ? this.moving : 0, this.mode === 'study' ? this.stillKey() : null);
    const x = this.x0 + this.p * this.L - this.s / 2;
    this.tile.style.transform = `translate(${x}px,${this.cy - this.lift - this.s / 2}px)`;
    this.headline.el.style.opacity = 1 - turned;
    this.root.style.setProperty('--turned', turned.toFixed(3));
    this.annotate();
  }

  /** Axes and measurements, drawn in the same space as the film. */
  annotate() {
    const c = this.lines, { turned, T, D } = this.eye;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    const show = this.mode === 'study' ? turned * (1 - clamp(this.gather, 0, 1)) : 0;
    this.labels.style.opacity = show;
    if (show < 0.01) return;
    const { L, s } = this;
    const ink = this.night ? '255,255,255' : '16,17,20';
    const y = -s * 1.12;
    const line = (a, b, alpha, width = 1) => {
      c.strokeStyle = `rgba(${ink},${alpha * show})`;
      c.lineWidth = width;
      c.beginPath(); c.moveTo(...this.project(...a)); c.lineTo(...this.project(...b)); c.stroke();
    };
    line([0, y, 0], [0, y, D], 0.75);
    line([L, y, 0], [L, y, D], 0.75);
    const step = this.perSecond * 0.1;
    const [ax, ay] = this.project(0, y, 0), [bx, by] = this.project(0, y, step);
    const gap = Math.hypot(bx - ax, by - ay);
    const every = gap > 44 ? 1 : gap > 22 ? 2 : 5;
    let used = 0;
    const label = (text, at, dx, dy) => {
      const el = this.labels.children[used] ?? this.labels.appendChild(document.createElement('span'));
      used++;
      el.textContent = text;
      const half = 4 + text.length * 4.2;
      const left = clamp(at[0] + dx, half, this.W - half);
      el.style.transform = `translate(${left.toFixed(1)}px,${(at[1] + dy).toFixed(1)}px) translate(-50%,-50%)`;
      el.hidden = false;
    };
    for (let i = 0; i * 0.1 <= T + 0.001; i++) {
      line([0, y, i * step], [L, y, i * step], i % every ? 0.07 : 0.16);
      // Set the numbers just outside the start line, wherever that is on screen.
      if (i % every === 0) {
        const at = this.project(0, y, i * step), out = this.project(-1, y, i * step);
        const l = Math.hypot(out[0] - at[0], out[1] - at[1]) || 1;
        const push = 20;
        label(i ? `${i * 100}` : '0 ms', at, ((out[0] - at[0]) / l) * push, ((out[1] - at[1]) / l) * push);
      }
    }
    const { overshoot, overshootAt } = app.curve.stats();
    if (overshoot > 0.012) {
      const z = (overshootAt + app.curve.offset) * this.perSecond;
      const at = this.project((1 + overshoot) * L + s / 2, -s * 0.55, z);
      const out = this.project((1 + overshoot) * L + s / 2 + 1, -s * 0.55, z);
      const l = Math.hypot(out[0] - at[0], out[1] - at[1]) || 1;
      const dx = ((out[0] - at[0]) / l), dy = ((out[1] - at[1]) / l);
      c.strokeStyle = `rgba(${ink},${0.75 * show})`;
      c.beginPath(); c.moveTo(at[0] + dx * 5, at[1] + dy * 5); c.lineTo(at[0] + dx * 26, at[1] + dy * 26); c.stroke();
      label(`${Math.round(overshoot * 100)}% past`, at, dx * 26 + (dx > 0.5 ? 34 : 0), dy * 40);
    }
    for (let i = used; i < this.labels.children.length; i++) this.labels.children[i].hidden = true;
  }
}
