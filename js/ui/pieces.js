import { app, on, player, eachFrame, calm } from '../app.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
/** Part of a movement: 0 before `from`, 1 after `to`. */
const part = (p, from, to) => clamp((p - from) / (to - from));

/**
 * Each piece is markup plus `set(p, v)`, which draws it at any progress and speed. Nothing
 * here owns a timer, so every piece can be played, reversed, scrubbed or
 * pushed past its end when the take overshoots.
 */
const pieces = {
  ticket: {
    label: 'Ticket. Press to open or fold it.',
    html: `
      <div class="t-back"></div>
      <div class="t-clip">
        <p class="t-from" data-m><b>Zürich</b><span>19:59</span></p>
        <svg class="t-line" data-m viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5H100"/></svg>
        <p class="t-to" data-m><b>Hamburg</b><span>07:58</span></p>
        <dl class="t-more">
          <div><dt>Coach</dt><dd>264</dd></div><div><dt>Berth</dt><dd>16, upper</dd></div><div><dt>Breakfast</dt><dd>06:45</dd></div>
        </dl>
        <div class="t-tear"></div>
        <svg class="t-bars" viewBox="0 0 220 40" preserveAspectRatio="none" aria-hidden="true"></svg>
      </div>`,
    init(el) {
      let x = 0, d = '';
      for (let i = 0; x < 218; i++) { const w = [1, 2, 1, 3, 1, 1, 4, 2][(i * 5 + (i >> 2)) % 8]; d += `M${x} 0h${w}v40h-${w}z`; x += w + [1, 2, 1, 1, 3][i % 5]; }
      el.querySelector('.t-bars').innerHTML = `<path d="${d}"/>`;
      const back = el.querySelector('.t-back'), clip = el.querySelector('.t-clip');
      const movers = [...el.querySelectorAll('[data-m]')];
      const more = el.querySelector('.t-more'), tear = el.querySelector('.t-tear'), bars = el.querySelector('.t-bars');
      let a = [], b = [], ha = 0, hb = 0;
      // Measure the folded and open layouts once, then only move between them.
      this.measure = () => {
        const root = el.getBoundingClientRect();
        const read = () => movers.map((n) => { n.style.transform = ''; const r = n.getBoundingClientRect(); return { x: r.left - root.left, y: r.top - root.top, w: r.width, h: r.height }; });
        el.classList.add('folded'); a = read(); ha = parseFloat(getComputedStyle(el).getPropertyValue('--fold'));
        el.classList.remove('folded'); b = read(); hb = el.clientHeight;
      };
      this.set = (p) => {
        if (!hb) return;
        const h = mix(ha, hb, p);
        back.style.height = `${h}px`;
        clip.style.clipPath = `inset(0 0 ${hb - h}px 0)`;
        movers.forEach((n, i) => {
          const k = a[i].w / b[i].w;
          n.style.transform = `translate(${mix(a[i].x - b[i].x, 0, p)}px,${mix(a[i].y - b[i].y, 0, p)}px) scale(${i === 1 ? `${mix(k, 1, p)},1` : mix(k, 1, p)})`;
        });
        more.style.opacity = part(p, 0.35, 0.9); more.style.transform = `translateY(${(1 - p) * -40}px)`;
        tear.style.opacity = part(p, 0.4, 0.8);
        bars.style.transform = `translateY(${(1 - p) * 60}px) scaleY(${Math.max(0.05, p)})`;
      };
    },
  },

  alerts: {
    label: 'Notifications. Press to fan out or stack them.',
    html: `
      <div class="note"><b>Platform changed</b><span>Now leaving from 11, not 4</span></div>
      <div class="note"><b>Your bed is made</b><span>Coach 264 opens at 19:40</span></div>
      <div class="note"><b>Snow in Göttingen</b><span>Running on time so far</span></div>`,
    init(el) {
      const notes = [...el.children];
      let h = 0;
      this.measure = () => { h = notes[0].offsetHeight; };
      this.set = (p) => notes.forEach((n, i) => {
        n.style.transform = `translateY(${mix(i * 13, i * (h + 10), p)}px) scale(${mix(1 - i * 0.07, 1, p)})`;
        n.style.setProperty('--dim', `${mix(i * 26, 0, clamp(p))}%`);
        for (const c of n.children) c.style.opacity = i ? part(p, 0.1, 0.7) : 1;
      });
    },
  },

  alarm: {
    label: 'Wake-up alarm. Press to switch it on or off.',
    html: `<p><b>Wake me</b><span>20 minutes before Hamburg</span></p><div class="rail"><i></i></div>`,
    init(el) {
      const rail = el.querySelector('.rail'), knob = el.querySelector('i');
      let run = 0;
      this.measure = () => { run = rail.clientWidth - knob.offsetWidth - 12; };
      this.set = (p, v) => {
        // Stretch with speed: the knob is soft, and you can see it.
        const pull = Math.min(0.34, Math.abs(v) * 0.045);
        knob.style.transform = `translateX(${p * run}px) scale(${1 + pull},${1 - pull * 0.45})`;
        rail.style.setProperty('--on', `${clamp(p) * 100}%`);
      };
    },
  },

  days: {
    label: 'Travel day. Press to move between Friday and Monday.',
    html: `<i></i>${['Fri 8', 'Sat 9', 'Sun 10', 'Mon 11'].map((d) => { const [a, b] = d.split(' '); return `<span><small>${a}</small>${b}</span>`; }).join('')}`,
    init(el) {
      const pill = el.querySelector('i'), cells = [...el.querySelectorAll('span')];
      let step = 0, w = 0;
      this.measure = () => { step = cells[1].offsetLeft - cells[0].offsetLeft; w = cells[0].offsetWidth; pill.style.width = `${w}px`; pill.style.left = `${cells[0].offsetLeft}px`; };
      this.set = (p, v) => {
        // The trailing edge lags, so the pill lengthens in the direction of travel.
        const lag = Math.max(-0.7, Math.min(0.7, v * 0.09)) * w;
        pill.style.transform = `translateX(${p * step * 3 - Math.max(0, lag)}px) scaleX(${1 + Math.abs(lag) / w})`;
        cells.forEach((c, i) => { c.style.setProperty('--hit', `${clamp(1 - Math.abs(p * 3 - i)) * 100}%`); });
      };
    },
  },

  berths: {
    label: 'Berth picker. Press to move between berth 11 and berth 16.',
    html: `<div class="bunks">${[15, 16, 13, 14, 11, 12].map((n) => `<span data-n="${n}"><b>${n}</b></span>`).join('')}<i></i></div><p><b class="b-name">Berth 11</b><span class="b-where">Lower, by the window</span></p>`,
    init(el) {
      const sel = el.querySelector('i'), from = el.querySelector('[data-n="11"]'), to = el.querySelector('[data-n="16"]');
      const name = el.querySelector('.b-name'), where = el.querySelector('.b-where');
      let dx = 0, dy = 0, side = null;
      this.measure = () => {
        dx = to.offsetLeft - from.offsetLeft; dy = to.offsetTop - from.offsetTop;
        Object.assign(sel.style, { left: `${from.offsetLeft}px`, top: `${from.offsetTop}px`, width: `${from.offsetWidth}px`, height: `${from.offsetHeight}px` });
      };
      this.set = (p) => {
        sel.style.transform = `translate(${p * dx}px,${p * dy}px)`;
        from.style.setProperty('--hit', `${clamp(1 - p * 2.4) * 100}%`);
        to.style.setProperty('--hit', `${clamp(p * 2.4 - 1.4) * 100}%`);
        const now = p > 0.5;
        if (now !== side) { side = now; name.textContent = now ? 'Berth 16' : 'Berth 11'; where.textContent = now ? 'Upper, by the door' : 'Lower, by the window'; }
      };
    },
  },

  board: {
    label: 'Departure board. Press to move between on time and delayed.',
    html: `<div class="clock">${['1234567890', '9012345678', ':', '5432109876', '9876543210'].map((d) => (d === ':' ? '<b>:</b>' : `<span><em>${[...d].map((c) => `<b>${c}</b>`).join('')}</em></span>`)).join('')}</div><p class="late"><span>On time</span><span>21 minutes late</span></p>`,
    init(el) {
      // 19:59 → 20:20. Each column rolls the short way through its own digits.
      const columns = [...el.querySelectorAll('em')], late = el.querySelectorAll('.late span');
      const from = [0, 0, 0, 0], to = [1, 1, 3, 9];
      this.measure = () => {};
      this.set = (p) => {
        columns.forEach((c, i) => { c.style.transform = `translateY(${-(from[i] + (to[i] - from[i]) * p) * 10}%)`; });
        late[0].style.transform = `translateY(${-p * 110}%)`; late[1].style.transform = `translateY(${(1 - p) * 110}%)`;
      };
    },
  },
};

export function buildPieces(root) {
  const all = Object.entries(pieces).map(([name, piece]) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `piece ${name}`;
    el.setAttribute('aria-label', piece.label);
    el.setAttribute('aria-pressed', 'false');
    el.innerHTML = piece.html;
    root.append(el);
    piece.init(el);
    const self = { el, piece, p: 0, solo: null };
    self.show = (p, v = 0) => { self.p = p; piece.set(p, v); };
    el.addEventListener('click', () => {
      // Pressing one piece hands it over from the shared timeline to itself.
      player.toggle(false);
      const to = (self.solo ? self.solo.to : self.p) > 0.5 ? 0 : 1;
      self.solo = { from: self.p, to, t: 0 };
      el.setAttribute('aria-pressed', to === 1);
    });
    return self;
  });

  const measure = () => all.forEach((s) => { s.piece.measure(); s.show(s.p); });
  new ResizeObserver(measure).observe(root);
  document.fonts.ready.then(measure);

  let seen = false;
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) follow(); }, { rootMargin: '80px' }).observe(root);
  // Start moving the first time this section is properly in view.
  const greet = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    greet.disconnect();
    if (player.t === 0) player.invite();
  }, { threshold: 0.25 });
  greet.observe(root);
  const follow = () => { if (seen) for (const s of all) { if (!s.solo) s.show(player.value, player.velocity); } };
  on('play', () => { if (player.playing) all.forEach((s) => { s.solo = null; }); follow(); });
  // Dragging the timeline takes every piece back, including ones run alone.
  document.querySelector('#track').addEventListener('pointerdown', () => { all.forEach((s) => { s.solo = null; }); follow(); }, true);
  document.querySelector('#track').addEventListener('keydown', () => { all.forEach((s) => { s.solo = null; }); }, true);

  eachFrame((dt) => {
    for (const s of all) {
      if (!s.solo || s.solo.done) continue;
      s.solo.t = calm.matches ? 99 : s.solo.t + dt;
      s.show(mix(s.solo.from, s.solo.to, app.curve.at(s.solo.t)), (s.solo.to - s.solo.from) * app.curve.velocity(s.solo.t));
      if (s.solo.t >= app.curve.duration) { s.show(s.solo.to); s.solo.done = true; }
    }
  });
}
