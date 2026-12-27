import { Curve } from './curve.js';

/**
 * Step response of a damped spring released from rest at 0, pulled to 1.
 * @param {number} t seconds
 * @param {{omega:number, zeta:number}} s natural frequency (rad/s) and damping ratio
 */
export function springAt(t, { omega, zeta }) {
  if (t <= 0) return 0;
  if (Math.abs(zeta - 1) < 1e-4) return 1 - Math.exp(-omega * t) * (1 + omega * t);
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
  }
  const r = omega * Math.sqrt(zeta * zeta - 1);
  const a = -zeta * omega + r;
  const b = -zeta * omega - r;
  return 1 + (b * Math.exp(a * t) - a * Math.exp(b * t)) / (a - b);
}

/** Time after which the spring stays within `eps` of its target. */
export function settleTime(s, eps = 0.005) {
  const slowest = s.zeta < 1 ? s.zeta * s.omega : s.omega * (s.zeta - Math.sqrt(Math.max(0, s.zeta * s.zeta - 1)));
  const limit = Math.min(6, 12 / slowest);
  const n = 600;
  for (let i = n; i > 0; i--) {
    const t = (limit * i) / n;
    if (Math.abs(springAt(t, s) - 1) > eps) return Math.min(limit, t + limit / n);
  }
  return limit;
}

/** The spring as a finite curve, eased onto exactly 1 at its settle time. */
export function springCurve(s, offset = 0) {
  const T = settleTime(s);
  const miss = 1 - springAt(T, s);
  return Curve.from((t) => springAt(t, s) + miss * (t / T), T, 241, offset);
}

/** Stiffness and damping for a unit mass. */
export const toPhysical = ({ omega, zeta }) => ({ stiffness: omega * omega, damping: 2 * zeta * omega, mass: 1 });

/**
 * One integration step for a live spring, used when a hand lets go mid-flight
 * so the release speed carries on. Semi-implicit Euler at small fixed steps.
 */
export function stepSpring(state, target, { omega, zeta }, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.002));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    state.v += (omega * omega * (target - state.x) - 2 * zeta * omega * state.v) * h;
    state.x += state.v * h;
  }
  return state;
}
