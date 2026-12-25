// What leaves Build is whole, or says what is missing.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { draw, drawingList } from '../src/drawings.js'; import { sheets, drawingPage, pageSvg, dxf } from '../src/paper.js'; import { ifc } from '../src/ifc.js'; import { totals, csv, rooms } from '../src/schedule.js'; import { objFiles } from '../src/meshfile.js'; import { notesOn, missing } from '../src/resolve.js';
import { make, near, wasm } from './helpers.mjs';
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc, box = (x, y, w, d) => ({ op: 'add_walls', closed: true, pts: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]] }), vol = (r, id) => r.bodies.filter((b) => b.id === id).reduce((s, b) => s + b.volume, 0) / 1e9;

test('elevations are called by what they face, wherever north is', () => {
  const T = (north) => { const r = make(run(sample('studio'), { op: 'set_site', north })); return drawingList(r.model).filter((x) => x.id.startsWith('elev')).map((x) => [x.title, draw(r.model, r.bodies, wasm, x.id).title.replace(' elevation', '')]); };
  assert.deepEqual(T(0).map((x) => x[0]), ['South', 'East', 'North', 'West']); assert.deepEqual(T(90).map((x) => x[0]), ['East', 'North', 'West', 'South']); assert.deepEqual(T(45).map((x) => x[0]), ['South-east', 'North-east', 'North-west', 'South-west']); for (const n of [0, 45, 90, 200]) for (const [a, b] of T(n)) assert.equal(a, b);
});
test('every block has its floor and its roof, and the walls under them stay whole', () => {
  for (const kind of ['flat', 'gable', 'hip', 'shed']) {
    const two = [box(0, 0, 8000, 6000), { op: 'add', type: 'slab' }, { op: 'add', type: 'roof', kind }], one = make(run(emptyDoc(), ...two)), small = make(run(emptyDoc(), box(12000, 0, 3000, 3000), ...two.slice(1))), r = make(run(emptyDoc(), two[0], box(12000, 0, 3000, 3000), ...two.slice(1))); assert.deepEqual(r.errors, []);
    for (const id of ['s1', 'r1']) assert.ok(near(vol(r, id), vol(one, id) + vol(small, id), 1e-4), `${kind} ${id}`); assert.ok(near(vol(r, 'w5'), vol(small, 'w1'), 1e-4), kind + ' wall'); assert.deepEqual(r.model.byId.get('w5').outer, [-1]);
  }
  const d = run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'add', type: 'wall', a: [12000, 0], b: [16000, 0] }, { op: 'add', type: 'slab' }), r = make(d); assert.equal(r.bodies.filter((b) => b.id === 's1').length, 1, 'a garden wall gets no floor');
  const odd = make(run(emptyDoc(), box(0, 0, 9000, 8000), { op: 'add_walls', closed: true, pts: [[20000, 0], [26000, 0], [23000, 2000], [26000, 5000], [20000, 5000]] }, { op: 'add', type: 'roof', kind: 'hip' })); assert.ok(vol(odd, 'r1') > 10, 'one that cannot be made does not take the other along'); assert.match(missing(odd.model), /Part of roof r1/); const p = draw(odd.model, odd.bodies, wasm, 'plan-L0'); assert.ok(p.box.max[0] > 26000);
  const up = make(run(emptyDoc(), box(0, 0, 8000, 6000), box(12000, 0, 6000, 6000), { op: 'add', type: 'roof', kind: 'gable', pitch: 40 }, { op: 'add', type: 'dormer', roof: 'r1', at: [15000, 500], h: 900 })); assert.deepEqual(up.errors, [], 'a dormer on the second block');
});
const nine = () => { const ops = []; for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) ops.push(box(i * 3000, j * 3000, 3000, 3000)); return make(run(emptyDoc(), ...ops)); };
test('a long room list goes on to more sheets, with every room once and inside the paper', () => {
  const r = nine(), rows = rooms(r.model).map((x, i) => [`Room no ${i + 1}`, '8.0 m²', 'Ground']); assert.equal(rows.length, 96); for (const size of ['A3', 'A2', 'A1']) { const P = sheets(r.model, r.bodies, wasm, { size, rows }), T = P.flatMap((p) => p.items.filter((i) => i.k === 'text' && /^Room no/.test(i.s)).map((i) => i.s)); assert.deepEqual([...T].sort(), rows.map((x) => x[0]).sort(), size); assert.equal(P.at(-1).title, 'Rooms'); assert.ok(P.at(-1).items.some((i) => i.s?.startsWith(`Sheet ${P.length}`))); for (const p of P) for (const i of p.items) if (i.k === 'text') assert.ok(i.at[1] > 5 && i.at[1] < p.size[1] && i.at[0] < p.size[0]); }
  assert.equal(sheets(r.model, r.bodies, wasm, { size: 'A2', rows: rows.slice(0, 40) }).length, 3);
});
test('a part that cannot be built is named in every file', () => {
  const r = make(run(emptyDoc(), { op: 'add_walls', closed: true, pts: [[0, 0], [8000, 0], [5000, 3000], [8000, 7000], [0, 7000]] }, { op: 'add', type: 'roof', kind: 'hip' })); assert.deepEqual(r.model.unbuilt.map((u) => u.label), ['Roof r1']); const has = (s) => assert.ok(/Not included, because it cannot be built: Roof r1/.test(s), String(s).slice(0, 80));
  for (const p of sheets(r.model, r.bodies, wasm, { size: 'A3' })) has(p.items.filter((i) => i.k === 'text' && i.size === 2.2).map((i) => i.s).join(' ')); const d = draw(r.model, r.bodies, wasm, 'plan-L0'); has(d.note); has(dxf([d])); assert.ok(pageSvg(drawingPage(d)).includes('Roof r1')); has(ifc(r.model, r.bodies)); has(csv(r.model, r.bodies)); has(objFiles(r.bodies, 'x', missing(r.model))[0][1]);
  const e = make(run(emptyDoc(), { op: 'add', type: 'roof' }, { op: 'add', type: 'column', at: [0, 0] })); assert.match(missing(e.model), /no walls to follow/); const ok = make(sample('house')); assert.equal(missing(ok.model), ''); assert.ok(!/Not included/.test(ifc(ok.model, ok.bodies) + csv(ok.model, ok.bodies)));
});
test('a free-standing core counts once in the built area and is no part of the room round it', () => {
  const r = make(run(emptyDoc(), box(0, 0, 12000, 10000), box(4000, 4000, 3000, 3000))), l = r.model.levels[0]; assert.ok(near(totals(r.model).built, 12.23 * 10.23)); const big = l.rooms[0]; assert.ok(near(big.area, 11.77 * 9.77 - 3.23 * 3.23)); const s = ifc(r.model, r.bodies); assert.equal((s.match(/IFCARBITRARYPROFILEDEFWITHVOIDS/g) || []).length, 1); assert.equal((s.match(/=IFCSPACE\(/g) || []).length, 2);
});
test('an OBJ comes with the material file it names', () => {
  const r = make(sample('house')), F = new Map(objFiles(r.bodies, 'Rao house, Ünit 2')), o = F.get('Rao house, Ünit 2.obj'), lib = /^mtllib (\S+)$/m.exec(o)[1]; assert.ok(F.has(lib), lib); const made = new Set([...F.get(lib).matchAll(/^newmtl (\w+)$/gm)].map((m) => m[1])); for (const [, m] of o.matchAll(/^usemtl (\w+)$/gm)) assert.ok(made.has(m), m); assert.ok(objFiles(r.bodies, 'గృహం').length === 2);
});
test('a note reaches the parts it is about', () => {
  const r = make(run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'set_level', id: 'L0', elev: 1600 })); for (const id of ['w1', 'w2', 'w3', 'w4']) assert.match(notesOn(r.model, [id]).join(), /stands 1\.60 m above the ground/); const c = make(run(emptyDoc(), box(0, 0, 8000, 6000), { op: 'add', type: 'door', wall: 'w1', at: 450, id: 'study-door' })); assert.equal(notesOn(c.model, ['study-door']).length, 1); assert.equal(notesOn(c.model, ['w3']).length, 0);
});
