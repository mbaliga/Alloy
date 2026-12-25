// A building with work in it is never replaced without a question, and a saved one that cannot be opened is set aside, not saved over.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { hasWork, firstDoc, setAside } from '../src/keep.js'; import { emptyDoc, applyOps } from '../src/doc.js'; import { sample, SAMPLES } from '../src/samples.js';
const copy = (x) => JSON.parse(JSON.stringify(x)), memory = (room = 1e7) => { const m = new Map(); return { m, get: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d), set(k, v) { const t = JSON.stringify(v); if (t.length > room) return false; m.set(k, t); return true; } }; };

test('an empty page and an untouched sample have nothing to lose, before and after a reload; anything else does', () => {
  for (const d of [emptyDoc(), ...Object.keys(SAMPLES).map(sample)]) { assert.equal(hasWork(d), false); assert.equal(hasWork(copy(d)), false); } assert.equal(hasWork(null), false);
  for (const [d, op] of [[emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]] }], [emptyDoc(), { op: 'set_project', name: 'Clinic' }], [emptyDoc(), { op: 'set_param', name: 'bay', expr: '3600' }], [sample('house'), { op: 'remove', ids: ['d1'] }]]) { const r = applyOps(d, [op], { actor: 'user' }).doc; assert.equal(hasWork(r), true, op.op); assert.equal(hasWork(copy(r)), true, op.op + ' after a reload'); }
});
test('a saved building opens; one that is broken or from a newer Build is set aside with its drawings, and the next one saved does not touch it', () => {
  const a = memory(); a.set('doc', sample('studio')); let r = firstDoc(a); assert.equal(r.doc.name, 'Studio'); assert.deepEqual(r.aside, []);
  const newer = { ...sample('house'), v: 999, underlays: [{ id: 'u1', asset: 'pic' }] }; a.set('doc', newer); a.set('asset.pic', { kind: 'image', w: 1, h: 1, url: 'data:image/png;base64,AA==' }); r = firstDoc(a); assert.equal(r.doc, null); assert.match(r.why, /newer Alloy Build/); assert.equal(r.hold, false); assert.equal(r.aside[0].assets.pic.w, 1);
  a.set('doc', emptyDoc()); assert.equal(firstDoc(a).aside[0].name, 'Two-storey house');
  a.set('doc', sample('studio')); r = firstDoc(a, () => { throw new TypeError('no'); }); assert.equal(r.doc, null, 'one that reads but cannot be built'); assert.match(r.why, /damaged/); assert.deepEqual(r.aside.map((x) => x.name), ['Two-storey house', 'Studio']); setAside(a, sample('studio')); assert.equal(firstDoc(a).aside.length >= 2, true);
});
test('no room to set it aside: saving is held back until the person has it', () => { const a = memory(); a.set('doc', { ...sample('house'), v: 999 }); a.set = () => false; const r = firstDoc(a); assert.equal(r.hold, true); assert.equal(r.aside.length, 1); });
test('every way to open something asks, and never by looking at undo', () => { const s = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'); assert.doesNotMatch(s, /elements\.length && S\.undo\.length \? confirmBox/); assert.equal((s.match(/try \{ load\(/g) || []).length, 0); assert.equal((s.match(/try \{ openDoc\(/g) || []).length, 2); });
