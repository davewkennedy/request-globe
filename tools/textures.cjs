// Turns raw satellite downloads into the images the globe uses. The finished
// ones are in assets/, so you only need this to change them.
// node tools/textures.cjs <folder with the downloads> <folder with sharp> [steps]
//
// The downloads, saved under these names:
//   day21600.jpg    https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x21600x10800.jpg
//   BlackMarble_2016_3km.jpg
//                   https://eoimages.gsfc.nasa.gov/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg
//   moon1k.jpg      https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_poles_1k.jpg
//   mw4k.jpg        https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_4k_print.jpg
//                   (or milky.png, made from the .exr beside it)
//   tiles/4-x-y.png https://s3.amazonaws.com/elevation-tiles-prod/terrarium/4/x/y.png
//                   (x and y from 0 to 15)
// and these layers from https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi
//   c-20a.jpg       VIIRS_NOAA20_CorrectedReflectance_TrueColor, 2023-09-24
//   c-snpp.jpg      VIIRS_SNPP_CorrectedReflectance_TrueColor, 2021-09-21
//   water.png       MODIS_Water_Mask
//                   (those three: the whole world, 8192 x 4096)
//   day-sw.jpg      BlueMarble_NextGeneration
//   night-sw.jpg    VIIRS_Black_Marble, 2016-01-01
//                   (those two: 25 to 45 N, 107 to 127 W, 4096 x 4096)
const path = require('path'), fs = require('fs');
const IN = process.argv[2];
const sharp = require(path.join(process.argv[3], 'node_modules', 'sharp'));
const OUT = path.join(__dirname, '..', 'assets');
fs.mkdirSync(OUT, { recursive: true });
sharp.cache(false);
const big = { limitInputPixels: false };
const src = (f) => path.join(IN, f);
const out = (f) => path.join(OUT, f);
// The big maps are saved as .jpg while the steps below build on each other.
// The last step, small(), turns them into the .webp files the globe loads.
const raw = async (s) => (await s.raw().toBuffer({ resolveWithObject: true }));
const clamp = (x, a = 0, b = 255) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const only = process.argv[4] ? process.argv[4].split(',') : null;
const want = (n) => !only || only.includes(n);

async function day() {
  await sharp(src('day21600.jpg'), big).resize(8192, 4096, { kernel: 'lanczos3' }).jpeg({ quality: 86, mozjpeg: true }).toFile(out('day-8k.jpg'));
  await sharp(out('day-8k.jpg')).resize(4096, 2048).webp({ quality: 80 }).toFile(out('day-4k.webp'));
  console.log('day');
}

// city lights: keep what is warmer than the blue night ground
async function night() {
  const one = async (f, w, h, name, small) => {
    const { data, info } = await raw(sharp(src(f), big).resize(w, h).removeAlpha());
    const o = Buffer.alloc(info.width * info.height);
    for (let i = 0, j = 0; i < o.length; i++, j += 3) {
      const R = data[j], G = data[j + 1], B = data[j + 2];
      const l = R * 0.5 + G * 0.5, ground = B * 0.62 + 6;
      o[i] = clamp((l - ground) * 1.5 * ss(6, 40, l));
    }
    await sharp(o, { raw: { width: info.width, height: info.height, channels: 1 } }).jpeg({ quality: 88 }).toFile(out(name));
    if (small) await sharp(out(name)).resize(small[0], small[1]).jpeg({ quality: 82 }).toFile(out(small[2]));
  };
  await one('BlackMarble_2016_3km.jpg', 8192, 4096, 'night-8k.jpg', [4096, 2048, 'night-4k.jpg']);
  await one('night-sw.jpg', 3072, 3072, 'night-in.jpg', [1536, 1536, 'night-in-s.jpg']);
  console.log('night');
}

// close-up imagery, with its colors matched to the world map around it
async function inset() {
  const N = 3072;
  const x0 = Math.round((180 - 127) * 60), y0 = Math.round((90 - 45) * 60);
  const world = await sharp(src('day21600.jpg'), big).extract({ left: x0, top: y0, width: 1200, height: 1200 }).toBuffer();
  const a = (await raw(sharp(src('day-sw.jpg')).resize(N, N).removeAlpha())).data;
  const soft = async (b) => (await raw(sharp(b).resize(160, 160).blur(2.2).resize(N, N, { kernel: 'cubic' }).removeAlpha())).data;
  const wb = await soft(world), ab = await soft(src('day-sw.jpg'));
  const o = Buffer.alloc(N * N * 3);
  for (let i = 0; i < o.length; i++) o[i] = clamp(a[i] * clamp((wb[i] + 4) / (ab[i] + 4), 0.3, 2.6));
  await sharp(o, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 86, mozjpeg: true }).toFile(out('day-in.jpg'));
  await sharp(out('day-in.jpg')).resize(1536, 1536).webp({ quality: 78 }).toFile(out('day-in-s.webp'));
  console.log('inset');
}

// elevation tiles (web map layout) to one flat world map, then slopes
async function terrain() {
  const Z = 16, T = 256, M = Z * T, merc = new Float32Array(M * M);
  for (let x = 0; x < Z; x++) for (let y = 0; y < Z; y++) {
    const { data, info } = await raw(sharp(src(`tiles/4-${x}-${y}.png`)).removeAlpha());
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const k = (j * T + i) * info.channels;
      merc[(y * T + j) * M + x * T + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
    }
  }
  const W = 4096, H = 2048, h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI;
    const my = clamp((0.5 - Math.log(Math.tan(Math.PI / 4 + clamp(lat, -1.484, 1.484) / 2)) / (2 * Math.PI)) * M, 0, M - 1.001);
    const y1 = my | 0, fy = my - y1;
    for (let x = 0; x < W; x++) h[y * W + x] = Math.max(0, merc[y1 * M + x] * (1 - fy) + merc[Math.min(M - 1, y1 + 1) * M + x] * fy);
  }
  const n = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    const c = Math.max(0.12, Math.cos((0.5 - (y + 0.5) / H) * Math.PI));
    const dy = 20015000 / H, dx = 40030000 / W * c, up = Math.max(0, y - 1), dn = Math.min(H - 1, y + 1);
    const fade = ss(0.12, 0.30, c);
    for (let x = 0; x < W; x++) {
      const e = h[y * W + (x + 1) % W] - h[y * W + (x + W - 1) % W], s = h[up * W + x] - h[dn * W + x];
      let nx = -e / (2 * dx) * 13 * fade, ny = -s / (2 * dy) * 13 * fade;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + 1), o = (y * W + x) * 3;
      n[o] = clamp((nx * l * 0.5 + 0.5) * 255 + 0.5); n[o + 1] = clamp((ny * l * 0.5 + 0.5) * 255 + 0.5); n[o + 2] = clamp((l * 0.5 + 0.5) * 255 + 0.5);
    }
  }
  const s = sharp(n, { raw: { width: W, height: H, channels: 3 } });
  await s.clone().jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toFile(out('normal-4k.jpg'));
  await s.clone().resize(2048, 1024).jpeg({ quality: 84, chromaSubsampling: '4:4:4' }).toFile(out('normal-2k.jpg'));
  fs.writeFileSync(path.join(IN, 'height.f32'), Buffer.from(h.buffer));
  console.log('terrain');
}

// where the sea is: the day map is dark and blue there, and low
async function water() {
  const W = 4096, H = 2048;
  const d = (await raw(sharp(out('day-8k.jpg')).resize(W, H).removeAlpha())).data;
  const b = fs.readFileSync(path.join(IN, 'height.f32')), h = new Float32Array(b.buffer, b.byteOffset, W * H);
  const o = Buffer.alloc(W * H);
  for (let i = 0; i < o.length; i++) {
    const R = d[i * 3], G = d[i * 3 + 1], B = d[i * 3 + 2];
    const blue = ss(4, 18, B - R) * ss(90, 50, R) * (B >= G ? 1 : ss(8, 0, G - B));
    o[i] = 255 * Math.max(blue * (h[i] < 600 ? 1 : 0.9), 0);
  }
  const s = sharp(o, { raw: { width: W, height: H, channels: 1 } }).blur(0.5);
  await s.clone().jpeg({ quality: 88 }).toFile(out('water-4k.jpg'));
  await s.clone().resize(2048, 1024).jpeg({ quality: 82 }).toFile(out('water-2k.jpg'));
  console.log('water');
}

// clouds: real satellite photos of one day, minus the ground underneath.
// Where the sun glared off the sea, a photo from another day fills in.
async function clouds() {
  const W = 8192, H = 4096, B = 64, gw = W / B, gh = H / B;
  const ground = (await raw(sharp(out(fs.existsSync(out('day-8k.jpg')) ? 'day-8k.jpg' : 'day-8k.webp')).blur(3).removeAlpha())).data;
  const read = async (file) => {
    const d = (await raw(sharp(src(file)).removeAlpha())).data, floor = Buffer.alloc(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const v = [];
      for (let y = 0; y < B; y += 3) for (let x = 0; x < B; x += 3) { const k = ((gy * B + y) * W + gx * B + x) * 3; v.push(Math.min(d[k], d[k + 1], d[k + 2])); }
      v.sort((p, q) => p - q); floor[gy * gw + gx] = Math.min(170, v[(v.length * 0.08) | 0]);
    }
    const spread = (b, w, h, s) => raw(sharp(b, { raw: { width: w, height: h, channels: 1 } }).blur(s).resize(W, H, { kernel: 'cubic' }).toColourspace('b-w'));
    const fl = (await spread(floor, gw, gh, 0.8)).data;
    // Glare itself is a smooth grey streak, narrower than those patches. Smaller
    // ones find it: not too dark, not too bright, and nearly all the same.
    const F = 16, fw = W / F, fh = H / F, low = Buffer.alloc(fw * fh), is = Buffer.alloc(fw * fh);
    for (let gy = 0; gy < fh; gy++) for (let gx = 0; gx < fw; gx++) {
      const v = [];
      for (let y = 0; y < F; y += 2) for (let x = 0; x < F; x += 2) { const k = ((gy * F + y) * W + gx * F + x) * 3; v.push(Math.min(d[k], d[k + 1], d[k + 2])); }
      v.sort((p, q) => p - q); const a = v[6], b = v[38];
      low[gy * fw + gx] = a; is[gy * fw + gx] = 255 * ss(58, 76, a) * ss(172, 150, a) * ss(40, 22, b - a) * ss(34, 26, Math.abs(90 - (gy + 0.5) / fh * 180));
    }
    return { d, fl, low: (await spread(low, fw, fh, 1)).data, is: (await spread(is, fw, fh, 1.3)).data };
  };
  const one = await read('c-20a.jpg'), two = await read('c-snpp.jpg');
  const dens = ({ d, fl, low, is }, i, gl) => {
    const k = i * 3, lo = Math.min(d[k], d[k + 1], d[k + 2]), hi = Math.max(d[k], d[k + 1], d[k + 2]);
    const grey = 1 - clamp((hi - lo) / (hi + 8) * 2.2, 0, 1) * ss(210, 120, lo);
    let base = Math.max(44 + gl * 0.85, gl < 70 ? fl[i] * 0.95 + 12 : 0);     // haze, and bright deserts
    if (gl < 70) base += Math.max(0, low[i] + 22 - base) * Math.min(1, is[i] / 150);
    return Math.pow(clamp((lo - base) / (262 - base), 0, 1) * (0.35 + 0.65 * grey), 1.12);
  };
  const o = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) {
    const south = 90 - (y + 0.5) / H * 180, lat = Math.abs(south);
    for (let x = 0; x < W; x++) {
      const i = y * W + x, gl = Math.min(ground[i * 3], ground[i * 3 + 1], ground[i * 3 + 2]);
      let c = dens(one, i, gl);
      const glare = gl < 70 ? ss(48, 72, one.fl[i]) * ss(4, 20, one.fl[i] - two.fl[i]) * ss(44, 30, lat) : 0;      // only near the equator
      if (glare > 0) c += (dens(two, i, gl) - c) * glare;
      c *= 1 - ss(110, 190, gl) * ss(48, 60, lat);        // snow and ice look like cloud from above
      c *= 1 - 0.75 * ss(-58, -72, south);                // and so does the sea ice around Antarctica
      o[i] = 255 * c;
    }
  }
  // The photo starts and ends at the date line, a day apart. Cover that with
  // a soft strip of clouds from 18 W, so there's no edge down the Pacific.
  const E = 300, from = Math.round((180 - 18.3) / 360 * W);
  for (let y = 0; y < H; y++) {
    const strip = o.slice(y * W + from - E, y * W + from + E);
    for (let x = -E; x < E; x++) { const i = y * W + (x + W) % W; o[i] += (strip[x + E] - o[i]) * ss(E, E * 0.12, Math.abs(x)); }
  }
  const s = sharp(o, { raw: { width: W, height: H, channels: 1 } }).blur(0.6);
  await s.clone().jpeg({ quality: 84 }).toFile(out('clouds-8k.jpg'));
  await s.clone().resize(4096, 2048).jpeg({ quality: 80 }).toFile(out('clouds-4k.jpg'));
  console.log('clouds');
}

async function rest() {
  await sharp(src('moon1k.jpg')).resize(512, 256).jpeg({ quality: 84 }).toFile(out('moon.jpg'));
  if (fs.existsSync(src('milky.png'))) await sharp(src('milky.png')).resize(2048, 1024).webp({ quality: 82 }).toFile(out('milky.webp'));
  else await sharp(src('mw4k.jpg')).webp({ quality: 88 }).toFile(out('milky.webp'));
  const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'd3-celestial', 'data', 'stars.8.json')));
  const a = s.features.map((f) => [f.geometry.coordinates[0], f.geometry.coordinates[1], +f.properties.mag, +f.properties.bv || 0.5])
    .filter((x) => x[2] < 7.0).sort((p, q) => p[2] - q[2]);
  const f32 = new Float32Array(a.flat());
  fs.writeFileSync(out('stars.bin'), Buffer.from(f32.buffer));
  console.log('stars', a.length, 'brightest', a[0]);
}

// WebP keeps the biggest maps at about half the size, with no difference you can see
async function small() {
  for (const [f, quality] of [['day-8k', 82], ['night-8k', 86], ['clouds-8k', 74], ['day-in', 85]]) {
    if (!fs.existsSync(out(f + '.jpg'))) continue;
    await sharp(out(f + '.jpg')).toColourspace('srgb').webp({ quality, effort: 5, smartSubsample: true }).toFile(out(f + '.webp'));
    fs.rmSync(out(f + '.jpg'));
  }
  console.log('small');
}

(async () => {
  for (const [n, f] of Object.entries({ day, night, inset, terrain, water, clouds, rest, small })) if (want(n)) { const t = Date.now(); try { await f(); } catch (e) { console.log(n, 'FAILED', e.message); } console.log('  ', n, Date.now() - t, 'ms'); }
})();
