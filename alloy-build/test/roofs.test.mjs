// Roofs over outlines that are not plain: eaves over a narrow recess or a curved bay, and the parapet of a terrace beside the rooms above it.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { grown } from '../src/resolve.js'; import { area, reaches } from '../src/geom.js'; import { createSolids } from '../src/solids.js'; import { roofUnder } from '../src/nudge.js'; import { openPage } from './page.mjs';
import { make, wasm } from './helpers.mjs';
const run = (d, ...o) => applyOps(d, o, { actor: 'user' }).doc, on = (...o) => make(run(emptyDoc(), ...o)), close = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`), vol = (b) => b.volume / 1e9, box = (w, d, more = {}) => ({ op: 'add_walls', level: 'L0', closed: true, t: 230, pts: [[0, 0], [w, 0], [w, d], [0, d]], ...more });
/** Two arms with a recess between them, `clear` wide inside its walls and 3.00 deep, the right arm longer by `more`. */
const arms = (clear, more, deep = 3000) => { const x = 4000 + clear + 230; return { op: 'add_walls', level: 'L0', closed: true, t: 230, pts: [[0, 0], [4000, 0], [4000, deep], [x, deep], [x, -more], [9000, -more], [9000, 8000], [0, 8000]] }; };
const roof = (kind, more = {}) => ({ op: 'add', type: 'roof', level: 'L0', kind, ...more }), BAY = [{ op: 'add_walls', level: 'L0', pts: [[6000, 0], [9000, 0], [9000, 8000], [0, 8000], [0, 0], [3000, 0]] }, { op: 'add', type: 'wall', a: [3000, 0], b: [6000, 0], bow: -900 }];

test('an outline that grows closes the recess it meets itself in, and keeps what is wider behind', () => {
  const sum = (l) => l.reduce((s, p) => s + area(p), 0) / 1e6, poly = (w, more) => [[0, 0], [3000, 0], [3000, 3000], [3000 + w, 3000], [3000 + w, -more], [8000, -more], [8000, 6000], [0, 6000]];
  close(sum(grown([poly(600, 1000)], 500, wasm)), 9 * 7 + 1 * (4.4 + 1)); close(sum(grown([poly(1400, 0)], 500, wasm)), 9 * 7 - 0.4 * 3); close(sum(grown([poly(600, 0)], 0, wasm)), 8 * 6 - 0.6 * 3);
  const neck = [[0, 0], [3000, 0], [3000, 2000], [2000, 2000], [2000, 4000], [5000, 4000], [5000, 2000], [3600, 2000], [3600, 0], [8000, 0], [8000, 6000], [0, 6000]], G = grown([neck], 500, wasm); assert.equal(G.length, 2); close(Math.min(...G.map(area)) / -1e6, 2 * 1);
  assert.ok(reaches([3300, 1000], poly(600, 0), 400) && !reaches([3300, 1000], poly(600, 0), 200) && reaches([1000, 1000], poly(600, 0), 0));
});
test('a flat and a shed roof stand over a narrow recess, whatever the length of its arms, and over a curved bay', () => {
  for (const more of [0, 100, 1000]) for (const clear of [300, 600, 950, 1200]) {
    const r = on(arms(clear, more), roof('flat')), t = r.model.byId.get('r1').t, open = clear > 1000 ? (clear - 1000) * 3000 : 0; assert.deepEqual(r.errors, [], `${clear} ${more}`); // the longer arm is 5000 - clear wide over its walls, with 500 of eaves on both sides
    close(vol(r.body('r1')), (10230 * 9230 + more * (5000 - clear + 1000) - open) * t / 1e9, 2e-3);
  }
  const shed = on(arms(900, 1000), roof('shed')), top = shed.body('r1').bbox.max[2]; assert.deepEqual(shed.errors, []); for (const b of shed.bodies) if (b.role === 'wall') assert.ok(b.bbox.max[2] < top, `${b.key} ends under its roof`);
  for (const kind of ['flat', 'shed']) { const r = on(...BAY, roof(kind)), R = r.body('r1'); assert.deepEqual(r.errors, [], kind); assert.deepEqual(r.model.unbuilt, []); for (const b of r.bodies) if (b.role === 'wall') assert.ok(b.bbox.max[2] <= R.bbox.max[2], `${kind}: ${b.key} ends under its roof`); close(R.bbox.min[1], -900 - 115 - 500, 12); }
});
test('the parapet of a terrace leaves out the side of the rooms above, and the door on to it is free', () => {
  const over = [{ op: 'add_level' }, box(9000, 8000, { level: 'L1' }), { op: 'add', type: 'door', wall: 'w7', at: 4500, h: 2100 }], flat = (o = {}) => roof('flat', { overhang: 0, parapet: 1000, ...o }), P = (r) => r.body('r1/parapet');
  const before = (r) => { const d = r.model.byId.get('d1'), q = wasm.Manifold.cube([d.w, 1500, 900]).translate([d.c[0] - d.w / 2, d.c[1] + d.host.t / 2 + 1, d.z0 + 50]), h = q.intersect(P(r).manifold), v = h.volume(); q.delete(); h.delete(); return v; };
  for (const slab of [[], [{ op: 'add', type: 'slab', level: 'L1' }]]) { const r = on(box(9000, 11000), ...over, ...slab, flat()); assert.deepEqual(r.errors, []); assert.equal(before(r), 0); close(vol(P(r)), (9.23 + 2 * (3 - 0.115)) * 0.115, 2e-3); assert.ok(P(r).bbox.min[1] > 8100 && P(r).bbox.max[1] > 11100); }
  const wide = on(box(9000, 11000), ...over, { op: 'add', type: 'slab', level: 'L1' }, flat({ overhang: 600 })); assert.deepEqual(wide.errors, []); assert.equal(before(wide), 0); assert.ok(P(wide).bbox.min[0] < -700, 'it follows the edge of the roof');
  close(vol(P(on(box(9000, 11000), flat()))), 9.23 * 11.23 - 9 * 11); // with nothing above, it goes right round
  const porch = on(box(9000, 8000), ...over, flat({ pts: [[2000, 8115], [7000, 8115], [7000, 10500], [2000, 10500]] })); assert.equal(before(porch), 0, 'a roof with an outline of its own too'); close(vol(P(porch)), (5 + 2 * (2.385 - 0.115)) * 0.115, 2e-3);
  for (const overhang of [0, 200]) { const r = on(box(9000, 8000), ...over, flat({ overhang })); assert.deepEqual(r.errors, []); assert.ok(r.body('r1')); assert.equal(P(r), undefined, 'no parapet on a ledge nobody can stand on'); }
});
test('a shape the kernel refuses is said in words of the page', () => {
  const S = createSolids(wasm), r = on(box(6000, 5000), { op: 'add', type: 'slab' }), eight = [[0, 0], [5000, 4000], [5000, 0], [0, 4500]], got = S.update({ ...r.model, items: [{ ...r.model.byId.get('s1'), pts: eight, all: [eight] }] });
  assert.deepEqual(got.errors, [{ id: 's1', message: 'This floor cannot be made with these sizes. Change one of them, or undo the last step' }]); S.dispose();
});
test('a roof put under the level above is offered a lift, a terrace is not, and a level that an offer makes is in hand', async () => {
  const two = (kind, w, d) => on(box(8000, 10000), { op: 'add_level' }, box(w, d, { level: 'L1' }), roof(kind)).model; assert.equal(roofUnder({ model: two('flat', 3000, 3000) }), null); assert.equal(roofUnder({ model: two('flat', 8000, 10000) })?.id, 'roof'); assert.match(roofUnder({ model: two('gable', 8000, 10000) })?.text || '', /under First/);
  const t = await openPage({ saved: { cfg: { sound: false } } }), { B } = t, pick = (x) => t.$$('#offer button').find((b) => b.textContent === x).click(), place = () => B.S.model.items.find((o) => o.type === 'roof').lv.id; B.commit([box(8000, 6000)]); t.key('t'); for (const k of ['pointermove', 'pointerdown', 'pointerup']) t.pointer(k, t.at(1500, 3000));
  pick('Empty level above'); assert.equal(B.S.level, 'L1'); pick('Copy Ground up'); assert.equal(B.S.level, 'L1', 'the copy is in hand'); assert.equal(B.S.model.levels[1].walls.length, 4); t.key('o'); assert.equal(place(), 'L1');
  B.commit([{ op: 'remove', ids: ['r1'] }]); B.select([]); B.S.level = 'L0'; t.key('o'); assert.equal(place(), 'L0'); assert.match(t.$('#offer').textContent, /The roof is under First/, 'asked after the roof too'); pick('Lift it on to First'); assert.equal(place(), 'L1'); assert.deepEqual(t.errors, []);
  const u = await openPage({ saved: { cfg: { sound: false } } }); u.B.commit([box(8000, 6000)]); u.key('t'); for (const k of ['pointermove', 'pointerdown', 'pointerup']) u.pointer(k, u.at(1500, 3000)); const take = (x) => u.$$('#offer button').find((b) => b.textContent === x).click(); take('Copy Ground up'); take('Leave it'); assert.equal(u.B.S.doc.levels.length, 1); assert.equal(u.B.S.level, 'L0', 'taken back, the level before is in hand');
});
