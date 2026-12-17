// The timeline: a bar for each slice of the log, with hours and dates under
// it and names over the busy parts. The wheel zooms in on it. Zoomed in, a
// drag slides it along, and it keeps up with the log as that plays.
import { KINDS, GONE, firstAfter } from './traffic.js';
import { clamp, sky, dir } from './geo.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400, CLOSEST = 60, EDGE = 0.8;       // closest: one minute from end to end
// how long one bar can stand for, and how far apart the marks can be, in seconds
const BARS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 28 * DAY];
const STEPS = [5, 10, 15, 30, 60, 300, 900, 1800, 3600, 10800, 21600, 43200], DAYS = [1, 2, 7, 14], MONTHS = [1, 2, 3, 6, 12, 24, 60];
const FONT = '12px B612, sans-serif', SMALL = '10.5px B612, sans-serif';

const formats = new Map();                         // making one is slow, so keep them
function format(key, options) { let f = formats.get(key); if (!f) formats.set(key, f = new Intl.DateTimeFormat('en-US', options)); return f; }

export class Timeline {
  constructor(server, act) {
    this.server = dir(server.lat, server.lon); this.act = act;
    this.el = $('line'); this.c = $('bars');
    this.on = KINDS.map(() => true);               // which kinds are showing
    this.utc = true; this.t = 0; this.w = 0; this.top = 0; this.waves = []; this.names = []; this.now = null;
    this.a = this.b = 0; this.want = { a: 0, b: 0 };                        // the part in view, and where it's heading
    this.follow = true; this.lim = EDGE; this.dirty = false; this.named = null; this.still = 0; this.busy = '';
    this.listen();
  }

  setDay(day, same) {
    const old = this.day; this.day = day;
    if (same && old && this.zoomed) { const d = (old.t0 - day.t0) / 1000; for (const s of [this, this.want]) { s.a = clamp(s.a + d, 0, day.span - 1); s.b = clamp(s.b + d, s.a + 1, day.span); } }
    else { this.a = this.want.a = 0; this.b = this.want.b = day.span; this.follow = true; this.lim = EDGE; }
    this.top = 0; this.name(this.zoomed && day.look ? day.look(this.a, this.b) : day.waves); this.dirty = true; this.dress();
  }
  dress() { $('whole').hidden = !this.zoomed; this.el.classList.toggle('zoomed', this.zoomed); }
  get zoomed() { return this.want.b - this.want.a < this.day.span * 0.999; }
  x(t) { return (t - this.a) / (this.b - this.a) * this.w; }
  at(px) { return clamp(this.a + clamp(px / this.w, 0, 0.9999) * (this.b - this.a), 0, this.day.span); }

  // ---- moving around ----------------------------------------------------------
  zoom(f, px) {
    const s = this.want, span = this.day.span, L = s.b - s.a, k = clamp(px / this.w, 0, 1), T = s.a + k * L;
    let n = clamp(L * f, Math.min(CLOSEST, span), span); if (n > span * 0.999) n = span;
    s.a = clamp(T - k * n, 0, span - n); s.b = s.a + n; this.moved();
  }
  slide(dx, now) {
    const s = this.want, L = s.b - s.a, a = clamp(s.a - dx / this.w * L, 0, this.day.span - L);
    s.a = a; s.b = a + L; if (now) { this.a = s.a; this.b = s.b; }
    this.moved();
  }
  whole() { this.want.a = 0; this.want.b = this.day.span; this.moved(); }
  // after a move by hand: keep up with the log only if it's still in view
  moved() {
    const s = this.want, p = (this.t - s.a) / (s.b - s.a);
    this.follow = p >= 0 && p <= 1; this.lim = this.follow ? clamp(p, EDGE, 0.985) : EDGE; this.dirty = true; this.still = performance.now(); this.dress();
  }
  // a jump in the log: bring that moment into view
  show(t) { const s = this.want, L = s.b - s.a, p = (t - s.a) / L; this.follow = true; this.lim = clamp(p, EDGE, 0.985); if (p < 0 || p > 1) { s.a = clamp(t - 0.3 * L, 0, this.day.span - L); s.b = s.a + L; this.lim = EDGE; this.dirty = true; } }

  listen() {
    const el = this.el, act = this.act, pts = new Map(), X = (e) => e.clientX - el.getBoundingClientRect().left;
    let x0 = 0, pinch = 0, mid = 0, vel = 0, when = 0;
    const two = () => { const [p, q] = [...pts.values()]; return [Math.max(24, Math.abs(p - q)), (p + q) / 2]; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button')) return;
      const x = X(e); pts.set(e.pointerId, x); el.setPointerCapture(e.pointerId);
      if (pts.size === 2) { this.busy = 'pinch'; [pinch, mid] = two(); return; }
      // on the whole log, or on the white line, a drag scrubs. Zoomed in, it slides.
      x0 = x; vel = 0; this.busy = !this.zoomed || Math.abs(x - this.x(this.t)) < 9 ? 'scrub' : 'press';
      if (this.busy === 'scrub') act.seek(this.at(x));
    });
    el.addEventListener('pointermove', (e) => {
      const x = X(e), was = pts.get(e.pointerId);
      if (was === undefined) { el.classList.toggle('near', this.zoomed && Math.abs(x - this.x(this.t)) < 9); return; }
      pts.set(e.pointerId, x);
      if (this.busy === 'pinch') { if (pts.size === 2) { const [d, m] = two(); this.slide(m - mid, true); this.zoom(pinch / d, m); this.a = this.want.a; this.b = this.want.b; pinch = d; mid = m; } return; }
      if (this.busy === 'scrub') { act.seek(this.at(x)); return; }
      if (this.busy === 'press' && Math.abs(x - x0) > 4) { this.busy = 'slide'; el.classList.add('slide'); this.slide(x - x0, true); when = e.timeStamp; return; }
      if (this.busy === 'slide') { this.slide(x - was, true); vel = vel * 0.6 + (x - was) / Math.max(4, e.timeStamp - when) * 0.4; when = e.timeStamp; }
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (this.busy === 'press' && e.type === 'pointerup') act.seek(this.at(x0));
      if (this.busy === 'slide' && e.timeStamp - when < 60) this.slide(vel * 160);          // a little glide
      if (!pts.size) { this.busy = ''; el.classList.remove('slide'); }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
      if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) this.slide(-(Math.abs(dx) > Math.abs(dy) ? dx : dy));
      else this.zoom(Math.exp(clamp(dy, -120, 120) * (e.ctrlKey ? 0.012 : 0.0036)), X(e));
    }, { passive: false });
    $('names').addEventListener('click', (e) => { const n = this.names.find((x) => x.b === e.target); if (n) act.jump(n.w); });
    $('whole').onclick = () => this.whole();
  }

  // ---- names over the busy parts ------------------------------------------------
  name(waves) {
    this.waves = waves; this.named = { a: this.want.a, b: this.want.b };
    this.names = waves.map((w) => { const b = document.createElement('button'); return { w, b }; });
    $('names').replaceChildren(...this.names.map((n) => n.b)); this.label(); this.mark(this.now);
    if (this.onNames) this.onNames(waves);
  }
  // with only NemesIIS showing, the place says enough
  label() {
    const g = this.c.getContext('2d'), alone = this.on.filter(Boolean).length === 1; g.font = FONT;
    for (const n of this.names) { n.b.textContent = alone && n.w.only && n.w.most ? n.w.most : n.w.label || n.w.name; n.width = g.measureText(n.b.textContent).width + 8; }
  }
  mark(w) { this.now = w; for (const n of this.names) n.b.classList.toggle('on', n.w === w); }
  // where two would overlap, NemesIIS wins, then the bigger wave
  place() {
    const rank = (w) => (w.only ? 1e9 : 0) + (w.through ? 1e8 : 0) + (w.n || 0), taken = this.zoomed ? [[this.w - $('whole').offsetWidth, 1e9]] : [];
    for (const n of [...this.names].sort((p, q) => rank(q.w) - rank(p.w))) {
      const l = Math.max(this.a, n.w.from), r = Math.min(this.b, n.w.to), h = n.width / 2;
      let show = r > l && this.on[n.w.kind];
      if (show) {
        const x = clamp(this.x((l + r) / 2), h, Math.max(h, this.w - h)), box = [x - h - 4, x + h + 4];
        show = !taken.some((t) => box[0] < t[1] && box[1] > t[0]);
        if (show) { taken.push(box); n.b.style.transform = `translateX(${(x - h).toFixed(1)}px)`; }
      }
      n.b.style.visibility = show ? '' : 'hidden';
    }
  }

  // ---- every frame ----------------------------------------------------------------
  tick(t) {
    this.t = t; const s = this.want, L = s.b - s.a;
    if (this.zoomed && !this.busy) {
      const p = (t - s.a) / L;
      if (p >= 0 && p <= 1) this.follow = true;
      if (this.follow && (p > this.lim || p < 0)) {
        const a = clamp(t - (p > this.lim && p < this.lim + 0.3 ? this.lim : 0.2) * L, 0, this.day.span - L), d = a - s.a;
        if (d) { s.a = a; s.b = a + L; if (Math.abs(d) < L * 0.3) { this.a += d; this.b += d; } this.dirty = true; }
      }
    }
    if (this.a !== s.a || this.b !== s.b) {
      const k = 0.28; this.a += (s.a - this.a) * k; this.b += (s.b - this.b) * k;
      if (Math.abs(this.a - s.a) + Math.abs(this.b - s.b) < L * 0.0005) { this.a = s.a; this.b = s.b; }
      this.dirty = true;
    }
    // zoomed in, smaller waves are worth a name too
    if (this.day.look && !this.busy && performance.now() - this.still > 260) {
      const n = this.named, l = n.b - n.a;
      if (Math.abs(L / l - 1) > 0.12 || Math.abs(s.a - n.a) > l * 0.2) { this.name(this.zoomed ? this.day.look(s.a, s.b) : this.day.waves); this.dirty = true; }
    }
    if (this.dirty) this.draw();
    const x = this.x(t), h = $('head'); h.style.transform = `translateX(${x.toFixed(1)}px)`; h.style.visibility = x < -1 || x > this.w + 1 ? 'hidden' : '';
  }

  size() {
    const c = this.c, { width: w, height: h } = c.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
    if (!w) return;
    this.w = w; this.h = h; this.d = d; c.width = Math.round(w * d); c.height = Math.round(h * d);
    this.label(); this.draw();
  }

  draw() {
    const { w, h, a, b, day } = this; if (!w || !day) return;
    this.dirty = false;
    const g = this.c.getContext('2d'), L = b - a, px = w / L, base = h - 28;       // hours go under this, and dates under those
    g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, w, h);
    const from = day.t0 / 1000, zone = this.utc ? { timeZone: 'UTC' } : {}, z = this.utc ? 'u' : 'l';
    const east = this.utc ? 0 : -new Date((from + a) * 1000).getTimezoneOffset() * 60, X = (t) => (t - from - a) * px;

    const step = STEPS.find((s) => s * px > (s < 60 ? 72 : 64));
    g.font = SMALL; g.textAlign = 'center'; g.fillStyle = 'rgba(205, 219, 236, .62)';
    if (step) {
      const sec = step < 60 ? { second: '2-digit' } : {};
      const f = this.utc ? format('h' + z + (step < 60), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...sec, ...zone }) : step >= 3600 ? format('H', { hour: 'numeric' }) : format('m' + (step < 60), { hour: 'numeric', minute: '2-digit', ...sec });
      for (let t = Math.ceil((from + a + east) / step) * step - east; t < from + b; t += step) {
        const x = X(t); g.fillRect(x, base, 1, 3);
        if (x > 20 && x < w - 20) g.fillText(f.format(t * 1000), x, base + 12);
      }
    }
    const line = step ? h - 2 : base + 16, tick = step ? 28 : 5;
    g.font = FONT;
    const every = DAYS.find((n) => n * DAY * px > 50);
    if (every) {
      const f = format('d' + z, { month: 'short', day: 'numeric', ...zone });
      for (let d = Math.floor((from + a + east) / DAY); d * DAY - east < from + b; d++) {
        const x0 = X(d * DAY - east), x1 = x0 + DAY * px, l = Math.max(0, x0), r = Math.min(w, x1);
        if (d % every) continue;
        if (x0 > 0) { g.fillStyle = 'rgba(205, 219, 236, .30)'; g.fillRect(x0, base, 1, tick); }        // midnight
        if (every === 1 && r - l < 44) continue;                                                       // only a sliver of that day
        g.fillStyle = 'rgba(225, 234, 245, .88)'; g.fillText(f.format((d + 0.5) * DAY * 1000 - east * 1000), clamp((l + r) / 2, 22, w - 22), line);
      }
    } else {                                                                                           // years of it: months
      const n = MONTHS.find((m) => m * 30.4 * DAY * px > 62) || 120, at0 = new Date((from + a) * 1000);
      const first = this.utc ? at0.getUTCFullYear() * 12 + at0.getUTCMonth() : at0.getFullYear() * 12 + at0.getMonth();
      const start = (m) => (this.utc ? Date.UTC(Math.floor(m / 12), m % 12, 1) : new Date(Math.floor(m / 12), m % 12, 1).getTime()) / 1000;
      const short = format('M' + z, { month: 'short', ...zone }), full = format('Y' + z, { month: 'short', year: 'numeric', ...zone }), year = format('y' + z, { year: 'numeric', ...zone });
      g.textAlign = 'left'; let said = false;
      for (let m = first - first % n; start(m) < from + b; m += n) {
        const x = X(start(m)); if (x < 0) continue;
        g.fillStyle = 'rgba(205, 219, 236, .30)'; g.fillRect(x, base, 1, 18);
        if (x > w - 58) break;
        g.fillStyle = 'rgba(225, 234, 245, .88)'; g.fillText((n >= 12 ? year : m % 12 === 0 || !said ? full : short).format((start(m) + 43200) * 1000), x + 5, line); said = true;
      }
      g.textAlign = 'center';
    }
    // night at the server, from the same sun that lights the globe
    if (L < 12 * DAY) for (let i = 0; i < w; i += 2) {
      const s = sky(day.t0 + (a + i / px) * 1000), k = clamp((dir(s.sunLat, s.sunLon).dot(this.server) + 0.12) / 0.3, 0, 1);
      g.fillStyle = `rgba(${(140 + 60 * k) | 0},${(175 + 30 * k) | 0},${(220 - 30 * k) | 0},${(0.07 + 0.13 * k).toFixed(3)})`; g.fillRect(i, base - 3, 2, 3);
    }

    // the bars, each one starting on a round time
    const K = KINDS.length, bar = BARS.find((s) => s * px >= 3) || Math.ceil(3 / px / DAY) * DAY, wide = bar * px, { ev, before } = day;
    const rows = []; let top = 1, i0 = -1;
    for (let k = Math.floor((from + a + east) / bar); ; k++) {
      const t = k * bar - east - from; if (t >= b) break;
      if (i0 < 0) i0 = firstAfter(ev, t);
      const i1 = firstAfter(ev, t + bar), v = []; let sum = 0;
      for (let j = 0; j < K; j++) { const n = this.on[j] ? before[i1 * K + j] - before[i0 * K + j] : 0; v.push(n); sum += n; }
      if (sum) rows.push({ x: (t - a) * px, v, sum }); top = Math.max(top, sum); i0 = i1;
    }
    this.top = this.top ? this.top * Math.pow(top / this.top, 0.25) : top;             // ease to a new height
    if (Math.abs(this.top - top) > top * 0.01) this.dirty = true; else this.top = top;
    for (let k = 0; k < K; k++) {
      g.fillStyle = KINDS[k].css; g.globalAlpha = k < GONE ? 0.75 : 0.95;
      for (const r of rows) {
        if (!r.v[k]) continue;
        const H = clamp(Math.sqrt(r.sum / this.top) * (base - 8), 1.5, base - 4), z = H * r.v[k] / r.sum;
        r.y = (r.y ?? base - 4) - z; g.fillRect(r.x, r.y, Math.max(1, wide - 1), z);
      }
    }
    g.globalAlpha = 1;
    // which part of the log this is
    if (this.zoomed) {
      const l = a / day.span * w, r = Math.max(10, L / day.span * w);
      g.fillStyle = 'rgba(205, 219, 236, .16)'; g.fillRect(0, 0, w, 2); g.fillStyle = 'rgba(143, 220, 255, .85)'; g.fillRect(Math.min(l, w - r), 0, r, 2);
    }
    this.place();
  }
}
