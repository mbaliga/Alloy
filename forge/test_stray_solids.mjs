// CR-1 (11a): the stray-solid row. A body printed as one part must be one connected solid. A piece that touches nothing
// passes every other row; the row catches it, names the body and the pieces, and sits just before "solid bodies are
// valid", which stays the last row.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession, strayRow } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { applyOps } from '../packages/core/src/model.js';
import { syntheticBoards } from './tools/benchmark/boards.mjs';

let k, client;
before(async () => { const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); client = createLocalClient(createSession(k)); });

const LABEL = 'every body is one solid (no stray pieces)';
const encOf = (P) => P.features.find((f) => f.type === 'enclosure');
const designed = () => applyOps(syntheticBoards().find((b) => b.id === 'S01').build(), [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
async function check(P) { const b = await client.build(P); try { return { c: await b.check({}), bodies: b.bodies.map((x) => [x.name, x.solids]) }; } finally { b.dispose(); } }

test('the row passes on a normal enclosure and sits just before "solid bodies are valid", which stays last', async () => {
  const { c } = await check(designed());
  const i = c.checks.findIndex((x) => x.label === LABEL);
  assert.ok(i > 0, 'the row runs');
  assert.equal(c.checks[i].pass, true); assert.equal(c.checks[i].detail, 'Shell and Cap are one solid each');
  assert.equal(c.checks[i + 1].label, 'solid bodies are valid');
  assert.equal(c.checks[c.checks.length - 1].label, 'solid bodies are valid');
  assert.equal(c.passed, true);
});

test('break: a block added to the Shell that touches nothing is a loose piece, and the row (only that row) fails with the pieces', async () => {
  const P = applyOps(designed(), [{ op: 'add_feature', feature: { type: 'box', name: 'Loose', body: 'Shell', op: 'add', size: ['2', '1', '2'], anchor: 'center', pos: ['0', '6', '0'] } }], { actor: 'user' }).project; // in the air over the board
  const { c, bodies } = await check(P);
  assert.deepEqual(bodies, [['Shell', 2], ['Cap', 1]], 'the fixture: the shell really is two solids');
  const row = c.checks.find((x) => x.label === LABEL);
  assert.equal(row.pass, false);
  assert.match(row.detail, /^Shell is 2 separate solids \(\d+\.\d cm³ and \d+(\.\d)? (cm|mm)³ loose\)$/);
  assert.equal(c.passed, false);
  assert.deepEqual(c.checks.filter((x) => !x.pass).map((x) => x.label), [LABEL], 'every other row passes, which is why the row is needed');
  assert.equal(c.checks.find((x) => x.label === 'solid bodies are valid').pass, true, 'each piece is a valid solid on its own');
});

test('a wall of 8 mm set by hand leaves the shell in one piece: the board sits on rails, so there is no sleeve to be cut loose', async () => {
  const P0 = designed(), { bodies } = await check(applyOps(P0, [{ op: 'update_feature', id: encOf(P0).id, set: { wall: '8' } }], { actor: 'user' }).project);
  assert.deepEqual(bodies, [['Shell', 1], ['Cap', 1]]);
});

test('strayRow: absent bodies are left out, and each body in pieces is named', () => {
  const one = k.box(0, 10, 0, 10, 0, 10), two = k.fuse(k.box(0, 10, 0, 10, 0, 10), k.box(20, 22, 0, 2, 0, 2));
  assert.equal(two.solids.length, 2);
  assert.deepEqual(strayRow(k, [['Shell', one], ['Cap', null]]), { check: LABEL, pass: true, detail: 'Shell is one solid' });
  const r = strayRow(k, [['Shell', two], ['Cap', one]]);
  assert.equal(r.pass, false); assert.equal(r.detail, 'Shell is 2 separate solids (1.0 cm³ and 8 mm³ loose)');
});
