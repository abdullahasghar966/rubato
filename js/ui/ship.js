import { app, on } from '../app.js';
import { formats } from '../core/formats.js';

const $ = (s) => document.querySelector(s);

export function ship() {
  const root = $('#formats'), code = $('#code'), note = $('#code-note'), copy = $('#copy');
  let current = 'css', data = [], timer, seen = false, stale = true;

  const tabs = formats(app.result).map(({ id, name }) => {
    const b = document.createElement('button');
    b.type = 'button'; b.id = `tab-${id}`; b.dataset.id = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'code-panel');
    b.innerHTML = '<span class="f-name"></span><span class="f-stray"></span><span class="f-bar"><i></i></span>';
    b.firstChild.textContent = name;
    b.addEventListener('click', () => { current = id; show(); });
    root.append(b);
    return b;
  });
  root.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (tabs.findIndex((b) => b.dataset.id === current) + step + tabs.length) % tabs.length;
    current = tabs[i].dataset.id; show(); tabs[i].focus();
  });

  const show = () => {
    tabs.forEach((b, i) => {
      const { stray, id } = data[i];
      b.setAttribute('aria-selected', id === current);
      b.tabIndex = id === current ? 0 : -1;
      b.children[1].textContent = stray < 0.006 ? 'under 1%' : `${Math.max(1, Math.round(stray * 100))}%`;
      // A tenth of the travel fills the bar: past that, it is a different motion.
      b.querySelector('i').style.scale = `${Math.min(1, Math.max(0.012, stray / 0.1))} 1`;
    });
    const f = data.find((d) => d.id === current);
    code.textContent = f.code;
    note.textContent = f.note;
    $('#code-panel').setAttribute('aria-labelledby', `tab-${current}`);
    copy.textContent = 'Copy';
  };
  const update = () => { stale = false; data = formats(app.result); show(); };
  on('shape', () => { stale = true; clearTimeout(timer); if (seen) timer = setTimeout(update, 60); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && stale) update(); }, { rootMargin: '300px' }).observe($('#ship'));
  update();

  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code.textContent); copy.textContent = 'Copied'; }
    catch {
      const range = document.createRange(); range.selectNodeContents(code);
      const s = getSelection(); s.removeAllRanges(); s.addRange(range);
      copy.textContent = 'Press Ctrl C';
    }
    $('#say').textContent = copy.textContent;
    setTimeout(() => { copy.textContent = 'Copy'; }, 1800);
  });
}
