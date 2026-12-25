// What an office would send back: found in a review of Build by eight architects' roles in December 2026. One test to each fault.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, migrate, byId } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { draw, SCALES, pickScale } from '../src/drawings.js'; import { sheets, eachSheet, pdf, dxf } from '../src/paper.js'; import { ifc, guid } from '../src/ifc.js'; import { openings } from '../src/schedule.js'; import { roomPts, roomSize, roomTo } from '../src/room.js'; import { systemPrompt, context } from '../src/ai.js';
import { make, near, wasm } from './helpers.mjs';

const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, dr = (r, id, o) => draw(r.model, r.bodies, wasm, id, { scale: 50, ...o });
const house = (w = 8000, d = 6000, ...more) => run(emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [w, 0], [w, d], [0, d]] }, { op: 'add', type: 'slab' }, ...more);
const guids = (s, cls) => new Map([...s.matchAll(new RegExp(`=IFC${cls}\\('([^']+)',#\\d+,'([^']*)'`, 'g'))].map((m) => [m[2], m[1]]));
const all = (s) => new Set([...s.matchAll(/=IFC[A-Z]+\('([0-9A-Za-z_$]{22})',#/g)].map((m) => m[1]));

test('1. the ground has its own height: a raised floor stands on a plinth, and a basement stays under it', () => {
  const up = make(run(house(), { op: 'set_level', id: 'L0', elev: 600 })), e = dr(up, 'elev-south'), G = e.items.filter((i) => i.layer === 'GROUND'); assert.deepEqual(G.map((i) => i.pts[0][1]), [0]); assert.ok(e.items.some((i) => i.k === 'text' && i.s === 'Outside  +0.00') && e.items.some((i) => i.s === 'Ground  +0.60'));
  assert.ok(e.items.some((i) => i.layer === 'WALL' && Math.min(...i.pts.map((p) => p[1])) < 1), 'the wall reaches the ground'); const pl = up.bodies.filter((b) => b.role === 'plinth'); assert.equal(pl.length, 4); assert.ok(near(pl.reduce((s, b) => s + b.volume, 0) / 1e9, 28 * 0.23 * 0.6), 'length on the centre line x thickness x 0.6 m'); assert.equal(make(house()).bodies.filter((b) => b.role === 'plinth').length, 0);
  const cellar = make(run(house(), { op: 'set_level', id: 'L0', elev: -2800, height: 2800, name: 'Basement' }, { op: 'copy_level', from: 'L0', name: 'Ground' })), s = dr(cellar, 'elev-south'); assert.equal(cellar.model.levels[1].elev, 0); assert.ok(s.items.every((i) => i.k === 'text' || i.layer === 'DIM' || i.pts.every((p) => p[1] > -1)), 'nothing under the ground on an elevation');
  const c = dr(cellar, 'sect-long').items.filter((i) => i.layer === 'GROUND').map((i) => i.pts.map((p) => Math.round(p[0]))); assert.equal(c.length, 2); assert.deepEqual([c[0][1], c[1][0]], [-115, 8115], 'the earth stops at the basement walls'); assert.deepEqual(cellar.errors, []);
  const porch = make(run(house(), { op: 'add', type: 'column', at: [4000, -2000] }, { op: 'add', type: 'column', at: [4000, 3000] }, { op: 'set_level', id: 'L0', elev: 600 })); assert.deepEqual(['c1', 'c2'].map((k) => Math.round(porch.body(k).bbox.min[2])), [0, 600], 'a porch column stands on the ground, one inside on the floor');
  assert.match(make(run(house(), { op: 'set_level', id: 'L0', elev: 3000 })).model.notes.join(), /3\.00 m above the ground/); assert.equal(make(run(house(), { op: 'set_site', ground: -450 })).model.levels[0].walls[0].down, 450);
});
test('2. a stair comes out on a flat roof, through an opening, at the top of the roof', () => {
  const st = { op: 'add', type: 'stair', at: [2000, 3000], w: 1000, tread: 270 }, roof = { op: 'add', type: 'roof', kind: 'flat', overhang: 0, t: 150 };
  for (const [d, top] of [[house(8000, 6000, { op: 'add_level' }, roof, st), 3000], [house(8000, 6000, roof, st), 3150]]) { // with a terrace level above, and with nothing above but the roof
    const r = make(d), t = r.model.byId.get('t1'), R = r.model.byId.get('r1'), b = r.body('r1'); assert.deepEqual(r.errors, []); assert.ok(near(t.z1, top) && near(R.z0 + R.t, top), `${t.z1} ${R.z0 + R.t}`); assert.ok(!r.model.notes.some((n) => /t1 has no/.test(n)));
    const foot = (t.foot[1][0] - t.foot[0][0]) * 1000; assert.ok(near(b.volume, (8230 * 6230 - Math.abs(foot)) * 150), 'the opening is cut'); const hit = b.manifold.intersect(r.body('t1').manifold); assert.ok(hit.volume() < 2000, 'nothing of the stair is in the slab ' + hit.volume()); hit.delete();
  }
  const g = make(run(house(8000, 6000, roof, st), { op: 'add', type: 'railing', around: 't1' })); assert.ok(near(g.body('g1').bbox.min[2], 3150), 'its railing stands on the roof'); assert.match(make(house(8000, 6000, { op: 'add', type: 'roof' }, st)).model.notes.join(), /no level or flat roof/);
});
test('3. a mark belongs to its size for good', () => {
  let d = house(12000, 6000, ...[1500, 4500, 7500].map((at) => ({ op: 'add', type: 'window', wall: 'w1', at })), { op: 'add', type: 'window', wall: 'w3', at: 2000, w: 600, h: 600 }, { op: 'add', type: 'door', wall: 'w1', at: 10000 }); const M = (x) => Object.fromEntries(x.elements.filter((e) => e.mark).map((e) => [e.id, e.mark]));
  assert.deepEqual(M(d), { n1: 'W1', n2: 'W1', n3: 'W1', n4: 'W2', d1: 'D1' });
  let e = run(d, ...[4000, 6000, 8000, 10000].map((at) => ({ op: 'add', type: 'window', wall: 'w3', at, w: 900 }))); assert.deepEqual([M(e).n1, M(e).n4, M(e).n5], ['W1', 'W2', 'W3'], 'more of a new size do not push the others down'); assert.deepEqual(openings(make(e).model, 'window').map((o) => [o.mark, o.count]), [['W1', 3], ['W2', 1], ['W3', 4]]);
  e = run(e, { op: 'remove', id: 'n4' }, { op: 'add', type: 'window', wall: 'w3', at: 2000, w: 500, h: 500 }); assert.ok(!Object.values(M(e)).includes('W2')); assert.equal(M(e).n9, 'W4', 'a mark that is gone is not given out again');
  e = run(d, { op: 'set', id: 'n1', set: { w: 1800 } }); assert.deepEqual([M(e).n1, M(e).n2], ['W3', 'W1'], 'one of three changed: it gets its own'); e = run(d, ...['n1', 'n2', 'n3'].map((id) => ({ op: 'set', id, set: { w: 1800 } }))); assert.deepEqual([M(e).n1, M(e).n3], ['W1', 'W1'], 'all three changed: the mark goes with them');
  assert.deepEqual([...new Set(sample('house').elements.filter((x) => x.type === 'window').map((x) => x.mark))].sort((a, b) => a.slice(1) - b.slice(1)).at(-1), 'W' + new Set(sample('house').elements.filter((x) => x.type === 'window').map((x) => x.mark)).size, 'and none is skipped');
  const pl = dr(make(d), 'plan-L0').items.filter((i) => i.layer === 'MARK' && i.k === 'text').map((i) => i.s).sort(); assert.deepEqual(pl, ['D1', 'W1', 'W1', 'W1', 'W2'], 'and the plan shows them');
  const rep = make(run(house(12000), { op: 'add', type: 'window', wall: 'w1', at: 1500, w: 900 }, { op: 'add', type: 'repeat', ids: ['n1'], n: 4, dx: 2000 })); assert.deepEqual(openings(rep.model, 'window').map((o) => [o.mark, o.count]), [['W1', 4]]);
});
test('4. IFC ids outlive a new name, a moved wall and another room', () => {
  const r = make(sample('house')), a = ifc(r.model, r.bodies), out = (d) => { const m = make(d); return ifc(m.model, m.bodies); }, d = r.model.doc; assert.deepEqual([...all(out(run(d, { op: 'set_project', name: 'Rao residence' })))], [...all(a)]);
  const b = out(run(d, { op: 'push', id: 'w5', face: 'right', by: 2000, stack: true }, { op: 'name_room', at: [2200, 1200], name: 'Powder', instead: r.model.levels[0].rooms.find((q) => q.name === 'Bath').tag.at })); assert.deepEqual([...all(b)].filter((x) => !all(a).has(x)), [], 'nothing is new when nothing was added');
  assert.notEqual(guids(ifc(make(sample('house')).model, r.bodies), 'WALL').get('Wall w1'), guids(a, 'WALL').get('Wall w1'), 'another building has other ids'); const old = { ...structuredClone(d), v: 2 }; delete old.uid; assert.equal(guids(out(migrate(old)), 'WALL').get('Wall w1'), guid('Two-storey house|w1'), 'a file from before keeps the ids it was exported with');
});
test('5 and 6. every opening in IFC is joined to its wall, and doors swing the way they are drawn', () => {
  const r = make(sample('house')), s = ifc(r.model, r.bodies), n = (c) => (s.match(new RegExp(`=IFC${c}\\(`, 'g')) || []).length, O = r.model.items.filter((o) => o.host); assert.equal(n('OPENINGELEMENT'), O.length); assert.equal(n('RELVOIDSELEMENT'), O.length); assert.equal(n('RELFILLSELEMENT'), n('DOOR') + n('WINDOW')); assert.ok(/'Reference','SweptSolid'/.test(s), 'a wall that is cut already names its openings as reference shapes');
  let d = house(8000, 6000); [['start', 'left'], ['end', 'left'], ['start', 'right'], ['end', 'right']].forEach(([hinge, side], i) => { d = run(d, { op: 'add', type: 'door', wall: 'w1', at: 1000 + i * 1800, hinge, side }); }); const m = make(d), t = ifc(m.model, m.bodies), got = Object.fromEntries([...t.matchAll(/=IFCDOOR\([^;]*?'(d\d)',[\d.]+,[\d.]+,\.DOOR\.,\.(\w+)\./g)].map((x) => [x[1], x[2]]));
  // walking through the door the way it opens, the hinge is on the left of d1 and d4
  assert.deepEqual(got, { d1: 'SINGLE_SWING_LEFT', d2: 'SINGLE_SWING_RIGHT', d3: 'SINGLE_SWING_RIGHT', d4: 'SINGLE_SWING_LEFT' });
  const L = new Map([...t.matchAll(/^#(\d+)=(.*);$/gm)].map((x) => [x[1], x[2]])), at = (id) => { const door = [...L.values()].find((v) => v.startsWith('IFCDOOR') && v.includes(`'${id}'`)), pl = L.get(/,\$,\$,#(\d+),/.exec(door)[1]), ax = L.get(/,#(\d+)\)/.exec(pl)[1]).match(/#(\d+)/g).map((q) => L.get(q.slice(1))); return ax.map((v) => v.match(/\(\((.*)\)\)/)[1].split(',').map(Number)); };
  assert.deepEqual(at('d1').map((v) => v.map((x) => x + 0)), [[550, 0, 0], [0, 0, 1], [1, 0, 0]]); assert.deepEqual(at('d3')[2].map((x) => x + 0), [-1, 0, 0], 'its own y axis points the way it opens');
});
test('7. names in any script reach the PDF and the DXF', () => {
  const name = 'రావు గృహం', d = run(sample('studio'), { op: 'set_project', name }, { op: 'name_room', at: [2000, 2500], name: 'बैठक', instead: sample('studio').rooms[0].at }), r = make(d), seen = [], bits = new Uint8Array(20 * 8).fill(255, 40, 90), ink = (s, bold) => { seen.push(s); return { px: 8, w: 64, h: 20, x: 2, base: 14, adv: 60, bits }; };
  const s = pdf(sheets(r.model, r.bodies, wasm, { size: 'A3' }), name, { ink }), x = Number(/startxref\n(\d+)/.exec(s)[1]); assert.ok(seen.includes(name) && seen.includes('बैठक')); assert.equal(new Set(seen).size, seen.length, 'each piece of writing is stored once'); assert.ok(s.includes('/ImageMask true') && s.includes('/ActualText <FEFF0C30')); s.slice(x).split('\n').slice(3).filter((l) => / n $/.test(l)).forEach((l, i) => assert.ok(s.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj`)));
  assert.ok(/\/Title <FEFF/.test(s)); assert.ok(!/\(\?+/.test(s), 'no question marks'); assert.ok(pdf([{ size: [10, 10], items: [{ k: 'text', at: [1, 1], s: 'Rao’s – house', size: 3 }] }]).includes('(Rao\\222s \\226 house)')); assert.ok([...s].every((c) => c.charCodeAt(0) < 256));
  const t = dxf([dr(r, 'plan-L0')]); assert.ok(t.includes('\\U+092C\\U+0948\\U+0920\\U+0915')); assert.ok(/^[\x00-\x7f]*$/.test(t)); assert.ok(!/\?/.test(t));
});
test('8. a number is never used twice', () => {
  let d = house(12000, 6000, ...[2000, 5000, 8000].map((at) => ({ op: 'add', type: 'window', wall: 'w1', at }))); d = run(d, { op: 'remove', id: 'n3' }); d = run(d, { op: 'add', type: 'window', wall: 'w1', at: 10000 }); assert.deepEqual(d.elements.filter((e) => e.type === 'window').map((e) => e.id), ['n1', 'n2', 'n4']);
  const old = structuredClone(d); delete old.last; old.v = 2; let o = run(migrate(old), { op: 'remove', id: 'n4' }); o = run(o, { op: 'add', type: 'window', wall: 'w1', at: 8000 }); assert.ok(byId(o, 'n5'), 'in a file from before too'); d = run(d, { op: 'add_level' }, { op: 'remove_level', id: 'L1' }, { op: 'add_level' }); assert.deepEqual(d.levels.map((l) => [l.id, l.name]), [['L0', 'Ground'], ['L2', 'First']]);
  d = run(d, { op: 'clear' }, { op: 'add', type: 'wall', a: [0, 0], b: [3000, 0] }); assert.equal(d.elements[0].id, 'w5'); assert.deepEqual(migrate(structuredClone(d)), d); assert.match(systemPrompt(), /last_ids/); assert.equal(context(make(d).model).last_ids.w, 5);
});
test('9. a typed room size is the clear size inside its walls', () => {
  const area = (d) => make(d).model.levels[0].rooms.map((r) => Number(r.area.toFixed(3))).sort((a, b) => b - a), ctx = (d, by = 'left', t = 230, below = []) => ({ by, t, walls: d ? make(d).model.levels[0].walls : [], below }), room = (d, a, dir, size, c) => run(d, { op: 'add_walls', closed: true, t: c.t, pts: roomPts(a, roomTo(a, dir, size, c), c) });
  const d = room(emptyDoc(), [0, 0], [1, 1], [6000, 4000], ctx()); assert.deepEqual(area(d), [24]); assert.deepEqual(d.elements[0].a, [-115, -115]);
  const c = ctx(d, 'left', 115), e = room(d, [6115, -115], [1, 1], [3000, 2500], c); assert.deepEqual(area(e), [24, 7.5], 'a room beside it shares the wall, and is still 3 x 2.5 m clear'); assert.equal(e.elements.length, 7); const f = roomTo([6115, -115], [1, 1], [3000, 2500], c); assert.deepEqual(roomSize([6115, -115], f, c), [3000, 2500], 'and that is what the size box says');
  assert.deepEqual(area(room(emptyDoc(), [0, 0], [1, 1], [6000, 4000], ctx(null, 'centre'))), [21.753]); assert.deepEqual(roomPts([0, 0], [6000, 4000], ctx(null, 'right')), [[115, 115], [5885, 115], [5885, 3885], [115, 3885]]);
  assert.deepEqual(roomTo([0, 0], [1, 1], [6000, 4000], ctx(d)), [6115, 4115], 'it comes out at walls that are there: those are its sides');
  const up = { by: 'left', t: 230, walls: [], below: make(d).model.levels[0].walls }; assert.deepEqual(roomPts([-115, -115], [6115, 4115], up), [[-115, -115], [6115, -115], [6115, 4115], [-115, 4115]], 'over the walls below, walls stand on walls');
});
test('10. drawings are to scales on a scale rule, and plans show where the sections are cut', () => {
  assert.deepEqual(SCALES, [20, 50, 100, 200, 500, 1000]); assert.equal(pickScale(12000, 8000, 180, 120), 100); const r = make(sample('house')); for (const size of ['A3', 'A2', 'A1']) for (const p of sheets(r.model, r.bodies, wasm, { size })) assert.ok(SCALES.includes(p.scale));
  const p = dr(r, 'plan-L0'), T = p.items.filter((i) => i.layer === 'SECTION'), cut = T.filter((i) => i.w === 0.7).map((i) => i.pts), A = dr(r, 'sect-long').pos, B = dr(r, 'sect-cross').pos; assert.deepEqual(T.filter((i) => i.k === 'text').map((i) => i.s), ['A', 'A', 'B', 'B']); assert.ok(cut.slice(0, 2).every((l) => l.every((q) => q[1] === A)) && cut.slice(2).every((l) => l.every((q) => q[0] === B)), 'on the line the section is cut on');
});
test('a set is drawn in steps, and drawing it again at another scale does not work it out again', () => {
  const r = make(sample('house')), it = eachSheet(r.model, r.bodies, wasm, { size: 'A2' }); const steps = [...it].map((x) => x?.title || '-'); assert.deepEqual(steps, ['-', '-', 'Plans', '-', '-', '-', '-', 'Elevations', '-', '-', 'Sections']); dr(r, 'elev-north', { scale: 100 }); const a = JSON.stringify(dr(r, 'elev-north', { scale: 20 }).items); assert.equal(JSON.stringify(dr(make(r.model.doc), 'elev-north', { scale: 20 }).items), a, 'the same as from scratch');
});
