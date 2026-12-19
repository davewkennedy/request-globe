import * as THREE from 'three';
import { dir, sky, clamp, mix, smooth, ease } from './geo.js';
import { makeEarth } from './earth.js';
import { makeSky } from './sky.js';
import { makeAurora } from './aurora.js';
import { makeShield, SHIELD_R } from './shield.js';
import { Arcs, curve } from './arcs.js';
import { Footprints } from './footprints.js';
import { Film } from './post.js';
import { Sharpness } from './sharpness.js';
import { Rig } from './camera.js';
import { FlatMap, flatU } from './flat.js';
import { Hud, SPEEDS, DAY_S } from './hud.js';
import { Sound } from './audio.js';
import { SERVER, KINDS, PROBE, makeDay, firstAfter, turnedAway, bounces } from './traffic.js';
import { Reader, loadGeo, readLogs, entryOf, fromFiles, fromHandles, fromFolder, fromDrop, toDay, onlyFrom } from './logs.js';

const Q = new URLSearchParams(location.search);
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
const tier = Q.get('q') || window.GLOBE_TIER || (phone ? 'low' : 'high');
const quality = { high: tier === 'high' };
const MANUAL = Q.has('manual');             // frames are stepped from outside (for screenshots)

// ---- loading -------------------------------------------------------------
const FILES = quality.high
  ? { day: 'day-8k.webp', night: 'night-8k.webp', clouds: 'clouds-8k.webp', normal: 'normal-4k.jpg', water: 'water-4k.jpg', dayInset: 'day-in.webp', nightInset: 'night-in.jpg', moon: 'moon.jpg', milky: 'milky.webp' }
  : { day: 'day-4k.webp', night: 'night-4k.jpg', clouds: 'clouds-4k.jpg', normal: 'normal-2k.jpg', water: 'water-2k.jpg', dayInset: 'day-in-s.webp', nightInset: 'night-in-s.jpg', moon: 'moon.jpg', milky: 'milky.webp' };
// browsers may keep a picture for days, so a new one needs a new address (STAMPS: from tools/build.mjs)
const url = (f) => (window.GLOBE_PACK ? window.GLOBE_PACK[f] : `assets/${f}?${STAMPS[f]}`);
const GREY = new Set(['night', 'clouds', 'water', 'nightInset']), COLOR = new Set(['day', 'dayInset', 'moon', 'milky']);
let loaded = 0;
const step = () => { loaded++; document.getElementById('loadbar').style.width = `${Math.round(loaded / (Object.keys(FILES).length + 1) * 100)}%`; };

// One bad packet can end a download, and every other one sharing its
// connection. So try each file a few times before giving up.
async function again(get) {
  for (let n = 1; ; n++) {
    try { return await get(); } catch {
      if (n === 6) throw Object.assign(new Error("Couldn't download everything. Check your connection, then reload the page."), { plain: true });
      await new Promise((r) => setTimeout(r, 300 * n));
    }
  }
}
async function loadTextures(max) {
  const tex = {};
  await Promise.all(Object.entries(FILES).map(async ([k, f]) => {
    const img = await again(async () => { const i = new Image(); i.src = url(f); await i.decode(); return i; });
    const t = new THREE.Texture(img);
    if (GREY.has(k)) t.format = THREE.RedFormat;
    if (COLOR.has(k)) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = k.endsWith('Inset') ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = Math.min(max, quality.high ? 12 : 4);
    t.needsUpdate = true; tex[k] = t; step();
  }));
  return tex;
}
async function loadStars() {
  const b = await again(async () => { const r = await fetchAny(url('stars.bin')); if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }); step();
  return new Float32Array(b);
}
// a page opened straight from disk may not fetch(), even from inside itself
async function fetchAny(u) {
  if (!u.startsWith('data:')) return fetch(u);
  const s = atob(u.slice(u.indexOf(',') + 1)), a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return new Response(a);
}

async function main() {
  const canvas = document.getElementById('gl');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL }); }
  catch { document.getElementById('loadmsg').textContent = "This browser can't draw 3D graphics. Try a current Chrome, Edge, Firefox or Safari."; return; }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;      // the film pass does its own conversion
  renderer.info.autoReset = false;

  const [tex, stars] = await Promise.all([loadTextures(renderer.capabilities.getMaxAnisotropy()), loadStars()]);

  const scene = new THREE.Scene();
  const { earth, air, sheet, uniforms: eu } = makeEarth(tex, quality);
  const heavens = makeSky(stars, tex, quality);
  const shield = makeShield(SERVER, quality);
  const arcs = new Arcs(quality), prints = new Footprints(arcs.u);
  const aurora = makeAurora(quality);
  const flat = new FlatMap(SERVER), globeOnly = new THREE.Group();
  globeOnly.add(...heavens.objects, earth, air, aurora.mesh);
  scene.add(globeOnly, sheet, ...shield.objects, arcs.group, prints.mesh, ...flat.repeat([...arcs.group.children, prints.mesh, ...shield.objects]));
  eu.uServer.value.copy(shield.S); arcs.u.uServer.value.copy(shield.S);

  const film = new Film(renderer, quality);
  const rig = new Rig(canvas);
  const sound = new Sound();
  const demo = makeDay();
  let whole = demo, day = demo;            // the log, and what we're watching of it: all of it, or one visitor
  const spots = new Map(), spot = (c) => { let p = spots.get(c); if (!p) spots.set(c, p = dir(c.lat, c.lon)); return p; };
  const placed = (e) => e.city && !e.city.home;

  // choices kept from last time
  const saved = (k) => { try { return (localStorage.getItem('globe-' + k) || '').split(',').filter(Boolean).map(Number).filter(Number.isFinite); } catch { return []; } };
  const save = (k, list) => { try { localStorage.setItem('globe-' + k, list.map((x) => +x.toFixed(3)).join()); } catch { /* no storage: fine */ } };
  const [view, light, map] = MANUAL ? [[], [], []] : [saved('view'), saved('light'), saved('flat')];

  // ---- state -------------------------------------------------------------
  const S = {
    t: +(Q.get('t') ?? 0.35 * 3600), now: 10, src: 'demo', live: false, speed: 120, playing: true, flow: 1, idx: 0,
    fixed: view.length === 5,              // the Earth and the stars hold still
    bright: light.length > 0, day: light.length > 0 ? 1 : 0,                  // daylight everywhere, and how far it has come up
    held: null, room: 0,
    prints: MANUAL || saved('prints')[0] !== 0,          // a mark for every place a request came from
    list: MANUAL || saved('list')[0] !== 0,              // the requests going by on the right,
    beside: MANUAL || saved('beside')[0] !== 0,          // which on the map get a strip of their own
    only: null, visit: null, over: false,  // the one visitor we're watching, the visit we jumped to last, and whether the log has run out
    flat: false, wantFlat: map.length === 3 || Q.has('flat'), ready: MANUAL, fade: 1,          // the flat map: showing, and asked for
    tour: !Q.has('still') && view.length !== 5, picked: null, riding: null, shown: KINDS.map(() => true), exposure: 1, real: 0,
  };
  S.idx = firstAfter(day.ev, S.t);
  const due = [];                          // arrivals still to come, soonest first
  const sun = new THREE.Vector3(), moon = new THREE.Vector3(), v = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), turn = new THREE.Quaternion(), swing = new THREE.Quaternion();

  // A redirect's bounce, by the redirect. What the visitor asked for next
  // sets off once that bounce is back, even if it really came sooner: one
  // after the other reads better than both at once.
  const hops = new WeakMap();
  function launch(e, t0, opt) {
    const h = e.sentBy && hops.get(e.sentBy);
    if (h && arcs.slots[h.i] === h) t0 = Math.max(t0, h.lands + 0.15);
    if (!placed(e)) {                      // no place to draw it from: just show the answer
      if (t0 < S.now - 1) return null;
      if (turnedAway(e)) shield.hit(v.copy(shield.S).multiplyScalar(2), KINDS[e.kind].color, S.now, 0.7); else shield.land();
      return null;
    }
    const arc = arcs.launch(e, spot(e.city), shield.S, S.now, SHIELD_R, { ...opt, t0, map: S.flat ? flat : null });
    let i = due.length; while (i > 0 && due[i - 1].lands > arc.lands) i--;
    due.splice(i, 0, arc);
    if (bounces(e)) hops.set(e, arcs.bounce(arc, e.followed === false && heard(e)));
    return arc;
  }
  // Live, the next ten seconds may not be in yet. Until they are, a redirect
  // counts as followed, as most are.
  const heard = (e) => { const ev = whole.ev; return ev.length > 0 && ev[ev.length - 1].t >= e.t + 10; };
  // What the filter lets through: its own kind, and what a redirect sent
  // the visitor on to while redirects are showing. That keeps its own color.
  const seen = (e) => S.shown[e.kind] || (!!e.sentBy && S.shown[e.sentBy.kind]);
  const showing = (a, b) => { let n = 0; for (let i = a; i < b; i++) if (seen(day.ev[i])) n++; return n; };
  function refill() {                      // after a jump, fill the sky as if it had been running
    arcs.clear(); shield.clear(); due.length = 0;
    S.idx = firstAfter(day.ev, S.t);
    const from = firstAfter(day.ev, S.t - 2.4 * S.speed), keep = Math.min(1, arcs.N * 0.6 / Math.max(1, showing(from, S.idx)));
    for (let i = from; i < S.idx; i++) { const e = day.ev[i]; if (seen(e) && e.seed < keep) launch(e, S.now - (S.t - e.t) / S.speed); }
    while (due.length && due[0].lands < S.now) due.shift();
  }

  const act = {
    toggle() { if (S.over) { act.seek(0); S.playing = true; state(); return; } if (S.picked && !S.riding) { act.close(); S.playing = true; } else S.playing = !S.playing; if (!S.playing) S.live = false; state(); },
    speed(s) {
      if (s === 'live') toHead(); else { S.live = false; S.speed = s; if (S.riding) S.riding.speed = s; }
      state();
    },
    tour() { if (S.wantFlat) return; S.tour = !S.tour; if (S.tour) { if (S.fixed) act.fixed(); act.close(); tour.next = 0; } state(); },
    fixed() {
      if (S.wantFlat) return;
      S.fixed = !S.fixed;
      if (S.fixed) { S.tour = false; if (S.riding) endRide(); rig.stay(); }
      keepView(); state();
    },
    // on the map there is nothing to fly around or ride along with, so the
    // tour stops, and picks up again when the globe comes back
    flat() {
      S.wantFlat = !S.wantFlat; act.close(); if (S.riding) endRide();
      if (S.wantFlat) { S.toured = S.tour; S.tour = false; } else { S.tour = S.toured ?? !S.fixed; tour.next = 0; }
      keepFlat(); state(); prepare();
    },
    light() { S.bright = !S.bright; save('light', S.bright ? [1] : []); state(); },
    prints() { S.prints = !S.prints; save('prints', [+S.prints]); prints.turn(S.prints); state(); },
    list() { S.list = !S.list; save('list', [+S.list]); state(); },
    beside() { S.beside = !S.beside; save('beside', [+S.beside]); state(); },
    sound() { sound.toggle(); hud.unhint(); state(); },
    hum() { sound.toggleHum(); state(); },
    show(k, on) { S.shown[k] = on; prints.show(S.shown); if (!on) { const keep = S.picked; refill(); if (keep) act.close(); } },
    seek(t) {
      if (S.riding) endRide(true); act.close();
      if (S.live) { S.live = false; S.speed = 120; }
      hud.holdTo = 0; S.visit = null; if (S.over) { S.over = false; hud.ending(false); }
      const end = S.src === 'live' ? Math.min(day.span, head()) : day.span;
      if (S.src === 'live' && t >= end - 1) toHead(); else { S.t = clamp(t, 0, end - 1); refill(); }
      hud.line.show(S.t); state();
    },
    // to just before a wave, whatever the speed
    jump(w) { act.seek(Math.max(0, (w.first ?? w.from) - 0.8 * (S.live ? 120 : S.speed))); },
    // one visitor: all they did, and when they came back
    only() { const e = S.picked && S.picked.e; if (S.only) act.everyone(); else if (e) watch({ ip: e.ip, city: e.city }); },
    everyone() { if (S.only) watch(null); },
    next() {
      const all = day.only.visits, from = Math.max(S.t, S.visit ?? -1), t = all.find((x) => x > from) ?? all[0];       // after the last one, back to the first
      act.seek(Math.max(0, t - 0.8 * (S.live ? 120 : S.speed))); S.visit = t;
    },
    nudge(secs) { if (!S.over || secs < 0) act.seek(S.t + secs); },
    demo() { stopLive(); setDay(demo, 'demo', 0.35 * 3600); },
    files(list, folder) { read(async () => fromFiles(list, folder), folder); },
    drop(entries) { read((tell) => fromDrop(entries, tell), entries.some((e) => e.isDirectory)); },
    // the newer pickers can open a file again, so they can read a log that's in use
    async open() {
      let list = null;
      try { list = window.showOpenFilePicker && await showOpenFilePicker({ id: 'logs', multiple: true }); } catch (e) { if (e.name === 'AbortError') return; }
      if (list) read(async () => fromHandles(list)); else document.getElementById('file').click();
    },
    async folder() {
      let dir = null;
      try { dir = window.showDirectoryPicker && await showDirectoryPicker({ id: 'logs' }); } catch (e) { if (e.name === 'AbortError') return; }
      if (dir) read((tell) => fromFolder(dir, tell), true); else document.getElementById('folder').click();      // the older way, for Firefox and Safari
    },
    live() { goLive(); },
    behind: () => head() - S.t,
    entry: (e) => entryOf(e),
    close() { S.picked = null; arcs.u.uPick.value = -1; hud.card(null); },
    indexAt: (t) => firstAfter(day.ev, t),
    ride() { if (S.picked) ride(S.picked.e); },
  };
  prints.turn(S.prints);
  const hud = new Hud(day, SERVER, act); prints.setDay(day);
  const state = () => hud.state({ playing: S.playing && !S.over, speed: S.live ? 'live' : S.speed, tour: S.tour, sound: sound.on, hum: sound.humming, fixed: S.fixed, light: !S.bright, flat: S.wantFlat, prints: S.prints, list: S.list, beside: S.beside });
  const keepView = () => save('view', S.fixed ? ['lat', 'lon', 'range', 'tilt', 'heading'].map((k) => rig.want[k]) : []);
  const keepFlat = () => save('flat', S.wantFlat ? flat.get() : []);
  addEventListener('pagehide', () => { if (S.fixed) keepView(); if (S.wantFlat) keepFlat(); });

  // The map and the globe have their own ground, and graphics cards take a
  // moment to get ready for a new one. Do that ahead of time.
  let preparing = null;
  const prepare = () => (preparing = preparing || renderer.compileAsync(scene, rig.cam).catch(() => {}).then(() => { S.ready = true; }));
  function showFlat(on) {
    S.flat = on; flatU.uFlat.value = on ? 1 : 0; rig.flat = on ? flat : null; flat.held = rig.held;
    makeRoom(); globeOnly.visible = !on; sheet.visible = on; if (!on) flat.hide(); else flat.update(0);
    film.final.uniforms.corners.value = on ? 0.15 : 0.42; S.snap = true; S.aimed = flat.R;
    act.close(); refill();
  }

  // ---- which log we're watching ---------------------------------------------
  let asked = 0;
  async function read(gather, folder) {
    const mine = ++asked, tell = (m) => { if (mine === asked) hud.say(m); };
    tell('Reading…'); S.busy = true;
    try {
      const d = await readLogs(await gather(tell), tell, folder); if (mine !== asked) return;
      stopLive(); setDay(d, 'files', 0); tell(d.note);
    } catch (e) { if (!e.plain) console.error(e); tell(e.plain ? e.message : "Couldn't read that: " + e.message); }
    finally { if (mine === asked) S.busy = false; }
  }
  function setDay(d, src, t) {
    if (S.riding) endRide(true);
    act.close(); S.only = null; S.visit = null; S.over = false; hud.ending(false);
    whole = day = d; S.src = src; S.live = false; S.playing = true;
    const auto = SPEEDS.filter((x) => x < DAY_S);                                               // a day a second only when asked for
    S.speed = auto.find((x) => d.span / x < 1000) || auto[auto.length - 1]; S.t = t;             // the whole of it in a quarter of an hour
    hud.setDay(d, src); hud.who(d); prints.setDay(d); refill(); state();
    if (S.tour) { tour.i = -1; tour.next = 0; } else if (!S.fixed) rig.flyTo({ lat: 20, lon: -104, range: 3.0, tilt: 0 }, 4);     // start where the server is
  }

  // one visitor, or everyone again, at the same moment in the log
  const part = () => (S.only ? onlyFrom(whole, S.only.ip, S.only.city) : whole);
  function watch(one) {
    act.close(); S.only = one; S.visit = null; day = part();
    hud.setDay(day, S.src, true); hud.who(day); prints.setDay(day); refill(); hud.restart(S.idx); state(); if (S.over) hud.ending(true);
  }

  // Live: the little server sends the last day of the log, then each new line
  // as it's written. We play it a bit behind, because IIS saves in batches.
  const LAG = 75e3, HOUR = 3600e3;
  let stream = null;
  let gap = 0;                             // the server's clock may not match ours: follow its time, as logged
  const head = () => (Date.now() + gap - LAG - day.t0) / 1000;
  const stopLive = () => { if (stream) { stream.close(); stream = null; } };
  const liveStart = () => Math.floor((Date.now() + gap - 24 * HOUR) / HOUR) * HOUR;
  function toHead() { S.live = true; S.speed = 1; S.playing = true; S.t = head(); refill(); state(); }
  async function goLive() {
    stopLive(); hud.say('Connecting to your server…');
    try { await loadGeo(); } catch (e) { hud.say(e.message); return; }
    const rd = new Reader(); let all = [], ready = false, trouble = false;
    const es = stream = new EventSource('/api/live');
    const on = (n, f) => es.addEventListener(n, (m) => { if (stream === es) f(JSON.parse(m.data)); });
    // A little more than the day is kept: the day starts earlier if the
    // server's clock turns out to be behind ours.
    const rebuild = () => { const t0 = liveStart(); all = all.filter((e) => e.ms >= t0 - 2 * HOUR); const ev = all.filter((e) => e.ms >= t0); return Object.assign(toDay(ev, t0, 26 * 3600, 'Live from your server'), { sites: new Set(ev.map((e) => e.from.site)).size }); };
    // the same moment, in a day that may now start at another hour
    const rebase = () => {
      const t0 = day.t0; whole = rebuild(); day = part(); const back = (t0 - day.t0) / 1000; S.t += back; if (S.visit !== null) S.visit += back;
      hud.setDay(day, 'live', true); hud.who(day); prints.setDay(day); S.idx = firstAfter(day.ev, S.t);
    };
    // The server's clock is asked in the background, so its answer can come
    // after the first lines. Until it does, the log's own latest time leads.
    let clk = 0, seenMs = -Infinity; const regap = () => { gap = Math.max(clk, seenMs); };
    on('hello', (m) => { clk = m.gap || 0; seenMs = -Infinity; regap(); all = []; ready = false; });
    on('clock', (m) => {
      const was = gap; clk = m.gap || 0; regap();
      if (!ready || gap === was) return;
      rebase();
      if (S.live && gap < was) { if (S.riding) endRide(true); act.close(); toHead(); }    // its clock is behind ours: the sky starts again from there
    });
    on('lines', (m) => {
      if (m.fields) rd.line(m.fields);
      // only where each line starts is kept: a card asks the server for it again
      const got = [], from = { name: m.file || 'The live log', site: m.site || '', fields: m.fields, dir: m.dir, live: true };
      m.lines.forEach((l, i) => { const e = rd.line(l); if (e) { e.from = from; e.at = m.at ? m.at[i] : -1; got.push(e); } });
      if (!got.length) return;
      for (const e of got) { all.push(e); seenMs = Math.max(seenMs, e.ms - Date.now()); }   // it can't have logged the future
      regap();
      if (!ready) return;
      rebase();
      // written to the log late: show them now rather than not at all
      if (S.live) for (const e of got.slice(-400)) if (e.t < S.t && e.t > S.t - 900 && seen(e) && (!S.only || e.ip === S.only.ip)) { hud.feed(e); launch(e, S.now + Math.random() * 4); }
    });
    // open with the last hour in half a minute; frame() goes live when it catches up
    on('ready', () => { ready = true; const d = rebuild(); setDay(d, 'live', Math.max(0, (Date.now() + gap - LAG - d.t0) / 1000 - 3600)); S.speed = 120; state(); if (!trouble) hud.say(''); });
    on('trouble', (m) => { trouble = true; hud.say(m.text); });
    es.onerror = () => { if (stream === es && !ready && es.readyState === 2) { stopLive(); hud.say("Live isn't available. See README.md to set it up."); } };
  }
  // where a point in space is on the screen, unless the Earth is in front of it
  const onGlobe = (p) => {
    const eye = rig.cam.position, d = v3.copy(p).sub(eye), L = d.length(); d.divideScalar(L);
    const m = -eye.dot(d), near2 = eye.lengthSq() - m * m;
    if (m > 0 && near2 < 0.998 && m - Math.sqrt(1 - near2) < L) return false;
    p.project(rig.cam); p.x = (p.x * 0.5 + 0.5) * innerWidth; p.y = (0.5 - p.y * 0.5) * innerHeight; return p;
  };
  rig.onGrab = () => { if (S.tour) { S.tour = false; state(); } if (S.riding) endRide(); };
  rig.onTap = (x, y, how) => {
    if (document.body.classList.contains('clean')) { hud.clean(false); return; }
    if (S.riding) return;
    const a = S.flat && x > flat.w ? null : arcs.pick(x, y, S.now, how === 'mouse' ? 22 : 38, S.flat ? (p) => flat.toScreen(p, p) : onGlobe);
    if (!a) { act.close(); return; }
    S.picked = a; arcs.u.uPick.value = a.i; hud.card(a.e);
  };

  // ---- riding along with one request --------------------------------------
  // A redirect goes on after it lands: the ride rides its bounce, and if
  // they followed, what they asked for next, and so on down a chain. One
  // not followed is ridden all the way home.
  function ride(e, opt = {}) {
    act.close();
    if (!placed(e)) return;
    const first = fly(e, opt);
    S.riding = { arc: first.arc, speed: S.speed }; S.speed = Math.min(S.speed, 30); S.playing = true;
    let leg = first, was = null, swap = 0;
    const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion();
    rig.startRide({
      fov: rig.baseFov > 40 ? 66 : 52,
      pose(_, p, q) {
        if (S.now > leg.arc.lands + 0.1) {
          const n = after(leg);
          if (n) { was = leg; leg = n; swap = S.now; if (!n.arc.bounce) S.riding.arc = n.arc; S.riding.legs = (S.riding.legs || 1) + 1; }
        }
        const over = leg.pose(p, q);
        // from one leg to the next, the camera swings across rather than jumps
        if (was) {
          const k = ease(clamp((S.now - swap) / 1.2, 0, 1));
          if (k >= 1) was = null;
          else { was.pose(p0, q0); const L = mix(p0.length(), p.length(), k); p.copy(p0.normalize().lerp(p.normalize(), k).normalize().multiplyScalar(L)); q.copy(q0.slerp(q, k)); }
        }
        return over;
      },
      onEnd: () => endRide(true),
    });
    hud.card(null); state();
  }
  // what comes after a leg: a redirect's bounce, then what they asked for next
  function after(leg) {
    const e = leg.arc.e;
    if (!leg.arc.bounce) {
      const b = bounces(e) && leg.hop;
      return b && arcs.slots[b.i] === b ? { arc: b, pose: follow(b) } : null;
    }
    if (leg.arc.home) return null;
    const i = firstAfter(day.ev, e.t);
    for (let k = Math.max(0, i - 50); k < day.ev.length && day.ev[k].t <= e.t + 10; k++) {
      const x = day.ev[k];
      if (x.sentBy === e) return placed(x) ? fly(x, { lead: 0.15 }) : null;
    }
    return null;
  }
  function fly(e, opt = {}) {
    const A = spot(e.city), ang = Math.acos(clamp(A.dot(shield.S), -1, 1));
    const secs = opt.secs ?? clamp(4.5 + 3.2 * ang, 5, 10), lift = 0.030 + 0.045 * ang;
    const arc = launch(e, S.now + (opt.lead ?? 1.5), { dur: secs, lift });
    arc.special = true;
    return { arc, hop: hops.get(e), pose: follow(arc) };
  }
  // the camera behind the head of one arc. Into the server it closes in to
  // see the shield; a bounce flies on away from it.
  function follow(arc) {
    const e = arc.e, toServer = !arc.bounce;
    const A = arc.A, B = arc.B, ang = Math.max(arc.ang ?? Math.acos(clamp(A.clone().normalize().dot(B.clone().normalize()), -1, 1)), 1e-3);
    const L = ang * (1 + arc.lift), gap = 0.15 / L, up = new THREE.Vector3(), ahead = new THREE.Vector3(), m = new THREE.Matrix4(), side = new THREE.Vector3();
    const endGap = toServer ? (SHIELD_R + 0.06) / L : gap;
    const at = (t, out) => { if (t >= 0) return curve(arc, Math.min(t, 1), out); curve(arc, 0, out); curve(arc, 0.01, ahead).sub(out).multiplyScalar(-t / 0.01); return out.sub(ahead).normalize().multiplyScalar(1.0); };
    const flip = e.seed > 0.5 ? 1 : -1;
    return (p, q) => {
      const h = (S.now - arc.t0) / arc.dur, near = toServer ? smooth(arc.stop - 0.30, arc.stop, h) : 0;
      const back = mix(gap, endGap, near);
      const ct = Math.min(h, arc.stop) - back;
      at(ct, p); up.copy(p).normalize();
      at(Math.max(0, Math.min(h, arc.stop)) + 0.02, v2); side.copy(v2).sub(p).cross(up).normalize();
      p.addScaledVector(up, 0.046 - 0.006 * near).addScaledVector(side, flip * (0.020 + 0.022 * near));
      if (p.length() < 1.035) p.setLength(1.035);
      at(clamp(h, 0.02, arc.stop) + 0.01, v2); ahead.copy(v2).sub(p); const D = ahead.length(); ahead.divideScalar(D);
      const slope = ahead.dot(up); ahead.addScaledVector(up, -slope).normalize();        // level
      const dip = Math.acos(Math.min(1, 1 / p.length()));                              // how far down the horizon is
      const pitch = clamp(slope, -0.9, 0.9) * 0.5 - dip * 0.86;
      v2.copy(p).addScaledVector(ahead, D * Math.cos(pitch)).addScaledVector(up, D * Math.sin(pitch));
      if (toServer) v2.lerp(v.copy(shield.S).multiplyScalar(1 + SHIELD_R * 0.45), smooth(0.25, 1, near) * 0.85);
      m.lookAt(p, v2, up); q.setFromRotationMatrix(m);
      return S.now > arc.lands + (toServer ? 2.6 : 1.4);
    };
  }
  function endRide(now) { if (!S.riding) return; S.speed = S.riding.speed; S.riding = null; rig.stopRide(); state(); if (now) tour.next = 0; }

  // ---- the tour -------------------------------------------------------------
  const tour = {
    i: -1, next: 0, left: 0, move: {},
    shots: [
      { lat: 20, lon: -104, range: 3.0, tilt: 0, secs: 6, hold: 9, move: { lon: -0.9 } },
      { lat: 34.25, lon: -116.6, range: 0.58, tilt: 64, heading: 24, secs: 6, hold: 12, move: { heading: -2.2 } },
      { ride: true },
      { lat: 12, lon: -138, range: 2.3, tilt: 14, heading: 18, secs: 5.5, hold: 9, move: { lon: 1.1 } },
      { lat: 35.4, lon: -116.6, range: 0.45, tilt: 72, heading: 200, secs: 6, hold: 12, move: { heading: 2.0 } },
      { ride: true },
      { lat: 34, lon: -62, range: 3.1, tilt: 0, secs: 6, hold: 9, move: { lon: -1.2 } },
    ],
    run(dt) {
      if (!S.tour || S.riding || rig.fly || S.picked) return;
      this.left -= dt;
      if (this.left > 0 && this.next) { for (const k in this.move) rig.want[k] += this.move[k] * dt; return; }
      this.i = (this.i + 1) % this.shots.length; this.next = 1;
      const s = this.shots[this.i];
      if (s.ride) {
        const pool = day.ev.slice(S.idx, S.idx + 260).filter((e) => e.kind >= PROBE && placed(e) && (!S.only || e.t < S.t + 5 * S.speed) && spot(e.city).angleTo(shield.S) > 0.9);
        if (pool.length) { this.left = 0.5; ride(pool[(pool.length * 0.37) | 0]); } else this.left = 0;
        return;
      }
      rig.flyTo({ lat: s.lat, lon: s.lon, range: s.range * (rig.baseFov > 40 && s.range > 2 ? 1.02 : 1), tilt: s.tilt, heading: s.heading || 0 }, s.secs);
      this.left = s.hold; this.move = s.move;
    },
  };

  // ---- frame ------------------------------------------------------------------
  let W = 0, H = 0, side = 0;
  const sharp = new Sharpness();
  const maxDpr = () => Math.min(devicePixelRatio || 1, quality.high ? 2 : 2);
  let dpr = Math.min(maxDpr(), quality.high ? 1.5 : 1.6);
  function size() {
    W = innerWidth; H = innerHeight;
    const r = MANUAL ? +(Q.get('dpr') || 1) : dpr * sharp.scale;
    renderer.setPixelRatio(r); renderer.setSize(W, H, false);
    film.setSize(Math.max(2, Math.floor(W * r)), Math.max(2, Math.floor(H * r)));
    rig.setSize(W, H);
    rig.lift = W < 641 ? 0.10 : 0.035;
    hud.resize(); makeRoom();
  }
  // A list beside the map takes a strip on the right, and the map gets the
  // rest. It slides when that changes, and goes at once without a dt.
  function makeRoom(dt) {
    const to = S.flat && S.list && S.beside && !document.body.classList.contains('clean') ? hud.strip : 0; hud.side(to);
    if (dt && side === to) return;
    side = !dt || MANUAL || Math.abs(to - side) < 0.5 ? to : mix(side, to, 1 - Math.exp(-dt * 9));
    flat.setSize(W - side, H, W); const edge = 1 - side / W;
    if (side) film.final.uniforms.side.value.set(edge - 26 / W, edge); else film.final.uniforms.side.value.set(2, 3);
  }

  function frame(dt, unseen) {
    S.real += dt;
    const want = S.playing && !S.picked ? 1 : 0;
    S.flow += (want - S.flow) * (1 - Math.exp(-dt * (want ? 4 : 9))); if (Math.abs(want - S.flow) < 0.004) S.flow = want;
    const d = dt * S.flow, dT = d * S.speed;
    S.now += d; if (!S.over) S.t += dT;
    if (S.live && S.flow > 0.99 && !S.riding) S.t = head();
    if (S.src === 'live' && !S.live && S.t >= head()) toHead();
    if (S.t >= day.span && !S.over) { S.t = day.span; S.over = true; hud.ending(true); state(); }       // what's in the air still lands

    // Launch what is due. At high speed a burst goes out as a quick volley,
    // and a flood is thinned, with room saved up for the next burst.
    const end = firstAfter(day.ev, S.t), n = showing(S.idx, end), most = quality.high ? 260 : 130, spread = Math.min(0.7, S.speed / 5000);
    S.room = Math.min(most * 0.6, S.room + most * dt); const chance = S.room / Math.max(1, n);
    for (let i = S.idx; i < end; i++) {
      const e = day.ev[i];
      if (!seen(e)) continue;
      hud.feed(e);
      if (chance < 1 && Math.random() > chance) continue;
      S.room--;
      const late = (S.t - e.t) / S.speed;
      launch(e, S.live && late > 0.5 ? S.now + Math.random() * Math.min(4, late) : S.now - late + e.seed * spread);
    }
    S.idx = Math.max(S.idx, end); prints.to(S.idx);
    while (due.length && due[0].lands <= S.now) {
      const a = due.shift(); if (arcs.slots[a.i] !== a) continue;
      const strong = a.special ? 2.2 : 1;
      curve(a, a.stop, v);
      if (!turnedAway(a.e)) shield.land(); else shield.hit(S.flat ? flat.onShield(v, v3) : v, KINDS[a.kind].color, a.lands, strong);
      // Out of sight the timer may come only once a second, so each sound is
      // put where its arc landed within that second, a moment from now.
      if (sound.running) { const pan = S.flat ? flat.toScreen(v, v2).x / W * 2 - 1 : v2.copy(v).project(rig.cam).x; sound.hit(a.kind, pan * 0.8, strong, unseen ? clamp(a.lands - (S.now - d), 0, 2) : 0); }
    }

    // from the globe to the map and back, by way of black
    if (S.flat !== S.wantFlat) { S.fade = MANUAL ? 0 : Math.max(0, S.fade - dt / 0.2); if (!S.fade && S.ready) showFlat(S.wantFlat); } else S.fade = MANUAL ? 1 : Math.min(1, S.fade + dt / 0.5);
    film.final.uniforms.fade.value = ease(S.fade);
    if (S.flat) {
      makeRoom(dt); flat.update(dt);
      if (Math.abs(flat.R / S.aimed - 1) > 0.03) { S.aimed = flat.R; arcs.reaim(flat, S.now); due.sort((a, b) => a.lands - b.lands); }
    }
    tour.run(dt);
    rig.update(dt, !S.flat && !S.fixed && !rig.held && S.flow > 0.5 && !S.tour && !S.picked && performance.now() - rig.lastTouch > 4000);

    // sky for this moment, apart from what is being held
    const s = sky(day.t0 + S.t * 1000), calm = S.fixed && !S.bright;
    let drift = (0.6 + (day.t0 / 864e5 - 20808 + S.t / 86400) * 0.14) % (2 * Math.PI);          // of the clouds
    // at a day a second, night would sweep round the Earth once a second: hold the whole sky
    if (S.speed >= DAY_S && !S.live) { S.dayHeld = S.dayHeld || { ...s, drift }; Object.assign(s, S.dayHeld); drift = S.dayHeld.drift; } else S.dayHeld = null;
    if (S.fixed || S.flat) { S.held = S.held || { gmst: s.gmst, drift }; s.gmst = S.held.gmst; drift = S.held.drift; } else S.held = null;
    dir(s.sunLat, s.sunLon, sun); dir(s.moonLat, s.moonLon, moon);
    S.day = clamp(S.day + (S.bright ? dt : -dt) / 1.3, 0, 1);
    eu.uSun.value.copy(sun); sheet.material.uniforms.uAll.value = ease(S.day);
    if (S.day) {                           // the sun goes behind whoever is looking, a bit to the left, so all they see is in daylight
      const far = rig.cam.position.length(), lean = 0.35 * Math.asin(Math.min(1, 1 / far));
      v.copy(rig.cam.position).divideScalar(far); v2.set(-0.8, 0.6, 0).applyQuaternion(rig.cam.quaternion); v2.addScaledVector(v, -v2.dot(v)).normalize();
      v.multiplyScalar(Math.cos(lean)).addScaledVector(v2, Math.sin(lean));
      sun.applyQuaternion(turn.identity().slerp(swing.setFromUnitVectors(sun, v), ease(S.day)));
    }
    s.still = S.fixed || S.day > 0;
    if (!S.flat) eu.uSun.value.copy(sun);
    eu.uTime.value = S.now; eu.uDrift.value = drift;
    aurora.u.uSun.value.copy(sun); aurora.u.uNow.value = S.now; aurora.u.uGain.value = mix(1.0, 0.55, smooth(0, 1, S.lit || 0));
    eu.uMoon.value.copy(moon).multiplyScalar(0.5 - 0.5 * sun.dot(moon));

    shield.uniforms.uUp.value = Math.min(1, shield.uniforms.uUp.value + dt / 2.6);
    shield.update(S.now, d);
    eu.uFlash.value.set(shield.heat.x, shield.heat.y, shield.heat.z, 0.55);
    arcs.update(S.now, film.w, film.h, film.w / W, rig.cam);

    // the eye opens up over the night side
    v.copy(rig.cam.position).normalize();
    rig.cam.getWorldDirection(v2);
    const lit = smooth(-0.35, 0.65, v.dot(sun) * 0.75 + 0.15 * v2.dot(sun));
    S.lit = lit;
    const expo = S.flat ? 1.05 : mix(2.3, 1.0, lit);       // the map shows day and night at once, so it stays put and night gets a lift
    S.exposure += (expo - S.exposure) * (S.snap || (MANUAL && S.real < 0.1) ? 1 : 1 - Math.exp(-dt * 1.6)); S.snap = false;
    film.final.uniforms.exposure.value = S.exposure;
    eu.uNightGain.value = S.flat ? 2.1 : mix(1.0, 0.75, lit);
    arcs.u.uGain.value = S.flat ? 1.7 : mix(0.62, 2.3, lit); arcs.u.uCover.value = shield.uniforms.uCover.value = S.flat ? 0.8 : 0.8 * lit; shield.uniforms.uGain.value = S.flat ? 1.5 : mix(0.75, 1.7, lit);
    // held still, the stars keep one brightness while the light on the Earth comes and goes
    heavens.starMat.uniforms.gain.value = calm ? 1.2 / S.exposure : mix(1.0, 0.45, lit);
    heavens.milky.material.uniforms.gain.value = calm ? 0.12 / S.exposure : 0.08;
    if (!S.flat) heavens.update(s, sun, moon, rig.cam, W / H, film.w / W, dt, S.exposure);

    if (unseen) return;                    // out of sight: the log and its sounds go on, but nothing is drawn
    film.render(scene, S.flat ? flat.cam : rig.cam, S.real);

    // labels that follow points on the globe
    const label = (id, P, text) => {
      if (S.flat) { flat.toScreen(P, v2); hud.pin(id, v2.x, v2.y, v2.x > 0 && v2.x < flat.w - (side && 90) && v2.y > 0 && v2.y < H, text); return; }
      const c = rig.cam.position, hid = v.copy(P).sub(c), L = hid.length(); hid.divideScalar(L);
      const b = -c.dot(hid), near2 = c.lengthSq() - b * b, blocked = b > 0 && near2 < 0.9995 && b - Math.sqrt(1 - near2) < L - 0.004;
      v2.copy(P).project(rig.cam);
      hud.pin(id, (v2.x * 0.5 + 0.5) * W, (0.5 - v2.y * 0.5) * H, !blocked && v2.z < 1 && Math.abs(v2.x) < 1 && Math.abs(v2.y) < 1 && L < 3.6, text);
    };
    const who = S.picked || (S.riding && S.now < S.riding.arc.t0 + 1.2 && S.riding.arc);
    if (who) label('pin-from', S.flat ? who.a : who.A, who.e.city.name); else hud.pin('pin-from', 0, 0, false);
    hud.tick(S.t, S.idx, S.real * 1000);
  }

  let last = 0, away = 0;                  // away: the timer that plays on out of sight
  function loop(ts) {
    requestAnimationFrame(loop);
    const ms = ts - last; last = ts;
    if (away) return;
    if (ms > 400) { frame(1 / 60); return; }
    frame(Math.min(ms, 60) / 1000);
    if (S.busy) sharp.rest(); else if (sharp.frame(ms)) size();
    S.ms = sharp.ms;
  }

  addEventListener('resize', size);
  hud.show(); size();
  if (S.wantFlat) { const at = map.length === 3 ? map : (Q.get('flat') || '').split(',').map(Number); S.tour = false; if (at.length === 3 && at.every(Number.isFinite)) flat.set(at); showFlat(true); }
  state(); refill();
  // open on the far side with the sun behind the Earth, then swing around
  const open = sky(day.t0 + S.t * 1000);
  Object.assign(rig.now, { lat: -open.sunLat - 4, lon: open.sunLon + 180 - 11, range: 2.5, tilt: 0, heading: -12 }); Object.assign(rig.want, rig.now);
  if (S.fixed) { const [lat, lon, range, tilt, heading] = view; Object.assign(rig.now, { lat, lon, range, tilt, heading }); Object.assign(rig.want, rig.now); rig.userTilt = true; }
  if (Q.has('cam')) { const [lat, lon, range, tilt, heading] = Q.get('cam').split(',').map(Number); Object.assign(rig.now, { lat, lon, range, tilt: tilt || 0, heading: heading || 0 }); Object.assign(rig.want, rig.now); rig.userTilt = true; }
  window.globe = { S, rig, flat, sheet, globeOnly, due, curve, arcs, prints, shield, film, act, ride, frame, size, hud, renderer, tour, sound, eu, get day() { return day; }, get whole() { return whole; }, get scale() { return sharp.scale; } };
  if (WEB || location.protocol === 'file:' || window.GLOBE_PACK) hud.can({ live: false, files: false });   // WEB: set by tools/build.mjs
  else fetch('api/about').then((r) => r.json()).then((a) => { hud.can({ live: a.live, files: a.geo }); if (Q.has('live') && a.live) goLive(); }).catch(() => hud.can({ live: false, files: false }));
  frame(1 / 60);
  document.getElementById('load').classList.add('done');
  document.body.dataset.ready = '1';
  if (MANUAL) return;
  setTimeout(prepare, 4000);
  requestAnimationFrame((t) => { last = t; loop(t); });
  // Out of sight, the browser stops drawing the page. The copy you run
  // yourself plays on with a timer instead, ten times a second, without
  // drawing, so the sounds go on with the window minimized.
  if (!WEB) document.addEventListener('visibilitychange', () => {
    clearInterval(away); away = 0; let at = performance.now();
    if (document.hidden) away = setInterval(() => { const t = performance.now(); frame(Math.min(2, (t - at) / 1000), true); at = t; }, 100);
  });
  let silent = true; sound.arm(() => { silent = false; hud.unhint(); });
  const hint = () => { if (silent && sound.on && !hud.hint(`${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} anywhere for sound`)) setTimeout(hint, 1000); };
  setTimeout(hint, 1500);
}
main().catch((e) => { console.error(e); document.getElementById('loadmsg').textContent = e.plain ? e.message : 'Something went wrong while starting: ' + e.message; });
