// @alloy/core smoke tests, from the package itself (no Forge UI, no kernel): the expression language, the design document and its typed
// ops with locks, and the extension manifest check. Forge's own suites (forge/test_*.mjs) test all of this in depth; these say that the
// package works on its own, which is what Draft will rely on.
//   node --test packages/core/test/core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeScope, ExprError } from '../src/expr.js';
import { emptyProject, wizardProject, applyOps, migrate, DOC_VERSION, TYPES } from '../src/model.js';
import { apiCompatible, MANIFEST_SCHEMA, validateSchema } from '../src/ext/manifest.js';
import { b64ToBytes, bytesToB64 } from '../src/b64.js';
import { fitsPrintVolume } from '../src/checks.js';
import { bedRows } from '../src/bed.js';
import { bedSize } from '../src/tokens.js';

test('expressions read parameters and refuse nonsense', () => {
  const sc = makeScope([{ name: 'a', expr: '2*3' }, { name: 'b', expr: 'a + 2^3' }]);
  assert.equal(sc.ev('b*2'), 28);
  assert.throws(() => sc.ev('nope + 1'), ExprError);
});

test('a document comes up to the current version and takes typed ops, and a lock holds', () => {
  const P = migrate(emptyProject());
  assert.equal(P.v, DOC_VERSION);
  assert.ok(TYPES.box && TYPES.hole, 'the feature types are defined in the core');
  const W = wizardProject();
  const { project, log } = applyOps(W, [{ op: 'set_param', name: 'wall', expr: '2.4' }]);
  assert.equal(project.params.find((p) => p.name === 'wall').expr, '2.4'); assert.ok(log.length);
  assert.notEqual(project, W, 'ops never change their input');
  const locked = structuredClone(W); locked.params.find((p) => p.name === 'wall').locked = true; // the user's lock
  assert.throws(() => applyOps(locked, [{ op: 'set_param', name: 'wall', expr: '3' }]), /locked by the user/);
});

test('the extension manifest check and base64 helpers work from the package', () => {
  assert.equal(apiCompatible('^1.0'), true); assert.equal(apiCompatible('^9.0'), false);
  assert.ok(validateSchema(MANIFEST_SCHEMA, {}).length, 'an empty manifest is refused');
  const b = new Uint8Array([0, 1, 2, 250, 255]); assert.deepEqual([...b64ToBytes(bytesToB64(b))], [...b]);
  const [x, y, z] = bedSize(); assert.equal(fitsPrintVolume({ min: [-x / 2 + 1, -y / 2 + 1, 0], max: [x / 2 - 1, y / 2 - 1, z - 1] }, [x, y, z]), true);
  assert.equal(fitsPrintVolume({ min: [0, 0, 0], max: [x, 1, 1] }, [x, y, z]), false, 'the plate is centred');
});

test('too big for the printer and not standing on the bed are two rows, and the second is there only when it is needed', () => {
  const pv = [180, 180, 180], box = (name, min, max) => ({ name, bbox: { min, max } }), rows = (...b) => bedRows(b, pv).map((r) => [r.id, r.pass]);
  assert.deepEqual(rows(box('Body', [-30, -20, 0], [30, 20, 20])), [['print_volume', true]]); assert.deepEqual(rows(box('Body', [-30, -20, -10], [30, 20, 10])), [['print_volume', true], ['on_bed', false]], 'drawn round the origin');
  assert.deepEqual(rows(box('Body', [-100, 0, -5], [100, 1, 1])), [['print_volume', false]]); const [fits, bed] = bedRows([box('A', [-10, -10, -3], [10, 10, 17]), box('B', [150, -10, 0], [170, 10, 20])], pv);
  assert.equal(fits.detail, 'every body fits'); assert.equal(bed.label, 'Stands on the bed'); assert.match(bed.detail, /^A fits but sits below the bed \(lowest z -3 mm\): Drop to bed; B fits but sits off the plate: Drop to bed$/);
});
