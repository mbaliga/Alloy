// What Forge makes again, and which fields of it are the person's. A design, a refit after a changed wall or parameter, new part shapes, a new guess of the parts and a board
// that is read again all rebuild things that also carry values a person set. This is the one list of both kinds: what is `yours` goes over to the new thing, what is `made`
// is worked out again. A field in neither list goes over too (losing a person's value is the worse mistake), and forge/test_yours.mjs fails until it is listed.
const list = (...l) => l.join(' ').split(' ');
export const YOURS = {
  // pcb.components[]: the room kept free for a part, made from the tagged parts (pcb-tags.js)
  component: {
    yours: list('mass_g stiffness shock_limit_g locked clearance sensitive emitter edgeSlot', 'exposed paddle set'),
    made: list('name kind role box cyl outline source part', 'members insert cradle wall opening openDir stick stickAuto', 'what mouth noOpen flushTip tipRecess recessBy recessGap recessN recessParts recessBoard recessPast slot'),
  },
  // assets[].parts[]: a solid of an imported assembly (part-ops.js); made is what the file says
  part: {
    yours: list('name tag role roleSet face hidden deleted offset', 'rot locked setup raw comp ncomp'),
    made: list('i key tris bbox vol holes what'),
  },
  // assets[]: the imported assembly itself
  assembly: {
    yours: list('name orient guess power_W starter holes parts'),
    made: list('kind tris bbox stepB64 sig stepDropped axes'),
  },
  // the enclosure step (assembly-design.js); spec is the table below
  enclosure: {
    yours: list('id name body capBody op style architecture wall', 'clearance cap fastener textureDensity textureDepth textureGap textureSeed fit', 'suppressed locked stylePack'),
    made: list('type spec'),
  },
  // enclosure.spec: made from the parts, apart from the choices kept in it
  spec: {
    yours: list('asked screws fastener vents'),
    made: list('yBottom xFront xRear stations stationsEdited cap texture print', 'bedName compact clamshell snap slide referencePlasticMm3 wallHeld'),
  },
  // a row of vents (vent-rows.js): a value that differs from what the design wrote is the person's
  row: {
    yours: list('id name suppressed locked op body length width', 'h anchor pos rot mirror pat patN patD', 'patN2 patD2 patAxis patAngle patCenter'),
    made: list('type auto row on'),
  },
  // the pcb block
  pcb: {
    yours: list('name board supports cutouts portOverrides partClearance partTypes partShapes'),
    made: list('components keep kept stale'),
  },
};
const MADE = Object.fromEntries(Object.entries(YOURS).map(([k, v]) => [k, new Set(v.made)]));
/** The fields of a made thing that go over to the one made in its place. */
export const yoursOf = (what, o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => !MADE[what].has(k) && v !== undefined));
/** True when a field is in neither list. */
export const unlisted = (what, k) => !YOURS[what].yours.includes(k) && !MADE[what].has(k);

// ───────── the room kept free for a part
/** Fields a design works out that a person (or the AI, on request) can still set by hand with set_pcb_component. The value set is remembered in `set` and wins over the made one. */
export const SETTABLE = ['kind', 'box', 'cyl', 'role', 'insert', 'cradle', 'wall'];
const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.02 : a && b && typeof a === 'object' && typeof b === 'object' ? Object.keys({ ...a, ...b }).every((k) => near(a[k], b[k])) : (a ?? null) === (b ?? null));
/** A component written over an existing one: it stays bound to the same solid, and what was changed by hand is remembered. */
export function overwriteComponent(old, next) {
  const c = { ...next }; if (old.source == null) return c;
  for (const k of ['source', 'part', 'members']) if (k in old) c[k] = old[k];
  const set = { ...(old.set || {}) };
  for (const k of SETTABLE) if (!near(old[k], c[k])) set[k] = c[k] ?? null;
  if (set.box || set.cyl) delete c.outline; // the shadow of the part goes with its own box
  if (Object.keys(set).length) c.set = set; else delete c.set;
  return c;
}
/** What a person set on a component, without the default way it is made; null when there is nothing. */
export function setupOf(c) {
  const y = yoursOf('component', c); if (y.clearance === 'normal') delete y.clearance; if (!y.locked) delete y.locked;
  return Object.keys(y).length ? y : null;
}
/** Puts what a person set on a component onto the one made in its place. */
export function putSetup(c, setup) {
  if (!setup) return c;
  Object.assign(c, JSON.parse(JSON.stringify(setup)));
  for (const [k, v] of Object.entries(c.set || {})) if (v === null) delete c[k]; else c[k] = JSON.parse(JSON.stringify(v));
  if (c.set && (c.set.box || c.set.cyl)) delete c.outline;
  return c;
}
/** A size set by hand is in the frame of the case: after the board is turned it means nothing any more. */
export function forgetShapes(P, source) {
  for (const c of (P.pcb && P.pcb.components) || []) if (c.source === source) delete c.set;
  for (const p of P.assets[source].parts || []) if (p.setup) delete p.setup.set;
}
/** A part that left the design (deleted, left out) keeps what was set on it, for when it comes back. */
export function stashSetup(asset, c) {
  const s = setupOf(c); if (!s || !asset || typeof c.part !== 'number' || !asset.parts[c.part]) return;
  asset.parts[c.part].setup = s;
}

// ───────── a board that is read again
const keyOf = (p, i, parts) => (p.key != null ? p.key : `${p.name}#${parts.slice(0, i).filter((q) => q.name === p.name).length}`);
/** The solids of the file as they were before a split: [{ key, idx: [indexes into parts] }]. */
function solidsOf(parts) {
  if (!parts.some((p) => p.raw != null)) return parts.map((p, i) => ({ key: keyOf(p, i, parts), idx: [i] }));
  const by = new Map(); parts.forEach((p, i) => { const r = p.raw != null ? p.raw : i; if (!by.has(r)) by.set(r, []); by.get(r).push(i); });
  return [...by.keys()].sort((a, b) => a - b).map((r) => { const idx = by.get(r), p = parts[idx[0]]; return { key: p.comp == null ? keyOf(p, idx[0], parts) : null, n: parts[idx[0]].ncomp, idx }; });
}
const FILE = YOURS.part.made;
/**
 * The assembly `fresh`, just read from its file, with everything a person set on `old`, the same board as it was: { asset, same, kept, added, gone, map }.
 * same: the file holds the same solids; else a solid is known by its name and place among its namesakes, and added / gone name the others. map: old index -> new index.
 */
export function carryAssembly(old, fresh) {
  const a = JSON.parse(JSON.stringify(old)), was = solidsOf(old.parts), now = fresh.parts.map((p, i) => keyOf(p, i, fresh.parts));
  const same = was.length === now.length && was.every((s, i) => s.key == null || s.key === now[i]), split = old.parts.some((p) => p.raw != null);
  const out = { ...Object.fromEntries(Object.entries(fresh).filter(([k]) => YOURS.assembly.made.includes(k))), added: [], gone: [] };
  const over = (p, f) => { const q = { ...p }; for (const k of FILE) if (f[k] !== undefined) q[k] = JSON.parse(JSON.stringify(f[k])); for (const k of ['holes', 'what']) if (f[k] === undefined) delete q[k]; return q; };
  const { added, gone, ...file } = out, map = new Map(); for (const k of YOURS.assembly.made) if (!(k in file)) delete a[k];
  if (same && split) { // the pieces are found again in the solids by the same rule, so the list stays as it is
    a.parts = a.parts.map((p, i) => { map.set(i, i); return p.comp == null ? { ...over(p, fresh.parts[p.raw ?? i]), i } : p; });
    return { asset: Object.assign(a, file), same, kept: a.parts.length, added, gone, map };
  }
  const used = new Set();
  a.parts = fresh.parts.map((f, n) => {
    const s = same ? was[n] : was.find((x) => x.key != null && x.key === now[n] && x.idx.length === 1);
    if (!s) { added.push(f.name); return JSON.parse(JSON.stringify(f)); }
    used.add(s); map.set(s.idx[0], n);
    const { raw, comp, ncomp, ...p } = over(old.parts[s.idx[0]], f); return JSON.parse(JSON.stringify(p));
  });
  for (const s of was) if (!used.has(s)) gone.push(old.parts[s.idx[0]].name);
  return { asset: Object.assign(a, file), same, kept: used.size, added, gone, map };
}
/** After carryAssembly the solids can have other numbers: everything in the pcb block that names a solid by its number follows. Mutates pcb. */
export function renumber(pcb, source, map) {
  const go = (x, k) => { if (typeof x[k] !== 'number') return true; if (!map.has(x[k])) return false; x[k] = map.get(x[k]); return true; };
  for (const c of pcb.components || []) if (c.source === source) { if (Array.isArray(c.members)) c.members = c.members.filter((m) => map.has(m)).map((m) => map.get(m)); if (!go(c, 'part')) c.part = null; }
  if (pcb.keep) pcb.keep = pcb.keep.filter((k) => k.source !== source || go(k, 'pi'));
  if (pcb.kept) pcb.kept = pcb.kept.filter((k) => k.source !== source || go(k, 'part'));
}
