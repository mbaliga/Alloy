// What leaves Forge, or is taken in, says what it is: parts that did not build, files that cannot be read, keys that belong to someone else. node --test test_exports_honest.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { notBuilt } from './src/not-built.js';
import { createOwnKeys } from './src/own-keys.js';
import { importFile } from '../packages/core/src/io.js';
import { applyOps, emptyProject, migrate, lockedUsers, wizardProject } from '../packages/core/src/model.js';
import { lockedIntact, takeover } from './src/design-loop.js';

test('a file that would lack something names it; a switched-off step is not missing', () => {
  const P = { features: [{ id: 'a', name: 'USB-C', body: 'Base' }, { id: 'b', name: 'Rib', body: 'Base', suppressed: true }, { id: 'c', name: 'Shell', body: 'Base' }] };
  assert.deepEqual(notBuilt(P, { status: { a: { ok: false, error: 'no wall there' }, b: { ok: false, error: 'x' }, c: { ok: true } }, bodies: [{ name: 'Base' }] }), ['USB-C in Base: no wall there']);
  assert.match(notBuilt(P, { status: {}, bodies: [{ name: 'Lid', valid: false }] })[0], /^Lid: its solid is not valid/); assert.deepEqual(notBuilt(P, null), []);
});

const stl = (n, extra = 0, claim = n) => { const b = Buffer.alloc(84 + n * 50 + extra); b.writeUInt32LE(claim, 80); for (let t = 0; t < n; t++) [0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((v, k) => b.writeFloatLE(v, 84 + t * 50 + 12 + k * 4)); return b; };
const file = (name, buf) => ({ name, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
test('STL: extra bytes at the end are fine; a file with no triangles, or cut short, is refused and says why', async () => {
  assert.equal((await importFile(file('a.stl', stl(4)))).tris, 4); assert.equal((await importFile(file('a.stl', stl(4, 2)))).tris, 4);
  assert.equal((await importFile(file('a.stl', Buffer.from('solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid x\n' + ' '.repeat(90))))).tris, 1);
  await assert.rejects(importFile(file('a.stl', Buffer.from('not a model at all'))), /no triangles/); await assert.rejects(importFile(file('a.stl', Buffer.alloc(0))), /no triangles/);
  await assert.rejects(importFile(file('a.stl', stl(4, 0, 400))), /cut short/);
});

test('another provider never gets the key given for the first, and choosing the first again brings its key back', () => {
  const own = createOwnKeys((p) => !['local', 'rules'].includes(p)); own.load({ provider: 'anthropic', key: 'sk-a', model: 'm', base: '' });
  assert.deepEqual(own.swap('anthropic', { key: 'sk-a', base: '', model: 'm' }, 'openai', 'gpt'), { key: '', base: '', model: 'gpt' });
  assert.equal(own.swap('openai', { key: 'sk-o', base: 'https://proxy.test', model: 'gpt' }, 'local').key, ''); assert.equal(own.swap('local', { key: 'typed', base: 'http://x', model: 'l' }, 'anthropic', 'd').key, 'sk-a');
  assert.equal(own.get('local').key, ''); assert.equal(own.stored(true).openai.key, 'sk-o'); for (const v of Object.values(own.stored(false))) assert.equal(v.key, '', 'not remembered: no key is stored');
  own.load({ provider: 'openai', key: 'k2', own: { anthropic: { key: 'k1' } } }); assert.equal(own.get('anthropic').key, 'k1'); assert.equal(own.get('openai').key, 'k2');
});

test('a lock holds against the parameters that set the size of the locked thing', () => {
  const P = wizardProject(); P.bodies.Lid = { ...(P.bodies.Lid || {}), locked: true };
  assert.ok(lockedUsers(P, 'pcbL').length, 'the lid follows the board length');
  assert.throws(() => applyOps(P, [{ op: 'set_param', name: 'pcbL', expr: '90' }]), /sets the size of .*locked by the user/);
  assert.throws(() => applyOps(P, [{ op: 'remove_param', name: 'pcbL' }]), /locked by the user/);
  assert.equal(applyOps(P, [{ op: 'set_param', name: 'pcbL', expr: P.params.find((p) => p.name === 'pcbL').expr }]).project.params.length, P.params.length, 'the same value again is no change');
  const free = wizardProject(), next = applyOps(free, [{ op: 'set_param', name: 'pcbL', expr: '90' }]).project; assert.equal(lockedUsers(free, 'pcbL').length, 0);
  assert.equal(lockedIntact(P, { ...next, bodies: P.bodies }), false, 'a result made another way is refused too');
});

test('a finished loop asks before it replaces edits made while it ran, and never undoes a lock set meanwhile', () => {
  const base = wizardProject(), result = applyOps(base, [{ op: 'set_param', name: 'wall', expr: '3' }]).project, edited = { ...base, name: 'Edited' };
  assert.equal(takeover({ base, now: base, result }), 'ok'); assert.equal(takeover({ base, now: edited, result }), 'changed'); assert.equal(takeover({ base, now: result, result: base, mine: result }), 'ok', 'trying another variant');
  assert.equal(takeover({ base, now: { ...base, bodies: { ...base.bodies, Base: { ...(base.bodies.Base || {}), locked: true } } }, result }), 'locked');
});

test('a damaged project opens as far as it can instead of keeping Forge shut', () => {
  const P = migrate({ features: [null, { id: 'a', type: 'box' }], params: null, bodies: [], assets: 'x' }); assert.deepEqual(P.params, []); assert.equal(P.features.length, 1); assert.deepEqual([P.bodies, P.assets], [{}, {}]); assert.ok(migrate(emptyProject()));
});
