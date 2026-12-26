// The bodies a document names: one place that knows every field holding a body's name, for the lists people pick from, the checks that a name
// exists, and rename_body (model.js), which must reach every one of them. Pure functions over the document; imports nothing.

/** Feature fields that hold a body name, besides `body` itself. test_bodies.mjs fails when a new text field is in neither this list nor its own. */
export const BODY_FIELDS = {
  enclosure: ['capBody'], split: ['other'], sketch: ['onBody'], combine: ['tool', 'result'], mirror_body: ['into'], align: ['to'], button_cap: ['wall'], light_pipe: ['wall'],
};
/** Of those, the ones that make a body (the rest only name one that is there). */
const MAKES = { enclosure: ['capBody'], split: ['other'], combine: ['result'], mirror_body: ['into'] };
/** The name the kernels use when a field is blank. */
const BLANK = { enclosure: { body: 'Shell' }, keep_from: { body: 'Shell' } };
/** Stored settings of the bundled analysis packages that name bodies: { id: [[key, list], ...] }, each entry of the list with a `body`. */
const EXT_LISTS = { 'xyz.mdhv.structural': [['settings', 'preloads']], 'xyz.mdhv.thermal-3d': [['settings', 'fixed']] };

const feats = (P) => ((P && P.features) || []).filter((f) => f && typeof f === 'object');
const bodyOf = (f, k) => f[k] || (k === 'body' && f.type !== 'sketch' ? (BLANK[f.type] || {}).body || 'Body' : k === 'capBody' && ['clamshell', 'snap', 'slide'].includes(f.architecture) ? 'Cap' : '');

/** The body a step's field names, with the name the kernels use when it is blank. */
export const bodyFieldOf = bodyOf;
/** The bodies a step makes besides its own: a split's other half, the cap, a mirrored copy, a combined result. */
export const madeBy = (f) => (MAKES[f.type] || []).map((k) => bodyOf(f, k)).filter(Boolean);

/** Every body the features make (a split's other half, the cap, a combined result included): Set of names. `refs: true` adds reference parts and sketches. */
export function madeBodies(P, { refs = false } = {}) {
  const out = new Set();
  for (const f of feats(P)) {
    if (f.op === 'ref' && !refs) continue;
    for (const k of ['body', ...(MAKES[f.type] || [])]) { const n = bodyOf(f, k); if (n && n !== '*') out.add(n); }
  }
  return out;
}
/** Every body the document knows: what its features make plus what has a colour, lock or material of its own. The names a condition, a joint or a material may use. */
export const bodyNames = (P) => new Set([...madeBodies(P), ...Object.keys((P && P.bodies) || {})]);

/**
 * Give a body another name everywhere it is used (mutates P, a clone). Throws when there is no such body, or the new name is taken.
 * Locks are the caller's to check. Returns what was changed, in words: ['2 steps', '1 load'].
 */
export function renameBodyIn(P, from, to) {
  if (typeof to !== 'string' || !to.trim() || to === '*' || to.length > 60 || /[\n\r|]/.test(to)) throw new Error('a body name is 1 to 60 characters, without | and not just *');
  if (to !== to.trim()) return renameBodyIn(P, from, to.trim());
  const made = madeBodies(P, { refs: true });
  if (!made.has(from) && !Object.hasOwn(P.bodies || {}, from)) throw new Error(`no body "${from}"`);
  if (to === from) return [];
  if (made.has(to)) throw new Error(`a body called "${to}" already exists`);
  const n = {}, hit = (what) => { n[what] = (n[what] || 0) + 1; };
  for (const f of feats(P)) {
    let any = false;
    for (const k of ['body', ...(BODY_FIELDS[f.type] || [])]) if (bodyOf(f, k) === from) { f[k] = to; any = true; }
    if (any) hit('step');
  }
  if (Object.hasOwn(P.bodies || {}, from)) P.bodies = Object.fromEntries(Object.entries(P.bodies).filter(([k]) => k !== to).map(([k, v]) => [k === from ? to : k, v])); // the row keeps its place
  const c = (P.analysis && P.analysis.conditions) || {};
  for (const h of c.heat || []) if (h.target && h.target.body === from) { h.target.body = to; hit('heat source'); }
  for (const m of c.mounts || []) if (m.body === from) { m.body = to; hit('mount'); }
  for (const l of c.loads || []) if (l.body === from) { l.body = to; hit('load'); }
  for (const j of P.joints || []) {
    let any = false;
    for (const x of [...(j.clamps || []), j.anchor]) if (x && x.body === from) { x.body = to; any = true; }
    if (any) hit('joint');
  }
  for (const [id, lists] of Object.entries(EXT_LISTS)) for (const [key, list] of lists) for (const x of (((P.ext || {})[id] || {})[key] || {})[list] || []) if (x && x.body === from) { x.body = to; hit('analysis setting'); }
  return Object.entries(n).map(([k, v]) => `${v} ${k}${v === 1 ? '' : 's'}`);
}
