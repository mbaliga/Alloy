import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Module from 'manifold-3d';
import { designEnclosure } from '../../../packages/core/src/assembly-design.js';
import { buildIdfProject, readIdf } from './idf.js';
import { diffIdfBoards, reimportIdf } from './idf-diff.js';

const fixture = (ext) => readFileSync(new URL(`../../fixtures/idf/demo.${ext}`, import.meta.url), 'utf8');
const emn = fixture('emn'), emp = fixture('emp');
const moved = emn.replace('15 14 0.5 90', '17 14 0.5 90');
const wasm = await Module();
wasm.setup();
const original = await buildIdfProject(readIdf(emn, emp), wasm, 'board');

test('the diff lists movement, additions, removals, and changes to drills and keep-outs', async () => {
  const changed = moved.replace('U2\n45 15', 'U4\n45 15').replace('3.2 6 7', '3.2 6 8').replace('TOP 4', 'TOP 5');
  const updated = await buildIdfProject(readIdf(changed, emp), wasm, 'board');
  const diff = diffIdfBoards(original.project.pcb.board, updated.project.pcb.board);
  assert.deepEqual(diff.moved.map(({ refdes, from, to }) => [refdes, from.center, to.center]), [['U1', [15, -14], [17, -14]]]);
  assert.deepEqual(diff.added, ['U4']);
  assert.deepEqual(diff.removed, ['U2']);
  assert.deepEqual(diff.board, ['Drilled holes', 'Keep-outs']);
});

test('re-import preserves the enclosure and marks it out of date until a new design runs', async () => {
  const existing = designEnclosure(original.project, 'board').project;
  const feature = structuredClone(existing.features[0]);
  const result = await reimportIdf(existing, 'board', readIdf(moved, emp), wasm);
  assert.deepEqual(result.project.features[0], feature);
  assert.deepEqual(result.project.pcb.stale.parts, ['U1']);
  assert.deepEqual(result.project.pcb.board.placements[0].center, [17, -14]);
  assert.deepEqual(existing.pcb.board.placements[0].center, [15, -14]);
  assert.equal(designEnclosure(result.project, 'board').project.pcb.stale, undefined);
});

test('unchanged and invalid re-imports preserve the existing design', async () => {
  const existing = designEnclosure(original.project, 'board').project;
  const same = emn.replace('0 0 0 0\n0 60 0 0\n0 60 30 0\n0 0 30 0\n0 0 0 0', '0 60 0 0\n0 60 30 0\n0 0 30 0\n0 0 0 0\n0 60 0 0');
  assert.equal((await reimportIdf(existing, 'board', readIdf(same, emp), wasm)).project, existing);
  const invalid = emn.replace('3.2 6 7 NPTH', '36 30 15 NPTH');
  await assert.rejects(reimportIdf(existing, 'board', readIdf(invalid, emp), wasm), /split the board/i);
  assert.equal(existing.pcb.stale, undefined);
});

test('an outline-only change names the board in the stale notice', async () => {
  const existing = designEnclosure(original.project, 'board').project;
  const changed = emn.replaceAll('0 60 ', '0 61 ');
  const result = await reimportIdf(existing, 'board', readIdf(changed, emp), wasm);
  assert.deepEqual(result.diff.board, ['Board outline']);
  assert.equal(result.project.pcb.stale.board, true);
  assert.ok(result.project.pcb.stale.parts.includes('Board outline'));
});

test('duplicate designators are compared as a group without inventing a moved instance', () => {
  const before = structuredClone(original.project.pcb.board);
  before.placements[1].refdes = before.placements[0].refdes;
  const after = structuredClone(before);
  after.placements.reverse();
  assert.deepEqual(diffIdfBoards(before, after).modified, []);
  after.placements[1].center[0] += 1;
  const diff = diffIdfBoards(before, after);
  assert.deepEqual(diff.modified, ['U1']);
  assert.deepEqual(diff.moved, []);
});
