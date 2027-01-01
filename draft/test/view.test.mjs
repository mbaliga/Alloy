// The view: pan and zoom keep what is under the pointer under it, fit shows the whole box, and the rulers and the grid stay readable
// at every zoom from a site plan to a jewellery detail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toScreen, toWorld, pan, zoomAt, zoomTo, fit, visible, niceStep, rulerTicks, gridLines, showPixelGrid, snapTo, guideAt, zoomPercent, Z_100, Z_MIN, Z_MAX } from '../src/view.js';
import { UNITS } from '../src/units.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const cam = { x: -20, y: -10, z: 3 };

test('screen and world points round-trip', () => {
  for (const p of [[0, 0], [12.5, -3], [1e5, 2e5]]) { const [x, y] = toWorld(cam, toScreen(cam, p)); near(x, p[0]); near(y, p[1]); }
  assert.deepEqual(toScreen(cam, [-20, -10]), [0, 0]);
});

test('zooming keeps the world point under the pointer where it was', () => {
  for (const f of [1.5, 1 / 1.5, 10, 0.01]) {
    const sp = [317, 211], before = toWorld(cam, sp), c = zoomAt(cam, f, sp), after = toWorld(c, sp);
    near(after[0], before[0]); near(after[1], before[1]); near(c.z, cam.z * f);
  }
});

test('zoom stops at its limits and a stopped zoom does not move the view', () => {
  const hi = zoomAt({ x: 0, y: 0, z: Z_MAX / 2 }, 10, [100, 100]); assert.equal(hi.z, Z_MAX);
  const lo = zoomAt({ x: 0, y: 0, z: Z_MIN }, 0.1, [100, 100]); assert.deepEqual(lo, { x: 0, y: 0, z: Z_MIN });
});

test('panning moves the view by exactly the pointer movement', () => {
  const c = pan(cam, 30, -12), a = toScreen(cam, [5, 5]), b = toScreen(c, [5, 5]); near(b[0] - a[0], 30); near(b[1] - a[1], -12);
});

test('100 % is 96 CSS pixels to the inch, about the middle of the window', () => {
  near(Z_100 * 25.4, 96); const v = { w: 800, h: 600 }, mid = toWorld(cam, [400, 300]), c = zoomTo(cam, v); near(c.z, Z_100); const m2 = toWorld(c, [400, 300]); near(m2[0], mid[0]); near(m2[1], mid[1]);
  assert.equal(zoomPercent({ z: Z_100 }), '100%'); assert.equal(zoomPercent({ z: Z_100 * 2.5 }), '250%'); assert.equal(zoomPercent({ z: Z_100 / 40 }), '2.5%');
});

test('fit shows the whole box, centred, inside the margin', () => {
  const v = { w: 1000, h: 600 }, box = { x0: 0, y0: 0, x1: 297, y1: 210 }, c = fit(box, v, 50), s = visible(c, v);
  assert.ok(s.x0 <= 0 && s.y0 <= 0 && s.x1 >= 297 && s.y1 >= 210, JSON.stringify(s));
  const [a, b] = [toScreen(c, [0, 0]), toScreen(c, [297, 210])]; near((a[0] + b[0]) / 2, 500); near((a[1] + b[1]) / 2, 300);
  assert.ok(Math.min(a[0], a[1], v.w - b[0], v.h - b[1]) >= 50 - 1e-6, 'the margin is kept');
  const flat = fit({ x0: 5, y0: 5, x1: 5, y1: 5 }, v); assert.ok(Number.isFinite(flat.z) && flat.z <= Z_MAX);
});

test('ruler steps are 1, 2 or 5 times a power of ten', () => {
  assert.equal(niceStep(3), 5); assert.equal(niceStep(0.7), 1); assert.equal(niceStep(12), 20); assert.equal(niceStep(10), 10); assert.equal(niceStep(0.0031), 0.005); assert.throws(() => niceStep(0));
});

test('ruler labels never crowd and always sit on whole steps, at every zoom and in every unit', () => {
  for (const unit of Object.keys(UNITS)) for (let z = Z_MIN * 2; z < Z_MAX; z *= 3.7) {
    const c = { x: -123.4, y: 56.7, z }, t = rulerTicks(c, 'x', 1400, unit);
    assert.ok(t.major.length >= 1 && t.major.length <= 1400 / 56 + 2, `${unit} at ${z}: ${t.major.length} labels`);
    for (let i = 1; i < t.major.length; i++) assert.ok(t.major[i].at - t.major[i - 1].at >= 56 - 1e-6, `labels ${t.major[i - 1].at} and ${t.major[i].at} crowd`);
    for (const m of t.major) { assert.ok(m.at >= -1e-6 && m.at <= 1400 + 1e-6); near(m.value / t.step, Math.round(m.value / t.step), 1e-6); assert.ok(!/e|NaN/.test(m.label), m.label); }
    for (const m of t.minor) assert.ok(m >= -1e-6 && m <= 1400 + 1e-6);
  }
});

test('the ruler reads the world under it: a label sits where that length is', () => {
  const c = { x: -20, y: 0, z: 4 }, t = rulerTicks(c, 'x', 1000, 'mm'), m = t.major.find((q) => q.value === 0);
  assert.ok(m, 'zero is labelled'); near(m.at, 80); assert.equal(m.label, '0');
  const ti = rulerTicks({ x: 0, y: 0, z: Z_100 }, 'y', 960, 'in'), one = ti.major.find((q) => q.value === 1); near(one.at, 96); assert.equal(one.label, '1');
});

test('the grid coarsens instead of turning grey, and its major lines stay on whole multiples', () => {
  const g1 = gridLines({ x: 0, y: 0, z: 2 }, 'x', 1000, 10); assert.equal(g1.spacing, 10); assert.equal(g1.lines.length, 51); assert.ok(g1.lines[0].major && !g1.lines[1].major && g1.lines[5].major);
  const g2 = gridLines({ x: 0, y: 0, z: 0.2 }, 'x', 1000, 10); assert.equal(g2.spacing, 50); for (let i = 1; i < g2.lines.length; i++) assert.ok(g2.lines[i].at - g2.lines[i - 1].at >= 6 - 1e-9);
  for (let z = Z_MIN; z < Z_MAX; z *= 2.3) { const g = gridLines({ x: 3.3, y: 0, z }, 'x', 1600, 10); assert.ok(g.lines.length <= 1600 / 6 + 2, `z ${z}: ${g.lines.length} lines`); }
  assert.deepEqual(gridLines({ x: 0, y: 0, z: 1 }, 'x', 100, 0), { spacing: 0, lines: [] });
});

test('the pixel grid shows only in a pixel drawing, and only when a pixel is big enough to see', () => {
  assert.equal(showPixelGrid({ z: Z_100 * 4 }, 'px'), false); assert.equal(showPixelGrid({ z: Z_100 * 8 }, 'px'), true); assert.equal(showPixelGrid({ z: Z_100 * 20 }, 'mm'), false);
});

test('snapping goes to the nearest grid step, and a zero step leaves the value', () => {
  assert.equal(snapTo(12.4, 5), 10); assert.equal(snapTo(12.6, 5), 15); assert.equal(snapTo(-7.6, 5), -10); assert.equal(snapTo(3.3, 0), 3.3);
});

test('a guide is picked within the tolerance, the nearest one wins', () => {
  const c = { x: 0, y: 0, z: 2 }, gs = [{ id: 'a', axis: 'x', pos: 50 }, { id: 'b', axis: 'x', pos: 52 }, { id: 'c', axis: 'y', pos: 10 }];
  assert.equal(guideAt(c, gs, [101, 300]).id, 'a'); assert.equal(guideAt(c, gs, [103.5, 300]).id, 'b'); assert.equal(guideAt(c, gs, [500, 21]).id, 'c'); assert.equal(guideAt(c, gs, [300, 300]), null);
});
