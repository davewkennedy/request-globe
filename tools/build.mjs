// node tools/build.mjs            -> dist/ (a folder, for the little server)
// node tools/build.mjs --single   -> also one-file copies you can double-click
// node tools/build.mjs --web --about=<link> [--head=<file>]
//    -> dist-web/ for a website: plays the made-up day only, with no way to
//       open a log. "About" goes to <link>, and <file> is added to <head>.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const web = process.argv.includes('--web'), arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || '').slice(n.length + 3);
const DIST = web ? 'dist-web' : 'dist';
fs.mkdirSync(at(DIST), { recursive: true });

// a few letters that change whenever a picture does
const STAMPS = Object.fromEntries(fs.readdirSync(at('assets')).map((f) => [f, createHash('sha256').update(fs.readFileSync(at('assets', f))).digest('hex').slice(0, 8)]));

const js = (await build({
  entryPoints: [at('src/main.js')], bundle: true, minify: true, format: 'iife', target: 'es2021',
  write: false, legalComments: 'none', define: { WEB: String(web), STAMPS: JSON.stringify(STAMPS) },
  banner: { js: '/* three.js, MIT license, (c) 2010-2026 three.js authors. See NOTICES.txt */' },
})).outputFiles[0].text;

const font = (pkg, w) => fs.readFileSync(at(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${w}-normal.woff2`)).toString('base64');
const face = (fam, pkg, w) => `@font-face{font-family:"${fam}";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${font(pkg, w)}) format("woff2")}`;
const css = [face('B612', 'b612', 400), face('B612', 'b612', 700), face('Plex Mono', 'ibm-plex-mono', 400)].join('\n') + '\n' + fs.readFileSync(at('src/style.css'), 'utf8');
// On a website the script itself can fail to arrive, so this tiny loader asks again
const LOADER = `(function(){var n=0;function go(){var s=document.createElement('script');s.src='globe.js'+(n?'?'+n:'');s.onerror=function(){s.remove();if(++n<6)setTimeout(go,400*n);else document.getElementById('loadmsg').textContent="Couldn't download everything. Check your connection, then reload the page."};document.body.appendChild(s)}go()})()`;
// the same rule the little server sends: load nothing from anywhere else
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'sha256-${createHash('sha256').update(LOADER).digest('base64')}'; img-src 'self' data: blob:; font-src data:; style-src 'self' 'unsafe-inline'">`;
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const html = fs.readFileSync(at('src/index.html'), 'utf8').replace('/*CSS*/', () => css)
  .replace('/*ABOUT*/', () => attr(arg('about') || '#'))
  .replace('<!--HEAD-->', () => [web ? POLICY : '', arg('head') ? fs.readFileSync(arg('head'), 'utf8').trim() : ''].filter(Boolean).join('\n'));
const put = (s) => html.replace('<!--JS-->', () => s);

fs.writeFileSync(at(DIST, 'globe.js'), js);
fs.writeFileSync(at(DIST, 'index.html'), put(web ? `<script>${LOADER}</script>` : '<script src="globe.js"></script>'));
fs.copyFileSync(at('NOTICES.txt'), at(DIST, 'NOTICES.txt'));
fs.rmSync(at(DIST, 'assets'), { recursive: true, force: true });
fs.cpSync(at('assets'), at(DIST, 'assets'), { recursive: true });

if (process.argv.includes('--single')) {
  const mime = { '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream' };
  const sets = {
    'request-globe.html': ['day-8k.webp', 'night-8k.webp', 'clouds-8k.webp', 'normal-4k.jpg', 'water-4k.jpg', 'day-in.webp', 'night-in.jpg', 'moon.jpg', 'milky.webp', 'stars.bin'],
    'request-globe-phone.html': ['day-4k.webp', 'night-4k.jpg', 'clouds-4k.jpg', 'normal-2k.jpg', 'water-2k.jpg', 'day-in-s.webp', 'night-in-s.jpg', 'moon.jpg', 'milky.webp', 'stars.bin'],
  };
  for (const [name, files] of Object.entries(sets)) {
    const pack = Object.fromEntries(files.map((f) => [f, `data:${mime[path.extname(f)]};base64,` + fs.readFileSync(at('assets', f)).toString('base64')]));
    const tier = name.includes('phone') ? 'low' : 'high';
    fs.writeFileSync(at(DIST, name), put(`<script>window.GLOBE_PACK=${JSON.stringify(pack)};window.GLOBE_TIER=${JSON.stringify(tier)}</script>\n<script>${js.replace(/<\/script/g, '<\\/script')}</script>`));
    console.log(name, (fs.statSync(at(DIST, name)).size / 1e6).toFixed(1) + ' MB');
  }
}
console.log(`built ${DIST}:`, (js.length / 1e3).toFixed(0) + ' kB of code');
