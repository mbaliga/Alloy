// A page without a browser, for tests: one project, the page's own way in for a sentence (src/ask.js), the mesh kernel for a plain body and the stand-in for a case. Every card it showed is read back.
import Module from 'manifold-3d/manifold.js';
import { createAsk } from '../src/ask.js';
import { splitReply } from '../src/reply-card.js';
import { plainReply } from '../src/plain-reply.js';
import { applyOps, emptyProject } from '../../packages/core/src/model.js';
import { build } from '../../packages/kernel/src/kernel.js';
import { firstHit, runChecks } from '../../packages/core/src/checks.js';
import { advises } from '../../packages/core/src/labels.js';
import { createToolRegistry } from '../src/tools/registry.js';
import { standInSession } from './standin/kernel.mjs';

export const wasm = await Module(); wasm.setup(); const K = standInSession();
globalThis.matchMedia ??= () => ({ matches: false }); const cls = { toggle() {}, contains: () => false }; globalThis.document ??= { body: { classList: cls } };
const el = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((k) => k != null) }), text = (n) => (typeof n === 'string' ? n : !n ? '' : (n.kids || []).map(text).join(' '));
export const chips = (n) => (!n || typeof n === 'string' ? [] : [...(n.attrs && n.attrs.class === 'chip' ? [n] : []), ...(n.kids || []).flatMap(chips)]), textOf = text;
const RULES = { provider: 'rules', key: '', model: '', base: '' }, KEY = { provider: 'anthropic', key: 'sk-test', model: 'm', base: '' };
/** page(project) -> { S, say(words), model(ops, words), tap(body, face, { x, y, z }), card, full, bad() }. say: the last card after a sentence; model: the same with a model that answers with these ops. */
export async function wordPage(project = emptyProject()) {
  const ask = { value: '' }, said = [], S = { project, undo: [], redo: [], chat: [], cfg: RULES, result: null, pane: 'layers', start: true };
  const E = { S, h: el, UNDO: { h: el, S, say() {} }, $: (s) => (s === '#ask' ? ask : { classList: cls }), say: (t, x, o) => said.push({ t: plainReply(t), x, o, more: [] }), addNote: (t) => said.at(-1) && said.at(-1).more.push(t), blip() {}, commit: (P) => { S.undo.push(S.project); S.project = P; }, keepUnits: (P) => P, undo: () => { S.project = S.undo.pop(); },
    rebuildDone: async () => { const P = S.project; if (P.settings.kernel === 'occt' || P.features.some((f) => f.type === 'enclosure')) { const b = await K.build(P); S.result = { ...b, kernel: 'occt', check: async () => K.check(b.id) }; S.result.checks = K.check(b.id).checks; } else { const r = build(P, wasm); S.result = { ...r, kernel: 'manifold', checks: runChecks(P, r).checks }; } },
    openAnalysis: async () => {}, nextStrip: () => el('div', {}), startPick() {}, usedBodies: () => (S.result || {}).bodies || [], modelAsAssembly: async () => {}, agentTools: () => createToolRegistry({ client: { build: (Q, o) => K.build(Q, o) }, getProject: () => S.project }), containmentVerdict: async () => null, showSheet() {}, pageOf: () => 'design', setIcon() {}, setTip() {}, sync() {}, selFeature: () => null, realRefs: () => [], axisOf: () => '+z', card: () => null, focus: () => null, noModel: () => S.cfg.provider === 'rules', forget() {}, frame: async () => {}, buildNow: (P) => build(P, wasm), ways: { pizero() {}, upload() {}, box() {} } };
  const fails = () => S.result.checks.filter((c) => !c.pass && !advises(c)).map((c) => c.label);
  E.designGuard = async () => { const was = new Set(fails()); await E.rebuildDone(); const bad = fails().filter((l) => !was.has(l)); if (bad.length) E.addNote(`This design fails the exact check: ${bad.join('; ')}.`); }; // what the page's own guard says, in short
  await E.rebuildDone(); const a = createAsk(E), P = { S, E, said, fails };
  const send = async (words) => { const n = said.length; ask.value = words; await a.send(); const out = said.slice(n).filter((s) => !/^(?:Working|Thinking)…$/.test(s.t)), s = out.at(-1) || { t: '', more: [] }, c = splitReply(s.t, 260, (s.o || {}).outcome, (s.o || {}).wrong); const notes = out.flatMap((q) => q.more); return { ...c, text: s.t, chips: chips(s.x).map(text), notes, all: [c.summary, c.unused, ...notes].filter(Boolean).join(' '), refused: (s.o || {}).outcome === 'refused' }; };
  P.say = (words) => send(words);
  P.model = async (ops, words = 'please tidy this design up for me') => { const was = S.cfg, net = globalThis.fetch; S.cfg = KEY; globalThis.fetch = async () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ explanation: 'Changed it.', ops }) }] }), { status: 200, headers: { 'content-type': 'application/json' } }); try { return await send(words); } finally { S.cfg = was; globalThis.fetch = net; } };
  P.hand = async (...ops) => { E.commit(applyOps(S.project, ops, { actor: 'user' }).project); await E.rebuildDone(); };
  /** Point at a spot of a face, given in parts of its box (0 to 1) or in mm by axis name; null points at nothing. */
  P.tap = (body, face, at = {}) => { if (!body) { S.focus = null; return; } const b = S.result.bodies.find((x) => x.name === body), k = 'xyz'.indexOf(face[1]), s = face[0] === '+' ? 1 : -1, p = [0, 1, 2].map((i) => (b.bbox.min[i] + b.bbox.max[i]) / 2); p[k] = s > 0 ? b.bbox.max[k] : b.bbox.min[k]; for (const [q, v] of Object.entries(at)) p['xyz'.indexOf(q)] = v; S.focus = { kind: 'point', body, face, point: p, normal: [0, 1, 2].map((i) => (i === k ? s : 0)) }; return S.focus; };
  return P;
}
/** How far the first plastic is from a point along a direction, over every printed body: Infinity where air goes on. */
export const reach = (R, o, d) => Math.min(Infinity, ...(R.bodies || []).filter((b) => !b.ghost).map((b) => b.mesh || b.view).filter((m) => m && m.pos).map((m) => firstHit(m, o.map((v, i) => v + 1.7e-4 * (i + 1)), d)));
