// Words and sizes on paper that nothing runs through.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { draw, wideOf } from '../src/drawings.js'; import { sheets } from '../src/paper.js'; import { sample } from '../src/samples.js'; import { inside, bounds } from '../src/geom.js';
import { make, wasm } from './helpers.mjs';
const run = (d, ...o) => applyOps(d, o, { actor: 'user' }).doc, sq = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]];
/** The box a level line of words covers, and the boxes of all pieces of a line cut small. */
const at = (t, scale) => { const w = wideOf(t.s, t.size) * (t.bold ? 1.07 : 1) * scale, x = t.at[0] - (t.align === 'middle' ? w / 2 : t.align === 'end' ? w : 0); return [x, t.at[1], x + w, t.at[1] + t.size * 0.75 * scale]; }, through = (line, [x0, y0, x1, y1]) => line.pts.some((p, i) => { const q = line.pts[i + 1] || (line.closed && line.pts[0]); if (!q) return false; for (let k = 0; k <= 60; k++) { const a = p[0] + (q[0] - p[0]) * k / 60, b = p[1] + (q[1] - p[1]) * k / 60; if (a > x0 && a < x1 && b > y0 && b < y1) return true; } return false; });

test('the words of a room keep off the swings of its doors', () => {
  const d = run(emptyDoc(), { op: 'add_walls', closed: true, pts: sq(0, 0, 24000, 9000) }, { op: 'add_walls', pts: [[0, 6400], [24000, 6400]], t: 115 }, ...[2000, 6000, 10000, 12600, 15000, 19000].map((x) => ({ op: 'add', type: 'door', wall: 'w5', at: x, w: 1200 })), { op: 'name_room', at: [12000, 7600], name: 'Corridor' });
  for (const side of ['left', 'right']) for (const scale of [100, 200]) { const m = make(run(d, ...d.elements.filter((e) => e.type === 'door').map((e) => ({ op: 'set', id: e.id, set: { side } })))), P = draw(m.model, m.bodies, wasm, 'plan-L0', { scale }), doors = P.items.filter((i) => i.layer === 'DOOR'), words = P.items.filter((i) => i.layer === 'ROOM'); assert.ok(doors.length > 6 && words.length >= 4); assert.ok(doors.every((i) => !('hinge' in i))); for (const t of words) assert.ok(!doors.some((l) => through(l, at(t, scale))), `${t.s}, ${side}, 1:${scale}`); }
});
test('contours stop at the building and the neighbours and run through no word', () => {
  const pts = []; for (let x = -20; x <= 40; x += 4) for (let y = -20; y <= 40; y += 4) pts.push([x * 1000, y * 1000, x * 55 + y * 40 + 300 * Math.sin(x / 6)]); const near = [sq(21000, 0, 33000, 14000), sq(-12000, 2000, -8000, 6000)], m = make(run(sample('house'), { op: 'set_ground', grade: 'A', points: pts }, { op: 'set_plot', pts: sq(-5000, -6000, 18000, 16000), setbacks: [3000, 1500, 1500, 1500] }, ...near.map((pts) => ({ op: 'add_neighbour', pts, h: 9000 })))), P = draw(m.model, m.bodies, wasm, 'site', { scale: 200 }), C = P.items.filter((i) => i.layer === 'CONTOUR' && i.k === 'line');
  assert.ok(C.length > 20); for (const l of C) for (let i = 1; i < l.pts.length; i++) { const p = [0, 1].map((k) => (l.pts[i][k] + l.pts[i - 1][k]) / 2); assert.ok(![...near, ...m.model.levels[0].outlines].some((o) => inside(p, o)), `a contour inside an outline at ${p}`); }
  const words = P.items.filter((i) => i.k === 'text' && i.layer !== 'CONTOUR' && !i.rot); assert.ok(words.some((t) => t.s === '9.00 high') && words.some((t) => t.s === '23.00')); for (const t of words) assert.ok(!C.some((l) => through(l, at(t, 200))), t.s);
});
test('sizes too wide for their space stand in rows of their own, clear of each other', () => {
  const r = make(run(sample('house'), { op: 'set_project', units: 'ft' })); for (const scale of [96, 192]) for (const id of ['plan-L0', 'plan-L1']) {
    const P = draw(r.model, r.bodies, wasm, id, { scale }), T = P.items.filter((i) => i.layer === 'DIM' && i.k === 'text'), flat = T.filter((t) => !t.rot).map((t) => [t.s, at(t, scale)]), up = T.filter((t) => t.rot).map((t) => { const w = wideOf(t.s, t.size) * scale / 2, h = t.size * 0.75 * scale; return [t.s, [t.at[0] - h, t.at[1] - w, t.at[0], t.at[1] + w]]; }); assert.ok(flat.length > 8 && up.length > 8);
    for (const L of [flat, up]) for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const [a, b] = [L[i][1], L[j][1]]; assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `${id} 1:${scale}: ${L[i][0]} over ${L[j][0]}`); }
    const ticks = P.items.filter((i) => i.layer === 'DIM' && i.k === 'line' && Math.hypot(i.pts[1][0] - i.pts[0][0], i.pts[1][1] - i.pts[0][1]) < 4 * scale); for (const [s, b] of [...flat, ...up]) assert.ok(!ticks.some((l) => through(l, b)), `${id} 1:${scale}: ${s} over a stroke`);
    const rings = P.items.filter((i) => i.layer === 'MARK' && i.k === 'line').map((i) => bounds(i.pts)); for (const [s, b] of [...flat, ...up]) assert.ok(!rings.some((q) => b[0] < q.max[0] && b[2] > q.min[0] && b[1] < q.max[1] && b[3] > q.min[1]), `${s} over a mark`);
  }
});
test('the rooms get a sheet of their own where the sections would be a scale smaller beside them', () => {
  const rows = Array.from({ length: 18 }, (_, i) => [`Room ${i + 1}`, '49.2 m²', 'Ground']), long = make(run(emptyDoc(), { op: 'add_walls', closed: true, pts: sq(0, 0, 60000, 10000) }, { op: 'add', type: 'slab' }, { op: 'add', type: 'roof', kind: 'flat' })), S = sheets(long.model, long.bodies, wasm, { size: 'A3', rows }), of = (L, n) => L.find((s) => s.title === n), words = (s) => s.items.filter((i) => i.k === 'text').map((i) => i.s);
  assert.equal(of(S, 'Sections').scale, 200); assert.ok(!words(of(S, 'Sections')).includes('Room 1')); assert.deepEqual(['Rooms', 'Room 1', 'Room 18'].map((t) => words(of(S, 'Rooms')).includes(t)), [true, true, true]); assert.ok(!words(of(S, 'Rooms')).some((t) => /continued/.test(t)));
  const house = make(sample('house')), H = sheets(house.model, house.bodies, wasm, { size: 'A3', rows }); assert.equal(of(H, 'Rooms'), undefined, 'a house keeps them on one'); assert.ok(words(of(H, 'Sections')).includes('Room 18'));
});
