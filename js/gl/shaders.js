/**
 * Every sheet is a thin rounded slab of tinted acetate. The first pass adds up
 * how much of each pigment a ray of light meets; addition does not care about
 * order, so nothing has to be sorted. The second pass turns those totals into
 * colour with the Beer–Lambert law, the way real stacked film darkens.
 */
export const sheetVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 corner;          // -1..1 cube
layout(location=1) in vec3 centre;          // world px
layout(location=2) in vec4 pigment;         // hand, result, thickness ×, size ×
uniform mat3 uWorldToView;
uniform vec3 uHalf;                         // half width, height, thickness
uniform vec3 uPivot;
uniform vec2 uShift;                        // screen px, from the canvas centre
uniform float uScale;
uniform vec2 uView;                         // canvas size, css px
out vec3 vLocal;
flat out vec3 vHalf;
flat out vec2 vPigment;
void main() {
  vHalf = vec3(uHalf.xy * pigment.w, uHalf.z * pigment.z);
  vPigment = pigment.xy;
  vLocal = corner * (vHalf + 1.5 / uScale);
  vec2 p = (uWorldToView * (centre + vLocal - uPivot)).xy * uScale + uShift;
  gl_Position = vec4(p / (uView * 0.5), 0.0, 1.0);
}`;

export const sheetFragment = `#version 300 es
precision highp float;
in vec3 vLocal;
flat in vec3 vHalf;
flat in vec2 vPigment;
uniform vec3 uRay;                          // view direction in world space
uniform vec3 uRight;                        // one device pixel, in world px
uniform vec3 uUp;
uniform float uRadius;
uniform float uPixel;                       // world px per device pixel
out vec4 total;

vec2 slab(vec3 o, vec3 inv, vec3 h) {
  vec3 a = (-h - o) * inv, b = (h - o) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

// Exact length of a ray inside a rounded rectangle extruded along z. The shape
// is convex, so it is one interval: the hull of two boxes and four cylinders.
float path(vec3 o, vec3 d, vec3 inv, vec3 h, float r) {
  vec2 i1 = slab(o, inv, vec3(h.x - r, h.y, 1e6));
  vec2 i2 = slab(o, inv, vec3(h.x, h.y - r, 1e6));
  float lo = 1e9, hi = -1e9;
  if (i1.x < i1.y) { lo = i1.x; hi = i1.y; }
  if (i2.x < i2.y) { lo = min(lo, i2.x); hi = max(hi, i2.y); }
  float a = dot(d.xy, d.xy);
  for (int k = 0; k < 4; k++) {
    vec2 c = vec2(k < 2 ? h.x - r : r - h.x, (k & 1) == 0 ? h.y - r : r - h.y);
    vec2 q = o.xy - c;
    float b = dot(q, d.xy);
    float disc = b * b - a * (dot(q, q) - r * r);
    if (disc > 0.0) { float s = sqrt(disc); lo = min(lo, (-b - s) / a); hi = max(hi, (-b + s) / a); }
  }
  float za = (-h.z - o.z) * inv.z, zb = (h.z - o.z) * inv.z;
  return max(0.0, min(hi, max(za, zb)) - max(lo, min(za, zb)));
}

void main() {
  vec3 d = uRay + vec3(1.1e-4, 1.3e-4, 1.7e-4);
  vec3 inv = 1.0 / d;
  float r = min(uRadius * vHalf.x / 100.0, min(vHalf.x, vHalf.y) * 0.999);
  // Normalise by the longest path this view allows, then set how deep the film
  // reads face-on and edge-on separately: true film would go straight to black.
  vec3 reach = 2.0 * vHalf * abs(inv);
  float full = min(reach.x, min(reach.y, reach.z));
  float face = abs(uRay.z);

  // Light is trapped at a sheet's cut edge, so each exposure keeps a fine outline.
  vec3 m = vLocal - d * (vLocal.z * inv.z);
  vec2 q = abs(m.xy) - vHalf.xy + r;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  // A ray through the plain middle of a sheet needs no work. Only rays near an
  // edge are traced, four to a pixel, which is all the antialiasing there is.
  float graze = length(d.xy * inv.z) * vHalf.z + 1.5 * uPixel;
  float len = full;
  if (sd > -graze) {
    len = 0.25 * (path(vLocal - 0.375 * uRight - 0.125 * uUp, d, inv, vHalf, r)
                + path(vLocal + 0.125 * uRight - 0.375 * uUp, d, inv, vHalf, r)
                + path(vLocal + 0.375 * uRight + 0.125 * uUp, d, inv, vHalf, r)
                + path(vLocal - 0.125 * uRight + 0.375 * uUp, d, inv, vHalf, r));
  }
  float depth = len / full * mix(2.6, 0.30, face * face);
  float rim = (1.0 - smoothstep(0.0, 1.3, abs(sd / uPixel + 0.8))) * face * face;

  total = vec4(vPigment * (depth + rim * 0.16), 0.0, 1.0);
}`;

export const screenVertex = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;

export const inkFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D uTotal;
uniform float uGain;
uniform bool uNight;
out vec4 colour;
void main() {
  vec2 p = texture(uTotal, uv).rg * uGain;
  // Ordered noise, half a step wide, so long gradients do not band.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) / 255.0 - 0.5 / 255.0;
  vec3 c;
  if (uNight) c = 1.0 - exp(-(p.x * vec3(0.05, 0.27, 0.95) + p.y * vec3(0.95, 0.25, 0.03)));
  else        c = exp(-(p.x * vec3(0.66, 0.29, 0.012) + p.y * vec3(0.008, 0.35, 0.62)));
  colour = vec4(c + grain, 1.0);
}`;
