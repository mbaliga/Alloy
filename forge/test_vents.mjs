// Vents are measured from the document, not remembered (src/vents.js): the openings the cut features make through the shell wall, their
// area and height, the sync of the list the heat estimate reads, and the effect on the temperature. Headless; the OCCT build is real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, defaultFeature } from '../packages/core/src/model.js';
import { ventsFromFeatures, syncVents, ventsAreManual, TE_ID } from '../packages/core/src/vents.js';
import { starterEnclosure, inputOf } from './tools/analysis-fixture.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));
const K = 273.15;
const slotNamed = (P, n) => P.features.find((f) => f.type === 'slot' && f.name === n);
const edit = (P, name, patch) => { const Q = clone(P); Object.assign(slotNamed(Q, name), patch); return Q; };

test('the starter enclosure: two rows of six slots, measured as 2 x 230 mm2 at the heights of the top and bottom walls; the stored list is that measurement, flagged auto', () => {
  const P = starterEnclosure(), m = ventsFromFeatures(P);
  assert.equal(m.vents.length, 2); assert.equal(m.count, 12); assert.equal(m.min_width_mm, 2.4);
  const [low, high] = m.vents;
  assert.ok(Math.abs(low.area_mm2 - 230.2) < 0.5 && Math.abs(high.area_mm2 - 230.2) < 0.5, `${low.area_mm2} ${high.area_mm2}`);
  assert.ok(high.z_mm > low.z_mm + 10, 'exhaust above intake along the gravity axis (y)');
  assert.ok(low.z_mm > m.shell.lo[1] && low.z_mm < m.shell.lo[1] + 2 && high.z_mm < m.shell.hi[1] && high.z_mm > m.shell.hi[1] - 2, 'each row sits in its wall');
  const stored = P.ext[TE_ID];
  assert.equal(stored.vents_source, 'auto'); assert.deepEqual(stored.vents.map((v) => [v.area_mm2, v.z_mm]), m.vents.map((v) => [v.area_mm2, v.z_mm]));
});

test('editing the vent features changes the measurement and the stored list follows: suppress a row, widen the slots, remove them all', () => {
  const P = starterEnclosure(), base = ventsFromFeatures(P).total_mm2;
  const half = clone(P); slotNamed(half, 'Vents low').suppressed = true;
  assert.ok(Math.abs(ventsFromFeatures(half).total_mm2 - base / 2) < 1);
  syncVents(half); assert.equal(half.ext[TE_ID].vents.length, 1);
  const wide = edit(P, 'Vents', { width: '4.8' }); const wideM = ventsFromFeatures(wide);
  assert.ok(wideM.total_mm2 > base * 0.7 && wideM.vents[1].area_mm2 > 1.5 * ventsFromFeatures(P).vents[1].area_mm2, `a wider slot opens more: ${wideM.total_mm2}`);
  assert.equal(wideM.min_width_mm, 2.4, 'the narrowest opening is the unchanged row');
  syncVents(wide); assert.ok(wide.ext[TE_ID].vents[1].area_mm2 > 300);
  const none = clone(P); none.features = none.features.filter((f) => f.type !== 'slot');
  const r = syncVents(none); assert.equal(r.changed, true); assert.equal(none.ext && none.ext[TE_ID] && none.ext[TE_ID].vents, undefined, 'no vent features, no vents stored');
  // nothing changed means no change reported (a commit must not churn the document)
  assert.equal(syncVents(clone(P)).changed, false);
});

test('a list a person entered by hand is never overwritten; one the design made is replaced', () => {
  const P = starterEnclosure(); P.ext[TE_ID] = { vents: [{ area_mm2: 99, z_mm: 3, note: 'my own estimate' }], vents_source: 'manual' };
  const r = syncVents(P); assert.equal(r.mode, 'manual'); assert.equal(r.changed, false); assert.equal(P.ext[TE_ID].vents[0].area_mm2, 99);
  const old = starterEnclosure(); old.ext[TE_ID] = { vents: [{ area_mm2: 99, z_mm: 3, note: 'a note from the old tool' }] }; // an older document without the flag
  assert.equal(ventsAreManual(old.ext[TE_ID]), true); assert.equal(syncVents(old).mode, 'manual');
  const hand = starterEnclosure(); hand.ext[TE_ID] = { vents: [{ area_mm2: 99, z_mm: 3, note: 'intake row under the board', by: 'hand' }] }; // what the set-vents tool writes: marked, whatever its note says
  assert.equal(ventsAreManual(hand.ext[TE_ID]), true); assert.equal(syncVents(hand).changed, false);
  const gen = starterEnclosure(); gen.ext[TE_ID] = { vents: [{ area_mm2: 1, z_mm: 1, note: 'intake row under the board' }, { area_mm2: 1, z_mm: 2, note: 'exhaust row over the board' }] };
  assert.equal(ventsAreManual(gen.ext[TE_ID]), false); assert.equal(syncVents(gen).changed, true); assert.ok(gen.ext[TE_ID].vents[0].area_mm2 > 100);
});

test('other openings count when they go through the shell wall: a drilled hole, a slot on a side wall (height from the cut), a vent box; interior cuts, other bodies and tilted cuts do not', () => {
  const P = starterEnclosure(), m0 = ventsFromFeatures(P), sh = m0.shell, wall = 1.2, cx = (sh.lo[0] + sh.hi[0]) / 2;
  const addF = (Q, type, over) => { const f = defaultFeature(type, { body: 'Shell', op: 'cut', ...over }); Q.features.push(f); return f; };
  // a 5 mm hole through the top wall, drilled downward from above
  const H = clone(P); addF(H, 'hole', { name: 'Fan hole', d: '5', depth: '0', dir: '-y', pos: [String(cx), String(sh.hi[1] + 2), '0'] });
  const hm = ventsFromFeatures(H); const hole = hm.vents.find((v) => v.feature === 'Fan hole');
  assert.ok(hole, 'the hole is a vent'); assert.ok(Math.abs(hole.area_mm2 - Math.PI * 6.25) < 0.5, `pi d^2/4: ${hole.area_mm2}`); assert.equal(hole.width_mm, 5);
  assert.ok(hm.vents.some((v) => v.feature === 'Fan hole' && v.face === '-y'), 'drilled with no depth it goes on through the bottom wall too');
  // a vertical slot through the +z side wall: long along y; its height is the middle of the part of it that lies in the shell
  const S = clone(P); addF(S, 'slot', { name: 'Side slot', length: '8', width: '3', h: '6', anchor: 'center', rot: ['0', '0', '90'], pos: [String(cx), '4', String(sh.hi[2] - wall / 2)] });
  const sm = ventsFromFeatures(S), side = sm.vents.find((v) => v.feature === 'Side slot');
  assert.ok(side, JSON.stringify(sm.skipped)); assert.equal(side.face, '+z'); assert.ok(side.area_mm2 > 15 && side.area_mm2 < 26, `${side.area_mm2}`); assert.ok(Math.abs(side.z_mm - 4) < 0.6, `at the height of the cut: ${side.z_mm}`);
  // a box named as a vent counts, a box that is a window (no such name) does not
  const B = clone(P); addF(B, 'box', { name: 'Vent grille', size: ['10', '6', '6'], pos: [String(cx), String(sh.hi[1]), '0'], anchor: 'center' }); addF(B, 'box', { name: 'Display window', size: ['10', '6', '6'], pos: [String(cx), String(sh.lo[1]), '0'], anchor: 'center' });
  const bm = ventsFromFeatures(B); assert.ok(bm.vents.some((v) => v.feature === 'Vent grille') && !bm.vents.some((v) => v.feature === 'Display window'));
  // inside the cavity, in the cap, tilted, suppressed: none of these is a vent
  const N = clone(P);
  addF(N, 'slot', { name: 'Inside', length: '8', width: '3', h: '2', anchor: 'center', rot: ['-90', '90', '0'], pos: [String(cx), String((sh.lo[1] + sh.hi[1]) / 2), '0'] });
  addF(N, 'slot', { name: 'Cap vent', body: 'Cap', length: '8', width: '3', h: '6', anchor: 'center', rot: ['-90', '90', '0'], pos: [String(cx), String(sh.hi[1] - wall / 2), '0'] });
  addF(N, 'slot', { name: 'Tilted', length: '8', width: '3', h: '6', anchor: 'center', rot: ['-60', '90', '0'], pos: [String(cx), String(sh.hi[1] - wall / 2), '5'] });
  const sup = addF(N, 'slot', { name: 'Off', length: '8', width: '3', h: '6', anchor: 'center', rot: ['-90', '90', '0'], pos: [String(cx), String(sh.hi[1] - wall / 2), '-6'] }); sup.suppressed = true;
  const nm = ventsFromFeatures(N); assert.equal(nm.total_mm2, m0.total_mm2, 'none of them opens the shell'); assert.ok(nm.skipped.some((s) => /Tilted/.test(s)), 'the tilted one is reported, not silently dropped');
});

test('the shell box from the enclosure spec is the real built shell (real OCCT build, 0.3 mm)', async () => {
  const P = starterEnclosure(), { build } = await inputOf(P);
  const spec = ventsFromFeatures(P, null).shell, body = build.bodies.find((b) => b.name === 'Shell');
  for (let k = 0; k < 3; k++) { assert.ok(Math.abs(spec.lo[k] - body.bbox.min[k]) < 0.3, `lo ${k}: ${spec.lo[k]} vs ${body.bbox.min[k]}`); assert.ok(Math.abs(spec.hi[k] - body.bbox.max[k]) < 0.3, `hi ${k}: ${spec.hi[k]} vs ${body.bbox.max[k]}`); }
  // a shell with no enclosure feature (made by hand) is read from its build
  const hand = { features: [{ id: 'a', type: 'box', body: 'Shell', op: 'add', size: ['40', '20', '30'], anchor: 'center', pos: ['0', '0', '0'], name: 'blk' }, defaultFeature('slot', { name: 'Vent', body: 'Shell', op: 'cut', length: '10', width: '2', h: '8', anchor: 'center', rot: ['-90', '90', '0'], pos: ['0', '9', '0'] })], params: [], analysis: { conditions: { ambient: { gravity: '-y' } } } };
  const fake = { bodies: [{ name: 'Shell', bbox: { min: [-20, -10, -15], max: [20, 10, 15] } }] };
  assert.equal(ventsFromFeatures(hand, null).vents.length, 0, 'without an enclosure or a build the shell is not known'); assert.equal(ventsFromFeatures(hand, fake).vents.length, 1);
});

test('the temperature follows the vents: sealed is hotter, wider vents are cooler, and the vent area installed is the measured one', async () => {
  const core = {}; new Function('__core', fs.readFileSync('examples/ext/thermal-estimate/main.js', 'utf8'))(core);
  const P = starterEnclosure(), { input } = await inputOf(P);
  const run = (Q) => { const q = clone(Q); syncVents(q); const stored = (q.ext[TE_ID] && q.ext[TE_ID].vents) || []; const r = core.thermalModel(input, { vents: stored }); return { board: r.board - K, area: stored.reduce((t, v) => t + v.area_mm2, 0), vdot: r.Vdot }; };
  const base = run(P);
  const sealed = clone(P); sealed.features = sealed.features.filter((f) => f.type !== 'slot'); const s = run(sealed);
  const wide = run(edit(edit(P, 'Vents', { width: '5', patN: '6' }), 'Vents low', { width: '5' }));
  assert.ok(s.area === 0 && base.area > 400 && wide.area > base.area, `areas ${s.area} ${base.area} ${wide.area}`);
  assert.ok(s.board > base.board + 2, `removing every vent raises the board clearly: ${base.board.toFixed(1)} -> ${s.board.toFixed(1)} C`);
  assert.ok(wide.board < base.board - 0.3 && wide.vdot > base.vdot, `wider vents cool it: ${base.board.toFixed(1)} -> ${wide.board.toFixed(1)} C`);
});

test('every way a cut can open the wall is measured or listed: slot and rect holes, a cylinder, a grid; a turned hole keeps its area; nothing is left out in silence', async () => {
  const P = starterEnclosure(), base = ventsFromFeatures(P), sh = base.shell, wall = String(sh.hi[1] + 2), cx = (sh.lo[0] + sh.hi[0]) / 2;
  const one = (type, o) => { const Q = clone(P); Q.features.push(defaultFeature(type, { body: 'Shell', op: 'cut', name: 'New', pos: [String(cx), wall, '0'], ...o })); const m = ventsFromFeatures(Q), v = m.vents.filter((x) => x.feature === 'New' && x.face === '+y'); return { m, Q, area: v.reduce((a, x) => a + x.area_mm2, 0), n: v.reduce((a, x) => a + x.n, 0), w: v[0] && v[0].width_mm, skip: m.skipped.filter((s) => /^New:/.test(s)) }; };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.15, `${a} against ${b}`);
  let r = one('rect_hole', { w: '6', h: '3', depth: '5', dir: '-y' }); near(r.area, 18); assert.equal(r.w, 3); assert.equal(r.skip.length, 0);
  near(one('rect_hole', { w: '6', h: '3', rr: '1', depth: '5', dir: '-y' }).area, 18 - (4 - Math.PI)); near(one('rect_hole', { w: '6', h: '3', depth: '5', dir: '-y', spin: '30' }).area, 18);
  near(one('slot_hole', { length: '10', width: '3', depth: '5', dir: '-y' }).area, 21 + Math.PI * 2.25); near(one('slot_hole', { length: '10', width: '3', depth: '5', dir: '-y', spin: '90' }).area, 21 + Math.PI * 2.25);
  near(one('cylinder', { d: '4', h: '7', anchor: 'center', rot: ['90', '0', '0'] }).area, Math.PI * 4);
  r = one('cylinder', { d: '4', h: '6', anchor: 'center', rot: ['90', '0', '0'] }); assert.equal(r.area, 0, 'a cut that leaves a skin of 0.2 mm is no opening'); assert.match(r.skip[0], /does not go through/);
  const g = { pat: 'grid', patN: '4', patD: ['3', '0', '0'], patN2: '3', patD2: ['0', '0', '3'], pos: [String(cx - 4.5), wall, '-3'] };
  r = one('hole', { d: '2', depth: '5', dir: '-y', ...g }); assert.equal(r.n, 12); near(r.area, 12 * Math.PI); near(one('slot', { length: '2.5', width: '2', h: '8', rot: ['90', '0', '0'], ...g }).area, 12 * (1 + Math.PI));
  for (const [t, o, re] of [['sphere', { d: '8' }, /a sphere, its opening is not measured/], ['cylinder', { d: '4', d2: '2', h: '6', rot: ['90', '0', '0'] }, /a cone/], ['box', { size: ['4', '9', '4'] }, /window or a port/], ['hole', { d: '2', depth: '1', dir: '+y' }, /does not go through an outer wall/], ['extrude', { profile: 'S' }, /extruded sketch/]]) { r = one(t, o); assert.equal(r.skip.length, 1, t); assert.match(r.skip[0], re); }
  // the list travels to the heat result
  r = one('sphere', { d: '8' }); syncVents(r.Q); assert.deepEqual(r.Q.ext[TE_ID].vents_skipped, r.m.skipped); assert.equal(syncVents(r.Q).changed, false); const src = fs.readFileSync('examples/ext/thermal-estimate/main.js', 'utf8'); assert.match(src, /Not counted as vents:/);
  r.Q.features.pop(); assert.equal(syncVents(r.Q).changed, true); assert.equal(r.Q.ext[TE_ID].vents_skipped, undefined);
});
