// The page a request is sent on, without a browser: the real reader, ops and change of src/ask.js on a stand-in card, with the quick kernel for a plain design and the stand-in one for a case. For headless tests.
import Module from 'manifold-3d/manifold.js';
import { createAsk } from '../../src/ask.js';
import { plainReply } from '../../src/plain-reply.js';
import { forget, otherDocument } from '../../src/new-document.js';
import { build } from '../../../packages/kernel/src/kernel.js';
import { runChecks } from '../../../packages/core/src/checks.js';
import { emptyProject } from '../../../packages/core/src/model.js';
import { createToolRegistry } from '../../src/tools/registry.js';
import { standInSession } from './kernel.mjs';

const wasm = await Module(); wasm.setup(); export const K = standInSession(); globalThis.matchMedia = () => ({ matches: false }); const cls = { toggle() {}, contains: () => false }; globalThis.document = { body: { classList: cls } };
export const el = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((k) => k != null) }), textOf = (n) => (typeof n === 'string' ? n : !n ? '' : (n.kids || []).map(textOf).join(' '));
/** The buttons under a reply. */
export const chipsOf = (n) => (!n || typeof n === 'string' ? [] : [...(n.attrs && n.attrs.class === 'chip' ? [n] : []), ...(n.kids || []).flatMap(chipsOf)]);
/** page(project, { model }) -> { S, E, said, type(...sentences), press(name), point(body, face, over) }. model(opts): stands in for the AI, with a key set; without it the rules read. */
export function page(project = emptyProject(), { model = null } = {}) {
  const ask = { value: '' }, said = [], S = { project, undo: [], redo: [], chat: [], cfg: { provider: model ? 'anthropic' : 'rules', key: model ? 'k' : '', model: 'm', base: '' }, result: null, pane: 'layers', start: true }; globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  const E = { S, h: el, UNDO: { h: el, S, say: () => {} }, $: (s) => (s === '#ask' ? ask : s === '#pclose' ? null : { classList: cls }), say: (t, x, o) => said.push({ t: plainReply(t), x, o }), addNote: (t) => { said.at(-1).t += ` ${t}`; }, blip() {}, commit: (P) => { S.undo.push(S.project); S.redo.length = 0; S.project = P; }, keepUnits: (P) => P,
    undo: () => { if (!S.undo.length) return; const p = S.undo.pop(); S.redo.push(S.project); if (otherDocument(S.project, p)) S.chat = []; S.project = p; }, redo: () => { if (S.redo.length) { S.undo.push(S.project); S.project = S.redo.pop(); } },
    rebuildDone: async () => { const P = S.project, was = S.result; await new Promise(setImmediate); /* solids nobody holds are only freed between turns */ if (P.settings.kernel === 'occt' || P.features.some((f) => f.type === 'enclosure')) { const b = await K.build(P); S.result = { ...b, check: async () => K.check(b.id), checks: await K.check(b.id), dispose: () => K.dispose(b.id) }; } else { const r = build(P, wasm); S.result = { ...r, kernel: 'manifold', checks: runChecks(P, r).checks }; } if (was && was.dispose) was.dispose(); },
    designGuard: async () => { await E.rebuildDone(); }, openAnalysis: async () => {}, nextStrip: () => el('div'), startPick() {}, usedBodies: () => (S.result || {}).bodies || [], modelAsAssembly: async () => {}, agentTools: () => createToolRegistry({ client: { build: (Q, o) => K.build(Q, o) }, getProject: () => S.project }), containmentVerdict: async () => null,
    showSheet() {}, pageOf: () => 'design', setIcon() {}, setTip() {}, sync() {}, selFeature: () => null, realRefs: () => [], axisOf: () => '+z', card: () => null, focus: () => ({ set: (f) => { S.focus = f; } }), noModel: () => !model, forget: () => forget(S), frame: async () => {}, buildNow: (P) => build(P, wasm), ways: {}, ...(model ? { askModel: model } : {}) };
  const a = createAsk(E), last = () => said.at(-1).t.replace(/ ?\(Read by [^)]*\)/g, '');
  return { ...a, E, S, said, last, async type(...list) { for (const t of list) { ask.value = t; await a.send(); } return last(); }, chips: () => chipsOf(said.at(-1).x).map(textOf),
    async press(name) { const c = chipsOf(said.at(-1).x).find((x) => textOf(x) === name); if (!c) throw new Error(`no button "${name}": ${last()}`); await c.attrs.onclick(); return last(); },
    point(body, face, over = {}) { const b = S.result.bodies.find((x) => x.name === body), k = 'xyz'.indexOf(face[1]), at = [0, 1, 2].map((i) => (b.bbox.min[i] + b.bbox.max[i]) / 2); at[k] = face[0] === '+' ? b.bbox.max[k] : b.bbox.min[k]; for (const q in over) at['xyz'.indexOf(q)] = over[q]; S.focus = { kind: 'point', body, face, point: at, normal: [0, 1, 2].map((i) => (i === k ? (face[0] === '+' ? 1 : -1) : 0)) }; } };
}
