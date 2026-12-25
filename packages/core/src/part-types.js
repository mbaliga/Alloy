// E7 "parts with meaning": what a part IS (a USB-C receptacle, a tactile switch, an LED, a coin cell, a LiPo pouch), and the requirement
// that follows from it. The types come from component library packages (an extension contributes `libraries` with `entries`, see
// examples/ext/component-library); Forge itself ships no part data. Tagging a part copies the entry's numbers into the document
// (pcb.partTypes[name]), so a saved project keeps its requirements, and its checks, when the package is gone (EXTENSIONS_SPEC 2.4).
//
//   pcb.partTypes[componentName] = { type, label, kind, ext, quality, source, req: { ...numbers } }
//
// Kinds and their requirement (checked exactly by src/occt/part-checks.js):
//   connector  external: the opening passes the plug's grip with clearance, and the plug's path is clear for its length
//              internal: room for the plug and its wires inside the case
//   switch     it can be pressed: a button cap over it (with the switch's travel) or a pin hole over the plunger
//   led        it can be seen: a light pipe over it or a window straight above it
//   cell       the part holds the cell (its box is at least the cell)
//   lipo       room above the pouch to swell (a share of its thickness)
// Pure functions over the document; the registry is module state filled by the extension registry (src/ext/registry.js).
import { an } from './article.js';
import { emptyPcb, featureLocked } from './model.js';
import { edgeDir, boardOf, PORT_SPAN, staysInside } from './port-edges.js';
import { refreshOpenings } from './port-ops.js';

export const KINDS = ['connector', 'switch', 'led', 'cell', 'lipo'];
const LIBS = new Map(); // extension id -> [{ id, label, entries: [entry] }]

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => fin(v) && v > 0;
const r2 = (v) => Math.round(v * 100) / 100;

/** Validate one library entry. Throws with the field that is wrong. Every number is millimetres unless named otherwise. */
export function validateEntry(e) {
  const at = `library entry "${(e && e.id) || '?'}"`;
  if (!e || typeof e !== 'object') throw new Error('a library entry must be an object');
  if (!/^[a-z0-9][a-z0-9.-]{0,47}$/.test(e.id || '')) throw new Error(`${at}: id must be lower case letters, digits, dots and dashes`);
  if (typeof e.label !== 'string' || !e.label || e.label.length > 80) throw new Error(`${at}: needs a label`);
  if (!KINDS.includes(e.kind)) throw new Error(`${at}: kind must be one of ${KINDS.join(', ')}`);
  if (!['typical', 'datasheet', 'measured'].includes(e.quality)) throw new Error(`${at}: quality must be typical, datasheet or measured`);
  if (typeof e.source !== 'string' || e.source.length < 8) throw new Error(`${at}: needs a source (the kind of document the numbers come from)`);
  if (e.size != null && !(Array.isArray(e.size) && e.size.length === 3 && e.size.every(pos))) throw new Error(`${at}: size must be [width, depth, height] in mm`);
  if (e.names != null && !(Array.isArray(e.names) && e.names.every((n) => typeof n === 'string' && n.length < 60))) throw new Error(`${at}: names must be a list of patterns`);
  for (const n of e.names || []) { try { new RegExp(n, 'i'); } catch (_) { throw new Error(`${at}: "${n}" is not a valid name pattern`); } }
  const q = e.req || {};
  if (typeof q !== 'object') throw new Error(`${at}: req must be an object`);
  if (e.kind === 'connector') {
    if (typeof q.external !== 'boolean') throw new Error(`${at}: req.external must be true (needs an opening) or false (stays inside)`);
    if (!Array.isArray(q.grip) || q.grip.length !== 2 || !(q.grip[0] == null || pos(q.grip[0])) || !pos(q.grip[1])) throw new Error(`${at}: req.grip must be [width, height] of the plug in mm (width may be null when it follows the pin count)`);
    if (q.grip[0] == null && !(pos(q.pitch) && fin(q.housing) && q.housing >= 0)) throw new Error(`${at}: a grip width that follows the pin count needs req.pitch and req.housing`);
    if (!(pos(q.path) && q.path <= 60)) throw new Error(`${at}: req.path must be 0 to 60 mm`);
    if (!(fin(q.clearance) && q.clearance >= 0 && q.clearance <= 2)) throw new Error(`${at}: req.clearance must be 0 to 2 mm`);
  } else if (e.kind === 'switch') {
    if (!(pos(q.travel) && q.travel <= 3)) throw new Error(`${at}: req.travel must be above 0 and at most 3 mm`);
    if (!(pos(q.plunger) && q.plunger <= 20)) throw new Error(`${at}: req.plunger (diameter) must be above 0 and at most 20 mm`);
  } else if (e.kind === 'led') {
    if (!(pos(q.pipe) && q.pipe <= 10)) throw new Error(`${at}: req.pipe (light pipe diameter) must be above 0 and at most 10 mm`);
  } else if (e.kind === 'cell') {
    if (!(pos(q.d) && pos(q.t))) throw new Error(`${at}: req.d and req.t (cell diameter and thickness) must be above 0`);
  } else if (e.kind === 'lipo') {
    if (!(pos(q.swell) && q.swell <= 0.5)) throw new Error(`${at}: req.swell must be a share of the thickness above 0 and at most 0.5`);
    if (!(fin(q.swellMin) && q.swellMin >= 0 && q.swellMin <= 5)) throw new Error(`${at}: req.swellMin must be 0 to 5 mm`);
  }
  return e;
}

/** Register the libraries a package contributes (manifest `contributes.libraries[].entries`). A bad entry refuses the whole package's libraries. */
export function registerLibraries(extId, libs) {
  unregisterLibraries(extId);
  const out = [];
  for (const L of libs || []) {
    const entries = Array.isArray(L.entries) ? L.entries : [];
    for (const e of entries) validateEntry(e);
    out.push({ id: L.id, label: L.label, entries: entries.map((e) => JSON.parse(JSON.stringify(e))) });
  }
  if (out.some((L) => L.entries.length)) LIBS.set(extId, out);
}
export function unregisterLibraries(extId) { LIBS.delete(extId); }
/** Every registered entry: [{ ext, ...entry }]. The first package to register an id wins. */
export function libraryEntries() {
  const seen = new Set(), out = [];
  for (const [ext, libs] of LIBS) for (const L of libs) for (const e of L.entries) if (!seen.has(e.id)) { seen.add(e.id); out.push({ ext, ...e }); }
  return out;
}
export const libraryEntry = (type) => libraryEntries().find((e) => e.id === type) || null;
export const hasLibrary = () => libraryEntries().length > 0;
/** The types as the AI sees them: id, label and kind only (the numbers are copied into the document when a part is tagged). */
export function libraryForAI() {
  const all = libraryEntries();
  return all.length ? all.map((e) => ({ type: e.id, label: e.label, kind: e.kind })) : undefined;
}

// ───────────────────────── reading the document
export const partTypeOf = (pcb, name) => (pcb && pcb.partTypes && pcb.partTypes[name]) || null;
export const hasPartTypes = (pcb) => !!(pcb && pcb.partTypes && Object.keys(pcb.partTypes).length);
const boxOf = (c) => c.box;
const centre = (b) => [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2];

/**
 * The side a connector's plug comes from: the edge it faces (port-edges.js), else the nearest edge of the board.
 * '+z' | '-z' | '-x' | '+x', or '+y' for a top-entry part.
 */
export function plugDir(pcb, comp, pt) {
  if (pt && pt.req && pt.req.entry === 'top') return '+y';
  const board = boardOf(pcb); if (!board || !comp.box) return '+z';
  const d = edgeDir(comp.box, board.box); if (d) return d;
  const [bx0, bx1, , , bz0, bz1] = board.box, [x0, x1, , , z0, z1] = comp.box;
  const gaps = [['+z', bz1 - z1], ['-z', z0 - bz0], ['-x', x0 - bx0], ['+x', bx1 - x1]];
  gaps.sort((a, b) => a[1] - b[1]);
  return gaps[0][0];
}

/** The plug's grip [width, height] for a tagged connector, with the width from the pin count when the entry says so (JST-PH). */
export function gripOf(comp, pt, dir) {
  const q = pt.req, b = comp.box;
  if (q.grip[0] != null) return { w: q.grip[0], h: q.grip[1], pins: null };
  const along = dir === '+z' || dir === '-z' ? b[1] - b[0] : dir === '+y' ? Math.max(b[1] - b[0], b[5] - b[4]) : b[5] - b[4];
  const pins = Math.max(2, Math.min(16, Math.round((along - q.housing) / q.pitch) + 1));
  return { w: r2(q.pitch * (pins - 1) + q.housing), h: q.grip[1], pins };
}

/**
 * The plug of a tagged connector as boxes in the enclosure frame: `grip` is its cross-section (+ 2 x pad) from the part's mating face out
 * along its direction for `len` mm. Returns { dir, face, box } where box = [x0,x1,y0,y1,z0,z1].
 */
export function plugBox(pcb, comp, pt, { pad = 0, from = 0, len = null } = {}) {
  const dir = plugDir(pcb, comp, pt), g = gripOf(comp, pt, dir), b = comp.box, [cx, cy, cz] = centre(b);
  const L = len == null ? pt.req.path : len, hw = g.w / 2 + pad, hh = g.h / 2 + pad;
  if (dir === '+y') { const f = b[3]; return { dir, face: f, box: [cx - hw, cx + hw, f + from, f + from + L, cz - hw, cz + hw] }; }
  if (dir === '+z') { const f = b[5]; return { dir, face: f, box: [cx - hw, cx + hw, cy - hh, cy + hh, f + from, f + from + L] }; }
  if (dir === '-z') { const f = b[4]; return { dir, face: f, box: [cx - hw, cx + hw, cy - hh, cy + hh, f - from - L, f - from] }; }
  if (dir === '-x') { const f = b[0]; return { dir, face: f, box: [f - from - L, f - from, cy - hh, cy + hh, cz - hw, cz + hw] }; }
  const f = b[1]; return { dir, face: f, box: [f + from, f + from + L, cy - hh, cy + hh, cz - hw, cz + hw] };
}

/** Margin the opening is cut beyond the plug's clearance, so the exact check (which probes at grip + clearance) is not decided on a touching face. */
export const PLUG_MARGIN = 0.05;

/**
 * The opening of an external connector grown to pass its plug: the cross-section of `box` (an opening from portCutouts) widened to the grip
 * + 2 x (clearance + margin), centred on the part. Only the two cross dimensions change; the depth stays. Returns a new box.
 */
export function growOpening(pcb, comp, pt, dir, box) {
  if (!pt || pt.kind !== 'connector' || !pt.req.external) return box;
  const g = gripOf(comp, pt, dir), c = centre(comp.box), e = pt.req.clearance + PLUG_MARGIN, out = [...box];
  const grow = (i, ctr, half) => { out[2 * i] = r2(Math.min(out[2 * i], ctr - half)); out[2 * i + 1] = r2(Math.max(out[2 * i + 1], ctr + half)); };
  const wAxis = dir === '+z' || dir === '-z' ? 0 : 2;
  grow(wAxis, c[wAxis], g.w / 2 + e); grow(1, c[1], g.h / 2 + e);
  return out;
}

/**
 * The room a tagged part needs that its own box does not hold, as a grown box for the frame generator (autoSpec): an internal connector
 * reaches out along its plug's path, a LiPo pouch upward by its swelling allowance. Returns the box, or null when nothing is added.
 */
export function roomBox(pcb, comp) {
  const pt = partTypeOf(pcb, comp.name); if (!pt || !comp.box) return null;
  if (pt.kind === 'connector' && !pt.req.external) {
    const p = plugBox(pcb, comp, pt, { pad: 0 }), b = [...comp.box], pb = p.box;
    for (let i = 0; i < 3; i++) { b[2 * i] = Math.min(b[2 * i], pb[2 * i]); b[2 * i + 1] = Math.max(b[2 * i + 1], pb[2 * i + 1]); }
    return b;
  }
  if (pt.kind === 'lipo') { const b = [...comp.box]; b[3] += swellOf(comp, pt); return b; }
  return null;
}
/** The swelling allowance of a pouch (mm): its share of the thickness, at least swellMin. */
export const swellOf = (comp, pt) => r2(Math.max(pt.req.swellMin, pt.req.swell * (comp.box[3] - comp.box[2])));

/** The pcb block as the frame generator sees it with every tagged part's extra room. The same object when no part needs any. */
export function withTypeRoom(pcb) {
  if (!hasPartTypes(pcb)) return pcb;
  let any = false;
  const comps = (pcb.components || []).map((c) => { const b = roomBox(pcb, c); if (!b) return c; any = true; return { ...c, box: b }; });
  return any ? { ...pcb, components: comps } : pcb;
}

// ───────────────────────── guessing a type from a part's name and size (used by the rules reader; it always says what it guessed)
const footprint = (b) => [b[1] - b[0], b[5] - b[4]].sort((x, y) => x - y);
/** The library entry a part most likely is, or null. Name first (the entry's patterns), then the size closest to the entry's. */
export function guessType(comp, { kind = null } = {}) {
  if (!comp || !comp.box) return null;
  const name = String(comp.name || ''), fp = footprint(comp.box);
  const cands = libraryEntries().filter((e) => (!kind || e.kind === kind) && (e.names || []).some((n) => new RegExp(n, 'i').test(name)));
  if (!cands.length) return null;
  const score = (e) => { if (!e.size) return 50; const s = [e.size[0], e.size[1]].sort((x, y) => x - y); return Math.abs(s[0] - fp[0]) + Math.abs(s[1] - fp[1]); };
  cands.sort((a, b) => score(a) - score(b));
  return cands[0];
}

// ───────────────────────── the op
const enclosureOf = (P) => (P.features || []).find((f) => f.type === 'enclosure');

/** The requirement in words, for the log, the reply and the check row. */
export function requirementText(comp, pt, pcb) {
  const q = pt.req;
  if (pt.kind === 'connector') {
    const dir = plugDir(pcb, comp, pt), g = gripOf(comp, pt, dir);
    const plug = `${g.pins ? `${g.pins}-pin ` : ''}plug ${g.w} x ${g.h} mm`;
    return q.external ? `an opening that passes the ${plug} with ${q.clearance} mm clearance, and its path clear for ${q.path} mm` : `room inside for the ${plug} and its wires (${q.path} mm)`;
  }
  if (pt.kind === 'switch') return `a button cap over it with ${q.travel} mm of travel, or a pin hole over the plunger`;
  if (pt.kind === 'led') return 'a light pipe over it, or a window straight above it';
  if (pt.kind === 'cell') return `a holder for a ${q.d} x ${q.t} mm cell (the part at least that big)`;
  return `${swellOf(comp, pt)} mm of room above it to swell (${Math.round(q.swell * 100)} % of its thickness)`;
}

/**
 * { op:'set_part_type', part, type }: tag a pcb part as a library type (type null or '' clears it). The entry's numbers are copied into the
 * document. A connector's opening grows to pass its plug at once; the room an internal connector or a pouch needs is made by the next
 * design_enclosure, and the log says so.
 */
export function setPartType(P, op, actor = 'ai') {
  P.pcb = Object.assign(emptyPcb(), P.pcb || {});
  const comp = P.pcb.components.find((c) => c.name === op.part);
  if (!comp) throw new Error(`no part "${op.part}" in the pcb block (parts: ${P.pcb.components.map((c) => c.name).join(', ') || 'none'})`);
  if (comp.role === 'board') throw new Error(`"${comp.name}" is the board; tag one of the parts on it`);
  if (comp.locked) throw new Error(`pcb component "${comp.name}" is locked by the user`);
  const f = enclosureOf(P);
  if (f && featureLocked(P, f)) throw new Error(`the enclosure "${f.name}" is locked by the user — cannot change it. Tell the user it needs unlocking.`);
  const all = { ...(P.pcb.partTypes || {}) };
  if (op.type == null || op.type === '') {
    if (!all[comp.name]) return [];
    delete all[comp.name];
    if (Object.keys(all).length) P.pcb.partTypes = all; else delete P.pcb.partTypes;
    refreshOpenings(P);
    return [`~ "${comp.name}": no part type`];
  }
  const e = libraryEntry(String(op.type));
  if (!e) {
    const have = libraryEntries().map((x) => x.id);
    throw new Error(have.length ? `no part type "${op.type}" in the installed component libraries (types: ${have.join(', ')})` : 'no component library is installed: add the Component library package (Settings > Extensions) to tag parts by type');
  }
  if (e.kind === 'connector' && !comp.box) throw new Error(`"${comp.name}" has no box to place a plug against`);
  const pt = { type: e.id, label: e.label, kind: e.kind, ext: e.ext, quality: e.quality, source: e.source, req: JSON.parse(JSON.stringify(e.req || {})) };
  if (JSON.stringify(all[comp.name]) === JSON.stringify(pt)) return [];
  all[comp.name] = pt; P.pcb.partTypes = all;
  refreshOpenings(P); // a connector's opening grows to pass its plug (or goes, for one that stays inside)
  const out = [`~ "${comp.name}" is ${an(e.label)} (${e.quality} values): needs ${requirementText(comp, pt, P.pcb)}`];
  if (staysInside(P.pcb, comp)) out.push(`~ "${comp.name}" stays inside the case: it gets no opening`);
  if (e.kind === 'connector' && e.req.external && !edgeDir(comp.box, (boardOf(P.pcb) || {}).box || comp.box)) out.push(`~ "${comp.name}" does not reach an edge of the board, so it has no opening: its plug cannot reach it from outside`);
  if (roomBox(P.pcb, comp) && f) out.push(`~ the cavity round it makes the room it needs; design the enclosure again (design_enclosure) so the outside grows with it`);
  return out;
}

/** Sizes the entry expects, to say when a tag looks wrong for the part (shown, never enforced: the check rows are the judge). */
export function sizeNote(comp, e) {
  if (!e.size || !comp.box) return '';
  const fp = footprint(comp.box), s = [e.size[0], e.size[1]].sort((x, y) => x - y);
  return Math.abs(fp[0] - s[0]) > 2.5 || Math.abs(fp[1] - s[1]) > 2.5 ? `${comp.name} is ${r2(fp[0])} x ${r2(fp[1])} mm across, ${an(e.label)} is about ${s[0]} x ${s[1]}` : '';
}
export { PORT_SPAN };
