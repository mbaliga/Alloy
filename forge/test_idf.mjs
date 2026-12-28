import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Module from 'manifold-3d';
import OcctImport from 'occt-import-js';
import * as replicad from 'replicad';
import initOC from 'replicad-opencascadejs';
import { readAssembly } from '../packages/core/src/assembly.js';
import { designEnclosure } from '../packages/core/src/assembly-design.js';
import { buildIdfProject, mountBoardImport, readIdf, readIdfFiles } from './src/ecad/idf.js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';

const fixture = (ext) => readFileSync(new URL(`./fixtures/idf/demo.${ext}`, import.meta.url), 'utf8');
const emn = fixture('emn'), emp = fixture('emp');
const file = (name, text) => ({ name, text: async () => text });
const files = [file('demo.EMP', emp), file('demo.EMN', emn)];
const wasm = await Module();
wasm.setup();

test('an IDF pair gives the board outline, mounting holes, keep-outs and joined placement data', async () => {
  const data = await readIdfFiles(files);
  assert.equal(data.name, 'Sensor board');
  assert.deepEqual(data.outline, [[0, 0], [60, 0], [60, 30], [0, 30]]);
  assert.equal(data.thickness, 1.6);
  assert.equal(data.cutouts.length, 1);
  assert.deepEqual(data.holes.map(({ diameter, center, mounting, refdes }) => [diameter, center, mounting, refdes]), [
    [3.2, [6, 7], true, 'BOARD'], [0.8, [52, 24], false, 'U1'],
  ]);
  assert.deepEqual(data.keepouts.map(({ kind, side, height }) => [kind, side, height]), [
    ['PLACE_KEEPOUT', 'TOP', 4], ['ROUTE_KEEPOUT', 'INNER', null], ['VIA_KEEPOUT', 'ALL', null],
  ]);
  assert.deepEqual(data.placements.map(({ refdes, side, height, offset }) => [refdes, side, height, offset]), [
    ['U1', 'TOP', 2.54, 0.5], ['U2', 'BOTTOM', 2.54, 0.25], ['U3', 'TOP', 2.54, 0],
  ]);
});

test('the project has a STEP-compatible assembly, saved marks, and enclosure keep-outs in Forge coordinates', async () => {
  const data = readIdf(emn, emp);
  const { project, asset, preview } = await buildIdfProject(data, wasm, 'idf-fixture');
  assert.equal(project.v, 3);
  assert.equal(project.assets['idf-fixture'], asset);
  assert.deepEqual(asset.parts.map(({ name, tag }) => [name, tag]), [
    ['BOARD', 'board'], ['U1', 'component'], ['U2', 'component'],
    ['Placement keep-out 1 (TOP)', 'keepout'],
  ]);
  assert.deepEqual(asset.parts[1].bbox, { min: [9.92, 2.1, -16.54], max: [15, 4.64, -14] });
  assert.deepEqual(asset.parts[2].bbox, { min: [45, -2.79, -17.54], max: [50.08, -0.25, -15] });
  assert.equal(project.pcb.board.holes[0].mounting, true);
  assert.deepEqual(project.pcb.board.holes[0].center, [6, -7]);
  assert.deepEqual(project.pcb.board.keepouts.slice(1).map((keepout) => keepout.kind), ['ROUTE_KEEPOUT', 'VIA_KEEPOUT']);
  assert.ok(asset.parts[0].vol < 60 * 30 * 1.6 - 15, 'mounting drill and outline cutout remove board material');

  const occt = await OcctImport();
  const reopened = readAssembly(occt, Uint8Array.from(atob(asset.stepB64), (c) => c.charCodeAt(0)), asset.name);
  assert.deepEqual(reopened.asset.parts.map((part) => part.bbox), asset.parts.map((part) => part.bbox));
  assert.equal(preview.parts.length, 4);
  const design = designEnclosure(project, 'idf-fixture').project;
  assert.equal(design.settings.kernel, 'occt');
  const feature = design.features.find((feature) => feature.type === 'enclosure');
  assert.ok(feature);
  assert.ok(design.pcb.components.some((part) => part.role === 'keepout'));
  assert.deepEqual(design.pcb.board.holes, project.pcb.board.holes);

  const kernel = await initOC();
  replicad.setOC(kernel);
  const session = createSession(makeOps(replicad, kernel));
  const built = await session.build(design);
  try {
    assert.equal(built.status[feature.id].ok, true, JSON.stringify(built.status));
    assert.ok(built.bodies.length >= 2, 'enclosure builds a shell and a cover');
    assert.ok(built.bodies.every((body) => body.valid && body.solids === 1), 'all generated bodies are valid single solids');
  } finally { session.dispose(built.id); }
});

test('a missing or unrelated companion and malformed records fail explicitly', async () => {
  await assert.rejects(readIdfFiles([files[1]]), /select.*\.emn.*\.emp/i);
  await assert.rejects(readIdfFiles([file('other.emp', emp), files[1]]), /same.*name/i);
  assert.throws(() => readIdf(emn.replace('"S-1" U1', '"S-missing" U1'), emp), /U1.*S-missing/);
  assert.throws(() => readIdf(emn.replace('BOARD_FILE 3.0', 'BOARD_FILE 4.0'), emp), /IDF 3/);
  assert.throws(() => readIdf(emn.replace('60 30 0', 'NaN 30 0'), emp), /number/i);
  assert.throws(() => readIdf(emn.replace('0 0 0 0\n1 32', '0 1 0 0\n1 32'), emp), /closed/i);
  assert.throws(() => readIdf(emn.replace('TOP 4', 'TOP -4'), emp), /negative/i);
  assert.throws(() => readIdf(emn + emn.slice(emn.indexOf('.HEADER'), emn.indexOf('.BOARD_OUTLINE')), emp), /duplicate.*HEADER/);
  assert.throws(() => readIdf(emn.replace('.END_BOARD_OUTLINE', '.END_BOARD_OUTLINE\n.PANEL_THING\n.END_PANEL_THING'), emp), /unsupported.*PANEL_THING/);
});

test('what a valid IDF 3 board may hold and a case has no use for is left out and named, not refused', () => {
  const all = readIdf(emn, emp), other = readIdf(emn.replace('.END_BOARD_OUTLINE', '.END_BOARD_OUTLINE\n.OTHER_OUTLINE MCAD\nHEATSINK 2 TOP\n0 1 1 0\n0 9 1 0\n0 9 9 0\n0 1 1 0\n.END_OTHER_OUTLINE'), emp);
  assert.deepEqual(other.keepouts, all.keepouts); assert.deepEqual(other.outline, all.outline); assert.ok(other.omitted.includes('OTHER_OUTLINE'));
  const flat = readIdf(emn.replace('TOP 4', 'TOP 0'), emp);
  assert.equal(flat.keepouts.length, all.keepouts.length - 1); assert.ok(flat.omitted.some((l) => /PLACE_KEEPOUT with no height \(1, no volume/.test(l)), flat.omitted.join());
});

test('geometry conversion rejects a cutout beyond the board instead of turning it into material', async () => {
  const data = readIdf(emn.replace('1 32 12 0\n1 33 12 -360', '1 72 12 0\n1 73 12 -360'), emp);
  await assert.rejects(buildIdfProject(data, wasm, 'idf-invalid'), /board.*invalid outline/i);
});

test('geometry conversion rejects a drill that splits the board into separate pieces', async () => {
  const data = readIdf(emn.replace('3.2 6 7 NPTH', '36 30 15 NPTH'), emp);
  await assert.rejects(buildIdfProject(data, wasm, 'idf-invalid'), /drills.*split the board/i);
});

test('a self-crossing routing keep-out does not get saved as valid board data', async () => {
  const data = readIdf(emn.replace('0 44 20 0\n0 42 20 0', '0 42 20 0\n0 44 20 0'), emp);
  await assert.rejects(buildIdfProject(data, wasm, 'idf-invalid'), /keep-out 2.*invalid outline/i);
});

test('signed arcs bow to opposite sides and a both-side keep-out makes two marked volumes', async () => {
  const positive = readIdf(emn.replace('0 60 0 0', '0 60 0 180').replace('TOP 4', 'BOTH 4'), emp);
  const negative = readIdf(emn.replace('0 60 0 0', '0 60 0 -180'), emp);
  const midpointHeight = ({ outline }) => outline.find(([x]) => Math.round(x * 1e9) === 30e9)?.[1];
  assert.equal(Math.round(midpointHeight(positive) * 1e9), -30e9);
  assert.equal(Math.round(midpointHeight(negative) * 1e9), 30e9);
  const { asset } = await buildIdfProject(positive, wasm, 'idf-both');
  const marks = asset.parts.filter((part) => part.tag === 'keepout');
  assert.deepEqual(marks.map(({ bbox }) => [bbox.min[1], bbox.max[1]]), [[1.6, 5.6], [-4, 0]]);
});

test('the assembly picker forwards STEP and imports an IDF pair without a partial commit', async () => {
  const input = new EventTarget();
  input.click = () => {};
  input.value = '';
  const original = [], boards = [], errors = [];
  const pick = mountBoardImport(input, {
    onFile: (selected, kind) => original.push([selected.name, kind]),
    onIdf: (data) => boards.push(data.name),
    onError: (error) => errors.push(error.message),
  });
  const choose = async (selected) => {
    input.files = selected;
    input.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setImmediate(resolve));
  };
  pick('assembly');
  assert.equal(input.multiple, true);
  assert.match(input.accept, /\.emn,\.emp/);
  await choose([file('board.step', '')]);
  assert.deepEqual(original, [['board.step', 'assembly']]);
  pick('assembly');
  await choose([files[1]]);
  assert.deepEqual(boards, []);
  assert.match(errors[0], /select.*\.emn.*\.emp/i);
  pick('assembly');
  await choose(files);
  assert.deepEqual(boards, ['Sensor board']);
  pick('project');
  assert.equal(input.multiple, false);
  assert.equal(input.accept, '.json,.alloy-sketch');
});
