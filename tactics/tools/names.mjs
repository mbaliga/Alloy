// Adds names.json (towns, villages, hills and passes, with their places) to a city pack, for make-area.py.
//   node tools/names.mjs /tmp/pack west,south,east,north
import fs from 'node:fs'; import { files, openFile, groupsIn, read, wkb, pool } from '../../plan/tools/parquet.mjs';
const [dir, box] = process.argv.slice(2), B = box.split(',').map(Number), [W, S, E, N] = B, K = 'names.common.key_value.key', V = 'names.common.key_value.value', out = [];
async function each(theme, type, cols, f) {
  const list = (await pool(await files(theme, type), 24, async (u) => { const q = await openFile(u); return groupsIn(q, B).map((g) => [q, g]); })).flat();
  await pool(list, 8, async ([q, g]) => { const r = await read(q, g, [...cols, 'names.primary', K, V, 'geometry']); for (let i = 0; i < g.rows; i++) { const p = wkb(r.geometry[i]); if (p.type !== 1) continue; const [x, y] = p.c; if (x < W || x > E || y < S || y > N) continue; const k = r[K][i] || [], e = k.indexOf('en'), n = (e >= 0 && r[V][i][e]) || r['names.primary'][i]; if (n) f((c) => r[c][i], n, p.c); } });
}
await Promise.all([
  each('divisions', 'division', ['subtype', 'class', 'population'], (g, n, c) => { if (/^ward \d/i.test(n)) return; const s = g('subtype'); if (/locality|hood|borough/.test(s)) out.push({ n, k: s === 'locality' ? (g('class') || 'village') : 'suburb', p: g('population') || 0, c }); }),
  each('base', 'land', ['subtype', 'class', 'elevation'], (g, n, c) => { if (/^(peak|hill|ridge|saddle|cliff|mountain_range|plateau|valley)$/.test(g('class'))) out.push({ n, k: 'peak', p: g('elevation') || 0, c }); }),
]);
fs.writeFileSync(dir + '/names.json', JSON.stringify(out)); console.log(out.length, 'names', out.slice(0, 40).map((o) => `${o.n} (${o.k})`).join(', '));
