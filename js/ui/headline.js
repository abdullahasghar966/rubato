import { eachFrame, calm } from '../app.js';

/**
 * The headline is set by the motion. Each letter is as wide as the sheet was
 * fast when it crossed that letter, using the typeface's own width axis, so
 * stems keep their weight while the words stretch and crowd.
 */
const STRETCH = [50, 75, 100, 150, 200];
// Every new width is a new font to the browser, at about a millisecond each. Snap to
// a few that stay cached, and let a scale of a percent or two hide the steps.
const STEP = 6;

export class Headline {
  constructor(el) {
    this.el = el;
    this.text = { wide: ['Move it like', 'you mean it'], tall: ['Move', 'it like', 'you', 'mean it'] };
    this.speed = new Float64Array(64).fill(0.5);
    this.lines = [];
    this.moving = false;
    eachFrame((dt) => this.tick(dt));
  }

  async ready() {
    try { await Promise.race([document.fonts.load('700 80px "Science Gothic"', 'Move'), new Promise((r) => setTimeout(r, 2500))]); } catch { /* fall back */ }
    this.measure();
  }

  /** Advance width of every letter used, in em, at five settings of the width axis. */
  measure() {
    const probe = document.createElement('div');
    probe.className = 'headline probe';
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:200px;white-space:pre;width:max-content;height:auto';
    document.body.append(probe);
    this.advance = {};
    for (const ch of new Set(this.text.wide.join(''))) {
      this.advance[ch] = STRETCH.map((w) => {
        probe.style.fontStretch = `${w}%`;
        // Doubling and subtracting cancels side effects of measuring one glyph.
        probe.textContent = ch.repeat(10);
        return probe.getBoundingClientRect().width / 2000;
      });
    }
    probe.remove();
  }

  widthAt(ch, stretch) {
    let i = 0;
    while (i < STRETCH.length - 2 && STRETCH[i + 1] < stretch) i++;
    const a = this.advance[ch];
    return a[i] + ((a[i + 1] - a[i]) * (stretch - STRETCH[i])) / (STRETCH[i + 1] - STRETCH[i]);
  }

  layout(width, height, narrow) {
    const text = narrow ? this.text.tall : this.text.wide;
    const natural = (line) => [...line].reduce((s, ch) => s + this.advance[ch][2], 0);
    const longest = Math.max(...text.map(natural));
    const leading = narrow ? 0.9 : 0.98;
    this.width = width;
    this.size = Math.min((width / longest) * 1.12, height / (text.length * leading));
    this.height = this.size * leading * text.length;
    this.el.style.fontSize = `${this.size}px`;
    this.el.style.height = `${this.height}px`;
    this.el.replaceChildren();
    this.lines = text.map((line, row) => {
      const y = row * this.size * leading;
      return [...line].map((ch) => {
        const span = document.createElement('span');
        span.textContent = ch;
        if (ch !== ' ') this.el.append(span);
        return { ch, span, y, w: 0, goal: 0, x: 0 };
      });
    });
    this.aim();
    for (const l of this.lines.flat()) l.w = l.goal;
    this.place();
  }

  /** Learn the speed at each point of the crossing from a finished curve. */
  setCurve(curve) {
    const n = this.speed.length;
    const fastest = new Float64Array(n);
    for (let i = 0; i <= 400; i++) {
      const t = (i / 400) * curve.duration;
      const bin = Math.round(curve.at(t) * (n - 1));
      if (bin >= 0 && bin < n) fastest[bin] = Math.max(fastest[bin], Math.abs(curve.velocity(t)));
    }
    for (let i = 1; i < n; i++) if (!fastest[i]) fastest[i] = fastest[i - 1];
    for (let i = 0; i < n; i++) this.speed[i] = Headline.feel(fastest[i]);
    this.aim();
  }

  /** Learn it live, as the sheet passes. */
  imprint(from, to, velocity) {
    const n = this.speed.length - 1;
    const a = Math.max(0, Math.floor(Math.min(from, to) * n)), b = Math.min(n, Math.ceil(Math.max(from, to) * n));
    for (let i = a; i <= b; i++) this.speed[i] = Headline.feel(Math.abs(velocity));
    // Pointers can report several times a frame. Re-aim once, when it is drawn.
    this.stale = true;
  }

  relax() { this.speed.fill(0.42); this.aim(); }

  static feel(v) { return v / (v + 2.6); }

  aim() {
    if (!this.lines.length) return;
    const n = this.speed.length - 1;
    for (const line of this.lines) {
      const want = line.map((l, i) => {
        const at = this.speed[Math.round(((i + 0.5) / line.length) * n)];
        const [thin, , mid, , wide] = this.advance[l.ch];
        const w = mid * (l.ch === ' ' ? 0.6 + 0.5 * at : 0.42 + 1.75 * at * at + 0.25 * at);
        return { w: w * this.size, min: thin * this.size, max: wide * this.size };
      });
      // Share the line's width out in proportion, respecting what the axis can do.
      let k = 1;
      for (let pass = 0; pass < 12; pass++) {
        const total = want.reduce((s, w) => s + Math.min(w.max, Math.max(w.min, w.w * k)), 0);
        k *= this.width / total;
      }
      line.forEach((l, i) => { l.goal = Math.min(want[i].max, Math.max(want[i].min, want[i].w * k)); });
      const total = line.reduce((s, l) => s + l.goal, 0);
      line.forEach((l) => { l.goal *= this.width / total; });
    }
    this.moving = true;
  }

  tick(dt) {
    if (this.stale) { this.stale = false; this.aim(); }
    if (!this.moving) return;
    const k = calm.matches ? 1 : 1 - Math.exp(-dt * 16);
    let left = 0;
    for (const l of this.lines.flat()) {
      l.w += (l.goal - l.w) * k;
      left = Math.max(left, Math.abs(l.goal - l.w));
    }
    if (left < 0.08) { this.moving = false; for (const l of this.lines.flat()) l.w = l.goal; }
    this.place();
  }

  place() {
    for (const line of this.lines) {
      let x = 0;
      for (const l of line) {
        if (l.ch !== ' ') {
          const em = l.w / this.size;
          const a = this.advance[l.ch];
          let i = 0;
          while (i < STRETCH.length - 2 && a[i + 1] < em) i++;
          const f = (em - a[i]) / (a[i + 1] - a[i] || 1);
          const exact = STRETCH[i] + (STRETCH[i + 1] - STRETCH[i]) * f;
          const stretch = Math.min(200, Math.max(50, 50 + Math.round((exact - 50) / STEP) * STEP));
          if (stretch !== l.stretch) { l.stretch = stretch; l.span.style.fontStretch = `${stretch}%`; }
          const fit = em / this.widthAt(l.ch, stretch);
          l.span.style.transform = `translate(${x.toFixed(2)}px,${l.y.toFixed(1)}px) scaleX(${fit.toFixed(4)})`;
        }
        x += l.w;
      }
    }
  }
}
