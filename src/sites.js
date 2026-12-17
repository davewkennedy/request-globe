// Which site a log belongs to. Its lines rarely say, but every site logs to a
// folder of its own, or on Apache and Nginx often to a file of its own. IIS
// calls those folders W3SVC1 and so on, so the folder above is the better
// name, as long as it holds only the one.
const IIS = /^w3svc\d+$/i, DULL = /^(logs?|logfiles)$/i;

// "example.com" from example.com-access.log.2.gz, and nothing from access.log
export function siteOfFile(name) {
  const n = name.replace(/(\.(gz|log|txt|old|\d{1,3}))+$/i, '').replace(/[-_.]?\d{6,8}$/, '').replace(/(\.(log|txt))+$/i, '');
  const m = /^(.+?)[-_.]+(?:ssl[-_.]*)?access(?:[-_.]*log)?$/i.exec(n);
  return m && !/^(ssl|other_vhosts)$/i.test(m[1]) ? m[1] : '';
}

// list: [{ name, dirs }], the folders from the top down. Gives each a name,
// or an empty one when there's nothing to go by.
export function nameSites(list) {
  const own = list.map((l) => siteOfFile(l.name));
  const path = list.map(({ dirs }) => { const i = dirs.findIndex((d) => IIS.test(d)); return i < 0 ? dirs : dirs.slice(0, i + 1); });
  const kinds = new Map(); path.forEach((p, i) => { if (!own[i]) kinds.set(p.join('/'), p); });
  const all = [...kinds.values()]; let same = 0;                       // how many folders they all share
  if (all.length > 1) while (all.every((p) => p.length > same && p[same] === all[0][same])) same++;
  const long = (p) => p.slice(same).join('/') || p[p.length - 1] || '';
  const short = (p) => {
    const r = p.slice(same); if (r.length > 1 && IIS.test(r[r.length - 1])) r.pop();
    while (r.length > 1 && DULL.test(r[r.length - 1])) r.pop();
    return r.join('/') || long(p);
  };
  const n = new Map(); for (const p of all) n.set(short(p), (n.get(short(p)) || 0) + 1);
  return list.map((l, i) => own[i] || (n.get(short(path[i])) > 1 ? long(path[i]) : short(path[i])));
}
