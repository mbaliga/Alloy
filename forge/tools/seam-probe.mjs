// Exact B-rep probes of the rear cap seam (used by test_cap_fit.mjs and by hand): thin rods intersected with the built Shell and Cap give the
// exact material intervals along a line, so the gap between the cap's edge and the shell's opening is measured, not sampled.
const ROD = 0.02;
/** Material intervals of `solid` along the line through p (two fixed coords) on axis a in [lo, hi]: [[t0, t1], ...] sorted. */
export function intervals(k, solid, a, p, lo, hi) {
  const b = [0, 0, 0, 0, 0, 0];
  for (let q = 0; q < 3; q++) { if (q === a) { b[2 * q] = lo; b[2 * q + 1] = hi; } else { b[2 * q] = p[q] - ROD / 2; b[2 * q + 1] = p[q] + ROD / 2; } }
  let x; try { x = solid.intersect(k.box(...b)); } catch (_) { return []; }
  const out = (x.solids || []).map((s) => { const bb = k.bounds(s); return [bb.min[a], bb.max[a]]; }).sort((u, v) => u[0] - v[0]);
  return out;
}
/**
 * The seam on the four sides of the cap (-y, +y, -z, +z), at a plane x inside the plate's depth. For each side: the cap's edge, the nearest
 * shell material beyond it on the same line, and the gap. Each side is probed on the line (across the cap, at several positions along the other
 * axis) where the cap reaches furthest toward that side: its straight edge, not a rounded corner or a port notch. Edge points in an opening
 * (`avoid`: boxes [x0,x1,y0,y1,z0,z1], the ports and screw heads) are skipped: a hole at the edge is not the seam.
 * Returns { x, sides: { '-y': { cap, shell, gap, at }, ... } } (gap null when no shell material lies beyond the edge: an open slot;
 * cap null when every probed edge point lay in an opening).
 */
export function seamOf(k, shell, cap, x, avoid = []) {
  const bc = k.bounds(cap), bs = k.bounds(shell), sides = {};
  for (const a of [1, 2]) {
    const o = 3 - a, lo = bs.min[a] - 1, hi = bs.max[a] + 1, span = [bc.min[o], bc.max[o]];
    // a point of the seam is skipped when it lies in an opening (padded 0.3 mm): a port or a screw head at the edge is a hole, not the seam
    const blocked = (pt) => avoid.some((b) => b[0] - 0.3 <= x && x <= b[1] + 0.3 && [1, 2].every((q) => b[2 * q] - 0.3 <= pt[q] && pt[q] <= b[2 * q + 1] + 0.3));
    const lines = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.45, 0.55, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85, 0.1, 0.9, 0.06, 0.94].map((f) => span[0] + f * (span[1] - span[0])).map((v) => {
      const pt = [x, 0, 0]; pt[o] = v;
      const ci = intervals(k, cap, a, pt, lo, hi);
      return ci.length ? { pt, c0: ci[0][0], c1: ci[ci.length - 1][1] } : null;
    }).filter(Boolean);
    for (const [sgn, key] of [[-1, 'c0'], [1, 'c1']]) {
      const d = (sgn < 0 ? '-' : '+') + 'xyz'[a];
      const ok = lines.filter((l) => { const e = l.pt.slice(); e[a] = l[key]; return !blocked(e); });
      if (!ok.length) { sides[d] = { cap: null, shell: null, gap: null, at: null }; continue; }
      const best = ok.reduce((m, l) => (sgn * l[key] > sgn * m[key] + 1e-6 ? l : m), ok[0]);
      const si = intervals(k, shell, a, best.pt, lo, hi), c = best[key];
      const beyond = sgn < 0 ? si.filter((s) => s[1] <= c + 1e-6).map((s) => s[1]) : si.filter((s) => s[0] >= c - 1e-6).map((s) => s[0]);
      const s = beyond.length ? (sgn < 0 ? Math.max(...beyond) : Math.min(...beyond)) : null;
      sides[d] = { cap: c, shell: s, gap: s == null ? null : sgn * (s - c), at: best.pt[o] };
    }
  }
  return { x, sides };
}
