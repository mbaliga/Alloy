// Snap-fit architecture (milestone E4): the clamshell's two halves (split at the board's top face, lip on the base, groove in the lid, the
// board held by edge clamps at its corners) held together by cantilever snaps instead of screws. Tool-free.
//
// Each snap is a beam standing on the base's floor in an end margin (in front of or behind the parts), close to a side wall. At its top a hook
// reaches out towards the wall; the lid carries a catch (a ledge on its inner wall) just under the hook. As the lid goes on, the catch rides
// down the hook's 45-degree ramp, bends the beam inwards by the undercut, and the hook springs back over the catch. The beam's length is sized
// from the material's allowable strain with the constant-section cantilever formula
//
//     strain at assembly = 1.5 * t * y / L^2      (t thickness in the direction it bends, y the deflection = the undercut, L the free length)
//
// so L >= sqrt(1.5 t y / strain_allowed). It is an estimate: a printed beam is not the ideal beam of the formula (layers, the hook, the root).
//
// Frame as the sleeve (generate.js): x = length, y = up, z = width. The base is returned as `shell` and the lid as `cap`.
//
//   snapPlan(pcb, enc, st, ref) -> { snaps, need: { front, rear, dyTop }, notes, Lmin, limit }   (pure numbers)
//   generateSnap(k, pcb, enc, ctx) -> as generateClamshell, with plan.snaps and architecture 'snap'
//
// enc.snap (from the enclosure's spec.snap, written by design_enclosure): { limit, material, quality, t?, L?, undercut? }. t, L and undercut
// exist so a deliberately stiff or short snap can be tried; the checks catch it.
import { frameOf, stationsFor, componentBox } from './generate.js';
import { clamshellPlan, generateClamshell, stationAt, inSection, shrink, cutoutBoxes, boardOf, ccOf, CLAM } from './clamshell.js';

/** Fixed rules of the snaps, in mm. */
export const SNAP = {
  t: 1.2, // beam thickness in the direction it bends: three 0.4 mm lines
  b: 4, // beam width along x
  undercut: 0.5, // how far the hook reaches over the catch = how far the beam bends at assembly
  c: 0.3, // clearance between the beam and the catch
  g: 0.2, // gap between the hook and the lid's inner wall
  hf: 0.6, // the flat of the hook (its underside is flat, its top a 45-degree ramp)
  ledgeH: 1.2, // height of the catch on the lid
  gy: 0.2, // gap between the hook and the catch under it
  top: 0.3, // room over the hook, under the lid
  end: 0.5, // room between a beam and the end wall or the parts
  minUndercut: 0.3, // the smallest engagement the check accepts
  maxPlay: 0.6, // the most the hook may stand over its catch (more, and the lid lifts)
};

const r2 = (v) => Math.round(v * 100) / 100;
const up1 = (v) => Math.ceil(v * 10 - 1e-9) / 10;
const KEYS = ['hb', 'ht', 'yb', 'yt', 'rb', 'rt', 'zc'];
/** The section of the outer body at x (stations are linear between). */
const sectionAt = (st, x) => ({ x, ...Object.fromEntries(KEYS.map((k) => [k, stationAt(st, x, k) || 0])) });

/** Strain at assembly of a constant-section rectangular cantilever (estimate). */
export const snapStrain = (t, y, L) => (1.5 * t * y) / (L * L);
/** The shortest beam that keeps the strain at assembly within `limit`. */
export const snapLength = (t, y, limit) => Math.sqrt((1.5 * t * y) / limit);

/** The lowest y (from the floor up) where a point at lateral v is inside the inner section, and the highest one (with `inset`). */
function floorAt(s, v) { for (let y = s.yb; y < s.yt; y += 0.02) if (inSection(s, y, v, 0)) return y; return null; }
function ceilingAt(s, v, inset) { for (let y = s.yt; y > s.yb; y -= 0.02) if (inSection(s, y, v, inset)) return y; return null; }

/**
 * Where the snaps go and how long they are. Pure: numbers only, so design_enclosure can size the case before the kernel runs and the
 * generator builds exactly what was planned.
 */
export function snapPlan(pcb, enc, st, ref) {
  const sp = enc.snap || {}, w = enc.wall, notes = [];
  const board = boardOf(pcb);
  if (!board) throw new Error('the two halves are made round the board, and there is none among the parts. Undo to bring it back, or say "one-piece case"');
  const bb = board.box, yp = bb[3];
  const limit = Number.isFinite(sp.limit) && sp.limit > 0 ? sp.limit : null;
  const t = Number.isFinite(sp.t) ? sp.t : SNAP.t, y = Number.isFinite(sp.undercut) ? sp.undercut : SNAP.undercut, u = y + SNAP.c;
  const Lmin = limit ? up1(snapLength(t, y, limit)) : null;
  const Lwant = Number.isFinite(sp.L) ? sp.L : Lmin;
  const comps = (pcb.components || []).map((c) => [componentBox(c), ccOf(pcb, enc, c)]);
  // the parts and the corner clamps (their fences stand CLAM.fence outside the board's clearance, the lid's pads over them run up to the top)
  const bcc = ccOf(pcb, enc, board);
  const cavFront = Math.min(...comps.map(([b, cc]) => b[0] - cc), bb[0] - bcc - CLAM.fence), cavRear = Math.max(...comps.map(([b, cc]) => b[1] + cc), bb[1] + bcc + CLAM.fence);
  const n = st.length, xa = st[0].x, xb = st[n - 1].x;
  // the margin each end needs: the beam, with room to the end wall (where the full section starts) and to the parts
  // A beam stands on the base's floor: where the floor of a tapered end rises past the parting plane it is the lid's, and a beam there would run through it.
  const onBase = (x) => { const s = sectionAt(st, x), inn = shrink(s, w), v = Math.min(s.hb, s.ht) - w - u - SNAP.g; return Math.max(floorAt(inn, v - t) ?? Infinity, floorAt(inn, v) ?? Infinity) <= yp + 1e-6; };
  const foot = (x, end, dir) => { for (let i = 0, q = x; dir * (end - q) >= -1e-9; q = x + dir * 0.1 * ++i) if (onBase(q)) return q; return x; }; // nowhere on the way: the plan says what it finds at x
  const fHi = cavFront - SNAP.end, fLo = foot(Math.max(xa + w, st[1].x) + SNAP.end, Math.max(fHi, st[Math.min(2, n - 1)].x), 1);
  const rLo = cavRear + SNAP.end, rHi = foot(Math.min(xb - w, st[n - 2].x) - SNAP.end, Math.min(rLo, st[Math.max(n - 3, 0)].x), -1);
  const need = { front: r2(Math.max(0, fLo + SNAP.b - fHi)), rear: r2(Math.max(0, rLo + SNAP.b - rHi)), dyTop: 0 };
  const lipTop = yp + CLAM.lipH + CLAM.lipGap; // the lid's wall is full above this (under it the groove takes half)
  const cuts = cutoutBoxes(pcb, ref);
  const snaps = [];
  if (!limit) notes.push('no allowable snap strain for the base material: the snaps cannot be sized');
  else if (need.front > 0.001 || need.rear > 0.001) notes.push(`the end margins are too short for the snaps (front needs ${need.front} mm more, rear ${need.rear} mm)`);
  else {
    for (const [end, x0] of [['front', (fLo + fHi - SNAP.b) / 2], ['rear', (rLo + rHi - SNAP.b) / 2]]) {
      const x1 = x0 + SNAP.b, xm = (x0 + x1) / 2;
      const S = [sectionAt(st, x0), sectionAt(st, x1)], inner = S.map((s) => shrink(s, w)), zc = S[0].zc;
      const vi = Math.min(...S.map((s) => Math.min(s.hb, s.ht))) - w; // the inner wall face, the nearer one where the section changes
      const viOut = Math.max(...S.map((s) => Math.max(s.hb, s.ht))) - w;
      const vb = vi - u - SNAP.g; // the beam's outer face
      for (const [side, sgn] of [['right', 1], ['left', -1]]) {
        const name = `${end} ${side}`;
        // the free length starts where the beam leaves the floor (the floor rises in the corner fillet)
        const fl = inner.map((s) => Math.max(floorAt(s, vb - t) ?? Infinity, floorAt(s, vb) ?? Infinity));
        const yFloor = Math.max(...fl);
        if (!Number.isFinite(yFloor) || vb - t - y - 0.2 < 0.5) { notes.push(`no room for the ${name} snap: the section is too narrow there`); continue; }
        const beside = Math.max(...inner.map((s) => floorAt(s, vb + SNAP.c) ?? Infinity)), foot = Number.isFinite(beside) && beside > yFloor + 0.1 ? beside : yFloor; // a large corner radius fills the gap next to the beam further up: the beam is only free above that
        const yLedgeMin = lipTop + 0.2;
        const yc = r2(Math.max(foot + Lwant, yLedgeMin + SNAP.ledgeH + SNAP.gy)); // the hook's flat underside
        const L = Number.isFinite(sp.L) ? sp.L : r2(yc - foot), yRoot = r2(yc - L);
        const yHook = r2(yc + SNAP.hf + u), yl1 = r2(yc - SNAP.gy), yl0 = r2(yl1 - SNAP.ledgeH);
        // room over the hook: its ramp tip and its outer corner stay `top` under the lid's inner surface (raise the top when they do not)
        for (const s of inner) for (const [py, pv] of [[yHook, vb], [yc + SNAP.hf, vb + u]]) {
          const c = ceilingAt(s, pv, SNAP.top) ?? Math.min(s.yt - SNAP.top - 1, ceilingAt(s, pv, 0.15) ?? Infinity); // the hook's outer corner runs nearer to the side wall than `top`: there the rounding of the lid is what it must clear
          need.dyTop = Math.max(need.dyTop, py - c);
        }
        // an opening (a connector's cut-out) where the snap stands takes the snap out
        const zr = [vb - t - y - 0.2, viOut + w].map((v) => zc + sgn * v), zlo = Math.min(...zr), zhi = Math.max(...zr);
        const hit = cuts.find((c) => c[0] < x1 + 0.3 && c[1] > x0 - 0.3 && c[4] < zhi + 0.3 && c[5] > zlo - 0.3 && c[2] < yHook + 0.3 && c[3] > yFloor - 1);
        if (hit) { notes.push(`no ${name} snap: a connector opening is there`); continue; }
        snaps.push({ name, end, side, sgn, x0: r2(x0), x1: r2(x1), xm: r2(xm), zc, vi: r2(vi), viOut: r2(viOut), vb: r2(vb), t, u: r2(u), y, b: SNAP.b,
          yFloor: r2(yFloor), yRoot, yc, yHook, yl0, yl1, L: r2(L), strain: limit ? snapStrain(t, y, L) : null, fz: [r2(zlo), r2(zhi)], fx: [r2(x0), r2(x1)] });
      }
    }
  }
  need.dyTop = r2(Math.max(0, need.dyTop));
  if (snaps.length && snaps.length < 2) notes.push('only one snap fits: one snap cannot hold the lid');
  return { snaps, need, notes, Lmin, limit, t, y };
}

/** The clamshell settings the snap-fit builds on: edge clamps, no screws, no mounting holes used. */
export const snapClamshell = (enc) => ({ ...(enc.clamshell || {}), holes: [], noScrews: true });

export function generateSnap(k, pcb, enc, ctx = {}) {
  const warnings = [];
  const warn = (m) => { warnings.push(m); ctx.warn && ctx.warn(m); };
  const T0 = Date.now();
  const stage = (name, fn) => { try { return fn(); } catch (e) { throw new Error(`snap-fit ${name}: ${e && e.message ? e.message : 'geometry operation failed'}`); } };
  if (!(enc.wall >= CLAM.minWall - 1e-9)) throw new Error(`snap-fit: the wall is ${enc.wall} mm; the lip and groove need at least ${CLAM.minWall} mm (set wall to ${CLAM.minWall} or more)`);
  const ref = frameOf(pcb, enc), style = enc.style || 'monolith', st = stationsFor(enc, ref, style);
  const plan = snapPlan(pcb, enc, st, ref);
  for (const nt of plan.notes) warn(nt);
  if (plan.need.dyTop > 0.01) warn(`the top is ${plan.need.dyTop} mm too low for the snap hooks; run design_enclosure with architecture snap to size it`);
  // the two halves, the lip and groove and the corner clamps: the clamshell's, with no screws
  const encC = { ...enc, clamshell: snapClamshell(enc) };
  const gen = generateClamshell(k, pcb, encC, { ...ctx, warn: () => {} });
  warnings.push(...gen.warnings); for (const m of gen.warnings) ctx.warn && ctx.warn(m);
  const cav = gen.cavity, outer = gen.outer, yOut = k.bounds(outer).min[1];
  let base = gen.shell, lid = gen.cap;
  const beams = [], catches = [];
  for (const s of plan.snaps) {
    const Z = (v) => s.zc + s.sgn * v, y0 = yOut - 0.5; // the beam starts inside the floor; it is clipped to the outer body
    // beam and hook in the (y, z) plane, run along x: up the inner face, out along the flat, up the 45-degree ramp, back across the top
    beams.push(k.prism('x', [[y0, Z(s.vb - s.t)], [y0, Z(s.vb)], [s.yc, Z(s.vb)], [s.yc, Z(s.vb + s.u)], [s.yc + SNAP.hf, Z(s.vb + s.u)], [s.yHook, Z(s.vb)], [s.yHook, Z(s.vb - s.t)]], s.x0, s.x1));
    if (s.yRoot > s.yFloor + 0.01) { const z = [Z(s.vb - s.t - 1), Z(s.vb)]; beams.push(k.box(s.x0, s.x1, y0, s.yRoot, Math.min(...z), Math.max(...z))); } // a root block when the beam is set shorter
    const zc = [Z(s.vb + SNAP.c), Z(s.viOut + enc.wall / 2)];
    catches.push(k.box(s.x0, s.x1, s.yl0, s.yl1, Math.min(...zc), Math.max(...zc)));
  }
  if (beams.length) base = stage('snap beams', () => base.fuse(k.fuseAll(beams).intersect(outer).cut(cav)));
  if (catches.length) lid = stage('snap catches', () => lid.fuse(k.fuseAll(catches).intersect(outer).cut(cav)));
  const timings = { ...gen.timings, snaps: Date.now() - T0 };
  return { ...gen, shell: base, cap: lid, warnings, timings, plan: { ...gen.plan, snaps: plan.snaps, snap: { Lmin: plan.Lmin, limit: plan.limit, t: plan.t, y: plan.y } }, architecture: 'snap' };
}
