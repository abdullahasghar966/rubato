import { app, on, player, chooseTake, reshape } from '../app.js';

const $ = (s) => document.querySelector(s);

/** Timeline, takes and comparison. The track is the easing curve itself. */
export function dock(stage) {
  const track = $('#track'), canvas = $('#track canvas'), ctx = canvas.getContext('2d');
  const play = $('#play'), takes = $('#takes');
  let w = 0, h = 0, dpr = 1, drawn = '';

  const inset = { x: 8, y: 13 };
  const draw = () => {
    if (!w || !app.curve) return;
    const c = app.curve, T = c.duration;
    const t = Math.min(player.t, T);
    const key = `${w}|${t.toFixed(4)}|${app.compare}|${app.take.id}|${T}|${c.samples[60]}|${c.samples[150]}`;
    if (key === drawn) return;
    drawn = key;
    const { overshoot, windup } = c.stats();
    const span = 1 + overshoot + windup;
    const X = (u) => inset.x + (u / T) * (w - inset.x * 2);
    const Y = (p) => h - inset.y - ((p + windup) / span) * (h - inset.y * 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    const line = (to, style, width) => {
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) { const u = (i / 160) * to; ctx.lineTo(X(u), Y(c.at(u))); }
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
    };
    line(T, '#ffffff55', 2);
    if (t > 0) line(t, '#fff', 3);
    ctx.fillStyle = app.compare ? '#fff' : '#ff6a3d';
    ctx.beginPath(); ctx.roundRect(X(t) - 8, Y(c.at(t)) - 8, 16, 16, 3); ctx.fill();
    track.setAttribute('aria-valuemax', Math.round(T * 1000));
    track.setAttribute('aria-valuenow', Math.round(t * 1000));
    track.setAttribute('aria-valuetext', `${Math.round(t * 1000)} of ${Math.round(T * 1000)} milliseconds`);
  };
  new ResizeObserver(() => {
    w = track.clientWidth; h = track.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr; drawn = ''; draw();
  }).observe(track);

  const enter = () => { if (stage.mode !== 'study') stage.study('angle'); };
  const seek = (e) => { const r = track.getBoundingClientRect(); player.scrub(((e.clientX - r.left - inset.x) / (r.width - inset.x * 2)) * app.curve.duration); };
  track.addEventListener('pointerdown', (e) => { enter(); try { track.setPointerCapture(e.pointerId); } catch { /* synthetic */ } seek(e); track.focus({ preventScroll: true }); });
  track.addEventListener('pointermove', (e) => { if (e.buttons) seek(e); });
  track.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 0.01, ArrowUp: 0.01, ArrowLeft: -0.01, ArrowDown: -0.01, PageUp: 0.1, PageDown: -0.1, Home: -99, End: 99 }[e.key];
    if (!step) return;
    e.preventDefault(); enter(); player.scrub(player.t + step);
  });
  play.addEventListener('click', () => { enter(); player.toggle(); });

  const list = () => {
    takes.replaceChildren(...app.takes.map((take) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = take.name;
      b.className = take.starter ? 'starter' : 'own';
      b.setAttribute('aria-pressed', take === app.take);
      b.addEventListener('click', () => { chooseTake(take); stage.study(stage.view && stage.view !== 'front' ? stage.view : 'angle'); player.invite(); });
      return b;
    }));
    const now = takes.querySelector('[aria-pressed=true]');
    if (now && takes.scrollWidth > takes.clientWidth) takes.scrollLeft = now.offsetLeft - 60;
  };

  const versus = [...document.querySelectorAll('[data-compare]')];
  const compare = () => versus.forEach((b) => b.setAttribute('aria-pressed', Boolean(b.dataset.compare) === app.compare));
  versus.forEach((b) => b.addEventListener('click', () => { app.compare = Boolean(b.dataset.compare); compare(); reshape(); enter(); player.invite(); }));

  on('take', () => { app.compare = false; compare(); list(); });
  on('playing', () => { document.body.classList.toggle('playing', player.playing); play.setAttribute('aria-label', player.playing ? 'Pause' : 'Play'); });
  on('play', draw);
  on('shape', draw);
}
