// All the sound is made on the spot: a low hum for space, a soft bell when
// a page is served, and a dull knock when something hits the shield.
export class Sound {
  constructor() { this.on = false; this.next = 0; }
  start() {
    if (this.ctx) return;
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.out = c.createGain(); this.out.gain.value = 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 5;
    this.out.connect(comp).connect(c.destination);
    const len = c.sampleRate * 3.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.55; this.verb.connect(wet).connect(this.out);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 210; lp.Q.value = 0.6;
    const hum = this.hum = c.createGain(); hum.gain.value = 0.16; lp.connect(hum).connect(this.out); hum.connect(this.verb);
    for (const [f, g] of [[55, 0.5], [55.35, 0.5], [82.5, 0.28], [110.3, 0.2], [164.6, 0.10]]) {
      const o = c.createOscillator(), a = c.createGain(), l = c.createOscillator(), lg = c.createGain();
      o.type = f < 100 ? 'sawtooth' : 'triangle'; o.frequency.value = f; a.gain.value = g;
      l.frequency.value = 0.03 + Math.random() * 0.06; lg.gain.value = g * 0.4; l.connect(lg).connect(a.gain);
      o.connect(a).connect(lp); o.start(); l.start();
    }
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
  }
  toggle() {
    this.on = !this.on;
    if (this.on) { this.start(); this.ctx.resume(); }
    if (this.ctx) this.out.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.4);
    return this.on;
  }
  hit(kind, pan, strength = 1) {
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime;
    if (t < this.next && strength <= 1) return;
    this.next = t + 0.055 + Math.random() * 0.03;
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    const g = c.createGain(); g.connect(p); p.connect(this.out); p.connect(this.verb);
    if (kind === 0) {
      const f = [523.25, 587.33, 698.46, 783.99, 880, 1046.5][(Math.random() * 6) | 0];
      for (const [m, a] of [[1, 0.05], [2.01, 0.016]]) {
        const o = c.createOscillator(), e = c.createGain(); o.frequency.value = f * m;
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + 1.5 / m);
        o.connect(e).connect(g); o.start(t); o.stop(t + 1.6);
      }
      g.gain.value = 1;
    } else {
      const o = c.createOscillator(), e = c.createGain(), f = kind >= 3 ? 92 : 128;
      o.frequency.setValueAtTime(f * 1.8, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.16);
      e.gain.setValueAtTime(0.16 * strength, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(e).connect(g); o.start(t); o.stop(t + 0.32);
      const s = c.createBufferSource(), b = c.createBiquadFilter(), q = c.createGain();
      s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = 1500 + Math.random() * 2600; b.Q.value = 2.5;
      q.gain.setValueAtTime(0.05 * strength, t); q.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      s.connect(b).connect(q).connect(g); s.start(t, Math.random() * 0.8, 0.15);
      g.gain.value = 1;
    }
  }
}
