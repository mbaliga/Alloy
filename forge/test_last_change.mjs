// Conversations: what "it" is after a change, "redo", a case asked for another board than the one that is open, and the plain answers of the page. Each sentence goes in the way the page sends it
// (src/ask.js), with real designs and a stand-in page; what is checked is the design, and the words with it.   node --test test_last_change.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { createAsk, madeBy } from './src/ask.js';
import { plainReply } from './src/plain-reply.js';
import { readJson, readProject } from './src/project-file.js';
import { aboutStep, isRedoText } from './src/local-focus.js';
import { anotherBoard } from './src/start-words.js';
import { boxSizes } from './src/box-words.js';
import { starterProject } from './src/starter.js';
import { boardProject } from './tools/synth-boards.mjs';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { importFile, toSTL } from '../packages/core/src/io.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { wrapHeadline } from '../packages/core/src/device.js';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { createToolRegistry } from './src/tools/registry.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const K = standInSession(); globalThis.matchMedia = () => ({ matches: false }); const cls = { toggle() {}, contains: () => false }; globalThis.document = { body: { classList: cls } };
const el = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((k) => k != null) }), text = (n) => (typeof n === 'string' ? n : !n ? '' : (n.kids || []).map(text).join(' '));
function page(project) {
  const ask = { value: '' }, said = []; globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  const S = { project, undo: [], redo: [], chat: [], cfg: { provider: 'rules', key: '', model: '', base: '' }, result: null, pane: 'layers', start: true };
  const E = { S, h: el, UNDO: { h: el, S, say: () => {} }, $: (s) => (s === '#ask' ? ask : s === '#pclose' ? null : { classList: cls }), say: (t, x, o) => said.push({ t: plainReply(t), x, o }), addNote: (t) => { said.at(-1).t += ` ${t}`; }, blip() {}, commit: (P) => { S.undo.push(S.project); S.redo.length = 0; S.project = P; }, keepUnits: (P) => P,
    undo: () => { if (S.undo.length) { S.redo.push(S.project); S.project = S.undo.pop(); } }, redo: () => { if (S.redo.length) { S.undo.push(S.project); S.project = S.redo.pop(); } },
    rebuildDone: async () => { const P = S.project; if (P.settings.kernel === 'occt' || P.features.some((f) => f.type === 'enclosure')) { const b = await K.build(P); S.result = { ...b, check: async () => K.check(b.id), checks: await K.check(b.id) }; } else { const r = build(P, wasm); S.result = { ...r, kernel: 'manifold', checks: runChecks(P, r).checks }; } },
    designGuard: async () => { await E.rebuildDone(); }, openAnalysis: async () => {}, nextStrip: () => el('div'), startPick() {}, usedBodies: () => (S.result || {}).bodies || [], modelAsAssembly: async () => {}, agentTools: () => createToolRegistry({ client: { build: (Q, o) => K.build(Q, o) }, getProject: () => S.project }), containmentVerdict: async () => null,
    showSheet() {}, pageOf: () => 'design', setIcon() {}, setTip() {}, sync() {}, selFeature: () => null, realRefs: () => [], axisOf: () => '+z', card: () => null, focus: () => ({ set: (f) => { S.focus = f; } }), noModel: () => true, forget: () => {}, frame: async () => {}, buildNow: (P) => build(P, wasm), ways: { pizero() {}, upload() {}, box() {} } };
  const a = createAsk(E); return { ...a, E, S, said, async type(...list) { for (const t of list) { ask.value = t; await a.send(); } return said.at(-1).t.replace(/ ?\(Read by [^)]*\)/g, ''); } };
}
const face = (p, name, f, over = {}) => { const b = p.S.result.bodies.find((x) => x.name === name), a = 'xyz'.indexOf(f[1]), at = [0, 1, 2].map((i) => (b.bbox.min[i] + b.bbox.max[i]) / 2); at[a] = f[0] === '+' ? b.bbox.max[a] : b.bbox.min[a]; for (const k in over) at['xyz'.indexOf(k)] = over[k]; return { kind: 'point', body: name, face: f, point: at, normal: [0, 1, 2].map((k) => (k === a ? (f[0] === '+' ? 1 : -1) : 0)) }; };
const boxPage = async (name = 'Lid', f = '+z') => { const p = page(emptyProject()); await p.type('box 100 x 60 x 30 mm'); p.S.focus = face(p, name, f); return p; }, casePage = async () => { const p = page(applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project); await p.E.rebuildDone(); return p; };
const outside = (p) => { const s = p.S.project.features.some((f) => f.type === 'enclosure') ? caseSize(p.S.project) : boxSizes(p.S.project); return [s.length, s.width, s.height].map((v) => Math.round(v * 10) / 10); }, last = (p) => p.S.project.features.at(-1), pad = (p) => (p.S.project.pcb.portOverrides || {}).MINI_HDMI || {};

test('"it" after a hole, vents, letters or a boss is that hole, those vents: the box stays as it is', async () => {
  const p = await boxPage(); await p.type('cut a 20 by 10 mm hole here'); const id = last(p).id, hole = () => p.S.project.features.find((f) => f.id === id);
  for (const [t, w, h] of [['make it 5 mm wider', '25', '10'], ['2 mm narrower', '23', '10'], ['make it 15 mm wide', '15', '10'], ['make it 8 mm high', '15', '8'], ['make it less wide', null, '8']]) { const s = await p.type(t); if (w) assert.equal(hole().w, w, `${t}: ${s}`); assert.equal(hole().h, h, `${t}: ${s}`); assert.deepEqual(outside(p), [100, 60, 30], t); }
  const at = hole().pos.map(Number); await p.type('move it 5 mm left'); assert.ok(Math.abs(Math.abs(hole().pos.map(Number)[0] - at[0]) + Math.abs(hole().pos.map(Number)[1] - at[1]) - 5) < 0.01); const n = p.S.undo.length; assert.match(await p.type('make it 90 mm'), /does not fit|run over the edge/); assert.equal(p.S.undo.length, n);
  await p.type('remove it'); assert.equal(hole(), undefined); assert.deepEqual(outside(p), [100, 60, 30]); await p.type('make it 10 mm wider'); assert.deepEqual(outside(p), [100, 70, 30], 'nothing was made last: it is the box again');
  const v = await boxPage(); await v.type('add vents here'); const N = () => Number(last(v).patN), W = () => Number(last(v).width); assert.equal(N(), 5); await v.type('add 2 more'); assert.equal(N(), 7); await v.type('one more'); assert.equal(N(), 8); await v.type('make them 3 mm wide'); assert.equal(W(), 3); await v.type('not so wide'); assert.ok(W() < 3); await v.type('no vents'); assert.ok(!v.S.project.features.some((f) => f.type === 'slot')); assert.deepEqual(outside(v), [100, 60, 30]);
  const w = await boxPage(); await w.type('engrave TOOLS here', 'make it 6 mm high'); assert.equal(last(w).size, '6'); await w.type('delete it'); assert.ok(!w.S.project.features.some((f) => f.type === 'text'));
  const b = await boxPage(); await b.type('add a boss here', 'make it 6 mm tall'); assert.ok(Math.abs(Number(last(b).h ?? last(b).height) - 6) < 0.5, 'and what stands in the wall'); assert.deepEqual(outside(b), [100, 60, 30]); await b.type('add a 6 mm hole here'); assert.match(await b.type('add another one'), /Tap the place for the next one/i);
});
test('"it" is the box again as soon as the box, or anything else, is named, changed or pointed at', async () => {
  const p = await boxPage(); await p.type('cut a 20 by 10 mm hole here', 'make the box 10 mm longer'); assert.deepEqual(outside(p), [110, 60, 30]); await p.type('make it 2 mm wider'); assert.deepEqual(outside(p), [110, 62, 30]); assert.equal(p.S.project.features.find((f) => f.type === 'rect_hole').w, '20');
  const q = await boxPage(); await q.type('add a 6 mm hole here', 'make it red'); assert.equal(q.S.project.bodies.Lid.color, '#c0392b'); assert.equal(q.S.project.features.find((f) => f.type === 'hole').d, '6');
  const was = { features: [{ id: 'a', type: 'box' }] }; assert.equal(madeBy(was, { features: [...was.features, { id: 'h', type: 'hole', body: 'Lid' }] }, [{ op: 'add_feature' }]).id, 'h'); assert.equal(madeBy(was, was, [{ op: 'set_param' }]), null); assert.equal(madeBy(was, { features: [...was.features, { id: 'h', type: 'hole' }, { id: 'i', type: 'hole' }] }, [{ op: 'add_feature' }, { op: 'add_feature' }]), null, 'two things are no "it"');
  for (const t of ['make it 5 mm wider', 'remove it', '2 mm narrower', 'not so tall', 'add 2 more', 'no holes']) assert.ok(aboutStep(t), t); for (const t of ['make the case wider', 'make it red', 'remove the lid', 'run the checks', 'add a hole here', 'make it compact']) assert.ok(!aboutStep(t), t);
});
test('"it" after a change to one opening is that opening: bigger, closed and open again, and the case keeps its size', async () => {
  const p = await casePage(), size = outside(p); await p.type('make the hdmi opening bigger'); assert.equal(pad(p).pad, 0.8); await p.type('make it 2 mm wider'); assert.equal(pad(p).padW, 1.8, '1 mm more at each side'); await p.type('close it'); assert.ok(pad(p).remove); assert.match(wrapHeadline(p.S.project), /Mini HDMI is closed\./);
  for (const t of ['open it again', 'restore it', 'reopen it']) { const s = await p.type(t); assert.ok(!pad(p).remove, `${t}: ${s}`); await p.type('make the hdmi opening bigger', 'remove it'); assert.ok(pad(p).remove, t); } assert.equal(p.S.project.assets['asm-starter'].parts.filter((x) => !x.deleted).length, 10, 'the part is never removed');
  assert.deepEqual(outside(p), size); await p.type('reopen it', 'make it 2 mm narrower'); assert.deepEqual(outside(p), size, 'still the opening');
});
test('a size the last thing cannot have, or plainly has not, is the whole box or case; where both could be meant it is asked, and either answer does it', async () => {
  const hole = (p) => p.S.project.features.find((f) => /hole|text|slot|standoff/.test(f.type) && !/PCB/.test(f.name)), key = (f) => JSON.stringify([f.d, f.w, f.h, f.length, f.width, f.size]);
  for (const make of ['engrave TOOLS here', 'add a 6 mm hole here', 'cut a 20 by 10 mm hole here', 'add vents here', 'add a boss here']) for (const [t, want] of [['make it 120 x 60 x 40 mm', [120, 60, 40]], ['make it 120 mm long', [120, 60, 30]], ['100 x 70 x 30 mm', [100, 70, 30]]]) {
    const p = await boxPage(); await p.type(make); const was = key(hole(p)), s = await p.type(t); assert.deepEqual(outside(p), want, `${make}, ${t}: ${s}`); assert.equal(key(hole(p)), was, `${make}, ${t}`); assert.match(s, /the box is/);
  }
  for (const [t, want] of [['make it 10 mm wider', [100, 70, 30]], ['make it 40 mm high', [100, 60, 40]], ['make it 5 mm longer', [105, 60, 30]]]) { const p = await boxPage(); await p.type('engrave TOOLS here'); const s = await p.type(t); assert.deepEqual(outside(p), want, `${t}: ${s}`); assert.equal(hole(p).size, '5'); }
  for (const [first, t, k, want] of [['make the hdmi opening 2 mm wider', 'make it 100 x 50 x 30 mm', -1, [100, 50, 30]], ['make the usb data opening 1 mm wider', 'make it 100 mm long', 0, 100], ['write PI on the top', 'make it 30 mm high', 2, 30], ['write PI on the top', '10 mm longer', 0, 78.8]]) {
    const p = await casePage(), before = JSON.stringify(p.S.project.pcb.portOverrides || {}); await p.type(first); const ports = JSON.stringify(p.S.project.pcb.portOverrides || {}), s = await p.type(t); if (k < 0) assert.deepEqual(outside(p), want, s); else assert.equal(outside(p)[k], want, `${t}: ${s}`); assert.equal(JSON.stringify(p.S.project.pcb.portOverrides || {}), ports); assert.ok(ports !== before || /PI/.test(first)); if (hole(p) && hole(p).type === 'text') assert.equal(hole(p).size, '5');
  }
  const chips = (n) => (!n || typeof n === 'string' ? [] : [...(n.attrs && n.attrs.class === 'chip' ? [n] : []), ...(n.kids || []).flatMap(chips)]), press = async (p, name) => { const c = chips(p.said.at(-1).x).find((x) => text(x) === name); assert.ok(c, `${name}: ${p.said.at(-1).t}`); await c.attrs.onclick(); };
  for (const [name, size, letters] of [['The letters', [100, 60, 30], '15'], ['The box', [100, 60, 15], '5']]) { const p = await boxPage(); await p.type('engrave TOOLS here'); const n = p.S.undo.length; assert.equal(await p.type('make it 15 mm high'), 'Which should be changed, the letters or the box?'); assert.equal(p.S.undo.length, n, 'nothing is done yet'); await press(p, name); assert.deepEqual([outside(p), hole(p).size], [size, letters], name); }
  const q = await boxPage(); await q.type('engrave TOOLS here'); assert.match(await q.type('make it 12 mm wide'), /Letters are changed by their height, like "make it 6 mm high"\. For the box, say "make the box 12 mm wide"\./); await q.type('make the box 90 mm wide'); assert.deepEqual(outside(q), [100, 90, 30]);
});
test('a plate that is named is that plate, with a spot of it pointed at or not; only "here" is a patch, and plastic over letters or a recess is said', async () => {
  const lid = (p) => p.S.project.params.find((x) => x.name === 'lidT').expr, patch = (p) => p.S.project.features.some((f) => /^Thicker here/.test(f.name));
  for (const t of ['make the lid 3 mm thick', 'make the lid thicker', 'make it thicker', 'make it 3 mm thick']) { const p = await boxPage(); await p.type('engrave TOOLS here'); const s = await p.type(t); assert.equal(lid(p), '3', `${t}: ${s}`); assert.ok(!patch(p), t); assert.doesNotMatch(s, /covers/, t); }
  const w = await boxPage('Base', '-y'); await w.type('make the walls 3 mm'); assert.equal(w.S.project.params.find((x) => x.name === 'wall').expr, '3'); const f = await boxPage('Base', '-z'); await f.type('make it thicker'); assert.equal(f.S.project.params.find((x) => x.name === 'floorT').expr, '3');
  const p = await boxPage(); await p.type('engrave TOOLS here'); assert.match(await p.type('1.2 mm thicker here'), /Thickened the top of Lid[\s\S]*Plastic covers "Text TOOLS" now\./); assert.ok(patch(p)); assert.equal(lid(p), '2');
  const r = await boxPage(); await r.type('add a label recess here'); assert.match(await r.type('thicker here'), /Plastic closes "Label here" now\./); const c = await casePage(); c.S.focus = face(c, 'Shell', '+y'); assert.match(await c.type('make the lid thicker'), /The lid and the base are as thick as the walls/); assert.ok(!patch(c));
});
test('a part that is deleted: what happens to its opening and its place is said, and never that the case still fits it', async () => {
  for (const [t, re] of [['delete the mini hdmi', /Its opening is closed and its place is no longer kept free\. If it is still on your board, undo\./], ['delete the board', /Its place is no longer kept free\. If it is still on your board, undo\./], ['delete the usb power connector and the usb data connector', /Their openings are closed and their places are no longer kept free\. If they are still on your board, undo\./]]) { const p = await casePage(), s = await p.type(t); assert.match(s, re, t); assert.match(s, /To fit the case to what is left, say "redesign"\./); assert.doesNotMatch(s, /still has the room/); }
  const p = await casePage(), i = p.S.project.assets['asm-starter'].parts.findIndex((x) => x.name === 'MINI_HDMI'); p.S.focus = { kind: 'part', asset: 'asm-starter', i, name: 'MINI_HDMI' }; assert.match(await p.type('delete this part'), /Its opening is closed and its place is no longer kept free/, 'pointed at, too');
});
test('"mirror it", then "delete it": the whole model goes, and every later step with it', async () => {
  const P = emptyProject(), B = emptyProject(); B.features.push(defaultFeature('box', { body: 'Body', size: ['60', '40', '20'] })); P.assets.a = await importFile(new File([await toSTL(build(B, wasm).bodies).arrayBuffer()], 'bracket.stl'), ''); P.features.push(defaultFeature('import', { asset: 'a', name: 'bracket', body: 'bracket', op: 'add' }));
  const p = page(P); await p.E.rebuildDone(); await p.type('mirror it'); assert.equal(p.S.project.features.length, 2); const s = await p.type('delete it'); assert.deepEqual(p.S.project.features, [], s);
});
test('"redo" goes forward after an undo, and is never read as a new design', async () => {
  const p = await casePage(), first = p.S.project; assert.match(await p.type('redo'), /Nothing to redo\. To design the case again, say "redesign"\./); assert.equal(p.S.project, first);
  await p.type('2 mm walls'); const walls = p.S.project; await p.type('undo'); assert.equal(p.S.project, first); assert.match(await p.type('redo'), /Redid the change/); assert.equal(p.S.project, walls); for (const t of ['redo that', 'Redo.', 'undo the undo', 'please redo the last change']) assert.ok(isRedoText(t), t); for (const t of ['redo the case', 'redo it with 2 mm walls', 'undo']) assert.ok(!isRedoText(t), t);
});

test('a case for another board: it is not made round the board that is open, and the answer says how to get one', async () => {
  for (const t of ['make a case for raspberry pi 4', 'case for raspberry pi 5', 'design an enclosure for arduino nano', 'enclosure for a 9v battery', 'case for esp32', 'a case for pi 3', 'case for my phone']) for (const P of [starterProject(), (await casePage()).S.project]) { const p = page(P), s = await p.type(t); assert.equal(p.S.project, P, `${t}: ${s}`); assert.match(s, P.features.length ? /^Nothing changed\./ : /^(?:Nothing changed\.|Forge has no file for that board\.)/, t); assert.match(s, /board|Import|file|size|large/i, t); }
  for (const t of ['case for my pi zero', 'case for my raspberry pi zero 2 w', 'design a case for the board', 'design a case for my workshop', 'case for the camera', 'make a case for it', 'a case for outdoors']) assert.equal(anotherBoard(t, starterProject()), null, t);
  const own = boardProject('large board (100 x 60) with a tall capacitor'); assert.ok(anotherBoard('design a pi zero enclosure', own), 'the built-in board is another one too, when a board of their own is open'); assert.equal(anotherBoard('design an enclosure for it', own), null);
});

test('what is asked of a size that is set already, and what the page checks, is answered without a contradiction', async () => {
  const p = page(starterProject()); await p.type('a case 100 mm long'); const s = await p.type('now the case 120 mm long'); assert.equal(outside(p)[0], 120, s); assert.doesNotMatch(s, /Kept:[^.]*100/); const k = await p.type('design a case 110 mm long'); assert.doesNotMatch(k, /Kept:[^.]*the case 1[012]0 mm/, k); assert.equal(outside(p)[0], 110);
  for (const t of ['run the checks', 'check it', "what's wrong", 'is it ok']) { const P = p.S.project, r = await p.type(t); assert.match(r, /^Check lists what passes and what does not/, t); assert.equal(p.S.project, P, t); assert.match(text(p.said.at(-1).x), /Check/, t); }
  await p.type('close all openings'); assert.ok(Object.values(p.S.project.pcb.portOverrides).every((o) => o.remove)); for (const t of ['open all openings', 'restore the openings', 'reopen every port']) { const r = await p.type(t); assert.ok(!Object.values(p.S.project.pcb.portOverrides || {}).some((o) => o.remove), `${t}: ${r}`); await p.type('close all openings'); }
  assert.match(await p.type('open all openings'), /restored the openings for Mini HDMI/); const up = await p.type('raise the board 5 mm'); assert.match(up, /wins no room under or over the board.*"3 mm clearance"/); assert.doesNotMatch(up, /to fit it again/);
});
test('the plain box: letters go where one points, and a box too big for the printer says so at once', async () => {
  const p = page(wizardProject({ name: 'Box' })); await p.E.rebuildDone(); for (const t of ['put "SCREWS" on the lid', 'engrave SCREWS on the lid']) { const s = await p.type(t); assert.match(s, /tap the face, then say engrave "SCREWS" here/, t); } assert.equal(p.S.undo.length, 0);
  const b = page(emptyProject()); assert.match(await b.type('box 300 x 200 x 100 mm'), /too big for the \d+×\d+×\d+ mm print volume/); const ok = page(emptyProject()); assert.doesNotMatch(await ok.type('box 100 x 60 x 30 mm'), /Fit check|too big/);
});

test('a project file that is damaged, or is none, is refused in words that say what to do; a good one opens', () => {
  const W = JSON.stringify(wizardProject({ name: 'b' })), bad = /^This project file is damaged\. Use an earlier copy, or Import > Recent projects\.$/; assert.equal(readProject(W).features.length, JSON.parse(W).features.length);
  for (const t of [W.slice(0, 900), 'null', '5', '', 'not json', '{"features":{}}', '{"features":[null]}', '{"features":["x"]}']) assert.throws(() => readProject(t), (e) => bad.test(e.message), t.slice(0, 20)); for (const t of ['{}', '{"name":"x","version":"1.0.0"}', '{"app":"other","walls":[]}']) assert.throws(() => readProject(t), /^Error: This is not a project file from Alloy Forge\.$/, t);
  for (const cut of ['params', 'settings', 'bodies']) { const p = JSON.parse(W); delete p[cut]; try { assert.ok(readProject(JSON.stringify(p))); } catch (e) { assert.match(e.message, bad, cut); } } assert.equal(readJson('x', null), null); assert.throws(() => readJson('x'));
});
test('a program message never reaches a card', () => {
  for (const t of ['(f.size || []).some is not a function', "Cannot read properties of undefined (reading 'x')", 'x is not defined', '✕ Maximum call stack size exceeded']) assert.match(plainReply(t), /That did not work/, t); for (const t of ['Nothing changed.', 'No opening is closed, so there is none to open.', 'The corner radius is not defined by the board.']) assert.equal(plainReply(t), t);
});
test('a hole in the lid: "less tall" is its height, "less deep" is done and nothing is left over; vents that go no narrower say why', async () => {
  const p = await boxPage(); await p.type('cut a 20 by 10 mm hole here', 'make it less tall'); assert.equal(last(p).w, '20'); assert.ok(Number(last(p).h) < 10); const d = Number(last(p).depth), s = await p.type('less deep'); assert.ok(Number(last(p).depth) < d, s); assert.doesNotMatch(s, /Not used|shallower/); assert.deepEqual(outside(p), [100, 60, 30]);
  const v = await boxPage(); await v.type('add vents here'); const t = await v.type('make them 1 mm wide'); assert.equal(last(v).width, '1.2'); assert.match(t, /1\.2 mm is the narrowest slot that prints open/);
});
