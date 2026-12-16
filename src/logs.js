// Real logs: reads IIS, Apache and Nginx files, works out where each
// request came from and what it was after. All of it happens on this PC.
//
// Log lines are written by strangers. Nothing from one is ever used as HTML:
// it only reaches the page as plain text (see hud.js).
import { OK, GONE, PROBE, ATTACK, NEMESIS, buildDay, turnedAway } from './traffic.js';
import { SERVER } from './traffic.js';

// ---- where an address is -------------------------------------------------
const SHORT = { HK: 'Hong Kong', MO: 'Macau', PS: 'Palestine', MM: 'Myanmar', CD: 'Congo (Kinshasa)', CG: 'Congo (Brazzaville)' };
const the = (n) => (/^(United|Nether|Philipp|Dominican R|Baham|Maldives|Seychelles|Central|Cayman|Comoros|Solomon|Marshall)/.test(n) ? 'the ' + n : n);
let geo = null;
export async function loadGeo() {
  if (geo) return geo;
  const [bin, places] = await Promise.all([
    fetch('geo/geo.bin.gz').then((r) => { if (!r.ok) throw new Error('The location database is missing (geo folder).'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }),
    fetch('geo/places.json').then((r) => r.json())]);
  const [, n4, n6] = new Uint32Array(bin, 0, 4);
  let o = 16;
  const u32 = (n) => { const a = new Uint32Array(bin, o, n); o += n * 4; return a; }, u16 = (n) => { const a = new Uint16Array(bin, o, n); o += n * 2; return a; };
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const s4 = u32(n4), s6 = u32(n6), i4 = u16(n4), m6 = u16(n6), i6 = u16(n6);
  const at = places.map(([city, cc, lat, lon]) => {
    let land = SHORT[cc] || cc; if (land === cc) try { land = names.of(cc); } catch { /* keep the code */ }
    return { name: city || land, land: city && city !== land ? land : '', lat, lon };
  });
  geo = { s4, s6, i4, m6, i6, at };
  return geo;
}
const HOME = { name: 'Your own network', lat: SERVER.lat, lon: SERVER.lon, home: true };
const cache = new Map();
export function locate(ip) {
  let p = cache.get(ip);
  if (p === undefined) { p = find(ip); if (cache.size > 200000) cache.clear(); cache.set(ip, p); }
  return p;
}
function find(ip) {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip.includes(':')) {
    const s = ip.toLowerCase().split('%')[0];
    if (s === '::1' || /^f[cd]|^fe[89ab]/.test(s)) return HOME;
    const [a, b] = s.split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : [];
    const g = s.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
    const hi = (parseInt(g[0] || '0', 16) * 65536 + parseInt(g[1] || '0', 16)) >>> 0, mid = parseInt(g[2] || '0', 16);
    let lo = 0, up = geo.s6.length;
    while (lo < up) { const m = (lo + up) >> 1; if (geo.s6[m] < hi || (geo.s6[m] === hi && geo.m6[m] <= mid)) lo = m + 1; else up = m; }
    return lo ? geo.at[geo.i6[lo - 1]] || null : null;
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !(x >= 0 && x < 256))) return null;
  if (p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] < 32) || (p[0] === 169 && p[1] === 254)) return HOME;
  const n = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
  let lo = 0, up = geo.s4.length;
  while (lo < up) { const m = (lo + up) >> 1; if (geo.s4[m] <= n) lo = m + 1; else up = m; }
  return lo ? geo.at[geo.i4[lo - 1]] || null : null;
}

// ---- what a request was after ----------------------------------------------
const plain = (text) => Object.assign(new Error(text), { plain: true });
const PART = /\.(css|m?js|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3|wasm|data|pck)$/i;
const BOT = /bot\b|bot\/|crawl|spider|slurp|bingpreview|facebookexternal|feedfetcher|archiver/i;
// pattern, kind, group, what it was after, known number
const IIS_HOLE = 'CVE-2026-142748';
const RULES = [
  [/nms_probe_\d/i, NEMESIS, 'nemesis', 'Looks like NemesIIS knocking first, to see how the server answers.', IIS_HOLE],
  [/HttpContext\.Current|aspnet_webadmin|__ctrl\)|nemesiis.*[^\w\/.-]|[^\w\/.-].*nemesiis|nemesiis[\w-]*\.(as[phm]x?|php|dll|exe)/i, NEMESIS, 'nemesis', 'Looks like NemesIIS. It hides program code in the address and tries to make a Windows web server run it.', IIS_HOLE],
  // a page or picture about NemesIIS has the word in its name too, but those get an answer
  [/nemesiis/i, NEMESIS, 'nemesis', 'Looks like NemesIIS, going by the name in the address.', IIS_HOLE, 400],
  [/Response\.(Write|Headers)|End(\+|%20)Sub|System\.Diagnostics|<%|%3c%25/i, ATTACK, 'holes', 'Trying to slip its own program code into a page, in the hope that the server runs it.'],
  [/eval-stdin\.php/i, ATTACK, 'holes', 'A PHP testing tool that runs whatever it is sent, if it was left on the server.', 'CVE-2017-9841'],
  [/wp-content\/debug\.log/i, ATTACK, 'holes', 'A WordPress caching add-on that leaked login cookies into this file.', 'CVE-2024-44000'],
  [/_layouts\/1[56]\/(toolpane|spinstall)/i, ATTACK, 'holes', 'A SharePoint hole known as ToolShell.', 'CVE-2025-53770'],
  [/\/cgi-bin\/luci\/;stok=/i, ATTACK, 'holes', 'A hole in some home routers. Botnets still try it everywhere.', 'CVE-2023-1389'],
  [/\/actuator\/gateway/i, ATTACK, 'holes', 'A hole in a Java web gateway.', 'CVE-2022-22947'],
  [/autodiscover\.json/i, ATTACK, 'holes', 'A hole in Exchange mail servers known as ProxyShell.', 'CVE-2021-34473'],
  [/\/(cgi-bin|icons)\/.*(\.%2e|%%32%65|%2e%2e)/i, ATTACK, 'holes', 'A hole in one old version of the Apache web server.', 'CVE-2021-41773'],
  [/\$(\{|%7b)(jndi|%6a)/i, ATTACK, 'holes', 'A hole in a Java logging tool, known as Log4Shell.', 'CVE-2021-44228'],
  [/allow_url_include|auto_prepend_file/i, ATTACK, 'holes', 'A hole in PHP on Windows that lets a request change its settings.', 'CVE-2024-4577'],
  [/invokefunction|think\\?.*app/i, ATTACK, 'holes', 'A hole in ThinkPHP, a web toolkit popular in China.', 'CVE-2018-20062'],
  [/\/(boaform|gponform|hnap1|goform|setup\.cgi|currentsetting\.htm|sdk\/weblanguage)/i, ATTACK, 'holes', 'A hole in home routers and cameras.'],
  [/(wget|curl)(\+|%20).*http|\/shell\?|cd(\+|%20)\/tmp/i, ATTACK, 'holes', 'Trying to make the server download and run a program.'],
  [/(\.\.|%2e%2e)(\/|%2f|\\|%5c)|etc(\/|%2f)passwd|win\.ini/i, ATTACK, 'holes', 'Trying to climb out of the site into the rest of the disk.'],
  [/union(\+|%20|\/\*).*select|(\+|%20|')or(\+|%20)1=1|sleep\(\d|waitfor(\+|%20)delay/i, ATTACK, 'holes', 'Trying to talk to the database through the address bar.'],
  [/(<|%3c)script|onerror(=|%3d)/i, ATTACK, 'holes', 'Trying to plant a script in a page.'],
  [/\/\.(?!well-known)[a-z_]|id_rsa|docker-compose|appsettings.*\.json|web\.config|wp-config|phpinfo|\/info\.php|server-status|\/(trace|elmah)\.axd/i, PROBE, 'secrets', 'Looking for a file that might hold passwords, keys or settings.'],
  [/\/(agents|claude)\.md/i, PROBE, 'secrets', 'Looking for notes that coding assistants leave behind.', null, 300],
  [/\/(config|application|settings)\.\w+|\/(procfile|dockerfile|dockerrun\S*|buildspec\S*|appspec\S*|\S+-pipelines\.yml|package(-lock)?\.json|composer\.(json|lock)|firebase\.json|amplify\/\S*|error_log|_profiler\S*)(\?|$)/i, PROBE, 'secrets', 'Looking for a file that says how the site is built, which can hold passwords or keys.', null, 400],
  [/\.(env|tfstate|tfvars|pem|key|p12|pfx|ppk|kdbx|ovpn|log|ini|conf|cfg|save|sqlite\d?|db|mdb|properties|toml|ya?ml)(\.|\?|$)|\/(_?env(ironment)?|_environment|secrets?|credentials?)\/?(\?|$)|[\/_-](key|keys|keyfile|auth|creds?|credentials?|accounts?|sa|adminsdk|services|env|secrets?|parameters|settings|config|configuration|database|db|exports|ses|s3|smtp|mail|sftp|local|production)(\.\w+)?\.(json|ya?ml|js|php|inc|txt|xml|toml|properties)(\?|$)/i, PROBE, 'secrets', 'Looking for a file that might hold passwords, keys or settings.', null, 300],
  [/\.(sql|bak|old|swp|zip|rar|7z|tar|tgz|gz|dump)(\?|$)/i, PROBE, 'secrets', 'Looking for a backup someone left on the server.', null, 300],
  [/\/wp-|xmlrpc\.php|wlwmanifest|\/wordpress|rest_route=/i, PROBE, 'login', 'Checking for WordPress, or guessing its passwords.'],
  [/phpmyadmin|\/pma|adminer|\/mysql/i, PROBE, 'login', 'Looking for a database control panel.', null, 300],
  [/option=com_|\/joomla/i, PROBE, 'scan', 'Looking for an add-on to the Joomla website builder.', null, 300],
  [/^\/(wp|backups?|bak|bk|bc|new|old|test|testing|dev|staging|stage|temp|tmp|beta|demo|v[12]|site|main|home|cms|www|web)\/?(\?|$)/i, PROBE, 'scan', 'Looking for an old or unfinished copy of the site.', null, 400],
  [/\/(owa|ecp|ews)\/|\/remote\/|\/dana-na|global-protect|\+cscoe\+|\/vpn|\/manager\/html|\/solr|\/jenkins|\/geoserver|\/console|\/actuator|\/telescope|\/_ignition|\/api\/v1|\/nuclei|\/sse\b|\/mcp\b|\/hudson|\/druid|\/webui|\/containers\/json|\/graphql|\/swagger|\/openapi|\/api\/(version|config|session|json|graphql)|\/(version|info|metrics|debug)\/?(\?|$)|\.axd/i, PROBE, 'scan', 'Checking whether a certain product is running here.', null, 400],
  [/\/(shell|alfa|wso|c99|r57|b374k|cmd|up|upload|fm|mini|bypass|marijuana|gecko|radio|adminfuns|chosen|moon|simple|file|ws|x|a|)\d*\.(php\d?|aspx?|ashx|jspx?)(\?|$)/i, ATTACK, 'shells', 'Checking whether someone already left a back door here.', null, 400],
  [/\.(php\d?|aspx?|ashx|asmx|jspx?|cgi|do|action|cfm)(\?|\/|$)/i, PROBE, 'scan', "Asking for a kind of program this server doesn't have.", null, 400],
  [/\/(admin|login|administrator|user|users|signin|sign-in|auth|sso|oauth|account|dashboard|portal|backend|panel)\b/i, PROBE, 'login', 'Looking for a way to sign in.', null, 400],
];
const shared = new Map();
export function classify(m, p, status, ua) {
  const key = `${m} ${p} ${status >= 500 ? 5 : status === 405 || status === 404 ? 3 : status >= 400 ? 2 : status >= 300 ? 1 : 0}${BOT.test(ua) ? 1 : 0}${/nemesiis/i.test(ua) ? 1 : 0}`;
  let r = shared.get(key);
  if (r) return r;
  let kind = null, why, cve, group; const head = p.slice(0, 2000);      // plenty to tell, and no line can stall it
  for (const [re, k, g, w, c, min] of RULES) if ((!min || status >= min) && re.test(head)) { kind = k; group = g; why = w; cve = c || undefined; break; }
  if (kind !== NEMESIS && /nemesiis/i.test(ua)) { kind = NEMESIS; group = 'nemesis'; cve = undefined; why = 'Looks like NemesIIS, going by the name the visitor gave.'; }
  if (kind === null && status >= 400) {
    if (/^(PROPFIND|CONNECT|TRACE|TRACK|DEBUG|SSTP_DUPLEX_POST)$/.test(m) || /^[^A-Z]/.test(m)) { kind = PROBE; group = 'scan'; why = 'An unusual kind of request that browsers never send.'; }
    else if (m === 'POST' && (status === 404 || status === 405)) { kind = PROBE; group = 'scan'; why = "Sending data to an address that doesn't take any."; }
    else { kind = GONE; why = status >= 500 ? 'An ordinary request the server had trouble with.' : "Asked for something that isn't there or isn't allowed."; }
  }
  if (kind === null) { kind = OK; why = BOT.test(ua) ? 'A search engine or another robot that says who it is.' : PART.test(p.split('?')[0]) ? 'Part of a page someone opened: the browser fetches these on its own.' : 'Someone or something opened this page.'; }
  r = { kind, q: { m, p: p.length > 300 ? p.slice(0, 300) + '…' : p, why, cve, group } };
  if (shared.size > 60000) shared.clear();
  shared.set(key, r);
  return r;
}

// ---- reading lines ------------------------------------------------------------
const COMBINED = /^(?:\S+:\d+ )?(\S+) \S+ .*?\[(\d{1,2}\/\w{3}\/\d{4}:[^\]]+)\] "((?:[^"\\]|\\.)*)" (\d{3}) \S+(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?/;
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

const words = new Map();
const one = (s) => { const w = words.get(s); if (w) return w; if (words.size > 300000) words.clear(); words.set(s, s); return s; };

export class Reader {
  constructor() { this.f = null; this.bad = 0; this.lost = 0; this.n = 0; }
  line(l) {
    if (!l) return null;
    if (l.charCodeAt(0) === 35) {                       // "#": IIS header lines
      if (l.startsWith('#Fields:')) { const f = l.slice(8).trim().split(/\s+/); this.f = Object.fromEntries(f.map((x, i) => [x.toLowerCase(), i])); this.w = f.length; }
      return null;
    }
    let ms, ip, m, p, status, ua = '';
    if (this.f) {
      const c = l.split(' '), f = this.f;
      if (c.length < this.w) { this.bad++; return null; }
      ms = Date.parse(`${c[f.date]}T${c[f.time]}Z`);
      ip = c[f['x-forwarded-for']] && c[f['x-forwarded-for']] !== '-' ? c[f['x-forwarded-for']].split(/,|\+/)[0] : c[f['c-ip']];
      m = c[f['cs-method']]; p = c[f['cs-uri-stem']] || '-';
      const q = c[f['cs-uri-query']]; if (q && q !== '-') p += '?' + q;
      status = +c[f['sc-status']]; ua = (c[f['cs(user-agent)']] || '-').replace(/\+/g, ' ');
    } else {
      const c = COMBINED.exec(l); if (!c) { this.bad++; return null; }
      ip = c[1]; status = +c[4]; ua = c[6] || '-';
      const d = /^(\d+)\/(\w{3})\/(\d{4}):(\d+):(\d+):(\d+) ([+-])(\d\d)(\d\d)/.exec(c[2]); if (!d) { this.bad++; return null; }
      ms = Date.UTC(+d[3], MON[d[2]], +d[1], +d[4], +d[5], +d[6]) - (d[7] === '-' ? -1 : 1) * (+d[8] * 60 + +d[9]) * 60000;
      const r = c[3].split(' '); m = r[0] || '-'; p = r[1] || '-';
    }
    if (!ms || !ip || !status) { this.bad++; return null; }
    const { kind, q } = classify(m, p, status, ua), city = locate(ip);
    if (!city) this.lost++;
    this.n++;
    return { ms, city, q, kind, status, ip: one(ip), ua: one(ua === '-' ? 'No name given' : ua.length > 220 ? ua.slice(0, 220) + '…' : ua), wave: null, seed: Math.random() };
  }
}

export async function readFiles(files, tell) {
  await loadGeo();
  const rd = new Reader(), ev = [], list = [...files].sort((a, b) => a.name.localeCompare(b.name));
  const total = list.reduce((s, f) => s + f.size, 0); let done = 0;
  if (total > 700e6) throw plain('That is more than it can hold at once. Try up to 700 MB at a time.');
  for (const f of list) {
    rd.f = null;
    let s = f.stream().pipeThrough(new TransformStream({ transform(c, k) { done += c.length; k.enqueue(c); } }));
    if (/\.gz$/i.test(f.name)) s = s.pipeThrough(new DecompressionStream('gzip'));
    const r = s.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '', at = performance.now();
    for (;;) {
      const { value, done: end } = await r.read();
      const t = rest + (value || ''), lines = t.split('\n');
      rest = end ? '' : lines.pop();
      for (const l of lines) { const e = rd.line(l.endsWith('\r') ? l.slice(0, -1) : l); if (e) ev.push(e); }
      if (performance.now() - at > 60) { tell(`Reading ${Math.round(done / total * 100)}%: ${ev.length.toLocaleString('en-US')} requests`); await new Promise((q) => setTimeout(q, 0)); at = performance.now(); }
      if (end) break;
    }
  }
  if (!ev.length) throw plain(rd.bad ? "Couldn't find any requests in there. It reads IIS, Apache and Nginx access logs." : 'That file has no requests in it.');
  let a = Infinity, b = -Infinity; for (const e of ev) { if (e.ms < a) a = e.ms; if (e.ms > b) b = e.ms; }
  const pad = Math.max(30e3, (b - a) * 0.004), t0 = a - pad;
  const what = list.length === 1 ? list[0].name : `${list.length} log files`;
  const day = toDay(ev, t0, (b - t0 + pad) / 1000, `${what}: ${ev.length.toLocaleString('en-US')} requests`);
  day.lost = rd.lost; day.bad = rd.bad;
  return day;
}

// Someone who tries five doors is sweeping, so their odd misses belong to
// the sweep too. No list of names could ever cover them all.
const sweep = new WeakMap();
const swept = (q) => { let s = sweep.get(q); if (!s) sweep.set(q, s = { ...q, group: 'scan', why: 'Part of a sweep: the same address tried many other doors.' }); return s; };

export function toDay(ev, t0, span, label) {
  const tries = new Map(); for (const e of ev) if (e.kind >= PROBE) tries.set(e.ip, (tries.get(e.ip) || 0) + 1);
  for (const e of ev) if (e.kind === GONE && tries.get(e.ip) >= 5) { e.kind = PROBE; e.q = swept(e.q); }
  for (const e of ev) e.t = (e.ms - t0) / 1000;
  ev.sort((x, y) => x.t - y.t);
  return buildDay(ev, { t0, span, label, real: true, waves: findWaves(ev, span) });
}

// Bursts of probes and attacks, named for what most of them were after.
const NAMES = { nemesis: 'Suspected NemesIIS', secrets: 'Secrets sweep', login: 'Login hunt', holes: 'Known holes', shells: 'Back door hunt', scan: 'Wide scan' };
export function findWaves(ev, span) {
  const N = 288, w = span / N, c = new Float32Array(N); let all = 0;
  for (const e of ev) if (e.kind >= PROBE) { c[Math.min(N - 1, (e.t / w) | 0)]++; all++; }
  const mid = [...c].sort((a, b) => a - b)[N >> 1], min = Math.max(4, mid * 4, all / N * 2.5), out = [];
  for (let i = 0; i < N; i++) {
    if (c[i] < min) continue;
    let j = i; while (j + 1 < N && (c[j + 1] >= min * 0.4 || (j + 2 < N && c[j + 2] >= min))) j++;
    out.push({ from: i * w, to: (j + 1) * w }); i = j;
  }
  // NemesIIS comes in small visits that would drown in the rest, so those get
  // marks of their own, the ones that got an answer first
  let cur = null; const nem = [], apart = Math.max(600, span / 60);
  for (const e of ev) if (e.kind === NEMESIS) { if (!cur || e.t - cur.to > apart) nem.push(cur = { from: e.t, to: e.t, only: NEMESIS, c: 0, through: 0 }); cur.to = e.t + 0.001; cur.c++; if (!turnedAway(e)) cur.through++; }
  out.push(...nem.filter((o) => o.c >= 5 || o.through).sort((a, b) => b.through - a.through || b.c - a.c).slice(0, 12));
  for (const o of out) {
    const g = {}, ips = new Map(), where = new Map(); let n = 0, red = 0;
    for (const e of ev) {
      if (e.t < o.from || e.t >= o.to || (o.only ? e.kind !== o.only : e.kind < PROBE)) continue;
      if (!n) o.first = e.t; o.last = e.t; n++; if (e.kind === ATTACK) red++;
      g[e.q.group] = (g[e.q.group] || 0) + 1; ips.set(e.ip, (ips.get(e.ip) || 0) + 1);
      const k = e.city ? (e.city.land || e.city.name) : 'somewhere unknown'; where.set(k, (where.get(k) || 0) + 1);
    }
    const top = [...where].sort((a, b) => b[1] - a[1])[0];
    o.n = n; o.kind = o.only || (red * 2 > n ? ATTACK : PROBE); o.name = NAMES[Object.entries(g).sort((a, b) => b[1] - a[1])[0][0]] || 'Scan';
    o.tag = ips.size === 1 ? `One address in ${the(top[0])} tried it all.` : `${ips.size.toLocaleString('en-US')} addresses, ${top[1] / n > 0.5 ? 'mostly in' : 'the most in'} ${the(top[0])}.`;
    o.most = top[1] / n > 0.5 ? top[0] : '';
    o.from = Math.max(0, o.first - 5); o.to = Math.max(o.last + 10, o.from + span / 150);     // long enough to read
  }
  // of the rest, keep the biggest, and only as many as could fit on the line
  const rest = [];
  for (const o of out.filter((x) => !x.only).sort((a, b) => b.n - a.n)) if (o.n >= Math.max(25, all * 0.01) && rest.length < 8 && rest.every((k) => Math.abs((k.from + k.to) - (o.from + o.to)) / 2 > span * 0.085)) rest.push(o);
  const keep = [...out.filter((x) => x.only), ...rest];
  for (const o of keep) { const name = o.only ? 'NemesIIS' : o.name; o.label = o.most && keep.some((k) => k !== o && k.name === o.name) ? `${name}, ${o.most}` : name; }
  return keep.sort((a, b) => a.from - b.from);
}
