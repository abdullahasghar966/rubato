/**
 * One dry tick for every twenty-fifth of the distance covered, so spacing can
 * be heard: a slow start clicks, a flick purrs. Off until asked for.
 */
let ctx, click;
export const sound = {
  on: false,
  toggle() {
    this.on = !this.on;
    if (this.on && !ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      click = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
      const d = click.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.0022));
    }
    if (this.on) { ctx.resume(); this.tick(4); }
    return this.on;
  },
  tick(speed) {
    if (!this.on || ctx.state !== 'running') return;
    const src = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = click;
    tone.type = 'bandpass';
    tone.Q.value = 5;
    tone.frequency.value = 900 + Math.min(12, speed) * 260;
    gain.gain.value = 0.5;
    src.connect(tone).connect(gain).connect(ctx.destination);
    src.start();
  },
  /** Tick for each notch crossed between two progress values. */
  travel(from, to, speed) {
    if (this.on && Math.floor(from * 25) !== Math.floor(to * 25)) this.tick(Math.abs(speed));
  },
};
