// What a person is told: a model that answers late, a drawing that came in without some of its parts.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { ask } from '../src/ai.js'; import { sample } from '../src/samples.js'; import { dxfAsset, leftOut } from '../src/trace.js';
import { make } from './helpers.mjs';

test('a building that changed while the model answered is not asked about again', async () => {
  let calls = 0; const gone = Object.assign(new Error('The building changed'), { final: true }), go = (e) => { calls = 0; return ask({ cfg: {}, model: make(sample('studio')).model, prompt: 'a door', call: async () => { calls++; return '{"explanation":"Added","ops":[{"op":"add","type":"door","wall":"w3","at":2000}]}'; }, tryApply: () => { throw e; } }); };
  await assert.rejects(go(gone), /The building changed/); assert.equal(calls, 1); await assert.rejects(go(new Error('there is no wall there'))); assert.ok(calls > 1, 'a step that was refused is tried again');
  assert.match(fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), /if \(S\.doc !== at\) throw Object\.assign\(new Error\([^)]+\), \{ final: true \}\)/);
});
test('what a DXF loses on the way in is said', () => {
  const ent = (...l) => l.map(([c, v]) => `${c}\n${v}\n`).join(''), text = ent([0, 'TEXT'], [8, '0'], [10, 0], [20, 0], [1, 'Hall']), dxf = ent([0, 'SECTION'], [2, 'ENTITIES'], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 9000], [21, 5000]) + text + text + ent([0, 'HATCH'], [8, '0'], [0, 'WIPEOUT'], [8, '0'], [0, 'ENDSEC'], [0, 'EOF']);
  assert.equal(leftOut(dxfAsset(dxf).skipped), 'Not in it: 2 texts, 1 hatch and 1 other part. Only lines and curves are traced'); assert.equal(leftOut({}), ''); assert.equal(leftOut(undefined), ''); assert.equal(leftOut({ mesh: 1 }), 'Not in it: 1 mesh. Only lines and curves are traced');
});
