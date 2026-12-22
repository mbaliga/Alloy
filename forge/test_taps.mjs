// Taps on the 3D view with a mouse, fingers and a pen (src/taps.js). node --test test_taps.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaps } from './src/taps.js';

const mk = () => { let t = 0; const T = createTaps({ now: () => t }); return { T, wait: (ms) => { t += ms; } }; };
const ev = (pointerType, pointerId, clientX = 100, clientY = 100, isPrimary = true) => ({ pointerType, pointerId, clientX, clientY, isPrimary });

test('a finger may roll 10 px on a tap, a pen 8, a mouse 5; further is a drag', () => {
  for (const [type, ok, bad] of [['touch', 9, 11], ['pen', 7, 9], ['mouse', 4, 6]]) {
    const { T } = mk();
    assert.equal(T.down(ev(type, 1)), true); assert.equal(T.move(ev(type, 1, 100 + ok)), false); assert.equal(T.up(ev(type, 1, 100 + ok)), true, type);
    T.down(ev(type, 2)); assert.equal(T.move(ev(type, 2, 100 + bad)), true); assert.equal(T.up(ev(type, 2, 100 + bad)), false, type);
  }
});
test('a slow press is not a tap', () => { const { T, wait } = mk(); T.down(ev('touch', 1)); wait(500); assert.equal(T.up(ev('touch', 1)), false); });
test('two fingers are never a tap, whichever lifts first', () => {
  const { T } = mk();
  T.down(ev('touch', 1)); assert.equal(T.down(ev('touch', 2, 200, 100, false)), false); assert.equal(T.start, null);
  assert.equal(T.up(ev('touch', 2, 200, 100, false)), false); assert.equal(T.up(ev('touch', 1)), false);
  assert.equal(T.down(ev('touch', 3)), true, 'the next single finger works again'); assert.equal(T.up(ev('touch', 3)), true);
});
test('a palm beside a pen neither taps nor stops the pen, and a pen after the palm takes over', () => {
  let { T } = mk();
  T.down(ev('pen', 1)); assert.equal(T.down(ev('touch', 2, 300, 400)), null, 'ignored'); assert.equal(T.up(ev('touch', 2, 300, 400)), false); assert.equal(T.up(ev('pen', 1)), true);
  ({ T } = mk());
  T.down(ev('touch', 5, 300, 400)); assert.equal(T.down(ev('pen', 6)), true); assert.equal(T.up(ev('pen', 6)), true); assert.equal(T.up(ev('touch', 5, 300, 400)), false);
});
test('a gesture the system took over (pointercancel, or no event at all) does not block the next tap', () => {
  const { T } = mk();
  T.down(ev('touch', 1)); T.drop(ev('touch', 1)); assert.equal(T.up(ev('touch', 1)), false);
  T.down(ev('touch', 2)); /* lost: iOS never says so */ assert.equal(T.down(ev('touch', 3)), true); assert.equal(T.up(ev('touch', 3)), true);
});
test('a press on the gizmo is not a tap on the view', () => { const { T } = mk(); assert.equal(T.down(ev('mouse', 1), true), false); assert.equal(T.up(ev('mouse', 1)), false); });
