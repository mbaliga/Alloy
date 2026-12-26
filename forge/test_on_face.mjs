// What a person puts on a face of the case goes with that face when the case is designed again or takes another size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, migrate } from '../packages/core/src/model.js';
import { caseFaces, refreshFaces } from '../packages/core/src/on-face.js';
import fs from 'node:fs';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }), apply = (P, ops) => run(P, ops).project;
const CASE = apply(starterProject(), [{ op: 'design_enclosure' }]), W = caseFaces(CASE), top = W.at('+y', [-10, 0, 0]), right = W.at('+z', [-10, 5, 0]);
const add = (P, feature) => apply(P, [{ op: 'add_feature', feature }]);
const HOLE = { type: 'hole', name: 'Cable', body: 'Shell', op: 'cut', d: '4', depth: '2.4', dir: '-y', pos: ['-10', String(top + 0.2), '3'] }, BOSS = { type: 'standoff', name: 'Post', body: 'Shell', op: 'add', d: '6', h: '4', hole: '2.5', dir: '+z', pos: ['-10', '5', String(right)] };
const f = (P, name) => P.features.find((x) => x.name === name), near = (a, b, why) => assert.ok(Math.abs(Number(a) - b) < 0.02, `${why}: ${a} instead of ${b}`);

test('a hole and a boss follow their faces: another space round the parts, thicker walls, a typed height', () => {
  const P = add(add(CASE, HOLE), BOSS); assert.equal(f(P, 'Cable').on.face, '+y'); assert.equal(f(P, 'Post').on.face, '+z');
  for (const [why, ops] of [['roomier', [{ op: 'design_enclosure', clearance: 3 }]], ['thicker walls', [{ op: 'design_enclosure', wall: 3 }]], ['the wall in the Inspector', [{ op: 'set_param', name: 'wall', expr: '3' }]], ['taller', localPlan('make it 4 mm taller', CASE).ops]]) {
    if (ops[0].op === 'set_param' && !P.params.some((x) => x.name === 'wall')) continue;
    const Q = apply(P, ops), N = caseFaces(Q); assert.ok(N.at('+y', [-10, 0, 0]) > top + 0.5 || N.at('+z', [-10, 5, 0]) > right + 0.5, why + ': the case did change');
    near(f(Q, 'Cable').pos[1], N.at('+y', [-10, 0, 3]) + 0.2, `${why}, hole`); near(f(Q, 'Post').pos[2], N.at('+z', [-10, 5, 0]), `${why}, boss`);
    assert.ok(Number(f(Q, 'Cable').depth) >= N.wall + 0.2 - 0.01, `${why}: the hole still goes through the ${N.wall} mm wall (${f(Q, 'Cable').depth})`); assert.deepEqual([f(Q, 'Cable').pos[0], f(Q, 'Cable').pos[2]], ['-10', '3'], 'its place across the face stays');
  }
});

test('a project saved before faces were kept opens, and its holes follow too', () => {
  const old = JSON.parse(JSON.stringify(add(CASE, HOLE))); delete f(old, 'Cable').on;
  const Q = apply(migrate(old), [{ op: 'design_enclosure', clearance: 3 }]); near(f(Q, 'Cable').pos[1], caseFaces(Q).at('+y', [-10, 0, 3]) + 0.2, 'old hole');
});

test('what cannot follow is named: a locked step, one on the lid that is left out, one across the line of a two-part case', () => {
  const locked = add(CASE, HOLE); f(locked, 'Cable').locked = true; const r = run(locked, [{ op: 'design_enclosure', clearance: 3 }]);
  assert.match(r.log.join('\n'), /check "Cable": it is locked/); assert.equal(f(r.project, 'Cable').pos[1], f(locked, 'Cable').pos[1]);
  const lid = add(CASE, { ...HOLE, name: 'On lid', body: 'Cap', dir: '-x', pos: [String(W.at('+x', [0, 5, 0]) + 0.2), '5', '0'] }); assert.equal(f(lid, 'On lid').on.face, '+x');
  assert.match(run(lid, [{ op: 'design_enclosure', cap: 'none' }]).log.join('\n'), /check "On lid"/);
  const two = apply(CASE, [{ op: 'design_enclosure', architecture: 'clamshell' }]), seam = caseFaces(two).seamOn('+z'); assert.ok(Number.isFinite(seam));
  const side = add(CASE, { ...HOLE, name: 'Across', dir: '-z', d: '4', pos: ['-10', String(seam), String(right + 0.2)] }); assert.match(run(side, [{ op: 'design_enclosure', architecture: 'clamshell' }]).log.join('\n'), /check "Across": it crosses the line/);
});

test('a hole in the top goes to the half that has the top', () => {
  const Q = apply(add(CASE, HOLE), [{ op: 'design_enclosure', architecture: 'clamshell' }]); assert.equal(f(Q, 'Cable').body, 'Cap');
  const back = apply(Q, [{ op: 'design_enclosure', architecture: 'sleeve' }]); assert.equal(f(back, 'Cable').body, 'Shell');
});

test('two designs that change nothing leave every step where it is', () => {
  const P = add(add(CASE, HOLE), BOSS), Q = apply(P, [{ op: 'design_enclosure' }]); for (const n of ['Cable', 'Post']) assert.deepEqual(f(Q, n).pos, f(P, n).pos);
});

test('a step moved, turned or copied by hand is on the face it stands on now, and follows that one', () => {
  const P = add(CASE, HOLE), hand = (Q, ch) => { const N = structuredClone(Q); Object.assign(f(N, 'Cable'), ch); return refreshFaces(N, Q); }, z = String(right);
  const one = hand(P, { pos: ['-20', '5', z] }); assert.equal(f(one, 'Cable').on.face, '+y', 'half way there it keeps its side'); const two = hand(one, { dir: '-z' }); assert.equal(f(two, 'Cable').on.face, '+z');
  const other = hand(hand(P, { dir: '-z' }), { pos: ['-20', '5', z] }); assert.equal(f(other, 'Cable').on.face, '+z', 'the other order');
  const Q = apply(two, [{ op: 'design_enclosure', wall: 3 }]), N = caseFaces(Q); near(f(Q, 'Cable').pos[1], 5, 'its height stays'); near(f(Q, 'Cable').pos[2], N.at('+z', [-20, 5, 0]), 'it moved out with the side'); assert.ok(N.at('+z', [-20, 5, 0]) > right + 1);
  const op = apply(P, [{ op: 'update_feature', id: f(P, 'Cable').id, set: { pos: ['-20', '5', z], dir: '-z' } }]); assert.deepEqual(f(op, 'Cable').on, f(two, 'Cable').on, 'the same as the op');
  const copy = structuredClone(P); copy.features.push({ ...structuredClone(f(P, 'Cable')), id: 'copy1', name: 'Copy', pos: ['-10', '5', z], dir: '-z' }); refreshFaces(copy, P); assert.equal(f(copy, 'Copy').on.face, '+z'); assert.equal(f(copy, 'Cable').on.face, '+y');
  const away = structuredClone(P); away.features.push({ ...structuredClone(f(P, 'Cable')), id: 'copy2', name: 'Elsewhere', body: 'Shell 2' }); refreshFaces(away, P); assert.equal(f(away, 'Elsewhere').on, undefined, 'on a body that is not the case');
  const grown = apply(P, [{ op: 'design_enclosure', wall: 3 }]), kept = JSON.stringify(grown.features); assert.equal(JSON.stringify(refreshFaces(grown, P).features), kept, 'a design has moved its own steps');
  assert.match(fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), /function commit\(np\b[^\n]*\{[\s\S]{0,700}refreshFaces\(np, S\.project\)/, 'every edit by hand goes through the one commit');
});
