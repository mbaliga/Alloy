// Forge's side of the loop designer. The designer itself (drafts and edits, validation, the library and the loop file format, compatibility)
// is the shared core in src/loop/ (vendored from Shared-Libraries-asoc web/loop-engine: designer.js, library.js, compat.js; see its
// DESIGNER.md). This file is only what is Forge's: the step kinds its executors run, what its profile provides, and the loops it ships.
import base from '../loops/enclosure-design.loop.json' with { type: 'json' };
import cellEnclosure from '../loops/asoc-cell-enclosure.loop.json' with { type: 'json' };
import cellCompact from '../loops/asoc-cell-compact.loop.json' with { type: 'json' };
import coolingFirst from '../loops/asoc-cooling-first.loop.json' with { type: 'json' };
import rugged from '../loops/asoc-rugged.loop.json' with { type: 'json' };
import quick from '../loops/asoc-quick-pass.loop.json' with { type: 'json' };
import { createKinds, typedSlotNode, validateLoop as validateWith, createLibrary as createShared, evaluateCompatibility, withoutUnavailable, profileFromServers } from './loop/index.js';
export { openDraft, toDefinition, addStep, removeStep, moveStep, setStep, connect, disconnect, setWire, tidy, createHistory, freeId, defaultsOf, setDefaults, nameOf, slug, exportLoops, importLoops, evaluateCompatibility, withoutUnavailable } from './loop/index.js';

export const BUILTIN_LOOPS = [base, cellEnclosure, cellCompact, coolingFirst, rugged, quick];
const slotNode = (slot) => base.nodes.find((n) => n.implementation.slotId === slot);

// The capabilities Forge's own steps request. They are Forge's, under fb.forge. (the loop schema requires fb.<app>. IDs); they are not in the frozen fb.* registry.
const CAP = { propose: 'fb.forge.ops_propose', apply: 'fb.forge.ops_apply', build: 'fb.forge.kernel_build', check: 'fb.forge.check_run' };
const fixed = (id, slotId, label, tip) => ({ id, slotId, label, tip, category: 'DETERMINISTIC_TRANSFORMATION', single: true, required: true, fixed: true, make: (nid, x, y) => typedSlotNode({ id: nid, category: 'DETERMINISTIC_TRANSFORMATION', slotId, name: label, passthrough: true, explanation: tip, x, y }) });

/** The steps Forge's executors run (src/design-loop.js). Reviewers are marked optional (an app without them runs the loop without them); the critic and the approval decide where the loop goes, so they never are. */
export const FORGE_KINDS = createKinds([
  fixed('start', 'forge-start', 'Start', 'Where every run begins.'),
  { id: 'designer', slotId: 'forge-designer', category: 'MODEL_INFERENCE', label: 'Designer', single: true, required: true, prompt: true, nodeId: 'designer', escalates: true, capabilities: [CAP.propose], tip: 'The model proposes typed ops for the open project. It reads the failed checks and the notes from the last round.' },
  { id: 'build', slotId: 'forge-build', category: 'DETERMINISTIC_TRANSFORMATION', label: 'Build', single: true, required: true, nodeId: 'build', escalates: true, capabilities: [CAP.apply, CAP.build], conditions: [['ok', 'the ops built'], ['!ok', 'the ops were rejected']], tip: 'Applies the ops (validated, locks enforced) and builds the result with the kernel.' },
  { id: 'check', slotId: 'forge-check', category: 'VERIFIER', label: 'Check', single: true, required: true, nodeId: 'check', verifier: true, escalates: true, capabilities: [CAP.check], conditions: [['passed', 'checks pass'], ['!passed', 'a check fails']], tip: 'The hard checks: failing features, interference, minimum wall, fit, and the analysis checks you added.' },
  { id: 'critic', slotId: 'forge-critic', category: 'MODEL_INFERENCE', label: 'Critic', single: true, prompt: true, needs: ['check'], nodeId: 'critic', capabilities: [CAP.propose], conditions: [['hardPassed && reviewsOk && (skipped || score >= threshold)', 'passes, the reviewers are satisfied and the score clears the bar'], ['!(hardPassed && reviewsOk && (skipped || score >= threshold))', 'fails, a reviewer has notes or the score is low']], tip: 'Scores the design 0 to 10 against the style brief. Skipped when there is no brief or a hard check failed.',
    make: (id, x, y, over) => { const n = typedSlotNode({ id, category: 'MODEL_INFERENCE', slotId: 'forge-critic', name: over.name || 'Critic', role: 'critic', prompt: over.prompt ?? slotNode('forge-critic').config.systemPrompt, capabilities: [CAP.propose], explanation: 'Optional: scores the design 0-10 against the style brief.', x, y }); return n; } },
  { id: 'review', slotId: 'forge-review', category: 'MODEL_INFERENCE', label: 'Reviewer', single: false, prompt: true, needs: ['check'], capabilities: [CAP.propose], conditions: [['ok', 'the reviewer is satisfied'], ['!ok', 'the reviewer has notes']], tip: 'A model reads the built design with your own question (brand, cooling, printability…) and its notes go to the designer. Add as many as you like.',
    make: (id, x, y, over) => { const n = typedSlotNode({ id, category: 'MODEL_INFERENCE', slotId: 'forge-review', name: over.name || 'Reviewer', role: 'reviewer', prompt: over.prompt ?? 'Review the design for ${goal}. Reply with JSON only: {"score": number (0 to 10), "notes": [short strings]}.', capabilities: [CAP.propose], explanation: 'A reviewer: reads the built design with its own question; its notes go to the designer.', x, y }); n.config.optional = true; return n; } },
  { id: 'approve', slotId: 'forge-approve', category: 'HUMAN_DECISION', label: 'Approve', single: true, authority: 'PROPOSE', conditions: [['decision == "approved"', 'you approve'], ['decision != "approved"', 'you ask for rework']], tip: 'A person approves before the result is applied.' },
  { id: 'export', slotId: 'forge-export', category: 'ARTIFACT_IMPORT_EXPORT', label: 'Apply', single: true, required: true, capabilities: [CAP.apply], tip: 'Applies the result to the project as one undoable change.',
    make: (id, x, y) => typedSlotNode({ id, category: 'ARTIFACT_IMPORT_EXPORT', slotId: 'forge-export', name: 'Apply', role: 'exporter', capabilities: [CAP.apply], authorityClass: 'MODIFY_DRAFT', sideEffectClass: 'REVERSIBLE_LOCAL', explanation: 'Applies the approved design to the project as one undoable change.', x, y }) },
  fixed('end', 'forge-end', 'End', 'Where a finished run stops.'),
]);

/** What this app can run and provides. `servers` are connected MCP servers or other providers, each with the capability IDs it declares. */
export function forgeProfile({ models = true, servers = [] } = {}) {
  return profileFromServers({ app: 'forge', engineVersion: '1.0.0', categories: ['DETERMINISTIC_TRANSFORMATION', 'MODEL_INFERENCE', 'VERIFIER', 'HUMAN_DECISION', 'ARTIFACT_IMPORT_EXPORT'], slots: FORGE_KINDS.slots(), capabilities: Object.values(CAP), models, servers });
}
export const FORGE_PROFILE = forgeProfile();

export const validateLoop = (def) => validateWith(def, FORGE_KINDS);
export const createLibrary = (storage) => createShared({ storage, builtins: BUILTIN_LOOPS, kinds: FORGE_KINDS });
/** How a loop fits this app right now: { outcome, findings, perNode, runnable, axes }. */
export const fitsForge = (def, opts) => evaluateCompatibility(def, opts ? forgeProfile(opts) : FORGE_PROFILE);
export const OUTCOME_LABEL = { COMPATIBLE: 'Fits', COMPATIBLE_WITH_BINDINGS: 'Needs a model', DEGRADED: 'Fits, without some steps', BLOCKED: 'Needs a provider', UNSUPPORTED: 'Not for this app' };
