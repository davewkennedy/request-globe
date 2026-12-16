// What a log adds up to, for the card that closes it.
import { PROBE, NEMESIS, firstAfter, turnedAway } from './traffic.js';

export const num = (n) => n.toLocaleString('en-US');
export const some = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
export const the = (n) => (/^(United|Nether|Philipp|Dominican R|Baham|Maldives|Seychelles|Central|Cayman|Comoros|Solomon|Marshall)/.test(n) ? 'the ' + n : n);
export const placeName = (c) => (c ? [c.name, c.land].filter(Boolean).join(', ') : 'Unknown place');

// the day with the most requests, or the hour in a short log
function busiest({ ev, t0, span }, utc) {
  const daily = span > 2 * 86400, zone = utc ? { timeZone: 'UTC' } : {}, d = new Date(t0), end = t0 + span * 1000;
  if (utc) d.setUTCHours(daily ? 0 : d.getUTCHours(), 0, 0, 0); else d.setHours(daily ? 0 : d.getHours(), 0, 0, 0);
  let best = 0, from = 0, to = 0;
  for (let a = +d, i = 0; a < end; a = +d) {
    if (!daily) d.setTime(a + 3600e3); else if (utc) d.setUTCDate(d.getUTCDate() + 1); else d.setDate(d.getDate() + 1);
    const j = firstAfter(ev, (+d - t0) / 1000); if (j - i > best) { best = j - i; from = a; to = +d; } i = j;
  }
  const f = new Intl.DateTimeFormat('en-US', daily ? { year: 'numeric', month: 'short', day: 'numeric', ...zone } : utc ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...zone } : { hour: 'numeric' });
  return [daily ? 'Busiest day' : 'Busiest hour', `${daily ? f.format(from) : `${f.format(from)} to ${f.format(to)}`}, with ${num(best)}`];
}

export function sumUp(day, utc) {
  const { ev, t0, real, only } = day, zone = utc ? { timeZone: 'UTC' } : {}, from = new Map();
  let tries = 0, through = 0, nem = 0, nemThrough = 0;
  for (const e of ev) {
    if (e.city && !e.city.home) { const k = (real && e.city.land) || e.city.name; from.set(k, (from.get(k) || 0) + 1); }       // real cities are too rough to count, countries aren't
    if (e.kind === NEMESIS) { nem++; if (!turnedAway(e)) nemThrough++; } else if (e.kind >= PROBE) { tries++; if (!turnedAway(e)) through++; }
  }
  const back = (n) => (n ? `${num(n)} got a page back` : 'all turned away'), when = (e, f) => f.format(t0 + e.t * 1000), first = ev[0], last = ev[ev.length - 1];
  const bad = []; if (tries) bad.push(['Probes and attacks', `${some(tries, 'try', 'tries')}, ${back(through)}`]); if (nem) bad.push(['NemesIIS', `${some(nem, 'try', 'tries')}, ${back(nemThrough)}`]);
  if (only) {
    const f = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: utc ? 'h23' : undefined, ...zone });
    return { title: "That's all from this visitor", sub: only.ip, rows: [['From', placeName(only.city)], ['Requests', `${num(ev.length)}, in ${some(only.visits.length, 'visit', 'visits')}`], ...(first ? [['First seen', when(first, f)], ['Last seen', when(last, f)]] : []), ...bad] };
  }
  const f = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', ...zone }), a = first && when(first, f), b = last && when(last, f);
  const top = [...from].sort((x, y) => y[1] - x[1])[0], one = from.size === 1;
  return { title: real ? "That's the end of the log" : "That's the whole day", sub: real ? (a === b ? a : `${a} to ${b}`) : 'All of it made up',
    rows: [['Requests', num(ev.length)], ...(top ? [['From', one ? top[0] : `${num(from.size)} ${real ? 'countries' : 'cities'}, the most from ${the(top[0])}`]] : []), ...(day.span > 3 * 3600 ? [busiest(day, utc)] : []), ...bad] };
}
