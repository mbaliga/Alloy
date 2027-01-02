// Does the air that comes in through a vent get to the parts? A slot can go right through the outer wall and still open onto a closed plate just behind it. The inside of the built case is
// looked at as columns along the axis of the slot: each has its free stretches between plastic and parts, neighbouring stretches that overlap by GAP mm are one room, and a vent counts when
// its room touches a part, or the board, over at least half the area of the vent. Pure functions over meshes and boxes.
const STEP = 0.8, GAP = 0.5, MOST = 60000; // mm between columns, mm of height two of them must share, and the most columns looked at
const boxOf = (c) => (c.kind === 'cylinder' ? null : c.box);

/**
 * The rooms of a case seen along axis a (0 to 2). shell: { lo, hi }; bodies: the built ones; parts: pcb.components; wall in mm.
 * Returns reaches(b, side, area): b = the box of an opening on that side ('hi' | 'lo'): true when air through it gets to a part.
 */
export function roomsAlong(a, { shell, bodies, parts, wall }) {
  const u = [0, 1, 2].filter((k) => k !== a), lo = u.map((k) => shell.lo[k] + wall / 2), span = u.map((k) => shell.hi[k] - shell.lo[k] - wall);
  const all = parts.map((c) => ({ b: boxOf(c), out: !!(c.opening || c.stick) })).filter(({ b }) => b && [0, 1, 2].every((k) => b[2 * k] < shell.hi[k] && b[2 * k + 1] > shell.lo[k])), boxes = all.map((x) => x.b); if (!boxes.length || !(Math.min(...span) > STEP)) return null;
  const h = Math.max(STEP, Math.sqrt((span[0] * span[1]) / MOST)), n = span.map((s) => Math.max(1, Math.floor(s / h))), at = (q, i) => lo[q] + (i + 0.5) * h + (q ? 1.7e-4 : 1.3e-4);
  const solid = Array.from({ length: n[0] * n[1] }, () => []), top = shell.hi[a] - wall / 2, low = shell.lo[a] + wall / 2;
  for (const { mesh: m } of bodies) {
    const hits = new Map();
    for (let t = 0; t < m.idx.length; t += 3) {
      const T = [0, 1, 2].map((k) => m.idx[t + k] * 3), U = T.map((i) => m.pos[i + u[0]]), V = T.map((i) => m.pos[i + u[1]]), W = T.map((i) => m.pos[i + a]);
      const area = (U[1] - U[0]) * (V[2] - V[0]) - (V[1] - V[0]) * (U[2] - U[0]); if (Math.abs(area) < 1e-9) continue;
      const from = (q, l) => Math.max(0, Math.ceil((Math.min(...l) - at(q, 0)) / h)), to = (q, l) => Math.min(n[q] - 1, Math.floor((Math.max(...l) - at(q, 0)) / h));
      for (let i = from(0, U), i1 = to(0, U); i <= i1; i++) for (let j = from(1, V), j1 = to(1, V); j <= j1; j++) {
        const x = at(0, i) - U[0], y = at(1, j) - V[0], p = (x * (V[2] - V[0]) - y * (U[2] - U[0])) / area, q = ((U[1] - U[0]) * y - (V[1] - V[0]) * x) / area; if (p < 0 || q < 0 || p + q > 1) continue;
        const k = i * n[1] + j; (hits.get(k) || hits.set(k, []).get(k)).push([W[0] + p * (W[1] - W[0]) + q * (W[2] - W[0]), (a === 1 ? -1 : 1) * Math.sign(area)]);
      }
    }
    for (const [k, l] of hits) { l.sort((p, q) => p[0] - q[0]); let d = 0, z = 0; for (const [w, s] of l) { const was = d; d -= s; if (!was && d) z = w; else if (was && !d) solid[k].push([z, w, false]); } } // a face that looks down is where the plastic starts
  }
  for (const { b, out } of all) for (let i = 0; i < n[0]; i++) if (at(0, i) > b[2 * u[0]] && at(0, i) < b[2 * u[0] + 1]) for (let j = 0; j < n[1]; j++) if (at(1, j) > b[2 * u[1]] && at(1, j) < b[2 * u[1] + 1]) solid[i * n[1] + j].push([b[2 * a], b[2 * a + 1], !out]); // a connector sits in a hole of its own: air round it is not air to the board
  // a slit one column wide between two walls (the gap round a cap) lets no air worth the name through: it is closed where both sides of it stand
  const joined = solid.map((l) => { const o = []; for (const [s, e] of l.sort((p, q) => p[0] - q[0])) { const w = o[o.length - 1]; if (w && s <= w[1]) w[1] = Math.max(w[1], e); else o.push([s, e]); } return o; }), none = [];
  const both = (p, q) => p.flatMap(([s, e]) => q.map(([x, y]) => [Math.max(s, x), Math.min(e, y), false]).filter(([x, y]) => y > x));
  solid.forEach((l, k) => { const i = Math.floor(k / n[1]), j = k % n[1]; l.push(...both((i && joined[k - n[1]]) || none, joined[k + n[1]] || none), ...both((j && joined[k - 1]) || none, (j + 1 < n[1] && joined[k + 1]) || none)); });
  // the free stretches of each column: { lo, hi, part: it ends at a part, sky: it runs out of the case }
  const nodes = [], cols = solid.map((l) => {
    l.sort((p, q) => p[0] - q[0]); const out = []; let z = low, part = false, sky = true;
    const add = (e, p) => { if (e - z > 1e-3) { const o = { lo: z, hi: e, part: part || p, sky: sky || e === top, id: nodes.length }; nodes.push(o); out.push(o); } };
    for (const [s, e, p] of l) { if (s > z && z < top) add(Math.min(s, top), p && s < top); if (e > z) { z = e; part = p; sky = false; } else if (p && e > z - 0.4) part = true; }
    if (z < top) add(top, false); return out;
  });
  const up = nodes.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, meet = (p, q) => Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo) >= GAP;
  const beside = (i, j) => [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < n[0] && y < n[1]).map(([x, y]) => cols[x * n[1] + y]);
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (const p of cols[i * n[1] + j]) if (!p.sky) for (const c of beside(i, j)) for (const q of c) if (!q.sky && meet(p, q)) up[root(p.id)] = root(q.id);
  const wet = new Map(); for (const p of nodes) if (p.part && !p.sky) wet.set(root(p.id), (wet.get(root(p.id)) || 0) + h * h); // how much of the parts each room touches, mm²
  return (b, side, area) => {
    const seen = new Set(); let mine = 0;
    for (let i = 0; i < n[0]; i++) if (at(0, i) > b.lo[u[0]] && at(0, i) < b.hi[u[0]]) for (let j = 0; j < n[1]; j++) if (at(1, j) > b.lo[u[1]] && at(1, j) < b.hi[u[1]]) {
      const l = cols[i * n[1] + j], p = side === 'hi' ? l[l.length - 1] : l[0]; if (!p || !p.sky || (side === 'hi' ? p.hi < top : p.lo > low)) continue;
      if (p.part) mine += h * h; for (const c of beside(i, j)) for (const q of c) if (!q.sky && meet(p, q)) seen.add(root(q.id));
    }
    return mine + [...seen].reduce((s, r) => s + (wet.get(r) || 0), 0) >= area / 2;
  };
}
