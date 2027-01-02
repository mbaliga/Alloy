// The line a wall runs along: straight, or an arc given by how far its middle bows out to the left (mm, negative = right).
// Every distance "along the wall" in the app is a distance along this line. Pure.
import { sub, add, mul, dot, cross, dist, unit, left, along, mid, onSegment } from './geom.js';

const SAG = 2; // an arc is drawn as chords that leave it by at most this many mm

export function pathOf(a, b, bow = 0) {
  const L = dist(a, b), u = unit(sub(b, a)), n = left(u);
  if (!bow || Math.abs(bow) < 1 || L < 1) return {
    a, b, arc: null, len: L, at: (s) => ({ p: along(a, u, s), u, n }), pts: (off = 0) => [along(a, n, off), along(b, n, off)], box: () => [a, b],
    near(p) { const s = onSegment(p, a, b); return { s: s.t * L, p: s.p, d: s.d, u, n, side: dot(sub(p, a), n) }; },
    meet(p, d, off = 0) { const k = cross(u, d), o = along(a, n, off); if (Math.abs(k) < 1e-9) return null; return along(o, u, cross(sub(p, o), d) / k); },
  };
  const h = Math.min(Math.abs(bow), L / 2), sg = Math.sign(bow), r = (L * L / 4 + h * h) / (2 * h), c = along(mid(a, b), n, sg * (h - r)), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), da = -sg * 4 * Math.atan(2 * h / L), len = r * Math.abs(da), turn = Math.sign(da);
  const at = (s) => { const t = a0 + turn * s / r, e = [Math.cos(t), Math.sin(t)]; return { p: along(c, e, r), u: mul(left(e), turn), n: mul(e, -turn) }; };
  const ang = (p) => { let t = (Math.atan2(p[1] - c[1], p[0] - c[0]) - a0) * turn; t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (t > Math.abs(da)) t = t - Math.abs(da) < 2 * Math.PI - t ? Math.abs(da) : 0; return t; };
  const cuts = (R) => Math.max(4, Math.ceil(Math.abs(da) / (2 * Math.acos(Math.max(0.5, 1 - SAG / Math.max(R, SAG * 2))))));
  return {
    a, b, arc: { c, r, a0, da, turn, sg }, len, at, box: () => [a, b, at(len / 2).p, at(len / 4).p, at(3 * len / 4).p],
    pts(off = 0) { const N = cuts(r + Math.abs(off)); return Array.from({ length: N + 1 }, (_, i) => { const q = at(len * i / N); return along(q.p, q.n, off); }); },
    near(p) { const s = ang(p) * r, q = at(s); return { s, p: q.p, d: dist(p, q.p), u: q.u, n: q.n, side: dot(sub(p, q.p), q.n) }; },
    meet(p, d, off = 0) { // the crossing of the line p + t·d with the arc (moved off mm to its left) that is nearest to p
      const R1 = r - turn * off, u2 = unit(d), f = sub(p, c), B = dot(f, u2), C = dot(f, f) - R1 * R1, D = B * B - C; if (D < 0) return null; const R2 = Math.sqrt(D), q = [-B - R2, -B + R2].map((t) => along(p, u2, t)).filter((x) => { const q2 = at(ang(x) * r); return dist(along(q2.p, q2.n, off), x) < 2; }).sort((x, y) => dist(x, p) - dist(y, p)); return q[0] || null;
    },
  };
}
/** The bow that makes an arc from a to b pass through p. */
export function bowThrough(a, b, p) {
  const L = dist(a, b), u = unit(sub(b, a)), x = dot(sub(p, a), u) - L / 2, y = dot(sub(p, a), left(u)); if (Math.abs(y) < 1) return 0;
  const k = (x * x + y * y - L * L / 4) / (2 * y), r = Math.hypot(L / 2, k), h = y > 0 ? r + k : r - k; return Math.sign(y) * Math.min(h, L / 2); // k = the centre's distance to the left of the chord
}
/** How far to either side of its line a wall t thick reaches across an opening W wide: half its thickness, and on a curve also what it bends away. A cut goes at least this deep. */
export function across(path, t, W) { if (!path.arc) return t / 2; const { r } = path.arc, k = (r - t / 2) ** 2 - W * W / 4; return Math.max(t / 2, k > 0 && r > t / 2 ? r - Math.sqrt(k) : r); }
