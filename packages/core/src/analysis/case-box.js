// The case, apart from what is only attached to it. An analysis that treats the design as one hollow box (its outside area, its film lengths, how high
// a vent sits, where the air inside is) must mean the box around the electronics: a foot, a mounting ear, a clip, a stand or a plate beside the
// case makes the box round everything bigger, and a bigger box reads as a cooler one. caseBox() finds that box, says which bodies make it and names the
// ones left out. Pure functions over the document and the built meshes, no DOM, Node-testable.
import { shellBox } from '../vents.js';

const JOIN = 0.6; // mm: skins closer than this are one wall (a lid's lip in its rebate)
const STEP = 1; // mm: outer skins further apart than this along one side are not one face: something stands out of it
const bboxOf = (bodies) => ({ lo: [0, 1, 2].map((k) => Math.min(...bodies.map((b) => b.bbox.min[k]))), hi: [0, 1, 2].map((k) => Math.max(...bodies.map((b) => b.bbox.max[k]))) });

/** Where a line along axis `a` through point `p` crosses the solid bodies: [{ lo, hi, body }] in order, one entry per body passed through. */
function crossings(bodies, a, p) {
  const u = (a + 1) % 3, v = (a + 2) % 3, U = p[u] + 1.7e-4, V = p[v] + 2.3e-4, out = []; // off the grid lines, so a line never runs along an edge
  for (const b of bodies) {
    if (U < b.bbox.min[u] || U > b.bbox.max[u] || V < b.bbox.min[v] || V > b.bbox.max[v]) continue;
    const q = b.positions, t = b.indices, hits = [];
    for (let i = 0; i < t.length; i += 3) {
      const A = t[i] * 3, B = t[i + 1] * 3, C = t[i + 2] * 3, au = q[A + u] - U, av = q[A + v] - V, bu = q[B + u] - U, bv = q[B + v] - V, cu = q[C + u] - U, cv = q[C + v] - V;
      const w0 = bu * cv - bv * cu, w1 = cu * av - cv * au, w2 = au * bv - av * bu, s = w0 + w1 + w2;
      if (s === 0 || (w0 < 0 || w1 < 0 || w2 < 0) && (w0 > 0 || w1 > 0 || w2 > 0)) continue;
      hits.push([(w0 * q[A + a] + w1 * q[B + a] + w2 * q[C + a]) / s, s > 0 ? 1 : -1]); // facing up the axis: the line leaves the solid there
    }
    hits.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let depth = 0, from = 0; for (const [x, d] of hits) { if (d < 0 && depth++ === 0) from = x; if (d > 0 && depth > 0 && --depth === 0) out.push({ lo: from, hi: x, body: b.name }); }
  }
  return out.sort((x, y) => x.lo - y.lo);
}
/** From `p` outward along axis `a` (dir +1 or -1): { near, far, body } of the first wall met, or null when the way out is open. `inside` when p is in solid. */
function wallFrom(bodies, a, dir, p) {
  const list = crossings(bodies, a, p).map((c) => (dir > 0 ? { near: c.lo, far: c.hi, body: c.body } : { near: -c.hi, far: -c.lo, body: c.body })).sort((x, y) => x.near - y.near), at = dir * p[a];
  if (list.some((c) => c.near < at && c.far > at)) return { inside: true };
  const on = list.filter((c) => c.near >= at); if (!on.length) return null;
  const names = [on[0].body]; let far = on[0].far; for (const c of on.slice(1)) { if (c.near - far > JOIN) break; far = Math.max(far, c.far); if (!names.includes(c.body)) names.push(c.body); }
  return { near: dir * on[0].near, far: dir * far, bodies: names };
}
const centreOf = (c) => (c.box ? [0, 1, 2].map((k) => (c.box[2 * k] + c.box[2 * k + 1]) / 2) : null);
/** A point in the air inside the case, with the walls around it: the board's place, a part's, or the roomiest closed spot of the design. */
function seedOf(P, bodies) {
  const parts = ((P.pcb && P.pcb.components) || []), all = bboxOf(bodies), tries = [];
  for (const c of [...parts.filter((x) => x.role === 'board'), ...parts.filter((x) => x.role !== 'board')].slice(0, 12)) { const p = centreOf(c); if (p && p.every(Number.isFinite)) { tries.push({ p, own: true }); for (const d of [3, -3]) for (let k = 0; k < 3; k++) tries.push({ p: p.map((v, j) => (j === k ? v + d : v)), own: true }); } }
  const n = 9; for (const b of bodies) for (let i = 1; i < n; i += 2) for (let j = 1; j < n; j += 2) for (let k = 1; k < n; k += 2) tries.push({ p: [i, j, k].map((q, m) => b.bbox.min[m] + (b.bbox.max[m] - b.bbox.min[m]) * q / n) });
  let best = null;
  for (const { p, own } of tries.slice(0, 700)) {
    if (own && !p.every((v, k) => v > all.lo[k] && v < all.hi[k])) continue;
    const walls = []; let shut = 0, solid = false;
    for (let a = 0; a < 3 && !solid; a++) for (const dir of [-1, 1]) { const w = wallFrom(bodies, a, dir, p); if (w && w.inside) { solid = true; break; } if (w) shut++; walls.push(w); }
    if (solid || shut < 4) continue;
    const room = [0, 1, 2].map((a) => { const [l, h] = [walls[2 * a], walls[2 * a + 1]]; return l && h ? h.near - l.near : 0; }), score = shut * 1e9 + room.filter((x) => x > 0).reduce((s, x) => s * Math.max(x, 1), 1);
    if (own && shut >= 5) return { p, walls };
    if (!best || score > best.score) best = { p, walls, score };
  }
  return best;
}
/** The outer face of the case on each side, as seen from the air inside it, and the bodies that make those walls. */
function fromInside(P, bodies) {
  const s = seedOf(P, bodies); if (!s) return null;
  const all = bboxOf(bodies), span = [0, 1, 2].map((a) => { const [l, h] = [s.walls[2 * a], s.walls[2 * a + 1]]; return [l ? l.near : all.lo[a], h ? h.near : all.hi[a]]; });
  const votes = new Map(), faces = [], n = 13; let total = 0;
  for (let a = 0; a < 3; a++) for (const dir of [-1, 1]) {
    const o = [0, 1, 2].filter((k) => k !== a), outs = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const p = s.p.slice(); p[o[0]] = span[o[0]][0] + (span[o[0]][1] - span[o[0]][0]) * (i + 0.5) / n; p[o[1]] = span[o[1]][0] + (span[o[1]][1] - span[o[1]][0]) * (j + 0.5) / n;
      const w = wallFrom(bodies, a, dir, p); if (!w || w.inside) continue;
      outs.push(dir * w.far); total++; for (const b of w.bodies) votes.set(b, (votes.get(b) || 0) + 1);
    }
    outs.sort((x, y) => x - y); let at = null;
    if (outs.length >= 0.2 * n * n) { let i = outs.length >> 1; while (i + 1 < outs.length && outs[i + 1] - outs[i] <= STEP) i++; at = dir * outs[i]; }
    faces.push({ a, dir, at });
  }
  const names = bodies.map((b) => b.name).filter((x) => (votes.get(x) || 0) >= Math.max(3, 0.02 * total));
  return names.length ? { names, faces } : null;
}

/**
 * bodies: the analysis meshes ([{ name, positions, indices, bbox: { min, max } }], mm). Returns { lo, hi, bodies: [names that make the case], left: [names of the
 * others], proud: true when something on the case itself stands out of that box, share: how much of those bodies' plastic is inside the box,
 * wall_mm: the mean wall of it, twice its volume over its skin }; null without a body.
 */
export function caseBox(P, bodies) {
  const list = (bodies || []).filter((b) => b.bbox && b.indices && b.indices.length); if (!list.length) return null;
  const enc = (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed), own = enc && [enc.body || 'Shell', enc.capBody || 'Cap'].map((n) => list.find((b) => b.name === n)).filter(Boolean);
  const done = (names, clip) => {
    const mine = list.filter((b) => names.includes(b.name)), bb = bboxOf(mine), left = list.filter((b) => !mine.includes(b)).map((b) => b.name), lo = bb.lo.slice(), hi = bb.hi.slice(), slack = clip.exact ? 0.02 : STEP; let proud = false;
    for (let k = 0; k < 3; k++) { // a millimetre is the case's own shape (a crown, a rounding), and stays
      if (clip.lo[k] != null && clip.lo[k] - lo[k] > slack) { lo[k] = clip.lo[k]; proud = true; }
      if (clip.hi[k] != null && hi[k] - clip.hi[k] > slack) { hi[k] = clip.hi[k]; proud = true; }
    }
    if (lo.some((v, k) => !(hi[k] - v > 1))) { proud = false; lo.splice(0, 3, ...bb.lo); hi.splice(0, 3, ...bb.hi); }
    return { lo, hi, bodies: mine.map((b) => b.name), left, proud, ...(proud || left.length ? wallIn(mine, lo, hi, proud) : { share: 1, wall_mm: null }) };
  };
  if (own && own.length) {
    const box = shellBox(P, null, enc.body || 'Shell'), bb = bboxOf(own), moved = box && [0, 1, 2].some((k) => { const a = bb.lo[k] - box.lo[k], b = bb.hi[k] - box.hi[k]; return Math.abs(a) > 0.5 && Math.abs(a - b) < 0.05; });
    if (box && !moved) return done(own.map((b) => b.name), { ...box, exact: true });
  }
  const seen = fromInside(P, list);
  if (seen) { const clip = { lo: [null, null, null], hi: [null, null, null] }; for (const f of seen.faces) (f.dir < 0 ? clip.lo : clip.hi)[f.a] = f.at; return done(seen.names, clip); }
  if (own && own.length) return done(own.map((b) => b.name), { lo: [], hi: [] });
  // solid blocks, no air inside: the ones the heat is set on, else the biggest one
  const heat = new Set((((P.analysis || {}).conditions || {}).heat || []).map((h) => h.target && h.target.body).filter(Boolean)), hot = list.filter((b) => heat.has(b.name)), size = (b) => b.volume_mm3 || 0;
  return done((hot.length ? hot : [list.reduce((m, b) => (size(b) > size(m) ? b : m))]).map((b) => b.name), { lo: [], hi: [] });
}
/** The plastic of `bodies` inside the box lo..hi: { share of all of it, wall_mm: twice its volume over its skin }. Counted along lines when something stands out of the box. */
function wallIn(bodies, lo, hi, proud) {
  let V = 0, all = 0, A = 0; const n = 48, e = 0.02;
  for (const b of bodies) {
    all += b.volume_mm3 || 0; const p = b.positions, t = b.indices;
    for (let i = 0; i < t.length; i += 3) {
      const o = t[i] * 3, q = t[i + 1] * 3, r = t[i + 2] * 3; if (proud && [0, 1, 2].some((k) => { const c = (p[o + k] + p[q + k] + p[r + k]) / 3; return c < lo[k] - e || c > hi[k] + e; })) continue;
      const u = [0, 1, 2].map((k) => p[q + k] - p[o + k]), v = [0, 1, 2].map((k) => p[r + k] - p[o + k]);
      A += 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    }
  }
  if (!proud) V = all;
  else { // along the shortest side of the case, so the lines are closest together
    const size = hi.map((v, k) => v - lo[k]), a = size.indexOf(Math.min(...size)), o = [0, 1, 2].filter((k) => k !== a), d = [size[o[0]] / n, size[o[1]] / n];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const p = [0, 0, 0]; p[o[0]] = lo[o[0]] + (i + 0.5) * d[0]; p[o[1]] = lo[o[1]] + (j + 0.5) * d[1]; for (const c of crossings(bodies, a, p)) V += Math.max(0, Math.min(c.hi, hi[a]) - Math.max(c.lo, lo[a])) * d[0] * d[1]; }
  }
  return { share: all > 0 ? Math.min(1, V / all) : 1, wall_mm: A > 0 ? 2 * V / A : 0 };
}

/** What the simple heat estimate says of the rest, or '' when the case is the whole design. */
export const caseText = (c) => (!c ? '' : [c.left.length ? `${c.left.map((n) => `"${n}"`).join(', ')} ${c.left.length > 1 ? 'are' : 'is'} not part of the case and ${c.left.length > 1 ? 'add' : 'adds'} no cooling here.` : '', c.proud ? 'What stands out of the case adds no cooling here.' : ''].filter(Boolean).join(' '));
/** True when the case is the whole design, with nothing standing out of it: then the box round everything is the case's own. */
export const plainCase = (c) => !c || (!c.left.length && !c.proud);
