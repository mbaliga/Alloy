// Where the cards, the lane between them and the row beside the selection go, and how a colour is made readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { freeArea, lane, moveInto, beside, aside, meet } from '../src/ui/places.js';
import { contrast, readable } from '../src/colours.js';

const box = (left, top, right, bottom) => ({ left, top, right, bottom }), SCREEN = box(22, 22, 1280, 800);
test('the free part is what the bars and the open cards leave', () => {
  assert.deepEqual(freeArea(SCREEN, {}), SCREEN); assert.deepEqual(freeArea(SCREEN, { left: [box(38, 90, 310, 500)], right: [box(1216, 90, 1264, 700), box(888, 90, 1208, 700)], top: [box(1000, 38, 1264, 86)], bottom: [box(400, 736, 900, 784)] }), box(310, 86, 888, 736));
});
test('the lane is about the middle while there is room, and otherwise all that is left', () => {
  assert.deepEqual(lane(box(310, 86, 1216, 736), 1280), { left: 318, right: 318 }); assert.deepEqual(lane(box(310, 86, 700, 736), 1280), { left: 318, right: 588 }); assert.deepEqual(lane(box(22, 86, 732, 300), 844, { want: Infinity }), { left: 30, right: 120 });
});
test('what is picked moves as little as it has to, and not at all when it is in view', () => {
  const free = box(100, 100, 500, 500); assert.deepEqual(moveInto(box(200, 200, 300, 300), free), { dx: 0, dy: 0 }); assert.deepEqual(moveInto(box(450, 200, 550, 300), free), { dx: -62, dy: 0 }); assert.deepEqual(moveInto(box(60, 480, 90, 520), free), { dx: 52, dy: -32 }); assert.equal(moveInto(box(0, 0, 500, 50), free), null);
});
test('the row stands above the selection, clear of its sizes, or else below it, and always inside the free part', () => {
  const free = box(22, 90, 380, 700), size = { w: 280, h: 52 }, sel = box(80, 380, 210, 460), at = (p) => box(p.x, p.y, p.x + 280, p.y + 52); let p = beside(sel, size, free); assert.equal(p.y, 380 - 26 - 52); assert.ok(p.x >= 30);
  const dim = box(100, 355, 190, 373); p = beside(sel, size, free, [dim]); assert.ok(!meet(at(p), dim) && !meet(at(p), sel) && p.y + 52 <= dim.top, JSON.stringify(p));
  const high = box(80, 100, 210, 180); p = beside(high, size, free); assert.equal(p.y, 180 + 34); const label = box(100, 190, 180, 230); p = beside(high, size, free, [label]); assert.ok(p.y >= 230); p = beside(box(0, 0, 900, 900), size, free); assert.ok(p.y >= free.top && p.y + 52 <= free.bottom && p.x >= free.left && p.x + 280 <= free.right);
});
test('ink that is lost on what lies behind it is shown in one that is not, and keeps its hue', () => {
  const ground = '#0e1215', ink = '#e8f0f4'; assert.equal(readable('#20303a', ground, [ink, ground]), ink); assert.equal(readable('#e8c27a', ground, [ink, ground]), '#e8c27a'); assert.equal(readable('#ffffff', ink, [ink, ground]), ground);
  const navy = readable('#000080', ground, [ink, ground]); assert.ok(contrast(navy, ground) >= 3); assert.ok(parseInt(navy.slice(5), 16) > parseInt(navy.slice(1, 3), 16) + 30, navy); assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 1e-9);
});
test('a card stands at a side of what it is about, never on it, and says so when there is no room', () => {
  const free = { left: 0, top: 90, right: 1360, bottom: 820 }, size = { w: 288, h: 160 }, lies = (b) => { const p = aside(b, size, free); return p && meet({ left: p.x, top: p.y, right: p.x + 288, bottom: p.y + 160 }, b); };
  for (const b of [{ left: 200, top: 200, right: 400, bottom: 300 }, { left: 1100, top: 240, right: 1260, bottom: 440 }, { left: 100, top: 100, right: 1300, bottom: 400 }, { left: 100, top: 500, right: 1300, bottom: 800 }]) assert.equal(lies(b), false); assert.equal(aside({ left: 10, top: 100, right: 1350, bottom: 810 }, size, free), null);
});
