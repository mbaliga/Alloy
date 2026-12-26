// The Reports page's measurements, headless, on geometry generated here with known answers (never a real or owner-supplied model):
//   a box with 2 mm walls (inside 56 x 36 x 26) and two blocks: the void, the unused space and the clearances by hand, within 0.5 % (exact)
//   and within a few % (sampled); a block pushed into the lid is flagged as overlapping; the original-case mode on the synthetic old case
//   (tools/synth-case.mjs) through the OCCT session; the CSV and the report HTML.   node --test test_space_report.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { exactSpace } from '../packages/kernel/src/occt/space-exact.js';
import { spaceReport, mergeExact, boxMesh, clearanceCsv } from './src/space-report.js';
import { gatherSubject, subjectsOf, cylMesh } from './src/report-subject.js';
import { buildReportHtml, spaceHtml } from './src/report-html.js';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { readAssembly, meshVolume } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags } from '../packages/core/src/assembly-design.js';
import { syntheticCaseWithHookStep } from './tools/synth-case.mjs';

let k, S, asm;
const tick = () => Promise.resolve();
const near = (a, b, rel) => Math.abs(a - b) <= Math.abs(b) * rel;
const merge = (...ms) => { let V = 0; const pos = [], idx = []; for (const m of ms) { pos.push(...m.pos); for (const i of m.idx) idx.push(i + V); V += m.pos.length / 3; } return { pos: Float64Array.from(pos), idx: Uint32Array.from(idx) }; };
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); S = createSession(k);
  const occt = await occtimportjs();
  asm = readAssembly(occt, await syntheticCaseWithHookStep(R), 'synthetic case');
  asm.asset.orient = guessOrient(asm.asset); const g = guessTags(asm.asset); asm.asset.parts.forEach((p, i) => { p.tag = g.tags[i]; });
});

// the box: outside 60 x 40 x 30, walls 2 mm, so the inside is [2,58] x [2,38] x [2,28] = 56 x 36 x 26 = 52 416 mm³
const OUT = [0, 60, 0, 40, 0, 30], IN = [2, 58, 2, 38, 2, 28], VOID = 56 * 36 * 26;
const A = [10, 20, 2, 12, 10, 20]; // 1000 mm³, sits on the floor: touching, floor side
const B = [40, 50, 6, 16, 4, 14]; // 1000 mm³, 2 mm from the -z wall (its tightest), 4 mm from the floor, 8 mm from the +x wall
const encMesh = () => ({ name: 'Box', ...merge(boxMesh(OUT), boxMesh(IN)) });

test('two blocks in a box: void, unused space and clearances match the hand numbers (exact within 0.5 %, sampled within 3 %)', async () => {
  const sp = await spaceReport({ enclosure: [encMesh()], parts: [{ name: 'A', ...boxMesh(A) }, { name: 'B', ...boxMesh(B) }] }, { tick });
  assert.equal(sp.cavity.volume_mm3.method, 'sampled');
  assert.ok(near(sp.cavity.volume_mm3.value, VOID, 0.03), `sampled void ${sp.cavity.volume_mm3.value} vs ${VOID}`);
  assert.ok(near(sp.unused.volume_mm3.value, VOID - 2000, 0.03), `sampled unused ${sp.unused.volume_mm3.value}`);
  assert.ok(near(sp.parts.volume_mm3.value, 2000, 0.005));
  const [a, b] = sp.clearances;
  assert.equal(a.status, 'touching'); assert.equal(a.side, '-y'); assert.ok(a.clearance_mm < 0.02);
  assert.equal(b.status, 'clear'); assert.equal(b.side, '-z'); assert.ok(Math.abs(b.clearance_mm - 2) < 0.05, 'B is 2 mm from the -z wall: ' + b.clearance_mm);
  assert.ok(sp.wall && Math.abs(sp.wall.min - 2) < 0.05 && Math.abs(sp.wall.max - 2) < 0.05, 'walls are 2 mm: ' + JSON.stringify(sp.wall));
  assert.deepEqual(sp.openings, [], 'a closed box has no openings');
  // the free space by axis: parts' box x [10,50] in [2,58] -> 8 and 8; y [2,16] in [2,38] -> 0 and 22; z [4,20] in [2,28] -> 2 and 8 (sampled, a cell or so)
  for (const [ax, lo, hi] of [['x', 8, 8], ['y', 0, 22], ['z', 2, 8]]) assert.ok(Math.abs(sp.slack[ax][0] - lo) <= 0.8 && Math.abs(sp.slack[ax][1] - hi) <= 0.8, `slack ${ax} ${sp.slack[ax]}`);
  const sideSum = sp.sides.reduce((s, x) => s + x.volume_mm3, 0); assert.ok(near(sideSum, sp.unused.volume_mm3.value, 0.001), 'the per-side breakdown adds up to the unused space');
  assert.ok(sp.sides.find((x) => x.side === '+y').volume_mm3 > sp.sides.find((x) => x.side === '-y').volume_mm3, 'the space above the parts is the biggest free side');

  const ex = exactSpace(k, { enclosure: [{ name: 'Box', shape: k.box(...OUT).cut(k.box(...IN)) }], parts: [{ i: 0, name: 'A', shape: k.box(...A) }, { i: 1, name: 'B', shape: k.box(...B) }], pairs: [[0, 1]] });
  const m = mergeExact(sp, ex);
  assert.equal(m.cavity.volume_mm3.method, 'exact'); assert.ok(near(m.cavity.volume_mm3.value, VOID, 0.005), 'exact void ' + m.cavity.volume_mm3.value);
  assert.equal(m.unused.volume_mm3.method, 'exact'); assert.ok(near(m.unused.volume_mm3.value, VOID - 2000, 0.005), 'exact unused ' + m.unused.volume_mm3.value);
  assert.ok(near(m.unused.share, (VOID - 2000) / VOID, 0.005));
  assert.ok(near(m.enclosure.plastic_mm3.value, 60 * 40 * 30 - VOID, 0.005), 'plastic ' + m.enclosure.plastic_mm3.value);
  assert.deepEqual(m.enclosure.com.value.map((v) => Math.round(v * 10) / 10), [30, 20, 15], 'centre of mass of a symmetric box');
  assert.equal(m.clearances[0].status, 'touching'); assert.equal(m.clearances[0].clearance_mm, 0); assert.equal(m.clearances[0].method, 'exact');
  assert.ok(Math.abs(m.clearances[1].clearance_mm - 2) < 0.005); assert.equal(m.clearances[1].side, '-z');
  assert.equal(m.clearanceStats.min.name, 'A'); assert.equal(m.clearanceStats.max.name, 'B'); assert.equal(m.clearanceStats.method, 'exact');
  assert.equal(m.pairs[0].gap_mm, 20, 'A to B: 20 mm along x'); assert.equal(m.pairs[0].method, 'exact');
  assert.ok(m.enclosure.print.fitsAsIs);
});

test('a block pushed into the lid is flagged as overlapping (exact volume), sampled and exact agree', async () => {
  const C = [25, 35, 30, 39, 10, 20]; // 1 mm into the 2 mm top wall: 10 x 1 x 10 = 100 mm³ of overlap
  const sp = await spaceReport({ enclosure: [encMesh()], parts: [{ name: 'C', ...boxMesh(C) }] }, { tick });
  assert.equal(sp.clearances[0].status, 'interferes'); assert.equal(sp.clearances[0].side, '+y'); assert.match(sp.warnings.join(' '), /1 part overlaps the enclosure material: C/);
  const ex = exactSpace(k, { enclosure: [{ name: 'Box', shape: k.box(...OUT).cut(k.box(...IN)) }], parts: [{ i: 0, name: 'C', shape: k.box(...C) }] });
  const m = mergeExact(sp, ex);
  assert.equal(m.clearances[0].status, 'interferes'); assert.ok(Math.abs(m.clearances[0].overlap_mm3 - 100) < 0.01, 'overlap ' + m.clearances[0].overlap_mm3);
  assert.equal(m.clearances[0].side, '+y', 'the sampled side stays where the exact pass has none');
  assert.match(m.warnings[0], /^1 part overlaps/);
});

test('an open box: no closed void exactly (said so), sampled still finds the inside, the opening is listed on its side', async () => {
  const hole = [-1, 3, 14, 26, 9, 21]; // a 12 x 12 port through the -x wall
  const shape = k.box(...OUT).cut(k.box(...IN)).cut(k.box(...hole));
  const meshOf = (s) => { const q = k.meshOf(s, 0.05, 0.3); return { name: 'Box', pos: q.pos, idx: q.idx }; };
  const sp = await spaceReport({ enclosure: [meshOf(shape)], parts: [{ name: 'B', ...boxMesh(B) }] }, { tick });
  assert.ok(near(sp.cavity.volume_mm3.value, VOID + 12 * 12 * 2, 0.03), 'the inside and the air in the port: ' + sp.cavity.volume_mm3.value);
  assert.equal(sp.openings.length, 1, JSON.stringify(sp.openings)); assert.equal(sp.openings[0].side, '-x');
  assert.ok(sp.openings[0].size_mm.every((v) => Math.abs(v - 12) <= 1), 'a 12 x 12 opening: ' + sp.openings[0].size_mm);
  const ex = exactSpace(k, { enclosure: [{ name: 'Box', shape }], parts: [{ i: 0, name: 'B', shape: k.box(...B) }] });
  assert.match(ex.cavity.error, /not closed/); const m = mergeExact(sp, ex);
  assert.equal(m.cavity.volume_mm3.method, 'sampled'); assert.match(m.cavity.exactNote, /not closed/); assert.equal(m.unused.volume_mm3.method, 'sampled');
});

test('the original-case mode on the synthetic old case: hand numbers through the OCCT session, the post in the connector flagged', async () => {
  const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asm.asset));
  assert.deepEqual(subjectsOf(P, null), { shell: false, case: true, asset: 'asm1', caseParts: 2 });
  const sub = gatherSubject(P, null, 'case', asm.preview);
  assert.deepEqual(sub.enclosure.map((e) => e.name).sort(), ['CASE_BOTTOM', 'CASE_TOP']); assert.equal(sub.parts.length, 4);
  const sp = await spaceReport({ enclosure: sub.enclosure, parts: sub.parts }, { tick });
  const ex = await S.space(null, P, { ...sub.exact, pairs: sp.pairs.map((p) => [p.ia, p.ib]) });
  const m = mergeExact(sp, ex);
  // the case: 49 x 29 x 8 inside, less the locating post below the lid (4 x 2 x 3 inside the void); the USB connector loses 4 x 2 x 1.3 to the post
  const VOIDC = 49 * 29 * 8 - 4 * 2 * 3, IN = 40 * 24 * 1.6 + 2 * 5.5 * 5.5 * 2.4 + 7.4 * 9 * 3.2 - 4 * 2 * 1.3;
  assert.ok(near(m.cavity.volume_mm3.value, VOIDC, 0.005), `void ${m.cavity.volume_mm3.value} vs ${VOIDC}`); assert.equal(m.cavity.volume_mm3.method, 'exact');
  assert.ok(near(m.unused.volume_mm3.value, VOIDC - IN, 0.005), `unused ${m.unused.volume_mm3.value} vs ${VOIDC - IN}`);
  assert.ok(near(sp.cavity.volume_mm3.value, VOIDC, 0.03), 'sampled void within 3 %: ' + sp.cavity.volume_mm3.value);
  const by = Object.fromEntries(m.clearances.map((c) => [c.name.slice(0, 8), c]));
  assert.equal(by.BOARD.clearance_mm, 1.5); assert.equal(by.BOARD.side, '-y', 'the board is 1.5 mm above the floor');
  assert.equal(by.M3_NUT_1.clearance_mm, 2.5); assert.equal(by.M3_NUT_1.side, '+y', 'nut 1: 2.5 mm under the lid');
  assert.equal(by.M3_NUT_2.clearance_mm, 2.25, 'nut 2: 2.25 mm from the locating post');
  assert.equal(by.USB_C_RE.status, 'interferes'); assert.ok(Math.abs(by.USB_C_RE.overlap_mm3 - 10.4) < 0.01);
  assert.equal(m.clearanceStats.max.name, 'M3_NUT_1'); assert.equal(m.clearanceStats.min.status, 'interferes');
  const pair = m.pairs.find((p) => /NUT_2/.test(p.a + p.b) && /USB/.test(p.a + p.b));
  assert.ok(pair && pair.overlap_mm3 > 10 && pair.method === 'exact', 'nut 2 and the USB connector overlap in the synthetic file: ' + JSON.stringify(pair));
});

test('a designed shell: the exact void is the outer envelope less the walls, parts measured on the B-rep', async () => {
  const P = applyOps((() => { const Q = emptyProject(); Q.assets.asm1 = JSON.parse(JSON.stringify(asm.asset)); return Q; })(), [{ op: 'design_enclosure', style: 'monolith', clearance: 0.5, wall: 1.6 }]).project;
  const r = await S.build(P); const res = { ...r, bodies: r.bodies.map((b) => ({ ...b, mesh: b.view })) };
  assert.deepEqual(subjectsOf(P, res), { shell: true, case: true, asset: 'asm1', caseParts: 2 });
  const sub = gatherSubject(P, res, 'shell', asm.preview);
  assert.deepEqual(sub.exact.bodies, ['Shell', 'Cap']); assert.equal(sub.parts.length, 4, 'every part but the case');
  const sp = await spaceReport({ enclosure: sub.enclosure, parts: sub.parts }, { tick });
  const m = mergeExact(sp, await S.space(r.id, P, { ...sub.exact, pairs: [] }));
  assert.equal(m.cavity.volume_mm3.method, 'exact'); assert.match(m.cavity.volume_mm3.how, /outer envelope/);
  const partsVol = sub.parts.reduce((s, p) => s + meshVolume(p.pos, p.idx), 0);
  assert.ok(m.cavity.volume_mm3.value > partsVol && m.unused.volume_mm3.value > 0, JSON.stringify(m.cavity));
  assert.ok(near(m.cavity.volume_mm3.value, sp.cavity.volume_mm3.value, 0.1), `exact ${m.cavity.volume_mm3.value} and sampled ${sp.cavity.volume_mm3.value} agree within 10 %`);
  const board = m.clearances.find((c) => c.name === 'BOARD'); assert.equal(board.method, 'exact'); assert.ok(board.clearance_mm >= 0);
  S.dispose(r.id);
});

test('the template parts (boxes and a cylinder) gather from the pcb block', () => {
  const c = cylMesh('x', 2, 0, 10, 1, 2, 64); assert.ok(near(meshVolume(c.pos, c.idx), Math.PI * 4 * 10, 0.01));
  const P = emptyProject(); P.features.push({ id: 'e', type: 'enclosure', body: 'Shell', capBody: 'Cap' }); P.pcb = { components: [{ name: 'pcb', role: 'board', box: [0, 10, 0, 1, 0, 10] }, { name: 'led', kind: 'cylinder', cyl: { axis: 'x', r: 1, a0: 0, a1: 3, c: [2, 5] } }] };
  const sub = gatherSubject(P, { bodies: [{ name: 'Shell', mesh: boxMesh([0, 1, 0, 1, 0, 1]) }, { name: 'Cap', mesh: boxMesh([0, 1, 0, 1, 1, 2]) }] }, 'shell', null);
  assert.deepEqual(sub.parts.map((p) => [p.name, p.tag]), [['pcb', 'board'], ['led', 'component']]);
  assert.deepEqual(sub.exact.parts.map((p) => Object.keys(p).sort().join()), ['box,i,name', 'cyl,i,name']);
});

test('CSV and HTML: one row per part with units and method; the page has every section, no script, no network', async () => {
  const sp = await spaceReport({ enclosure: [encMesh()], parts: [{ name: 'A, "quoted"', tag: 'component', ...boxMesh(A) }, { name: 'B', ...boxMesh(B) }] }, { tick });
  const csv = clearanceCsv(sp).trim().split('\n');
  assert.equal(csv[0], 'part,family,tag,status,min_clearance_mm,nearest_wall,overlap_mm3,method');
  assert.equal(csv.length, 3); assert.match(csv[1], /^"A, ""quoted""",/); assert.match(csv[2], /^B,B,,clear,2(\.0\d?)?,left -z,0,sampled$/);
  const html = buildReportHtml({ name: 'Box <test>', when: Date.UTC(2026, 11, 8), kernel: 'occt', images: [], card: null, size: {}, heat: [], analyses: [{ id: 'x/thermal-estimate', label: 'Heat', validity: 'estimate', summary: [], assumptions: [{ text: '1 W of heat in the board', assumed: true }], warnings: [] }], warnings: [], space: sp, subject: 'Original case (1 part)' });
  for (const id of ['r-summary', 'r-space', 'r-analyses', 'r-assumptions', 'r-warnings']) assert.ok(html.includes(`id="${id}"`), 'section ' + id);
  assert.doesNotMatch(html, /<script|<link|<iframe|@import/i); assert.doesNotMatch(html, /(src|href)\s*=\s*["']\s*(https?:)?\/\//i);
  assert.match(html, /Inside space/); assert.match(html, /Unused space/); assert.match(html, /mm³/); assert.match(html, /class="m sampled"/);
  assert.match(html, /<span class="tag assumed">assumed<\/span> Heat: 1 W of heat in the board/);
  assert.match(html, /Original case \(1 part\)/); assert.match(html, /A, &quot;quoted&quot;/);
  const many = { ...sp, clearances: Array.from({ length: 40 }, (_, i) => ({ ...sp.clearances[1], name: 'R' + i, family: 'R' })), families: [{ family: 'R', count: 40, worst: sp.clearances[1] }] };
  assert.match(spaceHtml(many), /grouped by family; the CSV lists every part/, 'many parts: grouped by family');
});

test('a kernel that cannot compute an overlap is not "no overlap": the exact row is left out, a warning says why, and the sampled value stays', async () => {
  const sp = await spaceReport({ enclosure: [encMesh()], parts: [{ name: 'A', ...boxMesh(A) }, { name: 'B', ...boxMesh(B) }] }, { tick });
  const boom = (s) => { const t = Object.create(s); t.intersect = () => { throw new Error('BRep_API: command not done'); }; return t; };
  const enc = k.box(...OUT).cut(k.box(...IN));
  // the part's intersection with the enclosure throws (A touches the floor, so the exact pass wants it)
  const ex = exactSpace(k, { enclosure: [{ name: 'Box', shape: enc }], parts: [{ i: 0, name: 'A', shape: boom(k.box(...A)) }, { i: 1, name: 'B', shape: k.box(...B) }], pairs: [[0, 1]] });
  const rowA = ex.parts.find((p) => p.name === 'A');
  assert.equal(rowA.clearance_mm, null, 'no exact clearance is published for the part that could not be measured');
  assert.equal(rowA.status, null);
  assert.ok(ex.warnings.some((w) => /^A: no exact distance \(an overlap could not be measured/.test(w) && !/BRep_API/.test(w)), 'a plain warning names the part: ' + JSON.stringify(ex.warnings));
  const m = mergeExact(sp, ex);
  const cA = m.clearances.find((c) => c.name === 'A'), cB = m.clearances.find((c) => c.name === 'B');
  assert.notEqual(cA.method, 'exact', 'A keeps its sampled value, labelled sampled'); assert.equal(cB.method, 'exact', 'B, which was measured, is exact');
  assert.ok(!('inCavity_mm3' in ex) || ex.inCavity_mm3 == null, 'the parts-in-cavity total is not published when a part could not be measured');
  // the same for a pair
  const ex2 = exactSpace(k, { enclosure: [{ name: 'Box', shape: enc }], parts: [{ i: 0, name: 'A', shape: boom(k.box(...A)) }, { i: 1, name: 'B', shape: k.box(...A.map((v, i) => v + (i === 0 || i === 1 ? 2 : 0))) }], pairs: [[0, 1]] });
  assert.equal((ex2.pairs || []).length, 0, 'an unmeasurable pair is left to the sampled gap');
});
