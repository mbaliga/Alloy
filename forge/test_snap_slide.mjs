// Tests for the snap-fit and sliding-lid architectures (milestone E4, docs/BUILD_PLAN.md), written from its Done list:
//   "Snap-fit and slide-lid architectures. Cantilever snaps sized from the material, and a sliding lid on rails. Both build by prompt and pass
//   on the benchmark; a snap check reports strain at assembly against the material's limit and labels it an estimate."
// Real kernel, no mocks for geometry. Each new check is shown to FAIL on a deliberately broken case and to pass on the good one.
//   node --test test_snap_slide.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { makeKernel, runRules, SNAP_REQUIRED, SLIDE_REQUIRED, CLAMSHELL_REQUIRED } from './tools/benchmark/run.mjs';
import { syntheticBoards } from './tools/benchmark/boards.mjs';
import { boardProject } from './tools/synth-boards.mjs';
import { applyOps, defaultFeature } from '../packages/core/src/model.js';
import { localPlan } from './src/local-prompt.js';
import { designEnclosure } from '../packages/core/src/assembly-design.js';
import { ARCHITECTURES } from '../packages/core/src/clamshell-design.js';
import { SNAP, snapStrain, snapLength } from '../packages/core/templates/pcb-enclosure/snapfit.js';
import { SLIDE } from '../packages/core/templates/pcb-enclosure/slide.js';
import { SNAP_CHECKS } from '../packages/kernel/src/occt/snap-checks.js';
import { SLIDE_CHECKS } from '../packages/kernel/src/occt/slide-checks.js';
import { CLAMSHELL_CHECKS } from '../packages/kernel/src/occt/clamshell-checks.js';
import { builtinMaterials, validateMaterial, validateSnapFit, snapStrainOf } from '../packages/core/src/analysis/materials.js';

let client;
before(async () => { ({ client } = await makeKernel()); });

const SNAP_PROMPT = 'a snap-fit case', SLIDE_PROMPT = 'a case with a sliding lid';
const SENSOR = 'small sensor board (40 x 24, low parts)';
const encOf = (P) => P.features.find((f) => f.type === 'enclosure');
const byPrompt = (P, text) => { const lp = localPlan(text, P); return { lp, r: applyOps(P, lp.ops, { actor: 'user' }) }; };
const check = async (P) => { const b = await client.build(P); try { return { sc: await b.check({}), warnings: b.warnings || [] }; } finally { b.dispose(); } };
const row = (sc, label) => sc.checks.find((c) => c.label === label);
const withSpec = (P, fn) => { const f = encOf(P), sp = structuredClone(f.spec); fn(sp); return applyOps(P, [{ op: 'update_feature', id: f.id, set: { spec: sp } }], { actor: 'user' }).project; };
const design = (name, architecture, extra = {}) => applyOps(boardProject(name), [{ op: 'design_enclosure', asset: 'a1', architecture, ...extra }], { actor: 'user' });
const failing = (sc) => sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`).join('; ');

// ── the words (rules reader, no model)
test('rules: the snap-fit and sliding-lid words pick their architecture; snap-fit wins over two-part; the clamshell and the sleeve words are as they were', () => {
  const P = boardProject(SENSOR);
  const arch = (t) => { const o = localPlan(t, P).ops.find((x) => x.op === 'design_enclosure'); return o && o.architecture; };
  for (const t of ['a snap-fit case', 'snap fit enclosure', 'a box with snaps', 'halves that snap together', 'a case that clips together', 'clip-on lid case', 'a tool-free enclosure', 'toolless housing', 'a case I can open without tools', 'a two-part snap-fit case', 'snap-fit halves, screwed together'])
    assert.equal(arch(t), 'snap', t);
  for (const t of ['a case with a sliding lid', 'box with a slide lid', 'enclosure with a slide-top', 'a pencil box case', 'a housing with a sliding cover', 'a case with a lid that slides'])
    assert.equal(arch(t), 'slide', t);
  assert.equal(arch('two-part case with screws'), 'clamshell');
  assert.equal(arch('a clamshell enclosure'), 'clamshell');
  assert.equal(arch('a one-piece case'), 'sleeve');
  assert.equal(arch('a slide-in sleeve case'), 'sleeve', 'slide-in is the sleeve (the board slides in), not the sliding lid');
  assert.equal(arch('make an enclosure'), undefined, 'no word, no architecture: the sleeve stays the default');
  // neither touches the sleeve cap's screws option; "without tools" is not read as a part to leave out
  for (const t of ['a snap-fit case without screws', 'a sliding lid case with screws']) assert.equal(localPlan(t, P).ops.find((x) => x.op === 'design_enclosure').screws, undefined, t);
  assert.doesNotMatch(localPlan('a case I can open without tools', P).say, /ignored/);
  assert.match(localPlan('a snap-fit case with screws', P).say, /I ignored the screws: a snap-fit has none/);
});

test('rules: the reply says what was built: the snaps with their strain at assembly marked an estimate, and the slide lid with its stop and that it prints without support', () => {
  const P = boardProject(SENSOR);
  const s = localPlan(SNAP_PROMPT, P).say;
  assert.match(s, /snap-fit halves, tool-free/);
  assert.match(s, /4 cantilever snaps .* each beam 1\.2 mm thick, 4 mm wide and [\d.]+ mm long with a 0\.5 mm undercut, sized for PLA \(allowable strain 1\.5 % at assembly, a typical value; PLA assumed: no material is set on Shell\): about [\d.]+ % strain at assembly \(an estimate\)/); assert.doesNotMatch(s, /L²/, 'no formula in a reply');
  const l = localPlan(SLIDE_PROMPT, P).say;
  assert.match(l, /open box with a sliding lid/);
  assert.match(l, /The front wall stops the lid, and a detent bump on the rear wall holds it shut/);
  assert.match(l, /Prints without support/);
  assert.match(localPlan('compact case with a sliding lid', P).say, /A sliding lid is built at the normal size: its rails need 2 mm walls/);
  assert.match(localPlan('compact snap-fit case', P).say, /A snap-fit is built at the normal size/);
});

// ── the field, the op and the material data
test('architecture: snap and slide are values of the field; design_enclosure writes them with their spec; prototype names and other words are refused', () => {
  assert.deepEqual(ARCHITECTURES, ['sleeve', 'clamshell', 'snap', 'slide']);
  assert.equal(defaultFeature('enclosure').architecture, 'sleeve');
  const s = design(SENSOR, 'snap').project, f = encOf(s);
  assert.equal(f.architecture, 'snap'); assert.equal(+f.wall, 1.6);
  assert.deepEqual(f.spec.snap, { limit: 0.015, material: 'pla', quality: 'typical' });
  assert.equal(f.spec.clamshell.noScrews, true); assert.deepEqual(f.spec.clamshell.holes, []);
  const l = design(SENSOR, 'slide').project, g = encOf(l);
  assert.equal(g.architecture, 'slide'); assert.equal(+g.wall, 2);
  assert.ok(g.spec.slide && typeof g.spec.slide === 'object');
  for (const rows of Object.values(g.spec.stations)) for (const r of rows) assert.ok(r[6] <= SLIDE.maxTopFillet + 1e-9, 'top corners rounded at most 1 mm');
  for (const bad of ['tube', 'constructor', '__proto__', 'toString']) {
    assert.throws(() => design(SENSOR, bad), /architecture must be one of sleeve, clamshell, snap, slide/, bad);
    assert.throws(() => applyOps(s, [{ op: 'update_feature', id: f.id, set: { architecture: bad } }], { actor: 'user' }), /architecture must be one of/, bad);
  }
  // a sleeve design writes neither spec
  const sl = encOf(design(SENSOR, undefined).project);
  assert.equal(sl.architecture, undefined); assert.equal(sl.spec.snap, undefined); assert.equal(sl.spec.slide, undefined);
});

test('materials: every printable plastic has an allowable snap strain (typical, cited); metals and FR4 have none; bad values are refused', () => {
  const plastics = ['pla', 'petg', 'asa', 'abs', 'pa12', 'pa-gf', 'pc'];
  const all = builtinMaterials();
  for (const id of plastics) {
    const m = all.find((x) => x.id === id), a = m.snap_fit.allowable_strain;
    assert.equal(a.quality, 'typical', id); assert.ok(a.value > 0 && a.value < 0.05, id); assert.ok(a.sources.length >= 1, id);
    validateMaterial(m);
  }
  for (const id of ['al6061', 'fr4', 'steel-carbon']) assert.equal(all.find((x) => x.id === id).snap_fit, undefined, id);
  const pla = all.find((x) => x.id === 'pla');
  assert.throws(() => validateSnapFit({ ...pla, snap_fit: { allowable_strain: { ...pla.snap_fit.allowable_strain, value: 2 } } }));
  assert.throws(() => validateSnapFit({ ...pla, snap_fit: { allowable_strain: { ...pla.snap_fit.allowable_strain, value: 0 } } }));
  assert.throws(() => validateSnapFit({ ...pla, snap_fit: { allowable_strain: pla.snap_fit.allowable_strain, other: 1 } }));
  const lim = snapStrainOf({}, 'Shell');
  assert.equal(lim.value, 0.015); assert.equal(lim.material.id, 'pla'); assert.equal(lim.assumed, true);
});

test('snaps are sized from the material: L = sqrt(1.5·t·y/strain), rounded up; a stiffer-limit material gets longer beams; a metal is refused', () => {
  assert.ok(Math.abs(snapStrain(1.2, 0.5, 7.8) - (1.5 * 1.2 * 0.5) / 60.84) < 1e-12);
  assert.ok(Math.abs(snapLength(1.2, 0.5, 0.015) - Math.sqrt(0.9 / 0.015)) < 1e-12);
  const Ls = {};
  for (const m of ['pla', 'petg', 'pa-gf']) {
    let P = boardProject(SENSOR);
    P = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }, { op: 'set_body_material', body: 'Shell', material: m }, { op: 'design_enclosure', asset: 'a1', architecture: 'snap' }], { actor: 'user' }).project;
    const f = encOf(P), lim = snapStrainOf(P, 'Shell');
    assert.equal(f.spec.snap.material, m); assert.equal(f.spec.snap.limit, lim.value);
    const plan = designEnclosure(P, 'a1', { architecture: 'snap' });
    assert.match(plan.log.join('\n'), new RegExp(`sized for ${lim.material.name.replace(/[()]/g, '.')} \\(allowable strain`));
    const m1 = plan.log.join('\n').match(/(\d+(?:\.\d+)?) mm long with a 0\.5 mm undercut/);
    assert.ok(m1, 'the log gives the beam length'); Ls[m] = +m1[1];
    assert.ok(Ls[m] >= snapLength(SNAP.t, SNAP.undercut, lim.value) - 1e-9, `${m}: ${Ls[m]} mm is long enough`);
    assert.ok(snapStrain(SNAP.t, SNAP.undercut, Ls[m]) <= lim.value + 1e-9, m);
  }
  assert.ok(Ls['pa-gf'] > Ls.pla && Ls.pla > Ls.petg, JSON.stringify(Ls));
  let A = applyOps(boardProject(SENSOR), [{ op: 'design_enclosure', asset: 'a1' }, { op: 'set_body_material', body: 'Shell', material: 'al6061' }], { actor: 'user' }).project;
  assert.throws(() => applyOps(A, [{ op: 'design_enclosure', asset: 'a1', architecture: 'snap' }], { actor: 'user' }), /no allowable snap strain/);
});

test('slide lid: a tapered (bullet) body is refused with the reason; a too-thin wall is raised to 2 mm and the log says so', () => {
  assert.throws(() => design(SENSOR, 'slide', { style: 'bullet' }), /straight body|bullet|tapered/);
  const r = design(SENSOR, 'slide', { wall: 1.2, compact: 2 });
  assert.equal(+encOf(r.project).wall, 2);
  assert.match(r.log.join('\n'), /wall raised to 2 mm/);
});

// ── E4 done: both build by prompt and pass on the benchmark (the exact scorecard on all 9 boards)
for (const [arch, prompt, required, holding] of [['snap', SNAP_PROMPT, SNAP_REQUIRED, 'snaps, edge clamps'], ['slide', SLIDE_PROMPT, SLIDE_REQUIRED, 'sliding lid, corner pads']]) {
  test(`E4 done: "${prompt}" gives the ${arch} op on every benchmark board, and the benchmark (rules reader, --architecture ${arch}) passes 9 of 9 with its rows`, async () => {
    const boards = syntheticBoards();
    assert.equal(boards.length, 9);
    for (const b of boards) {
      const lp = localPlan(prompt, b.build());
      assert.deepEqual(lp.ops.filter((o) => o.op === 'design_enclosure'), [{ op: 'design_enclosure', asset: 'a1', architecture: arch }], b.id);
      const r = await runRules(b, { client, architecture: arch });
      assert.equal(r.pass, true, `${b.id}: ${r.why.join(' | ')}`);
      assert.equal(r.architecture, arch); assert.equal(r.holding, holding);
    }
  });
}

test('E4 done: by prompt end to end (words, op, build, exact scorecard): both pass, their rows run, and "solid bodies are valid" is still the last row', async () => {
  for (const [prompt, labels] of [[SNAP_PROMPT, SNAP_CHECKS], [SLIDE_PROMPT, SLIDE_CHECKS]]) {
    const { r } = byPrompt(boardProject('pi zero like (65 x 30, header to 10 mm)'), prompt);
    const { sc } = await check(r.project);
    assert.equal(sc.passed, true, `${prompt}: ${failing(sc)}`);
    for (const l of labels) assert.equal(row(sc, l).pass, true, `${prompt}: ${l}`);
    assert.equal(sc.checks[sc.checks.length - 1].label, 'solid bodies are valid');
    const iv = sc.checks.findIndex((c) => c.label === 'solid bodies are valid');
    for (const l of labels) assert.ok(sc.checks.findIndex((c) => c.label === l) < iv, `${l} comes before the validity row`);
    assert.ok(!sc.checks.some((c) => /rear insertion path clear/.test(c.label)), 'no rear insertion row for a two-part case');
  }
});

test('benchmark: a run that asks for snap or slide but gets a sleeve fails on the missing rows (no silent pass)', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S02');
  const sleeveClient = { build: (P, o) => client.build(applyOps(P, [{ op: 'update_feature', id: encOf(P).id, set: { architecture: 'sleeve' } }], { actor: 'user' }).project, o) };
  for (const [arch, req] of [['snap', SNAP_REQUIRED], ['slide', SLIDE_REQUIRED]]) {
    const rf = await runRules(b, { client: sleeveClient, architecture: arch });
    assert.equal(rf.pass, false, arch);
    for (const c of req) assert.match(rf.why.join('|'), new RegExp(`"${c.replace(/[()]/g, '\\$&')}" did not run`), `${arch}: ${c}`);
  }
});

// ── the snap strain check: value against the limit, labelled an estimate; fails on a too-stiff or too-short beam and on a weaker material
test('snap strain: reports the strain at assembly against the material limit and says it is an estimate; a too-stiff beam and a too-short beam fail it', async () => {
  const good = design(SENSOR, 'snap').project;
  const g = (await check(good)).sc;
  assert.equal(g.passed, true, failing(g));
  const st = row(g, 'snap strain at assembly (estimate)');
  assert.match(st.detail, /^estimate \(constant-section rectangular cantilever, strain = 1\.5·t·y\/L², t and y measured, L the free length\): max .* ([\d.]+) % \(t 1\.2, y 0\.5, L [\d.]+ mm\) against 1\.5 % allowed for PLA \(typical value, assumed: no material is set on the base\)$/);
  const v = +st.detail.match(/max \S+ \S+ ([\d.]+) %/)[1];
  assert.ok(v > 1 && v <= 1.5, `${v} % within the 1.5 % limit`);
  for (const l of SNAP_CHECKS) assert.equal(row(g, l).pass, true, `good: ${l}: ${row(g, l).detail}`);

  // too stiff: a 2 mm beam on the length sized for 1.2 mm (1.5 x 2 x 0.5 / L^2 is about 2.5 %). L is held at the designed length: left to
  // itself the planner would size a 2 mm beam longer (and the top would then be too low, a failure of its own, tested below)
  const L = +st.detail.match(/L ([\d.]+) mm/)[1];
  const stiff = (await check(withSpec(good, (s) => { s.snap.t = 2.0; s.snap.L = L; }))).sc;
  assert.equal(row(stiff, 'snap strain at assembly (estimate)').pass, false);
  assert.match(row(stiff, 'snap strain at assembly (estimate)').detail, /^estimate .*over the limit: .*\(t 2, y 0\.5, L [\d.]+ mm\)/);
  assert.equal(row(stiff, 'snap hooks engage the lid').pass, true, 'only the strain row fails: the stiff beam is otherwise a good snap');
  assert.equal(stiff.passed, false);
  // too short: a 5 mm beam (about 3.6 %); a limit written into the spec by hand does not move the check's limit (it reads the material)
  const short = (await check(withSpec(good, (s) => { s.snap.L = 5; s.snap.limit = 0.05; }))).sc;
  assert.equal(row(short, 'snap strain at assembly (estimate)').pass, false);
  assert.match(row(short, 'snap strain at assembly (estimate)').detail, /over the limit: .*L 5 mm.* against 1\.5 % allowed for PLA/);
  assert.equal(short.passed, false);
});

test('snap strain: the check reads the material the base has now: glass-filled nylon (1.2 %) fails the PLA-sized beams, PETG passes, a metal has no limit and fails', async () => {
  const good = design(SENSOR, 'snap').project;
  const mat = (m) => applyOps(good, [{ op: 'set_body_material', body: 'Shell', material: m }], { actor: 'user' }).project;
  const gf = (await check(mat('pa-gf'))).sc;
  assert.equal(row(gf, 'snap strain at assembly (estimate)').pass, false);
  assert.match(row(gf, 'snap strain at assembly (estimate)').detail, /against 1\.2 % allowed for .*\(typical value\)/);
  const pe = (await check(mat('petg'))).sc;
  assert.equal(row(pe, 'snap strain at assembly (estimate)').pass, true);
  assert.match(row(pe, 'snap strain at assembly (estimate)').detail, /against 2 % allowed for PETG \(typical value\)/);
  const al = (await check(mat('al6061'))).sc;
  assert.equal(row(al, 'snap strain at assembly (estimate)').pass, false);
  assert.match(row(al, 'snap strain at assembly (estimate)').detail, /^estimate: .* has no allowable snap strain in the material data/);
});

test('break: snap engagement fails with too small an undercut, and with no snaps at all (spec removed by hand); a hand switch from a sleeve is not a false pass', async () => {
  const good = design(SENSOR, 'snap').project;
  const small = (await check(withSpec(good, (s) => { s.snap.undercut = 0.15; }))).sc;
  assert.equal(row(small, 'snap hooks engage the lid').pass, false);
  assert.match(row(small, 'snap hooks engage the lid').detail, /0\.15 mm of undercut, needs 0\.3/);
  const none = await check(withSpec(good, (s) => { delete s.snap; }));
  assert.equal(row(none.sc, 'snap hooks engage the lid').pass, false);
  assert.match(row(none.sc, 'snap hooks engage the lid').detail, /no snaps were built/);
  assert.equal(none.sc.passed, false);
  const s = design(SENSOR, undefined).project;
  const hand = await check(applyOps(s, [{ op: 'update_feature', id: encOf(s).id, set: { architecture: 'snap' } }], { actor: 'user' }).project);
  assert.equal(hand.sc.passed, false, 'a sleeve switched to snap by hand (no snaps sized, 1.2 mm walls?) does not pass');
  // the top lowered by hand after the design: the hooks no longer fit under the lid; the build warns and the case fails
  const low = await check(withSpec(good, (sp) => { for (const k of Object.keys(sp.stations)) sp.stations[k] = sp.stations[k].map((r) => r.map((v, i) => (i === 4 ? v - 2 : v))); }));
  assert.match(low.warnings.join('|'), /too low for the snap hooks/);
  assert.equal(row(low.sc, 'snap hooks engage the lid').pass, false);
  assert.equal(low.sc.passed, false);
  // the lid emptied by a later cut
  const gone = (await check(applyOps(good, [{ op: 'add_feature', feature: defaultFeature('box', { name: 'cut all', body: 'Cap', op: 'cut', size: ['500', '500', '500'] }) }], { actor: 'user' }).project)).sc;
  // CR-1 (T1, a body never vanishes): the cut that would empty the lid fails its own feature, the lid is kept as it was, and the build does not pass
  assert.equal(gone.passed, false); assert.match(gone.checks.find((c) => c.id === 'features').detail, /"cut all" left nothing of Cap/);
});

// ── the slide checks: fail on broken clearance and on a missing stop
test('slide: the rails and travel rows pass on the good lid; zero or 0.05 mm clearance fails the rails row; no front stop and no detent fail the travel row', async () => {
  const good = design(SENSOR, 'slide').project;
  const g = (await check(good)).sc;
  assert.equal(g.passed, true, failing(g));
  assert.match(row(g, 'slide rails hold the lid with clearance').detail, /^0\.2 mm from the lid to the base \(exact distance, needs 0\.1\); 0 mm³ shared/);
  assert.match(row(g, 'lid slides out and stops').detail, /the front wall stops it/);

  const tight = (await check(withSpec(good, (s) => { s.slide.gap = 0; }))).sc;
  assert.equal(row(tight, 'slide rails hold the lid with clearance').pass, false);
  assert.match(row(tight, 'slide rails hold the lid with clearance').detail, /^0 mm from the lid to the base/);
  const near = (await check(withSpec(good, (s) => { s.slide.gap = 0.05; }))).sc;
  assert.equal(row(near, 'slide rails hold the lid with clearance').pass, false, '0.05 mm is under the 0.1 mm the check asks');

  // break found while writing this test: with the front wall cut down, the lid moved forward met the detent bump and the row passed; the
  // bump is a click, not a stop, so the stop is now measured against the base without it
  const nostop = (await check(withSpec(good, (s) => { s.slide.stop = false; }))).sc;
  assert.equal(row(nostop, 'lid slides out and stops').pass, false);
  assert.match(row(nostop, 'lid slides out and stops').detail, /moved forward it meets nothing: there is no stop/);
  assert.equal(nostop.passed, false);

  // the top raised by hand: the lid no longer keeps the board down (it could lift more than 2 mm)
  const tall = (await check(withSpec(good, (sp) => { for (const k of Object.keys(sp.stations)) sp.stations[k] = sp.stations[k].map((r) => r.map((v, i) => (i === 4 ? v + 3 : v))); }))).sc;
  assert.equal(row(tall, 'board held in the slide box').pass, false);
  assert.match(row(tall, 'board held in the slide box').detail, /lift [\d.]+ mm before a part meets the lid \(at most 2\)/);

  const nodet = (await check(withSpec(good, (s) => { s.slide.detent = false; }))).sc;
  assert.equal(row(nodet, 'lid slides out and stops').pass, false);
  assert.match(row(nodet, 'lid slides out and stops').detail, /no detent holds it shut/);
});

test('break: slide with the top corners rounded past 1 mm or a 1.6 mm wall fails the feature with the reason; a hand switch from a sleeve is not a false pass', async () => {
  const good = design(SENSOR, 'slide').project;
  const round = (await check(withSpec(good, (s) => { for (const k of Object.keys(s.stations)) s.stations[k] = s.stations[k].map((r) => r.map((v, i) => (i === 6 ? 2.6 : v))); }))).sc;
  assert.equal(round.passed, false);
  assert.match(round.checks.find((x) => x.id === 'features').detail, /rails need at most 1 mm/);
  const thin = (await check(applyOps(good, [{ op: 'update_feature', id: encOf(good).id, set: { wall: '1.6' } }], { actor: 'user' }).project)).sc;
  assert.equal(thin.passed, false);
  assert.match(thin.checks.find((x) => x.id === 'features').detail, /need at least 2 mm/);
  const s = design(SENSOR, undefined).project;
  const hand = (await check(applyOps(s, [{ op: 'update_feature', id: encOf(s).id, set: { architecture: 'slide' } }], { actor: 'user' }).project)).sc;
  assert.equal(hand.passed, false);
});

// ── the sleeve and the clamshell are unchanged
test('sleeve and clamshell unchanged: the sleeve has none of the new rows and keeps its rear insertion row; the clamshell rows are its own', async () => {
  const s = (await check(design(SENSOR, undefined).project)).sc;
  assert.equal(s.passed, true, failing(s));
  assert.ok(s.checks.some((c) => /rear insertion path clear/.test(c.label)));
  for (const l of new Set([...SNAP_CHECKS, ...SLIDE_CHECKS, ...CLAMSHELL_CHECKS])) assert.equal(row(s, l), undefined, l);
  const c = (await check(design(SENSOR, 'clamshell').project)).sc;
  assert.equal(c.passed, true, failing(c));
  for (const l of CLAMSHELL_REQUIRED) assert.ok(row(c, l), l);
  for (const l of [...SNAP_CHECKS, ...SLIDE_CHECKS].filter((x) => !CLAMSHELL_CHECKS.includes(x))) assert.equal(row(c, l), undefined, l);
  assert.equal(c.checks[c.checks.length - 1].label, 'solid bodies are valid');
});
