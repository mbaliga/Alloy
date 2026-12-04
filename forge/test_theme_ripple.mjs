import { test } from 'node:test'; import assert from 'node:assert/strict';
import { rippleTheme, reachRadius, originOf } from './src/theme-ripple.js';

const fake = (vtOk = true) => {
  const calls = { anims: [], ring: 0 };
  const el = { style: {}, setAttribute() {}, animate() { calls.ring++; return {}; }, remove() {} };
  const doc = { documentElement: { animate: (k, o) => { calls.anims.push([k, o]); } }, body: { append() {} }, createElement: () => el };
  if (vtOk) doc.startViewTransition = (cb) => { cb(); return { ready: Promise.resolve(), finished: Promise.resolve() }; };
  return { doc, win: { innerWidth: 400, innerHeight: 800 }, calls };
};

test('the radius reaches the farthest corner', () => {
  assert.equal(reachRadius(0, 0, 300, 400), 500); assert.equal(reachRadius(300, 400, 300, 400), 500);
  assert.ok(Math.abs(reachRadius(150, 200, 300, 400) - 250) < 1e-9);
});
test('the origin is the button centre, or the screen centre without one', () => {
  assert.deepEqual(originOf({ getBoundingClientRect: () => ({ left: 10, top: 20, width: 20, height: 40 }) }, 400, 800), { x: 20, y: 40 });
  assert.deepEqual(originOf(null, 400, 800), { x: 200, y: 400 });
});
test('with View Transitions: the theme is applied once, a growing circle is animated from the button, and a ring travels with it', async () => {
  const e = fake(); let n = 0;
  const r = await rippleTheme(() => n++, { x: 30, y: 40 }, { ...e, reduced: false });
  assert.equal(r, 'ripple'); assert.equal(n, 1);
  const [k, o] = e.calls.anims[0];
  assert.match(k.clipPath[0], /^circle\(0px at 30px 40px\)$/); assert.match(k.clipPath[1], /^circle\(\d+(\.\d+)?px at 30px 40px\)$/);
  assert.equal(o.pseudoElement, '::view-transition-new(root)'); assert.ok(o.duration >= 520 && o.duration <= 900);
  assert.equal(e.calls.ring, 1);
});
test('reduced motion or no View Transitions: the theme switches at once, once', async () => {
  let n = 0; assert.equal(await rippleTheme(() => n++, null, { ...fake(), reduced: true }), 'instant'); assert.equal(n, 1);
  n = 0; assert.equal(await rippleTheme(() => n++, null, { ...fake(false), reduced: false }), 'instant'); assert.equal(n, 1);
});
test('a transition that cannot start still applies the theme once', async () => {
  const e = fake(); e.doc.startViewTransition = () => { throw new Error('nope'); }; let n = 0;
  assert.equal(await rippleTheme(() => n++, null, { ...e, reduced: false }), 'instant'); assert.equal(n, 1);
});
