// A made-up day of traffic to one small web server. Nothing in here comes
// from a real log. Every address is from the ranges set aside for examples
// (192.0.2.x, 198.51.100.x, 203.0.113.x and 2001:db8::), so none of them
// belongs to anyone.
import { rng, clamp } from './geo.js';

export const DAY0 = Date.UTC(2026, 11, 21, 0, 0, 0);
export const DAY = 86400;

// A spot in the Mojave Desert, picked because nobody's server is there.
export const SERVER = { name: 'The server', lat: 34.9, lon: -116.6 };

// name, lat, lon, how many visitors, 1 = big hosting hub
const C = `Los Angeles,34.05,-118.24,9,1|San Diego,32.72,-117.16,4,0|San Francisco,37.77,-122.42,7,0|San Jose,37.34,-121.89,3,1|Seattle,47.61,-122.33,5,1|Portland,45.52,-122.68,2,1|Las Vegas,36.17,-115.14,2,0|Phoenix,33.45,-112.07,3,1|Denver,39.74,-104.99,4,0|Salt Lake City,40.76,-111.89,2,0|Dallas,32.78,-96.80,5,1|Houston,29.76,-95.37,4,0|Austin,30.27,-97.74,4,0|Chicago,41.88,-87.63,7,1|Minneapolis,44.98,-93.27,2,0|Detroit,42.33,-83.05,2,0|Atlanta,33.75,-84.39,4,1|Miami,25.76,-80.19,4,1|Ashburn,39.04,-77.49,3,1|New York,40.71,-74.01,10,1|Boston,42.36,-71.06,4,0|Toronto,43.65,-79.38,5,1|Montreal,45.50,-73.57,3,1|Vancouver,49.28,-123.12,3,0|Calgary,51.05,-114.07,1,0|Anchorage,61.22,-149.90,1,0|Honolulu,21.31,-157.86,1,0|Mexico City,19.43,-99.13,6,0|Guadalajara,20.67,-103.35,2,0|Guatemala City,14.63,-90.51,1,0|San Juan,18.47,-66.11,1,0|Panama City,8.98,-79.52,1,0|Bogota,4.71,-74.07,3,0|Lima,-12.05,-77.04,3,0|Quito,-0.18,-78.47,1,0|Santiago,-33.45,-70.67,3,1|Buenos Aires,-34.60,-58.38,4,0|Sao Paulo,-23.55,-46.63,7,1|Rio de Janeiro,-22.91,-43.17,3,0|Fortaleza,-3.73,-38.53,1,0|Caracas,10.48,-66.90,1,0|London,51.51,-0.13,9,1|Manchester,53.48,-2.24,2,0|Dublin,53.35,-6.26,2,1|Reykjavik,64.15,-21.94,1,0|Paris,48.86,2.35,6,1|Marseille,43.30,5.37,1,1|Madrid,40.42,-3.70,4,1|Barcelona,41.39,2.17,2,0|Lisbon,38.72,-9.14,2,0|Amsterdam,52.37,4.90,4,1|Brussels,50.85,4.35,2,0|Frankfurt,50.11,8.68,5,1|Berlin,52.52,13.41,4,0|Munich,48.14,11.58,2,0|Nuremberg,49.45,11.08,1,1|Zurich,47.38,8.54,2,1|Vienna,48.21,16.37,2,0|Prague,50.08,14.44,2,0|Warsaw,52.23,21.01,3,1|Budapest,47.50,19.04,1,0|Rome,41.90,12.50,3,0|Milan,45.46,9.19,3,1|Athens,37.98,23.73,2,0|Bucharest,44.43,26.10,2,1|Sofia,42.70,23.32,1,1|Belgrade,44.79,20.45,1,0|Kyiv,50.45,30.52,2,0|Stockholm,59.33,18.07,2,1|Oslo,59.91,10.75,2,0|Copenhagen,55.68,12.57,2,0|Helsinki,60.17,24.94,2,1|Riga,56.95,24.11,1,0|Vilnius,54.69,25.28,1,1|Istanbul,41.01,28.98,4,0|Ankara,39.93,32.86,1,0|Tel Aviv,32.09,34.78,2,0|Cairo,30.04,31.24,4,0|Casablanca,33.57,-7.59,1,0|Algiers,36.75,3.06,1,0|Tunis,36.81,10.18,1,0|Lagos,6.52,3.38,4,0|Accra,5.60,-0.19,1,0|Dakar,14.72,-17.47,1,0|Nairobi,-1.29,36.82,2,0|Addis Ababa,9.03,38.74,1,0|Kinshasa,-4.44,15.27,1,0|Johannesburg,-26.20,28.05,3,1|Cape Town,-33.92,18.42,2,0|Dubai,25.20,55.27,3,1|Riyadh,24.71,46.68,2,0|Doha,25.29,51.53,1,0|Baghdad,33.31,44.37,1,0|Almaty,43.24,76.89,1,0|Tashkent,41.30,69.24,1,0|Karachi,24.86,67.01,3,0|Lahore,31.55,74.34,2,0|Delhi,28.61,77.21,7,0|Mumbai,19.08,72.88,7,1|Bengaluru,12.97,77.59,6,1|Chennai,13.08,80.27,3,1|Hyderabad,17.39,78.49,3,0|Kolkata,22.57,88.36,2,0|Colombo,6.93,79.85,1,0|Dhaka,23.81,90.41,2,0|Kathmandu,27.72,85.32,1,0|Yangon,16.87,96.20,1,0|Bangkok,13.76,100.50,4,0|Hanoi,21.03,105.85,2,0|Ho Chi Minh City,10.82,106.63,3,0|Kuala Lumpur,3.14,101.69,2,0|Singapore,1.35,103.82,4,1|Jakarta,-6.21,106.85,5,0|Surabaya,-7.26,112.75,1,0|Manila,14.60,120.98,4,0|Cebu,10.32,123.89,1,0|Hong Kong,22.32,114.17,4,1|Taipei,25.03,121.57,3,1|Seoul,37.57,126.98,5,1|Busan,35.18,129.08,1,0|Tokyo,35.68,139.69,8,1|Osaka,34.69,135.50,4,1|Sapporo,43.06,141.35,1,0|Fukuoka,33.59,130.40,1,0|Ulaanbaatar,47.89,106.91,1,0|Perth,-31.95,115.86,1,0|Darwin,-12.46,130.84,1,0|Adelaide,-34.93,138.60,1,0|Melbourne,-37.81,144.96,3,0|Sydney,-33.87,151.21,4,1|Brisbane,-27.47,153.03,2,0|Auckland,-36.85,174.76,2,0|Wellington,-41.29,174.78,1,0|Suva,-18.12,178.45,1,0|Port Moresby,-9.44,147.18,1,0|Noumea,-22.26,166.45,1,0`;
export const CITIES = C.split('|').map((s) => {
  const [name, lat, lon, w, hub] = s.split(',');
  return { name, lat: +lat, lon: +lon, w: +w, hub: hub === '1' };
});

// Sorted by what the visitor was after, not by what the server answered.
// Only the ordinary ones are split by the answer: served, sent on, missed.
// The colors were picked to stay apart for color-blind eyes as well.
// Ordinary kinds come first: anything from PROBE on is someone up to no good.
export const OK = 0, REDIRECT = 1, GONE = 2, PROBE = 3, ATTACK = 4, NEMESIS = 5;
export const KINDS = [
  { key: 'ok', label: 'Served', color: [0.10, 0.56, 1.0], css: '#3cb4ff', tip: 'Ordinary requests that got what they asked for (2xx)' },
  { key: 'redirect', label: 'Redirects', color: [0.22, 0.80, 0.40], css: '#8cf5b4', tip: 'Ordinary requests answered with a 3xx: sent on to another address, or told nothing had changed. One sent on bounces back: a short hop if the visitor followed, all the way home if not. What they asked for next flies in its own color once the bounce is back' },
  { key: 'gone', label: 'Not found', color: [0.66, 0.70, 0.78], css: '#e4e7ec', tip: 'Ordinary requests that missed: an old link, a missing picture' },
  { key: 'probe', label: 'Probe', color: [1.0, 0.42, 0.03], css: '#ffb02e', tip: 'Looking for passwords, logins or weak spots, whatever the server answered' },
  { key: 'attack', label: 'Attack', color: [1.0, 0.045, 0.13], css: '#ff3b50', tip: 'Trying to use a known hole, or looking for a back door' },
  { key: 'nemesis', label: 'NemesIIS', color: [0.36, 0.09, 1.0], css: '#9a5cff', tip: 'Suspected NemesIIS, which goes after Windows web servers' },
];

// method, path, kind, what it was after
const PAGES = [
  ['GET', '/', 5], ['GET', '/about/', 2], ['GET', '/blog/', 3], ['GET', '/blog/winter-garden/', 3],
  ['GET', '/blog/night-sky-from-the-desert/', 3], ['GET', '/photos/', 3], ['GET', '/photos/joshua-trees/', 2],
  ['GET', '/projects/', 3], ['GET', '/projects/weather-station/', 2], ['GET', '/contact/', 1],
].map(([m, p, w]) => ({ m, p, w, why: 'Someone reading the site.' }));
const PARTS = ['/css/site.css', '/js/site.js', '/img/header.webp', '/img/desert-small.webp', '/fonts/body.woff2', '/favicon.ico']
  .map((p) => ({ m: 'GET', p, why: 'Part of a page someone opened: the browser fetches these on its own.' }));
const BOTS = ['/robots.txt', '/sitemap.xml', '/', '/blog/', '/photos/', '/feed.xml', '/projects/']
  .map((p) => ({ m: 'GET', p, why: 'A search engine keeping its copy of the site up to date.' }));
const OLD = ['/home.html', '/gallery.html', '/links.html', '/blog.php?id=12', '/images/old-logo.gif']
  .map((p) => ({ m: 'GET', p, why: 'An old link to a page that is no longer there.' }));
const KNOCK = { m: 'GET', p: '/', why: 'A scanner, starting at the home page by its plain http:// address.' };
const SECRETS = [
  ['/.env', 'Looking for a settings file that often holds passwords and keys.'],
  ['/.env.production', 'Looking for the live copy of a settings file full of passwords.'],
  ['/.env.bak', 'Looking for a forgotten backup of a settings file.'],
  ['/.git/config', "Looking for a copy of the site's source code left in the open."],
  ['/.aws/credentials', 'Looking for cloud account keys.'],
  ['/config.json', 'Looking for settings that might hold a password.'],
  ['/backup.zip', 'Looking for a backup of the whole site.'],
  ['/db.sql', 'Looking for a copy of the database.'],
  ['/id_rsa', 'Looking for a private key that opens other servers.'],
  ['/.vscode/sftp.json', 'Looking for the upload password an editor saved.'],
  ['/docker-compose.yml', 'Looking for passwords in a setup file.'],
].map(([p, why]) => ({ m: 'GET', p, why }));
const WORDPRESS = [
  ['POST', '/wp-login.php', "Guessing WordPress passwords. This server doesn't run WordPress."],
  ['POST', '/wp-login.php', "Guessing WordPress passwords. This server doesn't run WordPress."],
  ['POST', '/xmlrpc.php', 'Trying many WordPress passwords in one request.'],
  ['GET', '/wp-admin/', 'Checking for a WordPress control panel.'],
  ['GET', '/wp-json/wp/v2/users', 'Asking WordPress to list its user names.'],
  ['GET', '/wp-admin/setup-config.php', 'Looking for a WordPress setup nobody finished.'],
].map(([m, p, why]) => ({ m, p, why }));
const HOLES = [
  ['POST', '/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php', 'A PHP testing tool that runs whatever it is sent, if it was left on the server.', 'CVE-2017-9841'],
  ['GET', '/wp-content/debug.log', 'A WordPress caching add-on that leaked login cookies into this file.', 'CVE-2024-44000'],
  ['POST', '/_layouts/15/ToolPane.aspx?DisplayMode=Edit', 'A SharePoint hole known as ToolShell.', 'CVE-2025-53770'],
  ['GET', '/cgi-bin/luci/;stok=/locale', 'A hole in some home routers. Botnets still try it everywhere.', 'CVE-2023-1389'],
  ['GET', '/actuator/gateway/routes', 'A hole in a Java web gateway.', 'CVE-2022-22947'],
  ['GET', '/autodiscover/autodiscover.json', 'A hole in Exchange mail servers known as ProxyShell.', 'CVE-2021-34473'],
  ['GET', '/cgi-bin/.%2e/.%2e/.%2e/etc/passwd', 'A hole in one old version of the Apache web server.', 'CVE-2021-41773'],
].map(([m, p, why, cve]) => ({ m, p, why, cve }));
const SHELLS = ['/shell.php', '/alfa.php', '/wso.php', '/up.php', '/cmd.aspx', '/uploads/x.aspx', '/images/1.php', '/about.php7', '/wp-content/plugins/hello/shell.php', '/admin/fm.php']
  .map((p) => ({ m: p.length % 3 ? 'GET' : 'POST', p, why: 'Checking whether someone else already left a back door here.' }));

const CODE = 'Looks like NemesIIS. It hides program code in the address and tries to make a Windows web server run it.';
const NEMESIIS = [['/(X(A))/…aspnet_webadmin…x86…', CODE], ['/(X(A))/…aspnet_webadmin…amd64…', CODE], ['/nms_probe_104233.aspx', 'Looks like NemesIIS knocking first, to see how the server answers.'], ['/(X(A))/…aspnet_webadmin…arm64…', CODE]]
  .map(([p, why]) => ({ m: 'GET', p, why, cve: 'CVE-2026-142748' }));

const PEOPLE_UA = ['Chrome on Windows', 'Safari on iPhone', 'Chrome on Android', 'Safari on Mac', 'Firefox on Linux', 'Edge on Windows', 'Firefox on Windows'];
const TOOL_UA = ['python-requests/2.32', 'Go-http-client/1.1', 'curl/8.9', 'zgrab/0.x', 'No name given', 'Says it is Chrome, but acts like a script'];

// The day's events, in UTC hours. It's 4 pm the day before in California
// when the clock starts.
export const WAVES = [
  { id: 'secrets', name: 'Secrets sweep', at: 2.55, len: 0.75, n: 1050, set: SECRETS, kind: PROBE, hubs: 5, actors: 9, tag: 'A handful of machines try every file that might hold a password.' },
  { id: 'login', name: 'Password guessing', at: 5.7, len: 1.5, n: 1900, set: WORDPRESS, kind: PROBE, hubs: 0, actors: 90, tag: 'Hijacked home machines take turns guessing WordPress logins.' },
  { id: 'storm', name: 'Back door storm', at: 10.3, len: 1.0, n: 3600, set: SHELLS.concat(HOLES), kind: ATTACK, hubs: 40, actors: 130, tag: 'A botnet tries every known hole at once, from all over the world.' },
  { id: 'holes', name: 'Known holes', at: 15.0, len: 0.6, n: 900, set: HOLES, kind: ATTACK, hubs: 7, actors: 12, tag: 'One scanner works through a list of famous security holes.' },
  { id: 'nemesis', name: 'NemesIIS', at: 18.7, len: 0.6, n: 460, set: NEMESIIS, kind: NEMESIS, hubs: 6, actors: 8, tag: 'A handful of machines try to make a Windows web server run their code.' },
  { id: 'last', name: 'Second storm', at: 22.6, len: 1.1, n: 2700, set: SECRETS.concat(SHELLS, WORDPRESS, HOLES), kind: ATTACK, hubs: 30, actors: 110, again: 'storm', tag: 'The botnet comes back at sunset for another try.' },
];

export function makeDay(seed = 20261221) {
  const r = rng(seed);
  const pick = (a) => a[(r() * a.length) | 0];
  const weighted = (a, w) => { let s = 0; for (const x of a) s += w(x); let k = r() * s; for (const x of a) { k -= w(x); if (k <= 0) return x; } return a[a.length - 1]; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2831853 * r());
  // Each visitor gets an address nobody else has. There are only 762 of the
  // short kind to give out, so many people have a long one.
  const short = ['192.0.2.', '198.51.100.', '203.0.113.'].flatMap((net) => Array.from({ length: 254 }, (_, i) => net + (i + 1)));
  const ip = (long = 0.1) => (r() < long || !short.length ? `2001:db8:${((r() * 65535) | 0).toString(16)}:${((r() * 4095) | 0).toString(16)}::${((r() * 255) | 0 || 1).toString(16)}` : short.splice((r() * short.length) | 0, 1)[0]);
  const ev = [];
  // Someone who has left asks for nothing more. Their dice still roll, so
  // the rest of the day comes out the same.
  let gone = false;
  const add = (t, city, q, kind, status, who, ua, wave = null) => {
    if (t >= 0 && t < DAY) { const seed = r(); if (!gone) ev.push({ t, city, q, kind, status, ip: who, ua, wave, seed }); return true; }
    return false;
  };
  // A redirect, and a moment later the request it sent them on to. Some
  // never ask for that one: a link checker, a preview, someone who gave up.
  // False for those. Some are sent on twice (http://www. to https://www.
  // to https://) and bounce twice. This adds no random draw, so the rest of
  // the day comes out the same as before.
  const sentOn = (t, city, q, who, ua) => {
    if (!add(t, city, q, REDIRECT, 301, who, ua) || gone) return true;
    const e = ev[ev.length - 1];
    if (e.seed < 0.15) return false;
    let at = t + 0.4;
    if (e.seed < 0.27 && t + 0.3 < DAY) { ev.push({ ...e, t: t + 0.3, seed: (e.seed + 0.25) % 1 }); at = t + 0.6; }
    if (at < DAY) ev.push({ ...e, t: at, kind: OK, status: 200, seed: (e.seed + 0.5) % 1 });
    return true;
  };
  const hourHere = (t, lon) => ((t / 3600 + lon / 15) % 24 + 24) % 24;
  const awake = (h) => 0.08 + 0.92 * Math.pow(0.5 - 0.5 * Math.cos(((h - 4) / 24) * 6.2831853), 1.4);

  // people: they open a page, the browser fetches its parts, they read on
  for (let i = 0; i < 760; i++) {
    const city = weighted(CITIES, (c) => c.w);
    let t; do { t = r() * DAY; } while (r() > awake(hourHere(t, city.lon)));
    const who = ip(0.65), ua = pick(PEOPLE_UA), pages = 1 + ((r() * r() * 5) | 0);
    for (let p = 0; p < pages; p++) {
      if (r() < 0.04) add(t, city, pick(OLD), GONE, 404, who, ua);
      else {
        // some come by an old address (http://, or www.) and are sent on,
        // and a few of those go no further
        const page = weighted(PAGES, (x) => x.w);
        if (r() < 0.12) { if (!sentOn(t, city, page, who, ua)) gone = true; } else add(t, city, page, OK, 200, who, ua);
      }
      if (p === 0) {
        const k = 2 + ((r() * 4) | 0);
        for (let j = 0; j < k; j++) {
          // now and then the browser already has a part, and nothing changed (304)
          const at = t + 1 + r() * 5, part = PARTS[(j + ((r() * 2) | 0)) % PARTS.length], same = r() < 0.04;
          add(at, city, part, same ? REDIRECT : OK, same ? 304 : 200, who, ua);
        }
      }
      t += 25 + r() * r() * 400;
    }
    gone = false;
  }
  // search engines: slow, steady, polite
  for (const name of ['Ashburn', 'Dublin', 'San Jose', 'Helsinki']) {
    const city = CITIES.find((c) => c.name === name), who = ip();
    for (let t = r() * 700; t < DAY; t += 260 + r() * 900) {
      // old links and the http:// address get sent on, and a crawler follows
      const q = pick(BOTS), x = r(), ua = 'A search engine crawler';
      if (x < 0.2) sentOn(t, city, q, who, ua); else add(t, city, q, x < 0.23 ? REDIRECT : OK, x < 0.23 ? 304 : 200, who, ua);
    }
  }
  // the background hiss every public server hears, from scanners that keep coming back
  const scanners = Array.from({ length: 220 }, () => ({ city: r() < 0.6 ? pick(CITIES.filter((c) => c.hub)) : weighted(CITIES, (c) => c.w), who: ip(), ua: pick(TOOL_UA) }));
  for (let i = 0; i < 640; i++) {
    const { city, who, ua } = pick(scanners), t = r() * DAY, hole = r() < 0.25;
    const q = hole ? pick(HOLES) : pick(r() < 0.6 ? SECRETS : WORDPRESS), n = 1 + ((r() * 3) | 0), first = ev.length;
    for (let j = 0; j < n; j++) add(t + j * (2 + r() * 4), city, j ? pick(hole ? HOLES : SECRETS) : q, hole ? ATTACK : PROBE, 404, who, ua);
    // Some knock at the plain http:// address first and are sent on to the
    // secure one: the same knock twice. Others start at the home page, are
    // sent on, and go on down their list instead. No random draw here either.
    const e = ev[first];
    if (e && e.t >= 0.4) {
      if (e.seed < 0.25) ev.push({ ...e, t: e.t - 0.4, kind: REDIRECT, status: 301, seed: (e.seed + 0.5) % 1 });
      else if (e.seed < 0.35) ev.push({ ...e, t: e.t - 0.4, q: KNOCK, kind: REDIRECT, status: 301, seed: (e.seed + 0.5) % 1 });
    }
  }
  // the waves
  const crews = {};
  for (const w of WAVES) {
    const pool = w.hubs ? CITIES.filter((c) => c.hub) : CITIES;
    const cities = []; const bag = pool.slice();
    for (let i = 0; i < (w.hubs || 70) && bag.length; i++) cities.push(bag.splice((r() * bag.length) | 0, 1)[0]);
    if (w.hubs >= 30) for (let i = 0; i < 45; i++) cities.push(pick(CITIES));
    const back = w.again ? crews[w.again].slice(0, 80) : [];          // the same machines as before
    const actors = crews[w.id] = Array.from({ length: w.actors }, (_, i) => ({ ...(back[i] || { city: pick(cities), who: ip(), ua: pick(TOOL_UA) }), i: (r() * 50) | 0 }));
    for (let i = 0; i < w.n; i++) {
      // ramps up fast, pulses, then trails off
      let x; do { x = r(); } while (r() > Math.min(1, x * 7) * Math.pow(1 - x, 0.8) * 1.15 * (0.55 + 0.45 * Math.sin(x * 31) ** 2));
      const a = pick(actors);
      const t = (w.at + w.len * x) * 3600 + gauss() * 4;
      add(t, a.city, w.set[a.i++ % w.set.length], w.kind, 404, a.who, a.ua, w);
    }
  }
  // and the one thing the scanners are always welcome to read
  for (const w of WAVES) add(w.at * 3600 + 40, pick(CITIES.filter((c) => c.hub)), { m: 'GET', p: '/robots.txt', why: 'The scanner asked for the one file that is meant for robots, and got it.' }, OK, 200, ip(), pick(TOOL_UA), w);

  ev.sort((a, b) => a.t - b.t);
  markFollows(ev);
  return buildDay(ev, { t0: DAY0, span: DAY, real: false, label: 'A made-up day at one small web server',
    waves: WAVES.map((w) => ({ name: w.name, tag: w.tag, from: w.at * 3600 - 20, to: (w.at + w.len) * 3600, n: w.n, kind: w.kind, only: w.kind === NEMESIS ? NEMESIS : 0 })) });
}

// Did it stop at the shield? A redirect (often just "use https") gives a
// scanner nothing, so that counts as stopped too.
export const turnedAway = (e) => e.status >= (e.kind >= PROBE ? 300 : 400);

// A redirect that sent the visitor on bounces off the server (a 304 only
// says nothing has changed, so it doesn't). Did they follow it? A browser
// asks for the new address at once, and many robots never do. The next
// request from the same address and the same browser name, within ten
// seconds, says what happened:
// - anything ordinary (a page served, a page that isn't there, another
//   redirect): they followed. That request is still itself, and counts as
//   its own kind; e.sentBy is the redirect that sent them there, and on the
//   globe it sets off once the bounce is back. A redirect that sends them
//   on again bounces again.
// - a probe or an attack for the same thing: the same knock, sent on to
//   the secure address first. Followed: the second knock flies as the
//   probe or attack it is.
// - a probe or an attack for something else: a scanner moving on down its
//   list. Not followed.
// - nothing, or only later: not followed.
// ev is sorted by t. A live log is gone over again as lines come in.
export const bounces = (e) => e.kind === REDIRECT && e.status >= 300 && e.status !== 304;
export function markFollows(ev) {
  const waiting = new Map();
  for (const e of ev) {
    e.sentBy = undefined;
    const who = e.ip + '\n' + e.ua, w = waiting.get(who);
    if (w) {
      waiting.delete(who);
      if (e.t - w.t > 10 || (e.kind >= PROBE && e.q.p !== w.q.p)) w.followed = false;
      else { w.followed = true; e.sentBy = w; }
    }
    if (bounces(e)) { e.followed = false; waiting.set(who, e); }
  }
}

// The shape everything else works from, for made-up and real logs alike.
// ev is sorted by t, in seconds after t0.
export function buildDay(ev, about) {
  const K = KINDS.length, before = new Uint32Array((ev.length + 1) * K);      // running totals, so seeking is instant
  for (let i = 0, o = 0; i < ev.length; i++, o += K) { for (let k = 0; k < K; k++) before[o + K + k] = before[o + k]; before[o + K + ev[i].kind]++; }
  return { ...about, ev, before };
}

export function firstAfter(ev, t) {
  let a = 0, b = ev.length;
  while (a < b) { const m = (a + b) >> 1; if (ev[m].t < t) a = m + 1; else b = m; }
  return a;
}
export const totalsAt = (day, i) => KINDS.map((_, k) => day.before[clamp(i, 0, day.ev.length) * KINDS.length + k]);
