import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps } from '../src/doc.js'; import { sample } from '../src/samples.js'; import { draw, drawingList } from '../src/drawings.js'; import { sheets, pageSvg, drawingPage, pdf, dxf } from '../src/paper.js'; import { ifc, guid } from '../src/ifc.js'; import { rooms, openings, materials, csv } from '../src/schedule.js'; import { sunAt, sunVector, daylight, sunHours } from '../src/sun.js'; import { obj, stl } from '../src/meshfile.js'; import { systemPrompt, context, ask } from '../src/ai.js';
import { make, near, wasm } from './helpers.mjs';
const H = make(sample('house')), S = make(sample('studio')), dr = (r, id, o) => draw(r.model, r.bodies, wasm, id, { scale: 50, ...o }), solid = (d) => d.items.filter((i) => i.k === 'line' && i.layer !== 'HATCH');

test('a plan cuts what stands at 1.2 m: poché area = wall length × thickness, less the openings', () => {
  const d = dr(S, 'plan-L0'), A = (l) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2e6; const got = d.items.filter((i) => i.k === 'fill').flatMap((i) => i.loops).reduce((s, l) => s + A(l), 0);
  const want = S.model.levels[0].walls.reduce((s, w) => s + A(w.poly) - w.openings.filter((o) => o.z0 < 1200 && o.z1 > 1200).reduce((t, o) => t + o.w * w.t / 1e6, 0), 0); assert.ok(near(got, want, 1e-3), `${got} ${want}`);
  assert.ok(d.items.some((i) => i.k === 'text' && i.s === 'Living')); assert.ok(d.items.some((i) => i.layer === 'DIM' && i.s === '6.23'), 'overall size');
});
test('elevations show only what is in front: a box hides the box behind it', () => {
  const v = (y, x0, x1, h) => ({ op: 'add', type: 'volume', pts: [[x0, y], [x1, y], [x1, y + 1000], [x0, y + 1000]], h }), r = make(applyOps(emptyDoc(), [v(0, 0, 4000, 3000), v(5000, 1000, 3000, 2000), v(5000, 6000, 7000, 2000)]).doc), s = solid(dr(r, 'elev-south')).filter((i) => i.layer === 'VOLUME'), xs = (l) => new Set(l.flatMap((i) => i.pts.map((p) => Math.round(p[0]))));
  assert.deepEqual([...xs(s)].sort((a, b) => a - b), [0, 4000, 6000, 7000]); const n = solid(dr(r, 'elev-north')).filter((i) => i.layer === 'VOLUME'); assert.ok(xs(n).has(-1000) && xs(n).has(-3000), 'from the other side the small box is in front');
});
test('a line behind is cut where it goes out of sight', () => {
  const v = (y, x0, x1, h) => ({ op: 'add', type: 'volume', pts: [[x0, y], [x1, y], [x1, y + 1000], [x0, y + 1000]], h }), r = make(applyOps(emptyDoc(), [v(0, 0, 4000, 3000), v(5000, -1000, 6000, 2000)]).doc), top = solid(dr(r, 'elev-south')).filter((i) => i.pts.every((p) => Math.abs(p[1] - 2000) < 1)).map((i) => i.pts.map((p) => Math.round(p[0]) + 0).sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(top, [[-1000, 0], [4000, 6000]]);
});
test('every drawing of the samples has marks, finite numbers and no interior showing through a closed face', () => {
  for (const r of [H, S]) for (const { id } of drawingList(r.model)) { const d = dr(r, id); assert.ok(d.items.length > 15, id); for (const i of d.items) for (const p of i.k === 'fill' ? i.loops.flat() : i.k === 'text' ? [i.at] : i.pts) assert.ok(p.every(Number.isFinite)); }
  assert.ok(!solid(dr(H, 'elev-south')).some((i) => i.layer === 'STAIR'));
});
test('a section shows the stair cut and the floors', () => { const d = dr(H, 'sect-long'), f = new Set(d.items.filter((i) => i.k === 'fill').map((i) => i.layer)); assert.ok(['WALL', 'FLOOR', 'ROOF', 'STAIR'].every((l) => f.has(l)), [...f].join()); });
test('a sheet has the largest usual scale that fits, and as many drawings as still fill it', () => {
  const at = (k, size) => { const r = make(sample(k)); return sheets(r.model, r.bodies, wasm, { size, rows: [['x', 'y', 'z']] }); }, says = (P) => P.map((p) => [p.title, p.scale]);
  assert.deepEqual(says(at('house', 'A3')), [['Plans', 100], ['Elevations', 100], ['Sections', 100]]); assert.deepEqual(says(at('house', 'A2')), [['Ground floor plan', 50], ['First floor plan', 50], ['Elevations 1', 50], ['Elevations 2', 50], ['Sections', 50]]); assert.deepEqual(says(at('house', 'A1')), [['Plans', 50], ['Elevations', 50], ['Sections', 50]]);
  const p = at('house', 'A2')[0], X = p.items.filter((i) => i.k === 'line' && i.pts.every((q) => q[1] > 52)).flatMap((i) => i.pts.map((q) => q[0])), gaps = [Math.min(...X), 594 - Math.max(...X)]; assert.ok(Math.abs(gaps[0] - gaps[1]) < 2, `the same white at both sides: ${gaps}`); const n = p.items.find((i) => i.s === 'N'); assert.ok(n.size >= 3.4 && n.at[1] < 52, 'north stands in the strip under the plan, clear of it');
});
test('sheets fit their paper; the PDF offsets are exact; SVG escapes names', () => {
  const d = structuredClone(H.model.doc); d.name = 'A <b> & "c"'; const r = make(d), P = sheets(r.model, r.bodies, wasm, { size: 'A2', rows: [['x', 'y', 'z']] }); assert.deepEqual(P.map((p) => p.title), ['Ground floor plan', 'First floor plan', 'Elevations 1', 'Elevations 2', 'Sections']); for (const p of P) for (const i of p.items) for (const q of i.k === 'fill' ? i.loops.flat() : i.k === 'text' ? [i.at] : i.pts) assert.ok(q[0] > 0 && q[0] < 594 && q[1] > 0 && q[1] < 420);
  const s = pdf(P, 'x'), x = Number(/startxref\n(\d+)/.exec(s)[1]); assert.ok(s.slice(x).startsWith('xref')); s.slice(x).split('\n').slice(3).filter((l) => / n $/.test(l)).forEach((l, i) => assert.ok(s.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj`))); assert.ok(pageSvg(P[0]).includes('A &lt;b&gt; &amp;')); assert.ok(!/NaN|undefined/.test(s + pageSvg(P[0])));
});
test('DXF: pairs of code and value, every layer declared', () => { const t = dxf([dr(S, 'plan-L0')]).trimEnd().split('\r\n'); assert.equal(t.length % 2, 0); const lay = new Set(), used = new Set(); for (let i = 0; i < t.length; i += 2) { assert.match(t[i], /^\d+$/); if (t[i] === '0' && t[i + 1] === 'LAYER') lay.add(t[i + 3]); if (t[i] === '8') used.add(t[i + 1]); } for (const u of used) assert.ok(lay.has(u), u); assert.equal(t.at(-1), 'EOF'); });
test('IFC: unique ids, no dangling references, the right classes, stable between exports', () => {
  const s = ifc(H.model, H.bodies), ids = new Set([...s.matchAll(/^#(\d+)=/gm)].map((m) => m[1])); for (const m of s.replace(/'(?:[^']|'')*'/g, '').matchAll(/#(\d+)/g)) assert.ok(ids.has(m[1])); const g = [...s.matchAll(/^#\d+=IFC(?!PERSON)[A-Z]+\('([0-9A-Za-z_$]{22})',#/gm)].map((m) => m[1]); assert.equal(new Set(g).size, g.length); assert.ok(g.every((x) => '0123'.includes(x[0])));
  const n = (c) => (s.match(new RegExp(`=IFC${c}\\(`, 'g')) || []).length; assert.deepEqual(['WALL', 'DOOR', 'WINDOW', 'SLAB', 'ROOF', 'STAIR', 'SPACE', 'BUILDINGSTOREY'].map(n), [18, 6, 16, 2, 1, 1, 8, 2]); assert.equal(s, ifc(H.model, H.bodies)); assert.equal(guid('a').length, 22); assert.ok(!/NaN|undefined|Infinity/.test(s.replace(/'[0-9A-Za-z_$]{22}'/g, ''))); // an id is random letters, and may spell NaN
});
test('schedules count what is there and flag rooms under target', () => {
  assert.equal(openings(H.model, 'window').reduce((s, w) => s + w.count, 0), 16); assert.equal(openings(H.model, 'door').reduce((s, w) => s + w.count, 0), 8); const d = applyOps(sample('studio'), [{ op: 'set_targets', habitable: 25 }, { op: 'remove', ids: ['n1', 'n2'] }]).doc, r = rooms(make(d).model)[0]; assert.equal(r.flags.length, 2); assert.match(csv(H.model, H.bodies), /Living,habitable,32\.04/); assert.ok(materials(H.bodies)[0].volume > 50);
});
test('the sun: published positions, sunrise and sunset', () => {
  // NREL SPA paper (Reda and Andreas 2004), 17 Oct 2003 12:30:30 at 39.742476 N 105.1786 W, UTC-7: zenith 50.11162°, azimuth 194.34024°
  const s = sunAt({ y: 2003, m: 10, d: 17 }, 12 + 30.5 / 60, { lat: 39.742476, lon: -105.1786, tz: -7 }); assert.ok(Math.abs(90 - s.altitude - 50.11162) < 0.05, String(90 - s.altitude)); assert.ok(Math.abs(s.azimuth - 194.34024) < 0.05, String(s.azimuth));
  const l = daylight({ y: 2026, m: 12, d: 22 }, { lat: 51.5, lon: -0.12, tz: 0 }); assert.ok(Math.abs(l.rise - 8.07) < 0.05 && Math.abs(l.set - 15.9) < 0.05); assert.equal(daylight({ y: 2026, m: 12, d: 22 }, { lat: 80, lon: 0, tz: 0 }), null); assert.ok(near(Math.hypot(...sunVector(s, 30)), 1));
});
test('sun on glass: south sees winter sun, north does not, and turning north moves it', () => {
  const day = { y: 2026, m: 12, d: 21 }, h = Object.fromEntries(sunHours(S.model, S.bodies, day).map((x) => [x.id, x.hours])); assert.ok(h.n1 > 9); assert.equal(h.n2, 0); const t = make(applyOps(sample('studio'), [{ op: 'set_site', north: 180 }]).doc), k = Object.fromEntries(sunHours(t.model, t.bodies, day).map((x) => [x.id, x.hours])); assert.equal(k.n1, 0); assert.ok(k.n2 > 9);
  const shade = make(applyOps(sample('studio'), [{ op: 'add', type: 'volume', pts: [[-3000, -3000], [9000, -3000], [9000, -1000], [-3000, -1000]], h: 9000 }]).doc); assert.ok(sunHours(shade.model, shade.bodies, day).find((x) => x.id === 'n1').hours < 2, 'a tall neighbour takes it away');
});
test('mesh files', () => { const n = S.bodies.reduce((s, b) => s + b.mesh.idx.length / 3, 0); assert.equal(stl(S.bodies).length, 84 + n * 50); assert.equal((obj(S.bodies).match(/^f /gm) || []).length, n); });
test('the model turn: refused ops go back with the reason, then the fixed ones land', async () => {
  const seen = [], call = async (cfg, msgs) => { seen.push(msgs.at(-1).content); return seen.length === 1 ? '```json\n{"explanation":"x","ops":[{"op":"add","type":"door","wall":"w9","at":1}]}\n```' : '{"explanation":"Added a door","ops":[{"op":"add","type":"door","wall":"w3","at":1000}]}'; };
  let doc = sample('studio'); const r = await ask({ cfg: {}, model: S.model, prompt: 'a door', call, tryApply: (ops) => { doc = applyOps(doc, ops).doc; return {}; } }); assert.match(seen[1], /no wall "w9"/); assert.equal(r.explanation, 'Added a door'); assert.ok(doc.elements.some((e) => e.type === 'door' && e.wall === 'w3'));
  await assert.rejects(ask({ cfg: {}, model: S.model, prompt: 'x', call: async () => 'sorry', tryApply: () => ({}) }), /refused/); assert.ok(systemPrompt().length < 16000); assert.equal(context(S.model).rooms.length, 2); assert.equal(context(S.model).elements.find((e) => e.id === 'w1').faces, 'S');
});
test('a level with nothing to see on its plan has none, and no drawing is ever without a size', () => {
  const box = { op: 'add_walls', closed: true, pts: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] }, of = (...o) => make(applyOps(emptyDoc(), o, { actor: 'user' }).doc), sq = [[1000, 1000], [3000, 1000], [3000, 3000], [1000, 3000]], plans = (r) => drawingList(r.model).filter((d) => d.id.startsWith('plan-')).map((d) => d.id), all = (r) => drawingList(r.model).map((d) => draw(r.model, r.bodies, wasm, d.id, { scale: 100 }));
  for (const [what, op, n] of [['a canopy over the cut', { op: 'add', type: 'volume', level: 'L1', pts: sq, z: 2400, h: 150 }, 1], ['a hole', { op: 'add', type: 'volume', level: 'L1', pts: sq, mode: 'cut', h: 500 }, 1], ['a low block', { op: 'add', type: 'volume', level: 'L1', pts: sq, h: 500 }, 2], ['a column', { op: 'add', type: 'column', level: 'L1', at: [1000, 1000] }, 2]]) {
    const r = of(box, { op: 'add_level' }, op), D = all(r); assert.equal(plans(r).length, n, what); for (const d of D) assert.ok([...d.box.min, ...d.box.max].every(Number.isFinite), `${what}: ${d.title}`); assert.doesNotMatch(dxf(D), /Infinity|NaN/, what); for (const d of D) assert.doesNotMatch(pageSvg(drawingPage(d)), /Infinity|NaN/, what);
  }
  const only = of({ op: 'add', type: 'volume', pts: sq, z: 2400, h: 150 }); assert.deepEqual(plans(only), []); assert.doesNotMatch(dxf([...all(only), draw(only.model, only.bodies, wasm, 'plan-L0', { scale: 100 })]), /Infinity|NaN/);
});
