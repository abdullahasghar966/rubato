import test from 'node:test';
import assert from 'node:assert/strict';
import { Curve, distance } from '../js/core/curve.js';
import { springAt, springCurve, stepSpring, settleTime } from '../js/core/spring.js';
import { fitSpring, fitBezier, bezierAt, bezierCurve, toStops, stopsCurve } from '../js/core/fit.js';
import { perform, shape } from '../js/core/shape.js';
import { starterTakes } from '../js/core/takes.js';

const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what ?? 'value'}: ${a} is not within ${eps} of ${b}`);

test('spring formula agrees with numerical integration in every damping regime', () => {
  for (const zeta of [0.3, 0.7, 1, 1.6]) {
    const s = { omega: 14, zeta };
    const live = { x: 0, v: 0 };
    for (let i = 1; i <= 60; i++) {
      stepSpring(live, 1, s, 0.01);
      near(live.x, springAt(i * 0.01, s), 0.02, `zeta ${zeta} at ${i * 10}ms`);
    }
  }
});

test('settle time is when the spring stops leaving the threshold', () => {
  const s = { omega: 12, zeta: 0.4 };
  const T = settleTime(s);
  for (let t = T; t < T + 2; t += 0.01) assert.ok(Math.abs(springAt(t, s) - 1) <= 0.0051);
});

test('fitSpring recovers a known spring', () => {
  for (const s of [{ omega: 10, zeta: 0.5 }, { omega: 22, zeta: 1 }, { omega: 7, zeta: 0.8 }]) {
    const f = fitSpring(springCurve(s));
    // A finished curve hides the spring's last half percent, so allow a little drift
    // in the numbers but almost none in the motion.
    near(f.omega, s.omega, s.omega * 0.06, 'omega');
    near(f.zeta, s.zeta, 0.05, 'zeta');
    assert.ok(distance(springCurve(f, f.delay), springCurve(s)).worst < 0.012);
    near(f.delay, 0, 0.01, 'delay');
  }
});

test('fitBezier recovers a known CSS bezier', () => {
  const b = [0.3, 0, 0.1, 1];
  const f = bezierCurve(fitBezier(bezierCurve(b, 0.5)), 0.5);
  assert.ok(distance(f, bezierCurve(b, 0.5)).worst < 0.01);
  near(bezierAt(0.5, [0, 0, 1, 1]), 0.5, 1e-4);
});

test('linear() stops stay inside the promised tolerance', () => {
  for (const { hand } of starterTakes()) {
    const stops = toStops(hand, 0.004);
    assert.ok(stops.length < 45, `${stops.length} stops`);
    assert.ok(distance(stopsCurve(stops, hand.duration, hand.offset), hand).worst < 0.005);
  }
});

test('perform removes jitter and stillness but keeps wind-up and overshoot', () => {
  const s = { omega: 13, zeta: 0.45 };
  const raw = [];
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.006;
  for (let t = 0; t < 2.5; t += 0.008) raw.push({ t, p: springAt(t - 0.4, s) + (t > 0.4 && t < 1.2 ? noise() : 0) });
  const c = perform(raw);
  near(c.lead, 0.4, 0.04, 'start');
  assert.equal(c.offset, 0);
  near(c.stats().overshoot, springCurve(s).stats().overshoot, 0.012, 'overshoot');
  assert.equal(c.at(0), 0);
  near(c.samples[0], 0, 1e-9);
  near(c.samples.at(-1), 1, 1e-9);
});

test('a stuttering pointer still gives a smooth, faithful curve', () => {
  const truth = (t) => { const u = Math.min(1, Math.max(0, (t - 0.1) / 0.6)); return u * u * (3 - 2 * u); };
  for (const steps of [[16, 17, 33], [8, 8, 50], [4, 4, 4]]) {
    const raw = [];
    for (let t = 0, i = 0; t < 0.95; t += steps[i++ % steps.length] / 1000) raw.push({ t, p: truth(t) });
    const c = perform(raw);
    for (let t = 0; t <= c.duration; t += 0.01) near(c.at(t), truth(t + c.lead), 0.025, `${steps} at ${t}`);
    assert.ok(c.stats().peak < 3.2, `peak speed ${c.stats().peak} (truth 2.5)`);
  }
});

test('cleaning up never makes a take feel much longer', () => {
  const ease = (u) => u * u * (3 - 2 * u);
  const raw = Array.from({ length: 100 }, (_, i) => ({ t: i * 0.007, p: ease(i / 99) }));
  const hand = perform(raw);
  const out = shape(hand, fitSpring(hand), { clean: 0.5, exaggerate: 0, tempo: 1 });
  assert.ok(out.duration < hand.duration * 1.35, `${hand.duration} became ${out.duration}`);
});

test('perform survives sparse and duplicate samples', () => {
  const c = perform([{ t: 0, p: 0 }, { t: 0, p: 0 }, { t: 0.1, p: 0.4 }, { t: 0.3, p: 0.9 }, { t: 0.5, p: 1 }]);
  assert.ok(c.samples.every(Number.isFinite));
});

test('controls at rest return the hand untouched; fully clean returns the spring', () => {
  for (const { hand, spring } of starterTakes()) {
    assert.ok(distance(shape(hand, spring, { clean: 0, exaggerate: 0, tempo: 1 }), hand).worst < 0.004);
    const ideal = springCurve(spring, spring.delay);
    assert.ok(distance(shape(hand, spring, { clean: 1, exaggerate: 0, tempo: 1 }), ideal).worst < 0.01);
  }
});

test('exaggeration adds overshoot, tempo scales time', () => {
  for (const { hand, spring } of starterTakes()) {
    const plain = shape(hand, spring, { clean: 0.5, exaggerate: 0, tempo: 1 });
    const loud = shape(hand, spring, { clean: 0.5, exaggerate: 1, tempo: 1 });
    assert.ok(loud.stats().overshoot > plain.stats().overshoot + 0.03);
    assert.ok(loud.stats().windup > plain.stats().windup);
    near(shape(hand, spring, { clean: 0.5, exaggerate: 0, tempo: 2 }).duration, plain.duration / 2, 1e-6);
  }
});

test('starter takes have distinct characters', () => {
  const [settle, flick, heavy] = starterTakes().map((t) => ({ ...t.hand.stats(), T: t.hand.duration, z: t.spring.zeta }));
  assert.ok(flick.overshoot > settle.overshoot * 2);
  assert.ok(heavy.windup > 0.02);
  assert.ok(heavy.T > settle.T && settle.T > flick.T * 0.9);
});

test('every export format is honest about how far it strays', async () => {
  const { formats } = await import('../js/core/formats.js');
  for (const take of starterTakes()) {
    const f = Object.fromEntries(formats(shape(take.hand, take.spring, { clean: 0.5, exaggerate: 0, tempo: 1 })).map((x) => [x.id, x]));
    assert.ok(f.css.stray < 0.006, 'linear() is near exact');
    assert.match(f.css.code, /linear\(\n\s+0, /);
    // The printed numbers, not the internal ones, must reproduce the claim.
    const b = f.bezier.code.match(/cubic-bezier\((.*)\)/)[1].split(',').map(Number);
    assert.equal(b.length, 4);
    assert.ok(b[0] >= 0 && b[0] <= 1 && b[2] >= 0 && b[2] <= 1, 'CSS rejects x outside 0..1');
    assert.ok(!/NaN|undefined|Infinity/.test(Object.values(f).map((x) => x.code).join()));
  }
});
