import { app, on, reshape, player } from '../app.js';

const $ = (s) => document.querySelector(s);
const ms = (s) => `${Math.round(s * 1000)} ms`;

export function describe(curve) {
  const { overshoot, windup, peakAt } = curve.stats();
  const parts = [];
  if (windup > 0.012) parts.push(`winds up ${Math.round(windup * 100)}%`);
  parts.push(overshoot > 0.008 ? `overshoots ${Math.round(overshoot * 100)}%` : 'lands without overshoot');
  parts.push(`fastest at ${ms(peakAt)}`);
  const text = parts.join(', ');
  return text[0].toUpperCase() + text.slice(1);
}

export function controls(stage) {
  const dials = {
    clean: { get: (s) => s.clean, set: (v) => v, show: (s) => `${Math.round(s.clean * 100)}%` },
    exaggerate: { get: (s) => s.exaggerate, set: (v) => v, show: (s) => `${Math.round(s.exaggerate * 100)}%` },
    // Tempo is a ratio, so the dial works in powers of two and 1× sits in the middle.
    tempo: { get: (s) => Math.log2(s.tempo), set: (v) => 2 ** v, show: (s) => `${s.tempo.toFixed(2)}×` },
  };
  for (const [key, d] of Object.entries(dials)) {
    const input = document.getElementById(key);
    const out = input.parentElement.querySelector('output');
    input.addEventListener('input', () => reshape({ [key]: d.set(+input.value) }));
    // Double-click puts a dial back where it was.
    input.addEventListener('dblclick', () => reshape({ [key]: { clean: 0.5, exaggerate: 0, tempo: 1 }[key] }));
    const sync = () => {
      const v = d.get(app.settings);
      if (document.activeElement !== input || Math.abs(+input.value - v) > 0.011) input.value = v;
      const f = (v - +input.min) / (input.max - input.min);
      input.style.setProperty('--at', `calc(${f * 100}% + ${(0.5 - f) * 24}px)`);
      out.textContent = d.show(app.settings);
      input.setAttribute('aria-valuetext', out.textContent);
    };
    on('shape', sync);
  }
  on('shape', () => {
    $('#length').textContent = ms(app.curve.duration);
    $('#story').textContent = app.compare ? 'The browser’s own ease, at the same length' : describe(app.result);
  });

  const views = [...document.querySelectorAll('[data-view]')];
  views.forEach((b) => b.addEventListener('click', () => stage.turn(b.dataset.view)));
  on('view', () => views.forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === stage.view)));

  $('#again').addEventListener('click', async () => { player.toggle(false); await stage.idle(); $('#tile').focus({ preventScroll: true }); });
}
