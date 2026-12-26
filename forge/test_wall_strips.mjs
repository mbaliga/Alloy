// The wizard's openings leave no thin strip of wall: not beside a rounded corner and not between two openings. What it refuses it says with the move that helps, and what it accepts passes the scorecard.
import test from 'node:test'; import assert from 'node:assert/strict'; import Module from 'manifold-3d';
import { wizardProject, WIZARD_DEFAULTS } from '../packages/core/src/model.js'; import { wizardProblems } from '../packages/core/src/box-lid.js';
import { build } from '../packages/kernel/src/kernel.js'; import { runChecks } from '../packages/core/src/checks.js';

const wasm = await Module(); wasm.setup(); const small = { ...WIZARD_DEFAULTS, pcbL: 43, pcbW: 31, clr: 2, wall: 1.2, cornerR: 3, innerH: 20 }, port = (along, more = {}) => ({ name: 'P', side: '-y', along, w: 4, h: 4, z: 1, ...more });
const says = (w) => wizardProblems(w).map((x) => x.text).join(' | '), fails = (w) => { const P = wizardProject(w), r = build(P, wasm), c = runChecks(P, r); r.dispose(); return c.checks.filter((x) => !x.pass && x.severity !== 'advisory').map((x) => `${x.label}: ${x.detail}`); };

test('an opening that runs into a rounded corner is refused, with how far to move it', () => {
  assert.match(says({ ...small, ports: [port(20)] }), /^P runs into the rounded corner of the front wall.*Move it 0\.3 mm towards the middle, or use a corner radius of 2\.7 mm or less\.$/); assert.throws(() => wizardProject({ ...small, ports: [port(20)] }), /rounded corner/);
  assert.equal(says({ ...small, ports: [port(19.7)] }), '', 'moved as it says'); assert.equal(says({ ...small, cornerR: 2.7, ports: [port(20)] }), '', 'or with the smaller corner'); assert.match(says({ ...small, ports: [port(-20)] }), /rounded corner/); assert.match(says({ ...small, ports: [port(14, { side: '+x' })] }), /rounded corner of the right wall/);
  assert.equal(says({ ...small, cornerR: 1, ports: [port(21.5)] }), '', 'a corner that is square inside has no such strip');
});
test('two openings with a strip too thin to print between them are refused, and may meet', () => {
  const two = (b) => says({ ...small, ports: [port(-3), port(1.5, { name: 'Q', ...b })] }); assert.match(two({}), /^Q leaves only 0\.5 mm of wall between it and P\. Move them 0\.7 mm further apart, or let them meet\.$/); assert.equal(two({ along: 2.2 }), ''); assert.equal(two({ along: 1 }), '', 'they meet'); assert.equal(two({ side: '+y' }), '', 'on another wall'); assert.match(two({ along: -3, z: 5.6 }), /only 0\.6 mm of wall between/); assert.equal(two({ z: 7 }), '', 'higher up and to the side');
});
test('every opening the wizard takes near a corner passes the scorecard', () => {
  const bad = []; let taken = 0; for (const [cornerR, wall] of [[3, 1.2], [5, 1.2], [1, 1.2], [3, 2], [5, 3], [8, 2]]) for (const end of [0, 0.5, 1, 1.5, 2, 3, 4, 6]) { const w = { ...small, cornerR, wall, ports: [port(+(21.5 - end).toFixed(2))] }; if (wizardProblems(w).length) continue; taken++; const f = fails(w); if (f.length) bad.push(`corner ${cornerR}, wall ${wall}, ${end} mm from the end: ${f.join('; ')}`); }
  assert.deepEqual(bad, []); assert.ok(taken >= 15, `${taken}`);
});
