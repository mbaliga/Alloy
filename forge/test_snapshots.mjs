// Undo keeps a large imported file once, however many steps there are. node --test test_snapshots.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshots } from './src/snapshots.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
test('a hundred steps over a project with a large board hold the board once, and each comes back exactly', () => {
  const s = createSnapshots(), P = { name: 'a "quoted" \\u0000long', features: [], assets: { a: { stepB64: 'x'.repeat(3e6), parts: [{ name: 'BOARD' }] } } }, undo = [];
  let cur = P; for (let i = 0; i < 100; i++) { undo.push(s.pack(cur)); cur = clone(cur); cur.features.push({ id: i }); }
  assert.ok(undo.reduce((n, t) => n + t.length, 0) < 1e6, 'the steps themselves are small'); assert.equal(s.size, 1);
  assert.deepEqual(s.unpack(undo[0]), P); assert.equal(s.unpack(undo[99]).features.length, 99); assert.equal(s.unpack(undo[99]).assets.a.stepB64.length, 3e6);
});
test('two boards stay apart, and one that no step names any more is let go', () => {
  const s = createSnapshots(), a = s.pack({ t: 'a'.repeat(5000) }), b = s.pack({ t: 'b'.repeat(5000) }); assert.equal(s.size, 2); s.trim([b], []); assert.equal(s.size, 1); assert.equal(s.unpack(b).t[0], 'b'); s.trim([a, b]); s.trim([]); assert.equal(s.size, 0);
  const c = s.pack({ t: 'a'.repeat(5000) }); assert.equal(s.unpack(c).t.length, 5000);
});
