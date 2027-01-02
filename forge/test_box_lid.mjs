// The box and lid of the wizard, shut (packages/core/src/box-lid.js): sizes that cannot make a box that closes are refused with the reason, the lip is notched where it would
// cover a port, and the checks look at the closed position too. Mesh kernel; the B-rep session uses the same row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { wizardProject, WIZARD_DEFAULTS, applyOps } from '../packages/core/src/model.js';
import { wizardProblems, closedMoves, needsNotch, asUsed, outsideOf, fromOutside } from '../packages/core/src/box-lid.js';
import { runChecks } from '../packages/core/src/checks.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { verdictFor } from './src/analysis/verdict.js';
import { sizeFacts } from './src/export-ui.js';
import { makeScope } from '../packages/core/src/expr.js';
import { boxRoom, insideSay } from './src/box-words.js';

const wasm = await Module(); wasm.setup();
const user = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const checks = (P) => { const b = build(P, wasm); try { const c = runChecks(P, b); return { c, row: (id) => c.checks.find((x) => x.id === id), vol: Object.fromEntries(b.bodies.map((x) => [x.name, x.volume])) }; } finally { b.dispose(); } };
const W = (o = {}) => ({ ...WIZARD_DEFAULTS, ...o }), USB_A = { name: 'USB-A', side: '-y', along: 0, z: 0, w: 14.5, h: 7 };

test('a tall port: the lip is notched on every side, the closed lid leaves it open; without the notch the check says which port it covers', () => {
  assert.ok(!needsNotch(W(), WIZARD_DEFAULTS.ports[0])); assert.ok(!wizardProject().features.some((f) => /notch/.test(f.name)), 'the default USB-C is below the lip');
  for (const side of ['-y', '+y', '-x', '+x']) for (const along of [0, 9]) {
    const P = wizardProject({ ports: [{ ...USB_A, side, along }] }), r = checks(P); assert.ok(r.c.passed, `${side} ${along}: ${r.c.checks.filter((x) => !x.pass).map((x) => x.detail)}`);
    P.features = P.features.filter((f) => !/notch/.test(f.name)); const bad = checks(P); assert.equal(bad.row('closed').pass, false); assert.match(bad.row('closed').detail, /Lid covers part of USB-A/); assert.ok(bad.row('interference').pass, 'open, as drawn, nothing looks wrong');
  }
});

test('a lid that cannot close or a pilot as wide as its post fails the checks when a parameter is changed later', () => {
  const low = checks(user(wizardProject(), { op: 'set_param', name: 'innerH', expr: '7' })); assert.match(low.row('closed').detail, /Lid runs into PCB \(reference\) by 268\.13 mm³/); assert.equal(low.c.passed, false);
  const post = checks(user(wizardProject(), { op: 'set_param', name: 'screwD', expr: '6' })); assert.equal(post.c.passed, false); assert.match(post.row('features').detail, /pilot hole \(6 mm\) is as wide as the standoff/);
});

test('sizes that cannot work are refused with the reason and the size that would do; that size then works', () => {
  const says = (o, key, re) => { const l = wizardProblems(W(o)); assert.ok(l.some((p) => p.key === key && re.test(p.text)), `${JSON.stringify(o)}: ${JSON.stringify(l)}`); assert.throws(() => wizardProject(o)); };
  says({ innerH: 7 }, 'innerH', /lip would press on the board\. Make the box 12\.1 mm high or more, or the lip shorter\./); says({ screwD: 6 }, 'screwD', /as wide as the standoff.*8\.4 mm/); says({ screwD: 8 }, 'screwD', /no standoff is left/); says({ screwD: 5.5 }, 'screwD', /too thin round the screw/);
  says({ ports: [{ ...USB_A, h: 9 }] }, 'port0', /taller than the box\. Make the box 18\.6 mm high or more/); says({ ports: [{ ...USB_A, h: 8 }] }, 'port0', /only 0\.4 mm of wall above it.*18\.8 mm high/); says({ ports: [{ ...USB_A, along: 25 }] }, 'port0', /past the end of the front wall/); says({ ports: [{ ...USB_A, z: -7 }] }, 'port0', /cuts into the floor\. Lift it by 1\.4 mm/); says({ ports: [{ ...USB_A, w: NaN }] }, 'port0', /a width and a height/);
  says({ wall: 0 }, 'wall', /above 0/); says({ clr: NaN }, 'clr', /needs a number/); says({ cornerR: 30 }, 'cornerR', /more than half/); says({ cornerR: 12 }, 'cornerR', /board's corners would hit.*4 mm or less/); says({ holeInset: 25 }, 'holeInset', /cross the middle/); says({ holeInset: 1 }, 'holeInset', /off the board's edge/);
  assert.deepEqual(wizardProblems(W()), []); assert.match(wizardProblems(W({ innerH: 7 }), (v) => `${(v / 25.4).toFixed(2)} in`)[0].text, /0\.48 in high/);
  for (const o of [{ innerH: 9.1, ports: [] }, { screwD: 6, standoffD: 8.4 }, { innerH: 14.6, ports: [{ ...USB_A, h: 9 }] }, { innerH: 14.8, ports: [{ ...USB_A, h: 8 }] }, { cornerR: 4 }, { lipH: 9, innerH: 20 }]) { const r = checks(wizardProject(o)); assert.ok(r.row('closed').pass && r.row('features').pass && r.row('min_wall').pass, `${JSON.stringify(o)}: ${r.row('closed').detail}`); }
});

test('the dialog asks for the outside first: a size outside sets what stands inside, and goes back to the same size', () => {
  assert.deepEqual(outsideOf(W()), { length: 65.2, width: 45.2, height: 18 }); let w = W(); for (const [k, v] of [['length', 100], ['width', 60], ['height', 30]]) w = fromOutside(w, k, v);
  assert.deepEqual(outsideOf(w), { length: 100, width: 60, height: 30 }); assert.deepEqual([w.pcbL, w.pcbW, w.innerH], [94.8, 54.8, 26]); assert.deepEqual(wizardProblems(w), []); assert.ok(checks(wizardProject(w)).row('closed').pass);
  // a size that is typed digit by digit passes through small ones: the mount holes stay on the board, and come back to where they were asked for
  const one = fromOutside(W(), 'length', 10, 3.5); assert.equal(one.holeInset, 1.9); assert.equal(fromOutside(one, 'length', 100, 3.5).holeInset, 3.5); assert.match(wizardProblems(fromOutside(W(), 'length', 1))[0].text, /^That leaves no room inside\. Make the box more than 5\.2 mm long\.$/);
  assert.match(wizardProblems(fromOutside(W(), 'height', 3))[0].text, /more than 4 mm high/); assert.match(wizardProblems(fromOutside(W(), 'length', NaN))[0].text, /^Length needs a size above 0\.$/);
  const m = fs.readFileSync('src/main.js', 'utf8'), at = (t) => m.indexOf(t, m.indexOf('function openWizard')); assert.ok(at("['length', 'Length'], ['width', 'Width'], ['height', 'Height']") > 0); assert.ok(at('body.append(outer, result, why, fold(') > 0, 'outside, result and reason first, the rest folded');
});

test('the closed position follows the parameters, a renamed lid and older projects; a lid someone moved is left alone', () => {
  let P = wizardProject(); assert.deepEqual([...closedMoves(P)], [['Lid', [0, 0, -8]]]); assert.deepEqual([...closedMoves(user(P, { op: 'set_param', name: 'lidGap', expr: '20' }, { op: 'rename_body', body: 'Lid', to: 'Top' }))], [['Top', [0, 0, -20]]]);
  assert.equal(closedMoves(user(P, { op: 'set_param', name: 'lidGap', expr: '0' })).size, 0, 'already shut'); assert.equal(checks(user(P, { op: 'set_param', name: 'lidGap', expr: '0' })).row('closed'), undefined);
  const old = JSON.parse(JSON.stringify(P).replaceAll('lidGap', '8')); old.params = old.params.filter((p) => p.name !== '8'); assert.deepEqual([...closedMoves(old)], [['Lid', [0, 0, -8]]]); assert.ok(checks(old).row('closed').pass);
  P = user(P, { op: 'add_feature', feature: { type: 'transform', body: 'Lid', mode: 'move', offset: ['80', '0', '0'] } }); assert.equal(closedMoves(P).size, 0);
});

test('the dialog shows the reasons and holds Create back; the B-rep checks have the same row', () => {
  const m = fs.readFileSync('src/main.js', 'utf8'); assert.match(m, /wizardProblems\(w, \(v\) => fmtLen\(v\)\)/); assert.match(m, /\$\('#wgo'\)\.disabled = !!l\.length/); assert.match(fs.readFileSync('../packages/kernel/src/occt/session.js', 'utf8'), /closedRow\(P,/);
});

test('a lid drawn above its box is analysed and measured shut, and the result says so', async () => {
  const core = {}; new Function('__core', fs.readFileSync(new URL('./examples/ext/thermal-estimate/main.js', import.meta.url), 'utf8'))(core); const st = {}; new Function('__core', fs.readFileSync(new URL('./examples/ext/structural/main.js', import.meta.url), 'utf8'))(st);
  const heat = { op: 'set_condition', list: 'heat', item: { id: 'h', target: { body: 'Base' }, power_W: 3 } }, open = user(wizardProject(), heat), shut = user(open, { op: 'set_param', name: 'lidGap', expr: '0' });
  const hot = (P) => { const b = build(P, wasm), i = prepareInput(P, b, { analysis: 'thermal-estimate' }), r = core.thermalModel(i); return { size: r.bb.size.map((v) => +v.toFixed(1)), v: verdictFor({ id: 'thermal-estimate', result: { summary: r.summary }, setup: i.setup, limits: {} }), b, i }; }, a = hot(open), z = hot(shut);
  assert.deepEqual(a.size, z.size); assert.equal(a.v.level, 'bad'); assert.equal(a.v.text, `${z.v.text} Worked out with the lid on.`); assert.equal(z.i.setup.shut, undefined);
  // the build itself is not touched: the view, the plate and the files keep the lid where it is drawn
  assert.equal(asUsed(shut, z.b), z.b); const lid = (b) => b.bodies.find((x) => x.name === 'Lid'), u = asUsed(open, a.b); assert.deepEqual(u.shut, ['Lid']); assert.equal(+(lid(a.b).bbox.min[2] - lid(u).bbox.min[2]).toFixed(6), 8); assert.equal(lid(u).volume, lid(a.b).volume);
  const f = sizeFacts({ project: open, result: a.b }, null); assert.deepEqual(f.envelope_mm.map((v) => +v.toFixed(1)), z.size); assert.deepEqual(f.shut, ['Lid']);
  // Strength holds the whole box now; a mount and a joint placed on the drawn lid go down with it
  const hold = user(open, { op: 'set_condition', list: 'mounts', item: { id: 'm', kind: 'fixed', body: 'Base', face: '-z' } }, { op: 'set_condition', list: 'mounts', item: { id: 'top', kind: 'contact', body: 'Lid', face: '+z', conductance_W_m2K: 10, box: [0, 1, 0, 1, 20, 30] } }, { op: 'set_condition', list: 'loads', item: { id: 'l', kind: 'force', body: 'Lid', face: '+z', vector_N: [0, 0, -20] } });
  const i = prepareInput(hold, build(hold, wasm), { analysis: 'structural' }); assert.deepEqual(i.setup.conditions.mounts.find((m) => m.id === 'top').box, [0, 1, 0, 1, 12, 22]); assert.deepEqual(hold.analysis.conditions.mounts.find((m) => m.id === 'top').box, [0, 1, 0, 1, 20, 30], 'the project keeps its own');
  i.project.ext = { ...(i.project.ext || {}), 'xyz.mdhv.structural': { settings: { quality: 'draft', backend: 'cpu', preset: 'none' } } }; const run = Object.keys(st).find((k) => /^run/.test(k)), r = await st[run](i, { progress() {}, signal: { aborted: false } }); assert.ok(!r.invalid && r.summary.find((s) => s.metric === 'max_von_mises').value > 0);
  const moved = user(open, { op: 'add_feature', feature: { type: 'transform', body: 'Lid', mode: 'move', offset: ['80', '0', '0'] } }); assert.equal(prepareInput(moved, build(moved, wasm)).setup.shut, undefined, 'a lid that was moved is where it was put');
});

test('the lid\'s lip is a rim: the height inside is free up to the plate, and what is said of the inside is there', () => {
  const { Manifold } = wasm, into = (P, [x, y, h], at = [0, 0]) => { const b = build(P, wasm), sc = makeScope(P.params), item = Manifold.cube([x, y, h], true).translate([...at, sc.ev('floorT') + h / 2]); try { return item.intersect(b.bodies.find((q) => q.name === 'Lid').manifold.translate([0, 0, -sc.ev('lidGap')])).volume(); } finally { b.dispose(); } };
  for (const o of [{}, { innerH: 30 }, { wall: 3, lidT: 3 }, { lipH: 5, innerH: 20 }, { cornerR: 0 }]) { const P = wizardProject({ ...o, board: 'none', ports: [] }), r = boxRoom(P), side = 2 * (0.25 + 1.6) + 0.1; assert.equal(r.height, W(o).innerH); assert.ok(into(P, [r.length - side, r.width - side, r.height - 0.01]) < 1e-3, JSON.stringify(o)); assert.ok(into(P, [r.length - side, r.width - side, r.height + 0.1]) > 1); assert.ok(into(P, [r.length, r.width, r.height]) > 1, 'along the walls the lip is in the way, and the words say so'); assert.match(insideSay(P), /The lid's lip takes 1\.85 mm along each wall in the top/); }
  // the lid is the plate and a rim, in one piece with a whole rim, for a box too small for a full one too
  for (const o of [{}, { pcbL: 5, pcbW: 5, holeInset: 1.9, board: 'none', cornerR: 1, ports: [] }]) { const b = build(wizardProject(o), wasm), lid = b.bodies.find((x) => x.name === 'Lid').manifold; assert.equal(lid.decompose().length, 1); assert.ok(Object.values(b.status).every((s) => s.ok)); b.dispose(); }
  // an older project has a lip that fills the box: what it leaves is said
  const old = wizardProject(), f = old.features.find((x) => x.name === 'Lid lip'); Object.assign(f, { type: 'box', edges: 'vertical', anchor: 'bottom' }); for (const k of ['wall', 'floor', 'top']) delete f[k]; assert.equal(boxRoom(old).height, 11.5); assert.ok(checks(old).row('closed').pass);
  const flat = wizardProject({ lipH: 0 }); assert.equal(insideSay(flat), 'Inside it is 61.2 × 41.2 × 14 mm.');
});
test('a box for loose things has no board and no posts in it, and is as low as the lip allows; the dialog lets a board nobody typed follow', () => {
  const P = wizardProject({ board: 'none', ports: [], innerH: 2.5 }); assert.deepEqual(P.features.filter((f) => f.suppressed).map((f) => f.name), ['PCB standoffs', 'PCB (reference)']); assert.ok(checks(P).c.passed); assert.match(wizardProblems(W({ board: 'none', innerH: 2 }))[0].text, /lip would press on the floor/);
  const of = (Q) => Q.params.filter((p) => p.follows).map((p) => `${p.name} ${p.follows}`); assert.deepEqual(of(P), ['pcbL outside', 'pcbW outside']); assert.deepEqual(of(wizardProject()), []); assert.deepEqual(of(user(P, { op: 'set_param', name: 'pcbL', expr: '50' })), ['pcbW outside'], 'a size somebody sets is given');
  const m = fs.readFileSync('src/main.js', 'utf8'), at = m.slice(m.indexOf('function openWizard'), m.indexOf('d.showModal();', m.indexOf('function openWizard'))); assert.match(at, /board: 'follows', ports/); assert.match(at, /w\.board = 'given'/);
});
