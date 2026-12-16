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

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist'), geo = path.join(root, 'geo');
const port = +process.argv[2] || 8260;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const config = () => { try { return JSON.parse(fs.readFileSync(process.argv[3] || path.join(root, 'live.json'), 'utf8')); } catch { return null; } };

// How far the server's clock is from this PC's, in milliseconds. Asks the
// Windows time service, so it leaves no trace in the web log.
const clockGap = (host) => new Promise((done) => {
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

async function live(q, s) {
  const c = config();
  if (!c || !c.logs || !c.logs.length) { s.writeHead(404).end(); return; }
  s.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  const say = (type, data) => s.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  let open = true; q.on('close', () => { open = false; clearInterval(timer); });
  let timer = null;
  const gap = await clockGap(c.clock);
  if (!open) return;
  say('hello', { gap, folders: c.logs.length });
  const at = new Map(), fields = new Map();          // how far into each file we've read

  const read = (f, first) => {
    let fd; try { fd = fs.openSync(f, 'r'); } catch { return; }
    try {
      const st = at.get(f) || { pos: 0, rest: '' }; at.set(f, st);
      if (fs.fstatSync(fd).size < st.pos) { st.pos = 0; st.rest = ''; }      // started over
      const buf = Buffer.alloc(1 << 20);
      for (;;) {
        const n = fs.readSync(fd, buf, 0, buf.length, st.pos); if (!n) break;
        st.pos += n;
        const lines = (st.rest + buf.toString('latin1', 0, n)).split('\n'); st.rest = lines.pop();
        const out = [];
        for (const l of lines) { const t = Buffer.from(l, 'latin1').toString('utf8').replace(/\r$/, '').replace(/\0/g, ''); if (!t) continue; if (t.startsWith('#')) { if (t.startsWith('#Fields:')) fields.set(f, t); } else out.push(t); }
        if (out.length) say('lines', { fields: fields.get(f) || null, lines: out, first });
      }
    } finally { fs.closeSync(fd); }
  };
  let list = [], looked = 0;
  const sweep = (first) => {
    if (first || Date.now() - looked > 60e3) {                 // look for new files once a minute
      looked = Date.now(); list = [];
      for (const dir of c.logs) { try { list.push(...newest(dir, first ? 3 : 2)); } catch (e) { say('trouble', { text: `Can't read the log folder (${e.code || 'error'}).` }); } }
    }
    const old = Date.now() + gap - 27 * 3600e3;
    for (const { f, at: m } of list) if (!first || m > old) read(f, first);
  };
  sweep(true); say('ready', {});
  timer = setInterval(() => { if (!open) return; sweep(false); s.write(': still here\n\n'); }, 3000);
}

const server = http.createServer((q, s) => {
  // Only this PC, and only by its own name. Without the name check, a web
  // page elsewhere could point its own address here and read the log.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(q.headers.host)) { s.writeHead(403).end(); return; }
  if (q.method !== 'GET' && q.method !== 'HEAD') { s.writeHead(405).end(); return; }
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { s.writeHead(400).end(); return; }
  if (p.includes('\0')) { s.writeHead(400).end(); return; }
  if (p === '/api/live') { live(q, s).catch(() => s.end()); return; }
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
