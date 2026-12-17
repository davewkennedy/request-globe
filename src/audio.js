// All the sound is made on the spot: a low hum for space, a soft bell when
// a page is served (an octave lower and quieter when a request is only sent
// on to another address), and a dull knock when something hits the shield.
// The hum has a switch of its own.
import { REDIRECT, ATTACK } from './traffic.js';
//
// It's on from the start, but browsers keep a page silent until you click,
// tap or press a key. So it waits for that, then fades in. If you turn it
// off, it stays off the next time too.
const KEY = 'globe-sound', HUM = 'globe-hum', LOUD = 0.16, GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];

export class Sound {
  constructor() {
    this.next = 0; this.on = this.humming = true;
    try { this.on = localStorage.getItem(KEY) !== 'off'; this.humming = localStorage.getItem(HUM) !== 'off'; } catch { /* no storage: on */ }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.on = false; }
  }
  get running() { return !!this.out && this.ctx.state === 'running'; }
  // Call once. heard() runs when sound starts for the first time.
  arm(heard) {
    if (!this.ctx) return;
    this.heard = heard;
    const first = (e) => {
      if (!this.on || (e.target.closest && e.target.closest('#sound'))) return;       // the button sees to itself
      if (!navigator.userActivation || navigator.userActivation.hasBeenActive) this.wake();
    };
    for (const g of GESTURES) addEventListener(g, first, { capture: true, passive: true });
    this.disarm = () => { for (const g of GESTURES) removeEventListener(g, first, { capture: true }); };
    document.addEventListener('visibilitychange', () => this.level());
    setTimeout(() => { if (this.on && this.ctx.state === 'running') this.wake(); }, 250);   // some browsers allow it right away
  }
  wake() {
    this.build(); this.level();
    this.ctx.resume().then(() => { if (this.disarm) { this.disarm(); this.disarm = null; this.heard(); } });
  }
  // Up when it's on, otherwise down and then asleep. The website's copy also
  // goes quiet when you look away. The copy you run yourself plays on, so it
  // can be listened to with its window minimized or behind another.
  level() {
    if (!this.out) return;
    const up = this.on && (!WEB || !document.hidden), c = this.ctx;
    clearTimeout(this.rest);
    if (up) c.resume(); else this.rest = setTimeout(() => c.suspend(), 900);
    this.out.gain.setTargetAtTime(up ? 0.8 : 0, c.currentTime, up ? 0.4 : 0.15);
  }
  build() {
    if (this.out) return;
    const c = this.ctx;
    this.out = c.createGain(); this.out.gain.value = 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 5;
    this.out.connect(comp).connect(c.destination);
    const len = c.sampleRate * 3.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.55; this.verb.connect(wet).connect(this.out);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 210; lp.Q.value = 0.6;
    const hum = this.hum = c.createGain(); hum.gain.value = this.humming ? LOUD : 0; lp.connect(hum).connect(this.out); hum.connect(this.verb);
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
    if (!this.ctx) return;
    // pressing it while it's on but still silent means "let me hear it"
    if (!this.on || this.running) this.on = !this.on;
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch { /* fine */ }
    if (this.on) this.wake(); else this.level();
  }
  toggleHum() {
    this.humming = !this.humming;
    try { localStorage.setItem(HUM, this.humming ? 'on' : 'off'); } catch { /* fine */ }
    if (this.hum) this.hum.gain.setTargetAtTime(this.humming ? LOUD : 0, this.ctx.currentTime, 0.25);
  }
  // delay: how long from now it sounds (out of sight they come in batches)
  hit(kind, pan, strength = 1, delay = 0) {
    if (!this.on || !this.running) return;
    const c = this.ctx, t = c.currentTime + delay;
    if (t < this.next && strength <= 1) return;
    this.next = t + 0.055 + Math.random() * 0.03;
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    const g = c.createGain(); g.connect(p); p.connect(this.out); p.connect(this.verb);
    if (kind <= REDIRECT) {
      const low = kind === REDIRECT, f = [523.25, 587.33, 698.46, 783.99, 880, 1046.5][(Math.random() * 6) | 0] * (low ? 0.5 : 1);
      for (const [m, a] of [[1, 0.05], [2.01, 0.016]]) {
        const o = c.createOscillator(), e = c.createGain(); o.frequency.value = f * m;
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(low ? a * 0.7 : a, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + 1.5 / m);
        o.connect(e).connect(g); o.start(t); o.stop(t + 1.6);
      }
      g.gain.value = 1;
    } else {
      const o = c.createOscillator(), e = c.createGain(), f = kind >= ATTACK ? 92 : 128;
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
