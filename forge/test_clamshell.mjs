// Tests for the clamshell architecture (milestone E3, docs/BUILD_PLAN.md), written from its Done list:
//   "two-part case with screws" by prompt passes the exact scorecard on every benchmark board that has mounting holes; boards without them
//   get edge clamps and the reply says so. New checks: boss wall, screw engagement, lip clearance. A new `architecture` field on the
//   enclosure; the sleeve stays the default.
// Real kernel, no mocks for geometry. Each new check is shown to FAIL on a deliberately broken case and to pass on the good one.
//   node --test test_clamshell.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { makeKernel, runRules, CLAMSHELL_REQUIRED } from './tools/benchmark/run.mjs';
import { syntheticBoards } from './tools/benchmark/boards.mjs';
import { HOLES, BOARDS, boardProject, projectFromParts } from './tools/synth-boards.mjs';
import { applyOps, defaultFeature, emptyProject } from '../packages/core/src/model.js';
import { localPlan } from './src/local-prompt.js';
import { designEnclosure } from '../packages/core/src/assembly-design.js';
import { mountingHoles, sizeClamshell, widenTable } from '../packages/core/src/clamshell-design.js';
import { clamshellPlan, fastenerForHole, CLAM, SCREW_LENGTHS } from '../packages/core/templates/pcb-enclosure/clamshell.js';
import { frameOf, stationsFor } from '../packages/core/templates/pcb-enclosure/generate.js';
import { CLAMSHELL_CHECKS } from '../packages/kernel/src/occt/clamshell-checks.js';
import { assemblyFromMeshes } from '../packages/core/src/assembly.js';
import { boxMesh } from './tools/synth-boards.mjs';

let client;
before(async () => { ({ client } = await makeKernel()); });

const PROMPT = 'two-part case with screws';
const encOf = (P) => P.features.find((f) => f.type === 'enclosure');
const byPrompt = (P, text = PROMPT) => { const lp = localPlan(text, P); return { lp, r: applyOps(P, lp.ops, { actor: 'user' }) }; };
const check = async (P) => { const b = await client.build(P); try { return { sc: await b.check({}), warnings: b.warnings || [] }; } finally { b.dispose(); } };
const row = (sc, label) => sc.checks.find((c) => c.label === label);
const withSpec = (P, fn) => { const f = encOf(P), sp = structuredClone(f.spec); fn(sp); return applyOps(P, [{ op: 'update_feature', id: f.id, set: { spec: sp } }], { actor: 'user' }).project; };

// ── the words (rules reader, no model)
test('rules: "two-part case with screws" asks for the clamshell; other words for it too; "one-piece" goes back to the sleeve; plain "with screws" stays a sleeve', () => {
  const P = boardProject('small sensor board (40 x 24, low parts)');
  const ops = (t) => localPlan(t, P).ops.find((o) => o.op === 'design_enclosure');
  assert.equal(ops(PROMPT).architecture, 'clamshell');
  for (const t of ['a clamshell enclosure', 'split case for this board', 'a case in two halves', 'a 2-part housing', 'top and bottom halves, screwed together']) assert.equal(ops(t).architecture, 'clamshell', t);
  assert.equal(ops('a one-piece case').architecture, 'sleeve');
  assert.equal(ops('a case with screws').architecture, undefined, 'screws alone keep the sleeve (the cap screws)');
  assert.equal(ops('a case with screws').screws, true);
  assert.equal(ops(PROMPT).screws, undefined, 'the clamshell does not touch the sleeve cap screws option');
  assert.match(localPlan(PROMPT, P).say, /two-part clamshell/);
});

test('rules: the reply says edge clamps exactly for the boards without mounting holes, and names the screws otherwise', () => {
  for (const name of Object.keys(BOARDS)) {
    const say = localPlan(PROMPT, boardProject(name)).say;
    if (HOLES[name]) { assert.doesNotMatch(say, /edge clamps/, name); assert.match(say, /pan-head screws up through the base, the board's mounting holes/, name); }
    else { assert.match(say, /no mounting holes, so it gets edge clamps/, name); assert.match(say, /in the end margins hold the halves together/, name); }
  }
});

test('rules: a board whose mounting holes cannot be used is not said to have none; the reply says how many and why', () => {
  const name = 'small sensor board (40 x 24, low parts)', withHoles = (holes) => { const P = boardProject(name); P.assets.a1.holes = holes; return P; };
  const own = boardProject(name).assets.a1.holes, small = own.concat(own).slice(0, 4).map((h, i) => ({ ...h, name: `H${i + 1}`, diameter: 1.5 }));
  const say = localPlan(PROMPT, withHoles(small)).say;
  assert.doesNotMatch(say, /no mounting holes|no usable/);
  assert.match(say, /This board's 4 mounting holes are not used \(H1, H2, H3, H4: too small for an M2 screw \(1\.5 mm, needs 2\.2\)\), so it gets edge clamps/);
  const away = localPlan(PROMPT, withHoles([{ ...own[0], name: 'far', center: [500, 500, 0] }])).say;
  assert.match(away, /one mounting hole is not used \(far: outside the board\)/);
  assert.match(localPlan(PROMPT, withHoles([own[0]])).say, /one screw alone cannot locate the board/);
  const some = localPlan(PROMPT, withHoles([...own, { ...own[0], name: 'tiny', diameter: 1 }])).say;
  assert.doesNotMatch(some, /edge clamps/); assert.match(some, /2 of the board's 3 mounting holes take a screw \(not used: tiny: too small for an M2 screw \(1 mm, needs 2\.2\)\)/);
});

// ── the field and the design op
test('architecture: a new field on the enclosure, sleeve by default; design_enclosure writes it only when asked; a bad value is refused', () => {
  assert.equal(defaultFeature('enclosure').architecture, 'sleeve');
  const P = boardProject('thin board, no tall parts (30 x 18)');
  const s = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  assert.equal(encOf(s).architecture, undefined, 'a sleeve design is the document it was before E3');
  assert.equal(encOf(s).spec.clamshell, undefined);
  const c = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell' }], { actor: 'user' }).project;
  assert.equal(encOf(c).architecture, 'clamshell');
  const again = applyOps(c, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  assert.equal(encOf(again).architecture, 'clamshell', 'a redesign keeps the architecture the enclosure has');
  const back = applyOps(c, [{ op: 'design_enclosure', asset: 'a1', architecture: 'sleeve' }], { actor: 'user' }).project;
  assert.equal(encOf(back).architecture, 'sleeve');
  assert.throws(() => applyOps(P, [{ op: 'design_enclosure', asset: 'a1', architecture: 'tube' }], { actor: 'user' }), /architecture must be one of sleeve, clamshell, snap, slide/); // E4 made snap and slide valid
  assert.throws(() => applyOps(c, [{ op: 'update_feature', id: encOf(c).id, set: { architecture: 'tube' } }], { actor: 'user' }), /architecture must be one of/);
});

test('design_enclosure clamshell: normal size and 1.6 mm walls whatever compact or wall asks, and it says so', () => {
  const P = boardProject('thin board, no tall parts (30 x 18)');
  const r = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell', compact: 2, wall: 1.2 }], { actor: 'user' });
  const f = encOf(r.project);
  assert.equal(+f.wall, 1.6); assert.equal(f.spec.compact.level, 0);
  assert.equal(+f.clearance, 0.2, 'the tighter fit is what it takes'); assert.match(r.log.join('\n'), /clamshell: no thinner walls for it, its lip and screw bosses need 1\.6 mm; a tighter fit round the parts/);
  assert.match(r.log.join('\n'), /wall raised to 1.6 mm/);
});

test('design_enclosure clamshell: holes found and used on a board that has them; edge clamps and longer ends on one that has none; the top raised for the screws', () => {
  const pi = designEnclosure(boardProject('pi zero like (65 x 30, header to 10 mm)'), 'a1', { architecture: 'clamshell' });
  const fp = encOf(pi.project);
  assert.equal(fp.spec.clamshell.holes.length, 4);
  assert.ok(fp.spec.clamshell.holes.every((h) => h.d === 2.75));
  assert.match(pi.log.join('\n'), /screws: 4 M2\.5 x \d+ pan-head screws up through the base, the board's mounting holes/);
  const thinP = boardProject('thin board, no tall parts (30 x 18)');
  const sl = designEnclosure(thinP, 'a1', {}), th = designEnclosure(thinP, 'a1', { architecture: 'clamshell' });
  const fs = encOf(sl.project), ft = encOf(th.project);
  assert.equal(ft.spec.clamshell.holes.length, 0);
  assert.match(th.log.join('\n'), /edge clamps: the board has no mounting holes/);
  const m = 2 * (1.2 * 2) + 1; // M2: 2 boss radii + 1 mm at each end
  assert.ok(Math.abs((fs.spec.xFront - ft.spec.xFront) - m) < 0.02, 'the front grew by the margin');
  assert.ok(Math.abs(ft.spec.xRear - frameOf(sl.project.pcb, { clearance: 0.3, wall: 1.6 }).xRear - m) < 0.02, 'the rear grew by the margin');
  const top = (f) => Math.max(...f.spec.stations.monolith.map((r) => r[4]));
  assert.ok(top(ft) > top(fs) + 1, 'the top of the thin board case was raised for the screw pilots');
  assert.match(th.log.join('\n'), /the top is [\d.]+ mm higher so every screw reaches two diameters into the lid/);
  // the plan the generator will build from the sized spec needs nothing more
  const e = { wall: 1.6, clearance: 0.3, fastener: 'M2', stations: ft.spec.stations, xFront: ft.spec.xFront, xRear: ft.spec.xRear, yBottom: ft.spec.yBottom, clamshell: ft.spec.clamshell };
  const ref = frameOf(th.project.pcb, e), plan = clamshellPlan(th.project.pcb, e, stationsFor(e, ref, 'monolith'), ref);
  assert.deepEqual(plan.need, { dyTop: 0, dyBottom: 0 });
  for (const b of plan.bolts) { assert.ok(b.E >= 2 * b.d - 1e-9, 'two diameters engaged'); assert.ok(SCREW_LENGTHS.includes(b.L)); assert.ok(b.tip <= b.pilotTop - CLAM.tipGap + 1e-9); }
});

// ── mounting holes from the data
test('mounting holes: from the asset (turned with the board) and from an IDF drill table (mounting holes only); too small, outside or sideways holes are not used', () => {
  assert.equal(fastenerForHole(3.2), 'M3'); assert.equal(fastenerForHole(2.75), 'M2.5'); assert.equal(fastenerForHole(2.2), 'M2'); assert.equal(fastenerForHole(1.0), null);
  const P0 = boardProject('pi zero like (65 x 30, header to 10 mm)');
  const P = designEnclosure(P0, 'a1', {}).project; // oriented and tagged
  const h = mountingHoles(P, 'a1');
  assert.equal(h.holes.length, 4);
  assert.deepEqual(h.holes.map((x) => Math.abs(x.x)).sort(), [29.5, 29.5, 29.5, 29.5]);
  assert.deepEqual(h.holes.map((x) => Math.abs(x.z)).sort(), [11.5, 11.5, 11.5, 11.5]);
  // a hole that does not go through the board as it lies (axis along x) and one outside the board are reported, not used
  const Q = structuredClone(P); Q.assets.a1.holes.push({ name: 'side', center: [0, 0, 0.8], axis: [1, 0, 0], diameter: 2.5 }, { name: 'off', center: [90, 0, 0.8], axis: [0, 0, 1], diameter: 2.5 });
  const hq = mountingHoles(Q, 'a1');
  assert.equal(hq.holes.length, 4); assert.equal(hq.skipped.length, 2);
  assert.match(hq.skipped.join('|'), /side: not square to the board/); assert.match(hq.skipped.join('|'), /off: outside the board/);
  // IDF: the drill table on the board plane; only MTG holes that are not panel holes count
  const { asset } = assemblyFromMeshes([boxMesh([-20, 20, 0, 1.6, -10, 10], 'BOARD')], null, 'idf');
  asset.orient = [1, 0, 0, 0, 1, 0, 0, 0, 1]; asset.parts[0].tag = 'board';
  const I = emptyProject(); I.assets.b = asset;
  I.pcb.board = { holes: [{ diameter: 3.2, center: [-16, 6], mounting: true, panel: false, refdes: 'MH1' }, { diameter: 3.2, center: [16, -6], mounting: true, panel: false, refdes: 'MH2' }, { diameter: 0.8, center: [0, 0], mounting: false, panel: false, refdes: 'VIA' }, { diameter: 3.2, center: [0, 5], mounting: true, panel: true, refdes: 'PANEL' }] };
  const hi = mountingHoles(I, 'b');
  assert.deepEqual(hi.holes, [{ x: -16, z: 6, d: 3.2, name: 'MH1' }, { x: 16, z: -6, d: 3.2, name: 'MH2' }]);
});

test('plan: a hole under a part is not used (no room for a boss); one usable hole is not enough, so the board gets edge clamps', () => {
  const P = designEnclosure(boardProject('small sensor board (40 x 24, low parts)'), 'a1', { architecture: 'clamshell' }).project;
  const f = encOf(P), e = { wall: 1.6, clearance: 0.3, fastener: 'M2', stations: f.spec.stations, xFront: f.spec.xFront, xRear: f.spec.xRear, yBottom: f.spec.yBottom };
  const ref = frameOf(P.pcb, e), st = stationsFor(e, ref, 'monolith');
  const nut = P.pcb.components.find((c) => c.name === 'NUT_1'), cx = (nut.box[0] + nut.box[1]) / 2, cz = (nut.box[4] + nut.box[5]) / 2;
  const holes = [...f.spec.clamshell.holes, { x: cx, z: cz, d: 2.2, name: 'under' }, { x: 0, z: 0, d: 1.5, name: 'tiny' }];
  const plan = clamshellPlan(P.pcb, { ...e, clamshell: { holes } }, st, ref);
  assert.equal(plan.mode, 'holes'); assert.equal(plan.bolts.length, 2);
  assert.match(plan.notes.join('|'), /under is covered by NUT_1/); assert.match(plan.notes.join('|'), /tiny \(1.5 mm\) is too small/);
  const one = clamshellPlan(P.pcb, { ...e, clamshell: { holes: holes.slice(0, 1) } }, st, ref);
  assert.equal(one.mode, 'clamps'); assert.match(one.notes.join('|'), /only one usable mounting hole/);
});

test('plan: a boss that would break out of the case (a hole hard against the outer wall) is not used, and the note says why', () => {
  const P = designEnclosure(boardProject('small sensor board (40 x 24, low parts)'), 'a1', { architecture: 'clamshell' }).project;
  const f = encOf(P), e = { wall: 1.6, clearance: 0.3, fastener: 'M2', stations: f.spec.stations, xFront: f.spec.xFront, xRear: f.spec.xRear, yBottom: f.spec.yBottom };
  const ref = frameOf(P.pcb, e), st = stationsFor(e, ref, 'monolith');
  const holes = f.spec.clamshell.holes;
  assert.equal(clamshellPlan(P.pcb, { ...e, clamshell: { holes } }, st, ref).bolts.length, 2);
  // the same holes in a case narrowed by 5 mm a side: the rings round the pilots (z ±9, 2.1 mm) would stand outside it (half-width 10.1)
  const narrow = st.map((s) => ({ ...s, hb: s.hb - 5, ht: s.ht - 5 }));
  const plan = clamshellPlan(P.pcb, { ...e, clamshell: { holes } }, narrow, ref);
  assert.equal(plan.mode, 'clamps');
  assert.match(plan.notes.join('|'), /too close to the case's outer wall for a screw boss/);
});

// ── the Done list on the real kernel: every benchmark board, by prompt
test('E3 done: "two-part case with screws" passes the exact scorecard on every benchmark board with mounting holes; the others get edge clamps and say so', async () => {
  const seen = { holes: 0, clamps: 0 };
  for (const b of syntheticBoards()) {
    const { lp, r } = byPrompt(b.build());
    const P = r.project, f = encOf(P);
    assert.equal(f.architecture, 'clamshell', b.id);
    const { sc } = await check(P);
    for (const label of CLAMSHELL_CHECKS) assert.ok(row(sc, label), `${b.id}: the "${label}" row ran`);
    assert.equal(sc.checks[sc.checks.length - 1].label, 'solid bodies are valid', 'the validity row is still the last');
    assert.ok(!sc.checks.some((c) => /rear insertion path/.test(c.label)), 'a clamshell has no rear insertion path');
    const failed = sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`);
    if (b.holes) {
      seen.holes++;
      assert.deepEqual(failed, [], `${b.id} (mounting holes) must pass the exact scorecard`);
      assert.equal(sc.passed, true);
      assert.match(row(sc, 'board held in the clamshell').detail, new RegExp(`${b.holes} of ${b.holes} screws clamp the board`), b.id);
      assert.doesNotMatch(lp.say, /edge clamps/);
    } else {
      seen.clamps++;
      assert.match(lp.say, /edge clamps/, `${b.id}: the reply says edge clamps`);
      assert.match(r.log.join('\n'), /edge clamps: the board has no mounting holes/, b.id);
      assert.match(row(sc, 'board held in the clamshell').detail, /no mounting holes: edge clamps at the corners/, b.id);
      assert.deepEqual(failed, [], `${b.id} (edge clamps) passes too`);
    }
    // the two bodies keep their names: the base is Shell, the lid is Cap; the top vents cut the lid
    const vents = P.features.find((x) => x.name === 'Vents' && x.auto);
    if (vents) assert.equal(vents.body, f.capBody || 'Cap');
  }
  assert.equal(seen.holes, Object.keys(HOLES).length); assert.ok(seen.clamps >= 2, 'the set has boards without holes too');
});

test('benchmark: --architecture clamshell runs the rules reader with the clamshell and requires its rows; the default run is the sleeve', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S02');
  const rc = await runRules(b, { client, architecture: 'clamshell' });
  assert.equal(rc.pass, true, rc.why.join(' | ')); assert.equal(rc.holding, 'mounting holes');
  const rs = await runRules(b, { client });
  assert.equal(rs.pass, true); assert.equal(rs.holding, undefined);
  // a run that asks for the clamshell but gets a sleeve fails on the missing rows (no silent pass)
  const sleeveClient = { build: (P, o) => client.build(applyOps(P, [{ op: 'update_feature', id: encOf(P).id, set: { architecture: 'sleeve' } }], { actor: 'user' }).project, o) };
  const rf = await runRules(b, { client: sleeveClient, architecture: 'clamshell' });
  assert.equal(rf.pass, false);
  for (const c of CLAMSHELL_REQUIRED) assert.match(rf.why.join('|'), new RegExp(`"${c}" did not run`));
});

// ── each new check fails on a deliberately broken case and passes on the good one
test('break: thin boss, too-short screw, zero lip clearance, too-low top, a vent through a boss, an emptied lid: each fails its check', async () => {
  const good = applyOps(boardProject('small sensor board (40 x 24, low parts)'), [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell' }], { actor: 'user' }).project;
  const g = (await check(good)).sc;
  for (const label of CLAMSHELL_CHECKS) assert.equal(row(g, label).pass, true, `good: ${label}: ${row(g, label).detail}`);

  const thin = (await check(withSpec(good, (s) => { s.clamshell.bossR = 1.3; }))).sc; // a boss 1.3 mm in radius round a 0.8 mm pilot
  assert.equal(row(thin, 'boss wall around every screw pilot').pass, false); assert.match(row(thin, 'boss wall around every screw pilot').detail, /% of the 1.2 mm ring is material/);

  const short = (await check(withSpec(good, (s) => { s.clamshell.screwL = 4; }))).sc;
  assert.equal(row(short, 'screw engagement').pass, false); assert.match(row(short, 'screw engagement').detail, /M2 x 4 .* mm engaged, needs 4/);

  const zero = (await check(withSpec(good, (s) => { s.clamshell.lipGap = 0; }))).sc;
  assert.equal(row(zero, 'lip clearance between the halves').pass, false); assert.match(row(zero, 'lip clearance between the halves').detail, /0 mm from the lid/);
  const g05 = (await check(withSpec(good, (s) => { s.clamshell.lipGap = 0.05; }))).sc;
  assert.equal(row(g05, 'lip clearance between the halves').pass, false, 'a 0.05 mm gap is under the 0.1 mm the check asks');

  const low = await check(withSpec(good, (s) => { s.stations.monolith = s.stations.monolith.map((r) => r.map((v, i) => (i === 4 ? v - 2.5 : v))); }));
  assert.equal(row(low.sc, 'screw engagement').pass, false); assert.match(row(low.sc, 'screw engagement').detail, /pilot is closed before the tip/);
  assert.match(low.warnings.join('|'), /too low for the screws/);

  const vents = good.features.find((x) => x.name === 'Vents'), h = encOf(good).spec.clamshell.holes[0];
  const onBoss = (await check(applyOps(good, [{ op: 'update_feature', id: vents.id, set: { pos: [String(h.x), vents.pos[1], String(h.z)], patN: '1' } }], { actor: 'user' }).project)).sc;
  assert.equal(row(onBoss, 'boss wall around every screw pilot').pass, false, 'the checks measure the printed lid, after the vents');

  const gone = (await check(applyOps(good, [{ op: 'add_feature', feature: defaultFeature('box', { name: 'cut all', body: 'Cap', op: 'cut', size: ['500', '500', '500'] }) }], { actor: 'user' }).project)).sc;
  // CR-1 (T1, a body never vanishes): the cut that would empty the lid fails its own feature, the lid is kept as it was, and the build does not pass
  assert.equal(gone.passed, false); assert.match(gone.checks.find((c) => c.id === 'features').detail, /"cut all" left nothing of Cap/);
  assert.equal(gone.passed, false);
});

test('break: M3 holes 1 mm from the board corners: the groove in the lid stops at the bosses, so every boss keeps its full wall and the case passes', async () => {
  const P = applyOps(projectFromParts(BOARDS['small sensor board (40 x 24, low parts)'], 'corner holes', 'a1', [[-19, -11, 3.2], [19, 11, 3.2]]), [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell' }], { actor: 'user' }).project;
  const { sc } = await check(P);
  assert.equal(sc.passed, true, sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`).join('; '));
  assert.match(row(sc, CLAMSHELL_CHECKS[0]).detail, /2 bosses/);
});

test('break: switching a sleeve to clamshell by hand (not sized for the screws) is not a false pass; a 1.2 mm wall fails the feature with the reason', async () => {
  const s = applyOps(boardProject('small sensor board (40 x 24, low parts)'), [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  const hand = applyOps(s, [{ op: 'update_feature', id: encOf(s).id, set: { architecture: 'clamshell' } }], { actor: 'user' }).project;
  const r = await check(hand);
  assert.equal(r.sc.passed, false);
  assert.match(r.warnings.join('|'), /run design_enclosure with architecture clamshell to size it/);
  const c = applyOps(boardProject('small sensor board (40 x 24, low parts)'), [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell' }], { actor: 'user' }).project;
  const w = (await check(applyOps(c, [{ op: 'update_feature', id: encOf(c).id, set: { wall: '1.2' } }], { actor: 'user' }).project)).sc;
  assert.equal(w.passed, false);
  assert.match(w.checks.find((x) => x.id === 'features').detail, /the lip and groove need at least 1.6 mm/);
});

test('the sleeve is unchanged: no clamshell rows, its rear insertion row is there, the holes on the asset change nothing', async () => {
  const P = boardProject('small sensor board (40 x 24, low parts)');
  const withHoles = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  const parts = BOARDS['small sensor board (40 x 24, low parts)'];
  const noHoles = applyOps(projectFromParts(parts, 'small sensor board (40 x 24, low parts)'), [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  const a = (await check(withHoles)).sc, b = (await check(noHoles)).sc;
  assert.equal(a.passed, true);
  assert.ok(a.checks.some((c) => /rear insertion path clear/.test(c.label)));
  for (const label of CLAMSHELL_CHECKS) assert.equal(row(a, label), undefined);
  assert.deepEqual(a.checks.map((c) => [c.id, c.label, c.pass, c.detail]), b.checks.map((c) => [c.id, c.label, c.pass, c.detail]));
  assert.deepEqual(a.metrics, b.metrics);
});

// ── CC-4b (owner decision 2026-12-18): an opening through an end wall that takes an end's case screws widens the case by the minimum
// that lets them fit; a board whose screws already fit keeps its size exactly. Not an S09 special case: the rule is tried on the front,
// the rear and both, and on a board with two rear openings.
const THIN = BOARDS['thin board, no tall parts (30 x 18)'];
// S09 as the earlier CC-4 run saw it: the pad reaches past the rear edge, so its opening runs out through the rear face (z -6.3 to +6.3)
const S09_REAR = THIN.map(([n, b]) => (n === 'PAD' ? [n, [11, 15.5, ...b.slice(2)]] : [n, b]));
const REAR_USB = BOARDS['connectors on the rear edge (60 x 28)']; // S07 without its mounting holes: two USB openings through the rear
const BOTH_ENDS = [['BOARD', [-15, 15, -9, 9, 0, 1.6]], ['USB_F', [-15.5, -10, -6, 6, 1.6, 4.6]], ['USB_R', [10, 15.5, -6, 6, 1.6, 4.6]]];
const planOf = (P, stations) => {
  const f = encOf(P), e = { wall: +f.wall, clearance: +f.clearance, fastener: f.fastener || 'M2', stations: stations || f.spec.stations, xFront: f.spec.xFront, xRear: f.spec.xRear, yBottom: f.spec.yBottom, clamshell: f.spec.clamshell };
  const ref = frameOf(P.pcb, e); return clamshellPlan(P.pcb, e, stationsFor(e, ref, f.style || 'monolith'), ref);
};
const by = (stations, d) => Object.fromEntries(Object.entries(stations).map(([k, t]) => [k, widenTable(t, d)]));
const halfOf = (P) => Math.max(...encOf(P).spec.stations.monolith.map((r) => Math.max(r[1], r[2])));

test('CC-4b: a board whose case screws fit keeps its size exactly (S09 on main: 4 case screws, rear ones too, no widening)', async () => {
  const s09 = syntheticBoards().find((b) => b.id === 'S09');
  const { lp, r } = byPrompt(s09.build());
  const f = encOf(r.project), plan = planOf(r.project);
  assert.equal(f.spec.clamshell.widen, undefined);
  assert.deepEqual(plan.blocked, []);
  assert.deepEqual(plan.bolts.map((b) => b.name), ['front 1', 'front 2', 'rear 1', 'rear 2']);
  assert.doesNotMatch(r.log.join('|'), /mm wider/); assert.doesNotMatch(lp.say, /mm wider/);
  const { sc, warnings } = await check(r.project);
  assert.deepEqual(sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => c.label), []);
  assert.deepEqual(sc.metrics.envelope_mm, [45.4, 11.3, 24.2], 'S09 is the size it was before CC-4b');
  assert.doesNotMatch(warnings.join('|'), /mm wider|lip alone/);
  // a board with a rear opening that leaves room for the screws is not widened either
  const roomy = byPrompt(projectFromParts([['BOARD', [-15, 15, -9, 9, 0, 1.6]], ['USB', [10, 16, -4, 4, 1.6, 4.6]]], 'narrow rear USB')).r.project;
  assert.equal(encOf(roomy).spec.clamshell.widen, undefined); assert.equal(planOf(roomy).bolts.length, 4);
});

test('CC-4b: S09 with its rear opening through the rear face gets rear case screws, the case wider by the reported minimum, and passes every row', async () => {
  const { lp, r } = byPrompt(projectFromParts(S09_REAR, 'thin board, pad over the rear edge'));
  const P = r.project, f = encOf(P), wd = f.spec.clamshell.widen, plan = planOf(P);
  assert.deepEqual(wd, { mm: 3.8, side: 1.9, ends: ['rear'], by: ['PAD'] });
  assert.ok(P.pcb.cutouts.some((c) => c.name === 'port: PAD' && c.cap && c.box[1] > f.spec.xRear), 'the opening runs out through the rear');
  assert.deepEqual(plan.blocked, []);
  const rear = plan.bolts.filter((b) => /^rear/.test(b.name));
  assert.equal(rear.length, 2); assert.equal(plan.bolts.length, 4);
  assert.deepEqual(rear.map((b) => Math.abs(b.z)), [9, 9], 'beside the opening (|z| 6.3 + boss 2.4 + 0.3)');
  // the minimum: the same case 1.9 mm narrower a side is blocked at the rear (only the front screws), 0.1 mm less widening still is
  const narrow = by(f.spec.stations, -1.9);
  const p0 = planOf(P, narrow); assert.deepEqual(p0.blocked.map((b) => [b.end, b.through, b.by]), [['rear', true, ['PAD']]]); assert.equal(p0.bolts.length, 2);
  assert.equal(planOf(P, by(narrow, 1.8)).blocked.length, 1); assert.equal(planOf(P, by(narrow, 1.9)).blocked.length, 0);
  // the log, the warnings and the reply say so
  const line = 'the case is 3.8 mm wider (1.9 mm each side) so the rear case screws fit beside the PAD opening';
  assert.ok(r.log.some((l) => l.endsWith('clamshell: ' + line)), r.log.join('|')); assert.match(lp.say, /The case is 3\.8 mm wider \(1\.9 mm each side\) so the rear case screws fit beside the PAD opening/);
  assert.doesNotMatch(lp.say + r.log.join('|'), /lip alone/);
  const { sc, warnings } = await check(P);
  assert.ok(warnings.some((w) => w.includes(line)), warnings.join('|'));
  assert.deepEqual(sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`), []); assert.equal(sc.passed, true);
  for (const label of CLAMSHELL_CHECKS) assert.ok(row(sc, label), label);
  assert.match(row(sc, 'screw engagement').detail, /^4 screws/); assert.match(row(sc, 'screw engagement').detail, /case screw rear 1 .*case screw rear 2/);
  assert.ok(Math.abs(sc.metrics.envelope_mm[2] - 2 * (halfOf(P) - 1.9) - 3.8) < 0.05, 'the built case is 3.8 mm wider than the unwidened section');
  assert.match(row(sc, 'fits A1 mini build volume (180³)').detail, /45\.4 × 11\.3 × 28 mm/, 'bed fit is measured on the wider case');
});

test('CC-4b: the rule is general: two rear openings, openings through both ends; a side opening still reaches through the moved wall', () => {
  const two = byPrompt(projectFromParts(REAR_USB, 'rear USB, no holes')).r;
  assert.deepEqual(encOf(two.project).spec.clamshell.widen, { mm: 2, side: 1, ends: ['rear'], by: ['USB_REAR_1', 'USB_REAR_2'] });
  assert.equal(planOf(two.project).bolts.length, 4);
  assert.match(two.log.join('|'), /the case is 2 mm wider \(1 mm each side\) so the rear case screws fit beside the USB_REAR_1 and USB_REAR_2 openings/);
  const both = byPrompt(projectFromParts(BOTH_ENDS, 'USB through both ends')).r;
  assert.deepEqual(encOf(both.project).spec.clamshell.widen, { mm: 3.8, side: 1.9, ends: ['front', 'rear'], by: ['USB_F', 'USB_R'] });
  assert.equal(planOf(both.project).bolts.length, 4);
  assert.match(both.log.join('|'), /so the front and rear case screws fit beside the USB_F and USB_R openings/);
  // sizeClamshell on a sleeve design with a hand-made opening through the +z side wall: it grows with the wall, an inner one does not
  const s = designEnclosure(projectFromParts(S09_REAR, 'pad over the rear edge'), 'a1', {}).project, f = encOf(s);
  const spec = structuredClone(f.spec), pcb = structuredClone(s.pcb);
  pcb.cutouts.push({ name: 'side slot', shape: 'box', box: [-3, 3, 0, 1, 5, 20] }, { name: 'inside', shape: 'box', box: [-3, 3, 0, 1, -2, 2] });
  const out = sizeClamshell(s, 'a1', spec, pcb, { wall: 1.6, clearance: 0.3 });
  assert.equal(spec.clamshell.widen.side, 1.9); assert.equal(out.plan.bolts.length, 4);
  assert.deepEqual(pcb.cutouts.find((c) => c.name === 'side slot').box, [-3, 3, 0, 1, 5, 21.9]);
  assert.deepEqual(pcb.cutouts.find((c) => c.name === 'inside').box, [-3, 3, 0, 1, -2, 2]);
});
