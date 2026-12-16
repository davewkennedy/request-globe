// Packs the free DB-IP city list into a small file the globe can search, so
// looking up an address never needs the internet.
// node tools/geo.cjs dbip-city-lite-YYYY-MM.csv.gz
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const OUT = path.join(__dirname, '..', 'geo');
fs.mkdirSync(OUT, { recursive: true });

const cells = new Map();                       // country + half-degree square -> number
const info = [];
const s4 = [], i4 = [], s6 = [], m6 = [], i6 = [];
const NONE = 65535;

function split(l) {                            // commas, with some fields in quotes
  if (!l.includes('"')) return l.split(',');
  const o = []; let c = '', q = false;
  for (let i = 0; i < l.length; i++) { const x = l[i]; if (x === '"') q = !q; else if (x === ',' && !q) { o.push(c); c = ''; } else c += x; }
  o.push(c); return o;
}
const v4 = (s) => { const p = s.split('.'); return ((+p[0] << 24) | (+p[1] << 16) | (+p[2] << 8) | +p[3]) >>> 0; };
function v6(s) {                               // the first 48 bits are plenty
  const [a, b] = s.split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : [];
  const g = s.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  const n = (i) => parseInt(g[i] || '0', 16);
  return [(n(0) * 65536 + n(1)) >>> 0, n(2)];
}
function cell(cc, city, lat, lon, weight) {
  if (cc === 'ZZ' || (!+lat && !+lon)) return NONE;
  const k = cc + Math.round(lat * 2) + ',' + Math.round(lon * 2);
  let id = cells.get(k);
  if (id === undefined) { id = info.length; cells.set(k, id); info.push({ cc, names: new Map() }); }
  const n = info[id].names, name = city.replace(/ \(.*\)$/, ''), e = n.get(name);
  if (e) e[0] += weight; else n.set(name, [weight, +lat, +lon]);
  return id;
}

const rl = readline.createInterface({ input: fs.createReadStream(process.argv[2]).pipe(zlib.createGunzip()), crlfDelay: Infinity });
let last4 = -1, last6 = -1, rows = 0;
rl.on('line', (l) => {
  const f = split(l); rows++;
  const six = f[0].includes(':');
  if (six) {
    const id = cell(f[3], f[5], f[6], f[7], 1);
    if (id === last6) return;
    const [h, m] = v6(f[0]), n = s6.length;
    if (n && s6[n - 1] === h && m6[n - 1] === m) i6[n - 1] = id; else { s6.push(h); m6.push(m); i6.push(id); }
    last6 = id;
  } else {
    const a = v4(f[0]), id = cell(f[3], f[5], f[6], f[7], v4(f[1]) - a + 1);
    if (id === last4) return;
    s4.push(a); i4.push(id); last4 = id;
  }
});
rl.on('close', () => {
  const places = info.map(({ cc, names }) => { let best = null; for (const [n, v] of names) if (!best || v[0] > best[1][0]) best = [n, v]; return [best[0], cc, +best[1][1].toFixed(2), +best[1][2].toFixed(2)]; });
  if (places.length >= NONE) throw new Error('too many places: ' + places.length);
  const head = new Uint32Array([0x474c4f42, s4.length, s6.length, 0]);
  const parts = [head, Uint32Array.from(s4), Uint32Array.from(s6), Uint16Array.from(i4), Uint16Array.from(m6), Uint16Array.from(i6)];
  const bin = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
  fs.writeFileSync(path.join(OUT, 'geo.bin.gz'), zlib.gzipSync(bin, { level: 8 }));
  fs.writeFileSync(path.join(OUT, 'places.json'), JSON.stringify(places));
  console.log(rows, 'rows ->', s4.length, 'v4,', s6.length, 'v6,', places.length, 'places;', (bin.length / 1e6).toFixed(1), 'MB,', (fs.statSync(path.join(OUT, 'geo.bin.gz')).size / 1e6).toFixed(1), 'MB packed');
});
