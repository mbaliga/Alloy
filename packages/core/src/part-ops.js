// Parts management for an imported assembly: pure functions over the document (Node-testable, no DOM).
//
//   asset.parts[i] = { i, name, bbox (STEP frame), tris, vol, tag, hidden?, deleted?, offset?: [x,y,z], locked?, raw?, comp?, ncomp? }
//     hidden   drawn or not (view only: nothing else changes)
//     deleted  the solid is gone: not drawn, not tagged, not fitted, not analysed. It stays in the list as a flag so every index
//              (rows, selection, the preview buffer, the B-rep match) stays valid and undo is a plain restore
//     offset   mm, x/y/z in the assembly's oriented frame (x = length, y = up, z = width); the part is moved by it in the preview,
//              the keep-outs made from the tags, the build's kept regions and so the analyses. [0,0,0] / absent = where the file put it
//     rot      degrees [x,y,z] in the oriented frame (the gizmo's own order), about the middle of the part's own box in the file; absent = not turned
//     raw/comp/ncomp  set on the pieces of "split into separate solids": the piece is connected component `comp` of the file's own
//              solid number `raw` (found again by the same rule when the project is opened from its STEP bytes)
//   pcb.components[] and pcb.keep[] made from tags carry part (the index) so a move or a delete finds them without a name match.
//   pcb.stale = { parts: [name], why, board } is set when a part the design was built around moved or went: the shell is out of date.
import { orientOf, orientBox, apply3, rotInFile, mergeMeshes, boxOf, meshVolume, previewCache } from './assembly.js';
import { stashSetup } from './yours.js';
import { keepOutName } from './file-name.js';
import { ROLES, ROLE_LABEL, findFamily, applyRole, roleOf } from './device.js';

export const live = (p) => !p.deleted;
export const offOf = (p) => (Array.isArray(p && p.offset) && p.offset.length === 3 ? p.offset : [0, 0, 0]);
const isZero = (o) => o.every((v) => v === 0);
export const rotOf = (p) => (Array.isArray(p && p.rot) && p.rot.length === 3 ? p.rot : [0, 0, 0]);
/** The box of a part's file box turned by rot (in the file frame, about its own middle), 8 corners. Exact for quarter turns, a safe box otherwise. */
function turnedBox(bbox, Rf) {
  const c = [0, 1, 2].map((k) => (bbox.min[k] + bbox.max[k]) / 2), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < 8; q++) {
    const d = [0, 1, 2].map((k) => (q >> k & 1 ? bbox.max[k] : bbox.min[k]) - c[k]), t = apply3(Rf, d);
    for (let k = 0; k < 3; k++) { const v = c[k] + t[k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  }
  return { min: mn.map((v) => +v.toFixed(4)), max: mx.map((v) => +v.toFixed(4)) };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
const T = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** An offset in the oriented frame as an offset in the STEP's own frame (the orientation is a rotation: its inverse is its transpose). */
export const stepOffset = (asset, off) => apply3(T(orientOf(asset)), off).map((v) => v + 0);
const assemblyIds = (P) => Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly');

/**
 * The asset as the design sees it: deleted solids have no tag, moved solids have their boxes moved (in the STEP frame, so the
 * orientation applies on top as everywhere else), and the overall box covers the solids that are left. Index-for-index with asset.parts.
 */
export function effAsset(a) {
  if (a._eff) return a;
  const parts = a.parts.map((p) => {
    const o = stepOffset(a, offOf(p));
    const r0 = isZero(rotOf(p)) ? p.bbox : turnedBox(p.bbox, rotInFile(orientOf(a), rotOf(p)));
    const bbox = isZero(o) ? r0 : { min: r0.min.map((v, k) => v + o[k]), max: r0.max.map((v, k) => v + o[k]) };
    return { ...p, bbox, tag: p.deleted ? '' : p.tag };
  });
  const lv = parts.filter(live);
  const bbox = lv.length ? { min: [0, 1, 2].map((k) => Math.min(...lv.map((p) => p.bbox.min[k]))), max: [0, 1, 2].map((k) => Math.max(...lv.map((p) => p.bbox.max[k]))) } : a.bbox;
  return { ...a, parts, bbox, _eff: true };
}
/** What the viewport needs per part. */
export function previewState(a) {
  return { tags: a.parts.map((p) => (p.deleted ? '' : p.tag || '')), hid: a.parts.map((p) => !!(p.hidden || p.deleted)), offsets: a.parts.map((p) => (isZero(offOf(p)) ? null : offOf(p))), rots: a.parts.map((p) => (isZero(rotOf(p)) ? null : rotOf(p))) };
}
/** The part's box in the oriented frame, with its offset: for framing, the gizmo and the keep-outs. */
export function partBox(a, i) { const e = effAsset(a); return orientBox(e.parts[i].bbox, orientOf(a)); }

// ── connected pieces of a triangle mesh
/** Triangles grouped by connected piece. Vertices that sit at the same place are one vertex (a STEP mesh repeats them per face). Ordered by each piece's first triangle. */
export function componentsOf(pos, idx) {
  const nv = pos.length / 3, canon = new Int32Array(nv), keys = new Map();
  for (let v = 0; v < nv; v++) {
    const k = Math.round(pos[v * 3] * 1000) + ',' + Math.round(pos[v * 3 + 1] * 1000) + ',' + Math.round(pos[v * 3 + 2] * 1000);
    let c = keys.get(k); if (c === undefined) { c = keys.size; keys.set(k, c); } canon[v] = c;
  }
  const par = new Int32Array(keys.size); for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const nt = idx.length / 3;
  for (let t = 0; t < nt; t++) { const a = find(canon[idx[t * 3]]), b = find(canon[idx[t * 3 + 1]]), c = find(canon[idx[t * 3 + 2]]); par[b] = a; par[find(c)] = find(a); }
  const byRoot = new Map(), out = [];
  for (let t = 0; t < nt; t++) { const r = find(canon[idx[t * 3]]); let g = byRoot.get(r); if (!g) { g = []; byRoot.set(r, g); out.push(g); } g.push(t); }
  return out;
}
/** One mesh-like ({ attributes.position.array, index.array }) per piece, vertices compacted. */
export function meshesOfPieces(pos, idx, pieces) {
  return pieces.map((tris) => {
    const map = new Map(), vs = [], ix = new Uint32Array(tris.length * 3);
    tris.forEach((t, n) => { for (let c = 0; c < 3; c++) { const v = idx[t * 3 + c]; let m = map.get(v); if (m === undefined) { m = vs.length; map.set(v, m); vs.push(v); } ix[n * 3 + c] = m; } });
    const p = new Float32Array(vs.length * 3); vs.forEach((v, n) => { p[n * 3] = pos[v * 3]; p[n * 3 + 1] = pos[v * 3 + 1]; p[n * 3 + 2] = pos[v * 3 + 2]; });
    return { attributes: { position: { array: p } }, index: { array: ix } };
  });
}
const sliceOfPreview = (pv, j) => {
  const p = pv.parts[j], pos = pv.pos.subarray(p.v0 * 3, (p.v0 + p.vn) * 3), idx = new Uint32Array(p.tn * 3);
  for (let k = 0; k < idx.length; k++) idx[k] = pv.idx[p.t0 * 3 + k] - p.v0;
  return { pos, idx };
};
const asMesh = ({ pos, idx }) => ({ attributes: { position: { array: pos } }, index: { array: idx } });

/**
 * The preview of an asset whose parts include split pieces, from the preview of the file as read (one part per solid of the file).
 * Part k of the asset is solid raw (or k when it has none) of the file, or connected piece comp of it.
 */
export function applySplits(rawPreview, asset) {
  if (!asset.parts.some((p) => p.raw != null)) return rawPreview;
  const pieces = new Map(), meshes = [];
  asset.parts.forEach((p, k) => {
    const r = p.raw != null ? p.raw : k, s = sliceOfPreview(rawPreview, r);
    if (p.comp == null) return meshes.push(asMesh(s));
    if (!pieces.has(r)) pieces.set(r, meshesOfPieces(s.pos, s.idx, componentsOf(s.pos, s.idx)));
    const m = pieces.get(r)[p.comp]; if (!m) throw new Error(`part "${p.name}" is piece ${p.comp + 1} of solid ${r + 1}, which the file does not have`);
    meshes.push(m);
  });
  return mergeMeshes(meshes);
}

// ── ops
const num = (v, what) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || Math.abs(n) > 1000) throw new Error(`${what} must be a number of millimetres between -1000 and 1000`); return n; };

/** The assembly, its id and the part an op names (an index, or a name: exact first, then a part whose name contains it). */
export function resolvePart(P, op, { allowDeleted = false } = {}) {
  const ids = assemblyIds(P), id = op.asset || ids[ids.length - 1], a = id && P.assets[id];
  if (!a || a.kind !== 'assembly') throw new Error('there is no imported assembly (Import > PCB assembly first)');
  let i = op.part;
  if (typeof i === 'string' && /^\d+$/.test(i)) i = +i;
  if (typeof i !== 'number') {
    const q = String(i == null ? '' : i).trim().toLowerCase();
    if (!q) throw new Error('say which part (its number or its name)');
    const cands = a.parts.map((p, k) => k).filter((k) => allowDeleted || live(a.parts[k]));
    let m = cands.filter((k) => a.parts[k].name.toLowerCase() === q);
    if (!m.length) m = cands.filter((k) => a.parts[k].name.toLowerCase().includes(q));
    if (!m.length) throw new Error(`no part named "${op.part}"`);
    if (m.length > 1) throw new Error(`"${op.part}" matches ${m.length} parts (${m.slice(0, 4).map((k) => `${k}: ${a.parts[k].name}`).join(', ')}${m.length > 4 ? ', …' : ''}); name one of them or use its number`);
    i = m[0];
  }
  if (!Number.isInteger(i) || !a.parts[i]) throw new Error(`no part number ${op.part}`);
  if (!allowDeleted && a.parts[i].deleted) throw new Error(`part "${a.parts[i].name}" was deleted`);
  return { id, a, i, p: a.parts[i] };
}

const compOf = (P, id, i) => ((P.pcb && P.pcb.components) || []).find((c) => c.source === id && (c.part === i || (Array.isArray(c.members) && c.members.includes(i)))); // a part inside a cluster box is found by its member list
const keepOf = (P, id, i) => ((P.pcb && P.pcb.keep) || []).find((k) => k.source === id && k.pi === i);
const hasEnclosure = (P) => P.features.some((f) => f.type === 'enclosure');
const markStale = (P, name, why, board) => {
  if (!hasEnclosure(P)) return;
  const s = P.pcb.stale || { parts: [], why, board: false };
  if (!s.parts.includes(name)) s.parts.push(name);
  s.why = why; s.board = s.board || !!board; P.pcb.stale = s;
};
const shiftBox = (box, d) => box.map((v, n) => r3(v + d[n >> 1]));

const GAP = 0.3, touches = (a, b) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + GAP && b.min[k] <= a.max[k] + GAP);
/** The parts that sit on the board, straight or on one another: a board and what is soldered to it are one rigid thing. [] when part i is not the board. */
export function onBoard(a, i) {
  if (!a.parts[i] || a.parts[i].tag !== 'board') return []; const box = a.parts.map((p, k) => (live(p) && p.tag !== 'case' ? partBox(a, k) : null)), on = new Set([i]), todo = [i];
  while (todo.length) { const b = box[todo.pop()]; box.forEach((q, k) => { if (q && !on.has(k) && touches(q, b)) { on.add(k); todo.push(k); } }); } on.delete(i); return [...on];
}
const deepIn = (b, q) => Math.min(...[0, 1, 2].map((k) => Math.min(b.max[k], q.max[k]) - Math.max(b.min[k], q.min[k])));
/**
 * The parts a person moved into the board, and how far beyond where they stood: [{ name, mm }]. A pin that goes through the board in the file is no fault, and a part that is only turned stays where it was: its
 * box reaches further than it does. meets(asset id, part, board) -> true | false where the exact solids can say whether the move took the part into the board, null where there is none (the box then counts).
 */
export function partsInBoard(P, meets = () => null) {
  const out = [];
  for (const id of assemblyIds(P)) {
    const a = P.assets[id], i = a.parts.findIndex((p) => live(p) && p.tag === 'board'); if (i < 0) continue; const still = { ...a, parts: a.parts.map((p) => ({ ...p, offset: undefined })) }, b = partBox(a, i), b0 = partBox(still, i);
    a.parts.forEach((p, k) => { if (k === i || !live(p) || p.tag === 'case' || !p.tag || isZero(offOf(p)) && isZero(offOf(a.parts[i]))) return; const mm = deepIn(b, partBox(a, k)) - Math.max(0, deepIn(b0, partBox(still, k))); if (mm > 0.05 && meets(id, k, i) !== false) out.push({ name: p.name, mm: Math.round(mm * 100) / 100 }); });
  }
  return out;
}

/** A part that feeds the design cannot be moved or deleted by a locked thing. Throws the plain-words reason. */
function checkLocks(P, id, i, p, verb) {
  if (p.locked) throw new Error(`part "${p.name}" is locked by the user — cannot ${verb} it. Tell the user it needs unlocking.`);
  const c = compOf(P, id, i);
  if (c && c.locked) throw new Error(`the keep-out made from "${p.name}" is locked by the user — cannot ${verb} the part. Tell the user it needs unlocking.`);
  const enc = P.features.find((f) => f.type === 'enclosure');
  if (enc && (c || keepOf(P, id, i)) && (enc.locked || (enc.body && P.bodies && P.bodies[enc.body] && P.bodies[enc.body].locked))) throw new Error(`the enclosure is locked by the user — cannot ${verb} "${p.name}", which it was designed around`);
}

/** After a part moved by delta (oriented frame): its keep-out, its connector opening and its kept region move with it. */
function followMove(P, id, i, p, delta, log) {
  const c = compOf(P, id, i), k = keepOf(P, id, i);
  if (c && Array.isArray(c.box) && !c.members) {
    c.box = shiftBox(c.box, delta); if (c.set && c.set.box) c.set.box = c.box.slice();
    if (Array.isArray(c.outline)) c.outline = c.outline.map(([y, z]) => [r3(y + delta[1]), r3(z + delta[2])]); // its (y, z) shadow goes with the box, or the checks would measure the place it left
    for (const cu of (P.pcb.cutouts || [])) if (cu.name === 'port: ' + c.name && Array.isArray(cu.box)) cu.box = shiftBox(cu.box, delta);
    log.push(`~ keep-out "${c.name}" moved with the part`);
  }
  if (k) { k.boxes = (k.boxes || []).map((b) => shiftBox(b, delta)); k.offset = offOf(p).slice(); log.push(`~ kept region "${k.name}" moved with the part`); }
  if (c || k) markStale(P, p.name, 'moved', c && c.role === 'board');
}
function heatFollows(P, was, now) { for (const h of ((P.analysis || {}).conditions || {}).heat || []) if (h.target && h.target.pcb === was) h.target.pcb = now; }
/** Takes a keep-out out, with its opening and the heat on it. */
function dropComp(P, c, log) {
  P.pcb.components = P.pcb.components.filter((x) => x !== c);
  P.pcb.cutouts = (P.pcb.cutouts || []).filter((x) => x.name !== 'port: ' + c.name);
  dropHeat(P, c.name, log);
  log.push(`− keep-out "${c.name}"`);
}
function dropHeat(P, name, log) {
  const heat = P.analysis && P.analysis.conditions && P.analysis.conditions.heat; if (!heat) return;
  const keep = heat.filter((x) => !(x.target && x.target.pcb === name)); if (keep.length !== heat.length) { P.analysis.conditions.heat = keep; log.push(`− heat source on "${name}" (the part is gone)`); }
}
/** After a part was deleted: its keep-out, opening, kept region and the heat it gave off go; the design is flagged. */
function followDelete(P, id, i, p, log) {
  const c = compOf(P, id, i), k = keepOf(P, id, i);
  if (c && !c.members) { stashSetup(P.assets[id], c); dropComp(P, c, log); }
  if (!c && !((P.pcb || {}).components || []).length) dropHeat(P, keepOutName(p.name, p.i), log); // watts that were given before there is a case
  if (k) { P.pcb.keep = P.pcb.keep.filter((x) => x !== k); log.push(`− kept region "${k.name}"`); }
  if (c || k) { markStale(P, p.name, 'deleted', c && c.role === 'board'); if (c && c.role === 'board') log.push('! the board was deleted: the enclosure has nothing to fit; undo, or tag another solid as the board and redesign'); }
}

/** Run one part op on the project P (already a copy) and return log lines. actor: 'ai' | 'user' | 'ext'. */
export function partOp(P, op, actor = 'ai') {
  const log = [];
  switch (op.op) {
    case 'set_part_visible': {
      if (op.all) { const a = resolvePart(P, { ...op, part: 0 }).a; a.parts.forEach((p) => { p.hidden = false; }); log.push('~ every part shown'); break; }
      const { p } = resolvePart(P, op); const vis = op.visible !== false;
      if (vis) delete p.hidden; else p.hidden = true;
      log.push(`~ ${vis ? 'show' : 'hide'} part "${p.name}"`); break;
    }
    case 'delete_part': {
      const { id, a, i, p } = resolvePart(P, op);
      checkLocks(P, id, i, p, 'delete');
      if (a.parts.filter(live).length <= 1) throw new Error('that is the last part of the assembly; remove the assembly instead');
      p.deleted = true; delete p.hidden;
      log.push(`− part "${p.name}"`); followDelete(P, id, i, p, log); break;
    }
    case 'restore_part': {
      const { id, a, i, p } = resolvePart(P, op, { allowDeleted: true });
      if (!p.deleted) throw new Error(`part "${p.name}" is not deleted`);
      delete p.deleted; log.push(`+ part "${p.name}" back`);
      if (p.tag && hasEnclosure(P)) { markStale(P, p.name, 'restored', false); log.push('! it is tagged: press generate keep-outs or redesign to use it again'); }
      break;
    }
    case 'set_part_role': {
      // one role for a family of solids (or one solid): inside | sticks | case | out. The board keeps being the board; a locked part is refused.
      const ids = assemblyIds(P), id = op.asset || ids[ids.length - 1], a = id && P.assets[id];
      if (!a || a.kind !== 'assembly') throw new Error('there is no imported assembly (Import > PCB assembly first)');
      const role = String(op.role || '').toLowerCase().replace(/[ -]/g, '_'), map = { sticks_out: 'sticks', stick_out: 'sticks', old_case: 'case', leave_out: 'out', keep: 'inside' }, r = map[role] || role;
      if (!ROLES.includes(r)) throw new Error(`role must be one of ${ROLES.join(', ')} (Inside, Sticks out, Old case, Leave out)`);
      const face = op.face == null || op.face === '' ? null : String(op.face);
      if (face != null && !['+x', '-x', '+y', '-y', '+z', '-z'].includes(face)) throw new Error('face must be one of +x, -x, +y, -y, +z, -z. It is the side of the enclosure the opening faces.');
      if (face != null && r !== 'sticks') throw new Error('face goes with role "sticks" only');
      let idx, label;
      if (op.family != null) { const f = findFamily(a, op.family); idx = f.idx; label = `${f.count} ${f.label}${f.count > 1 && !/s$/.test(f.label) ? 's' : ''}`; }
      else { const list = Array.isArray(op.part) ? op.part : [op.part]; if (!list.length) throw new Error('part is an empty list: name at least one part (or give a family)'); idx = list.map((x) => resolvePart(P, { asset: id, part: x }).i); label = idx.length === 1 ? `"${a.parts[idx[0]].name}"` : `${idx.length} parts`; }
      const todo = idx.filter((i) => live(a.parts[i]) && a.parts[i].tag !== 'board'), boards = idx.length - todo.length;
      if (!todo.length) throw new Error(op.family != null ? `${label} are the board and keep their role. Tag another solid as the board to change that.` : `"${a.parts[idx[0]].name}" is the board and keeps its role. Tag another solid as the board to change that.`);
      const held = (i) => a.parts[i].locked || (compOf(P, id, i) || {}).locked, locked = todo.filter(held); // a locked keep-out holds the part it was made from
      if (locked.length === todo.length) throw new Error(`${label} ${todo.length === 1 ? 'is' : 'are'} locked by the user — cannot change the role. Tell the user it needs unlocking.`);
      const go = todo.filter((i) => !held(i));
      let changed = 0; // a side said of a part that sticks out by itself is the side alone: its role stays the one it was given
      for (const i of go) { const p = a.parts[i], was = roleOf(p) + '|' + (p.roleSet ? 1 : 0); const only = !!face && p.role === 'sticks' && !p.roleSet; applyRole(p, r, !only); if (face && p.face !== face) { p.face = face; changed++; } else if (roleOf(p) + '|1' !== was) changed++; }
      log.push(`~ ${label}: ${ROLE_LABEL[r]}${face ? ` (opening on ${face})` : ''}${locked.length ? ` (${locked.length} locked part${locked.length === 1 ? '' : 's'} left as they were)` : ''}${boards ? ' (the board keeps its role)' : ''}`);
      if (changed && hasEnclosure(P)) { markStale(P, label.replace(/"/g, ''), 'changed', false); log.push('! the enclosure was designed with the old roles: it is out of date until you press redesign'); }
      break;
    }
    case 'move_part': {
      const { id, a, i, p } = resolvePart(P, op);
      checkLocks(P, id, i, p, 'move');
      const old = offOf(p).slice(), next = old.slice();
      if (op.reset) next.fill(0);
      for (const [k, ax] of ['x', 'y', 'z'].entries()) {
        if (op[ax] != null) next[k] = num(op[ax], ax);
        if (op['d' + ax] != null) next[k] = num(old[k] + num(op['d' + ax], 'd' + ax), 'the new ' + ax + ' offset');
      }
      const o = next.map((v) => r3(v) + 0);
      if (o.every((v, k) => v === old[k])) { log.push(`~ part "${p.name}" already there`); break; }
      const by = o.map((v, k) => v - old[k]), riders = onBoard(a, i); for (const k of riders) checkLocks(P, id, k, a.parts[k], 'move the board under');
      if (isZero(o)) delete p.offset; else p.offset = o;
      log.push(`~ move part "${p.name}" to ${o.map((v) => v.toFixed(2)).join(', ')} mm from where the file has it`);
      followMove(P, id, i, p, by, log);
      for (const k of riders) { const q = a.parts[k], n = offOf(q).map((v, j) => r3(v + by[j]) + 0); if (isZero(n)) delete q.offset; else q.offset = n; followMove(P, id, k, q, by, []); } // what sits on the board goes with it
      if (riders.length) { for (const c of P.pcb ? P.pcb.components || [] : []) if (c.source === id && Array.isArray(c.members) && c.box && c.members.every((k) => riders.includes(k))) c.box = shiftBox(c.box, by); log.push(`~ ${riders.length === 1 ? 'the part' : `the ${riders.length} parts`} on the board moved with it`); }
      break;
    }
    case 'rotate_part': {
      const { id, a, i, p } = resolvePart(P, op);
      checkLocks(P, id, i, p, 'rotate'); if (onBoard(a, i).length) throw new Error('The parts sit on the board, so it is not turned alone. To turn the whole board, turn it in the file and import it again.');
      if (keepOf(P, id, i)) throw new Error(`part "${p.name}" is kept in the design (its region is cut to a box that stays put): turning it would change what is kept. Move it, or remove the kept region first.`);
      const old = rotOf(p).slice(), next = old.slice(), ang = (v, what) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || Math.abs(n) > 720) throw new Error(`${what} must be a number of degrees between -720 and 720`); return n; };
      if (op.reset) next.fill(0);
      for (const [k, ax] of ['x', 'y', 'z'].entries()) {
        if (op[ax] != null) next[k] = ang(op[ax], ax);
        if (op['d' + ax] != null) next[k] = ang(old[k] + ang(op['d' + ax], 'd' + ax), 'the new ' + ax + ' angle');
      }
      const o = next.map((v) => Math.round(v * 100) / 100 + 0);
      if (o.every((v, k) => v === old[k])) { log.push(`~ part "${p.name}" already turned that way`); break; }
      if (isZero(o)) delete p.rot; else p.rot = o;
      log.push(`~ turn part "${p.name}" to ${o.map((v) => v.toFixed(1)).join(', ')} degrees (x, y, z) about its own middle`);
      if (compOf(P, id, i)) { const cs = compOf(P, id, i).set; if (cs) { delete cs.box; delete cs.cyl; } markStale(P, p.name, 'turned', compOf(P, id, i).role === 'board'); log.push('! its keep-out still has the old shape: generate keep-outs again or redesign'); }
      break;
    }
    case 'rename_part': {
      const { id, i, p } = resolvePart(P, op);
      const name = String(op.name == null ? '' : op.name).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
      if (!name) throw new Error('a part needs a name');
      const old = p.name; p.name = name;
      const c = compOf(P, id, i);
      if (c && c.name !== name) { // the keep-out keeps the same identity: heat sources, openings and extra room follow the new name
        const taken = new Set(P.pcb.components.filter((x) => x !== c).map((x) => x.name)), safe = name.replace(/[^\w -]+/g, '').trim().slice(0, 28) || `part ${i}`;
        let nn = safe, n = 2; while (taken.has(nn)) nn = `${safe} ${n++}`;
        const was = c.name; c.name = nn;
        for (const cu of P.pcb.cutouts || []) if (cu.name === 'port: ' + was) cu.name = 'port: ' + nn;
        heatFollows(P, was, nn);
        for (const key of ['portOverrides', 'partClearance', 'partTypes']) { const o = P.pcb[key]; if (o && typeof o === 'object' && !Array.isArray(o) && was in o) { o[nn] = o[was]; delete o[was]; } }
        for (const f of P.features || []) if (['button_cap', 'light_pipe'].includes(f.type) && f.part === was) f.part = nn; // the cap or pipe stays on its part
      }
      if (!c && !((P.pcb || {}).components || []).length) heatFollows(P, keepOutName(old, p.i), keepOutName(name, p.i));
      log.push(`~ rename part "${old}" to "${name}"`); break;
    }
    case 'set_part_locked': {
      if (actor !== 'user') throw new Error('only the user can lock or unlock a part');
      const { p } = resolvePart(P, op);
      if (op.locked === false) delete p.locked; else p.locked = true;
      log.push(`~ part "${p.name}" ${p.locked ? 'locked' : 'unlocked'}`); break;
    }
    case 'split_part': log.push(...splitPart(P, op)); break;
    default: throw new Error(`unknown part op "${op.op}"`);
  }
  return log;
}
/** A keep-out taken out by hand: the solids it was made from are left out of the design, so the next one does not put it back. Returns the log lines, or null when it was not made from a solid. */
export function leaveOut(P, c) {
  const a = P.assets && P.assets[c.source], idx = Array.isArray(c.members) ? c.members : typeof c.part === 'number' ? [c.part] : [];
  if (!a || a.kind !== 'assembly' || !idx.length) return null;
  const held = idx.map((i) => a.parts[i]).find((p) => p && p.locked); if (held) throw new Error(`part "${held.name}" is locked by the user — cannot leave it out. Tell the user it needs unlocking.`);
  const log = []; if (!c.members) stashSetup(a, c); dropComp(P, c, log);
  for (const i of idx) if (a.parts[i]) applyRole(a.parts[i], 'out', true);
  if (Array.isArray(P.pcb.kept)) P.pcb.kept = P.pcb.kept.filter((k) => !(k.source === c.source && idx.includes(k.part)));
  markStale(P, c.name, 'changed', c.role === 'board');
  log.push(`~ ${idx.length === 1 ? `"${a.parts[idx[0]].name}" is` : `${idx.length} parts are`} left out of the design (Parts, role Leave out)`);
  return log;
}
export const PART_OPS = ['set_part_visible', 'delete_part', 'restore_part', 'move_part', 'rotate_part', 'rename_part', 'set_part_locked', 'split_part'];

/** The reason a part cannot be split, or null when it can (needs the preview in memory). */
export function splitCheck(id, asset, i) {
  const p = asset.parts[i];
  if (p.comp != null) return 'This is already one of the pieces of a split solid.';
  const pv = previewCache.get(id, asset);
  if (!pv) return 'The preview is not loaded yet, so the solid cannot be looked at. Wait for it to appear.';
  const s = sliceOfPreview(pv, i), n = componentsOf(s.pos, s.idx).length;
  if (n < 2) return `"${p.name}" is one connected solid, so there is no seam to split along. Splitting works on a body made of pieces that do not touch.`;
  if (n > 400) return `"${p.name}" would become ${n} pieces, which is too many to list. Delete the small ones in the source first.`;
  return null;
}
function splitPart(P, op) {
  const { id, a, i, p } = resolvePart(P, op);
  const why = splitCheck(id, a, i); if (why) throw new Error(why);
  checkLocks(P, id, i, p, 'split');
  const pv = previewCache.get(id, a), s = sliceOfPreview(pv, i), comps = componentsOf(s.pos, s.idx), pm = meshesOfPieces(s.pos, s.idx, comps);
  // the file's own solid numbers are stamped once, before the first split, so a saved project can find its pieces again
  if (!a.parts.some((q) => q.raw != null)) a.parts.forEach((q, k) => { q.raw = k; });
  const meshes = a.parts.map((q, k) => (k === i ? null : asMesh(sliceOfPreview(pv, k))));
  const pieces = pm.map((m, k) => ({ i: 0, name: `${p.name} ${k + 1}`, tris: m.index.array.length / 3, bbox: boxOf(m.attributes.position.array), vol: Math.round(meshVolume(m.attributes.position.array, m.index.array)), tag: p.tag || '', raw: p.raw, comp: k, ncomp: pm.length, ...(p.hidden ? { hidden: true } : {}), ...(p.offset ? { offset: p.offset.slice() } : {}), ...(p.locked ? { locked: true } : {}) }));
  const newMeshes = [...meshes.slice(0, i), ...pm, ...meshes.slice(i + 1)];
  a.parts.splice(i, 1, ...pieces); a.parts.forEach((q, k) => { q.i = k; });
  const preview = mergeMeshes(newMeshes);
  previewCache.put(id, a, preview);
  // keep-outs made from this solid are gone (the solid is now n solids); later parts moved up the list
  const log = [`~ split "${p.name}" into ${pm.length} separate solids`], n = pm.length;
  const c = compOf(P, id, i), k = keepOf(P, id, i);
  if (P.pcb) {
    if (Array.isArray(P.pcb.kept)) P.pcb.kept = P.pcb.kept.filter((kp) => !(kp.source === id && kp.part === i)).map((kp) => (kp.source === id && kp.part > i ? { ...kp, part: kp.part + n - 1 } : kp));
    for (const x of [...(P.pcb.components || []), ...(P.pcb.keep || [])]) { if (x.source !== id) continue; if (Array.isArray(x.members)) x.members = x.members.map((m) => (m > i ? m + n - 1 : m)); const key = 'part' in x && typeof x.part === 'number' ? 'part' : 'pi'; if (typeof x[key] === 'number' && x[key] > i) x[key] += n - 1; }
    if (c || k) { if (c && !c.members) { P.pcb.components = P.pcb.components.filter((x) => x !== c); P.pcb.cutouts = (P.pcb.cutouts || []).filter((x) => x.name !== 'port: ' + c.name); } if (k) P.pcb.keep = P.pcb.keep.filter((x) => x !== k); markStale(P, p.name, 'split', c && c.role === 'board'); log.push('! it was part of the design: press generate keep-outs or redesign to use the pieces'); }
  }
  return log;
}
