// B-rep checks for the OCCT kernel path: a port of the deterministic enclosure checker (interference, wall to every part,
// emitter beam clear, contacts exposed, switch travel free, rear insertion path, build volume) plus metrics (volume,
// envelope, overhang share, mass). Everything is exact B-rep geometry (booleans and BRepExtrema distances) except the
// overhang share, which is area-weighted over the tessellation, and the optional global min-wall estimate, which is sampled.
//
//   enclosureScorecard(k, gen, pcb, enc, opts) -> { variant, checks: [{check, pass, detail}], metrics, pass }
//
// The scorecard has the same shape as the reference checker's JSON, so a design loop and a person read the same thing.
import { cellRow } from '../../../core/templates/pcb-enclosure/cells.js';
import { componentBox, coord, CLEARANCE_CLASS, insetStations, outlinePrism, outlineOf } from '../../../core/templates/pcb-enclosure/generate.js';
import { inwardDistance } from '../../../core/templates/pcb-enclosure/compact.js';
import { estimateMinWall } from '../../../core/src/checks.js';
import { partExtra, portOverride } from '../../../core/src/part-overrides.js';
import { edgeConnectors, staysInside } from '../../../core/src/port-edges.js'; import { sealedConnectors, inTheWay } from '../../../core/src/device.js';
import { advises } from '../../../core/src/labels.js';
import { hull2 } from '../../../core/src/part-shapes.js';
import { reachKind } from '../../../core/src/connector-depth.js';
import { plainMsg } from '../../../core/src/plain.js';
import { clamshellChecks } from './clamshell-checks.js'; // E3
import { snapChecks } from './snap-checks.js'; // E4
import { slideChecks } from './slide-checks.js'; // E4
import { SLIDE } from '../../../core/templates/pcb-enclosure/slide.js';
import { bedSize, BED_NAME, DENSITY } from '../../../core/src/tokens.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
export const MATERIALS = { pla: DENSITY.pla, petg: DENSITY.petg }; // g/cm³, packages/tokens/machines.json
export const OVERLAP_TOL = 0.01; // mm^3 of shared volume that counts as interference (touching faces give 0)

const vol = (k, s) => (s ? k.volume(s) : 0);
// A kernel exception while measuring is NOT "no overlap": it throws, and the row that asked reports it as one that could not be measured.
const overlapVol = (k, a, b) => {
  if (!a || !b) return 0;
  const x = a.intersect(b); return x.solids.length ? k.volume(x) : 0;
};
const unmeasured = (e) => `could not be measured: ${plainMsg(e, 'the kernel could not measure this shape')}`;

/** The bounding box of every face of a solid, measured once per solid. */
const faceBoxes = new WeakMap();
function boxesOf(k, outer) {
  let l = faceBoxes.get(outer);
  if (!l) { l = outer.faces.map((f) => ({ f, b: k.bounds(f) })); faceBoxes.set(outer, l); }
  return l;
}
/**
 * Min distance between a solid and the outer skin (every face of `outer`), exact (BRepExtrema). With the solid's own box (`box` = [x0,x1,y0,y1,z0,z1]) the faces
 * are taken nearest-box first and the search stops when the next face cannot be nearer than the best found, so only the faces around a part cost an exact distance.
 */
export function skinDistance(k, solid, outer, box) {
  let best = Infinity;
  if (!box) { for (const f of outer.faces) { const d = k.distance(solid, f); if (d < best) best = d; } return best; }
  const lb = (b) => Math.hypot(...[0, 1, 2].map((q) => Math.max(0, b.min[q] - box[2 * q + 1], box[2 * q] - b.max[q])));
  const order = boxesOf(k, outer).map((e) => ({ e, d: lb(e.b) })).sort((x, y) => x.d - y.d);
  for (const { e, d } of order) { if (d >= best) break; const dd = k.distance(solid, e.f); if (dd < best) best = dd; }
  return best;
}

/**
 * The part a wall is measured from when it goes through its opening (`dir`, e.g. '+x'): the part without the opening's own aperture. The aperture
 * is the part's own cross-section from `need` inside the outer skin over it outward (the face is where the outer body ends over that
 * cross-section), so by construction the part's end is `need` from that face and everything else (its sides, the skin around the opening,
 * corners and chamfers) is measured as for any part. A part that lies wholly in its aperture is measured from its cross-section at that depth.
 */
export function throughWallPart(k, part, dir, outer, need) {
  const a = 'xyz'.indexOf(dir[1]), hi = dir[0] === '+', bb = k.bounds(part), bo = k.bounds(outer);
  const col = [bb.min[0], bb.max[0], bb.min[1], bb.max[1], bb.min[2], bb.max[2]]; col[2 * a] = bo.min[a] - 1; col[2 * a + 1] = bo.max[a] + 1;
  const over = outer.intersect(k.box(...col));
  if (!over.solids.length) return part; // no skin over the part on that side
  const ob = k.bounds(over), face = hi ? ob.max[a] : ob.min[a], cut = col.slice(), at = hi ? face - need : face + need;
  if (hi) { cut[2 * a] = at; cut[2 * a + 1] = Math.max(face, bb.max[a]) + 1; } else { cut[2 * a] = Math.min(face, bb.min[a]) - 1; cut[2 * a + 1] = at; } // all of it that stands outside, however far
  if (hi ? bb.max[a] <= at : bb.min[a] >= at) return part; // the part stops short of the aperture: measured whole
  const rest = part.cut(k.box(...cut));
  if (rest.solids.length) return rest;
  const plate = [bb.min[0], bb.max[0], bb.min[1], bb.max[1], bb.min[2], bb.max[2]]; plate[2 * a] = hi ? at - 1e-3 : at; plate[2 * a + 1] = hi ? at : at + 1e-3;
  return k.box(...plate);
}

/** Overhang share of a shape for a print-up direction. Area-weighted over the tessellation. */
export function overhang(k, shape, up = [-1, 0, 0], { angle = 45, tol = 0.02, ang = 0.2 } = {}) {
  const m = k.meshOf(shape, tol, ang);
  const p = m.pos, ix = m.idx, T = ix.length / 3;
  const n = Math.hypot(...up); const u = up.map((v) => v / n);
  const sOf = (i) => p[i * 3] * u[0] + p[i * 3 + 1] * u[1] + p[i * 3 + 2] * u[2];
  let smin = Infinity; for (let i = 0; i < p.length / 3; i++) smin = Math.min(smin, sOf(i));
  // orientation: make the signed volume positive so normals point outward
  let sv = 0;
  for (let t = 0; t < T; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    sv += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  const sign = sv < 0 ? -1 : 1;
  let total = 0, over = 0;
  const lim = -Math.cos((angle * Math.PI) / 180);
  for (let t = 0; t < T; t++) {
    const a = ix[t * 3], b = ix[t * 3 + 1], c = ix[t * 3 + 2];
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const nx = (uy * vz - uz * vy) * sign, ny = (uz * vx - ux * vz) * sign, nz = (ux * vy - uy * vx) * sign;
    const len = Math.hypot(nx, ny, nz), ar = len / 2;
    if (ar < 1e-12) continue;
    total += ar;
    const cosd = (nx * u[0] + ny * u[1] + nz * u[2]) / len;
    const onBed = Math.max(sOf(a), sOf(b), sOf(c)) - smin < 0.05;
    if (cosd < lim && !onBed) over += ar;
  }
  return { share: total ? (over / total) * 100 : 0, area: over, total };
}

function boxOf(c) { return componentBox(c); }

/** The inner surface of the shell at x: the linear blend of the two stations either side (a ruled loft), as { hw, yB, yT, rb, rt, zc }; null where x is outside or a station is a trapezoid. */
function voidSection(vst, x) {
  if (x < vst[0].x - 1e-9 || x > vst[vst.length - 1].x + 1e-9) return null;
  let i = 0; while (i < vst.length - 2 && x > vst[i + 1].x) i++;
  const a = vst[i], b = vst[i + 1];
  if (Math.abs(a.hb - a.ht) > 1e-6 || Math.abs(b.hb - b.ht) > 1e-6) return null;
  const t = b.x === a.x ? 0 : Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x))), L = (u, v) => u + (v - u) * t;
  return { hw: L(a.hb, b.hb), yB: L(a.yb, b.yb), yT: L(a.yt, b.yt), rb: L(a.rb, b.rb), rt: L(a.rt, b.rt), zc: L(a.zc || 0, b.zc || 0) };
}
/** True when a box lies inside the inner surface by at least `margin` at every station it spans (each ruled segment is convex, so its two ends decide). */
export function boxInVoid(vst, b, margin = 0.05) {
  const xs = [b[0], b[1], ...vst.map((s) => s.x).filter((x) => x > b[0] && x < b[1])];
  for (const x of xs) {
    const s = voidSection(vst, x); if (!s) return false;
    for (const y of [b[2], b[3]]) for (const z of [b[4], b[5]]) if (inwardDistance(z - s.zc, y, s) < margin) return false;
  }
  return true;
}
function beamShape(k, comp, ref, emitter) {
  const cy = comp.cyl; if (!cy) return null;
  const ax = cy.axis || 'x', dir = emitter.direction || [-1, 0, 0];
  const sgn = dir['xyz'.indexOf(ax)] < 0 ? -1 : 1;
  const lens = sgn < 0 ? cy.a0 : cy.a1;
  const far = sgn < 0 ? ref.xFront - (emitter.reach ?? 8) : lens + (emitter.reach ?? 8);
  const a0 = sgn < 0 ? lens - 0.2 : lens + 0.2; // starts 0.2 mm ahead of the lens face
  return k.cyl(ax, emitter.beamR ?? 2.2, Math.min(a0, far), Math.max(a0, far), cy.c[0], cy.c[1]);
}

/**
 * @param k    ops (makeOps)
 * @param gen  result of generateEnclosure: { shell, cap, outer, keepouts, xFront, xRear, stations }
 * @param pcb  pcb block
 * @param enc  numeric enclosure params
 * @param opts { variant, bed:[x,y,z], bedName, bedMargin, density map, minWallSamples }
 */
export function enclosureScorecard(k, gen, pcb, enc, opts = {}) {
  const { shell, cap, outer, keepouts } = gen;
  const ref = { xFront: gen.xFront, xRear: gen.xRear };
  const R = { variant: opts.variant || enc.style, checks: [], metrics: {} };
  Object.defineProperty(R, 'timings', { value: {}, enumerable: false }); // milliseconds per stage: for the person measuring a slow design, not part of the scorecard (which stays deterministic)
  const T0 = Date.now(), lap = (n) => { R.timings[n] = Date.now() - T0; };
  let advice = null;
  const chk = (name, ok, detail, extra) => R.checks.push({ check: name, pass: !!ok, detail, ...(extra || {}) });
  const yB = enc.yBottom;
  const comps = pcb.components || [];
  const hit = (ko) => overlapVol(k, ko, shell) + overlapVol(k, ko, cap);

  // E5: with real part shapes (opts.shapes) each row measures the part's own solid ('shape'), else its outline prism ('outline') or its box ('box'), and says which
  const SAID = { shape: "the part's shape", outline: 'its outline', box: 'its box' };
  for (const c of comps) {
    const ko = keepouts[c.name], th = Date.now(), rs = opts.shapes ? opts.shapes[c.name] || { how: 'box' } : null, meas = rs && rs.shape ? rs.shape : ko;
    const said = rs ? ` (measured on ${SAID[rs.how] || rs.how}${rs.why ? `: ${rs.why}` : ''})` : '', tag = rs ? { measured: rs.how } : undefined;
    try { const v = hit(meas); R.timings.hit = (R.timings.hit || 0) + Date.now() - th; chk(`no interference: ${c.name}`, v <= OVERLAP_TOL, rs ? `${r2(v)} mm³ overlaps material${said}` : `${r2(v)} mm³ of the keep-out overlaps material`, tag); } catch (e) { chk(`no interference: ${c.name}`, false, unmeasured(e), tag); }
    if (c.exposed || !c.wall) continue; // exposed contacts are flush with the outside by design; no wall rule
    const need = enc.clearance + partExtra(pcb, c) + (c.wall.extra ?? 1.0);
    const minY = c.wall.minY != null ? c.wall.minY : yB + 0.05;
    const [x0, x1, y0, y1, z0, z1] = boxOf(c);
    let part = meas;
    if (y0 < minY) {
      if (rs && (rs.shape || meas !== ko || rs.how === 'outline')) { try { const cut = meas.cut(k.box(x0 - 1, x1 + 1, y0 - 1, minY, z0 - 1, z1 + 1)); part = cut.solids.length ? cut : k.box(x0, x1, minY, Math.max(y1, minY + 1e-3), z0, z1); } catch (e) { chk(`wall around ${c.name} >= ${need.toFixed(1)} mm`, false, unmeasured(e), tag); continue; } } // the part above minY: a boolean with a half-space box
      else part = c.kind === 'cylinder' ? ko : k.box(x0, x1, minY, Math.max(y1, minY + 1e-3), z0, z1);
    }
    const ts = Date.now();
    // a Sticks-out part goes through its opening: measured without the opening's own aperture (throughWallPart), so the skin around the opening
    // must still keep `need` from the part everywhere else (CR-1 8a; a port closed on request has no aperture and is measured whole)
    const thru = c.stick && c.opening && !(portOverride(pcb, c.name) || {}).remove;
    let d, how = 'exact distance to the outer skin';
    try {
      const tp = thru ? throughWallPart(k, part, c.opening, outer, need) : part;
      if (tp !== part) how = `exact distance to the outer skin outside its ${c.opening} opening`;
      const tb = tp === part ? null : k.bounds(tp);
      d = skinDistance(k, tp, outer, tb ? [tb.min[0], tb.max[0], tb.min[1], tb.max[1], tb.min[2], tb.max[2]] : tp === ko || tp === meas ? [x0, x1, y0, y1, z0, z1] : [x0, x1, minY, Math.max(y1, minY + 1e-3), z0, z1]);
    } catch (e) { R.timings.skin = (R.timings.skin || 0) + Date.now() - ts; chk(`wall around ${c.name} >= ${need.toFixed(1)} mm`, false, unmeasured(e), tag); continue; }
    R.timings.skin = (R.timings.skin || 0) + Date.now() - ts;
    // a sliding lid comes down to maxLift over the tallest part, however much room is asked for: over the parts the lid's own rule holds, and below that band the full one
    let ok = d >= need - 1e-3, over = '';
    if (!ok && enc.architecture === 'slide' && d >= need - Math.max(0, enc.clearance - SLIDE.maxLift) - 0.031) {
      try {
        const top = k.bounds(outer).max[1] - need, lo = Math.max(y0, minY), below = part.cut(k.box(x0 - 1, x1 + 1, top, Math.max(y1, top) + 1, z0 - 1, z1 + 1));
        const e = !below.solids.length ? Infinity : skinDistance(k, below, outer, [x0, x1, lo, Math.max(Math.min(y1, top), lo + 1e-3), z0, z1]);
        if (e >= need - 1e-3) { ok = true; over = `, up to the lid, which is kept close so the board can't lift${Number.isFinite(e) ? `; ${r2(e)} mm to the walls` : ''}`; }
      } catch (_) { /* judged on the plain distance */ }
    }
    chk(`wall around ${c.name} >= ${need.toFixed(1)} mm`, ok, `min ${r2(d)} mm (${how}${rs ? `; ${said.slice(2, -1)}` : ''})${over}`, tag);
  }

  // a body of its own next to the case (a clip, a half the shell was split into) may not run through a part either
  if (opts.others && opts.others.length) {
    const through = [], unmO = [];
    for (const o of opts.others) for (const c of comps) { try { const v = overlapVol(k, (opts.shapes && opts.shapes[c.name] && opts.shapes[c.name].shape) || keepouts[c.name], o.shape); if (v > OVERLAP_TOL) through.push(`${o.name} overlaps ${c.name} by ${r2(v)} mm³`); } catch (e) { unmO.push(`${o.name} and ${c.name} (${unmeasured(e)})`); } }
    chk('the other bodies are clear of the parts', !through.length && !unmO.length, [...through, ...unmO].join('; ') || opts.others.map((o) => o.name).join(', '));
  }

  lap('parts');
  // every part that sticks out has an opening that EXITS: a probe the part's own cross-section (shrunk 0.2 mm so a hole sized part + pad always
  // contains it), run from the part's tip straight out past the far side of all body material (the shell and the cap, however deep the body is
  // there), must meet no material. A channel that stops short of the outer surface fails and says how far in the part's tip is.
  // A port closed on request (set_port remove) is reported as closed, not as a fault.
  const edges = edgeConnectors(pcb), sealed = sealedConnectors(pcb).filter((s) => !edges.some((e) => e.comp.name === s.name)).map((s) => (staysInside(pcb, comps.find((c) => c.name === s.name)) ? { ...s, why: 'kept inside' } : s)), missed = sealed.filter((s) => !s.why), chosen = sealed.filter((s) => s.why);
  if (edges.length || sealed.length) {
    const shut = [], asked = [], unm = [], hidden = [];
    const far = (() => { const bs = [shell, cap].filter(Boolean).map((s) => k.bounds(s)); return bs.length ? { min: [0, 1, 2].map((q) => Math.min(...bs.map((b) => b.min[q])) - 1), max: [0, 1, 2].map((q) => Math.max(...bs.map((b) => b.max[q])) + 1) } : null; })();
    for (const { comp, dir } of edges) {
      if ((portOverride(pcb, comp.name) || {}).remove) { asked.push(comp.name); continue; }
      const front = comp.stick && !comp.mouth && inTheWay(pcb, comp, dir); if (front) { hidden.push(`${comp.name} ${dir} behind ${front.name}`); continue; } // a hole in the wall that another part stands in front of
      const [x0, x1, y0, y1, z0, z1] = comp.box, s = 0.2, a = 'xyz'.indexOf(dir[1]), hi = dir[0] === '+';
      const tip = comp.box[2 * a + (hi ? 1 : 0)], end = far ? (hi ? Math.max(far.max[a], tip + 12) : Math.min(far.min[a], tip - 12)) : tip + (hi ? 12 : -12);
      const b = [x0 + s, x1 - s, y0 + s, y1 - s, z0 + s, z1 - s]; b[2 * a] = Math.min(tip, end); b[2 * a + 1] = Math.max(tip, end);
      try { const v = hit(k.box(...b)); if (v > OVERLAP_TOL) shut.push(`${comp.name} (${dir}, ${r2(v)} mm³ of body between its tip and the outside)`); } catch (e) { unm.push(`${comp.name} (${unmeasured(e)})`); }
    }
    const open = edges.length - shut.length - asked.length - unm.length - hidden.length;
    chk('every part that sticks out has an opening through the wall', shut.length === 0 && unm.length === 0 && !missed.length && !hidden.length,
      shut.length || unm.length || missed.length || hidden.length ? [hidden.length ? `behind another part: ${hidden.join(', ')}` : '', shut.length ? `closed: ${shut.join('; ')}` : '', missed.length ? `no opening: ${missed.map((s) => `${s.name} at the board's edge ${s.side}`).join(', ')}` : '', unm.length ? unm.join('; ') : ''].filter(Boolean).join('; ') : `${open} of ${edges.length} open${asked.length ? `; closed on request: ${asked.join(', ')}` : ''}${edges.length ? ` (${edges.map((e) => `${e.comp.name} ${e.dir}`).join(', ')})` : ''}${chosen.length ? `; no opening, as it was marked Inside: ${chosen.map((s) => s.name).join(', ')}` : ''}`);
    // nor is it when the connector sits at the end of a tunnel: how far in each one is, against what reaches it (connector-depth.js). Measured on the body.
    const plugged = opts.reach && far ? edges.filter((e) => e.comp.box && reachKind(e.comp) && !(portOverride(pcb, e.comp.name) || {}).remove) : [];
    if (plugged.length) {
      const deep = [], own = [], ok = [], unmD = [], skin = [shell, cap].filter(Boolean);
      for (const { comp, dir } of plugged) {
        const a = 'xyz'.indexOf(dir[1]), hi = dir[0] === '+', tip = comp.box[2 * a + (hi ? 1 : 0)], b = comp.box.slice(), m = 4; // the wall round the opening, 4 mm about the part
        for (const q of [0, 1, 2]) if (q !== a) { b[2 * q] -= m; b[2 * q + 1] += m; } b[2 * a] = hi ? tip : far.min[a]; b[2 * a + 1] = hi ? far.max[a] : tip; if (!(b[2 * a + 1] - b[2 * a] > 0.02)) { ok.push(`${comp.name} 0`); continue; }
        const depthIn = (q) => { let f = null; for (const body of skin) { const x = body.intersect(k.box(...q)); if (!x.solids.length) continue; const bb = k.bounds(x); f = f == null ? (hi ? bb.max[a] : bb.min[a]) : hi ? Math.max(f, bb.max[a]) : Math.min(f, bb.min[a]); } return f == null ? 0 : Math.max(0, r1(hi ? f - tip : tip - f)); };
        let d, l;
        try {
          d = depthIn(b); l = opts.reach(comp, d);
          if (l.deep) { // a wall stands on two sides of its opening at least; an ear or a foot on one side of it is not a tunnel
            const sides = []; for (const q of [0, 1, 2]) if (q !== a) for (const e of [0, 1]) { const s = b.slice(), o = 3 - a - q; s[2 * o] = comp.box[2 * o]; s[2 * o + 1] = comp.box[2 * o + 1]; s[2 * q + 1 - e] = comp.box[2 * q + e]; if (s[2 * q + 1] - s[2 * q] > 0.02) sides.push(depthIn(s)); }
            sides.sort((x, y) => y - x); if (sides.length > 1 && sides[1] < d) { d = sides[1]; l = opts.reach(comp, d); }
          }
        } catch (e) { unmD.push(`${comp.name} (${unmeasured(e)})`); continue; }
        (l.deep ? (l.own ? own : deep) : ok).push(l.deep ? `${comp.name} is ${d} mm inside the outer face, and ${l.why}` : `${comp.name} ${d}`);
      }
      if (deep.length || unmD.length) chk('connectors close enough to the outside to plug in', false, [...deep, ...unmD].join('; ')); // a row of its own only when it fails; the depths stand on the opening's row
      if (own.length) advice = () => chk('connectors that sit deep in this kind of case', false, `${own.join('; ')}. The board or the shape of the case holds ${own.length > 1 ? 'them' : 'it'} there: check that your plug reaches`, { severity: 'advisory' }); // the last row, so the others keep their numbers
      if (ok.length) { const row = R.checks.findLast((c) => c.check === 'every part that sticks out has an opening through the wall'); row.detail += `; inside the outer face by, in mm: ${ok.join(', ')}`; }
    }
    // an opening that exits is not enough: a Sticks-out contact whose tip sits behind the outer surface does not stick out (round 19 Q9: pogo pins 1.6 mm
    // below the surface, behind holes, cannot reach a charger). Measured on the body: the outermost material in a column around the part's
    // cross-section (its opening plus the wall around it) against the tip. More than 0.5 mm below it fails, with the depth and what holds the face out.
    const sticks = edges.filter((e) => e.comp.stick && e.comp.flushTip && !(portOverride(pcb, e.comp.name) || {}).remove); // contacts and parts set to Sticks out by hand (assembly-design.js flushTip); a receptacle is reached through its opening
    if (sticks.length && far) {
      const deep = new Map(), unmS = []; let worst = -Infinity;
      for (const { comp, dir } of sticks) {
        const a = 'xyz'.indexOf(dir[1]), hi = dir[0] === '+', tip = comp.box[2 * a + (hi ? 1 : 0)], m = 1.5, b = comp.box.slice();
        for (const q of [0, 1, 2]) if (q !== a) { b[2 * q] -= m; b[2 * q + 1] += m; }
        b[2 * a] = far.min[a]; b[2 * a + 1] = far.max[a];
        let face = null;
        for (const body of [shell, cap]) { if (!body) continue; try { const x = body.intersect(k.box(...b)); if (!x.solids.length) continue; const bb = k.bounds(x), f = hi ? bb.max[a] : bb.min[a]; face = face == null ? f : hi ? Math.max(face, f) : Math.min(face, f); } catch (e) { unmS.push(`${comp.name} (${unmeasured(e)})`); } }
        if (face == null) continue;
        const r = r1(hi ? face - tip : tip - face); worst = Math.max(worst, r);
        if (r > 0.5) { const key = `${dir}|${comp.recessBy || ''}`, g = deep.get(key) || { dir, r: 0, names: [], by: comp.recessBy, many: comp.recessN > 1, gap: comp.recessGap }; g.names.push(comp.name); g.r = Math.max(g.r, r); deep.set(key, g); }
      }
      const why = (g) => (!g.by ? 'the body there' : g.gap != null ? `${g.by} ${g.many ? 'end' : 'ends'} ${r1(g.gap)} mm short of the face: ${g.many ? 'their' : 'its'} space and the wall` : `${g.by} ${g.many ? 'reach' : 'reaches'} as far`);
      chk('Sticks-out tips flush or proud', deep.size === 0 && unmS.length === 0, deep.size || unmS.length
        ? [...[...deep.values()].map((g) => `${g.names.sort((p, q) => p.localeCompare(q, undefined, { numeric: true })).join(', ')} ${g.r.toFixed(1)} mm below the outer surface on ${g.dir} (${why(g)})`), ...unmS].join('; ')
        : `${sticks.length} of ${sticks.length} at or past the outer surface${worst > 0 ? ` (deepest ${worst.toFixed(1)} mm in)` : ''}`);
    }
  }

  for (const c of comps) if (c.emitter) {
    const beam = beamShape(k, c, ref, c.emitter);
    const nm = `${c.name} aperture clear (r ${c.emitter.beamR ?? 2.2} beam)`;
    try { const v = beam ? hit(beam) : 0; chk(nm, v <= OVERLAP_TOL, `${r2(v)} mm³ of the beam path is blocked`); } catch (e) { chk(nm, false, unmeasured(e)); }
  }
  for (const c of comps) if (c.exposed) {
    const dir = c.exposed.dir || c.exposed || '-y';
    const [x0, x1, y0, y1, z0, z1] = boxOf(c);
    const probe = k.box(x0 + 0.01, x1 - 0.01, yB - 1.5, yB + 0.2, z0 + 0.01, z1 - 0.01);
    const nm = `${c.exposed.label || c.name + ' contacts'} exposed`;
    try { const v = hit(probe); chk(nm, v <= OVERLAP_TOL, `${r2(v)} mm³ blocked on the ${dir} face`); } catch (e) { chk(nm, false, unmeasured(e)); }
  }
  for (const c of comps) if (c.paddle) {
    const [x0, x1, , , z0, z1] = boxOf(c), s = c.paddle.shrink || [0.3, 0.5];
    const probe = k.box(x0 + s[0], x1 - s[0], yB - 0.5, (c.paddle.upTo ?? 0.0), z0 + s[1], z1 - s[1]);
    const nm = `${c.paddle.label || c.name + ' paddle slot'} free`;
    try { const v = hit(probe); chk(nm, v <= OVERLAP_TOL, `${r2(v)} mm³ blocked`); } catch (e) { chk(nm, false, unmeasured(e)); }
  }
  // the board and every part on it go into place along one straight line: out of a sleeve's rear, or up out of the lower half of a two-part case (which the lid
  // then comes down on). A part that keeps no way in for itself is swept like any other: it is there when the case is put together, whatever the design says of it.
  const twoPart = ['clamshell', 'snap', 'slide'].includes(enc.architecture), goes = comps.filter((c) => c.role !== 'keepout' && c.insert !== 'bottom');
  if (goes.length && !twoPart) {
    const s = sweptThrough(k, goes, [[shell, [1, 0, 0], ref.xRear - 0.05]]);
    chk(`rear insertion path clear (${goes.map((c) => c.name).join(', ')})`, !s.unm && !s.bad.length, s.unm || (s.bad.length ? `${s.bad.map((b) => `${b.name} meets ${r2(b.v)} mm³ of the case on its way in from the rear`).join('; ')}: the board can't go in. Design the case again, or take a two-part case` : '0 mm³ of material in the way of the sweep out of the rear'));
  }

  lap('openings');
  // every kept part is inside the shell: the exact interference of each wrapped solid (its real B-rep, not its box) with the shell, whose openings are already cut,
  // and the cap. Parts whose solid could not be matched are tested by their box and said so. A check that ran out of time says how far it got and does not pass the rest.
  if (opts.kept && opts.kept.length) {
    const t0 = Date.now(), budget = opts.keptBudgetMs ?? 45000, bad = [], unmK = []; let done = 0, boxed = 0, fast = 0;
    // A part whose box lies inside the inner surface of the loft at every station it spans, and inside a keep-out cavity (so no cradle sleeve or support
    // reaches it), cannot meet the wall: that is decided from the station table, no boolean. Every other part gets the exact boolean with the shell and the cap.
    let vst = null; const cavities = [];
    try {
      if (!(pcb.keep || []).length && gen.stations && gen.stations.length > 1) {
        vst = insetStations(gen.stations, enc.wall, ref);
        for (const c of comps) { if (c.outline && c.kind !== 'cylinder') continue; /* E5: an outline cavity is not its box: a part there gets the exact boolean */ const cc = enc.clearance * (CLEARANCE_CLASS[c.clearance || 'normal'] ?? 1) + partExtra(pcb, c), b = boxOf(c); cavities.push([b[0] - cc, c.insert === 'rear' ? Infinity : b[1] + cc, b[2] - cc, b[3] + cc, b[4] - cc, b[5] + cc]); }
      }
    } catch (_) { vst = null; }
    const anyCradle = comps.some((c) => c.cradle) || (pcb.supports || []).length > 0;
    const inCavity = (b) => !anyCradle || cavities.some((q) => b[0] >= q[0] - 1e-6 && b[1] <= q[1] + 1e-6 && b[2] >= q[2] - 1e-6 && b[3] <= q[3] + 1e-6 && b[4] >= q[4] - 1e-6 && b[5] <= q[5] + 1e-6);
    const grown = (b) => (opts.grown || []).some((g) => [0, 1, 2].every((q) => b[2 * q] < g[2 * q + 1] && g[2 * q] < b[2 * q + 1])); // a later feature added material there: the station table no longer says it is clear
    const noCradle = !comps.some((c) => c.cradle) && !(pcb.supports || []).length;
    for (const kp of opts.kept) {
      if (Date.now() - t0 > budget) break;
      if (vst && !opts.keptExact && !kp.stick && kp.box && !grown(kp.box) && (noCradle || inCavity(kp.box)) && boxInVoid(vst, kp.box)) { fast++; done++; continue; }
      done++; if (kp.byBox) boxed++;
      try {
        const v = hit(kp.shape);
        if (v > OVERLAP_TOL) { bad.push(`${kp.name} (${r2(v)} mm³ in the wall)`); continue; }
        if (kp.stick) continue; // a part that sticks out reaches through its opening by design: clear of the material is what it must be
        // not in the wall is not yet inside: the part must also lie within the closed outer body (a part moved clear of the shell touches no wall)
        const pv = vol(k, kp.shape), inV = outer ? overlapVol(k, kp.shape, outer) : pv;
        if (pv - inV > Math.max(OVERLAP_TOL, 1e-3 * pv)) bad.push(`${kp.name} (${r2(pv - inV)} mm³ outside the body)`);
      } catch (e) { unmK.push(`${kp.name} (${unmeasured(e)})`); }
    }
    const left = opts.kept.length - done, exact = done - fast;
    chk('Every kept part is inside', bad.length === 0 && unmK.length === 0 && left === 0, bad.length || unmK.length ? [bad.length ? `outside or in the wall: ${bad.slice(0, 8).join('; ')}${bad.length > 8 ? `; and ${bad.length - 8} more` : ''}` : '', unmK.length ? unmK.slice(0, 8).join('; ') + (unmK.length > 8 ? `; and ${unmK.length - 8} more` : '') : ''].filter(Boolean).join('; ') : left ? `${done} of ${opts.kept.length} kept parts checked before the time limit; the other ${left} were not checked` : `${done} kept parts checked: ${exact} exact (overlap with the shell and the cap)${fast ? `, ${fast} by the shell's inner surface (box corners at every station, 0.05 mm margin)` : ''}${boxed ? `; ${boxed} by their box (no solid to match)` : ''}`, { kept: opts.kept.length, checked: done, outside: bad.length, unmeasured: unmK.length, by_surface: fast });
  }

  lap('kept');
  // build volume: assembled envelope, oriented so the print-up direction is the bed's z
  const bb = (s) => k.bounds(s);
  const b0 = bb(shell), b1 = cap ? bb(cap) : b0;
  const mn = [0, 1, 2].map((i) => Math.min(b0.min[i], b1.min[i])), mx = [0, 1, 2].map((i) => Math.max(b0.max[i], b1.max[i]));
  const dims = mx.map((v, i) => v - mn[i]);
  const up = enc.print?.up || [-1, 0, 0];
  const ua = up.map(Math.abs).indexOf(Math.max(...up.map(Math.abs)));
  const bed = opts.bed || enc.bed || bedSize(), margin = opts.bedMargin ?? 5;
  const plate = dims.filter((_, i) => i !== ua).sort((a, b) => b - a), bedPlate = [bed[0], bed[1]].sort((a, b) => b - a);
  const fits = dims[ua] < bed[2] - margin && plate[0] < bedPlate[0] - margin && plate[1] < bedPlate[1] - margin;
  const bedLabel = bed[0] === bed[1] && bed[1] === bed[2] ? `${bed[0]}³` : bed.join('×');
  const stock = bedSize().every((v, i) => v === bed[i]), whose = opts.bedName || (stock ? enc.bedName || BED_NAME : 'your printer\'s'); // a bed someone set is not the default machine's, whatever its name was
  chk(`fits ${whose} build volume (${bedLabel})`, fits, `assembled envelope ${dims.map(r1).join(' × ')} mm${fits ? '' : dims[ua] <= bed[2] + 1e-3 && plate.every((v, i) => v <= bedPlate[i] + 1e-3) ? `: inside the ${bed.join(' × ')} mm the printer reaches, but this row keeps ${margin} mm of it free for a brim, so up to ${bed.map((v) => v - margin).join(' × ')} mm` : `, more than the ${bed.join(' × ')} mm the printer reaches`}`);

  lap('volume');
  // metrics
  const oh = overhang(k, shell, up);
  const vs = vol(k, shell), vc = vol(k, cap), vt = vs + vc;
  R.metrics.overhang_share_pct = r1(oh.share);
  R.metrics.overhang_area_mm2 = Math.round(oh.area);
  Object.assign(R.metrics, {
    shell_cm3: r2(vs / 1000), cap_cm3: r2(vc / 1000), plastic_cm3: r2(vt / 1000),
  });
  if (enc.referencePlasticMm3) R.metrics.vs_original_plastic_pct = r1((vt / enc.referencePlasticMm3 - 1) * 100);
  R.metrics.mass_pla_g = r1((vt / 1000) * MATERIALS.pla);
  R.metrics.mass_petg_g = r1((vt / 1000) * MATERIALS.petg);
  R.metrics.envelope_mm = dims.map(r1);
  const st = gen.stations;
  if (st && st.length > 2) {
    R.metrics.body_width_rear_mm = r1(2 * st[st.length - 2].hb);
    R.metrics.body_width_front_mm = r1(2 * Math.max(...st.map((s) => s.hb)));
  }
  R.metrics.shell_solids = shell.solids.length;
  R.metrics.shell_valid = k.isValid(shell);
  const archRows = ['clamshell', 'snap', 'slide'].includes(enc.architecture) ? { clamshell: clamshellChecks, snap: snapChecks, slide: slideChecks }[enc.architecture] : null; // E3, E4
  if (archRows) for (const c of archRows(k, gen, pcb, enc)) chk(c.check, c.pass, c.detail); // before the last row, so its id stays last
  if (twoPart && goes.length) { // the board drops into the base; the lid of a clamshell or a snap-fit comes down over it (a sliding lid has its own row)
    const s = sweptThrough(k, goes, [[shell, [0, 1, 0], mx[1] + 1], ...(enc.architecture === 'slide' ? [] : [[cap, [0, -1, 0], mn[1] - 1]])]);
    const shut = enc.architecture === 'slide' ? null : closesDown(k, gen);
    chk('the board goes in from above', !s.unm && !s.bad.length && !shut, s.unm || (shut && !s.bad.length ? shut : s.bad.length ? `${s.bad.map((b) => (b.at ? `the lid meets ${b.name} on its way down (${r2(b.v)} mm³)` : `${b.name} meets ${r2(b.v)} mm³ of the base on its way in`)).join('; ')}: the case can't be put together` : `nothing of the base stands over the board or its ${goes.length > 1 ? 'parts' : 'place'}${enc.architecture === 'slide' ? '' : ', and the lid comes down clear of them'}`));
  }
  if (enc.style === 'cell') { const c = cellRow(gen.cells, enc.wall); chk(c.check, c.pass, c.detail, c.severity ? { severity: c.severity } : null); }
  const badSolid = [['shell', shell], ['cap', cap]].filter(([, sh]) => sh && k.isValid(sh) === false).map(([n]) => n);
  chk('solid bodies are valid', badSolid.length === 0, badSolid.length ? `invalid solid: ${badSolid.join(', ')} (the kernel's own validity check failed)` : `shell${cap ? ' and cap' : ''} pass the kernel validity check`); // last row, so the other ids keep their numbers
  if (opts.minWallSamples > 0) {
    try {
      const m = k.meshOf(shell, 0.05, 0.3);
      const w = estimateMinWall({ pos: m.pos, idx: m.idx }, { maxSamples: opts.minWallSamples, maxWork: 2e7 });
      R.metrics.min_wall_sampled_mm = Number.isFinite(w.min) ? r2(w.min) : null;
    } catch (_) { R.metrics.min_wall_sampled_mm = null; }
  }
  lap('metrics');
  if (advice) advice();
  R.pass = R.checks.every((c) => c.pass || advises(c));
  return R;
}

/**
 * Whether the lid of a two-part case comes straight down onto the base: the lid is lifted a little, three times where the wall leans, and measured against what of the base stands
 * over the parting plane. A snap's hook bends out of the way, so it is left out. Returns '' or what is in the way.
 */
export function closesDown(k, gen) {
  const base = gen.shell, lid = gen.cap, plan = gen.plan; if (!base || !lid || !plan || !plan.lip || !base.solids.length || !lid.solids.length) return '';
  try {
    const b = k.bounds(base); if (b.max[1] <= plan.yp + 0.02) return '';
    let up = base.intersect(k.box(b.min[0] - 1, b.max[0] + 1, plan.yp + 0.01, b.max[1] + 1, b.min[2] - 1, b.max[2] + 1));
    for (const s of plan.snaps || []) up = up.cut(k.box(s.x0 - 0.5, s.x1 + 0.5, plan.yp - 1, b.max[1] + 1, s.fz[0] - 0.5, s.fz[1] + 0.5));
    if (!up.solids.length) return '';
    const h = plan.lip.h, bad = (gen.leans ? [0.2, 0.5, 0.9] : [0.5]).map((q) => [q * h, overlapVol(k, lid.clone().translate(0, q * h, 0), up)]).find(([, v]) => v > OVERLAP_TOL);
    return bad ? `the lid can't come straight down: held ${r2(bad[0])} mm over its place, ${r2(bad[1])} mm³ of it is where the lip stands. Design the case again, or take a plain body` : '';
  } catch (e) { return unmeasured(e); }
}
/**
 * What stands in the way of parts that move in a straight line: each part is run out from its place along `dir` to `end` and measured against the body. A part
 * whose run lies inside one that is already clear needs no boolean of its own. `ways` = [[body, dir, end], ...]; returns { bad: [{ name, v, at }], unm }.
 */
export function sweptThrough(k, parts, ways) {
  const bad = [], inside = (b, q) => [0, 1, 2].every((a) => b[2 * a] >= q[2 * a] - 1e-9 && b[2 * a + 1] <= q[2 * a + 1] + 1e-9);
  try {
    ways.forEach(([body, dir, end], at) => {
      if (!body) return;
      const a = dir.findIndex((v) => v), up = dir[a] > 0, clear = [];
      const run = parts.map((c) => { const b = boxOf(c).slice(); b[2 * a + (up ? 1 : 0)] = up ? Math.max(b[2 * a + 1], end) : Math.min(b[2 * a], end); return { c, b, v: (b[1] - b[0]) * (b[3] - b[2]) * (b[5] - b[4]) }; }).sort((p, q) => q.v - p.v);
      for (const { c, b } of run) {
        if (clear.some((q) => inside(b, q))) continue;
        let v = overlapVol(k, sweepOf(k, c, a, b), body);
        // a run that shares a face with the body can be measured wrong, so something in the way is measured twice more, a hair further in: the middle of the three counts
        if (v > OVERLAP_TOL) v = [v, ...[0.01, 0.02].map((h) => overlapVol(k, sweepOf(k, c, a, b.map((q, i) => (i % 2 ? q - h : q + h))), body))].sort((p, q) => p - q)[1];
        if (v > OVERLAP_TOL) bad.push({ name: c.name, v, at }); else if (!c.outline && c.kind !== 'cylinder') clear.push(b);
      }
    });
  } catch (e) { return { bad, unm: unmeasured(e) }; }
  return { bad, unm: null };
}
/** A part run out along axis `a` to the box `b`: along its outline (E5) or its round section where it has one, else the box. */
function sweepOf(k, c, a, b) {
  if (c.kind === 'cylinder') { // its round front end stays round: from its middle on, the run is as wide as the part
    const { axis = 'x', r, a0, a1, c: at } = c.cyl, own = 'xyz'.indexOf(axis);
    if (own === a) return k.cyl(axis, r, b[2 * a], b[2 * a + 1], at[0], at[1]);
    const p = boxOf(c), m = (p[2 * a] + p[2 * a + 1]) / 2, half = b.slice(); half[2 * a + (b[2 * a + 1] > p[2 * a + 1] ? 0 : 1)] = m;
    return k.box(...half).fuse(k.cyl(axis, r, a0, a1, at[0], at[1]));
  }
  if (a === 0) return outlinePrism(k, c, 0, b[0], b[1]) || k.box(...b);
  const P = a === 1 ? outlineOf(c) : null; if (!P) return k.box(...b);
  const zs = P.map((q) => q[1]), end = b[3] > c.box[3] ? b[3] : b[2]; // the outline is convex, and so is its run
  try { const s = k.prism('x', hull2([...P, [end, Math.min(...zs)], [end, Math.max(...zs)]]), b[0], b[1]); if (s && s.solids && s.solids.length && k.isValid(s) !== false) return s; } catch (_) { /* the box */ }
  return k.box(...b);
}

/** Adapt a scorecard to the design loop's runChecks() result shape. */
export function scorecardToChecks(sc, features = {}) {
  const checks = sc.checks.map((c, i) => ({ id: 'brep_' + (i + 1), label: c.check, severity: c.severity || 'hard', pass: c.pass, detail: c.detail, ...(c.measured ? { measured: c.measured } : {}) })); // E5: shape, outline or box
  const failed = checks.filter((c) => !c.pass && !advises(c)).map((c) => c.id);
  return { passed: failed.length === 0, checks, failed, metrics: { ...sc.metrics, kernel: 'occt' } };
}
