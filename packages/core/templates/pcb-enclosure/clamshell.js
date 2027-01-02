// Clamshell architecture (milestone E3): the enclosure in two halves split on a parting plane at the board's top face, a lip on the base
// and a groove in the lid, and screws. A board with mounting holes is screwed through them: a standoff under each hole in the base (with a
// counterbore for the screw head from below) and a boss over it in the lid that the screw threads into. A board without mounting holes is
// held by edge clamps at its corners (an L-shaped fence and a pad under each corner in the base, a pad over it in the lid), and screws in
// the end margins hold the two halves together.
//
// Frame as the sleeve (generate.js): x = length, y = up, z = width. The base is returned as `shell` and the lid as `cap`, so the bodies keep
// their names (Shell, Cap) and everything that reads them keeps working.
//
//   clamshellPlan(pcb, enc, st, ref) -> { mode, yp, board, bolts, clamps, lip, need: { dyTop, dyBottom }, margin, blocked, notes, unused, skipped }   (pure numbers)
//   generateClamshell(k, pcb, enc, ctx) -> { shell, cap, outer, keepouts, xFront, xRear, stations, warnings, timings, plan, architecture }
//
// enc.clamshell (from the enclosure's spec.clamshell, written by design_enclosure): { holes: [{ x, z, d, name }], lipH, lipGap, bossR, screwL }.
// Every number past `holes` is optional; lipGap, bossR and screwL exist so a deliberately bad value can be tried, and the checks catch it.
// widen ({ mm, side, ends, by }, CC-4b) records that sizeClamshell made the case wider so the case screws fit beside an opening through an end wall.
import { FASTENERS, CLEARANCE_CLASS, coord, componentBox, frameOf, stationsFor, keepoutShapes, cellPrism, offcutsGone } from './generate.js';
import { cutCells, cellDepth } from './cells.js';
import { partExtra } from '../../src/part-overrides.js';

/** Fixed rules of the clamshell, in mm. */
export const CLAM = {
  lipH: 1.5, lipGap: 0.2, // lip height on the base; the gap between the lip and the lid's groove, on every side
  endZone: 0.4, // a mounting hole holds an end of the case when it lies within this share of the board's length from it
  minWall: 1.6, // the lip and the groove each take half a wall: under 1.6 mm a half is too thin to print
  topSkin: 1.0, // material left over the end of a screw pilot, so the pilot never opens through the top
  tipGap: 0.5, // the pilot runs this far past the screw's tip
  headGap: 0.2, // the head's counterbore is this much deeper than the head
  plinthWall: 1.0, // wall round the counterbore
  bossWall: 1.2, // the boss wall the check asks for round a pilot, over the engaged length
  grip: 0.5, // what holds the board (corner clamps, screw columns) keeps this much off the parts at most, however roomy the case is: with the room of a roomy case round each part nothing would be left of it
  clampReach: 3, // a corner clamp reaches this far over the board
  fence: 1.2, // the corner fence's thickness
  minClear: 0.1, // the smallest lip gap the lip check accepts
  slopeClear: 0.115, // the gap kept square to the wall where the wall slopes steeply (a tapered nose): lipGap is measured across the section, and is narrower square to a slope
};
export const SCREW_LENGTHS = [3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 25, 30];
export const NOMINAL = { M2: 2, 'M2.5': 2.5, M3: 3 };
export const HEAD_H = { M2: 1.6, 'M2.5': 2.0, M3: 2.4 }; // pan head heights

/** The screw for a mounting hole of this diameter (mm), or null when the hole is too small for an M2. */
export const fastenerForHole = (d) => (d >= 3.2 ? 'M3' : d >= 2.7 ? 'M2.5' : d >= 2.2 ? 'M2' : null);

const r2 = (v) => Math.round(v * 100) / 100;

/** A station value at x: the loft is ruled, so it is linear between two stations. */
export function stationAt(st, x, key) {
  if (x <= st[0].x) return st[0][key];
  for (let i = 1; i < st.length; i++) {
    if (x <= st[i].x) { const a = st[i - 1], b = st[i], t = b.x - a.x > 1e-9 ? (x - a.x) / (b.x - a.x) : 1; return a[key] + t * (b[key] - a[key]); }
  }
  return st[st.length - 1][key];
}

export const boardOf = (pcb) => (pcb.components || []).find((c) => c.role === 'board' && c.box) || null;
export const ccOf = (pcb, enc, comp) => enc.clearance * (CLEARANCE_CLASS[comp.clearance || 'normal'] ?? 1) + partExtra(pcb, comp);

/** Every cut-out as { name, box } (resolved coordinates, box = [x0, x1, y0, y1, z0, z1]). */
export function cutoutList(pcb, ref) {
  const out = [];
  for (const co of pcb.cutouts || []) {
    if (co.shape === 'cylinder') {
      const ax = co.axis || 'x', ce = co.center.map((v) => coord(v, ref)), h = co.length / 2;
      const lo = ce.map((v, i) => ('xyz'[i] === ax ? v - h : v - co.r)), hi = ce.map((v, i) => ('xyz'[i] === ax ? v + h : v + co.r));
      out.push({ name: co.name || 'opening', box: [lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]] });
    } else if (co.box) out.push({ name: co.name || 'opening', box: co.box.map((v) => coord(v, ref)) });
  }
  return out;
}
/** Every cut-out as a box in the x-z plane (resolved coordinates), for keeping screws away from the openings. */
export const cutoutBoxes = (pcb, ref) => cutoutList(pcb, ref).map((c) => c.box);
/** The name of an opening as the log says it ("port: PAD" -> "PAD"). */
const openingName = (n) => String(n || 'opening').replace(/^port:\s*/, '');
const circleHitsRect = (x, z, r, b) => { const dx = Math.max(b[0] - x, 0, x - b[1]), dz = Math.max(b[4] - z, 0, z - b[5]); return dx * dx + dz * dz < r * r; };

/** Is the point (y, v) inside the filleted trapezoid of polySection (v measured from the centre line), with `inset` mm to spare? */
export function inSection(s, y, v, inset) {
  const P = [[s.yb, -s.hb], [s.yb, s.hb], [s.yt, s.ht], [s.yt, -s.ht]], Rr = [s.rb, s.rb, s.rt, s.rt];
  if (y < s.yb + inset || y > s.yt - inset) return false;
  const hw = s.hb + (s.ht - s.hb) * (y - s.yb) / (s.yt - s.yb);
  if (Math.abs(v) > hw - inset) return false;
  for (let i = 0; i < 4; i++) { // the same corner construction as polySection: outside the arc but inside the corner triangle is outside
    const p = P[i], a = P[(i + 3) % 4], b = P[(i + 1) % 4];
    let d1 = [a[0] - p[0], a[1] - p[1]], d2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
    d1 = d1.map((q) => q / l1); d2 = d2.map((q) => q / l2);
    const th = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    let r = Rr[i], t = r / Math.tan(th / 2);
    const tmax = Math.min(l1, l2) * 0.49;
    if (t > tmax) { t = tmax; r = t * Math.tan(th / 2); }
    if (r < 1e-6) continue;
    let bis = [d1[0] + d2[0], d1[1] + d2[1]]; const bl = Math.hypot(...bis); bis = bis.map((q) => q / bl);
    const c = [p[0] + bis[0] * r / Math.sin(th / 2), p[1] + bis[1] * r / Math.sin(th / 2)];
    const q = [y - p[0], v - p[1]], u1 = q[0] * d1[0] + q[1] * d1[1], u2 = q[0] * d2[0] + q[1] * d2[1];
    if (u1 < t && u2 < t && Math.hypot(y - c[0], v - c[1]) > r - inset) return false;
  }
  return true;
}

/**
 * Does a ring of radius r around (x, z) stay inside the outer body from y0 to y1? Sampled round the ring and up its height, each point
 * against the section at its own x. ytMin is the top the sizing will give (a raised top only widens the section near the top).
 */
function ringInside(st, x, z, r, y0, y1, ytMin) {
  const xa = st[0].x, xb = st[st.length - 1].x, keys = ['hb', 'ht', 'yb', 'yt', 'rb', 'rt', 'zc'];
  for (let i = 0; i < 32; i++) {
    const px = x + r * Math.cos((i * Math.PI) / 16), pz = z + r * Math.sin((i * Math.PI) / 16);
    if (px < xa + 0.05 || px > xb - 0.05) return false;
    const s = Object.fromEntries(keys.map((k) => [k, stationAt(st, px, k) || 0]));
    s.yt = Math.max(s.yt, ytMin);
    for (let j = 0; j <= 4; j++) if (!inSection(s, y0 + ((y1 - y0) * j) / 4, pz - s.zc, 0.05)) return false;
  }
  return true;
}

/** The y levels and the screw of one bolt. */
function boltLevels(b, st, cs, yp, board) {
  const f = FASTENERS[b.fastener], d = NOMINAL[b.fastener], headH = HEAD_H[b.fastener];
  const yb = stationAt(st, b.x, 'yb'), yt = stationAt(st, b.x, 'yt');
  const bossR = Number.isFinite(cs.bossR) ? cs.bossR : r2(1.2 * d);
  const plinthR = r2(f.headR + CLAM.plinthWall);
  const ySplitBase = b.kind === 'board' ? board[2] : yp, ySplitTop = b.kind === 'board' ? board[3] : yp;
  const yHS = yb + headH + CLAM.headGap; // the head seats here (the counterbore opens through the bottom)
  const pilotTop = yt - CLAM.topSkin;
  const needL = ySplitTop + 2 * d - yHS;
  const L = Number.isFinite(cs.screwL) ? cs.screwL : (SCREW_LENGTHS.find((l) => l >= needL - 1e-9) ?? null);
  const tip = L == null ? null : yHS + L;
  return { ...b, d, headH, pilotR: f.pilotR, clearR: f.clearR, headR: f.headR, bossR, plinthR, yb, yt, ySplitBase, ySplitTop, yHS, pilotTop, L, tip, E: tip == null ? null : tip - ySplitTop };
}

/**
 * Where the screws and clamps go and how long the screws are. Pure: numbers only, so design_enclosure can size the case before the kernel runs
 * and the generator builds exactly what was planned.
 */
export function clamshellPlan(pcb, enc, st, ref) {
  const cs = enc.clamshell || {}, w = enc.wall, notes = [];
  const board = boardOf(pcb);
  if (!board) throw new Error('the two halves are made round the board, and there is none among the parts. Undo to bring it back, or say "one-piece case"');
  const bb = board.box, yp = bb[3];
  const lip = { h: Number.isFinite(cs.lipH) ? cs.lipH : CLAM.lipH, g: Number.isFinite(cs.lipGap) ? cs.lipGap : CLAM.lipGap };
  const holes = Array.isArray(cs.holes) ? cs.holes : [];
  const usable = [], unused = []; // unused: the holes that take no screw, each with its reason
  for (const [hi, h] of holes.entries()) {
    const skip = (reason) => unused.push({ name: h.name || `hole ${hi + 1}`, reason });
    const fa = fastenerForHole(+h.d);
    if (!fa) { skip(`too small for an M2 screw (${h.d} mm, needs 2.2)`); notes.push(`mounting hole ${h.name || ''} (${h.d} mm) is too small for an M2 screw: not used`.replace('  ', ' ')); continue; }
    if (!(h.x > bb[0] && h.x < bb[1] && h.z > bb[4] && h.z < bb[5])) { skip('not on the board'); notes.push(`mounting hole ${h.name || ''} is not on the board: not used`.replace('  ', ' ')); continue; }
    // a part (with its clearance) over or under the hole leaves no room for the boss or the standoff
    const bR = Number.isFinite(cs.bossR) ? cs.bossR : r2(1.2 * NOMINAL[fa]);
    const inWay = (pcb.components || []).find((c) => c !== board && c.role !== 'board' && (() => { const b = componentBox(c), cc = ccOf(pcb, enc, c); return circleHitsRect(+h.x, +h.z, bR + 0.1, [b[0] - cc, b[1] + cc, b[2], b[3], b[4] - cc, b[5] + cc]); })());
    if (inWay) { skip(`covered by ${inWay.name}, no room for a screw boss`); notes.push(`mounting hole ${h.name || ''} is covered by ${inWay.name}: no room for a screw boss there, not used`.replace('  ', ' ')); continue; }
    const cand = { kind: 'board', name: h.name || `hole ${usable.length + 1}`, x: +h.x, z: +h.z, fastener: fa, holeD: +h.d };
    // the boss and its wall have to stay inside the case: a hole hard against a rounded corner leaves the boss open to the outside
    const lv = boltLevels(cand, st, cs, yp, bb);
    if (lv.tip != null && !ringInside(st, lv.x, lv.z, lv.pilotR + CLAM.bossWall + 0.1, lv.ySplitTop, lv.tip, lv.tip + CLAM.tipGap + CLAM.topSkin)) {
      skip('too close to the outer wall for a screw boss');
      notes.push(`mounting hole ${h.name || ''} is too close to the case's outer wall for a screw boss with a ${CLAM.bossWall} mm wall: not used`.replace('  ', ' '));
      continue;
    }
    usable.push(cand);
  }
  // the board's own holes close the case only when they lie at both ends of it: screws at one end leave the other, where the plugs are pushed in, to the lip alone
  const len = bb[1] - bb[0], xs = usable.map((b) => b.x), spread = xs.length >= 2 && Math.min(...xs) < bb[0] + CLAM.endZone * len && Math.max(...xs) > bb[1] - CLAM.endZone * len;
  const mode = !cs.noScrews && spread ? 'holes' : 'clamps'; // cs.noScrews (E4 snap-fit): edge clamps and no screws at all
  if (mode === 'clamps' && xs.length >= 2 && !cs.noScrews) for (const b of usable) unused.push({ name: b.name, reason: 'screws at one end only would leave the other end loose' });
  if (mode === 'clamps' && usable.length === 1 && !cs.noScrews) notes.push('only one usable mounting hole: one screw cannot locate the board, so it is held by edge clamps');
  if (mode === 'clamps' && usable.length === 1 && !cs.noScrews) unused.push({ name: usable[0].name, reason: 'one screw alone cannot locate the board' });
  let bolts = [], clamps = [], margin = 0; const blocked = []; // blocked: the ends where an opening takes a case screw's place
  const fastener = FASTENERS[enc.fastener] ? enc.fastener : 'M2';
  if (mode === 'holes') bolts = usable;
  else {
    // edge clamps at the board's corners
    const cc = ccOf(pcb, enc, board), a = CLAM.clampReach, t = CLAM.fence;
    for (const [sx, sz, nm] of [[-1, -1, 'front left'], [-1, 1, 'front right'], [1, -1, 'rear left'], [1, 1, 'rear right']]) {
      const fx = sx < 0 ? [bb[0] - cc - t, bb[0] + a] : [bb[1] - a, bb[1] + cc + t];
      const fz = sz < 0 ? [bb[4] - cc - t, bb[4] + a] : [bb[5] - a, bb[5] + cc + t];
      const inner = [sx < 0 ? bb[0] : bb[1] - a, sx < 0 ? bb[0] + a : bb[1], sz < 0 ? bb[4] : bb[5] - a, sz < 0 ? bb[4] + a : bb[5]]; // the part of the pad over the board
      clamps.push({ name: nm, fx, fz, over: inner });
    }
    // screws in the end margins hold the halves: one margin of 2 boss radii + 1 mm in front of the parts and one behind them
    if (!cs.noScrews) {
    const d = NOMINAL[fastener], bossR = Number.isFinite(cs.bossR) ? cs.bossR : r2(1.2 * d), plinthR = r2(FASTENERS[fastener].headR + CLAM.plinthWall);
    margin = r2(2 * bossR + 1);
    const boxes = (pcb.components || []).map((c) => [componentBox(c), ccOf(pcb, enc, c)]);
    // a part that goes out through an end wall does not push that end's screws out with it: they stand beside its opening (clear, below)
    const goes = (c, d) => c.opening === d && (pcb.cutouts || []).some((q) => q.name === `port: ${c.name}`), ends = (d) => { const l = (pcb.components || []).map((c, i) => [c, boxes[i]]).filter(([c]) => !goes(c, d)).map(([, q]) => q); return l.length ? l : boxes; };
    const cavFront = Math.min(...ends('-x').map(([b, cc2]) => b[0] - cc2)), cavRear = Math.max(...ends('+x').map(([b, cc2]) => b[1] + cc2));
    const cuts = cutoutList(pcb, ref), xa = st[0].x, xb = st[st.length - 1].x;
    const yLow = stationAt(st, 0, 'yb') + HEAD_H[fastener] + CLAM.headGap + 0.8; // the plinth (head counterbore) stays under this
    // a screw position is clear of an opening when the boss misses it, and the plinth too where the opening reaches that low
    const hits = (x, z, b) => circleHitsRect(x, z, bossR + 0.3, b) || (b[2] < yLow && circleHitsRect(x, z, plinthR + 0.3, b));
    const clear = (x, z) => !cuts.some((c) => hits(x, z, c.box));
    const widen = cs.widen && Number.isFinite(cs.widen.mm) && cs.widen.mm > 0 ? cs.widen : null, widened = []; // widen: set by sizeClamshell (CC-4b)
    for (const [end, x] of [['front', cavFront - bossR - 0.5], ['rear', cavRear + bossR + 0.5]]) {
      const zc = stationAt(st, x, 'zc'), hb = stationAt(st, x, 'hb'), ht = stationAt(st, x, 'ht');
      // the head seats on the flat of the floor, the pilot stays under the flat of the top, the boss stands inside the wall
      const zMax = Math.min(hb - stationAt(st, x, 'rb') - FASTENERS[fastener].headR - 0.2, ht - stationAt(st, x, 'rt') - bossR, hb - w - bossR - 0.3);
      const cand = zMax >= plinthR + 0.5 ? [zc - zMax, zc + zMax] : [zc];
      let pick = cand.filter((z) => clear(x, z));
      if (!pick.length && cand.length > 1 && clear(x, zc)) pick = [zc];
      if (pick.length < cand.length) {
        // which openings take the room, and whether one runs out through this end wall (then sizeClamshell widens the case for the screws)
        const by = cuts.filter((c) => cand.some((z) => hits(x, z, c.box)));
        const through = by.filter((c) => (end === 'rear' ? c.box[1] >= xb - 1e-6 : c.box[0] <= xa + 1e-6));
        blocked.push({ end, through: through.length > 0, by: [...new Set((through.length ? through : by).map((c) => openingName(c.name)))], screws: pick.length, positions: cand.length });
      } else if (widen && (widen.ends || []).includes(end)) widened.push(end);
      if (!pick.length) notes.push(`no screw in the ${end} margin: a connector opening takes the room, so the lip alone holds the halves at that end`);
      else if (pick.length < cand.length) notes.push(`${end} margin: ${cand.length - pick.length} screw position${cand.length - pick.length > 1 ? 's' : ''} left out, a connector opening is there`);
      pick.forEach((z, i) => bolts.push({ kind: 'case', name: `${end} ${i + 1}`, x: r2(x), z: r2(z), fastener }));
    }
    if (widened.length) { const by = widen.by || []; notes.push(`the case is ${widen.mm} mm wider (${widen.side} mm each side) so the ${widened.join(' and ')} case screws fit beside the ${by.join(' and ') || 'connector'} opening${by.length > 1 ? 's' : ''}`); }
    }
  }
  bolts = bolts.map((b) => boltLevels(b, st, cs, yp, bb));
  // what the station table has to give for these screws: room for the counterbore under the board, and pilot depth over the tip
  let dyBottom = 0, dyTop = 0;
  for (const b of bolts) dyBottom = Math.max(dyBottom, b.yHS + 1.0 - b.ySplitBase);
  for (const b of bolts) if (b.tip != null) dyTop = Math.max(dyTop, b.tip + CLAM.tipGap + CLAM.topSkin - b.yt);
  return { mode, yp, board: bb, bolts, clamps, lip, margin, blocked, need: { dyTop: r2(Math.max(dyTop, 0)), dyBottom: r2(Math.max(dyBottom, 0)) }, notes, unused, skipped: +cs.skipped || 0, fastener };
}

/** Section values of one station, shrunk by d (the closed inset, without the sleeve's move of the end stations). */
export const shrink = (s, d) => ({ x: s.x, hb: s.hb - d, ht: s.ht - d, yb: s.yb + d, yt: s.yt - d, rb: Math.max(s.rb - d, 0.4), rt: Math.max(s.rt - d, 0.4), zc: s.zc || 0 });

/**
 * How much further, per station, the lip and its groove each stand off the middle of the wall so that the gap between them is still CLAM.slopeClear
 * square to a wall that slopes along x. Zero on a straight body and on any slope that lipGap already covers. At most a quarter of the wall, so a lip is
 * always left: a steeper table than that fails the lip check, which is the truth.
 */
export function lipSlack(st, wall, gap) {
  const stretch = (a, b) => { const dx = Math.max(Math.abs(b.x - a.x), 1e-6), d = (key) => Math.abs((b[key] || 0) - (a[key] || 0)); return Math.hypot(1, (Math.max(d('hb'), d('ht')) + d('zc')) / dx, Math.max(d('yb'), d('yt')) / dx); };
  const of = (k) => Math.min(Math.max((CLAM.slopeClear * k - gap) / 2, 0), wall / 4);
  // the ends of the lip are square cuts `wall / 2` inside the case, so a chamfer shorter than that is not in it
  const xa = st[0].x + wall / 2, xb = st[st.length - 1].x - wall / 2;
  const seg = st.slice(1).map((b, i) => (b.x <= xa || st[i].x >= xb ? 0 : of(stretch(st[i], b))));
  return st.map((_, i) => Math.max(seg[i - 1] || 0, seg[i] || 0));
}

/**
 * Where the wall leans outwards over the parting plane (the underside of a tapered nose), a lip that follows it stands under the lid's wall, and the lid could not come straight
 * down. There the lip keeps to what it covers at the parting plane, so it rises straight; where that would leave less than LIP_MIN of it, it is left off and the faces meet plain.
 * st: the lip's outer stations; inner: the void's; x from xa to xb. Returns [{ x0, x1, pts: the outline kept, [x, z], or null }]: the stretches of the length that need it.
 */
const LIP_MIN = 0.4, LEAN = 0.05;
export function straightLip(st, inner, xa, xb, yp, h) {
  const KEYS = ['hb', 'ht', 'yb', 'yt', 'rb', 'rt', 'zc'], sec = (l, x) => Object.fromEntries(KEYS.map((k) => [k, stationAt(l, x, k) || 0]));
  const half = (s, y) => { if (!inSection(s, y, 0, 0)) return 0; let a = 0, b = Math.max(s.hb, s.ht); for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (inSection(s, y, m, 0)) a = m; else b = m; } return a; };
  const at = (x) => { const o = sec(st, x), n = sec(inner, x), low = half(o, yp + 1e-3), high = Math.max(...[0.25, 0.5, 0.75, 1].map((q) => half(o, yp + h * q))), left = low - half(n, yp + h); return { x, zc: o.zc, low, lean: high - low > LEAN, keep: low > 0 && (left >= LIP_MIN) }; };
  const n = Math.max(2, Math.ceil((xb - xa) / 0.5)), row = Array.from({ length: n + 1 }, (_, i) => at(xa + ((xb - xa) * i) / n)), out = [];
  for (let i = 0; i <= n; i++) {
    if (!row[i].lean) continue; let j = i; while (j < n && row[j + 1].lean) j++;
    const x0 = i ? row[i - 1].x : xa - 1, x1 = j < n ? row[j + 1].x : xb + 1, kept = row.slice(i, j + 1).filter((q) => q.keep), few = kept.filter((_, q) => q % 2 === 0 || q === kept.length - 1);
    if (few.length) { const f = few[0], l = few[few.length - 1]; if (f === row[i]) few.unshift({ ...f, x: x0 - 1 }); if (l === row[j]) few.push({ ...l, x: x1 + 1 }); }
    out.push({ x0, x1, pts: few.length > 1 ? [...few.map((q) => [q.x, q.zc + q.low - 0.02]), ...few.slice().reverse().map((q) => [q.x, q.zc - q.low + 0.02])] : null }); i = j;
  }
  return out;
}

/** True when the lip goes all the way round under this table: nowhere does the wall lean out so far over the parting plane that straightLip leaves it off. */
export function lipWhole(st, wall, yp, { h = CLAM.lipH, g = CLAM.lipGap } = {}) {
  const reach = wall / 2 + g / 2, slack = lipSlack(st, wall, g), n = st.length;
  return straightLip(st.map((s, i) => shrink(s, reach + slack[i])), st.map((s) => shrink(s, wall)), st[0].x + reach, st[n - 1].x - reach, yp, h).every((q) => q.pts);
}
/** `top`: the space over a part ends there (the underside of a lid that slides). Cavities as the sleeve's, but closed: nothing runs out of the rear, and the board's cavity has no clearance in y (it rests on the supports). */
export function clamCavities(k, pcb, enc, ref, top = Infinity) {
  const c = enc.clearance, yB = enc.yBottom, out = [];
  for (const comp of pcb.components || []) {
    const cc = c * (CLEARANCE_CLASS[comp.clearance || 'normal'] ?? 1) + partExtra(pcb, comp), b = componentBox(comp);
    if (comp.kind === 'cylinder') { const cy = comp.cyl; out.push(k.cyl(cy.axis || 'x', cy.r + cc, cy.a0 - cc, cy.a1 + cc, cy.c[0], cy.c[1])); continue; }
    let [x0, x1, y0, y1, z0, z1] = b;
    x0 -= cc; x1 += cc; z0 -= cc; z1 += cc;
    if (comp.role !== 'board') { y0 -= cc; y1 = Math.max(y1, Math.min(y1 + cc, top)); }
    if (comp.insert === 'bottom') y0 = yB - 1;
    out.push(k.box(x0, x1, y0, y1, z0, z1));
    if (comp.edgeSlot) { const es = comp.edgeSlot; out.push(k.box(x0, x1, es.y[0], es.y[1], b[4] - cc - es.depth, b[5] + cc + es.depth)); }
  }
  for (const co of pcb.cutouts || []) {
    if (co.shape === 'cylinder') {
      const ax = co.axis || 'x', ce = co.center.map((v) => coord(v, ref));
      const rest = ['x', 'y', 'z'].filter((q) => q !== ax).map((q) => ce['xyz'.indexOf(q)]);
      out.push(k.cyl(ax, co.r, ce['xyz'.indexOf(ax)] - co.length / 2, ce['xyz'.indexOf(ax)] + co.length / 2, rest[0], rest[1]));
    } else out.push(k.box(...co.box.map((v) => coord(v, ref))));
  }
  return out;
}

/**
 * The closed body the two-part architectures are cut from (E3, shared by E4): the outer loft, minus the inner void and every cavity (parts,
 * openings), with any keep regions and the cell texture. `plain`: [y0, y1], a band of the walls without cells. The halves are taken from it. The operations run in the clamshell's own order.
 */
export function closedBody(k, pcb, enc, st, ref, { stage, warn, ctx = {}, plain = null, top = Infinity }) {
  const style = enc.style || 'monolith', w = enc.wall;
  const outer = stage('outer body', () => k.loftStations(st));
  const ob = k.bounds(outer), X0 = ob.min[0] - 5, X1 = ob.max[0] + 5, Y0 = ob.min[1] - 5, Y1 = ob.max[1] + 5, Z0 = ob.min[2] - 5, Z1 = ob.max[2] + 5;
  const xa = st[0].x, xb = st[st.length - 1].x;
  // a closed inset of the outer body: the section shrunk by d, and the ends moved in by d
  // `slack`: more of it per station, for the lip and the groove (lipSlack)
  const closed = (d, slack = null) => k.loftStations(st.map((s, i) => shrink(s, d + (slack ? slack[i] : 0)))).intersect(k.box(xa + d, xb - d, Y0, Y1, Z0, Z1));
  const voidS = stage('inner void', () => closed(w));
  let whole = outer;
  for (const keep of pcb.keep || []) { // regions kept from an original part, as in the sleeve
    const src = ctx.sources && ctx.sources[keep.source];
    if (!src) { warn(`keep "${keep.name}": source "${keep.source}" is not loaded; region skipped`); continue; }
    for (const b of keep.boxes || []) {
      let pc; try { pc = src.intersect(k.box(...b.map((v) => coord(v, ref)))); } catch (e) { warn(`keep "${keep.name}" region failed: ${e.message}`); continue; }
      const next = whole.fuse(pc); if (next.solids.length) whole = next; else warn(`keep "${keep.name}": a region could not be merged`);
    }
  }
  whole = stage('subtract void', () => whole.cut(voidS));
  const cavity = stage('cavity shapes', () => k.fuseAll(clamCavities(k, pcb, enc, ref, top)));
  const grip = enc.clearance > CLAM.grip ? stage('grip shapes', () => k.fuseAll(clamCavities(k, pcb, { ...enc, clearance: CLAM.grip }, ref, top))) : cavity;
  whole = stage('subtract cavity', () => whole.cut(cavity));
  let cells = null;
  if (style === 'cell') { // the cell texture of the sleeve, on the whole body before the split
    const made = stage('texture', () => cutCells(k, whole, { enc, ref, st, outer, plain, inner: (d) => k.loftStations(st.map((s) => shrink(s, d))), prism: (c, h) => cellPrism(k, c, h), warn }));
    whole = made.body; cells = made.cells;
  }
  return { outer, ob, X0, X1, Y0, Y1, Z0, Z1, xa, xb, closed, voidS, cavity, grip, whole, cells };
}

export function generateClamshell(k, pcb, enc, ctx = {}) {
  const warnings = [];
  const warn = (m) => { warnings.push(m); ctx.warn && ctx.warn(m); };
  const T0 = Date.now(), timings = {};
  const lap = (n) => { timings[n] = Date.now() - T0; };
  const stage = (name, fn) => { try { const r = fn(); lap(name); return r; } catch (e) { throw new Error(`clamshell ${name}: ${e && e.message ? e.message : 'geometry operation failed'}`); } };
  if (!(enc.wall >= CLAM.minWall - 1e-9)) throw new Error(`clamshell: the wall is ${enc.wall} mm; the lip and groove need at least ${CLAM.minWall} mm (set wall to ${CLAM.minWall} or more)`);
  const ref = frameOf(pcb, enc), style = enc.style || 'monolith', w = enc.wall;
  const st = stationsFor(enc, ref, style);
  const plan = clamshellPlan(pcb, enc, st, ref);
  for (const n of plan.notes) warn(n);
  if (plan.need.dyTop > 0.01) warn(`the top is ${plan.need.dyTop} mm too low for the screws to reach two diameters into the lid; run design_enclosure with architecture clamshell to size it`);
  if (plan.need.dyBottom > 0.01) warn(`the floor is ${plan.need.dyBottom} mm too high for the screw heads; run design_enclosure with architecture clamshell to size it`);
  const { yp, lip } = plan;
  // the lid is only half a wall thick beside the lip: a cell there would cut through it, so the pattern leaves that band plain
  const skin = w / 2 - lip.g / 2 - cellDepth(enc).depth, plain = skin < 0.6 ? [yp - 0.2, yp + lip.h + lip.g + 0.4] : null;
  const body = closedBody(k, pcb, enc, st, ref, { stage, warn, ctx, plain }); // the closed body, with every cavity and the texture cut
  const { outer, ob, X0, X1, Y0, Y1, Z0, Z1, closed, voidS, cavity, grip } = body;
  const whole = body.whole;
  // supports: screw columns and corner clamps, clipped to the outer body; the cavities (parts, openings) are taken out of them
  const baseSup = [], lidSup = [], lidKeep = []; // lidKeep: the lid's supports grown by the lip gap, taken out of the lip
  for (const b of plan.bolts) {
    baseSup.push(k.cyl('y', b.plinthR, b.yb - 1, b.yHS + 0.8, b.x, b.z));
    baseSup.push(k.cyl('y', b.bossR, b.yHS, b.ySplitBase, b.x, b.z));
    lidSup.push(k.cyl('y', b.bossR, b.ySplitTop, b.yt + 1, b.x, b.z));
    lidKeep.push(k.cyl('y', b.bossR + lip.g, yp - 1, b.yt + 1, b.x, b.z));
  }
  const bb = plan.board;
  for (const c of plan.clamps) {
    baseSup.push(k.box(c.fx[0], c.fx[1], ob.min[1] - 1, bb[3], c.fz[0], c.fz[1]));
    lidSup.push(k.box(c.fx[0], c.fx[1], bb[3], ob.max[1] + 1, c.fz[0], c.fz[1]));
    lidKeep.push(k.box(c.fx[0] - lip.g, c.fx[1] + lip.g, yp - 1, ob.max[1] + 1, c.fz[0] - lip.g, c.fz[1] + lip.g));
  }
  const below = k.box(X0, X1, Y0, yp, Z0, Z1), above = k.box(X0, X1, yp, Y1, Z0, Z1);
  let base = stage('base half', () => whole.intersect(below));
  let lid = stage('lid half', () => whole.intersect(above));
  if (baseSup.length) base = stage('base supports', () => base.fuse(k.fuseAll(baseSup).intersect(outer).cut(grip).intersect(below)));
  if (lidSup.length) lid = stage('lid supports', () => lid.fuse(k.fuseAll(lidSup).intersect(outer).cut(grip).intersect(above)));
  // lip on the base (the inner part of the wall, standing above the parting plane) and the groove in the lid that takes it, with the gap g all round
  const slab = (y0, y1) => k.box(X0, X1, y0, y1, Z0, Z1);
  const slack = lipSlack(st, w, lip.g);
  let lipRing = stage('lip', () => closed(w / 2 + lip.g / 2, slack).cut(voidS).intersect(slab(yp, yp + lip.h)).cut(cavity));
  const reach = w / 2 + lip.g / 2, straight = straightLip(st.map((s, i) => shrink(s, reach + slack[i])), st.map((s) => shrink(s, w)), body.xa + reach, body.xb - reach, yp, lip.h);
  for (const q of straight) lipRing = stage('straight lip', () => { const slabHere = k.box(q.x0, q.x1, yp - 0.5, yp + lip.h + 1, Z0, Z1); return lipRing.cut(q.pts ? slabHere.cut(k.prism('y', q.pts, yp - 1, yp + lip.h + 2)) : slabHere); });
  if (lidKeep.length) lipRing = stage('lip clear of the lid supports', () => lipRing.cut(k.fuseAll(lidKeep)));
  base = stage('join lip', () => base.fuse(lipRing));
  // screw holes: a counterbore from below and a clearance hole in the base, a pilot in the lid
  const baseTools = [], lidTools = [];
  for (const b of plan.bolts) {
    baseTools.push(k.cyl('y', b.headR, b.yb - 2, b.yHS, b.x, b.z));
    baseTools.push(k.cyl('y', b.clearR, b.yHS - 0.01, b.ySplitBase + 0.01, b.x, b.z));
    lidTools.push(k.cyl('y', b.pilotR, b.ySplitTop - 0.01, b.pilotTop, b.x, b.z));
  }
  if (baseTools.length) base = stage('screw holes', () => k.cutMany(base, baseTools));
  // The groove keeps the void in it at first: the lid has none of it left, and two cuts along one slanted face can leave a film between them. Where that
  // does not give one sound lid (a boss close to the corner meets the void's own faces), the void is taken out of the groove before it is cut.
  // A boss or clamp pad that reaches into the wall keeps its full section either way: the groove stops at it (the lip stops g short of it).
  const half = lid, sound = (s) => s.solids?.length === 1 && k.isValid(s) !== false;
  const grooved = (ring) => {
    const groove = lidSup.length ? stage('groove clear of the lid supports', () => ring.cut(k.fuseAll(lidSup))) : ring, cut = stage('cut groove', () => half.cut(groove));
    return offcutsGone(k, lidTools.length ? stage('screw pilots', () => k.cutMany(cut, lidTools)) : cut);
  };
  const ring = stage('groove', () => closed(w / 2 - lip.g / 2, slack.map((v) => -v)).intersect(slab(yp - 0.001, yp + lip.h + lip.g)));
  let made = null; try { made = grooved(ring); } catch (_) { /* the second way decides */ }
  if (!made || !sound(made)) { const again = grooved(ring.cut(voidS)); if (!made || sound(again)) made = again; }
  lid = made;
  base = offcutsGone(k, base);
  return { shell: base, cap: lid, outer, keepouts: keepoutShapes(k, pcb), xFront: ref.xFront, xRear: ref.xRear, stations: st, warnings, timings, plan, cells: body.cells, architecture: 'clamshell', cavity, leans: straight.length > 0 }; // cavity: for the snap-fit (E4), which builds on these halves
}
