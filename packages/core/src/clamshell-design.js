// design_enclosure's part of the clamshell (milestone E3): find the board's mounting holes, then size the case for the screws, so the exact
// checks pass by construction and the log says what was done. Pure functions over the document (Node-testable); the geometry is built by
// templates/pcb-enclosure/clamshell.js from what this writes into the enclosure's spec (spec.clamshell, the station table, the frame).
//
// Mounting holes come from three places, the first that is there:
//   asset.holes      [{ center: [x, y, z], diameter, axis?: [0, 0, 1], name? }] in the file's own frame (a STEP or mesh import that knows them)
//   pcb.board.holes  the IDF drill table (src/ecad/idf.js): { center: [x, z], diameter, mounting, panel } on the board plane; mounting holes only
//   part.holes       what the board's own solid shows (board-holes.js): every STEP board
// All are turned into the enclosure frame with the asset's orientation (and a moved board's offset), the same transform as the keep-outs.
import { makeScope } from './expr.js';
import { orientOf, orientBox, apply3, previewCache } from './assembly.js';
import { plateHoles } from './board-holes.js';
import { effAsset, live } from './part-ops.js';
import { frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { clamshellPlan, CLAM, fastenerForHole } from '../templates/pcb-enclosure/clamshell.js';

export const ARCHITECTURES = ['sleeve', 'clamshell', 'snap', 'slide']; // E4 adds snap (snap-fit halves) and slide (sliding lid)
const r2 = (v) => Math.round(v * 100) / 100;

/** The holes the board's own solid shows; for a board read before they were kept, from its preview when that is in memory. */
function solidHoles(a, id, i) {
  if (Array.isArray(a.parts[i].holes)) return a.parts[i].holes;
  const pv = previewCache.get(id, a), r = pv && pv.parts[i]; if (!r) return [];
  const pos = pv.pos.slice(r.v0 * 3, (r.v0 + r.vn) * 3), idx = pv.idx.slice(r.t0 * 3, (r.t0 + r.tn) * 3).map((v) => v - r.v0);
  return plateHoles(pos, idx);
}

/** The board's mounting holes in the enclosure frame: { holes: [{ x, z, d, name }], skipped: [reason] }. */
export function mountingHoles(project, assetId) {
  const a = project.assets && project.assets[assetId], out = { holes: [], skipped: [] };
  if (!a || !Array.isArray(a.parts)) return out;
  const M = orientOf(a), ea = effAsset(a);
  const bi = a.parts.findIndex((p) => live(p) && p.tag === 'board');
  const delta = bi >= 0 ? (() => { const m0 = orientBox(a.parts[bi].bbox, M).min, m1 = orientBox(ea.parts[bi].bbox, M).min; return [0, 1, 2].map((i) => m1[i] - m0[i]); })() : [0, 0, 0];
  const bb = bi >= 0 ? orientBox(ea.parts[bi].bbox, M) : null;
  const add = (p, axis, d, name) => {
    const ax = apply3(M, axis), q = apply3(M, p).map((v, i) => v + delta[i]);
    if (!(Number.isFinite(d) && d > 0) || !q.every(Number.isFinite)) { out.skipped.push(`${name}: no usable diameter or position`); return; }
    if (Math.abs(Math.abs(ax[1]) - 1) > 1e-6) { out.skipped.push(`${name}: not square to the board as it is oriented`); return; }
    if (bb && !(q[0] > bb.min[0] && q[0] < bb.max[0] && q[2] > bb.min[2] && q[2] < bb.max[2])) { out.skipped.push(`${name}: outside the board`); return; }
    out.holes.push({ x: r2(q[0]), z: r2(q[2]), d: r2(d), name });
  };
  if (Array.isArray(a.holes)) a.holes.forEach((h, i) => add(h.center || [], Array.isArray(h.axis) ? h.axis : [0, 0, 1], +h.diameter, h.name || `hole ${i + 1}`));
  else if (project.pcb && project.pcb.board && Array.isArray(project.pcb.board.holes)) {
    // IDF: the board plane is the file's x-z plane (idf.js maps the drill table's (x, y) to (x, -y) there), the hole axis is the file's y
    project.pcb.board.holes.filter((h) => h.mounting && !h.panel).forEach((h, i) => add([h.center[0], 0, h.center[1]], [0, 1, 0], +h.diameter, h.refdes || `hole ${i + 1}`));
  } else if (bi >= 0) solidHoles(a, assetId, bi).forEach((h, i) => add(h.center, h.axis, +h.diameter, `hole ${i + 1}`));
  // a hole the file gives no name of its own is told by where it is on the board
  const seen = new Map();
  if (bb) for (const h of out.holes) if (/^(?:hole \d+|board|norefdes|panel)$/i.test(h.name)) {
    const at = (v, k, a0, b0) => { const t = (v - bb.min[k]) / (bb.max[k] - bb.min[k]); return t < 0.4 ? a0 : t > 0.6 ? b0 : ''; }, place = [at(h.x, 0, 'front', 'rear'), at(h.z, 2, 'left', 'right')].filter(Boolean).join(' ') || 'middle', n = (seen.get(place) || 0) + 1;
    seen.set(place, n); h.name = `${place} hole${n > 1 ? ` ${n}` : ''}`;
  }
  return out;
}

/**
 * Why the clamshell leaves mounting holes out: { total, used, why }. `why` names each reason with its holes ('H1, H2 (1.5 mm): too small for an
 * M2 screw'), '' when all are used. `found` comes from mountingHoles, `plan` from clamshellPlan.
 */
export function unusedHoles(found, plan) {
  const total = found.holes.length + found.skipped.length, used = plan.mode === 'holes' ? plan.bolts.filter((b) => b.kind === 'board').length : 0, by = new Map();
  const add = (name, reason) => by.set(reason, [...(by.get(reason) || []), name]);
  for (const s of found.skipped) { const i = s.lastIndexOf(': '); add(s.slice(0, i), s.slice(i + 2)); }
  for (const h of plan.unused || []) add(h.name, h.reason);
  return { total, used, why: [...by].map(([r, ns]) => `${ns.join(', ')}: ${r}`).join('; ') };
}

/** Move every numeric x of a station table by dx (the front rows; the rear rows are written from the rear and follow xRear). */
export const shiftFront = (tab, dx) => tab.map((r) => (typeof r[0] === 'number' ? [r2(r[0] + dx), ...r.slice(1)] : r));
/** Openings that go out through the front wall still do when the front (its first station, the tip of a nose) moves out to `x`. `was`: where it stood. */
export const openFront = (cutouts, was, x) => (cutouts || []).map((c) => (c.box && typeof c.box[0] === 'number' && c.box[0] <= was && c.box[0] > x - 1 ? { ...c, box: [r2(x - 1), ...c.box.slice(1)] } : c));
export const shiftCol = (tab, col, dy) => tab.map((r) => r.map((v, i) => (i === col ? r2(v + dy) : v)));
/** Widen a station table by d on each side: both half widths (hb, columns 1 and 2) grow by d, nothing else moves. */
export const widenTable = (tab, d) => shiftCol(shiftCol(tab, 1, d), 2, d);
export const WIDEN_STEP = 0.1, WIDEN_MAX = 10; // mm a side: the search step and the most it will widen

/**
 * The least widening (mm a side, in WIDEN_STEP steps) that lets every case screw position fit at each end where an opening through that
 * end wall takes the room now; null when no end is blocked that way, or when WIDEN_MAX a side is not enough. Pure: plans only.
 */
export function widenForEndScrews(pcb, enc, style = 'monolith') {
  const planAt = (d) => { const e = d ? { ...enc, stations: Object.fromEntries(Object.entries(enc.stations).map(([k, t]) => [k, widenTable(t, d)])) } : enc, ref = frameOf(pcb, e); return clamshellPlan(pcb, e, stationsFor(e, ref, style), ref); };
  if (!planAt(0).blocked.some((b) => b.through)) return null;
  for (let i = 1; i * WIDEN_STEP <= WIDEN_MAX + 1e-9; i++) { const d = r2(i * WIDEN_STEP); if (!planAt(d).blocked.some((b) => b.through)) return d; }
  return null;
}

/**
 * Size the case for the clamshell: write spec.clamshell, lengthen the ends for the case screws when the board has no mounting holes, widen
 * it by the minimum when an opening through an end wall takes that end's screws (CC-4b), and raise the top or lower the floor until every
 * screw reaches two diameters into the lid with its head sunk in the floor.
 * Mutates `spec` and `pcb` (a rear opening grows with the rear margin, a side opening with the widening). Returns { plan, log }.
 */
export function sizeClamshell(project, assetId, spec, pcb, { wall, clearance, fastener = 'M2', style = 'monolith' }) {
  const log = [];
  const found = mountingHoles(project, assetId);
  spec.clamshell = { holes: found.holes, ...(found.skipped.length ? { skipped: found.skipped.length } : {}) };
  spec.print = { ...(spec.print || {}), up: [0, 1, 0] }; // each half prints on its flat face
  const encOf = () => ({ wall, clearance, fastener, style, stations: spec.stations, xFront: spec.xFront, xRear: spec.xRear ?? null, yBottom: spec.yBottom, clamshell: spec.clamshell });
  const planNow = () => { const e = encOf(), ref = frameOf(pcb, e); return { plan: clamshellPlan(pcb, e, stationsFor(e, ref, style), ref), ref }; };
  let { plan, ref } = planNow();
  if (plan.mode === 'clamps') { // room in front of and behind the parts for the case screws
    const m = plan.margin, xRear0 = ref.xRear, tip = stationsFor(encOf(), ref, style)[0].x;
    for (const key of Object.keys(spec.stations)) spec.stations[key] = shiftFront(spec.stations[key], -m);
    pcb.cutouts = openFront(pcb.cutouts, tip, tip - m);
    spec.xFront = r2(spec.xFront - m); spec.xRear = r2(xRear0 + m);
    if (spec.texture && Array.isArray(spec.texture.window)) spec.texture.window = [r2(spec.texture.window[0] - m), r2(spec.texture.window[1] + m), ...spec.texture.window.slice(2)];
    // an opening through the rear end must now reach through the rear wall where it moved to
    pcb.cutouts = (pcb.cutouts || []).map((c) => (c.cap && c.box ? { ...c, box: [c.box[0], r2(Math.max(c.box[1], c.box[1] + m)), ...c.box.slice(2)] } : c));
    ({ plan, ref } = planNow());
    // CC-4b (owner decision 2026-12-18): an opening through an end wall that takes an end's case screws widens the case by the minimum that
    // lets every screw position of that end fit beside it. A case whose screws already fit keeps its size exactly.
    const ends = plan.blocked.filter((b) => b.through);
    if (ends.length) {
      const w0 = widenForEndScrews(pcb, encOf(), style);
      if (w0) {
        const st0 = stationsFor(encOf(), ref, style), zc = st0[0].zc || 0, half = Math.max(...st0.map((q) => Math.max(q.hb, q.ht)));
        for (const key of Object.keys(spec.stations)) spec.stations[key] = widenTable(spec.stations[key], w0);
        // an opening through a side wall must still reach through it where it moved to
        pcb.cutouts = (pcb.cutouts || []).map((c) => (c.box ? { ...c, box: c.box.map((v, i) => (i === 5 && v > zc + half - wall ? r2(v + w0) : i === 4 && v < zc - half + wall ? r2(v - w0) : v)) } : c));
        spec.clamshell.widen = { mm: r2(2 * w0), side: w0, ends: ends.map((b) => b.end), by: [...new Set(ends.flatMap((b) => b.by))] };
        ({ plan, ref } = planNow());
      }
    }
  }
  if (plan.need.dyBottom > 0) { for (const key of Object.keys(spec.stations)) spec.stations[key] = shiftCol(spec.stations[key], 3, -plan.need.dyBottom); spec.yBottom = r2(spec.yBottom - plan.need.dyBottom); log.push(`clamshell: the floor is ${plan.need.dyBottom} mm lower so the screw heads sink into it`); ({ plan, ref } = planNow()); }
  if (plan.need.dyTop > 0) { const dy = plan.need.dyTop; for (const key of Object.keys(spec.stations)) spec.stations[key] = shiftCol(spec.stations[key], 4, dy); log.push(`clamshell: the top is ${dy} mm higher so every screw reaches two diameters into the lid`); ({ plan, ref } = planNow()); }
  const sizes = (bs) => `${bs.length} ${[...new Set(bs.map((b) => `${b.fastener} x ${b.L ?? '?'}`))].join(' and ')} pan-head screw${bs.length === 1 ? '' : 's'}`;
  log.unshift(`clamshell: two halves split at the board's top face, a ${plan.lip.h} mm lip on the base in a groove in the lid (${plan.lip.g} mm gap)`);
  if (plan.mode === 'holes') log.push(`screws: ${sizes(plan.bolts)} up through the base, the board's mounting holes and into bosses in the lid`);
  else {
    const u = unusedHoles(found, plan), held = 'it is held at its corners by clamps in the base and the lid';
    log.push(!u.total ? `edge clamps: the board has no mounting holes, so ${held}` : `edge clamps: ${u.total === 1 ? "the board's one mounting hole is" : `the board's ${u.total} mounting holes are`} not used (${u.why}), so ${held}`);
    log.push(`screws: ${sizes(plan.bolts)} in the end margins hold the halves together; the case is ${r2(2 * plan.margin)} mm longer for them`);
  }
  if (plan.mode === 'holes') { const u = unusedHoles(found, plan); if (u.why) log.push(`holes: ${u.used} of the board's ${u.total} mounting holes take a screw (not used: ${u.why})`); }
  for (const s of found.skipped) log.push(`mounting hole ${s}: not used`);
  for (const n of plan.notes) log.push('clamshell: ' + n);
  return { plan, log, holes: found.holes };
}

/**
 * Vents on a clamshell: the top row cuts the lid, the bottom row the base, and no slot may touch a screw column or a corner clamp
 * (a vent through a boss would weaken it; the exact checks measure the printed halves, so it would fail there). Fewer or shorter slots
 * when the screws are in the way; none when no row fits. Mutates the two slot features; returns a log line or ''.
 */
export function fitClamshellVents(top, low, plan, { capBody = 'Cap', yTop, yBottom, wall }) {
  top.body = capBody;
  top.pos = [top.pos[0], String(r2(yTop - wall / 2)), top.pos[2]];
  low.pos = [low.pos[0], String(r2(yBottom + wall / 2)), low.pos[2]];
  const pitch = Number(top.patD[0]), n0 = Number(top.patN), len0 = Number(top.length), wid = Number(top.width), cx = Number(top.pos[0]) + (pitch * (n0 - 1)) / 2, cz = Number(top.pos[2]);
  const keep = [...plan.bolts.map((b) => ({ c: [b.x, b.z], r: Math.max(b.plinthR, b.bossR) + 0.5 })), ...plan.clamps.map((c) => ({ b: [c.fx[0] - 0.5, c.fx[1] + 0.5, c.fz[0] - 0.5, c.fz[1] + 0.5] }))];
  const clash = (n, len) => {
    for (let i = 0; i < n; i++) {
      const x = cx - (pitch * (n - 1)) / 2 + i * pitch, rx = [x - wid / 2, x + wid / 2], rz = [cz - len / 2, cz + len / 2]; // the slot's box (round ends inside it)
      for (const k of keep) {
        if (k.c) { const dx = Math.max(rx[0] - k.c[0], 0, k.c[0] - rx[1]), dz = Math.max(rz[0] - k.c[1], 0, k.c[1] - rz[1]); if (dx * dx + dz * dz < k.r * k.r) return true; }
        else if (rx[0] < k.b[1] && rx[1] > k.b[0] && rz[0] < k.b[3] && rz[1] > k.b[2]) return true;
      }
    }
    return false;
  };
  for (let n = n0; n >= 3; n--) for (let len = len0; len >= Math.min(6, len0) - 1e-9; len = r2(len - 1)) {
    if (clash(n, len)) continue;
    for (const v of [top, low]) { v.patN = String(n); v.length = String(r2(len)); v.pos = [String(r2(cx - (pitch * (n - 1)) / 2)), v.pos[1], v.pos[2]]; }
    return n < n0 || len < len0 ? `vents: ${n} slots ${r2(len)} mm long in each row, clear of the screws (${n0} x ${len0} mm would touch them)` : '';
  }
  return null; // no row fits between the screws
}

/** The screws and clamps of a clamshell as the document has it. */
function planOf(P, f) {
  const v = makeScope(P.params || []), spec = f.spec || {}, e = { wall: v.ev(f.wall), clearance: v.ev(f.clearance), fastener: f.fastener || 'M2', style: f.style, stations: spec.stations, xFront: spec.xFront, xRear: spec.xRear ?? null, yBottom: spec.yBottom, clamshell: spec.clamshell }, ref = frameOf(P.pcb, e);
  return clamshellPlan(P.pcb, e, stationsFor(e, ref, f.style), ref);
}
/** The ends of a clamshell that a screw holds: 'front', 'rear'. */
function caseEnds(P) {
  try { const p = planOf(P, P.features.find((x) => x.type === 'enclosure' && !x.suppressed)), mid = (p.board[0] + p.board[1]) / 2; return p.bolts.map((b) => (b.x < mid ? 'front' : 'rear')); } catch (_) { return ['front', 'rear']; }
}
/** The screws that close a case made round a board: [{ size, long, count }] (long: mm, null where the drawing does not say), or [] for one that closes without them. */
export function caseScrews(P) {
  const f = ((P && P.features) || []).find((x) => x.type === 'enclosure' && !x.suppressed), spec = (f && f.spec) || {}, size = (f && f.fastener) || 'M2'; if (!f || /^(?:snap|slide)$/.test(f.architecture || '')) return [];
  if (f.architecture !== 'clamshell') { const n = /^(?:none|push-fit)$/.test(f.cap || '') ? 0 : ((spec.cap || {}).screwPositions || []).length; return n ? [{ size, long: null, count: n }] : []; }
  try {
    const out = [];
    for (const b of planOf(P, f).bolts || []) { const was = out.find((o) => o.size === (b.fastener || size) && o.long === (b.L ?? null)); if (was) was.count++; else out.push({ size: b.fastener || size, long: b.L ?? null, count: 1 }); }
    return out;
  } catch (_) { return [{ size, long: null, count: ((spec.clamshell || {}).holes || []).length }]; }
}
/** What holds a case shut now, when a change of the design took screws away or an end has none: one plain sentence for the card, or ''. was: the design before, or null for the first one. */
export function shutNote(was, now) {
  const at = (P) => ((P && P.features) || []).find((x) => x.type === 'enclosure' && !x.suppressed), f = at(now), f0 = at(was), count = (P) => caseScrews(P).reduce((n, s) => n + s.count, 0), sleeve = (x) => !/^(?:clamshell|snap|slide)$/.test(x.architecture || ''); if (!f) return '';
  const n = count(now);
  if (sleeve(f)) return f0 && sleeve(f0) && count(was) && !n && f.cap !== 'none' ? 'The cap has no screws now: it is a push fit, held with glue or tape. For screws, say "with screws".' : '';
  if (f.architecture !== 'clamshell') return '';
  const held = new Set(caseEnds(now)), loose = ['front', 'rear'].filter((e) => !held.has(e)); if (!loose.length) return '';
  return loose.length > 1 ? 'No screw fits in this case, so only its lip holds the halves together. Say "snap-fit" for one that clips shut.' : `No screw fits at the ${loose[0]}, so only the lip holds the halves together there.`;
}
export { CLAM, fastenerForHole };
