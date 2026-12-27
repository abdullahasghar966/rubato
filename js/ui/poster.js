import { app, on } from '../app.js';
import { createRenderer, SheetList } from '../gl/sheets.js';
import { toMatrix } from '../gl/rotation.js';
import { VIEWS } from './stage.js';
import { describe } from './controls.js';

const $ = (s) => document.querySelector(s);
const W = 1600, H = 2000;

/** Prints the current take at poster size, always on white: paper has no night. */
export function poster() {
  const canvas = $('#poster'), ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  let press, seen = false, stale = true, timer;

  const film = () => {
    press ??= createRenderer(document.createElement('canvas'));
    press.resize(W, H, 1);
    const { hand, wobble } = app.take, result = app.result;
    const L = 1000, s = 330, perSecond = 1050;
    const T = Math.max(hand.duration, result.offset + result.duration), D = T * perSecond;
    const list = new SheetList();
    const rate = Math.min(110, 460 / T);
    for (let i = 0; i <= T * rate; i++) {
      const t = i / rate, z = t * perSecond, w = wobble(t / hand.duration) * s;
      if (t <= hand.duration) list.add(hand.at(t) * L, s * 0.55 + w, z, 0.5, 0);
      const u = t - result.offset;
      if (u >= 0 && u <= result.duration) list.add(result.at(u) * L, -s * 0.55, z, 0, 0.5);
    }
    const m = toMatrix(VIEWS.angle);
    const pivot = [L / 2, 0, D / 2];
    let lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (let i = 0; i < list.count; i++) for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const x = list.data[i * 7] + (a * s) / 2 - pivot[0], y = list.data[i * 7 + 1] + (b * s) / 2, z = list.data[i * 7 + 2] - pivot[2];
      const px = m[0] * x + m[1] * y + m[2] * z, py = m[3] * x + m[4] * y + m[5] * z;
      lo = [Math.min(lo[0], px), Math.min(lo[1], py)]; hi = [Math.max(hi[0], px), Math.max(hi[1], py)];
    }
    // Printed large enough to bleed off both sides.
    const scale = Math.min((W * 1.1) / (hi[0] - lo[0]), 1130 / (hi[1] - lo[1]));
    press.draw(list, {
      matrix: m, pivot, scale, night: false, radius: 17,
      shift: [-((lo[0] + hi[0]) / 2) * scale, -((lo[1] + hi[1]) / 2) * scale + 250],
      half: [s / 2, s / 2, (perSecond / rate) * 0.2],
    });
    return press.canvas;
  };

  const print = () => {
    stale = false;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#101114';
    const face = (size, weight, stretch) => { ctx.font = `${weight} ${size}px "Science Gothic", sans-serif`; if ('fontStretch' in ctx) ctx.fontStretch = stretch; };
    const ms = String(Math.round(app.result.duration * 1000));
    // Set the duration across the whole sheet: widest letters that fit, then size to suit.
    for (const stretch of ['ultra-expanded', 'extra-expanded', 'expanded', 'semi-expanded', 'normal', 'semi-condensed', 'condensed', 'ultra-condensed']) {
      face(560, 700, stretch);
      if (ctx.measureText(ms).width <= W - 150) { face(Math.min(660, (560 * (W - 150)) / ctx.measureText(ms).width), 700, stretch); break; }
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(ms, 74, H - 250);
    face(44, 560, 'semi-condensed');
    ctx.fillText(`${app.take.name}, in milliseconds`, 82, H - 150);
    ctx.fillText(describe(app.result), 82, H - 88);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(film(), 0, 0);
    $('#print-name').textContent = app.take.starter ? `the starter called ${app.take.name}. Perform your own to replace it` : app.take.name;
    canvas.setAttribute('aria-label', `Poster of ${app.take.name}: ${ms} milliseconds. ${describe(app.result)}.`);
  };
  on('shape', () => { stale = true; clearTimeout(timer); if (seen) timer = setTimeout(print, 90); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && stale) print(); }, { rootMargin: '400px' }).observe($('#print'));

  $('#save').addEventListener('click', async () => {
    if (stale) print();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rubato-${app.take.name.toLowerCase().replace(/\W+/g, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('#say').textContent = 'Print saved.';
  });
}
