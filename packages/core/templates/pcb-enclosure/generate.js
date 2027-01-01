// PCB enclosure template: generic, parametric, on the OCCT (B-rep) kernel. A port of the logic of an offline Python
// (build123d) enclosure generator: cavity from component keep-outs plus clearance, hollow inset shell with cradles,
// ruled lofts of filleted trapezoid sections along a station table, Voronoi cell texture, rear cap with fasteners and
// screw pilots, and optional regions kept from an original part.
//
// Frame: x = length (front at -x, rear opening at +x), y = up, z = width.
//
//   generateEnclosure(k, pcb, enc, ctx) -> { shell, cap, outer, keepouts: {name: Shape}, xFront, xRear, warnings, ... }
//
//   k    ops from src/occt/ops.js (makeOps)
//   pcb  { components:[...], cutouts:[...], supports:[...], keep:[...] }  (see doc in README.md)
//   enc  numeric enclosure parameters: { style, wall, clearance, yBottom, xFront, xRear?, stations:{monolith,bullet},
//        cap:{...}, fastener, texture:{...}, ... }
//   ctx  { sources: { id: Shape }, warn(msg) }
import { cutCells } from './cells.js';
import { partExtra } from '../../src/part-overrides.js';
import { plainMsg } from '../../src/plain.js';
import { offsetPoly, clipRect } from '../../src/part-shapes.js'; // E5: keep-outs that follow the part's outline

export const FASTENERS = {
  M2: { pilotR: 0.8, clearR: 1.1, headR: 2.1 },
  'M2.5': { pilotR: 1.0, clearR: 1.4, headR: 2.6 },
  M3: { pilotR: 1.25, clearR: 1.7, headR: 3.1 },
};
export const CLEARANCE_CLASS = { tight: 0.5, normal: 1, loose: 1.5 };

/** Resolve a coordinate that is a number or a string such as "rear", "rear-6.5", "front+1.8". */
export function coord(v, ref) {
  if (typeof v === 'number') return v;
  const m = /^\s*(rear|front)\s*([+-]\s*\d+(?:\.\d+)?)?\s*$/.exec(String(v));
  if (m) return ref[m[1] === 'rear' ? 'xRear' : 'xFront'] + (m[2] ? parseFloat(m[2].replace(/\s+/g, '')) : 0);
  const n = parseFloat(v);
  if (!Number.isFinite(n)) throw new Error(`bad coordinate "${v}"`);
  return n;
}

export function componentBox(c) {
  if (c.kind === 'cylinder') {
    const cy = c.cyl, ax = cy.axis || 'x';
    const a = [cy.a0, cy.a1], u = [cy.c[0] - cy.r, cy.c[0] + cy.r], v = [cy.c[1] - cy.r, cy.c[1] + cy.r];
    return ax === 'x' ? [a[0], a[1], u[0], u[1], v[0], v[1]] : ax === 'y' ? [u[0], u[1], a[0], a[1], v[0], v[1]] : [u[0], u[1], v[0], v[1], a[0], a[1]];
  }
  return c.box;
}

/**
 * Derived frame numbers: xRear, xFront. The ends are read from the parts wherever the board file put them: a board at page coordinates can lie wholly at negative or
 * positive x, so 0 is only the answer when there is no part to read. Every reader of the case's ends asks here.
 */
export function frameOf(pcb, enc) {
  const c = enc.clearance, w = enc.wall, end = (l, pick) => (l.length ? pick(...l) : 0);
  const boxes = ((pcb && pcb.components) || []).filter((x) => x.kind === 'cylinder' || x.box).map((x) => [x.insert, componentBox(x)]);
  const rear = boxes.filter(([i]) => i === 'rear'), has = (v) => v != null && Number.isFinite(+v);
  const xRear = has(enc.xRear) ? +enc.xRear : end((rear.length ? rear : boxes).map(([, b]) => b[1]), Math.max) + c + w;
  const xFront = has(enc.xFront) ? +enc.xFront : end(boxes.map(([, b]) => b[0]), Math.min) - c - w;
  return { xRear, xFront };
}

export function stationsFor(enc, ref, style = enc.style) {
  const key = style === 'bullet' ? 'bullet' : style === 'organic' && enc.stations.organic ? 'organic' : 'monolith';
  const tab = enc.stations[key] || enc.stations.monolith;
  if (!tab) throw new Error('enclosure has no station table for style ' + style);
  return tab.map((r) => ({ x: coord(r[0], ref), hb: r[1], ht: r[2], yb: r[3], yt: r[4], rb: r[5], rt: r[6], zc: r[7] || 0 })); // r[7] = centre line in z (a board not centred on z = 0)
}

/** The void profile: every station shrunk by d; the front station moves inward, the rear one runs out through the opening. */
export function insetStations(st, d, ref) {
  const out = st.map((s, i) => ({
    x: i === 0 ? s.x + d : s.x, hb: s.hb - d, ht: s.ht - d, yb: s.yb + d, yt: s.yt - d, rb: Math.max(s.rb - d, 0.4), rt: Math.max(s.rt - d, 0.4), zc: s.zc || 0,
  }));
  out[out.length - 1] = { ...out[out.length - 1], x: ref.xRear + 1.0 };
  return out;
}

const REAR_OVERRUN = 5;     // cavity and cradles run this far past the rear face, so the stack slides in from the back

/**
 * An opening is a CHANNEL: the cut-out box of a part with an opening side (comp.opening, '+z' ...) runs from the part's tip region straight through
 * every bit of body material to past the outer surface on that side, however deep the body is there (a deeper part beside it, a kept region of the
 * old case, the organic body or a snout). `bound` is the box of all body material [x0,x1,y0,y1,z0,z1]. Other cut-outs are returned as they are.
 */
export function throughBox(co, pcb, bound, b = co.box) {
  if (!bound || !/^port:/.test(co.name || '')) return b;
  const nm = String(co.name).replace(/^port:\s*/, ''), comp = (pcb.components || []).find((c) => c.name === nm), dir = comp && comp.opening;
  if (!dir || !/^[+-][xyz]$/.test(dir)) return b;
  const a = 'xyz'.indexOf(dir[1]), out = b.slice();
  if (dir[0] === '+') out[2 * a + 1] = Math.max(out[2 * a + 1], bound[2 * a + 1] + 1); else out[2 * a] = Math.min(out[2 * a], bound[2 * a] - 1);
  return out;
}

/** E5: the component's outline (its y-z shadow, clipped to its box) when it has one and is a plain box part, else null. */
export function outlineOf(c) {
  if (c.kind === 'cylinder' || !Array.isArray(c.outline) || c.outline.length < 3 || c.insert === 'bottom' || c.edgeSlot) return null;
  const b = c.box, P = clipRect(c.outline, b[2], b[3], b[4], b[5]);
  return P.length >= 3 ? P : null;
}
/**
 * E5: the outline grown by `grow` (mitre joins) and extruded along x from x0 to x1: a cavity, a keep-out or a plug that follows the part. Null when
 * the component has no outline. A prism the kernel cannot make, or makes invalid, is null too and the warning names the part: the box is used.
 */
export function outlinePrism(k, c, grow, x0, x1, warn) {
  const P = outlineOf(c); if (!P) return null;
  try {
    const s = k.prism('x', offsetPoly(P, grow), x0, x1);
    if (s && s.solids && s.solids.length && k.isValid(s) !== false) return s;
  } catch (_) { /* below */ }
  warn && warn(`${c.name}: its outline did not make a valid solid, so its box was used`);
  return null;
}

function cavityShapes(k, pcb, enc, ref, bound, warn) {
  const c = enc.clearance, yB = enc.yBottom, xr = ref.xRear + REAR_OVERRUN;
  const out = [];
  for (const comp of pcb.components || []) {
    const cc = c * (CLEARANCE_CLASS[comp.clearance || 'normal'] ?? 1) + partExtra(pcb, comp); // + the room asked for this part only (pcb.partClearance)
    const b = componentBox(comp);
    if (comp.kind === 'cylinder') {
      const cy = comp.cyl, ax = cy.axis || 'x';
      const a0 = cy.a0 - cc, a1 = comp.insert === 'rear' ? xr : cy.a1 + cc;
      out.push(k.cyl(ax, cy.r + cc, a0, a1, cy.c[0], cy.c[1]));
    } else {
      let [x0, x1, y0, y1, z0, z1] = b;
      x0 -= cc; z0 -= cc; z1 += cc; y1 += cc; y0 -= cc; x1 += cc;
      if (comp.insert === 'rear') x1 = xr;
      if (comp.insert === 'bottom') y0 = yB - 1;
      const op = outlinePrism(k, comp, cc, x0, x1, warn); // E5: the outline moved out by the clearance, run along x (to the rear overrun for a rear insert)
      out.push(op || k.box(x0, x1, y0, y1, z0, z1));
      if (comp.edgeSlot) {
        const es = comp.edgeSlot;
        out.push(k.box(x0, xr, es.y[0], es.y[1], b[4] - cc - es.depth, b[5] + cc + es.depth));
      }
    }
  }
  for (const co of pcb.cutouts || []) {
    if (co.shape === 'cylinder') {
      const ax = co.axis || 'x', ce = co.center.map((v) => coord(v, ref));
      const rest = ['x', 'y', 'z'].filter((q) => q !== ax).map((q) => ce['xyz'.indexOf(q)]);
      out.push(k.cyl(ax, co.r, ce['xyz'.indexOf(ax)] - co.length / 2, ce['xyz'.indexOf(ax)] + co.length / 2, rest[0], rest[1]));
    } else {
      const b = throughBox(co, pcb, bound, co.box.map((v) => coord(v, ref)));
      out.push(k.box(...b));
    }
  }
  return out;
}

const RAIL = 1.5, STANDS = 1, THIN = 0.8; // mm: how far a rail reaches over the edge of the board; the gap under a part that still stands on the board; the least a cradle leaves standing
const roomOf = (pcb, enc, comp) => enc.clearance * (CLEARANCE_CLASS[comp.clearance || 'normal'] ?? 1) + partExtra(pcb, comp);
const madeByDesign = (c) => !!c.source && !!c.cradle && c.kind !== 'cylinder' && c.cradle.rear && (c.cradle.t ?? 1.2) === 1.2 && c.cradle.downTo == null && c.cradle.upTo == null && !c.cradle.zExtra;
/**
 * The cradles that are built. A part that stands on the board is held by the board, so a design gives it no sleeve of its own: that would only shut the air off from it. A cradle someone
 * laid out by hand, or one for a part that sits loose (a stiffness of its own), stays.
 */
export function cradled(pcb) {
  const all = pcb.components || [], boards = all.filter((c) => c.role === 'board' && Array.isArray(c.box)), on = (c, b) => {
    const q = componentBox(c), w = [0, 4].map((i) => Math.max(0, Math.min(q[i + 1], b.box[i + 1]) - Math.max(q[i], b.box[i]))); // the ground it shares with the board
    return w[0] * w[1] >= 0.5 * (q[1] - q[0]) * (q[5] - q[4]) && q[2] <= b.box[3] + STANDS && q[3] >= b.box[2] - STANDS;
  };
  return all.filter((c) => c.cradle && !(c.role !== 'board' && madeByDesign(c) && !['compliant', 'flexible'].includes(c.stiffness) && boards.some((b) => b !== c && on(c, b))));
}
/**
 * What is taken out of the cradles of a design. Over and under the board a cradle is a rail along each edge and a stop at the front, not a plate: the vents of the case open onto the board and
 * its parts, not onto more plastic. And where the way in of another part leaves less than THIN of a cradle's side standing, that sliver goes as well. Boxes [x0,x1,y0,y1,z0,z1].
 */
function cradleGaps(pcb, enc, ref) {
  const xr = ref.xRear + REAR_OVERRUN, out = [], e = 0.01;
  const ways = (pcb.components || []).filter((c) => c.kind === 'cylinder' || c.box).map((c) => { const q = componentBox(c), g = roomOf(pcb, enc, c); return { c, b: [q[0] - g, c.insert === 'rear' ? xr : q[1] + g, c.insert === 'bottom' ? enc.yBottom - 1 : q[2] - g, q[3] + g, q[4] - g, q[5] + g] }; });
  for (const c of cradled(pcb).filter(madeByDesign)) {
    const g = roomOf(pcb, enc, c), t = c.cradle.t ?? 1.2, [x0, , y0, y1, z0, z1] = componentBox(c), rail = Math.min(RAIL, (z1 - z0) / 4), front = Math.min(RAIL, (xr - x0) / 4);
    for (const [lo, hi] of [[y1 + g - e, y1 + g + t + e], [y0 - g - t - e, y0 - g + e]]) out.push([x0 + front, xr + 1, lo, hi, z0 + rail, z1 - rail]);
    // the four plates of this cradle, each with the axis it is thin along
    const X = [x0 - g - t, xr], Y = [y0 - g - t, y1 + g + t], Z = [z0 - g - t, z1 + g + t];
    for (const [ax, p] of [[1, [...X, y1 + g, Y[1], ...Z]], [1, [...X, Y[0], y0 - g, ...Z]], [2, [...X, ...Y, z1 + g, Z[1]]], [2, [...X, ...Y, Z[0], z0 - g]]]) for (const w of ways) {
      if (w.c === c) continue; const i = [0, 1, 2].map((a) => [Math.max(p[2 * a], w.b[2 * a]), Math.min(p[2 * a + 1], w.b[2 * a + 1])]); if (i.some(([l, h]) => h - l < 1e-6)) continue;
      for (const [l, h] of [[p[2 * ax], w.b[2 * ax]], [w.b[2 * ax + 1], p[2 * ax + 1]]]) if (h - l > 1e-6 && h - l < THIN) { const q = i.flat(); q[2 * ax] = l - e; q[2 * ax + 1] = h + e; out.push(q); }
    }
  }
  return out;
}

/** The cradle sleeves and support blocks as boxes [x0,x1,y0,y1,z0,z1]; `n` is how many of them are cradles (they come first). */
function cradleBoxes(pcb, enc, ref) {
  const xr = ref.xRear + REAR_OVERRUN;
  const out = [];
  for (const comp of cradled(pcb)) {
    const cr = comp.cradle, cc = roomOf(pcb, enc, comp), t = cr.t ?? 1.2;
    const [x0, x1, y0, y1, z0, z1] = componentBox(comp);
    const ze = cr.zExtra || 0;
    out.push([x0 - cc - t, cr.rear ? xr : x1 + cc + t,
      cr.downTo != null ? cr.downTo : y0 - cc - t, cr.upTo != null ? cr.upTo : y1 + cc + t,
      z0 - cc - t - ze, z1 + cc + t + ze]);
  }
  const n = out.length;
  for (const s of pcb.supports || []) out.push(s.box.map((v) => coord(v, ref)));
  return { boxes: out, n };
}

const HELD = 0.3; // of its length a cradle must run along the floor, the top or a side wall to count as held there
/**
 * Ribs for cradles that no longer reach the wall. A design puts the wall against the cradles; a case made larger afterwards moves the wall away, and a cradle
 * that touches nothing is a loose piece inside the shell. Cradles that overlap hold each other, so each group is looked at once: when none of them runs along the
 * floor, the top or a side wall, its largest one gets a rib down to the floor under each of its sides and one out to each side. They run the length of the cradle, so on a sleeve that is
 * printed standing on its rear they are plain upright walls. `inner`: the stations of the inner surface. Returns boxes; none for a case that is fitted.
 */
export function cradleRibs(boxes, n, inner, wall, xEnd) {
  const at = (x) => { let i = 1; while (i < inner.length - 1 && x > inner[i].x) i++; const a = inner[i - 1], b = inner[i], t = Math.max(0, Math.min(1, (x - a.x) / Math.max(b.x - a.x, 1e-9))), L = (q) => a[q] + (b[q] - a[q]) * t; return { hb: L('hb'), ht: L('ht'), yb: L('yb'), yt: L('yt'), zc: L('zc') }; };
  const half = (s, y) => s.hb + (s.ht - s.hb) * Math.max(0, Math.min(1, (y - s.yb) / Math.max(s.yt - s.yb, 1e-9)));
  const span = (b) => { const x0 = Math.max(b[0], inner[0].x), x1 = Math.min(b[1], xEnd); return Array.from({ length: 21 }, (_, i) => at(x0 + ((x1 - x0) * i) / 20)); };
  const held = (b) => { const s = span(b), e = 1e-3, on = (f) => s.filter(f).length >= HELD * s.length; return on((q) => b[2] <= q.yb + e) || on((q) => b[3] >= q.yt - e) || [1, -1].some((d) => on((q) => { const h = Math.max(half(q, b[2]), half(q, b[3])); return d > 0 ? b[5] >= q.zc + h - e : b[4] <= q.zc - h + e; })); };
  const meet = (a, b) => [0, 1, 2].every((q) => Math.min(a[2 * q + 1], b[2 * q + 1]) - Math.max(a[2 * q], b[2 * q]) > 0.05);
  const group = boxes.map((_, i) => i), find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  boxes.forEach((a, i) => boxes.forEach((b, j) => { if (j > i && meet(a, b)) group[find(j)] = find(i); }));
  const out = [], T = Math.max(wall, 1.2), size = (b) => (b[1] - b[0]) * (b[3] - b[2]) * (b[5] - b[4]);
  for (const g of new Set(boxes.map((_, i) => find(i)))) {
    const own = boxes.filter((_, i) => find(i) === g), cradles = boxes.filter((_, i) => i < n && find(i) === g);
    if (!cradles.length || own.some(held)) continue; // a support block on its own is where the design put it
    const b = cradles.slice().sort((p, q) => size(q) - size(p))[0], s = span(b), low = Math.min(...s.map((q) => q.yb)) - wall / 2, out1 = Math.max(...s.map((q) => q.zc + Math.max(q.hb, q.ht))) + wall / 2, out0 = Math.min(...s.map((q) => q.zc - Math.max(q.hb, q.ht))) - wall / 2;
    const w = b[5] - b[4], zm = (b[4] + b[5]) / 2, ym = (b[2] + b[3]) / 2, bite = Math.min(T, w / 4, (b[3] - b[2]) / 4);
    for (const z of w > 4 * T ? [b[4] + T / 2, b[5] - T / 2] : [zm]) out.push([b[0], b[1], low, b[2] + bite, z - T / 2, z + T / 2]);
    out.push([b[0], b[1], ym - T / 2, ym + T / 2, out0, b[4] + bite], [b[0], b[1], ym - T / 2, ym + T / 2, b[5] - bite, out1]);
  }
  return out;
}

/** Keep-out solids, no clearance (used by the checks and as ghost references). E5: a component with an outline gets its outline prism. */
export function keepoutShapes(k, pcb, warn) {
  const o = {};
  for (const c of pcb.components || []) {
    if (c.kind === 'cylinder') { const cy = c.cyl; o[c.name] = k.cyl(cy.axis || 'x', cy.r, cy.a0, cy.a1, cy.c[0], cy.c[1]); }
    else o[c.name] = outlinePrism(k, c, 0, c.box[0], c.box[1], warn) || k.box(...c.box);
  }
  return o;
}

/** Rounded cell cutter: the core polygon dilated by r with true arcs, extruded along z from -h to +h. */
export function cellPrism(k, cell, h) {
  const { R } = k, P = cell.core, n = P.length, r = cell.r;
  const nrm = (a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey); return [ey / l, -ex / l]; }; // outward for CCW
  const E = [];
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n], nn = nrm(a, b);
    E.push({ n: nn, a: [a[0] + nn[0] * r, a[1] + nn[1] * r], b: [b[0] + nn[0] * r, b[1] + nn[1] * r] });
  }
  const W = (p) => [p[0], p[1], -h];
  const edges = [];
  for (let i = 0; i < n; i++) {
    const e = E[i], nx = E[(i + 1) % n], v = P[(i + 1) % n];
    edges.push(R.makeLine(W(e.a), W(e.b)));
    let mx = e.n[0] + nx.n[0], my = e.n[1] + nx.n[1]; const ml = Math.hypot(mx, my);
    if (ml < 1e-9) continue;
    mx /= ml; my /= ml;
    edges.push(R.makeThreePointArc(W(e.b), W([v[0] + mx * r, v[1] + my * r]), W(nx.a)));
  }
  const face = R.makeFace(R.assembleWire(edges));
  return R.basicFaceExtrusion(face, new R.Vector([0, 0, 2 * h]));
}

function capScrews(enc) {
  const f = FASTENERS[enc.fastener] || FASTENERS.M2;
  const cap = enc.cap || {};
  return { ...f, positions: cap.screwPositions || [[-2, -7], [-2, 7]], pilotLen: cap.pilotLen ?? 9 };
}

const capDepth = (enc) => (enc.cap || {}).thickness ?? 1.8;
/** The cap's pocket: the rear station inset by the wall, from 0.2 mm behind the plate to past the rear face. The plate is this less the fit gap. */
function capPocket(k, enc, ref, st) {
  const last = st[st.length - 1], t = capDepth(enc), d = enc.wall, rb = Math.max(last.rb - d, 0.4), rt = Math.max(last.rt - d, 0.4);
  const sec = (x) => k.polySection(x, last.hb - d, last.ht - d, last.yb + d, last.yt - d, rb, rt, last.zc || 0);
  return k.loft([sec(ref.xRear - t - 0.2), sec(ref.xRear + 2.0)], true);
}

/** Rear cap: a plate in the rear section profile, flush in the opening, plus an optional plug (deeper than the plate it reaches inward) and countersunk fastener holes. */
function buildCap(k, pcb, enc, ref, st, warn, bound) {
  const cap = enc.cap || {};
  if (cap.type === 'none') return null;
  const last = st[st.length - 1];
  const t = cap.thickness ?? 1.8;
  // the plate sits flush inside the rear opening: x from xRear - t to xRear (the envelope does not grow). The opening is the inner void
  // (the outline inset by the wall), so the plate is that outline less a print fit gap: the cap never overlaps the shell's end rim.
  const d = enc.wall + (cap.fit ?? 0.2), rb = Math.max(last.rb - d, 0.4), rt = Math.max(last.rt - d, 0.4);
  const secA = k.polySection(ref.xRear - t, last.hb - d, last.ht - d, last.yb + d, last.yt - d, rb, rt, last.zc || 0);
  const secB = k.polySection(ref.xRear, last.hb - d, last.ht - d, last.yb + d, last.yt - d, rb, rt, last.zc || 0);
  let plate = k.loft([secA, secB], true);
  // a rounding that is too large for a tight section leaves an invalid solid: step the radius down until the kernel accepts it
  const want = cap.edgeFillet ?? 0.8, flat = plate;
  for (const r of [want, want * 0.75, want * 0.5, want * 0.35].filter((v, i, a) => i === 0 || v >= 0.2)) {
    const rounded = k.edgeTreat(flat, r, (e) => e.inPlane('YZ', ref.xRear), warn);
    if (k.isValid(rounded) !== false) { plate = rounded; if (r < want) warn(`cap: the ${want} mm edge rounding does not fit this section, so it is ${r.toFixed(2)} mm`); break; }
    plate = flat;
  }
  const comps = (pcb.components || []);
  const plugD = cap.plugDepth ?? 1.6, shrink = cap.plugShrink ?? (cap.fit ?? 0.2); // the plug fits its slot with the same gap as the plate fits its pocket
  const plugs = [];
  for (const nm of cap.plugComponents || []) {
    const comp = comps.find((x) => x.name === nm); if (!comp) { warn(`cap: no component "${nm}" for the plug`); continue; }
    const cc = enc.clearance * (CLEARANCE_CLASS[comp.clearance || 'normal'] ?? 1) + partExtra(pcb, comp);
    const [, , y0, y1, z0, z1] = componentBox(comp);
    plugs.push(outlinePrism(k, comp, cc - shrink, ref.xRear - plugD, ref.xRear, warn) || k.box(ref.xRear - plugD, ref.xRear, y0 - cc + shrink, y1 + cc - shrink, z0 - cc + shrink, z1 + cc - shrink)); // E5: the plug follows the outline, or it hits the shell
  }
  let body = plate;
  if (plugs.length) {
    let plug = k.fuseAll(plugs);
    if (cap.relief) { const r = cap.relief; plug = plug.cut(k.box(ref.xRear + r.x[0], ref.xRear + r.x[1], r.y[0], r.y[1], r.z[0], r.z[1])); }
    body = body.fuse(plug);
  }
  const f = capScrews(enc);
  const tools = [];
  for (const [y, z] of f.positions) {
    tools.push(k.cyl('x', f.clearR, ref.xRear - t - 4, ref.xRear + 4, y, z));
    tools.push(k.cone('x', f.clearR, f.headR, ref.xRear - 1.0, ref.xRear + 0.001, y, z));
  }
  // rear connectors: an opening flagged cap goes through the cap too, the part's cross-section plus the pad (the shell side is cut by cavityShapes)
  for (const co of pcb.cutouts || []) if (co.cap && co.shape !== 'cylinder' && co.box) tools.push(k.box(...throughBox(co, pcb, bound, co.box.map((v) => coord(v, ref)))));
  return offcutsGone(k, k.cutMany(body, tools));
}
/** An opening that runs out past the plate's rim can leave a crumb behind it (0.15 mm of plastic joined to nothing). A crumb (under 2 % of the piece and under 10 mm³) is left out; anything bigger stays and the check names it. */
export function offcutsGone(k, s) {
  const list = (s && s.solids) || []; if (list.length < 2) return s;
  const vol = list.map((x) => k.volume(x)), top = Math.max(...vol); if (list.some((_, i) => vol[i] !== top && (vol[i] > 10 || vol[i] > 0.02 * top))) return s;
  return list[vol.indexOf(top)];
}

/** A piece of a cradle that another part's way in cut off from the wall would rattle inside the case, and holds nothing: it is left out. Any other loose piece stays, and the check names it. */
function cradleOffcutsGone(k, shell, cradles) {
  const list = (shell && shell.solids) || []; if (list.length < 2) return shell;
  const vol = list.map((x) => k.volume(x)), top = vol.indexOf(Math.max(...vol)), e = 1e-3;
  const loose = (x) => { const b = k.bounds(x); return cradles.some((q) => [0, 1, 2].every((a) => b.min[a] >= q[2 * a] - e && b.max[a] <= q[2 * a + 1] + e)); };
  const keep = list.filter((x, i) => i === top || !loose(x));
  return keep.length === list.length ? shell : keep.length === 1 ? keep[0] : k.fuseAll(keep);
}
/**
 * A part that ends in the wall of a sleeve goes in along a slot. The slot is cut with every other cavity as one shape, and joining dozens of boxes that nearly touch can lose
 * one of them without an error. So each slot is looked at once the shell is cut, and one that is still filled is cut again by itself.
 */
function waysOpen(k, shell, pcb, enc, ref) {
  for (const c of pcb.components || []) {
    if (!c.slot || c.insert !== 'rear' || c.kind === 'cylinder') continue;
    const [x0, , y0, y1, z0, z1] = componentBox(c), cc = enc.clearance * (CLEARANCE_CLASS[c.clearance || 'normal'] ?? 1) + partExtra(pcb, c), left = () => { const x = shell.intersect(k.box(x0, ref.xRear - 0.05, y0, y1, z0, z1)); return x.solids.length ? k.volume(x) : 0; };
    for (const grow of [cc + 0.02, cc + 0.05]) if (left() > 0.05) shell = shell.cut(k.box(x0 - grow, ref.xRear + REAR_OVERRUN + 1, y0 - grow, y1 + grow, z0 - grow, z1 + grow)); else break;
  }
  return shell;
}
/**
 * @returns {{ shell, cap, outer, keepouts, xFront, xRear, stations, warnings, timings }}
 */
export function generateEnclosure(k, pcb, enc, ctx = {}) {
  const warnings = [];
  const warn = (m) => { warnings.push(m); ctx.warn && ctx.warn(m); };
  const T0 = Date.now(), timings = {};
  const lap = (n) => { timings[n] = Date.now() - T0; };
  // name the stage when an OCCT operation traps, so a failing parameter set can be diagnosed
  const stage = (name, fn) => { try { const r = fn(); lap(name); return r; } catch (e) { throw new Error(`${name}: ${e && e.message ? e.message : 'geometry operation failed'}`); } };
  const ref = frameOf(pcb, enc);
  const style = enc.style || 'monolith';
  const wall = enc.wall;
  const st = stationsFor(enc, ref, style);
  const outer = stage('outer body', () => k.loftStations(st));
  const stInset = insetStations(st, wall, ref);
  const { boxes: cb, n: nCradles } = cradleBoxes(pcb, enc, ref), ribs = nCradles ? cradleRibs(cb, nCradles, stInset, wall, ref.xRear - capDepth(enc) - 0.2) : [];
  const cradleU = stage('cradles', () => { // null when nothing has a cradle (the organic body)
    const boxes = (l) => k.fuseAll(l.map((b) => k.box(...b))), gaps = cradleGaps(pcb, enc, ref); if (!gaps.length) return boxes([...cb, ...ribs]);
    const rails = boxes(cb.slice(0, nCradles)).cut(boxes(gaps)), rest = boxes([...cb.slice(nCradles), ...ribs]); // supports and ribs are left whole
    return rails.solids && !rails.solids.length ? rest : rest ? rails.fuse(rest) : rails;
  });
  let voidS = stage('inner void', () => (cradleU ? k.loftStations(stInset).cut(cradleU) : k.loftStations(stInset)));
  // the cap's seat: over the cap's depth the opening is exactly the cap pocket. The rear station is chamfered inward (0.8 mm in the starter tables) and
  // the void runs out past it, so without this the opening there was the wider station before the chamfer and the cap sat in a 1 mm slot on three sides.
  if ((enc.cap || {}).type !== 'none') voidS = stage('cap seat', () => voidS.cut(k.box(ref.xRear - capDepth(enc) - 0.2, ref.xRear + 2, -1e3, 1e3, -1e3, 1e3).cut(capPocket(k, enc, ref, st))));
  let shell = outer;
  // regions kept from an original part (e.g. a mounting clamp), taken from a tagged source solid
  for (const keep of pcb.keep || []) {
    const src = ctx.sources && ctx.sources[keep.source];
    if (!src) { warn(`keep "${keep.name}": source "${keep.source}" is not loaded; region skipped`); continue; }
    const pieces = (keep.boxes || []).map((b) => { try { return src.intersect(k.box(...b.map((v) => coord(v, ref)))); } catch (e) { warn(`keep "${keep.name}" region failed: ${plainMsg(e)}`); return null; } }).filter(Boolean);
    for (const pc of pieces) { // one at a time: fusing the pieces first and then the body failed on OCCT for coplanar contact
      const next = shell.fuse(pc);
      if (next.solids.length) shell = next; else warn(`keep "${keep.name}": a region could not be merged`);
    }
  }
  lap('keep');
  // the box of all body material (the outer loft and any kept region): an opening runs out past it (throughBox)
  let bound = null; try { const bb = k.bounds(shell); bound = [bb.min[0], bb.max[0], bb.min[1], bb.max[1], bb.min[2], bb.max[2]]; } catch (_) { bound = null; }
  shell = stage('subtract void', () => shell.cut(voidS));
  const cavity = stage('cavity shapes', () => k.fuseAll(cavityShapes(k, pcb, enc, ref, bound, warn)));
  shell = stage('subtract cavity', () => waysOpen(k, shell.cut(cavity), pcb, enc, ref));

  let cells = null;
  if (style === 'cell') {
    const made = cutCells(k, shell, { enc, ref, st, outer, inner: (d) => k.loftStations(insetStations(stationsFor(enc, ref, 'monolith'), d, ref)), prism: (c, h) => cellPrism(k, c, h), warn, lap });
    shell = made.body; cells = made.cells; lap('texture');
  }

  // the cap's pocket: nothing of the shell (a cradle sleeve or support block that runs to the rear face) stands where the cap sits, so the cap is one clean plate
  if ((enc.cap || {}).type !== 'none') {
    const pocket = stage('cap pocket', () => capPocket(k, enc, ref, st));
    shell = stage('cap pocket cut', () => shell.cut(pocket));
  }
  // screw pilots (self-tapping holes in the shell's rear floor block)
  if ((enc.cap || {}).type !== 'none') {
    const f = capScrews(enc);
    shell = stage('screw pilots', () => k.cutMany(shell, f.positions.map(([y, z]) => k.cyl('x', f.pilotR, ref.xRear - f.pilotLen, ref.xRear, y, z))));
  }
  lap('pilots');
  if (nCradles) shell = cradleOffcutsGone(k, shell, cb);
  let cap = stage('rear cap', () => buildCap(k, pcb, enc, ref, st, warn, bound));
  if ((enc.cap || {}).type !== 'none' && (!cap || !cap.solids || !cap.solids.length)) throw new Error('rear cap: the kernel returned no solid for it'); // a missing cap is a failure, not an enclosure that happens to have none
  // whatever of the shell still reaches into the cap's space (a cradle block that runs to the rear face) is taken out of the cap: the two never overlap
  if (cap) { // the pocket above should leave the two apart; say so if anything of the shell still reaches into the cap
    try { const x = cap.intersect(shell); if (x.solids.length && k.volume(x) > 0.5) { warn('cap: the shell reaches into the cap by ' + k.volume(x).toFixed(1) + ' mm3'); } } catch (_) { /* disjoint */ }
  }
  return { shell, cap, outer, keepouts: keepoutShapes(k, pcb, warn), xFront: ref.xFront, xRear: ref.xRear, stations: st, bound, warnings, timings, ...(cells ? { cells } : {}) };
}
