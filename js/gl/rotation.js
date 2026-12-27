/** Unit quaternions [x, y, z, w], just the parts the stage needs. */
export const IDENTITY = [0, 0, 0, 1];

export function axisAngle([x, y, z], degrees) {
  const h = (degrees * Math.PI) / 360;
  const k = Math.sin(h) / Math.hypot(x, y, z);
  return [x * k, y * k, z * k, Math.cos(h)];
}

export function multiply(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function normalise(q) {
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
}

/** Spherical interpolation. `k` may pass 1, so the camera can overshoot too. */
export function slerp(a, b, k) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const e = d < 0 ? b.map((v) => -v) : b;
  d = Math.min(1, Math.abs(d));
  const th = Math.acos(d);
  if (th < 1e-4) return e.slice();
  const s = Math.sin(th);
  const ka = Math.sin((1 - k) * th) / s, kb = Math.sin(k * th) / s;
  return normalise(a.map((v, i) => v * ka + e[i] * kb));
}

/** Angle between two orientations, in degrees. */
export function angleBetween(a, b) {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
}

/** Row-major 3×3: rows are the screen's right, up and towards-viewer axes in world space. */
export function toMatrix([x, y, z, w]) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
