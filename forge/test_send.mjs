// Sending a request as the page does it (src/ask.js, the page's own way in), with real designs, a real connection that is down and a stand-in page:
//   an empty project asked for a Pi Zero enclosure gets the built-in board and its case, with or without a key, with or without a connection; a box of a stated size is made;
//   what is typed while the model works, and what was refused, stays in the box; a chip sends its own words.   node --test test_send.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'manifold-3d/manifold.js';
import { createAsk, outcomeOf } from './src/ask.js';
import { localPlan } from './src/local-prompt.js';
import { splitReply } from './src/reply-card.js';
import { plainRow, pointedWould } from './src/focus-run.js';
import { plainReply } from './src/plain-reply.js';
import { starterProject } from './src/starter.js';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { wrapHeadline } from '../packages/core/src/device.js';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { createToolRegistry } from './src/tools/registry.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const K = standInSession();
globalThis.matchMedia = () => ({ matches: false }); const cls = { toggle() {}, contains: () => false }; globalThis.document = { body: { classList: cls } };
const el = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((k) => k != null) }), text = (n) => (typeof n === 'string' ? n : !n ? '' : (n.kids || []).map(text).join(' ')), chips = (n) => (!n || typeof n === 'string' ? [] : [...(n.attrs && n.attrs.class === 'chip' ? [n] : []), ...(n.kids || []).flatMap(chips)]);
const KEY = { provider: 'anthropic', key: 'sk-test', model: 'm', base: '' }, RULES = { provider: 'rules', key: '', model: '', base: '' };
/** A page with one project: what it says, what is in the box, every build. `net`: what fetch does. */
function page(project, { cfg = RULES, net = () => { throw new TypeError('Failed to fetch'); } } = {}) {
  const ask = { value: '' }, said = [], log = { calls: 0, guard: 0, runs: [], ways: [], syncs: 0 }; globalThis.fetch = async (...a) => { log.calls++; return net(...a); };
  const S = { project, undo: [], redo: [], chat: [], cfg, result: null, pane: 'layers', start: true };
  const E = { S, h: el, UNDO: { h: el, S, say: () => {} }, $: (s) => (s === '#ask' ? ask : { classList: cls }), say: (t, x, o) => said.push({ t: plainReply(t), x, o }), addNote: (t) => said.at(-1) && (said.at(-1).note = t), blip() {}, commit: (P, how = {}) => { if (!how.quiet) S.undo.push(S.project); S.project = P; }, keepUnits: (P) => P, undo: () => { S.project = S.undo.pop(); },
    rebuildDone: async () => { const P = S.project; if (P.settings.kernel === 'occt' || P.features.some((f) => f.type === 'enclosure')) { const b = await K.build(P); S.result = { ...b, check: async () => K.check(b.id) }; } else { const r = build(P, wasm); S.result = { ...r, kernel: 'manifold', checks: runChecks(P, r).checks }; } }, designGuard: async () => { log.guard++; await E.rebuildDone(); }, openAnalysis: async (k) => log.runs.push(k), nextStrip: () => el('div', { class: 'nextstrip' }),
    startPick() {}, usedBodies: () => (S.result || {}).bodies || [], modelAsAssembly: async () => {}, agentTools: () => createToolRegistry({ client: { build: (Q, o) => K.build(Q, o) }, getProject: () => S.project }), containmentVerdict: async () => null, showSheet() {}, pageOf: () => 'design', setIcon() {}, setTip() {}, sync: () => log.syncs++, selFeature: () => null, realRefs: () => [], axisOf: () => '+z', card: () => null, focus: () => null, noModel: () => S.cfg.provider === 'rules', forget: () => {}, frame: async () => {}, buildNow: (P) => build(P, wasm),
    ways: { pizero: () => log.ways.push('pizero'), upload: () => log.ways.push('upload'), box: () => log.ways.push('box') } };
  const a = createAsk(E); return { ...a, E, S, ask, said, log, type: async (t) => { ask.value = t; await a.send(); return said.at(-1); }, last: () => said.at(-1), card: () => splitReply(said.at(-1).t, 260, (said.at(-1).o || {}).outcome, (said.at(-1).o || {}).wrong) };
}
const PHRASES = ['design a pi zero enclosure', 'Design a Raspberry Pi Zero 2 W enclosure', 'Pi Zero 2 W case with vents', 'case for my pi zero'];

test('a new project: "design a pi zero enclosure" makes the case, with and without a key, with no connection', async () => {
  for (const cfg of [RULES, KEY]) for (const t of cfg === RULES ? PHRASES : PHRASES.slice(0, 2)) {
    const p = page(emptyProject(), { cfg }), what = `${cfg.provider}: ${t}`; await p.type(t);
    const names = Object.values(p.S.project.assets).map((a) => a.name); assert.deepEqual(names, ['Raspberry Pi Zero 2 W'], what); assert.equal(p.S.project.features.filter((f) => f.type === 'enclosure').length, 1, what);
    assert.deepEqual(p.S.result.bodies.map((b) => b.name).sort(), ['Cap', 'Shell'], what); assert.ok(p.S.result.bodies.every((b) => b.volume > 100), `${what}: both are solid`); assert.deepEqual(Object.values(p.S.result.status).filter((s) => s.ok === false), [], what);
    assert.match(p.card().summary, /^Designed a fitted enclosure for the built-in Pi Zero 2 W board/, what); assert.equal(p.card().problem, false, what); assert.equal(p.last().o.outcome, 'done'); assert.equal(p.log.guard, 1, `${what}: the design is checked`);
    assert.equal(p.log.calls, 0, `${what}: nothing is asked of a model`); assert.equal(p.ask.value, '', `${what}: the box is empty again`); assert.equal(p.S.start, false, `${what}: the start card is gone`);
    assert.equal(p.S.undo.length, 1, `${what}: one step`); p.E.undo(); assert.deepEqual(p.S.project.features, []); assert.deepEqual(p.S.project.assets, {}, `${what}: Undo goes back to the empty project`);
  }
});
test('the same with a connection that works: no call for what the rules know; a wish they do not know goes to the model with the board in place', async () => {
  const answer = () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"explanation":"Made it with a hinge.","ops":[{"op":"design_enclosure"}]}' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const p = page(emptyProject(), { cfg: KEY, net: answer }); await p.type('design a pi zero enclosure'); assert.equal(p.log.calls, 0); assert.ok(p.S.project.features.some((f) => f.type === 'enclosure'));
  const q = page(emptyProject(), { cfg: KEY, net: answer }); await q.type('design a pi zero enclosure with a hinge'); assert.equal(q.log.calls, 1); assert.ok(Object.keys(q.S.project.assets).length, 'the board is there'); assert.ok(q.S.project.features.some((f) => f.type === 'enclosure')); assert.match(q.last().t, /hinge/); assert.equal(q.ask.value, '');
  const down = page(emptyProject(), { cfg: KEY }); await down.type('design a pi zero enclosure with a hinge'); assert.ok(down.S.project.features.some((f) => f.type === 'enclosure'), 'no connection: the case is made all the same'); assert.match(down.card().unused, /"hinge"/); assert.match(down.last().note, /Could not reach Anthropic/);
});
test('from the example, a request about something else starts afresh in one step, with a model and without, and the example comes back', async () => {
  const reply = (ops) => () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ explanation: 'Here it is.', ops }) }] }), { status: 200, headers: { 'content-type': 'application/json' } }), t = 'case for a 90 x 50 mm pcb', box = [{ op: 'add_feature', feature: { type: 'box', name: 'Tray', body: 'Tray', size: [95, 55, 10] } }];
  for (const [how, net, cfg] of [['rules', undefined, RULES], ['model', reply(box), KEY], ['away', undefined, KEY]]) {
    const ex = starterProject(), p = page(ex, { cfg, net }); await p.type(t); assert.deepEqual(p.S.project.assets, {}, how); assert.ok(p.S.project.features.length && !p.S.project.features.some((f) => f.type === 'enclosure'), how); assert.match(p.last().t, /The Pi Zero 2 W example was put aside: Undo brings it back/, how);
    assert.equal(p.S.undo.length, 1, `${how}: one step`); p.E.undo(); assert.equal(p.S.project, ex, how); assert.equal(p.ask.value, '', how);
  }
  const none = page(starterProject(), { cfg: KEY, net: reply([]) }), ex = none.S.project; await none.type(t); assert.equal(none.S.project, ex, 'the model made nothing: the example stays'); assert.equal(none.S.undo.length, 0);
  const own = page(starterProject(), { cfg: KEY, net: reply([{ op: 'design_enclosure' }]) }); await own.type('a case with a hinge'); assert.ok(Object.keys(own.S.project.assets).length, 'what fits the example goes to the model with it');
  const fresh = page(starterProject(), { cfg: KEY }); await fresh.type('new project'); assert.equal(fresh.log.calls, 0); assert.deepEqual([fresh.S.project.assets, fresh.S.start], [{}, true], 'the start card is there');
});
test('a box of a stated size is the plain box and lid of that size, in one step', async () => {
  const size = (p) => { const b = p.S.result.bodies.find((x) => x.name === 'Base').bbox; return [0, 1].map((i) => Math.round((b.max[i] - b.min[i]) * 100) / 100); };
  for (const [t, L, W] of [['box 100 x 60 x 30 mm', 100, 60], ['make a box 100 x 60 x 30 mm', 100, 60], ['Box and lid 100 x 60 x 30 mm', 100, 60], ['I need a project box 120 by 80 by 40', 120, 80], ['enclosure 10 x 5 x 4 cm, 3 mm walls', 100, 50]]) {
    const p = page(emptyProject()); await p.type(t); assert.deepEqual(size(p), [L, W], t); assert.deepEqual(p.S.project.features.filter((f) => f.op === 'add').map((f) => f.body).includes('Lid'), true, t); assert.match(p.card().summary, new RegExp(`^Made a box and lid, ${L} × ${W} × `), t); assert.equal(p.S.undo.length, 1, t);
    assert.deepEqual(p.S.result.checks.filter((c) => !c.pass).map((c) => c.label), [], `${t}: every check passes`);
  }
  const red = page(emptyProject()); await red.type('a red box 100 x 60 x 30 mm'); assert.equal(red.S.project.bodies.Base.color, '#c0392b');
  const small = page(emptyProject()); await small.type('box 6 x 6 x 6 mm'); assert.equal(small.S.undo.length, 0); assert.equal(small.card().problem, true); assert.equal(small.ask.value, 'box 6 x 6 x 6 mm', 'kept, to be changed');
});
test('any other request in an empty project is answered with the ways to begin, and each one works', async () => {
  for (const t of ['design an enclosure', 'make it compact', 'add vents', 'case for an arduino uno', 'add a 5 mm hole']) {
    const p = page(emptyProject()); await p.type(t); const c = chips(p.last().x), labels = c.map(text); assert.deepEqual(labels, ['Use the Pi Zero board', 'Upload a PCB', 'Plain box and lid'], t); assert.equal(p.last().o.outcome, 'refused'); assert.doesNotMatch(p.card().summary, /^Nothing changed/, t); assert.equal(p.ask.value, t, 'the words stay');
    c[1].attrs.onclick(); c[2].attrs.onclick(); assert.deepEqual(p.log.ways, ['upload', 'box'], t); await c[0].attrs.onclick(); assert.ok(p.log.ways.includes('pizero') || p.S.project.features.some((f) => f.type === 'enclosure'), t);
  }
  const p = page(emptyProject()); await p.type('design a compact enclosure with a honeycomb pattern'); await chips(p.last().x)[0].attrs.onclick(); const e = p.S.project.features.find((f) => f.type === 'enclosure'); assert.equal(e.style, 'cell', 'the wishes go with the board'); assert.equal(p.ask.value, 'design a compact enclosure with a honeycomb pattern', 'a chip leaves the box alone');
});
test('what is typed while the model works stays; a refusal stays; what was done is cleared', async () => {
  const C = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project; let let1; const wait = new Promise((r) => { let1 = r; });
  const p = page(C, { cfg: KEY, net: async () => { await wait; return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"explanation":"Walls are 3 mm.","ops":[{"op":"design_enclosure","wall":3}]}' }] }), { status: 200 }); } });
  p.ask.value = 'make the walls 3 mm'; const first = p.send(); await new Promise((r) => setTimeout(r, 20)); p.ask.value = 'then round the corners to 5 mm'; await p.send(); assert.match(p.last().t, /^Still working on your last request\. Your text is kept/);
  let1(); await first; assert.match(p.said.map((s) => s.t).join('\n'), /Walls are 3 mm/); assert.equal(p.ask.value, 'then round the corners to 5 mm', 'the next request is still there');
  const q = page(C); await q.type('hide the lid'); assert.equal(q.ask.value, 'hide the lid'); assert.match(q.card().summary, /eye in its Layers row/); await q.type('make it red'); assert.equal(q.ask.value, '');
  q.ask.value = 'a draft'; await q.send('make it blue'); assert.equal(q.ask.value, 'a draft', 'a chip sends its own words'); assert.equal(q.S.project.bodies.Shell.color, '#2f6fd0');
  await q.type('how big is it'); assert.equal(q.ask.value, '', 'a question that was answered is done'); assert.equal(q.last().o.outcome, 'answer');
});
test('how a plan came out is known from the plan, not from its words', () => {
  const C = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, of = (t, P = C) => outcomeOf(localPlan(t, P, { bodies: [] }), t);
  assert.deepEqual(['make it red', 'how big is it', 'do not move the ports', 'hide the lid', 'banana'].map((t) => of(t)), ['done', 'answer', 'answer', 'refused', 'refused']); assert.equal(of('add a 10 mm hole on the front', wizardProject({})), 'refused');
});
const caseNow = () => applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, built = async (P) => { const p = page(P); await p.E.rebuildDone(); return p; };
test('what a change broke stands on the card, once, and the card is a problem', async () => {
  for (const [t, head, why] of [['move the HDMI opening 2 mm left', /^Moved the opening/, /^Fit check: plastic closes the opening for Mini HDMI\.$/], ['mirror the case', /^Mirrored/, /^Fit check: this would cut into Camera connector/], ['make it 100 mm long', /^Done: the case is 100 mm long/, /^Fit check: Micro SD socket sits [\d.]+ mm inside the case, too deep to plug in\.$/]]) {
    const p = await built(caseNow()); await p.type(t); const c = p.card(); assert.match(c.summary, head, t); assert.match(c.unused, why, t); assert.equal(c.warn, true, t); assert.equal(c.problem, true, t); assert.doesNotMatch(c.rest, /no AI model|too deep/, t); assert.match(c.note, /no AI model/, t);
  }
  const good = await built(caseNow()); await good.type('make it red'); assert.equal(good.card().problem, false); assert.equal(good.card().unused, '');
  const low = await built(caseNow()); await low.type('snap fit case 10 mm high'); assert.match(low.card().unused, /^The case stays [\d.]+ mm high/, 'a wish that was not met is said on the card');
  assert.equal(plainRow({ label: 'no interference: CAMERA_CONNECTOR', detail: '6.62 mm³ of the keep-out overlaps material' }), 'this would cut into Camera connector by 6.62 mm³');
});
test('another plastic for a snap-fit makes its snaps again, in the same step', async () => {
  const p = await built(caseNow()); await p.type('make it snap fit'); await p.type('in ABS'); assert.match(p.card().summary, /^Done: Shell and Cap in ABS/); assert.match(p.card().rest, /The snaps were made again for it: [\d.]+ mm long, they were [\d.]+ mm/); const n = p.S.undo.length;
  await p.type('use PLA'); assert.equal(p.S.undo.length, n + 1); assert.match(p.card().rest, /snaps were made again/); { const rows = (await p.S.result.check()).checks.filter((c) => /^snap strain/.test(c.label)); assert.ok(rows.length && rows.every((c) => c.pass), 'the hooks hold'); } assert.equal(p.card().problem, false);
});
test('"tap it first" is said only when tapping helps, and export, print and save are answered with their button', async () => {
  const P = caseNow(), B = emptyProject(); B.features.push(defaultFeature('box', { body: 'Body', size: ['60', '40', '20'] })); const bodies = [{ name: 'Body', bbox: { min: [-30, -20, 0], max: [30, 20, 20] } }];
  assert.equal(pointedWould('add a 5 mm hole here', B, bodies), true); for (const t of ['make it waterproof', 'export it as stl', 'what board is this', 'rotate it']) assert.equal(pointedWould(t, B, bodies), false, t);
  for (const [t, chip] of [['export it as stl', 'Export'], ['print it', 'Export'], ['is it printable', null]]) { const p = await built(JSON.parse(JSON.stringify(P))); await p.type(t); assert.equal(p.last().o.outcome, 'answer', t); assert.doesNotMatch(p.last().t, /Tap a part|Tap it in the view/, t); if (chip) assert.ok(chips(p.last().x).map(text).includes(chip), t); }
});
test('the headline of a wrap is one short sentence, and never says a port opens that is too deep for a plug', () => {
  const P = caseNow(), open = wrapHeadline(P), deep = wrapHeadline(P, { deep: true }); assert.match(open, /^Wrapped \d+ parts?\./); assert.match(open, /Every port opens\.$/); assert.doesNotMatch(deep, /reachable|opens/); assert.ok(open.length < 90, open);
  const m = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.match(m, /replyCard\.headline\(L\(ws \? wrapHeadline\(/); assert.match(m, /if \(deep && replyCard\) replyCard\.miss\(deep, rid\)/); assert.match(m, /map\(plainRow\)/);
  const ex = m.slice(m.indexOf('function loadExample()'), m.indexOf('// What a person gives the app to start from')); assert.match(ex, /else commit\(starterProject\(\)\)/, 'the built-in board is a step that Undo takes back');
});
test('the page gives every part that sending needs, and no chip writes over the box', () => {
  const a = fs.readFileSync(new URL('./src/ask.js', import.meta.url), 'utf8'), m = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), at = m.indexOf('createAsk({'), given = m.slice(at, m.indexOf('});', at));
  for (const k of new Set([...a.matchAll(/\bE\.(\w+)/g)].map((x) => x[1]))) if (!['frame', 'askModel'].includes(k)) assert.match(given, new RegExp(`\\b${k}\\b`), k);
  assert.equal(m.match(/\$\('#ask'\)\.value = /g).length, 1, 'only the test hook fills the box');
});

test('a model that says a thing is done and changes nothing: the reply says the design is as it was; a size the case does not take is refused, not dropped', async () => {
  const model = (...plans) => () => ({ ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ text: JSON.stringify(plans.length > 1 ? plans.shift() : plans[0]) }] }) });
  const P = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, made = await (async () => { const p = page(P, { cfg: KEY, net: model({ explanation: 'I made the walls 3 mm.', ops: [] }) }); await p.E.rebuildDone(); await p.type('sort out the walls for me, would you'); return p; })();
  assert.match(made.last().t, /I made the walls 3 mm\. Nothing in the design was changed\./); assert.equal(made.S.undo.length, 0);
  const asked = page(P, { cfg: KEY, net: model({ explanation: 'The walls are 1.6 mm.', ops: [] }) }); await asked.E.rebuildDone(); await asked.type('what do the walls measure, and is that usual?'); assert.doesNotMatch(asked.last().t, /Nothing in the design/, 'an answer to a question stays as it is');
  assert.throws(() => applyOps(P, [{ op: 'design_enclosure', length: 5000 }], { actor: 'ai' }), /design_enclosure has no field "length"/); assert.doesNotThrow(() => applyOps(P, [{ op: 'design_enclosure', wall: 2 }], { actor: 'ai' }));
});
