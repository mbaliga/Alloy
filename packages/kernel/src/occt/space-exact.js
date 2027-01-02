// The exact half of the space report (src/space-report.js is the sampled half): B-rep volumes, the inside space and the distance from
// each part to the enclosure, on Open CASCADE through replicad. Runs in the OCCT worker (and in Node tests). Time-boxed: parts are
// measured in the order given (the tightest first) until `budgetMs` is spent; what was left says so in `caps`.
//
//   exactSpace(k, { enclosure: [{ name, shape }], outer?, parts: [{ i, name, shape }], pairs: [[ia, ib]] }, { budgetMs }) -> plain object
//
// Inside space ("cavity"):
//   designed enclosure (outer given): the outer envelope minus the shell and the cap. Air in the openings through the walls counts.
//   anything else: the box around the enclosure minus its solids; the pieces of air that do not reach the box's faces are the closed
//   inside. When an opening joins the inside to the outside there is no closed piece, and the sampled value stays.
import { plainMsg } from '../../../core/src/plain.js';
const r3 = (v) => Math.round(v * 1000) / 1000;

export function exactSpace(k, { enclosure, outer = null, parts = [], pairs = [] }, { budgetMs = 20000, now = () => Date.now() } = {}) {
  const { R, oc } = k, t0 = now(), caps = [], warnings = [], tmp = [];
  // The overlap of two solids in mm³. A kernel that cannot compute it must NOT read as 'no overlap': the part's exact row is then left out (with a warning) and the sampled value stays.
  const inter = (a, b) => { let x; try { x = a.intersect(b); return x.solids && x.solids.length ? k.volume(x) : 0; } catch (e) { throw new Error('an overlap could not be measured (' + plainMsg(e) + ')'); } finally { try { if (x) k.dispose(x); } catch (_) { /* freed */ } } };
  const keep = (s) => { if (s) tmp.push(s); return s; };
  const solids = (s) => (s && s.solids ? s.solids : s ? [s] : []);
  const out = { plastic_mm3: 0, com: null, cavity: null, parts_mm3: null, inCavity_mm3: null, parts: [], pairs: [], caps, warnings };
  try {
    // plastic and its centre of mass
    let V = 0; const C = [0, 0, 0];
    for (const e of enclosure) { const p = R.measureShapeVolumeProperties(e.shape), v = p.volume, c = p.centerOfMass; V += v; for (let q = 0; q < 3; q++) C[q] += v * c[q]; try { p.delete(); } catch (_) { /* freed */ } }
    out.plastic_mm3 = V; out.com = V ? C.map((x) => x / V) : null;
    const encC = enclosure.length === 1 ? enclosure[0].shape : keep(R.makeCompound(enclosure.map((e) => e.shape.clone()))) // makeCompound frees its inputs: clones go in;

    // the inside space
    let cav = [];
    try {
      if (outer) {
        let c = outer; for (const e of enclosure) c = keep(c.cut(e.shape));
        cav = solids(c); out.cavity = { volume_mm3: cav.reduce((s, x) => s + k.volume(x), 0), method: 'outer envelope minus the walls and the cap, measured exactly' };
      } else {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const e of enclosure) { const b = k.bounds(e.shape); for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], b.min[q]); hi[q] = Math.max(hi[q], b.max[q]); } }
        let air = keep(k.box(lo[0] - 2, hi[0] + 2, lo[1] - 2, hi[1] + 2, lo[2] - 2, hi[2] + 2));
        for (const e of enclosure) air = keep(air.cut(e.shape));
        cav = solids(air).filter((s) => { const b = k.bounds(s); return [0, 1, 2].every((q) => b.min[q] > lo[q] - 1.5 && b.max[q] < hi[q] + 1.5); });
        if (cav.length) out.cavity = { volume_mm3: cav.reduce((s, x) => s + k.volume(x), 0), method: 'closed air inside the case solids, measured exactly' };
        else out.cavity = { error: 'not closed (an opening joins inside and outside): the void is sampled' };
      }
    } catch (e) { out.cavity = { error: 'the inside could not be cut exactly: ' + plainMsg(e) }; cav = []; }

    // each part: its volume, its share inside the cavity, its distance to the walls
    let pv = 0, inC = 0, allIn = cav.length > 0, done = 0;
    for (const p of parts) {
      if (now() - t0 > budgetMs) { caps.push(`exact distances: ${done} of ${parts.length} parts (${Math.round(budgetMs / 1000)} s limit), the rest sampled`); allIn = false; break; }
      const row = { i: p.i, name: p.name, clearance_mm: null, side: null, status: null, overlap_mm3: 0 };
      try {
        const v = k.volume(p.shape); pv += v;
        if (cav.length) { let w = 0; for (const c of cav) w += inter(p.shape, c); inC += w; }
        const d = distPts(oc, p.shape, encC);
        let over = 0;
        if (d.value < 1e-4 || d.inner) { for (const e of enclosure) over += inter(p.shape, e.shape); }
        row.overlap_mm3 = r3(over);
        row.status = over > 1e-3 ? 'interferes' : d.value < 1e-3 ? 'touching' : 'clear';
        row.clearance_mm = row.status === 'clear' ? r3(d.value) : 0;
        if (row.status === 'clear' && d.p1 && d.p2) { const v3 = [d.p2[0] - d.p1[0], d.p2[1] - d.p1[1], d.p2[2] - d.p1[2]]; let a = 0; for (let q = 1; q < 3; q++) if (Math.abs(v3[q]) > Math.abs(v3[a])) a = q; row.side = (v3[a] < 0 ? '-' : '+') + 'xyz'[a]; }
        done++;
      } catch (e) { warnings.push(`${p.name}: no exact distance (${plainMsg(e)})`); allIn = false; }
      out.parts.push(row);
    }
    if (done === parts.length) out.parts_mm3 = pv;
    if (allIn && done === parts.length) out.inCavity_mm3 = inC;

    for (const [a, b] of pairs) {
      if (now() - t0 > budgetMs) { caps.push(`exact part gaps: ${out.pairs.length} of ${pairs.length} pairs (time limit)`); break; }
      const A = parts.find((p) => p.i === a), B = parts.find((p) => p.i === b); if (!A || !B) continue;
      try {
        const d = distPts(oc, A.shape, B.shape); let over = 0;
        if (d.value < 1e-4 || d.inner) over = inter(A.shape, B.shape);
        out.pairs.push({ a: A.name, b: B.name, ia: a, ib: b, gap_mm: over > 1e-3 ? 0 : r3(d.value), overlap_mm3: r3(over) });
      } catch (_) { /* the sampled gap stays */ }
    }
  } finally {
    k.dispose(...tmp);
  }
  out.seconds = (now() - t0) / 1000;
  return out;
}

/** BRepExtrema distance with the two closest points. */
function distPts(oc, a, b) {
  const d = new oc.BRepExtrema_DistShapeShape();
  try {
    d.LoadS1(a.wrapped); d.LoadS2(b.wrapped); d.Perform();
    if (!d.IsDone()) throw new Error('distance did not converge');
    const value = d.Value(), inner = d.InnerSolution ? !!d.InnerSolution() : false;
    let p1 = null, p2 = null;
    if (d.NbSolution() > 0) { const q1 = d.PointOnShape1(1), q2 = d.PointOnShape2(1); p1 = [q1.X(), q1.Y(), q1.Z()]; p2 = [q2.X(), q2.Y(), q2.Z()]; try { q1.delete(); q2.delete(); } catch (_) { /* freed */ } }
    return { value, inner, p1, p2 };
  } finally { try { d.delete(); } catch (_) { /* freed */ } }
}
