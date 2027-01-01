// The view makes room for a card: the picked part is brought into the free part of the window, seen from the same side.
import test from 'node:test'; import assert from 'node:assert/strict'; import { PerspectiveCamera, OrthographicCamera, Vector3 } from 'three'; import { fitIn, boxOf } from '../src/fit.js';
const W = 390, H = 844, free = { left: 20, top: 140, right: 370, bottom: 330 }, box = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2])), within = (b, r) => b.left >= r.left - 2 && b.right <= r.right + 2 && b.top >= r.top - 2 && b.bottom <= r.bottom + 2;
const eye = () => { const c = new PerspectiveCamera(38, W / H, 0.1, 600); c.up.set(0, 0, 1); c.position.set(-9, -26, 16); c.setViewOffset(W, H, 0, 52, W, H); const t = new Vector3(5, 4, 3); c.lookAt(t); c.updateMatrixWorld(); return [c, t]; };

test('a small part is slid into the free area and comes no nearer; a whole house is also stepped back from', () => {
  const door = box([8, -0.1, 0], [9.1, 0.1, 2.1]), [c, t] = eye(), way = () => t.clone().sub(c.position), was = way(); assert.ok(!within(boxOf(c, door, W, H), free)); assert.equal(fitIn(c, t, door, free, W, H), true); assert.ok(within(boxOf(c, door, W, H), free), JSON.stringify(boxOf(c, door, W, H))); assert.ok(way().distanceTo(was) < 1e-9, 'only slid');
  const house = box([0, 0, 0], [11, 9.4, 8]), [d, u] = eye(), dir = u.clone().sub(d.position).normalize(), far = u.distanceTo(d.position); fitIn(d, u, house, free, W, H); assert.ok(within(boxOf(d, house, W, H), free), JSON.stringify(boxOf(d, house, W, H))); assert.ok(u.distanceTo(d.position) > far); assert.ok(u.clone().sub(d.position).normalize().distanceTo(dir) < 1e-6, 'from the same side');
});
test('what is in sight already stays where it is, a part behind the camera is found, and a plan is slid and zoomed', () => {
  const [c, t] = eye(), at = c.position.clone(), one = [new Vector3(5, 4, 3)], b = boxOf(c, one, W, H); assert.equal(fitIn(c, t, one, { left: b.left - 50, right: b.right + 50, top: b.top - 50, bottom: b.bottom + 50 }, W, H), false); assert.ok(c.position.equals(at));
  const back = box([-10, -40, 0], [-9, -39, 2]); fitIn(c, t, back, free, W, H); assert.ok(within(boxOf(c, back, W, H), free));
  const o = new OrthographicCamera(-5, 5, 5 * H / W, -5 * H / W, -500, 500), m = new Vector3(5, 4, 0); o.position.set(5, 4, 100); o.up.set(0, 1, 0); const plan = box([0, 0, 0], [11, 9.4, 0]); fitIn(o, m, plan, free, W, H); assert.ok(within(boxOf(o, plan, W, H), free), JSON.stringify(boxOf(o, plan, W, H))); assert.ok(o.zoom < 1);
});
test('a size keeps off the names of rooms, handles and other sizes, and inside the free part of the window', async () => {
  const { clearSpot } = await import('../src/kit/onthing.js'), names = [[126, 385, 56, 34], [126, 440, 40, 34]], grip = [170, 412, 30, 30], W = 66, R = { left: 0, top: -Infinity, right: 390, bottom: Infinity }, at = (taken, window = R, from = [141, 412]) => clearSpot(from, W, { out: [-1, 0], along: [0, 1], reach: 36, taken, window }), on = (q, k) => Math.abs(k[0] - q[0]) < (k[2] + W) / 2 && Math.abs(k[1] - q[1]) < (k[3] + 30) / 2;
  assert.deepEqual(at([]), [141, 412], 'where nothing is in the way it stays on its line'); const q = at([...names, grip]); for (const k of [...names, grip]) assert.ok(!on(q, k), `${q} on ${k}`); const low = at([], { left: 8, top: 120, right: 382, bottom: 300 }); assert.ok(low[1] <= 283, `above the card: ${low}`); assert.ok(at([], R, [385, 412])[0] <= 390 - W / 2, 'and not off the side');
});
