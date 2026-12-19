// Everything on the glass: clock, counts, the log going by, the menus, and
// the card for one request. The timeline has its own file.
//
// Real logs hold text written by strangers, so anything from a request goes
// in with textContent, never as HTML.
import { KINDS, GONE, PROBE, NEMESIS, totalsAt, turnedAway } from './traffic.js';
import { clamp } from './geo.js';
import { Timeline } from './timeline.js';
import { num, some, placeName, sumUp } from './ending.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const ICON = { pause: '<svg viewBox="0 0 16 16"><path d="M3 2h3.6v12H3zM9.4 2H13v12H9.4z"/></svg>', play: '<svg viewBox="0 0 16 16"><path d="M4 1.6 14 8 4 14.4z"/></svg>' };
const r1 = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const speedName = (s) => (s === 'live' ? 'Live' : s === 1 ? 'Real time' : s < 60 ? `${r1(s)} sec/s` : s < 3600 ? `${r1(s / 60)} min/s` : s === 3600 ? '1 hr/s' : s < DAY_S ? `${r1(s / 3600)} hrs/s` : s === DAY_S ? '1 day/s' : `${r1(s / DAY_S)} days/s`);
export const DAY_S = 86400;
export const SPEEDS = [1, 10, 120, 300, 900, 3600, 3 * 3600, 5 * 3600, DAY_S];        // seconds of log per second
const ago = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} sec` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} hours`);
const zoned = (timeZone) => ({
  time: new Intl.DateTimeFormat('en-US', timeZone ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone } : { hour: 'numeric', minute: '2-digit' }),
  date: new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone }),
  dated: new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone }),
  full: new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: timeZone ? 'h23' : undefined, timeZone }),
});
const ZONES = { utc: zoned('UTC'), local: zoned(undefined) };

export class Hud {
  constructor(day, server, act) {
    this.act = act; this.line = new Timeline(server, act);
    this.feedQ = []; this.feedAt = 0; this.rows = 14; this.wave = null; this.last = {};
    for (const [i, k] of KINDS.entries()) {
      const b = make('button'); b.dataset.k = i; b.setAttribute('aria-pressed', 'true'); b.style.setProperty('--c', k.css); b.title = k.tip;
      b.append(make('i'), make('span', k.label), make('span', '0', 'n')); $('tally').append(b);
    }
    this.nums = [...document.querySelectorAll('#tally .n')];
    $('tally').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); this.line.on[+b.dataset.k] = on; this.line.label(); this.line.dirty = true; act.show(+b.dataset.k, on); });
    $('play').onclick = () => act.toggle();
    $('tour').onclick = () => act.tour();
    $('sound').onclick = () => act.sound();
    $('clean').onclick = () => this.clean(true);
    $('close').onclick = () => act.close(); $('c-copy').onclick = () => this.copy();
    $('ride').onclick = () => act.ride();
    $('only').onclick = () => act.only(); $('w-all').onclick = () => act.everyone(); $('w-next').onclick = () => act.next();
    $('again').onclick = () => act.toggle(); $('e-close').onclick = () => this.ending(false);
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
      document.body.classList.toggle('menus', menu.open()); place();
    };
    menu.open = () => menus.some(([, m]) => !m.hidden);
    for (const [b, m] of menus) b.onclick = () => menu(m.id);
    addEventListener('resize', place);
    $('m-demo').onclick = () => { menu(); act.demo(); };
    $('m-live').onclick = () => { menu(); act.live(); };
    for (const s of ['live', ...SPEEDS]) { const b = make('button', speedName(s)); b.setAttribute('role', 'menuitemradio'); b.dataset.s = s; b.onclick = () => { menu(); act.speed(s); }; $('speeds').append(b); }
    $('s-flat').onclick = () => act.flat();
    $('s-fixed').onclick = () => act.fixed();
    $('s-light').onclick = () => act.light();
    $('s-prints').onclick = () => act.prints(); $('s-list').onclick = () => act.list(); $('s-beside').onclick = () => act.beside(); $('s-hum').onclick = () => act.hum();
    $('m-file').onclick = () => { menu(); act.open(); };
    $('m-folder').onclick = () => { menu(); act.folder(); };
    for (const id of ['file', 'folder']) $(id).onchange = (e) => { menu(); if (e.target.files.length) act.files([...e.target.files], id === 'folder'); e.target.value = ''; };
    addEventListener('pointerdown', (e) => { if (menu.open() && !e.target.closest('.menu, #logs, #speed, #gear')) menu(); }, true);
    $('logs').hidden = WEB; $('about').hidden = !WEB;       // a page on the web only plays the made-up day
    if (!WEB) this.drops(act);

    // zooming the timeline finds other waves: keep hold of the one that's on
    this.line.onNames = (waves) => { const w = this.wave; if (!w) return; this.wave = waves.find((x) => Math.abs(x.from - w.from) < 60) || waves.find((x) => x.name === w.name && x.from < w.to && x.to > w.from) || null; this.line.mark(this.wave); if (!this.wave) $('note').classList.remove('on'); };
    this.keys(act, menu);
    this.setDay(day, 'demo');
  }
  drops(act) {
    addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
    addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
    addEventListener('drop', (e) => {
      e.preventDefault(); document.body.classList.remove('drop');
      const got = [...e.dataTransfer.items].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);       // these can be folders
      if (got.length) act.drop(got); else if (e.dataTransfer.files.length) act.files([...e.dataTransfer.files]);
    });
  }
  keys(act, menu) {
    const step = () => (this.line.want.b - this.line.want.a) / 144;       // of what the timeline shows
    // A click leaves its button in focus, and then Space would press it again
    // instead of pausing. Someone using the keyboard still needs the focus.
    addEventListener('click', (e) => { if (e.detail && document.activeElement) document.activeElement.blur(); });
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
      if (e.key === ' ') { e.preventDefault(); act.toggle(); }
      else if (e.key === 'h' || e.key === 'H') this.clean(!document.body.classList.contains('clean'));
      else if (e.key === 't' || e.key === 'T') act.tour();
      else if (e.key === 'l' || e.key === 'L') act.list();
      else if (e.key === 'u' || e.key === 'U') this.setZone(this.zone === 'utc' ? 'local' : 'utc');
      else if (e.key === 'Escape') { if (menu.open()) menu(); else if (this.shown || document.body.classList.contains('clean')) { act.close(); this.clean(false); } else if (this.over) this.ending(false); else act.everyone(); }
      else if (e.key === 'ArrowRight') act.nudge(step());
      else if (e.key === 'ArrowLeft') act.nudge(-step());
    });
  }
  setZone(z) {
    this.zone = z === 'local' ? 'local' : 'utc'; this.minute = null;
    for (const b of $('zone').children) b.setAttribute('aria-pressed', b.dataset.z === this.zone);
    try { localStorage.setItem('globe-zone', this.zone); } catch { /* fine */ }
    if (this.shown) this.card(this.shown); if (this.over) this.ending(true);
    this.line.utc = this.zone === 'utc'; this.line.dirty = true;
  }
  can({ live, files }) {
    $('m-live').disabled = !live; $('m-file').disabled = $('m-folder').disabled = !files;
    $('m-why').hidden = live && files;
    $('m-why').textContent = !files ? 'To use your own logs, start it with "Request Globe.cmd".' : 'Live needs a live.json file. See README.md.';
    $('m-about').hidden = !files;
  }
  clean(on) { document.body.classList.toggle('clean', on); }
  show() { $('hud').hidden = false; this.resize(); }
  say(text) { $('say').textContent = text || ''; $('say').classList.toggle('on', !!text); clearTimeout(this.sayT); if (text && !text.endsWith('…') && !/^Reading/.test(text)) this.sayT = setTimeout(() => this.say(''), 9000); }
  // a hint waits until nothing else is being said, and can be taken back
  hint(text) { if ($('say').classList.contains('on')) return false; this.say(text); this.hinted = text; return true; }
  unhint() { if (this.hinted && $('say').textContent === this.hinted) this.say(''); this.hinted = null; }
  sub(text) { this.set('sub', text); }

  setDay(day, src, same) {
    this.day = day; this.src = src; this.waveFrom = null;
    for (const [id, s] of [['m-demo', 'demo'], ['m-file', 'files'], ['m-folder', 'folder'], ['m-live', 'live']]) $(id).setAttribute('aria-checked', (src === 'files' && day.folder ? 'folder' : src) === s);
    if (src !== 'live') this.sub(day.label);
    const year = (ms) => new Date(ms).getFullYear(); this.dated = !!day.real && (year(day.t0) !== year(Date.now()) || year(day.t0 + day.span * 1000) !== year(day.t0)); this.minute = null;
    this.nums[GONE].previousElementSibling.textContent = day.real ? 'Errors' : KINDS[GONE].label;
    this.nums[GONE].parentNode.title = day.real ? 'Ordinary requests that failed, such as an old link' : KINDS[GONE].tip;
    if (!same) { $('feed').replaceChildren(); $('shade').style.setProperty('--rows', this.shaded = 0); this.feedQ.length = 0; this.wave = null; $('note').classList.remove('on'); }
    this.line.setDay(day, same);
    if (!same) this.line.mark(null);
  }
  resize() {
    this.rows = Math.max(6, Math.ceil($('feed').clientHeight / 19)); this.line.size();
    // what the list would take beside the map. A small window can't spare that.
    this.strip = innerWidth >= 1000 && innerHeight > 520 ? Math.round(innerWidth - $('feed').getBoundingClientRect().left + 20) : 0; $('s-beside').hidden = !this.strip;
  }
  // the map has made this much room on the right
  side(px) { if (px === this.sided) return; this.sided = px; document.body.classList.toggle('beside', px > 0); document.body.style.setProperty('--side', `${px}px`); }

  seen(w) { return this.line.on[w.kind]; }
  set(id, v) { if (this.last[id] !== v) { this.last[id] = v; $(id).textContent = v; } }
  state({ playing, speed, tour, sound, hum, fixed, light, flat, prints, list, beside }) {
    $('play').innerHTML = playing ? ICON.pause : ICON.play; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('speed').textContent = speedName(speed); $('speed').classList.toggle('live', speed === 'live');
    for (const b of $('speeds').children) { b.setAttribute('aria-checked', b.dataset.s === String(speed)); b.hidden = b.dataset.s === 'live' && this.src !== 'live'; }
    $('s-fixed').setAttribute('aria-checked', fixed); $('s-light').setAttribute('aria-checked', light); $('s-flat').setAttribute('aria-checked', flat); $('s-prints').setAttribute('aria-checked', prints);
    $('s-list').setAttribute('aria-checked', list); document.body.classList.toggle('nolist', !list);
    $('s-beside').setAttribute('aria-checked', beside); $('s-beside').disabled = !flat || !list;
    $('s-fixed').disabled = $('tour').disabled = this.flat = flat;      // the map holds still as it is
    this.live = speed === 'live'; this.playing = playing; this.subAt = 0;
    $('tour').setAttribute('aria-pressed', tour); $('sound').setAttribute('aria-pressed', sound); $('s-hum').setAttribute('aria-checked', hum);
    if (this.line.w && Math.abs(this.line.w - $('bars').getBoundingClientRect().width) > 0.3) this.resize();     // a longer speed name nudges the line
  }

  tick(t, idx, realNow) {
    const day = this.day, ms = day.t0 + Math.min(t, day.span - 1) * 1000, min = Math.floor(ms / 60000);
    if (min !== this.minute) { this.minute = min; const f = ZONES[this.zone]; this.set('time', f.time.format(ms)); this.set('date', (this.dated ? f.dated : f.date).format(ms)); }
    totalsAt(day, idx).forEach((n, k) => { const x = num(n); if (this.nums[k].textContent !== x) this.nums[k].textContent = x; });
    this.line.tick(t);

    if (this.src === 'live' && realNow > (this.subAt || 0)) {
      this.subAt = realNow + 1000;
      const e = day.ev[Math.min(idx, day.ev.length) - 1];
      this.sub(this.live ? `Live, about a minute behind. ${e ? `Last request ${ago(t - e.t)} ago.` : 'Nothing yet.'}`
        : `Your server ${ago(this.act.behind())} ago${this.playing ? ', catching up to live' : ''}.`);
    }

    const on = this.line.waves.filter((x) => t > x.from && t < x.to && this.seen(x));
    let w = on.find((x) => x.only) || on[0] || null;
    if (!w && this.wave && realNow < this.holdTo && this.seen(this.wave)) w = this.wave;       // at high speed, leave it up long enough to read
    if (w !== this.wave) {
      this.wave = w; const n = $('note');
      n.classList.toggle('on', !!w);
      this.line.mark(w);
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
      const f = $('feed'); f.prepend(this.row(e)); while (f.children.length > this.rows) f.lastChild.remove();
      this.shadeFeed();
    }
  }
  row(e) {
    const li = make('li'); li.style.setProperty('--c', KINDS[e.kind].css);
    li.append(make('span', `${e.city ? e.city.name : 'Unknown place'}  ${e.q.p}`), make('b', e.status)); return li;
  }
  shadeFeed() { const n = $('feed').children.length; if (n !== this.shaded) $('shade').style.setProperty('--rows', this.shaded = n); }
  // someone else is showing: fill the list as if it had been running, and start the caption over
  restart(i) {
    this.wave = null; $('note').classList.remove('on'); this.line.mark(null);
    const on = this.line.on, list = [];        // what a showing redirect led to is listed too, as in the sky
    for (const ev = this.day.ev; i-- > 0 && list.length < this.rows;) { const e = ev[i]; if (on[e.kind] || (e.sentBy && on[e.sentBy.kind])) list.push(this.row(e)); }
    this.feedQ.length = 0; $('feed').replaceChildren(...list); this.shadeFeed();
  }
  feed(e) { this.feedQ.push(e); if (this.feedQ.length > 40) this.feedQ.splice(0, 30); }

  card(e) {
    const c = $('card'), fresh = this.shown !== e; this.shown = e; document.body.classList.toggle('reading', !!e);
    c.hidden = !e; if (!e) { $('c-entry').of = null; document.body.classList.remove('raw'); return; }
    if (fresh) c.scrollTop = 0;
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
    $('c-why').textContent = e.q.why + end + (e.sentBy ? ' A redirect had sent them here a moment before.' : '');
    const day = this.day, when = `${ZONES[this.zone].full.format(day.t0 + e.t * 1000)} ${this.zone === 'utc' ? 'UTC' : 'local time'}`;
    const rows = [['From', placeName(e.city)], ['Address', day.real ? e.ip : `${e.ip} (made up)`], ['Time', when], ['Sent by', e.ua]];
    if (e.q.cve) rows.splice(1, 0, ['Known as', e.q.cve]);
    const from = e.from; if (from && from.site && day.sites > 1) rows.unshift(['Site', from.site]);
    this.facts('c-facts', rows);
    if (from) {                              // it's from a log file, not the made-up day
      const where = make('dd', `${from.name}${e.n ? `, line ${num(e.n)}` : ''}`), b = make('button'); b.id = 'c-show'; b.onclick = () => { this.open = !this.open; this.entry(true); };
      where.title = [...(from.dirs || []), from.name].join('/'); where.append(' ', b); $('c-facts').append(make('dt', 'Log'), where);
    }
    this.entry();
    $('ride').hidden = !e.city || !!e.city.home || this.flat; $('only').textContent = day.only ? 'Show everyone' : 'Only this visitor';
  }
  // the request's own line in the log, which stays open from one card to the next
  async entry(asked) {
    const e = this.shown, on = !!(this.open && e && e.from), card = $('card'), box = $('c-raw'), code = $('c-entry'), say = (t) => { code.textContent = t; $('c-copy').hidden = true; $('c-hint').textContent = ''; };
    document.body.classList.toggle('raw', on); if ($('c-show')) $('c-show').textContent = on ? 'Hide entry' : 'Show entry';
    box.hidden = !on; if (!on) return;
    // Other rows may take the room, but not all of it. If the card has to
    // scroll, it brings the entry into view for whoever asked for it.
    const see = () => {
      box.style.minHeight = `${Math.min(code.scrollHeight, 150) + 34}px`;
      if (asked) card.scrollTop = Math.max(card.scrollTop, Math.min(box.offsetTop - 44, box.offsetTop + box.offsetHeight + 12 - card.clientHeight));
    };
    if (code.of === e) { see(); return; }
    const slow = setTimeout(() => { if (code.of === e && this.shown === e) say('Reading the file…'); }, 250); code.of = e; box.classList.add('busy');
    let got = null, why = ''; try { got = await this.act.entry(e); } catch (x) { why = x.plain ? x.message : "Couldn't read that file again. It may have been moved or changed."; }
    clearTimeout(slow); if (code.of !== e) return;                 // another request's entry has taken the box
    if (this.shown !== e) { code.of = null; return; }              // its card is gone: read it again next time
    box.classList.remove('busy'); if (!got) { say(why); code.of = null; see(); return; }
    const { line, names } = got, parts = line.split(' '), known = names && names.length === parts.length;
    code.replaceChildren(...(known ? parts.flatMap((p, i) => { const s = make('span', p); s.title = names[i]; return i ? [' ', s] : [s]; }) : [line])); this.line0 = line; code.scrollTop = 0;
    $('c-copy').hidden = false; $('c-copy').textContent = 'Copy'; $('c-hint').textContent = got.cut ? 'The first 64 KB of a very long line.' : known && matchMedia('(hover: hover)').matches ? 'Point at a part to see its name.' : ''; see();
  }
  async copy() {
    try { await navigator.clipboard.writeText(this.line0); } catch { getSelection().selectAllChildren($('c-entry')); if (!document.execCommand('copy')) return; }
    $('c-copy').textContent = 'Copied'; clearTimeout(this.copyT); this.copyT = setTimeout(() => { $('c-copy').textContent = 'Copy'; }, 1500);
  }
  facts(id, rows) { $(id).replaceChildren(...rows.flatMap(([a, b]) => [make('dt', a), make('dd', b)])); }

  // the one visitor we're watching, if it is only one
  who(day) {
    const o = day.only; $('who').hidden = !o; document.body.classList.toggle('only', !!o); if (!o) return;
    this.set('w-name', `Only ${o.ip}`); $('w-next').hidden = o.visits.length < 2;
    this.set('w-facts', `${placeName(o.city)}. ${some(day.ev.length, 'request', 'requests')} in ${some(o.visits.length, 'visit', 'visits')}.`);
  }
  // the card at the end of the log
  ending(on) {
    this.over = on; $('end').hidden = !on; document.body.classList.toggle('over', on); if (!on) return;
    const s = sumUp(this.day, this.zone === 'utc'); this.set('e-title', s.title); this.set('e-sub', s.sub); this.facts('e-facts', s.rows);
  }
  pin(id, x, y, on, text) {
    const p = $(id); p.style.opacity = on ? 1 : 0;
    if (on) p.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (text !== undefined && this.last[id] !== text) { this.last[id] = text; p.firstElementChild.textContent = text; }
  }
}
