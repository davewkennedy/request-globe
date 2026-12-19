// All the sound is made on the spot: a low hum for space, a soft bell when
// a page is served, a round "bong" when a request bounces off as a redirect,
// and a dull knock when something hits the shield. An attack snarls: a hard
// edge over a low growl, loud enough to be heard over the rest, which ducks
// for a moment to let it through. NemesIIS goes off like a small explosion.
// The hum has a switch of its own.
import { OK, REDIRECT, ATTACK, NEMESIS } from './traffic.js';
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
    // crackle: quiet noise with sharp pops in it, for the explosions
    const k = c.createBuffer(1, c.sampleRate, c.sampleRate), kd = k.getChannelData(0);
    for (let i = 0; i < kd.length; i++) kd[i] = (Math.random() * 2 - 1) * (Math.random() < 0.012 ? 1 : 0.22);
    this.crackle = k;
    this.bite = new Float32Array(1025).map((_, i) => Math.tanh(4 * (i / 512 - 1)));
    // the ordinary sounds and probes go through here, so an attack can push
    // them down for a moment and be heard
    this.soft = c.createGain(); this.soft.connect(this.out); this.soft.connect(this.verb);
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
    const c = this.ctx, t = c.currentTime + delay, big = strength > 1, bad = kind >= ATTACK;
    // The ordinary sounds and probes take turns. Attacks and NemesIIS don't
    // wait behind them, but need a little room between each other, or a
    // wave of them turns to mud. NemesIIS goes off in full at most every
    // 2.4 s; in between, a smaller bang.
    if (!bad && t < this.next && !big) return;
    const full = kind === NEMESIS && (big || t >= (this.boomed ?? -99) + 2.4);
    if (bad && !full && !big && t < (this.growled ?? -99) + 0.14) return;
    if (!bad) this.next = t + 0.055 + Math.random() * 0.03;
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    const g = c.createGain(); g.connect(p);
    if (bad) { p.connect(this.out); p.connect(this.verb); this.duck(t, kind === NEMESIS && full ? 0.6 : 0.25); } else p.connect(this.soft);
    if (kind === OK) {
      const f = [523.25, 587.33, 698.46, 783.99, 880, 1046.5][(Math.random() * 6) | 0];
      for (const [m, a] of [[1, 0.05], [2.01, 0.016]]) {
        const o = c.createOscillator(), e = c.createGain(); o.frequency.value = f * m;
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + 1.5 / m);
        o.connect(e).connect(g); o.start(t); o.stop(t + 1.6);
      }
    } else if (kind === REDIRECT) this.bong(g, t);
    else if (kind < ATTACK) {
      const o = c.createOscillator(), e = c.createGain(), f = 128;
      o.frequency.setValueAtTime(f * 1.8, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.16);
      e.gain.setValueAtTime(0.16 * strength, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(e).connect(g); o.start(t); o.stop(t + 0.32);
      const s = c.createBufferSource(), b = c.createBiquadFilter(), q = c.createGain();
      s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = 1500 + Math.random() * 2600; b.Q.value = 2.5;
      q.gain.setValueAtTime(0.05 * strength, t); q.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      s.connect(b).connect(q).connect(g); s.start(t, Math.random() * 0.8, 0.15);
    } else if (kind === ATTACK) {
      const s = Math.min(strength, 1.15); this.growled = t; this.growl(g, t, s); this.snarl(g, t, s);
    } else {
      this.growled = t;
      if (!full) this.boom(g, t, 0.5 * Math.min(strength, 1.1), false);
      else {
        // while a wave goes on, each one is a little softer, down to about half
        const last = this.boomed ?? -99; this.boomed = t;
        this.weary = 1 + (this.weary || 0) * Math.exp((last - t) / 10);
        this.boom(g, t, Math.min(strength, 1.1) / (1 + 0.15 * (this.weary - 1)), true);
      }
    }
  }
  // the ordinary sounds dip for a moment, so an attack cuts through
  duck(t, long) {
    const d = this.soft.gain; d.cancelScheduledValues(t);
    d.setTargetAtTime(0.25, t, 0.01); d.setTargetAtTime(1, t + long, 0.15);
  }
  // A redirect: a round, soft bong that drops a little in pitch as it rings,
  // like something bouncing, on G, A, B or C below the bells.
  bong(g, t) {
    const c = this.ctx, f = [196, 220, 246.94, 261.63][(Math.random() * 4) | 0];
    for (const [m, a, d] of [[1, 0.085, 0.75], [2.76, 0.013, 0.3]]) {
      const o = c.createOscillator(), e = c.createGain();
      o.frequency.setValueAtTime(f * m * 1.08, t); o.frequency.exponentialRampToValueAtTime(f * m, t + 0.04); o.frequency.exponentialRampToValueAtTime(f * m * 0.93, t + d);
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a, t + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(e).connect(g); o.start(t); o.stop(t + d + 0.02);
    }
  }
  // An attack: a low growl that swells and sinks, on F under the hum's A.
  // Two saws a hair apart and one an octave down, with a little breath,
  // through a filter that opens and closes like a mouth, and a rattle in the
  // throat.
  growl(g, t, strength) {
    const c = this.ctx, f = 87.31, end = t + 0.75, lp = c.createBiquadFilter(), e = c.createGain();
    lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(150, t); lp.frequency.exponentialRampToValueAtTime(700, t + 0.1); lp.frequency.exponentialRampToValueAtTime(190, end);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.13 * strength, t + 0.05); e.gain.exponentialRampToValueAtTime(0.0001, end);
    const r = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    r.gain.value = 0.7; l.frequency.value = 27; lg.gain.value = 0.3; l.connect(lg).connect(r.gain); l.start(t); l.stop(end);
    for (const [d, type, m, a] of [[-8, 'sawtooth', 1, 1], [8, 'sawtooth', 1, 1], [0, 'sine', 0.5, 0.8]]) {
      const o = c.createOscillator(), og = c.createGain(); o.type = type; o.detune.value = d; og.gain.value = a;
      o.frequency.setValueAtTime(f * m, t); o.frequency.exponentialRampToValueAtTime(f * m * 0.97, end);
      o.connect(og).connect(lp); o.start(t); o.stop(end + 0.02);
    }
    const s = c.createBufferSource(), sg = c.createGain(); s.buffer = this.noise; sg.gain.value = 0.25;
    s.connect(sg).connect(lp); s.start(t, Math.random() * 0.2, 0.8);
    lp.connect(r).connect(e).connect(g);
  }
  // ...and over it a snarl that strikes at once: two saws a sour step apart
  // (B flat and B, up where the bells and knocks aren't), driven hard so
  // they tear, and a sharp crack of hiss right at the start.
  snarl(g, t, strength) {
    const c = this.ctx, end = t + 0.34, ws = c.createWaveShaper(), drive = c.createGain(), bp = c.createBiquadFilter(), e = c.createGain();
    ws.curve = this.bite; drive.gain.value = 3;
    bp.type = 'bandpass'; bp.Q.value = 0.9; bp.frequency.setValueAtTime(520, t); bp.frequency.exponentialRampToValueAtTime(330, end);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.2 * strength, t + 0.003);
    e.gain.setValueAtTime(0.2 * strength, t + 0.05); e.gain.exponentialRampToValueAtTime(0.0001, end);
    for (const f of [233.08, 246.94]) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.9, end);
      o.connect(drive); o.start(t); o.stop(end + 0.02);
    }
    drive.connect(ws).connect(bp).connect(e).connect(g);
    const s = c.createBufferSource(), hp = c.createBiquadFilter(), q = c.createGain();
    s.buffer = this.noise; hp.type = 'highpass'; hp.frequency.value = 5000;
    q.gain.setValueAtTime(0.15 * strength, t); q.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    s.connect(hp).connect(q).connect(g); s.start(t, Math.random() * 0.8, 0.05);
  }
  // NemesIIS: a small explosion. A low thump that falls away, a burst of
  // crackle that darkens as it goes, and, in full, a rumble after. The
  // smaller one in between is the thump and a short crackle.
  boom(g, t, strength, full) {
    const c = this.ctx, k = full ? 1 : 0.6;
    const o = c.createOscillator(), oe = c.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.25);
    oe.gain.setValueAtTime(0, t); oe.gain.linearRampToValueAtTime(0.5 * strength, t + 0.004); oe.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(oe).connect(g); o.start(t); o.stop(t + 0.42);
    const s = c.createBufferSource(), lp = c.createBiquadFilter(), q = c.createGain(), long = full ? 0.7 : 0.25;
    s.buffer = this.crackle; lp.type = 'lowpass'; lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(6000, t); lp.frequency.exponentialRampToValueAtTime(700, t + long);
    q.gain.setValueAtTime(0, t); q.gain.linearRampToValueAtTime(1.8 * strength * k, t + 0.003); q.gain.exponentialRampToValueAtTime(0.0001, t + long);
    s.connect(lp).connect(q).connect(g); s.start(t, Math.random() * 0.2, long + 0.05);
    if (!full) return;
    const r = c.createBufferSource(), rl = c.createBiquadFilter(), rq = c.createGain(), end = t + 1.6;
    r.buffer = this.noise; r.loop = true; rl.type = 'lowpass'; rl.frequency.value = 130; rl.Q.value = 0.7;
    rq.gain.setValueAtTime(0.0001, t); rq.gain.exponentialRampToValueAtTime(0.16 * strength, t + 0.08); rq.gain.exponentialRampToValueAtTime(0.0001, end);
    r.connect(rl).connect(rq).connect(g); r.start(t, Math.random() * 0.5); r.stop(end + 0.05);
  }
}
