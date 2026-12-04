// Headless test for src/longpress-tip.js: the pure controller with fake timers (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTipController, HOLD_MS, HOVER_MS, SWALLOW_MS, tipName } from './src/longpress-tip.js';

function rig(over = {}) {
  let t = 0, id = 0; const timers = new Map(), log = [];
  const c = createTipController({
    show: (el, text) => log.push(['show', el.name, text]), hide: () => log.push(['hide']), textOf: (el) => el.tip, now: () => t,
    setT: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; }, clearT: (i) => timers.delete(i), ...over,
  });
  const tick = (ms) => { const end = t + ms; for (;;) { const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; t = due[1].at; timers.delete(due[0]); due[1].fn(); } t = end; };
  return { c, log, tick, now: () => t };
}
const A = { name: 'A', tip: 'Grid' }, B = { name: 'B', tip: '' };

test('a long press shows the name after the hold time and hides on release', () => {
  const r = rig(); r.c.down(A, 'touch', 5, 5);
  r.tick(HOLD_MS - 1); assert.deepEqual(r.log, []);
  r.tick(2); assert.deepEqual(r.log, [['show', 'A', 'Grid']]);
  r.c.up(); assert.deepEqual(r.log.at(-1), ['hide']);
});
test('a short tap shows nothing', () => { const r = rig(); r.c.down(A, 'touch'); r.tick(200); r.c.up(); r.tick(1000); assert.deepEqual(r.log, []); });
test('moving the finger cancels the press', () => { const r = rig(); r.c.down(A, 'pen', 0, 0); r.c.move(30, 0); r.tick(1000); assert.deepEqual(r.log, []); r.c.down(A, 'touch', 0, 0); r.c.move(3, 3); r.tick(HOLD_MS + 1); assert.equal(r.log.length, 1); });
test('a mouse press never starts a long press; a control without a name does not either', () => { const r = rig(); r.c.down(A, 'mouse'); r.c.down(B, 'touch'); r.c.down(null, 'touch'); r.tick(2000); assert.deepEqual(r.log, []); });
test('the click that ends a long press is swallowed once, and only for a short while', () => {
  const r = rig(); r.c.down(A, 'touch'); r.tick(HOLD_MS + 1); r.c.up();
  assert.equal(r.c.swallowClick(B), false); assert.equal(r.c.swallowClick(A), true); assert.equal(r.c.swallowClick(A), false);
  r.c.down(A, 'touch'); r.tick(HOLD_MS + 1); r.c.up(); r.tick(SWALLOW_MS + 5); assert.equal(r.c.swallowClick(A), false);
});
test('the next tap dismisses a bubble that is showing', () => { const r = rig(); r.c.down(A, 'touch'); r.tick(HOLD_MS + 1); r.c.down(B, 'touch'); assert.deepEqual(r.log.at(-1), ['hide']); });
test('hover shows after a short delay and leaving hides; it does not start a click swallow', () => {
  const r = rig(); r.c.hover(A); r.tick(HOVER_MS - 1); assert.deepEqual(r.log, []); r.tick(2); assert.equal(r.log.length, 1);
  r.c.hover(A); assert.equal(r.log.length, 1, 'same target: no flicker'); r.c.leave(); assert.deepEqual(r.log.at(-1), ['hide']); assert.equal(r.c.swallowClick(A), false);
});
test('hover can be refused (touch devices without hover)', () => { const r = rig({ hoverOk: () => false }); r.c.hover(A); r.tick(2000); assert.deepEqual(r.log, []); });
test('tipName drops the shortcut and prefers aria-label', () => {
  const el = (a, d, ti) => ({ getAttribute: (k) => (k === 'aria-label' ? a : null), dataset: { ltip: d }, title: ti });
  assert.equal(tipName(el('Undo (Ctrl+Z)', '', '')), 'Undo'); assert.equal(tipName(el('', 'Grid', '')), 'Grid'); assert.equal(tipName(el('', '', 'Snap')), 'Snap');
});
test('pointer moves while hovering do not cancel the hover timer', () => { const r = rig(); r.c.hover(A); r.c.move(500, 500); r.tick(HOVER_MS + 1); assert.equal(r.log.length, 1); });
