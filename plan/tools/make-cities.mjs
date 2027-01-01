// Makes data/cities.txt, the list of cities that Plan searches on the device: every city, and every town of 10,000 people or more, in
// the world. Made from Overture Maps divisions (OpenStreetMap and others), under ODbL 1.0. Run again now and then: node tools/make-cities.mjs
import fs from 'node:fs'; import { files, openFile, read, wkb, pool, RELEASE } from './parquet.mjs'; import { fold } from '../src/city/cities.js';
const K = 'names.common.key_value.key', V = 'names.common.key_value.value', all = [], regions = new Map(), latin = (s) => !!s && /^[\p{Script=Latin}\p{P}\p{S}\p{N}\p{Z}\p{M}]+$/u.test(s);
const f = await openFile((await files('divisions', 'division'))[0]);
await pool(f.groups, 12, async (g) => {
  const r = await read(f, g, ['subtype', 'class', 'country', 'region', 'names.primary', K, V, 'population', 'geometry']);
  for (let i = 0; i < g.rows; i++) {
    const s = r.subtype[i], pop = r.population[i] || 0, names = Object.fromEntries((r[K][i] || []).map((k, j) => [k, r[V][i][j]])), own = r['names.primary'][i], name = latin(names.en) ? names.en : latin(own) ? own : Object.values(names).find(latin) || own;
    if (s === 'region' && r.region[i]) { regions.set(r.region[i], name); continue; } if (s !== 'locality' || !name || !(pop >= 10000 || (/city/.test(r.class[i] || '') && (pop >= 1000 || !pop)))) continue;
    const alt = [], add = (q) => { if (q && fold(q) !== fold(name) && !alt.some((a) => fold(a) === fold(q))) alt.push(q); }; add(own); if (pop >= 2e5) for (const l of ['fr', 'de', 'es', 'it', 'pt', 'nl', 'pl']) if (latin(names[l])) add(names[l]);
    const [lon, lat] = wkb(r.geometry[i]).c; all.push([name, alt.slice(0, 5).join('|'), r.country[i] || '', r.region[i] || '', lat.toFixed(3), lon.toFixed(3), pop]);
  }
});
all.sort((a, b) => b[6] - a[6] || (a[0] < b[0] ? -1 : 1)); const used = [...new Set(all.map((a) => a[3]).filter((c) => regions.has(c)))].sort(), at = new Map(used.map((c, i) => [c, i]));
fs.writeFileSync(new URL('../data/cities.txt', import.meta.url), [`# Cities and towns, © OpenStreetMap contributors, Overture Maps Foundation, release ${RELEASE}. Open Database License 1.0. Regions first, then: name, other names, country, region, latitude, longitude, hundreds of people`, used.map((c) => regions.get(c).replace(/[\t\n|]/g, ' ')).join('|'), ...all.map((a) => [a[0].replace(/[\t\n]/g, ' '), a[1].replace(/[\t\n]/g, ' '), a[2], at.get(a[3]) ?? '', a[4], a[5], a[6] ? Math.max(1, Math.round(a[6] / 100)) : ''].join('\t'))].join('\n') + '\n'); console.log(all.length, 'places,', used.length, 'regions');
