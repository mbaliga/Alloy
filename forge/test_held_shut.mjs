// What a case is in the hand: a two-part case asked to be smaller is, or the reply says why not; the screws of two halves stand at both ends; an LED or a button in the middle of the board opens
// away from it, where it is seen and reached; a hole that is larger than its face is refused, and an edit that saws a part in two is said. Runs headless with the stand-in kernel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { compactState, reportText } from '../packages/core/src/compact.js';
import { caseScrews, shutNote, mountingHoles } from '../packages/core/src/clamshell-design.js';
import { inTheWay } from '../packages/core/src/device.js';
import { build } from '../packages/kernel/src/kernel.js';
import { starterProject } from './src/starter.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { failingRows, brokenBy, runFocusPrompt } from './src/focus-run.js';
import { splitReply } from './src/reply-card.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const K = standInSession();
const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, ask = (P, q) => { const r = localPlan(q, P, { bodies: [] }); return { r, Q: r.ops.length ? run(P, r.ops) : P }; }, enc = (P) => P.features.find((f) => f.type === 'enclosure');
const env = (b) => [0, 1, 2].map((k) => +(Math.max(...b.bodies.map((x) => x.bbox.max[k])) - Math.min(...b.bodies.map((x) => x.bbox.min[k]))).toFixed(1));
const built = async (P) => { const b = await K.build(P); try { const c = await K.check(b.id); return { size: env(b), fails: c.checks.filter((x) => !x.pass && x.severity !== 'advisory').map((x) => `${x.label}: ${x.detail}`), row: (re) => c.checks.find((x) => re.test(x.label)) }; } finally { K.dispose(b.id); } };
// a board like an Uno: tall plugs at the front, a header along a side, an LED and a push button among them; the two holes at the front are covered
const hole = (x, y, name) => ({ center: [x, y, 1.6], diameter: 3.2, axis: [0, 0, 1], name });
const UNO = (holes = [hole(14, 2.5, 'hole 1'), hole(15.3, 50.7, 'hole 2'), hole(66, 7.6, 'hole 3'), hole(66, 35.5, 'hole 4')]) => { const P = projectFromParts([['BOARD', [0, 68.6, 0, 53.3, 0, 1.6]], ['USB_B', [-6.3, 10.1, 32, 44, 1.6, 12.5]], ['BARREL_JACK', [-1.8, 12.4, 3, 12, 1.6, 12.6]], ['C1', [9, 19, 0.5, 8.5, 1.6, 9]], ['HEADER', [14, 43.7, 49.5, 52, 1.6, 10.1]], ['DIP28', [27, 62, 12, 21.8, 1.6, 6.1]], ['POWER_LED', [29, 31, 39.4, 40.6, 1.6, 2.4]], ['RESET_SWITCH', [20, 26, 24, 30, 1.6, 5.1]]], 'Uno like'); P.assets.a1.holes = holes; return P; };

test('"make it smaller" on a two-part case takes the closer fit, which is all there is, and then says so; "bigger" gives it back', async () => {
  for (const [how, kind, wall] of [['snap fit case', /^A snap-fit case is as small as it gets: its walls must be 1\.6 mm\./, 1.6], ['sliding lid', /^A case with a sliding lid is as small as it gets: its walls must be 2 mm\./, 2], ['two halves with screws', /^Two halves with screws are as small as they get: their walls must be 1\.6 mm\./, 1.6]]) {
    const P = ask(starterProject(), how).Q, a = ask(P, 'make it smaller'), was = await built(P), now = await built(a.Q); assert.ok(now.size.every((v, k) => v < was.size[k] - 0.1), `${how}: ${was.size} -> ${now.size}`); assert.deepEqual(now.fails, [], how);
    assert.match(a.r.say, /one step tighter \(0\.2 mm round the parts\)/); assert.deepEqual([compactState(a.Q).clearance, compactState(a.Q).wall, compactState(a.Q).step], [0.2, wall, 1]);
    for (const q of ['make it smaller', 'slimmer', 'make it tighter', 'compact', 'as small as possible']) { const r = ask(a.Q, q).r; assert.deepEqual(r.ops, [], `${how}: ${q}`); assert.match(r.say, kind); assert.match(r.say, /A case with an end cap can be 67\.8 × 12\.6 × 32\.5 mm: say "one-piece case, super compact"/); }
    const back = ask(a.Q, 'bigger'); assert.equal(compactState(back.Q).clearance, 0.3); assert.doesNotMatch(back.r.say, /from your/); assert.match(ask(back.Q, 'bigger').r.say, /0\.8 mm around the parts/);
    // a size or a thicker wall that was set goes, as on a case with an end cap
    const long = ask(ask(a.Q, 'make it 100 mm long').Q, 'make it smaller'); assert.ok(long.r.ops.length, how); assert.deepEqual((await built(long.Q)).size, now.size, how); const thick = ask(ask(a.Q, '3 mm walls').Q, 'make it smaller'); assert.equal(compactState(thick.Q).wall, wall);
    assert.doesNotMatch(reportText(compactState(P).meta, was.size, P.pcb), /Say "compact"/, 'no word that cannot be reached is offered');
    const op = applyOps(a.Q, [{ op: 'design_enclosure', step: 1 }], { actor: 'user' }); assert.ok(op.log.some((l) => /it is as tight as it gets/.test(l)));
  }
  const one = ask(ask(starterProject(), 'snap fit case').Q, 'one-piece case, super compact').Q; assert.deepEqual([enc(one).architecture, compactState(one).level], ['sleeve', 2]);
});
test('two halves are screwed at both ends, whatever holes the board has free; the card says when what holds a case shut changed', async () => {
  const ends = (P) => caseScrews(P).reduce((n, s) => n + s.count, 0);
  const u = ask(UNO(), 'two halves with screws'); assert.equal(ends(u.Q), 4); assert.match(u.r.say, /screws at one end only would leave the other end loose/); assert.match(u.r.say, /front (?:left|right) hole: covered by/, 'a hole without a name of its own is told by its place'); assert.deepEqual((await built(u.Q)).fails, []);
  const free = ask(UNO([hole(3, 20, 'H1'), hole(66, 7.6, 'H2'), hole(66, 45, 'H3')]), 'two halves with screws').Q; assert.ok(ends(free) >= 2);
  const P = ask(starterProject(), 'two halves with screws').Q; assert.equal(ends(P), 4); for (const q of ['make it smaller', 'make it compact']) { const Q = ask(P, q).Q; assert.equal(ends(Q), 4, q); assert.equal(shutNote(P, Q), '', q); }
  const S = ask(starterProject(), 'design a case').Q, C = ask(S, 'make it smaller').Q, note = shutNote(S, C); assert.match(note, /^The cap has no screws now: it is a push fit/); assert.equal(shutNote(C, ask(C, 'make it smaller').Q), ''); assert.equal(shutNote(null, S), ''); assert.match(splitReply(`Designed a fitted enclosure (compact). ${note} (Read by rules: no AI model was used.)`, 260, 'done').unused, /^The cap has no screws now/);
  assert.deepEqual(new Set(mountingHoles(u.Q, 'a1').holes.map((h) => h.name)), new Set(['front left hole', 'front right hole', 'rear left hole', 'rear right hole']));
});
test('an LED or a button away from the edge of the board opens away from the board; one at the edge, or with a side that was said, keeps it', async () => {
  const P = ask(UNO(), 'design a case').Q, open = (Q, n) => Q.pcb.components.find((c) => c.name === n).opening; assert.deepEqual(['POWER_LED', 'RESET_SWITCH', 'USB_B'].map((n) => open(P, n)), ['+y', '+y', '-x']); assert.deepEqual((await built(P)).fails, []);
  for (const compact of [1, 2]) { const t = enc(run(P, [{ op: 'design_enclosure', compact }])).spec; assert.ok(t.yBottom > enc(P).spec.yBottom + 1, `an opening in the top leaves the floor of a tighter case where the board needs it: ${t.yBottom}`); }
  for (const [q, n, d] of [['open the power led on the left', 'POWER_LED', '-z'], ['move the reset switch opening to the right', 'RESET_SWITCH', '+z']]) {
    const a = ask(P, q); assert.equal(open(a.Q, n), d, q); assert.equal(inTheWay(a.Q.pcb, a.Q.pcb.components.find((c) => c.name === n), d) !== null, n === 'POWER_LED', q);
    if (n === 'POWER_LED') { const b = await built(a.Q); assert.match(b.row(/^every part that sticks out/).detail, /behind another part: POWER_LED -z behind HEADER/); assert.equal(b.row(/^every part that sticks out/).pass, false); }
    for (const up of [`open the ${n.toLowerCase().replace('_', ' ')} on the top`, `${n.toLowerCase().replace('_', ' ')} faces up`, `move the ${n.toLowerCase().replace('_', ' ')} opening to the top`]) { const back = ask(a.Q, up); assert.equal(open(back.Q, n), '+y', up); assert.deepEqual((await built(back.Q)).fails, [], up); assert.match(ask(back.Q, up).r.say, /opens on the top already/); }
  }
});
const at = (b, face, o = {}) => { const a = 'xyz'.indexOf(face[1]), p = [0, 1, 2].map((i) => (b.bbox.min[i] + b.bbox.max[i]) / 2); p[a] = face[0] === '+' ? b.bbox.max[a] : b.bbox.min[a]; for (const k in o) p['xyz'.indexOf(k)] = o[k]; return { kind: 'point', body: b.name, face, point: p, normal: [0, 1, 2].map((k) => (k === a ? (face[0] === '+' ? 1 : -1) : 0)) }; };
test('a hole as large as its face, or over its edge, is refused with the largest that fits; one near the edge is nudged in, and said', () => {
  const box = wizardProject({ name: 'Box' }), block = emptyProject(); block.features.push(defaultFeature('box', { body: 'Block', size: ['60', '40', '20'] }));
  const say = (P, body, face, q, o) => { const b = build(P, wasm); try { const bodies = b.bodies.map((x) => ({ name: x.name, bbox: x.bbox, mesh: x.mesh || x.view })), r = planFocus(q, at(bodies.find((x) => x.name === body), face, o), P, { bodies }), Q = r.ops.length ? build(run(P, r.ops), wasm) : null, n = Q ? Q.bodies.find((x) => x.name === body).manifold.decompose().length : 0; if (Q) Q.dispose(); return { r, n }; } finally { b.dispose(); } };
  for (const [P, body, face, q, re] of [[box, 'Lid', '+z', 'cut a 80 by 30 mm hole here', /80 by 30 mm rectangular hole does not fit on the top of Lid, which is 65\.2 by 45\.2 mm\. The largest that leaves an edge is 62\.8 by 42\.8 mm/], [box, 'Base', '-y', 'cut a 30 by 20 mm hole here', /which is 65\.2 by 16 mm\. The largest that leaves an edge is 62\.8 by 13\.6 mm/], [block, 'Block', '+z', 'cut a 80 by 20 mm hole here', /which is 60 by 40 mm/], [block, 'Block', '+z', 'cut a 20 by 50 mm pocket here, 3 mm deep', /does not fit/]]) { const { r } = say(P, body, face, q); assert.deepEqual(r.ops, [], q); assert.match(r.say, re, q); }
  const near = say(box, 'Base', '-y', 'add a 6 mm hole here', { x: 20, z: 14 }); assert.match(near.r.say, /Nudged 2\.2 mm inward, clear of the edge/); assert.equal(near.n, 1); assert.match(say(box, 'Base', '-y', 'add a 10 mm hole here', { x: 20, z: 15.9 }).r.say, /would run over the edge of the front of Base\. Tap [\d.]+ mm further in/);
  const mid = say(box, 'Lid', '+z', 'cut a 30 by 20 mm hole here'); assert.equal(mid.n, 1); assert.doesNotMatch(mid.r.say, /Nudged/);
});
test('an edit on fast curves is checked too: what got too thin, and a part sawn in two, are said on the card', async () => {
  const P = emptyProject(); P.features.push(defaultFeature('box', { body: 'Block', size: ['60', '40', '20'], anchor: 'bottom' })); const S = { project: P, undo: [], redo: [] }, E = { S, rebuildDone: async () => { S.result = { ...build(S.project, wasm), kernel: 'manifold' }; } }; await E.rebuildDone();
  const before = await failingRows(E); assert.deepEqual(before, []); S.project = run(P, [{ op: 'add_feature', feature: { type: 'box', body: 'Block', op: 'cut', size: ['80', '10', '50'], pos: ['0', '0', '0'] } }]); assert.match(brokenBy(before, await failingRows(E, true)), /Block is now in 2 separate pieces/);
  S.project = P; await E.rebuildDone(); S.focus = at(S.result.bodies[0], '+z'); const said = []; const go = (q) => runFocusPrompt({ S, commit: (Q) => { S.undo.push(S.project); S.project = Q; }, rebuildDone: E.rebuildDone, say: (t, x, o) => said.push({ t, o }), undo() {}, blip() {}, h: () => ({}) }, q);
  await go('add a 6 mm hole here'); assert.match(said.at(-1).t, /The checks pass, by estimate\./); S.project = run(P, [{ op: 'add_feature', feature: { type: 'hole', body: 'Block', dir: '-z', d: '10', pos: ['0', '-10', '20.2'] } }]); await E.rebuildDone(); S.focus = at(S.result.bodies[0], '+z', { x: 0, y: 0 }); await go('add a 9 mm hole here'); assert.match(said.at(-1).t, /Fit check: Block is only [\d.]+ mm thick at one place, by estimate/); assert.match(said.at(-1).o.wrong, /Fit check/);
});
test('with something pointed at, what the page does with a button is still answered, and a hole for a plug has the size of the plug or is asked about', () => {
  const P = ask(starterProject(), 'design a case').Q, bodies = [{ name: 'Shell', bbox: { min: [-34, -6, -18], max: [34, 11, 18] } }], f = at(bodies[0], '+y'), plan = (q) => planFocus(q, f, P, { bodies });
  for (const q of ['export it as stl', 'print it', 'save it', 'make it bigger', 'rotate it']) assert.equal(plan(q).handled, false, q); for (const q of ['export it as stl', 'print it', 'save it']) assert.equal(localPlan(q, P).choices[0].act, 'export', q);
  for (const q of ['add a usb-c hole here', 'add a hole for a usb-c here']) { const r = plan(q); assert.deepEqual([r.ops[0].feature.type, r.ops[0].feature.w, r.ops[0].feature.h], ['rect_hole', '9.5', '3.4'], q); assert.match(r.say, /USB-C plug/); assert.doesNotMatch(r.say, /Not used/); }
  for (const q of ['add a button hole here', 'add an hdmi hole here']) { const r = plan(q); assert.deepEqual(r.ops, [], q); assert.match(r.say, /how large should the (?:button|HDMI) (?:hole|opening) be\? Say the size/i); } assert.equal(plan('add a 7 mm button hole here').ops[0].feature.d, '7');
});
