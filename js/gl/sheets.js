import { sheetVertex, sheetFragment, screenVertex, inkFragment } from './shaders.js';

const STRIDE = 7;
const MAX_SHEETS = 1024;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    at[name] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

/** A growable list of sheets, laid out exactly as the GPU reads them. */
export class SheetList {
  constructor() { this.data = new Float32Array(MAX_SHEETS * STRIDE); this.count = 0; }
  clear() { this.count = 0; }
  add(x, y, z, hand, result, thickness = 1, size = 1) {
    if (this.count === MAX_SHEETS) return;
    this.data.set([x, y, z, hand, result, thickness, size], this.count++ * STRIDE);
  }
}

export class SheetRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.setup(); this.onrestore?.(); });
  }

  setup() {
    const { gl } = this;
    this.float = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.sheet = program(gl, sheetVertex, sheetFragment);
    this.ink = program(gl, screenVertex, inkFragment);

    // Six faces, wound so back faces cull: each ray is shaded once per sheet.
    const cube = [];
    for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const at = (a, b) => { const p = [0, 0, 0]; p[axis] = side; p[u] = a * side; p[v] = b; return p; };
      cube.push(...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, -1), ...at(1, 1), ...at(-1, 1));
    }
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cube), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_SHEETS * STRIDE * 4, gl.DYNAMIC_DRAW);
    for (const [loc, size, offset] of [[1, 3, 0], [2, 4, 12]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, offset);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.empty = gl.createVertexArray();
    // `still` holds film that has not changed; `total` is still plus what moves.
    this.still = { texture: gl.createTexture(), fbo: gl.createFramebuffer() };
    this.total = { texture: gl.createTexture(), fbo: gl.createFramebuffer() };
    this.size = '';
  }

  resize(width, height, ratio) {
    this.width = width; this.height = height; this.ratio = ratio;
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
    if (this.size === `${w}×${h}`) return;
    this.size = `${w}×${h}`;
    const { gl } = this;
    this.canvas.width = w; this.canvas.height = h;
    this.key = null;
    for (const { texture, fbo } of [this.still, this.total]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    }
  }

  /**
   * @param {SheetList} list
   * @param {{matrix:number[], pivot:number[], shift:number[], scale:number,
   *          half:number[], radius:number, night:boolean}} view
   * @param {number} [moving] how many sheets at the end of the list move every frame
   * @param {string} [key] while this stays the same, the rest is not redrawn
   */
  draw(list, view, moving = 0, key = null) {
    const { gl, sheet, ink } = this;
    const m = view.matrix;
    // Without float targets, store a sixteenth and accept a little banding.
    const store = this.float ? 1 : 1 / 16;

    const w = this.canvas.width, h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    if (list.count) {
      gl.useProgram(sheet.p);
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(this.float ? gl.ONE : gl.CONSTANT_ALPHA, gl.ONE);
      gl.blendColor(0, 0, 0, store);
      const px = 1 / (view.scale * this.ratio);
      gl.uniformMatrix3fv(sheet.at.uWorldToView, true, m);
      gl.uniform3fv(sheet.at.uHalf, view.half);
      gl.uniform3fv(sheet.at.uPivot, view.pivot);
      gl.uniform2fv(sheet.at.uShift, view.shift);
      gl.uniform1f(sheet.at.uScale, view.scale);
      gl.uniform2f(sheet.at.uView, this.width, this.height);
      gl.uniform3f(sheet.at.uRay, -m[6], -m[7], -m[8]);
      gl.uniform3f(sheet.at.uRight, m[0] * px, m[1] * px, m[2] * px);
      gl.uniform3f(sheet.at.uUp, m[3] * px, m[4] * px, m[5] * px);
      gl.uniform1f(sheet.at.uRadius, view.radius);
      gl.uniform1f(sheet.at.uPixel, px);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      const lay = (from, count) => {
        if (!count) return;
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, list.data.subarray(from * STRIDE, (from + count) * STRIDE));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);
      };
      const fixed = list.count - moving;
      if (key === null || key !== this.key) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.still.fbo);
        gl.clear(gl.COLOR_BUFFER_BIT);
        lay(0, fixed);
        this.key = key;
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.still.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.total.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.total.fbo);
      lay(fixed, moving);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.total.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(ink.p);
    gl.bindVertexArray(this.empty);
    gl.bindTexture(gl.TEXTURE_2D, this.total.texture);
    gl.uniform1f(ink.at.uGain, 1 / store);
    gl.uniform1i(ink.at.uNight, view.night ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}

/** Plain-canvas stand-in for browsers without WebGL 2: same picture, flat sheets. */
export class FlatRenderer {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); }
  resize(width, height, ratio) {
    this.width = width; this.height = height; this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio);
  }
  draw(list, { matrix: m, pivot, shift, scale, half, night }) {
    const { ctx, ratio } = this;
    ctx.setTransform(ratio, 0, 0, ratio, (this.width / 2) * ratio, (this.height / 2) * ratio);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = night ? '#000' : '#fff';
    ctx.fillRect(-this.width, -this.height, this.width * 2, this.height * 2);
    ctx.globalCompositeOperation = night ? 'screen' : 'multiply';
    for (let i = 0; i < list.count; i++) {
      const [x, y, z, hand, result, , size] = list.data.subarray(i * STRIDE, (i + 1) * STRIDE);
      for (const [w, colour] of [[hand, '#1a5fee'], [result, '#f5541a']]) {
        if (w <= 0) continue;
        ctx.globalAlpha = Math.min(1, 0.09 * w + 0.03);
        ctx.fillStyle = colour;
        ctx.beginPath();
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const px = x + a * half[0] * size - pivot[0], py = y + b * half[1] * size - pivot[1], pz = z - pivot[2];
          ctx.lineTo((m[0] * px + m[1] * py + m[2] * pz) * scale + shift[0], -(m[3] * px + m[4] * py + m[5] * pz) * scale - shift[1]);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

export function createRenderer(canvas) {
  try { return new SheetRenderer(canvas); }
  catch (error) {
    console.info('Rubato: drawing without WebGL 2.', error.message);
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    return new FlatRenderer(fresh);
  }
}
