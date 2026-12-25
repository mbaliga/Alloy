// The 3MF plate holds what the printer holds: a part that fits the bed is never called too big, a quarter turn is tried, and "no room beside the others" is another thing than "does not fit".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPlate, layoutPlate } from './src/export-3mf.js';
import { emptyProject } from '../packages/core/src/model.js';

const mesh = (x, y, z) => { const p = []; for (const k of [0, z]) for (const j of [0, y]) for (const i of [0, x]) p.push(i, j, k); return { pos: Float32Array.from(p), idx: Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) }; };
const plan = (sizes, plate = [180, 180, 180]) => planPlate(sizes.map((s, i) => ({ name: 'p' + i, mesh: mesh(...s) })), emptyProject(), { plate });
/** Nothing off the plate, nothing touching. */
function sound(p, plate) { const b = p.objects.filter((o) => o.fits).map((o) => [o.at[0], o.at[0] + o.size[0], o.at[1], o.at[1] + o.size[1]]);
  for (const x of b) assert.ok(x[0] >= -1e-6 && x[2] >= -1e-6 && x[1] <= plate[0] + 1e-6 && x[3] <= plate[1] + 1e-6, JSON.stringify(b));
  for (let i = 0; i < b.length; i++) for (let j = 0; j < i; j++) assert.ok(b[i][0] >= b[j][1] + 3.9 || b[j][0] >= b[i][1] + 3.9 || b[i][2] >= b[j][3] + 3.9 || b[j][2] >= b[i][3] + 3.9, JSON.stringify(b)); }

test('any part that fits the bed one way or the other is on the plate, alone', () => {
  for (const [w, d] of [[176, 60], [60, 176], [180, 180], [174, 174], [179.9, 20], [20, 180]]) { const p = plan([[w, d, 20]]); assert.deepEqual(p.warnings, [], `${w} × ${d}`); sound(p, [180, 180]); }
  const long = plan([[60, 230, 20]], [250, 100, 200]); assert.deepEqual(long.warnings, []); sound(long, [250, 100]);
});
test('two parts that fit after a quarter turn are both on the plate', () => {
  for (const s of [[[150, 60, 20], [60, 150, 20]], [[176, 60, 20], [60, 176, 20]], [[100, 80, 9], [80, 170, 9]], [[90, 40, 9], [40, 90, 9], [170, 60, 9], [60, 60, 9]]]) { const p = plan(s); assert.deepEqual(p.warnings, [], JSON.stringify(s)); sound(p, [180, 180]); }
});
test('a part with no room beside the others is told apart from one that is too big, and what fitted before is placed as before', () => {
  const two = plan([[150, 150, 20], [150, 150, 20]]); assert.equal(two.warnings.length, 1); assert.match(two.warnings[0], /no room beside the others on the 180 × 180 mm plate\. Print it on its own/); sound(two, [180, 180]);
  const big = plan([[200, 190, 20]]); assert.match(big.warnings[0], /does not fit the 180 × 180 mm plate in this orientation/);
  assert.match(plan([[50, 50, 30]], [180, 180, 20]).warnings[0], /does not fit/);
  assert.deepEqual(layoutPlate([{ name: 'a', size: [80, 40, 9] }, { name: 'b', size: [70, 30, 9] }], [180, 180]), { at: { a: [3, 3], b: [87, 3] }, over: [], turned: [], alone: [] });
});
