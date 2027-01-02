// The enclosure's cross-section stations, as the AI reads and edits them (pure; no kernel). The shell is a ruled loft through a table of
// stations along x; each is a rounded rectangle: half width at the bottom and at the top, bottom and top height, corner radii, the centre line
// in z. The table lives in enclosure.spec.stations.{monolith,bullet} as rows [x, hb, ht, yb, yt, rb, rt, zc?]; x may be "rear", "rear-1.2".
//   projectForAI -> enclosure_stations: { style, frame, stations:[{ i, x_mm, half_width_bottom_mm, ... }] }
//   op set_enclosure_stations { style?, stations:[{ i, half_width_bottom_mm?, half_width_top_mm?, y_bottom_mm?, y_top_mm?, radius_bottom_mm?, radius_top_mm?, x_mm?, center_z_mm? }] }
// The op checks, before anything is built, that the wall stays at least `wall` (never under 1.2 mm) and the clearance around every part along
// the edited segments; the exact check after the build is still the judge (the enclosure's own scorecard).
import { coord, frameOf, componentBox, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { fieldValue } from './expr.js';
import { autoRows } from './vent-rows.js';
import { caseFaces, followFaces, followLines } from './on-face.js';
import { SLIDE } from '../templates/pcb-enclosure/slide.js';
import { boardOf, clamshellPlan, lipWhole } from '../templates/pcb-enclosure/clamshell.js';
import { snapPlan } from '../templates/pcb-enclosure/snapfit.js';

export const MIN_WALL = 1.2;
const COLS = [['x_mm', 0], ['half_width_bottom_mm', 1], ['half_width_top_mm', 2], ['y_bottom_mm', 3], ['y_top_mm', 4], ['radius_bottom_mm', 5], ['radius_top_mm', 6], ['center_z_mm', 7]];
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

const encOf = (P) => P.features.find((f) => f.type === 'enclosure' && f.spec && f.spec.stations);
function refOf(P, f) {
  const sp = f.spec || {}, wall = fieldValue(P, f.wall, 1.6), clearance = fieldValue(P, f.clearance, 0.3);
  return { ref: frameOf(P.pcb || {}, { wall, clearance, xRear: sp.xRear ?? null, xFront: sp.xFront ?? null }), wall, clearance };
}
const tableKey = (style) => (style === 'bullet' ? 'bullet' : style === 'organic' ? 'organic' : 'monolith');

/** The station table in numbers with labels, for projectForAI. undefined when there is no enclosure. */
export function stationsForAI(P) {
  const f = encOf(P); if (!f) return undefined;
  const style = tableKey(f.style), tab = f.spec.stations[style] || f.spec.stations.monolith; if (!tab) return undefined;
  let ref; try { ref = refOf(P, f).ref; } catch (_) { return undefined; }
  return {
    style, frame: 'x along the length (front at small x), y up, z across. Symmetric about z = center_z_mm; edit with set_enclosure_stations.',
    wall_mm: fieldValue(P, f.wall, 1.6), clearance_mm: fieldValue(P, f.clearance, 0.3), min_wall_mm: MIN_WALL,
    stations: tab.map((r, i) => { const o = { i }; for (const [name, c] of COLS) o[name] = c === 0 ? r2(coord(r[0], ref)) : r2(num(r[c], 0)); return o; }),
  };
}

// profile of the loft at x: linear between stations (the loft is ruled)
function profileAt(st, x) {
  if (x <= st[0].x) return st[0]; if (x >= st[st.length - 1].x) return st[st.length - 1];
  let i = 0; while (i < st.length - 2 && x > st[i + 1].x) i++;
  const a = st[i], b = st[i + 1], t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x), L = (u, v) => u + (v - u) * t;
  return { hb: L(a.hb, b.hb), ht: L(a.ht, b.ht), yb: L(a.yb, b.yb), yt: L(a.yt, b.yt), zc: L(a.zc, b.zc) };
}

// ───────── the outer size
/** Outer size of the designed case from its own table: { length, width, height, stations }. x = length, z = width, y = height. */
export function caseSize(P) {
  const st = stationsForAI(P); if (!st) return null;
  const s = st.stations; // the rear cap sits flush inside the opening, so it adds no length
  return { length: r2(s[s.length - 1].x_mm - s[0].x_mm), width: r2(2 * Math.max(...s.map((q) => Math.max(q.half_width_bottom_mm, q.half_width_top_mm)))), height: r2(Math.max(...s.map((q) => q.y_top_mm)) - Math.min(...s.map((q) => q.y_bottom_mm))), stations: s };
}
/** The length the parts and the walls need, in mm: the length of the same case without a length asked for. `design(P)` makes the case of a project again; null when it cannot. */
export function fittedLength(P, design) {
  const f = encOf(P); if (!f) return null; if (!(f.spec.asked || {}).length) return caseSize(P).length;
  const Q = JSON.parse(JSON.stringify(P)); delete encOf(Q).spec.asked.length;
  try { return caseSize(design(Q)).length; } catch (_) { return null; }
}
/** A sliding lid holds the board down, so it stays close above the parts: a taller case gets its room under the board, and gives it back first. */
export const lowers = (P, by) => { const f = encOf(P); return f.architecture === 'slide' && (by > 0 || ((f.spec.asked || {}).floor || 0) >= -by - 1e-6); };
/** The edit that makes one size of the case `by` mm larger (axis 'length' | 'width' | 'height' | 'floor'): stations for set_enclosure_stations. */
export function sizeEdit(P, axis, by, size = caseSize(P)) {
  if (axis === 'length') { // the front moves; the rear is where the parts go in and the cap sits
    const f = encOf(P), tab = f.spec.stations[tableKey(f.style)] || f.spec.stations.monolith || [], front = Math.min(...((P.pcb || {}).components || []).filter((c) => c.box).map((c) => c.box[0]));
    return size.stations.filter((q) => typeof tab[q.i]?.[0] === 'number' && (q.x_mm <= front + 0.01 || q.i <= 1)).map((q) => ({ i: q.i, x_mm: r2(q.x_mm - by) }));
  }
  if (axis === 'width') return size.stations.map((q) => ({ i: q.i, half_width_bottom_mm: r2(q.half_width_bottom_mm + by / 2), half_width_top_mm: r2(q.half_width_top_mm + by / 2) }));
  if (axis === 'floor' || (axis === 'height' && lowers(P, by))) return size.stations.map((q) => ({ i: q.i, y_bottom_mm: r2(q.y_bottom_mm - by) }));
  return size.stations.map((q) => ({ i: q.i, y_top_mm: r2(q.y_top_mm + by) }));
}
/** The edit that rounds the corners by `mm`, as far as each section has room. keys: 'radius_top_mm' and/or 'radius_bottom_mm'. */
export const cornerEdit = (stations, keys, mm) => stations.map((q) => ({ i: q.i, ...Object.fromEntries(keys.map((k) => [k, roomFor(mm, q)])) }));
const roomFor = (mm, q) => +Math.max(0.3, Math.min(mm, Math.min(q.half_width_bottom_mm, q.half_width_top_mm, (q.y_top_mm - q.y_bottom_mm) / 2) - 0.2)).toFixed(2);
/** What stops the corners from being rounded by this edit: 'joint' when the two halves would not close (the lip goes all the way round, a snap-fit keeps its snaps and the room over them), 'screws' when one of them would have no room, false when nothing does. */
function stops(P, stations) {
  const f = encOf(P); if (f.architecture !== 'clamshell' && f.architecture !== 'snap') return false;
  const board = boardOf(P.pcb || {}); if (!board) return false;
  const sp = f.spec, { ref, wall, clearance } = refOf(P, f), now = stationsFor({ stations: sp.stations }, ref, f.style), st = now.map((s, i) => { const e = stations.find((q) => q.i === i) || {}; return { ...s, rb: e.radius_bottom_mm ?? s.rb, rt: e.radius_top_mm ?? s.rt }; });
  const yp = board.box[3], lip = (l) => lipWhole(l, wall, yp); if (!lip(st) && lip(now)) return 'joint';
  if (f.architecture === 'clamshell') { const enc = { wall, clearance, fastener: f.fastener || 'M2', style: f.style, clamshell: sp.clamshell }, screws = (l) => clamshellPlan(P.pcb, enc, l, ref).bolts.length; return screws(st) < screws(now) ? 'screws' : false; }
  const snaps = (l) => snapPlan(P.pcb, { wall, clearance, clamshell: sp.clamshell, snap: sp.snap, stations: sp.stations }, l, ref), a = snaps(now), b = snaps(st);
  return b.snaps.length >= a.snaps.length && b.need.dyTop <= Math.max(0.01, a.need.dyTop) ? false : 'joint';
}
/** The same edit, no rounder than the joint between the halves and their screws allow: { stations, joint: false | 'joint' | 'screws', what stopped it }. */
export function cornersThatJoin(P, stations, keys, mm) {
  const edit = (r) => cornerEdit(stations, keys, r); let joint = stops(P, edit(mm)); if (!joint) return { stations: edit(mm), joint };
  const most = Math.max(...edit(mm).flatMap((q) => keys.map((k) => q[k])));
  for (let r = Math.floor(Math.min(mm, most) * 10) / 10; r > 0.3; r = r2(r - 0.1)) { const why = stops(P, edit(r)); if (!why) return { stations: edit(r), joint }; joint = why; }
  return { stations: edit(0.3), joint };
}

/**
 * What an edit of the table asked for in terms of the whole case, on top of what was asked before: { length?, width?, height?, floor?, top?, bottom? } in mm (floor: how far the
 * underside went down; top and bottom: the corner radii). `whole` is false when the edit was something else too (one end narrower than the other), which a new table cannot keep.
 */
function askedBy(P, before, was, rows, prev = {}) {
  const now = caseSize(P), out = { ...prev }, d = (k) => rows.map((s, i) => s[k] - was[i][k]), even = (v) => v.every((x) => Math.abs(x - v[0]) < 0.011), some = (v) => v.some((x) => Math.abs(x) > 0.004);
  let whole = !some(d('zc'));
  if (some(d('hb')) || some(d('ht'))) { if (even([...d('hb'), ...d('ht')])) out.width = now.width; else whole = false; }
  if (some(d('yt'))) { if (even(d('yt'))) out.height = now.height; else whole = false; }
  if (some(d('yb'))) { if (even(d('yb'))) { out.floor = r2((out.floor || 0) - d('yb')[0]); out.height = now.height; } else whole = false; }
  if (some(d('x'))) { const by = now.length - before.length, want = sizeEdit(P, 'length', 0, now).map((q) => q.i); if (d('x').every((x, i) => Math.abs(x + (want.includes(i) ? by : 0)) < 0.011)) out.length = now.length; else whole = false; }
  for (const [k, key, name] of [['rb', 'radius_bottom_mm', 'bottom'], ['rt', 'radius_top_mm', 'top']]) if (some(d(k))) { const mm = Math.max(...rows.map((s) => s[k])); if (now.stations.every((q) => Math.abs(q[key] - roomFor(mm, q)) < 0.03)) out[name] = r2(mm); else whole = false; }
  if (out.unmet) { out.unmet = out.unmet.filter((k) => out[k] === prev[k]); if (!out.unmet.length) delete out.unmet; } // asked again: it is not a wish that waits any more
  return { asked: out, whole };
}
const ASKED = [['length', 'long'], ['width', 'wide'], ['height', 'high']];
/**
 * Puts the size and the corners a person asked for back on a table that was just made from the parts (mutates P). Returns { kept: [text], dropped: [text] }.
 * One that the case cannot have now (a clamshell needs more length, a sliding lid sharper top corners) is said once and waits in `unmet`: it comes back with a case that can.
 */
export function applyAsked(P, asked, locked = () => false) {
  const { unmet = [], ...keep } = asked, f = encOf(P), kept = [], dropped = [], bits = [], waits = [], quiet = { again: true };
  const cannot = (k, text) => { waits.push(k); if (!unmet.includes(k)) dropped.push(text); };
  const run = (stations) => { setStations(P, { stations }, locked, quiet); }, why = (e) => String(e.message || e).replace(/ — .*$/, '');
  if (keep.floor) { try { run(sizeEdit(P, 'floor', keep.floor)); } catch (_) { delete keep.floor; } }
  for (const [axis, word] of ASKED) {
    if (keep[axis] == null) continue;
    const size = caseSize(P), by = r2(keep[axis] - size[axis]);
    try {
      if (Math.abs(by) >= 0.05) { if (axis === 'length' && by < 0) throw new Error('the parts and the walls need that length'); run(sizeEdit(P, axis, by, size)); }
      bits.push(`${r2(keep[axis])} mm ${word}`);
    } catch (e) { cannot(axis, `the case is ${size[axis]} mm ${word}, not the ${r2(keep[axis])} mm you set: ${why(e)}`); }
  }
  if (bits.length) kept.push(`the case ${bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits[0]}`);
  for (const [name, key] of [['bottom', 'radius_bottom_mm'], ['top', 'radius_top_mm']]) {
    if (keep[name] == null) continue;
    try { const c = cornersThatJoin(P, caseSize(P).stations, [key], keep[name]); if (c.joint) throw new Error(c.joint === 'screws' ? 'its screws need that room' : 'the joint between the halves needs straighter walls'); run(c.stations); kept.push(`${name} corners rounded ${keep[name]} mm`); } catch (e) { cannot(name, `the ${name} corners are not ${keep[name]} mm round now: ${why(e)}`); }
  }
  if (Object.keys(keep).length) f.spec.asked = { ...keep, ...(waits.length ? { unmet: waits } : {}) }; else delete f.spec.asked;
  return { kept, dropped };
}

/** The connector openings go through the outer face wherever the section table puts it: each box is stretched to end 2 mm outside (never shortened). */
export function reachPorts(P, f = encOf(P)) {
  const tab = f && f.spec && f.spec.stations && (f.spec.stations[tableKey(f.style)] || f.spec.stations.monolith); if (!tab) return;
  let ref; try { ref = refOf(P, f).ref; } catch (_) { return; }
  const q = tab.map((r) => ({ x: coord(r[0], ref), h: Math.max(num(r[1], 0), num(r[2], 0)), yb: num(r[3], 0), yt: num(r[4], 0), z: num(r[7], 0) })), M = Math.max, m = Math.min;
  const face = { '-x': m(...q.map((s) => s.x)), '+y': M(...q.map((s) => s.yt)), '-y': m(...q.map((s) => s.yb)), '+z': M(...q.map((s) => s.z + s.h)), '-z': m(...q.map((s) => s.z - s.h)) };
  for (const c of (P.pcb && P.pcb.components) || []) {
    const d = c.opening, cut = d && face[d] !== undefined && (P.pcb.cutouts || []).find((x) => x.name === 'port: ' + c.name && x.box); if (!cut) continue;
    const i = 2 * 'xyz'.indexOf(d[1]) + (d[0] === '+' ? 1 : 0); cut.box[i] = d[0] === '+' ? M(cut.box[i], r2(face[d] + 2)) : m(cut.box[i], r2(face[d] - 2));
  }
}

/** Apply set_enclosure_stations to the project P (already a clone). Returns the log lines. Throws a plain sentence on a bad edit. */
export function setStations(P, op, locked = () => false, { again = false } = {}) { // again: a design is putting back what was asked; it moves the steps on the faces itself, once
  const facesBefore = again ? null : caseFaces(P);
  const f = encOf(P); if (!f) throw new Error('set_enclosure_stations needs an enclosure: design one first');
  if (f.locked) throw new Error(`"${f.name}" is locked by the user — cannot change its stations. Tell the user it needs unlocking.`);
  const style = tableKey(op.style || f.style);
  const tab = f.spec.stations[style]; if (!tab) throw new Error(`the enclosure has no station table for style ${style}`);
  const edits = Array.isArray(op.stations) ? op.stations : [];
  if (!edits.length) throw new Error('set_enclosure_stations needs stations: [{ i, half_width_bottom_mm, ... }]');
  const { ref, wall: w0, clearance } = refOf(P, f), wall = Math.max(MIN_WALL, w0);
  const next = tab.map((r) => [...r]), touched = new Set(), log = [];
  for (const e of edits) {
    const i = Number(e.i);
    if (!Number.isInteger(i) || i < 0 || i >= next.length) throw new Error(`no station ${e.i}: the table has stations 0..${next.length - 1}`);
    for (const [name, c] of COLS) {
      if (!(name in e)) continue;
      const v = Number(e[name]);
      if (!Number.isFinite(v)) throw new Error(`station ${i}: ${name} must be a number (mm)`);
      if (c === 0) { next[i][0] = v; } else next[i][c] = v;
      touched.add(i);
    }
    if (!touched.has(i)) throw new Error(`station ${i}: nothing to change (use ${COLS.map((c) => c[0]).join(', ')})`);
  }
  const read = (r) => ({ x: coord(r[0], ref), hb: num(r[1]), ht: num(r[2]), yb: num(r[3]), yt: num(r[4]), rb: num(r[5]), rt: num(r[6]), zc: num(r[7], 0) }), rows = next.map(read), was = tab.map(read);
  rows.forEach((s, i) => {
    if (i && !(s.x > rows[i - 1].x)) throw new Error(`station ${i}: x must stay in order (${r2(s.x)} is not after ${r2(rows[i - 1].x)})`);
    if (!(s.hb > 0 && s.ht > 0)) throw new Error(`station ${i}: half widths must be positive`);
    if (!(s.yt - s.yb > 2 * wall)) throw new Error(`station ${i}: the height ${r2(s.yt - s.yb)} mm leaves no room inside ${wall} mm walls`);
    if (s.rb < 0 || s.rt < 0 || s.rb > Math.min(s.hb, (s.yt - s.yb) / 2) || s.rt > Math.min(s.ht, (s.yt - s.yb) / 2)) throw new Error(`station ${i}: a corner radius is larger than half the section`);
  });
  const limit = f.architecture === 'slide' ? SLIDE.maxTopFillet : null;
  if (limit != null && [...touched].some((i) => rows[i].rt > limit + 1e-9 && rows[i].rt > was[i].rt + 1e-9)) throw new Error(`the rails of a sliding lid leave the top corners ${limit} mm at most. The bottom ones can be rounder`);
  // the wall and the clearance around every part, along the segments next to an edited station (the rest was fine before)
  const lo = Math.min(...[...touched].map((i) => rows[Math.max(0, i - 1)].x)), hi = Math.max(...[...touched].map((i) => rows[Math.min(rows.length - 1, i + 1)].x));
  for (const c of (P.pcb && P.pcb.components) || []) {
    let b; try { b = componentBox(c); } catch (_) { continue; }
    const cc = clearance + (Number(c.clearanceExtra) || 0), x0 = Math.max(b[0] - cc, lo), x1 = Math.min(c.insert === 'rear' ? ref.xRear - wall : b[1] + cc, hi);
    for (let x = x0, n = 0; x <= x1 + 1e-6 && n < 400; x += Math.max((x1 - x0) / 20, 0.25), n++) {
      const p = profileAt(rows, x), q = profileAt(was, x), need = cc + wall, half = Math.min(p.hb, p.ht), reach = (o) => Math.max(Math.abs(b[4] - o.zc), Math.abs(b[5] - o.zc)), zext = reach(p);
      const less = (now, before) => now < -1e-6 && now < before - 1e-6; // too little room, and less than it had: a case at the tightest level already hugs its parts closer than this rule, and an edit of its height is not to blame for that
      if (less(half - zext - need, Math.min(q.hb, q.ht) - reach(q) - need)) throw new Error(`the section at x = ${r2(x)} mm is too narrow for part "${c.name}". It needs ${r2(zext + need)} mm half width; the table has ${r2(half)} mm`);
      if (c.insert !== 'bottom' && less(b[2] - p.yb - need, b[2] - q.yb - need)) throw new Error(`the section at x = ${r2(x)} mm is too low for part "${c.name}". It starts at y = ${r2(b[2])} mm; wall and clearance end at ${r2(p.yb + need)} mm`);
      if (less(p.yt - need - b[3], q.yt - need - b[3])) throw new Error(`the section at x = ${r2(x)} mm is too short for part "${c.name}". It reaches y = ${r2(b[3])} mm; wall and clearance start at ${r2(p.yt - need)} mm`);
    }
  }
  const before = caseSize(P); f.spec.stations[style] = next;
  // a face that moved takes its own row of vents along, and the openings still have to reach through it
  const by = { top: Math.max(...rows.map((s) => s.yt)) - Math.max(...tab.map((r) => num(r[4]))), low: Math.min(...rows.map((s) => s.yb)) - Math.min(...tab.map((r) => num(r[3]))) };
  for (const { key, f: v } of autoRows(P)) if (Math.abs(by[key] || 0) > 1e-6 && Array.isArray(v.pos) && !v.locked) v.pos = [v.pos[0], Number.isFinite(Number(v.pos[1])) ? String(r2(Number(v.pos[1]) + by[key])) : `(${v.pos[1]}) + ${r2(by[key])}`, v.pos[2]];
  reachPorts(P, f);
  if (again) return log;
  // design_enclosure makes the table again from the parts: a size or a rounding of the whole case is put back on it, any other shape is not
  const got = style === tableKey(f.style) ? askedBy(P, before, was, rows, f.spec.asked) : { whole: false };
  if (got.asked && Object.keys(got.asked).length) f.spec.asked = got.asked; if (!got.whole) f.spec.stationsEdited = true;
  const follow = followLines(followFaces(P, facesBefore, locked)); log.push(...follow.map((l) => '~ ' + l));
  log.push(`~ stations ${[...touched].sort((a, b) => a - b).join(', ')} of the ${style} section`);
  return log;
}
