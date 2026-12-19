// The globe's own little server. It answers this PC only (127.0.0.1).
// node tools/serve.mjs [port] [live config file]
//
// For live mode it follows the log folders named in live.json. It only ever
// reads them. See live.example.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nameSites } from '../src/sites.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist'), geo = path.join(root, 'geo');
const port = +process.argv[2] || 8260;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const config = () => {
  try {
    const c = JSON.parse(fs.readFileSync(process.argv[3] || path.join(root, 'live.json'), 'utf8'));
    if (c && typeof c.logs === 'string') c.logs = [c.logs];                     // one folder needn't be a list
    if (c && Array.isArray(c.logs)) c.logs = c.logs.filter((d) => typeof d === 'string' && d);
    return c;
  } catch { return null; }
};

// How far the server's clock is from this PC's, in milliseconds. Asks the
// Windows time service, so it leaves no trace in the web log.
const clockGap = (host) => new Promise((done) => {
  const fake = /^(\d+),(-?\d+)$/.exec(process.env.GLOBE_TEST_CLOCK || '');     // for tests: "wait ms,gap ms"
  if (fake) return void setTimeout(() => done(+fake[2]), +fake[1]);
  if (!host || !/^[\w.-]+$/.test(host) || host.startsWith('-')) return done(0);
  execFile('w32tm', ['/stripchart', `/computer:${host}`, '/samples:1', '/dataonly'], { timeout: 9000, windowsHide: true }, (e, out) => {
    const m = /,\s*([+-]\d+\.\d+)s/.exec(out || ''); done(m ? Math.round(+m[1] * 1000) : 0);
  });
});

// A folder can hold years of logs. The ones with a date in their name are
// already in order, so only the last few of those need a closer look.
const dated = (f) => /\d{6}/.test(f);
const names = (dir) => { const l = fs.readdirSync(dir).filter((f) => /\.log$/i.test(f)); return [...l.filter(dated).sort().slice(-8), ...l.filter((f) => !dated(f))]; };
const newest = (dir, n) => names(dir)
  .map((f) => ({ f: path.join(dir, f), at: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at).slice(0, n).reverse();

// A folder named in live.json can hold logs, or folders of logs, one for
// each site (IIS keeps W3SVC1, W3SVC2 and so on under one folder). Only one
// level down, and a link out of the named folder is left alone. Each folder
// with logs gets a key, its place in the list and the folder's name below
// it, so a card can ask for a line again even if other sites come and go.
// The same folder named twice is read once.
const SUB = /^[^\\/:*?"<>|\0]+$/;
const hasLogs = (dir) => { try { return fs.readdirSync(dir).some((f) => /\.log$/i.test(f)); } catch { return false; } };
function folders(logs, trouble) {
  const out = [], seen = new Set();
  const add = (key, dir) => { const r = fs.realpathSync.native(dir); if (!seen.has(r)) { seen.add(r); out.push({ key, dir }); } };
  logs.forEach((base, i) => {
    try {
      const real = fs.realpathSync.native(base);
      if (hasLogs(base)) add(String(i), base);
      // Only folders and links get a closer look: asking about every log
      // file in a big folder on a share takes seconds.
      const subs = fs.readdirSync(base, { withFileTypes: true }).filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.') && SUB.test(e.name));
      for (const e of subs.sort((a, b) => a.name.localeCompare(b.name))) {
        const dir = path.join(base, e.name);
        let r; try { r = fs.realpathSync.native(dir); } catch { continue; }
        if (path.dirname(r) !== real || !fs.statSync(r).isDirectory() || !hasLogs(dir)) continue;   // a link elsewhere, a file, or no logs
        add(`${i}/${e.name}`, dir);
      }
    } catch (e) { trouble(e); }
  });
  return out;
}

// The folder a key names, or null. The same checks as when it was found.
function folderOf(logs, key) {
  const m = /^(\d{1,4})(?:\/(.+))?$/.exec(key || ''); if (!m) return null;
  const base = logs[+m[1]]; if (typeof base !== 'string') return null;
  if (m[2] === undefined) return base;
  if (!SUB.test(m[2]) || m[2].startsWith('.')) return null;
  const dir = path.join(base, m[2]);
  return path.dirname(fs.realpathSync.native(dir)) === fs.realpathSync.native(base) ? dir : null;
}

async function live(q, s) {
  const c = config();
  if (!c || !c.logs || !c.logs.length) { s.writeHead(404).end(); return; }
  s.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  const say = (type, data) => s.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  let open = true; q.on('close', () => { open = false; clearInterval(timer); });
  let timer = null;
  const trouble = (e) => say('trouble', { text: `Can't read the log folder (${e.code || 'error'}).` });
  let dirs = folders(c.logs, () => {});
  say('hello', { gap: 0, folders: dirs.length });
  // Asking the server's clock can take seconds, so the log starts at once
  // and the answer follows when it comes.
  let gap = 0;
  clockGap(c.clock).then((g) => { gap = g; if (open && g) say('clock', { gap: g }); });
  const at = new Map(), fields = new Map();          // how far into each file we've read
  let names = {};
  const nameAll = () => { const n = nameSites(dirs.map((x) => ({ name: '', dirs: x.dir.split(/[\\/]+/).filter(Boolean) }))); names = Object.fromEntries(dirs.map((x, i) => [x.key, n[i]])); };
  nameAll();

  // Each line goes out with where it starts in its file, so a card can ask
  // for it again (see /api/line) and the page needn't keep them all.
  const read = (f, d, first) => {
    let fd; try { fd = fs.openSync(f, 'r'); } catch { return; }
    try {
      const st = at.get(f) || { pos: 0, rest: '' }; at.set(f, st);
      if (fs.fstatSync(fd).size < st.pos) { st.pos = 0; st.rest = ''; }      // started over
      const buf = Buffer.alloc(1 << 20);
      for (;;) {
        const n = fs.readSync(fd, buf, 0, buf.length, st.pos); if (!n) break;
        let o = st.pos - st.rest.length;                  // where the part carried over starts (latin1: a letter a byte)
        st.pos += n;
        const lines = (st.rest + buf.toString('latin1', 0, n)).split('\n'); st.rest = lines.pop();
        const out = [], starts = [];
        for (const l of lines) {
          const here = o; o += l.length + 1;
          const t = Buffer.from(l, 'latin1').toString('utf8').replace(/\r$/, '').replace(/\0/g, ''); if (!t) continue;
          if (t.startsWith('#')) { if (t.startsWith('#Fields:')) fields.set(f, t); } else { out.push(t); starts.push(here); }
        }
        if (out.length) say('lines', { fields: fields.get(f) || null, lines: out, at: starts, first, dir: d, file: path.basename(f), site: names[d] });
      }
    } finally { fs.closeSync(fd); }
  };
  let list = [], looked = 0;
  const sweep = (first) => {
    if (first || Date.now() - looked > 60e3) {                 // look for new files once a minute
      looked = Date.now(); list = [];
      dirs = folders(c.logs, trouble); nameAll();                // sites that have started logging since
      for (const { key: d, dir } of dirs) { try { list.push(...newest(dir, first ? 3 : 2).map((x) => ({ ...x, d }))); } catch (e) { trouble(e); } }
    }
    const old = Date.now() + gap - 27 * 3600e3;
    for (const { f, d, at: m } of list) if (!first || m > old) read(f, d, first);
  };
  sweep(true); say('ready', {});
  timer = setInterval(() => { if (!open) return; sweep(false); s.write(': still here\n\n'); }, 3000);
}

// One line of a log that live mode follows, read again when a card shows it.
// Only a .log file right inside a folder named in live.json, or in a folder
// right below one, after following any links; only from the start of a
// line; never more than 64 KB of it.
const MOST = 65536;
function line(u, s) {
  const send = (code, o) => { s.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(o)); };
  const int = (v) => (/^\d{1,15}$/.test(v || '') ? Number(v) : NaN);                         // plain digits only
  const c = config(), name = u.get('file') || '', from = int(u.get('at')), len = u.has('len') ? int(u.get('len')) : MOST;
  let folder = null; try { folder = c && Array.isArray(c.logs) ? folderOf(c.logs, u.get('dir')) : null; } catch { folder = null; }
  if (!folder) return send(400, { why: 'no such folder' });
  if (!/^[^\\/:*?"<>|\0]+\.log$/i.test(name) || name !== path.basename(name) || name.startsWith('.')) return send(400, { why: 'not a log file name' });
  if (!Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(len) || len < 1) return send(400, { why: 'no such place in a file' });
  let fd;
  try {
    const dir = fs.realpathSync.native(folder), real = fs.realpathSync.native(path.join(folder, name));
    if (path.dirname(real) !== dir) return send(403, { why: 'not in that folder' });          // a link that leads somewhere else
    fd = fs.openSync(real, 'r'); const st = fs.fstatSync(fd);
    if (!st.isFile()) return send(403, { why: 'not a file' });
    if (from >= st.size) return send(409, { why: 'changed' });
    const want = Math.min(len, MOST), back = from > 0 ? 1 : 0, b = Buffer.alloc(want + back);
    const n = fs.readSync(fd, b, 0, b.length, from - back);
    if (back && b[0] !== 10) return send(409, { why: 'changed' });                            // no longer the start of a line
    const body = b.subarray(back, n); let end = body.indexOf(10); const cut = end < 0 && from + body.length < st.size; if (end < 0) end = body.length;
    return send(200, { line: body.subarray(0, end).toString('utf8').replace(/\r$/, '').replace(/\0/g, ''), cut });
  } catch (e) { return send(e.code === 'ENOENT' ? 404 : 500, { why: e.code === 'ENOENT' ? 'gone' : "can't read it" }); }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

const server = http.createServer((q, s) => {
  // Only this PC, and only by its own name. Without the name check, a web
  // page elsewhere could point its own address here and read the log.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(q.headers.host)) { s.writeHead(403).end(); return; }
  if (q.method !== 'GET' && q.method !== 'HEAD') { s.writeHead(405).end(); return; }
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { s.writeHead(400).end(); return; }
  if (p.includes('\0')) { s.writeHead(400).end(); return; }
  if (p === '/api/live') { live(q, s).catch(() => s.end()); return; }
  if (p === '/api/line') { line(new URL(q.url, 'http://x').searchParams, s); return; }
  if (p === '/api/about') { const c = config(); s.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ live: !!(c && c.logs && c.logs.length), geo: fs.existsSync(path.join(geo, 'geo.bin.gz')) })); return; }
  const base = p.startsWith('/geo/') ? geo : dist, rel = p.startsWith('/geo/') ? p.slice(5) : p.slice(1) || 'index.html';
  const f = path.normalize(path.join(base, rel));
  if (!f.startsWith(base + path.sep)) { s.writeHead(404).end(); return; }
  fs.readFile(f, (e, d) => {
    if (e) { s.writeHead(404).end('Not found'); return; }
    s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; font-src data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'" }).end(d);
  });
});
server.on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? `Already running at http://127.0.0.1:${port}/` : e.message); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); });
server.listen(port, '127.0.0.1', () => console.log(`Request Globe is at http://127.0.0.1:${port}/  (close this window to stop it)`));
