// Typed ops over a document: each app registers its own (what a step is, how it is checked, what it does, how it reads in the log), and
// applyOps runs a list of them the same way everywhere: every step checked, locks kept, applied to a copy, all or nothing, and each step
// recorded with who made it (a person, the rules or a model, and for a model the request that caused it) and when.
// Nothing here knows about enclosures, streets or walls.
import { newId, nextMark } from './ids.js';

/** A step that was refused. The message is plain words for the person; `index` is the step's place in the list, `op` its name. */
export class OpError extends Error {
  constructor(message, { index = -1, op = '' } = {}) { super(message); this.name = 'OpError'; this.index = index; this.op = op; }
}

export const ACTORS = ['person', 'rules', 'model'];

/** A checked actor: { kind: 'person' | 'rules' | 'model', name?, request? }. A model step has to carry the request that caused it. */
export function actorOf(actor) {
  const a = typeof actor === 'string' ? { kind: actor } : actor || {};
  if (!ACTORS.includes(a.kind)) throw new OpError(`Who made this change has to be a person, the rules or a model (not "${a.kind}").`);
  const out = { kind: a.kind };
  if (a.name != null && a.name !== '') out.name = String(a.name).slice(0, 120);
  if (a.kind === 'model') {
    if (typeof a.request !== 'string' || !a.request.trim()) throw new OpError('A change made by a model has to keep the request that caused it.');
    out.request = a.request.slice(0, 4000);
  }
  return out;
}

/**
 * The ops of one app. `defs` maps an op name to:
 *   clean(op, doc, ctx)   checks the op against the document it will change and returns it cleaned (throw an Error with a plain reason to refuse).
 *                         Make new ids here with ctx.newId(prefix) and ctx.mark(prefix), so the recorded step carries them and replays the same.
 *   apply(doc, op, ctx)   changes `doc` (a private copy) in place, or returns a new document.
 *   say(op, doc)          one plain sentence for the log ("Kitchen window widened to 1800"), read from the document before the step.
 *   targets(op, doc)      the ids the step changes; a locked one refuses the step. Leave it out for steps that touch no lockable thing (unlock).
 *   by                    the actor kinds allowed (default all three): ['person'] for steps only a person may take.
 * `options`:
 *   locked(doc, id)       true when the user locked id (default: doc.locks is a list holding it).
 *   label(doc, id)        what to call id in a refusal (default: the id itself).
 *   marks                 the document key that holds the mark counters (default 'marks').
 *   copy(doc)             the private copy the steps are applied to (default: everything is copied). An app whose ops replace values and never
 *                         write into them can copy only the lists and the things in them, which is many times faster on a large document.
 */
export function defineOps(defs, options = {}) {
  for (const [name, d] of Object.entries(defs)) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`An op name is lower-case words joined by _ (not "${name}").`);
    for (const k of ['clean', 'apply', 'say']) if (typeof d[k] !== 'function') throw new Error(`Op "${name}" needs ${k}().`);
    if (d.targets && typeof d.targets !== 'function') throw new Error(`Op "${name}": targets has to be a function.`);
    if (d.by && !d.by.every((k) => ACTORS.includes(k))) throw new Error(`Op "${name}": by lists who may take it (${ACTORS.join(', ')}).`);
  }
  return Object.freeze({
    defs: Object.freeze({ ...defs }),
    locked: options.locked || ((doc, id) => Array.isArray(doc.locks) && doc.locks.includes(id)),
    label: options.label || ((doc, id) => String(id)),
    marks: options.marks || 'marks',
    copy: options.copy || copy,
  });
}

const copy = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const opName = (op) => (op && typeof op === 'object' ? op.op : undefined);

/**
 * Runs `ops` (a list of { op: name, ... }) on a copy of `doc` and returns { doc, steps, log }. All or nothing: the first refused step
 * throws an OpError naming it, and `doc` is never changed (a TypeError or ReferenceError from an app's op is a bug and is thrown as it is).
 * Every step is checked for a known name and an allowed actor before any is run.
 * options: actor (required: 'person' | 'rules' | 'model' or { kind, name, request }), now() for the time (ISO text), random for ids (tests).
 * Each step is { id, op (the cleaned op), by (the actor), at, say }: what the version history stores.
 */
export function applyOps(registry, doc, ops, { actor, now = () => new Date().toISOString(), random } = {}) {
  if (!registry || !registry.defs) throw new Error('applyOps needs the registry from defineOps.');
  if (!Array.isArray(ops)) throw new OpError('The steps have to be a list.');
  const by = actorOf(actor);
  ops.forEach((op, index) => {
    const name = opName(op), d = registry.defs[name];
    if (!d) throw new OpError(name ? `There is no "${name}" step.` : 'A step has no name.', { index, op: name || '' });
    if (d.by && !d.by.includes(by.kind)) throw new OpError(by.kind === 'person' ? 'That step is not one a person takes here.' : 'Only a person can do that.', { index, op: name });
  });
  let draft = (registry.copy || copy)(doc);
  const steps = [], log = [];
  const ctx = {
    actor: by,
    newId: (prefix) => newId(prefix, random),
    mark: (prefix) => { const [m, c] = nextMark(draft[registry.marks], prefix); draft[registry.marks] = c; return m; },
  };
  ops.forEach((op, index) => {
    const name = op.op, d = registry.defs[name];
    try {
      const clean = d.clean(copy(op), draft, ctx);
      if (!clean || clean.op !== name) throw new Error(`Op "${name}": clean() has to return the op with the same name.`);
      if (d.targets) for (const id of d.targets(clean, draft) || []) if (registry.locked(draft, id)) throw new Error(`${registry.label(draft, id)} is locked. Unlock it first.`);
      const sentence = String(d.say(clean, draft) || '');
      const next = d.apply(draft, clean, ctx); if (next !== undefined) draft = next;
      const step = { id: newId('s', random), op: clean, by, at: now() };
      if (sentence) step.say = sentence;
      steps.push(step); if (sentence) log.push(sentence);
    } catch (e) {
      if (e instanceof OpError) throw Object.assign(e, { index, op: name });
      if (e instanceof TypeError || e instanceof ReferenceError || e instanceof SyntaxError) throw e; // a bug in the app's op, not a refusal: let it show
      throw new OpError(e && e.message ? e.message : String(e), { index, op: name });
    }
  });
  return { doc: draft, steps, log };
}

/** applyOps that answers instead of throwing: { ok: true, doc, steps, log } or { ok: false, doc (unchanged), error, index, op }. */
export function tryOps(registry, doc, ops, options) {
  try { return { ok: true, ...applyOps(registry, doc, ops, options) }; }
  catch (e) { if (!(e instanceof OpError)) throw e; return { ok: false, doc, error: e.message, index: e.index, op: e.op }; }
}
