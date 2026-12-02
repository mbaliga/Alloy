// The loop library: what a loop is made of, the loops that ship with Forge, the loops a person makes or imports, and the record of
// what has run. Headless (no DOM): the Loop pane and its canvas call into it, and test_loop_library.mjs runs it in Node.
//
// A loop is a LoopDefinition v2 (the vendored engine in ./loop/ runs it). Forge gives its nodes meaning through "typed slots": the
// steps below. The canvas edits a loop as steps and wires; `definitionOf` turns that into the full definition, `stepsOf` reads it back,
// and `validateLoop` checks it with the engine's own validator plus the rules Forge's executors need (they read each other's output, so
// a critic needs a check before it).
import base from '../loops/enclosure-design.loop.json' with { type: 'json' };
import cellEnclosure from '../loops/asoc-cell-enclosure.loop.json' with { type: 'json' };
import cellCompact from '../loops/asoc-cell-compact.loop.json' with { type: 'json' };
import coolingFirst from '../loops/asoc-cooling-first.loop.json' with { type: 'json' };
import rugged from '../loops/asoc-rugged.loop.json' with { type: 'json' };
import quick from '../loops/asoc-quick-pass.loop.json' with { type: 'json' };
import { validateDefinition } from './loop/index.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
export const BUILTIN_LOOPS = [base, cellEnclosure, cellCompact, coolingFirst, rugged, quick];

/** The steps a loop can be made of. `single`: at most one per loop. `needs`: steps that must also be present. */
export const STEP_TYPES = {
  start: { slot: 'forge-start', label: 'Start', single: true, required: true, fixed: true, tip: 'Where every run begins.' },
  designer: { slot: 'forge-designer', label: 'Designer', single: true, required: true, prompt: true, tip: 'The model proposes typed ops for the open project. It reads the failed checks and the notes from the last round.' },
  build: { slot: 'forge-build', label: 'Build', single: true, required: true, tip: 'Applies the ops (validated, locks enforced) and builds the result with the kernel.' },
  check: { slot: 'forge-check', label: 'Check', single: true, required: true, tip: 'The hard checks: failing features, interference, minimum wall, fit, and the analysis checks you added.' },
  critic: { slot: 'forge-critic', label: 'Critic', single: true, prompt: true, needs: ['check'], tip: 'Scores the design 0 to 10 against the style brief. Skipped when there is no brief or a hard check failed.' },
  review: { slot: 'forge-review', label: 'Reviewer', single: false, prompt: true, needs: ['check'], tip: 'A model reads the built design with your own question (brand, cooling, printability…) and its notes go to the designer. Add as many as you like.' },
  approve: { slot: 'forge-approve', label: 'Approve', single: true, tip: 'A person approves before the result is applied.' },
  export: { slot: 'forge-export', label: 'Apply', single: true, required: true, tip: 'Applies the result to the project as one undoable change.' },
  end: { slot: 'forge-end', label: 'End', single: true, required: true, fixed: true, tip: 'Where a finished run stops.' },
};
const TYPE_OF_SLOT = Object.fromEntries(Object.entries(STEP_TYPES).map(([k, v]) => [v.slot, k]));

/** What a gateway can test, by the step it leaves. Each is a condition over that step's output. */
export const CONDITIONS = {
  check: [['passed', 'checks pass'], ['!passed', 'a check fails']],
  critic: [['hardPassed && reviewsOk && (skipped || score >= threshold)', 'passes, the reviewers are satisfied and the score clears the bar'], ['!(hardPassed && reviewsOk && (skipped || score >= threshold))', 'fails, a reviewer has notes or the score is low']],
  review: [['ok', 'the reviewer is satisfied'], ['!ok', 'the reviewer has notes']],
  approve: [['decision == "approved"', 'you approve'], ['decision != "approved"', 'you ask for rework']],
  build: [['ok', 'the ops built'], ['!ok', 'the ops were rejected']],
};

const slotNode = (slot) => base.nodes.find((n) => n.implementation.slotId === slot);
const critic = () => base.nodes.find((n) => n.implementation.slotId === 'forge-critic');
export function makeNode(type, id, x = 0, y = 0, over = {}) {
  const T = STEP_TYPES[type]; if (!T) throw new Error(`unknown step type "${type}"`);
  const n = clone(T.slot === 'forge-review' ? critic() : slotNode(T.slot));
  n.nodeId = id; n.presentation = { x, y };
  if (T.slot === 'forge-review') { n.implementation = { kind: 'TYPED_SLOT', slotId: 'forge-review' }; n.explanation = 'A reviewer: reads the built design with its own question; its notes go to the designer.'; n.config = { name: 'Reviewer', role: 'reviewer', systemPrompt: 'Review the design for ${goal}. Reply with JSON only: {"score": number (0 to 10), "notes": [short strings]}.' }; }
  if (over.name != null) n.config.name = over.name;
  if (over.prompt != null && T.prompt) n.config.systemPrompt = over.prompt;
  return n;
}

/** A node id that is not used yet: "review", "review2", … */
export function freeId(def, type) { const ids = new Set(def.nodes.map((n) => n.nodeId)); if (!ids.has(type)) return type; for (let i = 2; ; i++) if (!ids.has(type + i)) return type + i; }

/** The defaults a loop carries for its run form (kept in the input schema, as JSON-Schema `default`s). */
export function defaultsOf(def) {
  const p = (def.inputSchema && def.inputSchema.inlineSchema && def.inputSchema.inlineSchema.properties) || {};
  const o = {}; for (const k of ['goal', 'styleBrief', 'threshold', 'hint', 'maxRounds']) if (p[k] && p[k].default !== undefined) o[k] = p[k].default; return o;
}
export function setDefaults(def, d = {}) {
  const props = def.inputSchema.inlineSchema.properties; props.maxRounds = props.maxRounds || { type: 'number' };
  for (const [k, v] of Object.entries(d)) { if (!props[k]) continue; if (v === '' || v == null) delete props[k].default; else props[k].default = v; }
  return def;
}

/** Steps and wires of a definition, for the canvas: steps [{ id, type, name, prompt, x, y }], wires [{ id, from, to, label, cond }]. */
export function stepsOf(def) {
  const steps = def.nodes.map((n) => ({ id: n.nodeId, type: TYPE_OF_SLOT[n.implementation && n.implementation.slotId] || 'unknown', name: (n.config && n.config.name) || n.nodeId, prompt: (n.config && n.config.systemPrompt) || '', x: n.presentation ? n.presentation.x : 0, y: n.presentation ? n.presentation.y : 0 }));
  const gw = Object.fromEntries((def.gateways || []).map((g) => [g.gatewayId, g]));
  const wires = def.edges.map((e) => {
    const g = e.gatewayId && gw[e.gatewayId]; let cond = '';
    if (g) { const o = g.outcomes.find((x) => x.targetNodeId === e.toNodeId); cond = o ? o.conditionExpression || '' : ''; }
    return { id: e.edgeId, from: e.fromNodeId, to: e.toNodeId, label: e.label || '', cond };
  });
  return { steps, wires };
}

/**
 * Rebuild a definition from the canvas model. Where a step has more than one wire out, the wires with a condition become a gateway's
 * outcomes (in order) and the one without is its default path; a step with several unconditioned wires is left as it is, which the
 * validator then reports.
 */
export function definitionOf(def, steps, wires) {
  const out = clone(def);
  out.nodes = steps.map((s) => { const old = def.nodes.find((n) => n.nodeId === s.id); const n = old ? clone(old) : makeNode(s.type, s.id, s.x, s.y); n.presentation = { x: Math.round(s.x), y: Math.round(s.y) }; if (n.config && s.name != null && !n.config.passthrough) n.config.name = s.name; if (n.config && STEP_TYPES[s.type] && STEP_TYPES[s.type].prompt && s.prompt != null) n.config.systemPrompt = s.prompt; return n; });
  const byFrom = new Map(); for (const w of wires) { if (!byFrom.has(w.from)) byFrom.set(w.from, []); byFrom.get(w.from).push(w); }
  out.edges = []; out.gateways = []; let k = 1;
  for (const [from, ws] of byFrom) {
    const cond = ws.filter((w) => w.cond), plain = ws.filter((w) => !w.cond);
    if (ws.length > 1 && cond.length && plain.length === 1) {
      const gid = 'g-' + from;
      out.gateways.push({ gatewayId: gid, exhaustive: false, outcomes: cond.map((w, i) => ({ label: w.label || 'then', conditionExpression: w.cond, priority: i + 1, targetNodeId: w.to })), defaultOrTerminalFailurePath: { label: plain[0].label || 'otherwise', conditionExpression: null, priority: null, targetNodeId: plain[0].to } });
      for (const w of ws) out.edges.push({ edgeId: 'e' + k++, fromNodeId: from, toNodeId: w.to, label: w.label || null, gatewayId: gid });
    } else for (const w of ws) out.edges.push({ edgeId: 'e' + k++, fromNodeId: from, toNodeId: w.to, label: w.label || null, gatewayId: null });
  }
  const hasCheck = steps.some((s) => s.type === 'check'), hasCritic = steps.some((s) => s.type === 'critic');
  out.bindingSlots = [{ slotId: 'designer-model', kind: 'MODEL', required: true }, ...(hasCritic ? [{ slotId: 'critic-model', kind: 'MODEL', required: false }] : [])];
  out.verificationPolicy = hasCheck ? { requireVerificationForSuccess: true, verifiers: [{ verifierId: 'v-hard-checks', appliesToNodeIds: ['check'], requiredForSuccess: true }] } : { requireVerificationForSuccess: false, verifiers: [] };
  out.terminalStateMapping = { unverifiedSuccessAllowed: !hasCheck, nodeFailureEscalations: ['designer', 'build', 'check'].filter((id) => steps.some((s) => s.id === id)).map((nodeId) => ({ nodeId, onFailure: 'FAILED_SAFE' })) };
  out.budgets = { ...out.budgets, steps: Math.max(26, steps.length * 4 + 6) };
  return out;
}

export function blankLoop(name = 'My loop') {
  const def = clone(base);
  def.loopId = 'user.' + slug(name) + '-' + Date.now().toString(36); def.semanticVersion = '1.0.0'; def.objective = 'Describe what this loop is for.';
  def.provenance = { sourceLocation: 'canvas', projectRevision: 'n/a', initiatingPrincipal: 'user:local' }; def.name = name;
  return def;
}
/** An unsaved copy of a loop to start a new one from (not in the library until it is saved). */
export function draftFrom(def, name = 'New loop') { const d = clone(def); d.name = name; d.loopId = 'user.' + slug(name) + '-' + Date.now().toString(36); d.provenance = { sourceLocation: 'canvas', projectRevision: 'n/a', initiatingPrincipal: 'user:local', copiedFrom: def.loopId }; return d; }
export const slug = (s) => String(s || 'loop').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'loop';
export const nameOf = (def) => def.name || (def.loopId || 'loop').replace(/^[a-z]+\./, '').replace(/[-_.]+/g, ' ');

/** Check a loop: the engine's validator, then what Forge's executors need. { ok, errors: [string], warnings: [string] }. */
export function validateLoop(def) {
  const errors = [], warnings = [];
  if (!def || typeof def !== 'object' || !Array.isArray(def.nodes)) return { ok: false, errors: ['this is not a loop definition'], warnings };
  const rep = validateDefinition(def);
  for (const f of rep.findings) (f.severity === 'ERROR' ? errors : f.severity === 'WARNING' ? warnings : []).push(`${f.code}: ${f.message}`);
  const types = def.nodes.map((n) => TYPE_OF_SLOT[n.implementation && n.implementation.slotId]);
  def.nodes.forEach((n, i) => { if (!types[i]) errors.push(`step "${n.nodeId}" is not a step Forge can run (slot ${n.implementation && n.implementation.slotId})`); });
  for (const [t, T] of Object.entries(STEP_TYPES)) {
    const c = types.filter((x) => x === t).length;
    if (T.required && c !== 1) errors.push(c ? `there can be only one ${T.label} step` : `a loop needs a ${T.label} step`);
    else if (T.single && c > 1) errors.push(`there can be only one ${T.label} step`);
    if (c && T.needs) for (const need of T.needs) if (!types.includes(need)) errors.push(`${T.label} needs a ${STEP_TYPES[need].label} step in the loop`);
  }
  def.nodes.forEach((n, i) => { const T = STEP_TYPES[types[i]]; if (T && T.prompt && !String((n.config && n.config.systemPrompt) || '').trim()) errors.push(`${n.config && n.config.name || n.nodeId} needs a prompt`); });
  // the Forge executors read these node ids
  const need = { designer: 'designer', build: 'build', check: 'check', critic: 'critic' };
  def.nodes.forEach((n, i) => { const t = types[i]; if (need[t] && n.nodeId !== need[t]) errors.push(`the ${STEP_TYPES[t].label} step must have the id "${need[t]}"`); });
  if (def.nodes.length > 40) errors.push('a loop can have at most 40 steps');
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

/**
 * Loops from imported text: one loop, a list, or { loops: [...] }. Every loop is validated; ones that fail are reported and left out.
 * Ids that clash with a loop already in the library get a numeric suffix. Returns { loops, rejected: [{ name, errors }] }.
 */
export function importLoops(text, existingIds = []) {
  let j; try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return { loops: [], rejected: [{ name: 'file', errors: ['this is not JSON: ' + e.message] }] }; }
  const list = Array.isArray(j) ? j : Array.isArray(j && j.loops) ? j.loops : [j];
  const used = new Set(existingIds), loops = [], rejected = [];
  for (const raw of list) {
    const def = clone(raw || {}); const nm = (def && (def.name || def.loopId)) || 'loop';
    const v = validateLoop(def); if (!v.ok) { rejected.push({ name: nm, errors: v.errors }); continue; }
    let id = String(def.loopId || 'imported.' + slug(nm)).slice(0, 80), n = 2; const root = id; while (used.has(id)) id = `${root}-${n++}`;
    def.loopId = id; used.add(id); def.provenance = { ...(def.provenance || {}), imported: true, initiatingPrincipal: 'user:local' };
    loops.push(def);
  }
  return { loops, rejected };
}
export const exportLoops = (defs) => JSON.stringify(defs.length === 1 ? defs[0] : { loops: defs }, null, 2);

/** The library: built-in loops, the person's own and imported ones (localStorage), and the record of runs. `storage` has get/set (the app's store). */
export function createLibrary(storage) {
  const read = (k, d) => { try { const v = JSON.parse(storage.get(k) || 'null'); return v == null ? d : v; } catch (_) { return d; } };
  const write = (k, v) => { try { storage.set(k, JSON.stringify(v)); } catch (_) { /* full or blocked: the library works for this visit */ } };
  let mine = read('loops', []), runs = read('looprun', []);
  const builtinIds = new Set(BUILTIN_LOOPS.map((l) => l.loopId));
  return {
    /** [{ def, source: 'built-in' | 'yours' | 'imported', stats: { runs, ok, last } }] */
    list() {
      const all = [...BUILTIN_LOOPS.map((def) => ({ def, source: 'built-in' })), ...mine.map((def) => ({ def, source: def.provenance && def.provenance.imported ? 'imported' : 'yours' }))];
      return all.map((x) => { const r = runs.filter((e) => e.loopId === x.def.loopId); return { ...x, stats: { runs: r.length, ok: r.filter((e) => e.ok).length, last: r.length ? r[r.length - 1] : null } }; });
    },
    get: (id) => [...BUILTIN_LOOPS, ...mine].find((l) => l.loopId === id) || null,
    isBuiltin: (id) => builtinIds.has(id),
    save(def) { const v = validateLoop(def); if (!v.ok) throw new Error(v.errors[0]); if (builtinIds.has(def.loopId)) throw new Error('built-in loops cannot be changed: duplicate it first'); const i = mine.findIndex((l) => l.loopId === def.loopId); if (i >= 0) mine[i] = clone(def); else mine.push(clone(def)); write('loops', mine); return def; },
    duplicate(id, name) { const src = this.get(id); if (!src) throw new Error('no such loop'); const d = clone(src); d.name = name || nameOf(src) + ' copy'; d.loopId = 'user.' + slug(d.name) + '-' + Date.now().toString(36); d.provenance = { ...(d.provenance || {}), imported: false, copiedFrom: id, initiatingPrincipal: 'user:local' }; return this.save(d); },
    remove(id) { if (builtinIds.has(id)) throw new Error('built-in loops cannot be removed'); mine = mine.filter((l) => l.loopId !== id); write('loops', mine); },
    importText(text) { const r = importLoops(text, [...builtinIds, ...mine.map((l) => l.loopId)]); for (const d of r.loops) { mine.push(d); } if (r.loops.length) write('loops', mine); return r; },
    /** Record a finished run. Keeps the last 100; the project itself is never stored here. */
    record(e) { const { loopId, goal, state, ok, rounds, score, tokens, cost, reason } = e; runs.push({ at: Date.now(), loopId, goal: String(goal || '').slice(0, 200), state, ok: !!ok, rounds, score, tokens, cost, reason: String(reason || '').slice(0, 200) }); runs = runs.slice(-100); write('looprun', runs); },
    history: () => runs.slice().reverse(),
    clearHistory() { runs = []; write('looprun', runs); },
  };
}
