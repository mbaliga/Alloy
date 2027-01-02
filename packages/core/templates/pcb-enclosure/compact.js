// How tight the PCB enclosure's station table can be, derived from the parts instead of fixed paddings.
//
// The stock station table (autoSpec at level 0) pads every size with reserves that exist for the cradle: 1.2 mm of rail either side of
// the board (the cradle thickness), 0.8 mm of air under the cradle's floor plate and 1.0 mm over the tallest part. They make the shell
// roomy and easy to print, and they cost about a quarter of the volume. The exact scorecard (src/occt/checks.js) asks for much less: the
// exact distance from every part to the outer skin must be at least clearance + 1.0 mm ("wall around PART"), and no part may touch
// material. So at the compact levels the margins are taken from that rule, per part, and everything else follows from the geometry:
//
//   level 0  normal    the stock reserves (unchanged)
//   level 1  compact   every wall that hugs a part keeps its full thickness: part-to-skin distance = clearance + wall. Corner radius
//                      stays at 2 mm or more (a margin is added if a part's corner needs it), the front chamfer is trimmed only as far
//                      as the geometry requires.
//   level 2  tightest  part-to-skin distance = clearance + 1.0 mm + 0.05 mm (the exact check's own minimum), so a wall that hugs a part
//                      is 1.05 mm there; corner radius and front chamfer shrink as far as needed. The smallest this board allows.
//
// Three facts make the margins safe, and the tests (test_compact.mjs) check them on the exact B-rep:
//   1. Sides: the part-to-skin distance on a flat side is the margin itself.
//   2. Corners: a part corner inset (a, b) from two sides of a rounded corner of radius r is at distance r - hypot(r-a, r-b) from the
//      arc when a and b are both under r, and min(a, b) otherwise. So with both margins at least N, any radius up to N is safe for any
//      part, and a bigger radius is safe only where no part corner reaches the arc zone. The planner looks at the real part corners and
//      keeps the biggest radius that holds.
//   3. Front chamfer: the front station is inset by fi over fl mm. A part front face g = clearance + wall behind the front plane sits
//      inside that run when g < fl; its distance to the chamfer is a point-to-segment distance, and fi is the largest of 1.2 ... 0 mm
//      that keeps it at least N. The rear chamfer starts 1.2 mm in front of the rear plane and the board's end is already g >= 1.2 mm
//      from it, so it never matters.
import { componentBox } from './generate.js';
import { sectionPoints } from '../../src/part-shapes.js'; // E5: a part's section points are its outline when it has one

export const LEVEL_NAMES = ['normal', 'compact', 'tightest'];
export const WALL_FLOOR = 1.2;          // thinnest nominal wall that prints reliably; the exact check itself accepts 1.0 mm
export const CHECK_WALL = 1.0;          // the exact check's own minimum wall around a part
export const EPS = 0.05;                // margin kept over the check's limit
const ROUND = 0.02;                     // room for the rounding of the station table
const PILOT_R = { M2: 0.8, 'M2.5': 1.0, M3: 1.25 };
const r2 = (v) => Math.round(v * 100) / 100;
const floor2 = (v) => Math.floor(v * 100 + 1e-6) / 100;

/** The part boxes the margins are taken from. */
export function partBoxes(pcb) {
  const comps = pcb.components || [];
  const parts = comps.map((c) => { const box = componentBox(c), pts = Array.isArray(c.outline) && c.kind !== 'cylinder' && c.insert !== 'bottom' && !c.edgeSlot ? sectionPoints(c, box) : null; return { name: c.name, role: c.role, insert: c.insert, box, extra: c.wall && Number.isFinite(+c.wall.extra) ? +c.wall.extra : 1.0, rule: !!c.wall && !c.exposed, ...(c.through && c.wall && !c.exposed ? { through: c.through } : {}), ...(pts && pts.length > 4 || (pts && !isBoxPts(pts, box)) ? { pts } : {}) }; }); // E5: pts = the outline's [y, z] points
  if (!parts.length) throw new Error('the pcb block has no components');
  const inner = parts.filter((p) => p.insert !== 'bottom');
  return { parts, body: inner.length ? inner : parts };
}

const isBoxPts = (P, b) => P.length === 4 && P.every((q) => (q[0] === b[2] || q[0] === b[3]) && (q[1] === b[4] || q[1] === b[5]));
/** The (y, z) points of a part's section: its outline, or the 4 corners of its box. */
const secPts = (p) => p.pts || [[p.box[2], p.box[4]], [p.box[2], p.box[5]], [p.box[3], p.box[4]], [p.box[3], p.box[5]]];

/** Distance from a point (z, y) inside a section to its outline: a rectangle half-width hw, y from yB to yT, with filleted corners rb (bottom) and rt (top). */
export function inwardDistance(z, y, { hw, yB, yT, rb, rt }) {
  z = Math.abs(z);
  const cb = [hw - rb, yB + rb], ct = [hw - rt, yT - rt];
  if (z > cb[0] && y < cb[1]) return rb - Math.hypot(z - cb[0], y - cb[1]);
  if (z > ct[0] && y > ct[1]) return rt - Math.hypot(z - ct[0], y - ct[1]);
  return Math.min(hw - z, y - yB, yT - y);
}

/**
 * The monolith station table's numbers as a list of numeric stations. Slices of the ruled loft between two stations are rounded rectangles
 * whose half-width, heights and radii are the linear blend of the two (the edges pair one to one), so the outline at any x is known exactly.
 * `row(x, d, rbb, rtt)` is one station inset by d. The end stations are 0.4 mm tighter in radius where they are inset.
 */
export function monolithTable({ hw, yB, yT, rb, rt, fi, fl, ri = 0.8, rl = 1.2 }, xF, xR) {
  const tight = (v, d) => (d > 0 ? Math.max(0.4, Math.round((v - 0.4) * 100) / 100) : v);
  const row = (x, d, a, b) => ({ x, hw: hw - d, yB: yB + d, yT: yT - d, rb: a, rt: b });
  return [row(xF, fi, tight(rb, fi), tight(rt, fi)), row(xF + fl, 0, rb, rt), row(xR - rl, 0, rb, rt), row(xR, ri, tight(rb, ri), tight(rt, ri))];
}

const blend = (a, b, t) => ({ hw: a.hw + (b.hw - a.hw) * t, yB: a.yB + (b.yB - a.yB) * t, yT: a.yT + (b.yT - a.yT) * t, rb: a.rb + (b.rb - a.rb) * t, rt: a.rt + (b.rt - a.rt) * t });

/** Distance from a point (x, y, z) inside the loft through `st` to its surface: lateral slices plus the two end faces. Sampled every 0.02 mm along x. */
export function surfaceDistance(st, x, y, z) {
  let best = Infinity;
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i], b = st[i + 1], len = b.x - a.x;
    if (len <= 1e-9) continue;
    const n = Math.max(2, Math.ceil(len / 0.02));
    // outwards from the slice nearest to the point, each way until the slice alone is farther than the best: the same least distance as over every slice
    const at = (k) => { const t = k / n, dx = a.x + len * t - x; if (dx * dx >= best * best) return false; const d = Math.hypot(dx, Math.abs(inwardDistance(z, y, blend(a, b, t)))); if (d < best) best = d; return true; };
    const near = Math.min(n, Math.max(0, Math.round((x - a.x) / len * n)));
    for (let k = near; k >= 0 && at(k); k--); for (let k = near + 1; k <= n && at(k); k++);
  }
  const f = st[0], r = st[st.length - 1];
  if (inwardDistance(z, y, f) >= 0) best = Math.min(best, x - f.x);
  if (inwardDistance(z, y, r) >= 0) best = Math.min(best, r.x - x);
  return best;
}

/** Smallest distance from the parts' vertices to the skin of the station table. */
function minSkin(parts, st) {
  let m = Infinity;
  for (const p of parts) {
    const [x0, x1, y0, y1, z0, z1] = p.box;
    if (p.pts) { for (const x of [x0, x1]) for (const [y, z] of p.pts) m = Math.min(m, surfaceDistance(st, x, y, z)); continue; } // E5: the outline's points (exact: the distance to the skin is concave inside a convex section)
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) m = Math.min(m, surfaceDistance(st, x, y, z));
  }
  return m;
}

/**
 * The section and chamfer numbers for a level.
 * @returns {{ level, N, hw, yB, yT, rb, rt, fi, fl, ri, nose, mz, mb, mt, minWall, thick, pilotY, screws, xF }}
 *   N = part-to-skin distance the level aims for; hw/yB/yT/rb/rt = the section; fi/fl = front chamfer inset and run; ri = rear chamfer inset;
 *   nose = tapered snout length
 */
export function compactPlan(pcb, { wall = 1.2, clearance = 0.2, level = 2, screws = false, fastener = 'M2' } = {}) {
  const raw = partBoxes(pcb);
  // the section is symmetric about its own centre line: work in z measured from the middle of the parts (zc), put it back in the stations
  const zc = (Math.min(...raw.parts.map((p) => p.box[4])) + Math.max(...raw.parts.map((p) => p.box[5]))) / 2;
  const shift = (p) => ({ ...p, box: [p.box[0], p.box[1], p.box[2], p.box[3], p.box[4] - zc, p.box[5] - zc], ...(p.pts ? { pts: p.pts.map(([y, z]) => [y, z - zc]) } : {}) });
  const parts = raw.parts.map(shift), body = raw.body.map((p) => parts[raw.parts.indexOf(p)]);
  const c = clearance, w = wall, g = c + w;
  const extra = Math.max(CHECK_WALL, ...parts.filter((p) => p.rule).map((p) => p.extra));
  const checkN = c + extra + EPS;                    // what the exact check needs
  const N = level >= 2 && w <= WALL_FLOOR + 1e-9 ? checkN : Math.max(g, checkN);
  const ymin = Math.min(...body.map((p) => p.box[2])), ymax = Math.max(...body.map((p) => p.box[3]));
  const zmax = Math.max(...parts.map((p) => Math.max(Math.abs(p.box[4]), Math.abs(p.box[5]))));
  const xF = Math.min(...parts.map((p) => p.box[0])) - g;
  const rear = (pcb.components || []).filter((x) => x.insert === 'rear').map((x) => componentBox(x)[1]);
  const xR = Math.max(...(rear.length ? rear : parts.map((p) => p.box[1]))) + g;
  const pilotR = PILOT_R[fastener] || 0.8;
  // with screws the floor under the board must hold the pilot: its diameter plus 0.6 mm of plastic each side
  let mz = N, mb = screws ? Math.max(N, c + 2 * pilotR + 1.2) : N, mt = N, rb = 2.6, rt = 2.6, fi = 0, ri = 0;
  const fl = 1.5, rMin = level >= 2 ? Math.min(N, 2.6) : 2.0, want = N - 0.02;
  const sec = () => ({ hw: zmax + mz, yB: ymin - mb, yT: ymax + mt });
  // A part that goes through its opening (bodyPcb's `through`) is checked the way the exact check measures it (checks.js throughWallPart): up to
  // its opening's aperture, which starts clearance + its wall extra inside the face it goes through. That end is exactly that far from the face by
  // construction, so those vertices must keep that distance (not N) from the whole skin: corner arcs and chamfers included (CR-1 8a).
  const thru = parts.filter((p) => p.through), thruBody = thru.filter((p) => body.includes(p));
  const reach = (p) => {
    const s = sec(), d = p.through, a = 'xyz'.indexOf(d[1]), hi = d[0] === '+', n = c + p.extra, b = p.box.slice();
    const face = a === 0 ? (hi ? xR : xF) : a === 1 ? (hi ? s.yT : s.yB) : (hi ? s.hw : -s.hw);
    if (hi) b[2 * a + 1] = Math.max(b[2 * a + 1], face - n); else b[2 * a] = Math.min(b[2 * a], face + n);
    for (const q of [1, 2]) if (q !== a) { b[2 * q] -= ROUND; b[2 * q + 1] += ROUND; } // the table is rounded to 0.01 mm: a corner the aperture ends in keeps a little more than n
    return { ...p, box: b, n, pts: undefined }; // measured as the exact check measures it: its box, run out to the aperture
  };
  const thruOk = (list, test) => list.every((p) => test(reach(p)) >= p.extra + c - 1e-6);
  const biggest = (which) => { for (let q = 2.6; ; q = Math.max(rMin, Math.round((q - 0.1) * 100) / 100)) { if (cornerDist(body, which, { ...sec(), rb: q, rt: q }) >= want && thruOk(thruBody, (p) => cornerDist([p], which, { ...sec(), rb: q, rt: q }))) return q; if (q <= rMin + 1e-9) return null; } };
  const shaped = parts.some((p) => p.pts); // E5: with any outline the margins grow per side; with none the plan is what it always was
  for (let grow = 0; grow < 80; grow++) {
    // 1. corner radius: the biggest from 2.6 mm down to rMin that keeps every part corner at least N from the arc (bottom and top on their own)
    const qb = biggest('b'), qt = biggest('t');
    if (shaped && (qb == null || qt == null)) { // a failing bottom corner grows the side and bottom margins, a failing top corner the side and top
      mz = r2(mz + 0.05); if (qb == null) mb = r2(mb + 0.05); if (qt == null) mt = r2(mt + 0.05);
      continue;
    }
    if (qb != null && qt != null) {
      rb = qb; rt = qt;
      // 2. front and rear chamfers: the biggest inset that keeps every part vertex at least N from the skin of the lofted table
      let okF = false, okR = false;
      const skinOk = (t) => minSkin(parts, t) >= want && thruOk(thru, (p) => minSkin([p], t));
      for (const cand of [1.2, 1.0, 0.8, 0.6, 0.4, 0.2, 0]) { fi = cand; if (skinOk(monolithTable({ ...sec(), rb, rt, fi, fl, ri: 0 }, xF, xR))) { okF = true; break; } }
      if (okF) for (const cand of [0.8, 0.6, 0.4, 0.2, 0]) { ri = cand; if (skinOk(monolithTable({ ...sec(), rb, rt, fi, fl, ri }, xF, xR))) { okR = true; break; } }
      if (okF && okR) break;
    }
    mz = r2(mz + 0.05); mb = r2(mb + 0.05); mt = r2(mt + 0.05);
  }
  const s = sec();
  const thick = Math.max(0.8, Math.min(1.8, floor2(g)));
  const nose = level >= 2 ? 5 : level === 1 ? 8 : 12;
  return { level, N: r2(N), g: r2(g), hw: r2(s.hw), yB: r2(s.yB), yT: r2(s.yT), rb, rt, fi, fl, ri, rl: 1.2, nose, mz: r2(mz), mb: r2(mb), mt: r2(mt), minWall: r2(N - c), thick, pilotY: r2((s.yB + (ymin - c)) / 2), screws, xF: r2(xF), xR: r2(xR), ymin, ymax, zmax, zc: r2(zc) };
}

/** Smallest distance of the parts' bottom ('b') or top ('t') corners to the outline. */
function cornerDist(body, which, sec) {
  let m = Infinity;
  const mid = (sec.yB + sec.yT) / 2;
  for (const p of body) {
    if (p.pts) { for (const [y, z] of p.pts) if ((which === 'b') === (y <= mid)) m = Math.min(m, inwardDistance(z, y, sec)); continue; } // E5: outline points on that half of the section
    const [, , y0, y1, z0, z1] = p.box; for (const z of [z0, z1]) m = Math.min(m, inwardDistance(z, which === 'b' ? y0 : y1, sec));
  }
  return m;
}

/**
 * The envelope a level gives, from the parts alone (no build): x from the front wall to the rear plane, y and z from the section.
 * `style` adds the snout of the tapered body. Returns { mm: [L, H, W], cm3, plan }.
 */
export function envelopeOf(pcb, opts) {
  const plan = compactPlan(pcb, opts);
  const L = plan.xR - plan.xF + (opts.style === 'bullet' ? plan.nose : 0), H = plan.yT - plan.yB, W = 2 * plan.hw;
  return { mm: [L, H, W].map((v) => Math.round(v * 10) / 10), cm3: Math.round((L * H * W) / 100) / 10, plan };
}

/** What sets each size: the part that reaches furthest. */
export function limitingParts(pcb) {
  const { parts, body } = partBoxes(pcb);
  const by = (list, f, pick) => { let best = null; for (const p of list) { const v = f(p); if (!best || pick(v, best.v)) best = { name: p.name, v }; } return best; };
  const first = by(parts, (p) => p.box[0], (a, b) => a < b), last = by(parts, (p) => p.box[1], (a, b) => a > b);
  const zc = (Math.min(...parts.map((p) => p.box[4])) + Math.max(...parts.map((p) => p.box[5]))) / 2;
  const wide = by(parts, (p) => Math.max(Math.abs(p.box[4] - zc), Math.abs(p.box[5] - zc)), (a, b) => a > b);
  const tall = by(body, (p) => p.box[3], (a, b) => a > b), low = by(body, (p) => p.box[2], (a, b) => a < b);
  // the width is the span across z: the part at each side sets it (the one farthest from the middle alone does not measure it)
  const side0 = by(parts, (p) => p.box[4], (a, b) => a < b), side1 = by(parts, (p) => p.box[5], (a, b) => a > b);
  return { front: first, rear: last, width: wide, side0, side1, tall, low };
}

/**
 * The front and rear chamfers of the stock table (level 0): 1.2 and 0.8 mm, less where a part that goes through its opening ends too near one of them
 * for the wall the exact check asks for. `sec` = { hw, yB, yT, rb, rt, fl, xF, xR, zc }. Returns { fi, ri }.
 */
export function stockChamfers(pcb, { clearance }, { hw, yB, yT, rb, rt, fl, xF, xR, zc }) {
  const thru = partBoxes(pcb).parts.filter((p) => p.through); let fi = 1.2, ri = 0.8;
  const list = thru.map((p) => {
    const d = p.through, a = 'xyz'.indexOf(d[1]), hi = d[0] === '+', n = clearance + p.extra, b = p.box.slice(); b[4] -= zc; b[5] -= zc;
    const face = a === 0 ? (hi ? xR : xF) : a === 1 ? (hi ? yT : yB) : (hi ? hw : -hw);
    if (hi) b[2 * a + 1] = Math.max(b[2 * a + 1], face - n); else b[2 * a] = Math.min(b[2 * a], face + n);
    return { n, p: { ...p, box: b, pts: undefined } };
  });
  const ok = (t) => list.every(({ n, p }) => minSkin([p], t) >= n - 1e-6), at = (f, r) => monolithTable({ hw, yB, yT, rb, rt, fi: f, fl, ri: r }, xF, xR);
  if (list.length && !ok(at(fi, ri))) { for (fi of [1.2, 1.0, 0.8, 0.6, 0.4, 0.2, 0]) if (ok(at(fi, 0))) break; for (ri of [0.8, 0.6, 0.4, 0.2, 0]) if (ok(at(fi, ri))) break; }
  return { fi, ri };
}
