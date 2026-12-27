import { app, on, player, chooseTake, startClock } from './app.js';
import { Stage } from './ui/stage.js';
import { dock } from './ui/dock.js';
import { controls, describe } from './ui/controls.js';
import { buildPieces } from './ui/pieces.js';
import { ship } from './ui/ship.js';
import { poster } from './ui/poster.js';
import { sound } from './ui/sound.js';

const $ = (s) => document.querySelector(s);
const stage = new Stage($('#stage'));
dock(stage);
controls(stage);

// The viewer or the system may change the theme at any time.
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => {
  const set = document.documentElement.dataset.theme;
  stage.night = set ? set === 'dark' : dark.matches;
  stage.dirty = true;
};
dark.addEventListener('change', theme);
new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] });
theme();

const say = (text) => { $('#say').textContent = text; };
on('recorded', async () => {
  say(`${app.take.name} recorded. ${Math.round(app.result.duration * 1000)} milliseconds. ${describe(app.result)}.`);
  await stage.study('angle', 220);
  setTimeout(() => { if (stage.mode === 'study') player.invite(); }, 900);
});
on('missed', () => say('Not far enough. Drag the sheet all the way to the outline.'));
on('begin', () => stage.root.classList.remove('beckon'));

$('#sound').addEventListener('click', (e) => {
  const on = sound.toggle();
  e.currentTarget.textContent = on ? 'Sound on' : 'Sound off';
  e.currentTarget.setAttribute('aria-pressed', on);
});

chooseTake(app.takes[0]);
buildPieces($('#pieces'));
ship();
poster();
startClock();
await stage.start();
stage.demonstrate().then(() => { if (stage.mode === 'idle') stage.root.classList.add('beckon'); });

// For poking at from the console.
window.rubato = { app, player, stage };
