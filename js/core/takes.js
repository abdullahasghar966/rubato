import { perform } from './shape.js';
import { fitSpring } from './fit.js';

/**
 * Starter takes are synthesised, not recorded. Each is a sum of lognormal speed
 * bursts, the standard model of how a human arm actually moves (Plamondon's
 * kinematic theory), then sent through the same pipeline as a real hand.
 */
const erf = (x) => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
};
const burst = (t, [amount, start, mu, sigma]) =>
  t <= start ? 0 : (amount / 2) * (1 + erf((Math.log(t - start) - mu) / (sigma * Math.SQRT2)));

const starters = [
  { name: 'Settle', seconds: 1.3, bursts: [[1.035, 0, -1.4, 0.4], [-0.035, 0.4, -1.5, 0.35]] },
  { name: 'Flick', seconds: 1.2, bursts: [[1.16, 0, -1.95, 0.36], [-0.2, 0.19, -1.95, 0.34], [0.04, 0.36, -1.9, 0.34]] },
  { name: 'Heavy', seconds: 1.8, bursts: [[-0.07, 0, -1.8, 0.4], [1.12, 0.12, -0.95, 0.36], [-0.05, 0.62, -1.5, 0.35]] },
];

let id = 0;
/** A take is a performance, the spring that explains it, and a name. */
export function makeTake(name, raw, wobble, starter = false) {
  const hand = perform(raw);
  return { id: ++id, name, hand, spring: fitSpring(hand), wobble, starter };
}

export const starterTakes = () => starters.map(({ name, seconds, bursts }, k) => {
  const raw = [];
  for (let t = 0; t <= seconds; t += 1 / 120) {
    const jitter = 0.0012 * Math.sin(t * 61 + k) * Math.sin(t * 23);
    raw.push({ t, p: bursts.reduce((s, b) => s + burst(t, b), 0) + jitter * Math.min(1, t * 4) });
  }
  const wobble = (u) => Math.sin(u * Math.PI) * (k === 2 ? 0.05 : -0.07) * Math.sin(u * 3.1 + k);
  return makeTake(name, raw, wobble, true);
});
