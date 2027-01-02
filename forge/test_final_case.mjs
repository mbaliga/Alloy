// The exact scorecard judges the case that is printed: the shell and the cap after every step, for every kind of case, and a case made larger afterwards is still
// one piece. Run on the stand-in kernel (tools/standin/kernel.mjs), so it needs no B-rep packages; test_occt.mjs and its neighbours do the same on the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { pcbEnclosureProject } from '../packages/core/templates/pcb-enclosure/index.js';
import { generateClamshell } from '../packages/core/templates/pcb-enclosure/clamshell.js';
import { cradleRibs } from '../packages/core/templates/pcb-enclosure/generate.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { sizeFacts } from './src/export-ui.js';
import { runFocusPrompt, failingRows, brokenBy, reshapes } from './src/focus-run.js';
import { settle, compactState } from '../packages/core/src/compact.js';
import { standInSession, standIn } from './tools/standin/kernel.mjs';

const S = standInSession(), apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, made = (o = {}) => apply(starterProject(), { op: 'design_enclosure', ...o });
// how far in a case that is made larger leaves its connectors is its own row, which is right to fail (test_connector_depth.mjs); every other row is judged here
const REACH = 'connectors close enough to the outside to plug in', fitOnly = (c) => { const failed = c.failed.filter((id) => (c.checks.find((x) => x.id === id) || {}).label !== REACH); return { ...c, failed, passed: !failed.length, checks: c.checks.filter((x) => x.label !== REACH) }; };
async function judged(P, opts) { const b = await S.build(P); try { const c = fitOnly(S.check(b.id, opts)); return { b, c, rows: c.checks.filter((x) => !x.pass && x.severity !== 'advisory').map((x) => `${x.label}: ${x.detail}`), row: (re) => c.checks.find((x) => re.test(x.label)), body: (n) => b.bodies.find((x) => x.name === n) }; } finally { S.dispose(b.id); } }
const say = (P, text) => apply(P, ...localPlan(text, P, { bodies: [] }).ops);
const KINDS = ['sleeve', 'clamshell', 'snap', 'slide'], post = (o) => ({ op: 'add_feature', feature: { type: 'standoff', name: 'Boss', body: 'Shell', op: 'add', d: '6', h: '14', holeD: '0', dir: '+y', pos: ['0', '-3', '0'], ...o } });
const block = (body = 'Shell', name = 'Handle') => ({ op: 'add_feature', feature: { type: 'box', name, body, op: 'add', size: ['20', '40', '20'], anchor: 'center', pos: ['0', '30', '0'] } });

test('the stand-in kernel measures what it says: volumes, distances, and flush pieces as one solid', () => {
  const a = standIn.box(0, 10, 0, 10, 0, 10); assert.ok(Math.abs(standIn.volume(a) - 1000) < 1e-6); assert.ok(Math.abs(standIn.distance(a, standIn.box(13, 14, 0, 10, 0, 10)) - 3) < 1e-6);
  assert.ok(Math.abs(standIn.volume(standIn.cyl('y', 2, 0, 10, 1, 1)) / (Math.PI * 40) - 1) < 0.01);
  const next = (x, y) => a.fuse(standIn.box(x, x + 5, y, y + 10, 0, 10)).solids.length; assert.equal(next(10, 0), 1, 'a shared face'); assert.equal(next(10, 10), 2, 'an edge alone is not a join'); assert.equal(next(10.5, 0), 2, 'a gap');
});

test('every kind of case passes as it is designed, whatever its look and level', async () => {
  for (const o of [...KINDS.map((architecture) => ({ architecture })), { style: 'bullet' }, { style: 'cell' }, { style: 'organic' }, { compact: 1 }, { compact: 2 }]) { const r = await judged(made(o)); assert.ok(r.c.passed, `${JSON.stringify(o)}: ${r.rows}`); }
  const t = await judged(pcbEnclosureProject()); assert.ok(t.c.passed, String(t.rows));
});

test('a boss through the board fails, for every kind of case', async () => {
  for (const architecture of KINDS) {
    const r = await judged(apply(made({ architecture }), post())); assert.equal(r.c.passed, false, architecture);
    assert.match(r.row(/^no interference: BOARD$/).detail, /45\.\d+ mm³/, architecture); assert.equal(r.row(/^no interference: RP3A0/).pass, false); assert.match(r.row(/^Every kept part is inside/).detail, /BOARD \(45/);
  }
  const T = pcbEnclosureProject(), b = T.pcb.components.find((x) => x.role === 'board').box, r = await judged(apply(T, post({ h: '12', pos: [String((b[0] + b[1]) / 2), String(b[2] - 4), String((b[4] + b[5]) / 2)] }))); assert.equal(r.c.passed, false, 'the template');
  assert.equal(r.row(/^no interference: /) && r.c.checks.filter((x) => /^no interference/.test(x.label)).every((x) => x.pass), false);
});

test('the envelope, the volumes and the plate row are those of the finished case, and the report prints the same', async () => {
  const P = made(), plain = await judged(P), tall = await judged(apply(P, block())); assert.deepEqual(plain.c.metrics.envelope_mm, [68.8, 16.9, 36.2]);
  for (const r of [plain, tall]) { assert.ok(Math.abs(r.c.metrics.shell_cm3 - r.body('Shell').volume / 1000) < 0.006, `${r.c.metrics.shell_cm3} is the shell that is built`); assert.ok(Math.abs(r.c.metrics.cap_cm3 - r.body('Cap').volume / 1000) < 0.006); }
  assert.ok(Math.abs(tall.c.metrics.envelope_mm[1] - 53.9) < 0.05, String(tall.c.metrics.envelope_mm)); assert.match(tall.row(/build volume/).detail, /53\.9/);
  const f = sizeFacts({ project: apply(P, block()), result: tall.b }, { res: tall.c }); { const [l, h, w] = tall.c.metrics.envelope_mm; assert.deepEqual(f.envelope_mm, [l, w, h], 'length, width, height'); } assert.ok(Math.abs(f.plastic_mm3 / 1000 - tall.c.metrics.plastic_cm3) < 0.02, 'the vents are out of the volume');
  const wide = apply(P, { op: 'add_feature', feature: { type: 'box', name: 'Wing', body: 'Shell', op: 'add', size: ['400', '3', '10'], anchor: 'center', pos: ['0', '11', '0'] } }); assert.equal((await judged(wide)).row(/build volume/).pass, false, 'too long for the plate now');
});

test('a body of its own may not run through a part, and a cap that a step took away is said', async () => {
  const rod = { op: 'add_feature', feature: { type: 'box', name: 'Rod', body: 'Rod', op: 'add', size: ['3', '30', '3'], anchor: 'center', pos: ['0', '0', '0'] } };
  const r = await judged(apply(made(), rod)); assert.equal(r.c.passed, false); assert.match(r.row(/^the other bodies are clear/).detail, /Rod overlaps BOARD by 14\.4/);
  const beside = await judged(apply(made(), { ...rod, feature: { ...rod.feature, pos: ['0', '0', '60'] } })); assert.ok(beside.c.passed, String(beside.rows)); assert.ok(!(await judged(made())).row(/^the other bodies/), 'no row when there is none');
  const gone = await judged(apply(made(), { op: 'add_feature', feature: { type: 'combine', name: 'Weld', body: 'Shell', tool: 'Cap', mode: 'union' } })); assert.ok(!gone.body('Cap')); assert.equal(gone.c.passed, false); assert.match(gone.row(/one solid/).detail, /^Cap: nothing is left of it/);
});

test('a kept part under added material is measured, not read off the wall table; elsewhere the quick way stays', async () => {
  const detail = async (...ops) => (await judged(apply(made({ style: 'organic' }), ...ops))).row(/^Every kept part is inside/); const quick = (d) => +(/, (\d+) by the shell's inner surface/.exec(d.detail) || [0, 0])[1];
  const none = await detail(), far = await detail({ op: 'add_feature', feature: { type: 'box', name: 'Lug', body: 'Shell', op: 'add', size: ['4', '4', '4'], anchor: 'center', pos: ['0', '14', '0'] } }), bad = await detail(post());
  assert.ok(quick(none) > 0, none.detail); assert.ok(quick(far) > 0, far.detail); assert.equal(bad.pass, false, bad.detail);
});

test('a case made larger in one, two or three directions is one solid, and holds the board on ribs where the wall moved away', async () => {
  for (const t of ['make the case 80 x 50 x 20 mm', 'make the case 80 x 50 x 18 mm', 'make the case 80 x 45 x 20 mm', 'make the case 70 x 40 x 18 mm', 'make the case 3 x 2 x 1 inch', 'make the case 80 x 50 x 22 mm', 'make the case 120 x 80 x 40 mm', 'make it 10 mm wider and 10 mm taller', 'make it 10 mm longer and 10 mm wider', 'make it 10 mm taller', 'make it 10 mm wider', 'make it 10 mm longer']) {
    const r = await judged(say(made(), t)); assert.ok(r.c.passed, `${t}: ${r.rows}`); assert.equal(r.body('Shell').solids, 1, t);
  }
  for (const o of [{ style: 'bullet' }, { style: 'cell' }, { compact: 1 }, { compact: 2 }, { wall: 3 }]) { const r = await judged(say(made(o), 'make the case 100 x 60 x 30 mm')); assert.ok(r.c.passed, `${JSON.stringify(o)}: ${r.rows}`); assert.deepEqual(r.c.metrics.envelope_mm, [100, 30, 60]); }
  for (const architecture of ['clamshell', 'snap']) for (const t of ['make the case 90 x 50 x 22 mm', 'make it 10 mm taller']) { const r = await judged(say(made({ architecture }), t)); assert.ok(r.c.passed, `${architecture}, ${t}: ${r.rows}`); }
});

test('the ribs: none for a fitted case, down to the floor and out to both sides for a loose one, none for a support block that stands alone', () => {
  const at = (hb, yb, yt) => [-40, 40].map((x) => ({ x, hb, ht: hb, yb, yt, zc: 0 })), board = [-34, 39, -1.5, 3, -16.5, 16.5];
  assert.deepEqual(cradleRibs([board], 1, at(16.5, -2.3, 11.4), 1.6, 33), [], 'the sides touch'); assert.deepEqual(cradleRibs([board], 1, at(20, -1.5, 11.4), 1.6, 33), [], 'the floor touches');
  const r = cradleRibs([board], 1, at(23, -2.3, 14), 1.6, 33); assert.equal(r.length, 4); assert.ok(Math.min(...r.map((q) => q[2])) < -2.3 && Math.max(...r.map((q) => q[5])) > 23 && Math.min(...r.map((q) => q[4])) < -23); assert.ok(r.every((q) => q[0] === -34), 'they run the length of the cradle');
  assert.deepEqual(cradleRibs([[0, 5, 0, 5, 0, 5]], 0, at(23, -2.3, 14), 1.6, 33), []); assert.deepEqual(cradleRibs([board, [0, 5, 2, 14, -4, 4]], 2, at(23, -2.3, 14), 1.6, 33), cradleRibs([board, [0, 5, 2, 14, -4, 4]], 2, at(23, -2.3, 14), 1.6, 33)); assert.ok(cradleRibs([board, [-30, 30, 2, 14, -4, 4]], 2, at(23, -2.3, 14), 1.6, 33).length === 0, 'held at the top through the taller cradle');
});

test('the design guard keeps the size that was asked for on a fresh board', async () => {
  let P = say(starterProject(), 'enclosure 80 x 50 x 20 for this board'); const out = await settle({ check: async () => (await judged(P)).c, read: () => { const s = compactState(P); return { level: s ? s.level : 0, style: s ? s.style : '' }; }, redesign: async (o) => { P = apply(P, { op: 'design_enclosure', ...o }); } });
  assert.ok(out.passed, JSON.stringify(out.res.failed)); assert.deepEqual(out.steps, []); assert.deepEqual(out.res.metrics.envelope_mm, [80, 20, 50]);
});

test('a size that breaks the fit is said; one that does not is not', async () => {
  const slide = made({ architecture: 'slide' }), plan = localPlan('make it 5 mm taller', slide, { bodies: [] }); assert.ok(reshapes(slide, plan.ops)); assert.ok(!reshapes(slide, [{ op: 'design_enclosure' }, ...plan.ops]), 'a design has its own guard'); assert.ok(!reshapes(starterProject(), plan.ops)); assert.ok(!reshapes(slide, [{ op: 'set_body_color', body: 'Shell', color: '#ffffff' }]));
  const env = (P) => { const S2 = { project: P }; const build = async () => { const b = await S.build(S2.project); S2.result = { kernel: 'occt', check: async () => S.check(b.id) }; }; return { S: S2, rebuildDone: build, ready: build }; };
  const e = env(slide); await e.ready(); const was = await failingRows(e); assert.deepEqual(was, []); e.S.project = apply(slide, ...plan.ops); assert.equal(brokenBy(was, await failingRows(e, true)), '', 'the room goes under the board');
  const top = slide.features.find((f) => f.type === 'enclosure').spec.stations, rows = Object.values(top)[0], up = { op: 'set_enclosure_stations', stations: rows.map((r, i) => ({ i, y_top_mm: r[4] + 5 })) }; assert.ok(reshapes(slide, [up])); e.S.project = apply(slide, up); // the top raised by hand
  assert.match(brokenBy(was, await failingRows(e, true)), /^Fit check: .*the board can lift 6\.\d+ mm before a part meets the lid.*Undo, or ask for less\.$/);
  const s = env(made()); await s.ready(); const w0 = await failingRows(s); s.S.project = say(made(), 'make it 5 mm taller'); assert.equal(brokenBy(w0, await failingRows(s, true)), ''); assert.equal(typeof runFocusPrompt, 'function');
});

test('a lid that comes out unsound from its groove is cut the second way, and one that is sound is cut once', async () => {
  const f = made({ architecture: 'clamshell' }), e = f.features.find((x) => x.type === 'enclosure'), run = (bad) => {
    let cuts = 0; const k = { ...standIn, isValid: () => cuts++ >= bad }, r = generateClamshell(k, f.pcb, { ...e, ...e.spec, wall: +e.wall, clearance: +e.clearance }); return { r, cuts, v: standIn.volume(r.cap), n: r.cap.solids.length };
  };
  const once = run(0), twice = run(1); assert.equal(twice.cuts, once.cuts + 1); assert.equal(twice.n, 1); assert.ok(Math.abs(once.v - twice.v) < 0.02 * once.v, `${once.v} against ${twice.v}`);
});
