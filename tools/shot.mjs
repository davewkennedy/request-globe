// Takes screenshots on the real graphics card, stepping time by hand.
// Needs Chrome, and the globe running (node tools/serve.mjs).
// node tools/shot.mjs <out folder> '<json list of shots>' [port]
//      (or @file.json for the list)
// shot: { name, w, h, dpr, q: 'query', steps, dt, js, after }
// Set ANGLE=gl to draw with another graphics driver and compare.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const [out, list, port = '8260'] = process.argv.slice(2);
const shots = JSON.parse(list.startsWith('@') ? fs.readFileSync(list.slice(1), 'utf8') : list);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  channel: 'chrome', headless: true,
  args: [...(process.env.ANGLE || process.platform === 'win32' ? [`--use-angle=${process.env.ANGLE || 'd3d11'}`] : []), '--ignore-gpu-blocklist', '--enable-gpu', '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb'],
});
for (const s of shots) {
  const page = await browser.newPage(); await page.setBypassCSP(true);
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') console.log(`[${s.name}]`, m.text().slice(0, 900)); });
  page.on('pageerror', (e) => console.log(`[${s.name}] PAGE ERROR`, String(e.stack || e).slice(0, 900)));
  await page.setViewport({ width: s.w || 1600, height: s.h || 900, deviceScaleFactor: s.dpr || 1, isMobile: !!s.phone, hasTouch: !!s.phone });
  await page.goto(`http://127.0.0.1:${port}/?manual&dpr=${s.dpr || 1}&${s.q || ''}`, { waitUntil: 'load' });
  try { await page.waitForFunction('document.body.dataset.ready==="1"', { timeout: 60000 }); }
  catch { console.log(s.name, 'never got ready:', await page.evaluate(() => document.getElementById('loadmsg').textContent)); await page.close(); continue; }
  const info = await page.evaluate(async (s) => {
    const g = window.globe;
    if (s.js) await (0, eval)(`(async (g) => { ${s.js} })`)(g);
    const n = s.steps ?? 150, dt = s.dt || 1 / 30;
    for (let i = 0; i < n; i++) { g.frame(dt); if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0)); }
    if (s.after) { await (0, eval)(`(async (g) => { ${s.after} })`)(g); g.frame(1e-4); }
    const gl = g.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL), alive: g.arcs.alive(g.S.now), t: (g.S.t / 3600).toFixed(2), expo: g.S.exposure.toFixed(2) };
  }, s);
  await new Promise((r) => setTimeout(r, 1300));
  await page.screenshot({ path: path.join(out, s.name + '.png') });
  console.log(s.name, JSON.stringify(info));
  await page.close();
}
await browser.close();
