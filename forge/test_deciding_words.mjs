// The word that decides a request is not known: the rules ask, and nothing is changed or run. Naming the word as "not used" beside a change that was not asked for is not enough.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';

const board = starterProject(), kase = applyOps(board, [{ op: 'design_enclosure' }], { actor: 'user' }).project, plan = (t, P = kase) => localPlan(t, P), acts = (r) => (r.ops || []).length > 0 || !!r.run;

// one wall thickness, one look, one size, the screws of the case, and the words that start an analysis: each asked for in a way that turns on a word no rule knows
const ASK = `make the front thicker|make the front wall thicker|thicker at the bottom|make the side walls thicker|walls thicker at the corners|make the corners thicker|thicker text|make the thin parts thicker|walls 2 mm except the lid
make the back rounded|make the sides smooth|smooth the inside|honeycomb on the lid only|honeycomb only on the top|put the pattern on the left side|soft touch finish|flow the cable around the board|clean the mesh|simple hinge|make an organic hinge
smaller at the front|add heat shrink|make the snout longer
use 4 screws instead of 2|use 6 screws|more screws|fewer screws|use countersunk screws|use self tapping screws|move the screws to the front|put the screws on the bottom|hide the screws|use nuts instead of screws|use magnets instead of screws|hinge instead of screws|mount the board with 4 screws|screw it to the wall|screw the board down
use heat set inserts|use brass heat-set inserts|use a thermal pad on the chip|hot swap the battery|airflow holes on top|square holes for the vents|simulate wood|analysis paralysis|fit a fan|i need a fan`.split(/[|\n]/);
test('a request that turns on a word nobody knows changes nothing and runs nothing', () => {
  const bad = ASK.filter((t) => acts(plan(t))).map((t) => `${t}: ${plan(t).say}`); assert.deepEqual(bad, []);
  for (const t of ASK) assert.match(plan(t).say, /Nothing changed|^The simple rules found nothing to do with /, t);
  for (const t of ['use heat set inserts', 'use a thermal pad on the chip', 'simulate wood']) assert.equal(acts(plan(t, board)), false, `${t}, before there is a case`);
});
test('the question names the word and gives words that do work', () => {
  for (const [t, word] of [['make the front thicker', 'front'], ['use 4 screws instead of 2', '4'], ['use heat set inserts', 'inserts'], ['make the back rounded', 'back'], ['smaller at the front', 'front']]) {
    const r = plan(t); assert.ok(r.say.includes(`"${word}"`), r.say); const tail = r.say.slice(r.say.indexOf(`"${word}"`) + word.length + 2), offers = [...tail.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== t && x !== 'thicker here');
    assert.ok(offers.length >= 1, r.say); for (const o of offers) assert.ok(acts(plan(o)), `"${o}", offered for "${t}", does something: ${plan(o).say}`);
  }
});
test('the rest of the request is still done, and what was not done is asked about', () => {
  const r = plan('make it red and make the front thicker'); assert.deepEqual([...new Set(r.ops.map((o) => o.op))], ['set_body_color']); assert.match(r.say, /Not done: I do not know what to do with "front"/);
  const q = plan('smaller at the front, and run the heat analysis'); assert.equal(q.ops.length, 0); assert.equal(q.run, 'thermal');
});
test('words that only say why, for whom or how much more leave a request alone', () => {
  for (const t of ['make it rugged for my workshop', 'make it rugged and waterproof', 'thicker walls please', 'make both walls thicker', 'use thicker plastic', 'make the outside smooth', 'honeycomb pattern on the whole case', 'make the case tighter around the board', 'with screws', 'use M3 screws', 'redesign the case', 'more space inside', 'make the walls twice as thick', 'rugged like a pelican case', 'run a heat check for my workshop', 'improve the airflow', 'how hot does it get', 'will it survive a drop', 'drop it from 1 m'])
    assert.ok(acts(plan(t)), `${t}: ${plan(t).say}`);
  assert.equal(plan('make the pattern bigger').ops[0].textureDensity, 0.6, 'the cells, not the case'); assert.equal(plan('make it hot pink').run || null, null, 'a colour, not an analysis');
  const lid = plan('drop the lid'); assert.equal(lid.run || null, null); assert.match(lid.say, /Cap left out/);
});
test('a tapped place is not taken for the one that was named', () => {
  const top = { kind: 'point', body: 'Shell', point: [0, 13, 0], face: '+y', normal: [0, 1, 0] }, shell = { kind: 'body', name: 'Shell' }, on = (t, f) => planFocus(t, f, kase, { bodies: [{ name: 'Shell', volume: 9000, bbox: { min: [-34.4, -3.9, -18.1], max: [33, 13, 18.1] } }] });
  for (const f of [top, shell]) { const r = on('make the front thicker', f); assert.equal((r.ops || []).length, 0, r.say); assert.match(r.say, /[Tt]ap the front|tap it/); assert.ok(on('make this thicker', f).ops.length); }
  assert.equal((on('make this side thicker', shell).ops || []).length, 0);
});
