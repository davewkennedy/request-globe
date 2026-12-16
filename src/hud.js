// Everything on the glass: clock, counts, the log going by, the timeline,
// the source menu, and the card for one request.
//
// Real logs hold text written by strangers, so anything from a request goes
// in with textContent, never as HTML.
import { KINDS, PROBE, NEMESIS, totalsAt, turnedAway } from './traffic.js';
import { clamp, sky, dir } from './geo.js';

const $ = (id) => document.getElementById(id);
const num = (n) => n.toLocaleString('en-US');
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const ICON = { pause: '<svg viewBox="0 0 16 16"><path d="M3 2h3.6v12H3zM9.4 2H13v12H9.4z"/></svg>', play: '<svg viewBox="0 0 16 16"><path d="M4 1.6 14 8 4 14.4z"/></svg>' };
const r1 = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const speedName = (s) => (s === 'live' ? 'Live' : s === 1 ? 'Real time' : s < 60 ? `${r1(s)} sec/s` : s < 3600 ? `${r1(s / 60)} min/s` : s === 3600 ? '1 hr/s' : `${r1(s / 3600)} hrs/s`);
export const SPEEDS = [1, 10, 120, 300, 900, 3600, 3 * 3600, 5 * 3600];        // seconds of log per second
const ago = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} sec` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} hours`);
const zoned = (timeZone) => ({
  time: new Intl.DateTimeFormat('en-US', timeZone ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone } : { hour: 'numeric', minute: '2-digit' }),
  date: new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone }),
  full: new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: timeZone ? 'h23' : undefined, timeZone }),
});
const ZONES = { utc: zoned('UTC'), local: zoned(undefined) };
// how far apart the marks under the timeline can be, in seconds
const STEPS = [60, 300, 900, 1800, 3600, 10800, 21600, 43200], DAY = 86400, DAYS = [1, 2, 7, 14, 30, 91, 182, 365];

export class Hud {
  constructor(day, server, act) {
    this.act = act; this.server = server;
    this.feedQ = []; this.feedAt = 0; this.wave = null; this.last = {};
    this.on = KINDS.map(() => true);       // which kinds are showing
    for (const [i, k] of KINDS.entries()) {
      const b = make('button'); b.dataset.k = i; b.setAttribute('aria-pressed', 'true'); b.style.setProperty('--c', k.css); b.title = k.tip;
      b.append(make('i'), make('span', k.label), make('span', '0', 'n')); $('tally').append(b);
    }
    this.nums = [...document.querySelectorAll('#tally .n')];
    $('tally').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); this.on[+b.dataset.k] = on; act.show(+b.dataset.k, on); this.resize(); });
    $('play').onclick = () => act.toggle();
    $('tour').onclick = () => act.tour();
    $('sound').onclick = () => act.sound();
    $('clean').onclick = () => this.clean(true);
    $('close').onclick = () => act.close();
    $('ride').onclick = () => act.ride();
    let z = 'utc'; try { z = localStorage.getItem('globe-zone') || z; } catch { /* no storage: UTC it is */ }
    this.setZone(z);
    $('zone').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) this.setZone(b.dataset.z); });
    // three small menus, each above its own button
    const menus = [['logs', 'menu'], ['speed', 'speeds'], ['gear', 'settings']].map(([b, m]) => [$(b), $(m)]);
    const place = () => {
      for (const [b, m] of menus) {
        if (m.hidden) continue;
        const r = b.getBoundingClientRect(), w = m.offsetWidth;
        m.style.left = `${clamp(r.left + r.width / 2 - w / 2, 10, innerWidth - w - 10)}px`; m.style.bottom = `${innerHeight - r.top + 8}px`;
      }
    };
    const menu = (name) => {                 // opens that one, or closes it, and closes the others
      for (const [b, m] of menus) { m.hidden = m.id !== name || !m.hidden; b.setAttribute('aria-expanded', !m.hidden); }
      place();
    };
    menu.open = () => menus.some(([, m]) => !m.hidden);
    for (const [b, m] of menus) b.onclick = () => menu(m.id);
    addEventListener('resize', place);
    $('m-demo').onclick = () => { menu(); act.demo(); };
    $('m-live').onclick = () => { menu(); act.live(); };
    for (const s of ['live', ...SPEEDS]) { const b = make('button', speedName(s)); b.setAttribute('role', 'menuitemradio'); b.dataset.s = s; b.onclick = () => { menu(); act.speed(s); }; $('speeds').append(b); }
    $('s-fixed').onclick = () => act.fixed();
    $('s-light').onclick = () => act.light();
    $('m-file').onclick = () => $('file').click();
    $('file').onchange = (e) => { menu(); if (e.target.files.length) act.files([...e.target.files]); e.target.value = ''; };
    addEventListener('pointerdown', (e) => { if (menu.open() && !e.target.closest('.menu, #logs, #speed, #gear')) menu(); }, true);
    $('logs').hidden = WEB; $('about').hidden = !WEB;       // a page on the web only plays the made-up day
    if (!WEB) this.drops(act);

    const line = $('line');
    const at = (e) => { const r = line.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 0.9999) * this.day.span; };
    this.keys(act, menu, line, at);
    this.setDay(day, 'demo');
  }
  drops(act) {
    addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
    addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
    addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); if (e.dataTransfer.files.length) act.files([...e.dataTransfer.files]); });
  }
  keys(act, menu, line, at) {
    let drag = false;
    line.addEventListener('pointerdown', (e) => { if (e.target.closest('#names button')) return; drag = true; line.setPointerCapture(e.pointerId); act.seek(at(e)); });
    line.addEventListener('pointermove', (e) => { if (drag) act.seek(at(e)); });
    for (const n of ['pointerup', 'pointercancel']) line.addEventListener(n, () => { drag = false; });
    $('names').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) act.jump(this.day.waves[+b.dataset.w]); });
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
      if (e.key === ' ') { e.preventDefault(); act.toggle(); }
      else if (e.key === 'h' || e.key === 'H') this.clean(!document.body.classList.contains('clean'));
      else if (e.key === 't' || e.key === 'T') act.tour();
      else if (e.key === 'u' || e.key === 'U') this.setZone(this.zone === 'utc' ? 'local' : 'utc');
      else if (e.key === 'Escape') { if (menu.open()) menu(); else { act.close(); this.clean(false); } }
      else if (e.key === 'ArrowRight') act.nudge(1 / 144);
      else if (e.key === 'ArrowLeft') act.nudge(-1 / 144);
    });
  }
  setZone(z) {
    this.zone = z === 'local' ? 'local' : 'utc'; this.minute = null;
    for (const b of $('zone').children) b.setAttribute('aria-pressed', b.dataset.z === this.zone);
    try { localStorage.setItem('globe-zone', this.zone); } catch { /* fine */ }
    if (this.shown) this.card(this.shown);
    if (this.day) this.resize();
  }
  can({ live, files }) {
    $('m-live').disabled = !live; $('m-file').disabled = !files;
    $('m-why').hidden = live && files;
    $('m-why').textContent = !files ? 'To use your own logs, start it with "Request Globe.cmd".' : 'Live needs a live.json file. See README.md.';
    $('m-about').hidden = !files;
  }
  clean(on) { document.body.classList.toggle('clean', on); }
  show() { $('hud').hidden = false; this.resize(); }
  say(text) { $('say').textContent = text || ''; $('say').classList.toggle('on', !!text); clearTimeout(this.sayT); if (text && !text.endsWith('…') && !/^Reading/.test(text)) this.sayT = setTimeout(() => this.say(''), 9000); }
  sub(text) { this.set('sub', text); }

  setDay(day, src, same) {
    this.day = day; this.src = src; this.waveFrom = null;
    for (const [id, s] of [['m-demo', 'demo'], ['m-file', 'files'], ['m-live', 'live']]) $(id).setAttribute('aria-checked', src === s);
    if (src !== 'live') this.sub(day.label);
    this.nums[1].previousElementSibling.textContent = day.real ? 'Errors' : KINDS[1].label;
    this.nums[1].parentNode.title = day.real ? 'Ordinary requests that failed, such as an old link' : KINDS[1].tip;
    $('names').replaceChildren(...day.waves.map((w, i) => { const b = make('button', w.label || w.name); b.dataset.w = i; b.style.left = `${clamp((w.from + w.to) / 2 / day.span * 100, 4, 96)}%`; return b; }));
    this.names = [...document.querySelectorAll('#names button')];
    if (!same) { $('feed').replaceChildren(); this.feedQ.length = 0; this.wave = null; $('note').classList.remove('on'); }
    else if (this.wave) this.wave = day.waves.find((w) => Math.abs(w.from - this.wave.from) < 60) || null;
    this.names.forEach((b, i) => b.classList.toggle('on', day.waves[i] === this.wave));
    this.resize();
  }

  resize() {
    const c = $('bars'), w = c.clientWidth, h = c.clientHeight, d = Math.min(3, devicePixelRatio || 1);
    if (!w) return;
    c.width = w * d; c.height = h * d;
    const g = c.getContext('2d'); g.scale(d, d);
    const { hist, bins, span, t0 } = this.day, n = Math.min(bins, Math.floor(w / 3)), bw = w / n;
    const K = KINDS.length, base = h - 28;                         // hours go under this, and dates under those
    const step = STEPS.find((s) => s / span * w > 64), timeZone = this.zone === 'utc' ? 'UTC' : undefined;
    const name = new Intl.DateTimeFormat('en-US', timeZone ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone } : step >= 3600 ? { hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' });
    const every = DAYS.find((n) => n * DAY / span * w > 50) || DAYS[DAYS.length - 1];
    const date = new Intl.DateTimeFormat('en-US', every < 30 ? { month: 'short', day: 'numeric', timeZone } : { month: 'short', year: 'numeric', timeZone });
    const east = timeZone ? 0 : -new Date(t0).getTimezoneOffset() * 60, from = t0 / 1000;
    g.font = '10.5px B612, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(205, 219, 236, .62)';
    if (step) for (let t = Math.ceil((from + east) / step) * step - east; t < from + span; t += step) {
      const x = (t - from) / span * w; g.fillRect(x, base, 1, 3);
      if (x > 20 && x < w - 20) g.fillText(name.format(t * 1000), x, base + 12);
    }
    g.font = '12px B612, sans-serif';
    for (let d = Math.floor((from + east) / DAY); d * DAY - east < from + span; d++) {
      const a = (d * DAY - east - from) / span * w, z = a + DAY / span * w, l = Math.max(0, a), r = Math.min(w, z);
      if (d % every) continue;
      if (a > 0) { g.fillStyle = 'rgba(205, 219, 236, .30)'; g.fillRect(a, base, 1, step ? 28 : 5); }        // midnight
      if (every === 1 && r - l < 44) continue;                                                             // only a sliver of that day
      g.fillStyle = 'rgba(225, 234, 245, .88)'; g.fillText(date.format((d + 0.5) * DAY * 1000 - east * 1000), clamp((l + r) / 2, 22, w - 22), step ? h - 2 : base + 16);
    }
    // night at the server, from the same sun that lights the globe
    if (span < 12 * 86400) {
      const S = dir(this.server.lat, this.server.lon);
      for (let i = 0; i < w; i++) {
        const s = sky(t0 + (i / w) * span * 1000), k = clamp((dir(s.sunLat, s.sunLon).dot(S) + 0.12) / 0.3, 0, 1);
        g.fillStyle = `rgba(${140 + 60 * k},${175 + 30 * k},${220 - 30 * k},${0.07 + 0.13 * k})`; g.fillRect(i, base - 3, 1, 3);
      }
    }
    let top = 1; const rows = [];
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * bins / n), b = Math.max(a + 1, Math.floor((i + 1) * bins / n));
      const v = KINDS.map((_, k) => { let s = 0; if (this.on[k]) for (let j = a; j < b; j++) s += hist[k][j]; return s; });
      v.sum = v.reduce((p, q) => p + q, 0); rows.push(v); top = Math.max(top, v.sum);
    }
    rows.forEach((v, i) => {
      const sum = v.sum, H = sum ? Math.max(1.5, Math.sqrt(sum / top) * (base - 8)) : 0;
      let y = base - 4;
      for (let k = 0; k < K; k++) { const z = sum ? H * v[k] / sum : 0; g.fillStyle = KINDS[k].css; g.globalAlpha = k === 0 ? 0.75 : 0.95; g.fillRect(i * bw, y - z, Math.max(1, bw - 1), z); y -= z; }
    });
    g.globalAlpha = 1;
    this.lineW = w;
    // Names of what's showing. Where two would overlap, NemesIIS wins, then
    // the bigger wave. With only NemesIIS showing, the place says enough.
    const kept = [], waves = this.day.waves, rank = (w) => (w.only ? 1e9 : 0) + (w.through ? 1e8 : 0) + (w.n || 0);
    const alone = this.on.filter(Boolean).length === 1;
    for (const i of waves.map((_, j) => j).sort((a, b) => rank(waves[b]) - rank(waves[a]))) {
      const b = this.names[i], o = waves[i]; b.style.visibility = this.seen(o) ? '' : 'hidden';
      b.textContent = alone && o.only && o.most ? o.most : o.label || o.name;
      const r = b.getBoundingClientRect();
      if (!r.width || !this.seen(o)) continue;
      if (kept.some((k) => r.left < k.right + 4 && r.right > k.left - 4)) b.style.visibility = 'hidden'; else kept.push(r);
    }
  }

  seen(w) { return this.on[w.kind]; }
  set(id, v) { if (this.last[id] !== v) { this.last[id] = v; $(id).textContent = v; } }
  state({ playing, speed, tour, sound, fixed, light }) {
    $('play').innerHTML = playing ? ICON.pause : ICON.play; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('speed').textContent = speedName(speed); $('speed').classList.toggle('live', speed === 'live');
    for (const b of $('speeds').children) { b.setAttribute('aria-checked', b.dataset.s === String(speed)); b.hidden = b.dataset.s === 'live' && this.src !== 'live'; }
    $('s-fixed').setAttribute('aria-checked', fixed); $('s-light').setAttribute('aria-checked', light);
    this.live = speed === 'live'; this.playing = playing; this.subAt = 0;
    $('tour').setAttribute('aria-pressed', tour); $('sound').setAttribute('aria-pressed', sound);
    if (this.lineW && this.lineW !== $('bars').clientWidth) this.resize();       // a longer speed name nudges the line
  }

  tick(t, idx, realNow) {
    const day = this.day, ms = day.t0 + t * 1000, min = Math.floor(ms / 60000);
    if (min !== this.minute) { this.minute = min; const f = ZONES[this.zone]; this.set('time', f.time.format(ms)); this.set('date', f.date.format(ms)); }
    totalsAt(day, idx).forEach((n, k) => { const x = num(n); if (this.nums[k].textContent !== x) this.nums[k].textContent = x; });
    $('head').style.transform = `translateX(${(t / day.span * (this.lineW || 0)).toFixed(1)}px)`;

    if (this.src === 'live' && realNow > (this.subAt || 0)) {
      this.subAt = realNow + 1000;
      const e = day.ev[Math.min(idx, day.ev.length) - 1];
      this.sub(this.live ? `Live, about a minute behind. ${e ? `Last request ${ago(t - e.t)} ago.` : 'Nothing yet.'}`
        : `Your server ${ago(this.act.behind())} ago${this.playing ? ', catching up to live' : ''}.`);
    }

    const on = day.waves.filter((x) => t > x.from && t < x.to && this.seen(x));
    let w = on.find((x) => x.only) || on[0] || null;
    if (!w && this.wave && realNow < this.holdTo && this.seen(this.wave)) w = this.wave;       // at high speed, leave it up long enough to read
    if (w !== this.wave) {
      this.wave = w; const n = $('note');
      n.classList.toggle('on', !!w);
      this.names.forEach((b, i) => b.classList.toggle('on', day.waves[i] === w));
      if (w) { n.replaceChildren(make('b', w.name), make('span', w.tag), make('em')); this.waveFrom = null; this.noteAt = 0; this.holdTo = realNow + 2500; }
    }
    if (w && realNow > (this.noteAt || 0)) {
      this.noteAt = realNow + 200;
      const upTo = Math.min(idx, this.act.indexAt(w.to));
      if (this.waveFrom === null || upTo < this.waveFrom) { this.waveFrom = this.act.indexAt(w.from); this.tries = this.through = 0; }
      for (; this.waveFrom < upTo; this.waveFrom++) { const e = day.ev[this.waveFrom]; if (w.only ? e.kind === w.only : e.kind >= PROBE) { this.tries++; if (!turnedAway(e)) this.through++; } }
      const n = this.tries, through = this.through;
      $('note').children[2].textContent = n > 0 ? `${num(n)} ${n === 1 ? 'try' : 'tries'}, ${through ? num(through) : 'none'} got a page back` : '';
    }
    if (this.feedQ.length && realNow > this.feedAt) {
      const e = this.feedQ[this.feedQ.length - 1]; this.feedQ.length = 0;
      this.feedAt = realNow + 130;
      const li = make('li'); li.style.setProperty('--c', KINDS[e.kind].css);
      li.append(make('span', `${e.city ? e.city.name : 'Unknown place'}  ${e.q.p}`), make('b', e.status));
      const f = $('feed'); f.prepend(li); while (f.children.length > 14) f.lastChild.remove();
    }
  }
  feed(e) { this.feedQ.push(e); if (this.feedQ.length > 40) this.feedQ.splice(0, 30); }

  card(e) {
    const c = $('card'); this.shown = e; document.body.classList.toggle('reading', !!e);
    c.hidden = !e; if (!e) return;
    c.style.setProperty('--c', KINDS[e.kind].css);
    $('c-path').textContent = `${e.q.m} ${e.q.p}`; $('c-status').textContent = e.status;
    const bad = e.kind >= PROBE;
    const end = e.kind === NEMESIS && !turnedAway(e) ? ` The server answered ${e.status}. If it didn't have Microsoft's December 2026 fix at the time, treat this as a break-in and look into it.`
      : bad && !turnedAway(e) ? (/^\/(\?|$)/.test(e.q.p) ? ` The server answered with its home page (${e.status}).` : ` The server answered ${e.status}, so it's worth checking what's at that address.`)
      : bad && e.status < 400 ? ` The server only pointed it to another address (${e.status}), usually the secure version of the site.`
      : e.status === 404 ? (bad ? ' The server has nothing there, so it answered 404.' : ' The server answered 404, not found.')
      : e.status === 403 ? ' The server refused it (403).' : e.status === 401 ? ' The server asked for a password (401).' : e.status === 405 ? " The server doesn't accept that kind of request (405)."
      : e.status >= 500 ? ` The server hit an error (${e.status}).` : e.status >= 400 ? ` The server turned it down (${e.status}).`
      : e.status === 304 ? " Nothing had changed, so the server didn't send it again." : e.status >= 300 ? ' It was sent on to another address.' : '';
    $('c-why').textContent = e.q.why + end;
    const day = this.day, when = `${ZONES[this.zone].full.format(day.t0 + e.t * 1000)} ${this.zone === 'utc' ? 'UTC' : 'local time'}`;
    const rows = [['From', e.city ? [e.city.name, e.city.land].filter(Boolean).join(', ') : 'Unknown place'], ['Address', day.real ? e.ip : `${e.ip} (made up)`], ['Time', when], ['Sent by', e.ua]];
    if (e.q.cve) rows.splice(1, 0, ['Known as', e.q.cve]);
    $('c-facts').replaceChildren(...rows.flatMap(([a, b]) => [make('dt', a), make('dd', b)]));
    $('ride').hidden = !e.city || !!e.city.home;
  }
  pin(id, x, y, on, text) {
    const p = $(id); p.style.opacity = on ? 1 : 0;
    if (on) p.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (text !== undefined && this.last[id] !== text) { this.last[id] = text; p.firstElementChild.textContent = text; }
  }
}
