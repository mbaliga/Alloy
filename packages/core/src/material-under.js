// How much material is under a spot on a built body: what a hole has to go through there. Pure function over the body's own triangles, so it holds for every body (a case, a box with 3 mm
// walls, a block, an imported model), whatever the design says about it.
const NEAR = 0.3; // mm: the surface may be this far from the spot (a click lands on a triangle, the letters of a label stand proud of it)

/** The stretches of plastic along axis a through (u, v), looking from side s inwards, as depths from `top`: [[from, to], ...]. */
function stretches({ pos, idx }, a, s, u, v, top) {
  const U = (a + 1) % 3, V = (a + 2) % 3, hits = [];
  for (let t = 0, n = idx ? idx.length : pos.length / 3; t < n; t += 3) {
    const T = [0, 1, 2].map((k) => 3 * (idx ? idx[t + k] : t + k)), x = T.map((i) => pos[i + U] - u), y = T.map((i) => pos[i + V] - v);
    if (Math.min(...x) > 0 || Math.max(...x) < 0 || Math.min(...y) > 0 || Math.max(...y) < 0) continue;
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]); if (Math.abs(area) < 1e-9) continue;
    const p = (-x[0] * (y[2] - y[0]) + y[0] * (x[2] - x[0])) / area, q = (-(x[1] - x[0]) * y[0] + (y[1] - y[0]) * x[0]) / area; if (p < 0 || q < 0 || p + q > 1) continue;
    const w = T.map((i) => pos[i + a]); hits.push([(top - (w[0] + p * (w[1] - w[0]) + q * (w[2] - w[0]))) * s, Math.sign(area) * s]); // a face that looks back at the spot is where the plastic starts
  }
  hits.sort((p, q) => p[0] - q[0]); const out = []; let inside = 0, from = 0;
  for (const [d, way] of hits) { const was = inside; inside += way; if (was <= 0 && inside > 0) from = d; else if (was > 0 && inside <= 0) out.push([from, d]); }
  return out;
}
const ROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]], FAR = 80; // mm: no opening in a wall is wider than twice this
/** The plastic nearest to a spot that lies in an opening: the thinnest stretch on the first ring that meets the wall, so that a side wall that runs along the cut is never taken for it. On a curved wall the surface may fall away with the distance. */
function besideIt(m, a, s, point, off) {
  const U = (a + 1) % 3, V = (a + 2) % 3;
  for (const fall of [0, 0.5]) for (let r = 0.5, met = 0, best = null; r <= FAR; r *= 1.2) {
    for (const [x, y] of ROUND) { const q = stretches(m, a, s, point[U] + r * x + off, point[V] + r * y + 0.7 * off, point[a]).find(([from, to]) => to > 0.02 && Math.abs(from) < NEAR + fall * r); if (q && (!best || q[1] < best[1])) best = q; }
    if (best && (met++ || r * 1.2 > FAR)) return Object.assign(best, { beside: true }); // one ring more: the first one may have met only a side wall
  }
  return null;
}
/**
 * materialUnder(body, point, face, { w, h }) -> { thick, through } in mm, or null when there is nothing to measure. `face` is the side the spot is on ('-y': the plastic lies towards +y).
 * thick: the plastic right under the spot. through: how deep a cut of w x h mm round the spot has to go to come out everywhere, which is more on a curved or sloping wall; a wall that runs
 * along the cut beside the spot is not counted. Where the spot lies in an opening or a pocket that is there, the wall beside it says how thick it is (beside: true): a cut that is made again with
 * another size goes as deep as the one before, and never on to the wall behind.
 */
export function materialUnder(body, point, face, { w = 0, h = w } = {}) {
  const m = body && (body.mesh || body.view); if (!m || !m.pos || !m.pos.length || !/^[+-][xyz]$/.test(face || '')) return null;
  const a = 'xyz'.indexOf(face[1]), s = face[0] === '+' ? 1 : -1, U = (a + 1) % 3, V = (a + 2) % 3, off = 1.7e-4; // off the edges between triangles
  const at = (du, dv) => stretches(m, a, s, point[U] + du + off, point[V] + dv + 0.7 * off, point[a]).find(([from, to]) => to > 0.02 && from < NEAR);
  const mid = at(0, 0) || besideIt(m, a, s, point, off); if (!mid) return null;
  const thick = mid[1] - Math.max(0, mid[0]), far = Math.max(thick * 1.6, thick + 2); let through = mid[1];
  for (const [x, y] of ROUND) for (const k of [1, 0.5]) {
    const r = w || h ? stretches(m, a, s, point[U] + x * k * w / 2 + off, point[V] + y * k * h / 2 + 0.7 * off, point[a]).find(([, to]) => to > 0.02) : null;
    if (r && r[1] <= far) through = Math.max(through, r[1]);
  }
  return { thick, through, ...(mid.beside ? { beside: true } : {}) };
}
