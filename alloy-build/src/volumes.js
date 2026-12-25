// How much of each material there is. Parts may stand in one another: a column in a wall, two walls that cross. What two of them share is counted once,
// in the one that comes first here, so the list adds up to what is there. What is drawn and exported as a shape is not changed by this.
const RANK = ['column', 'slab', 'roof', 'parapet', 'dormer-roof', 'dormer', 'stair', 'wall', 'plinth', 'volume']; // two of one kind: the one that was drawn first
/** The kinds of body that are material to order. Doors, windows, glass and railings are counted in pieces. */
export const isBulk = (b) => RANK.includes(b.role);
const kept = new WeakMap(), done = new WeakMap(), LEAST = 5e5; // a shared half litre or less is the rounding of a corner

/** What a body shares with those that come before it: { cut: mm³, by: [body] }. Remembered while its solid and theirs stay as they are. */
function shared(b, first) {
  const was = kept.get(b.manifold), M = first.map((x) => x.manifold); if (was && was.M.length === M.length && was.M.every((m, i) => m === M[i])) return { cut: was.cut, by: was.at.map((i) => first[i]) };
  let all = null, cut = 0; const at = []; first.forEach((x, i) => { const h = b.manifold.intersect(x.manifold), v = h.volume(); if (!(v > 1)) { h.delete(); return; } if (v > LEAST) at.push(i); if (!all) { all = h; cut = v; return; } const u = all.add(h); cut = u.volume(); all.delete(); h.delete(); all = u; }); all?.delete();
  kept.set(b.manifold, { M, cut, at }); return { cut, by: at.map((i) => first[i]) };
}
/** { of(body): its own volume in mm³ with nothing counted twice, pairs: [[id that keeps it, id]] }. */
export function volumes(bodies) {
  if (done.has(bodies)) return done.get(bodies); const own = new Map(), pairs = new Map(), L = bodies.filter(isBulk).map((b, i) => ({ b, k: RANK.indexOf(b.role) * 1e6 + i })), X = [...L].sort((p, q) => p.b.bbox.min[0] - q.b.bbox.min[0]), before = new Map(L.map((p) => [p, []]));
  X.forEach((p, i) => { for (let j = i + 1; j < X.length && X[j].b.bbox.min[0] < p.b.bbox.max[0] - 0.1; j++) { const q = X[j], A = p.b.bbox, B = q.b.bbox; if ([1, 2].some((k) => A.min[k] > B.max[k] - 0.1 || B.min[k] > A.max[k] - 0.1)) continue; if (p.k < q.k) before.get(q).push(p); else before.get(p).push(q); } });
  for (const p of L) { const f = before.get(p).sort((x, y) => x.k - y.k).map((x) => x.b), s = f.length ? shared(p.b, f) : { cut: 0, by: [] }; own.set(p.b, p.b.volume - s.cut); for (const x of s.by) if (x.id !== p.b.id && !(x.role === 'slab' && p.b.role === 'plinth')) pairs.set(x.id + '|' + p.b.id, [x.id, p.b.id]); }
  const out = { of: (b) => own.get(b) ?? b.volume, pairs: [...pairs.values()] }; done.set(bodies, out); return out;
}
/** The volume of one element, in m³. */
export const volumeOf = (bodies, id) => { const v = volumes(bodies); return bodies.reduce((s, b) => s + (b.id === id ? v.of(b) : 0), 0) / 1e9; };
/** One line on the parts that stand in each other, for every list of volumes, or ''. */
export function sharedNote(bodies) { const P = volumes(bodies).pairs, n = P.length - 8; return P.length ? `Where parts overlap, the volume is counted once, for the first one: ${P.slice(0, 8).map((p) => p.join(' and ')).join(', ')}${n > 0 ? `, and ${n} more` : ''}` : ''; }
