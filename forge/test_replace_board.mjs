// A newer file of the same board takes the place of the one in the design (src/ecad/idf-diff.js replaceWithIdf, assembly-design.js readAgain), and the start card takes an IDF pair.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { applyOps } from '../packages/core/src/model.js';
import { previewCache } from '../packages/core/src/assembly.js';
import { readAgain } from '../packages/core/src/assembly-design.js';
import { mountingHoles } from '../packages/core/src/clamshell-design.js';
import { readIdf, readIdfFiles, isIdfFile, mountBoardImport } from './src/ecad/idf.js';
import { replaceWithIdf } from './src/ecad/idf-diff.js';
import { uploadKind, START_ACCEPT, START_COPY } from './src/start-card.js';
import { IDF_BOARDS, STEP_BOARDS, idfFiles, idfProject, stepProject } from './tools/varied-boards.mjs';

const wasm = await Module(); wasm.setup();
const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, comp = (P, n) => P.pcb.components.find((c) => c.name === n), part = (P, n) => Object.values(P.assets)[0].parts.find((p) => p.name === n);
const NAME = Object.keys(IDF_BOARDS)[0], { emn, emp } = idfFiles(NAME);
/** A design with a person's own values on it. */
async function mine(P) {
  return run(P, { op: 'design_enclosure', wall: 2, clearance: 0.5, style: 'cell', vents: 5 }, { op: 'set_body_material', body: 'Shell', material: 'petg' });
}

test('a newer IDF pair replaces the board: what moved is said, and roles, openings, extra room, heat and the case settings stay', async () => {
  let P = await mine(await idfProject(wasm, NAME));
  P = run(P, { op: 'set_port', part: 'J3', pad: 1.2 }, { op: 'set_part_clearance', part: 'U1', mm: 0.8 }, { op: 'set_part_role', part: 'SW1', role: 'inside' }, { op: 'set_condition', list: 'heat', item: { id: 'u1', target: { pcb: 'U1' }, power_W: 2 } });
  const next = emn.replace('42 5.5 0 0 TOP', '44 5.5 0 0 TOP').replace(/"CP_RADIAL_D8" "100uF" C1\n18 20 0 0 TOP PLACED\n/, '"QFN48" "STM32" U7\n18 20 0 0 TOP PLACED\n').replace('3.2 57 3 NPTH', '3.2 57 4 NPTH');
  const enc = JSON.parse(JSON.stringify(P.features.find((f) => f.type === 'enclosure'))), r = await replaceWithIdf(P, 'a1', readIdf(next, emp), wasm), Q = r.project;
  assert.match(r.said, /J3 moved; U7 added; C1 removed; drilled holes changed/); assert.match(r.said, /What you set on its parts, the openings and the case is kept\. Press redesign/);
  assert.deepEqual(Q.pcb.portOverrides, P.pcb.portOverrides); assert.deepEqual(Q.pcb.partClearance, P.pcb.partClearance); assert.equal(part(Q, 'SW1').role, 'inside'); assert.equal(part(Q, 'SW1').roleSet, true);
  assert.deepEqual(Q.features.find((f) => f.type === 'enclosure'), enc, 'the case is as it was until it is asked for again'); assert.deepEqual(Q.bodies, P.bodies); assert.ok(Q.analysis.conditions.heat.some((h) => h.power_W === 2));
  assert.ok(!comp(Q, 'C1') && comp(Q, 'U7')); assert.ok(Math.abs(comp(Q, 'J3').box[0] - comp(P, 'J3').box[0] - 2) < 0.01); assert.ok(Q.pcb.stale.parts.includes('J3'));
  assert.ok(mountingHoles(Q, 'a1').holes.some((h) => Math.abs(h.z + 4) < 0.01), 'the new drill table counts');
  previewCache.put('a1', r.asset, r.preview); const D = run(Q, { op: 'design_enclosure' }), e = D.features.find((f) => f.type === 'enclosure'); assert.equal(+e.wall, 2); assert.equal(+e.clearance, 0.5); assert.equal(e.style, 'cell'); assert.ok(comp(D, 'J3').opening && !D.pcb.stale);
});

test('the same IDF pair again changes nothing and brings the file and its preview back', async () => {
  const P = await mine(await idfProject(wasm, NAME)); const L = JSON.parse(JSON.stringify(P)); delete L.assets.a1.stepB64; L.assets.a1.stepDropped = true;
  const r = await replaceWithIdf(L, 'a1', readIdf(emn, emp), wasm); assert.match(r.said, /Nothing on the board changed/); assert.ok(r.asset.stepB64 && !r.asset.stepDropped && r.preview); assert.deepEqual(r.project.pcb, P.pcb); assert.deepEqual(r.project.features, P.features);
});

test('a STEP board and an IDF pair can stand in for one another', async () => {
  const step = Object.keys(STEP_BOARDS)[0], P = await mine(stepProject(wasm, step)), r = await replaceWithIdf(P, 'a1', readIdf(emn, emp), wasm), Q = r.project;
  assert.deepEqual(Q.assets.a1.orient, [1, 0, 0, 0, 1, 0, 0, 0, 1]); assert.equal(Q.pcb.components.filter((c) => c.role === 'board').length, 1); assert.ok(Q.pcb.board.placements.length); assert.ok(mountingHoles(Q, 'a1').holes.length === 3);
  assert.deepEqual(comp(Q, 'BOARD').box.map((v) => Math.round(v * 10) / 10), [0, 60, 0, 1.6, -30, 0]); assert.ok(Q.pcb.stale); previewCache.put('a1', r.asset, r.preview); const D = run(Q, { op: 'design_enclosure' }); assert.ok(['J1', 'J2', 'J3'].every((n) => comp(D, n).opening));
  const I = await mine(await idfProject(wasm, NAME)), fresh = stepProject(wasm, step).assets.a1, back = readAgain(I, 'a1', fresh).project;
  assert.ok(!back.pcb.board, 'the drill table goes with its file'); assert.deepEqual(back.assets.a1.orient, fresh.orient); assert.ok(comp(run(back, { op: 'design_enclosure' }), 'HDMI_A_Kycon').opening);
});

test('the start card, its picker and a drop take an IDF pair; one half alone is refused in plain words', async () => {
  assert.equal(uploadKind('Board.EMN'), 'idf'); assert.equal(uploadKind('x.emp'), 'idf'); assert.match(START_ACCEPT, /\.emn,\.emp/); assert.match(START_COPY.formats, /IDF/);
  const file = (name, text) => ({ name, text: async () => text }), pair = [file('b.emn', emn), file('b.emp', emp)]; assert.ok(pair.every(isIdfFile));
  assert.equal((await readIdfFiles(pair)).placements.length, 7); await assert.rejects(readIdfFiles(pair.slice(0, 1)), /Select one IDF \.emn and its \.emp companion together/);
  let change, got = null; const input = { files: pair, addEventListener: (_, f) => { change = f; }, click() {} }, pick = mountBoardImport(input, { onFile: () => assert.fail('not a single file'), onIdf: (d) => { got = d; }, onError: (e) => { throw e; }, accepts: { start: START_ACCEPT } });
  pick('start'); assert.equal(input.multiple, true); assert.equal(input.accept, START_ACCEPT); await change(); assert.equal(got.placements.length, 7);
  const main = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.match(main, /uploadFiles\(e\.dataTransfer\.files\)/); assert.match(main, /await replaceWithIdf\(previous, id, data, wasm\)/); assert.match(readFileSync(new URL('./src/pcb-ui.js', import.meta.url), 'utf8'), /id: 'asm-replace'/);
});
