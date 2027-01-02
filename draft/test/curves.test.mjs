// Long and many curves: an offset of an offset, outlines of hundreds of points, near points, drawing beside contours and across a garden. All of it
// stays right and quick, and what takes long is done off the page's thread and can be stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act } from '../src/doc.js';
import { offsetClosed, offsetOpen, offsetOf } from '../src/edit.js';
import { grow, TooLong } from '../src/regions.js';
import { ringsOf, edgesOf, pointsOf, anchorsOf, fewer, around, crossings, away, at, arc, dist } from '../src/curves.js';
import { snapPoint } from '../src/geom.js';
import { smoothStroke, flattenTo } from '../src/shapes.js';
import { openPage } from './page.mjs';

const ink = { color: '#000000', width: 0.3, opacity: 1 }, closed = (anchors, rings) => ({ type: 'path', closed: true, anchors, ...(rings ? { rings } : {}) }), chance = (seed) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const timed = (f, ms, what) => { const t = performance.now(), r = f(), took = performance.now() - t; assert.ok(took < ms, `${what}: ${Math.round(took)} ms`); return r; };
/** Six smooth points round a bed `W` across, as the pen makes them. */
const bed = (W, k = 6) => Array.from({ length: k }, (_, i) => { const a = (-i / k) * 2 * Math.PI, r = W * (0.35 + 0.12 * Math.sin(3 * a + 1)), x = W / 2 + r * Math.cos(a), y = W / 2 + r * Math.sin(a), l = W / k, u = Math.sin(a), v = -Math.cos(a); return { x, y, ox: x + u * l, oy: y + v * l, ix: x - u * l, iy: y - v * l }; });
/** A traced outline: `n` points round a flower, each up to `rough` / 2 off. */
const traced = (n, rough, seed = 5) => { const R = chance(seed); return smoothStroke(Array.from({ length: n }, (_, i) => { const a = (-i / n) * 2 * Math.PI, r = 35 + 6 * Math.sin(5 * a) + (R() - 0.5) * rough; return [50 + r * Math.cos(a), 50 + r * Math.sin(a)]; }), 0, { closed: true }); };
/** Every place of an offset is as far from the outline as was asked. */
const rightly = (n, by, lists, slack) => { const E = ringsOf(n).flat(), P = lists.flatMap((a) => flattenTo(a, true, 0.005)), step = Math.max(1, Math.floor(P.length / 120)); for (let i = 0; i < P.length; i += step) { const d = Math.min(...E.map((e) => away(e, P[i]))); assert.ok(Math.abs(d - Math.abs(by)) < slack, `${d} at ${P[i]} for ${by}`); } };

test('an offset can be offset again and again, in and out, with few points and at once', () => {
  for (const [W, by] of [[2800, -300], [12000, -600], [12000, 600], [100, -5], [100, 8]]) { let n = closed(bed(W)); for (let k = 0; k < 3; k++) { const r = timed(() => offsetClosed(n, by), 3000, `${W} by ${by}, copy ${k + 1}`); if (!r.length) break; rightly(n, by, r, 0.03); assert.ok(r[0].length < 200, `${r[0].length} points`); n = closed(r[0], r.slice(1)); } }
});
test('an offset of a curvy copy is not refused, whatever its form', () => {
  const R = chance(1); for (let n = 0; n < 45; n++) { const k = 4 + Math.floor(R() * 4), pts = []; for (let i = 0; i < k; i++) { const a = (-i / k) * 2 * Math.PI, r = 70 + R() * 40, x = 100 + r * Math.cos(a), y = 100 + r * Math.sin(a), l = 15 + R() * 20, u = Math.sin(a), v = -Math.cos(a); pts.push(R() < 0.6 ? { x, y, ox: x + u * l, oy: y + v * l, ix: x - u * l, iy: y - v * l } : { x, y }); }
    const by = [5, 10, -5][n % 3], one = offsetClosed(closed(pts), by), copy = closed(one[0], one.slice(1)), two = offsetClosed(copy, by); assert.ok(two.length, `${n}`); if (n % 6 === 0) rightly(copy, by, two, 0.03); }
});
test('a traced outline of hundreds of points is offset, and two points a hair apart are one', () => {
  for (const [rough, by] of [[0.1, 1], [0.1, 3], [0.1, -1], [0.5, 3], [0.5, -3]]) { const n = closed(traced(200, rough)), r = timed(() => offsetClosed(n, by), 4000, `rough ${rough} by ${by}`); assert.ok(r.length); rightly(n, by, r, 0.03); }
  const moon = [{ x: 0, y: 0, ox: 20, oy: -10 }, { x: 50, y: 0, ix: 30, iy: 10, ox: 60, oy: 20 }, { x: 50, y: 50, ix: 45, iy: 35 }, { x: 0, y: 50, ox: -10, oy: 35 }, { x: 0.0005, y: 0.001, ix: 10, iy: 15 }]; for (const by of [-5, -2, 0.5, 3, 15]) { const r = offsetClosed(closed(moon), by); assert.ok(r.length, `${by}`); rightly(closed(moon), by, r, 0.03); }
  assert.equal(fewer(edgesOf([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }, { x: 0, y: 0.001 }], true), 0.01).length, 4);
});
test('runs of small curves become a few, and an end that bends tighter than the distance closes like a corner', () => {
  const [whole] = edgesOf(bed(100), true).slice(0, 1), m = 16, cut = Array.from({ length: m }, (_, i) => { const [a, b] = [i / m, (i + 1) / m]; return edgesOf([...pointsAt(whole, a, b)], false)[0]; }), few = fewer(cut, 0); assert.ok(few.length < 7, `${few.length} left of ${m}`); for (const e of few) for (let i = 0; i <= 10; i++) assert.ok(away(whole, at(e, i / 10)) < 0.003);
  const slot = (r) => closed(anchorsOf([arc([30, 0], r, -Math.PI / 2, Math.PI), { k: 'l', p: [30, r], q: [0, r] }, { k: 'l', p: [0, r], q: [0, 60] }, { k: 'l', p: [0, 60], q: [-60, 60] }, { k: 'l', p: [-60, 60], q: [-60, -r] }, { k: 'l', p: [-60, -r], q: [30, -r] }], true)); for (const by of [-5, -12, 4]) rightly(slot(8), by, offsetClosed(slot(8), by), 0.01);
});
function pointsAt(e, a, b) { const k = (b - a) / 3, d = (t) => { const h = 1e-5, p = at(e, Math.max(0, t - h)), q = at(e, Math.min(1, t + h)), w = Math.min(1, t + h) - Math.max(0, t - h); return [(q[0] - p[0]) / w, (q[1] - p[1]) / w]; }, p = at(e, a), q = at(e, b), u = d(a), v = d(b); return [{ x: p[0], y: p[1], ox: p[0] + u[0] * k, oy: p[1] + u[1] * k }, { x: q[0], y: q[1], ix: q[0] - v[0] * k, iy: q[1] - v[1] * k }]; }
test('a rough open line stays one line when it is offset', () => {
  const line = traced(160, 0.1).slice(0, 150); delete line[0].ix; delete line[0].iy; for (const by of [1, 3, -3, 10]) { const r = timed(() => offsetOpen(line, by), 4000, `by ${by}`); assert.equal(r.length, 1, `by ${by}`); const E = edgesOf(line, false); for (const p of flattenTo(r[0], false, 0.01).filter((_, i) => i % 9 === 0)) assert.ok(Math.min(...E.map((e) => away(e, p))) > Math.abs(by) - 0.03); }
});
test('an offset that takes too long is given up in words, and nothing else is', () => {
  const n = closed(traced(900, 0.1)); assert.throws(() => offsetClosed(n, 10, 20), (e) => e instanceof TooLong && /too many points to offset/.test(e.message)); assert.throws(() => offsetOpen(n.anchors, 10, 5), TooLong); assert.equal(grow(closed(bed(100)), 2).length, 1, 'the limit is gone afterwards');
});

test('only what is near the pointer is worked out, and a crossing is still met exactly', () => {
  const E = edgesOf(bed(100000), true), w = at(E[1], 0.37), [q] = around(E[1], w, 20); assert.ok(dist(q.p, q.q) < 200, 'a short stretch of a curve of 50 m'); assert.ok(away(q, w) < 1e-3); assert.deepEqual(around(E[1], [w[0] + 9000, w[1] + 9000], 20), []); const round = arc([0, 0], 5000, 0.2, 5); for (const t of [0, 0.3, 0.999]) assert.ok(away(around(round, at(round, t), 3)[0], at(round, t)) < 1e-6);
  const a = { k: 'c', p: [0, 0], c1: [6000, 9000], c2: [12000, -7000], q: [20000, 3000] }, b = { k: 'c', p: [0, 3000], c1: [7000, -6000], c2: [14000, 9000], q: [20000, 0] }, all = crossings(a, b, 0.5); assert.ok(all.length); for (const [t, u] of all) { const p = at(a, t); assert.ok(dist(p, at(b, u)) < 1e-5); const s = snapPoint([p[0] + 20, p[1] - 15], { tol: 60, sides: [a, b] }); assert.equal(s.mark, true); assert.ok(away(a, s.at) < 1e-3 && away(b, s.at) < 1e-3 && dist(s.at, p) < 1e-3, `${s.at} for ${p}`); }
  const many = Array.from({ length: 24 }, (_, i) => ({ ...a, p: [0, i], c1: [6000, 9000 + i], c2: [12000, -7000 + i], q: [20000, 3000 + i] })); timed(() => { for (let i = 0; i < 20; i++) snapPoint(at(a, 0.2 + i / 50), { tol: 60, sides: many, grid: 100 }); }, 1500, '20 places beside 24 contours');
});
test('a line is drawn across five long curves without waiting for it, and trimmed there', async () => {
  const p = await openPage(), P = p.S.page, curve = (i) => { const y = 2500 + i * 900; return [[0, y, 3000, 1500], [8000, y + 1200, 3500, -2200], [14000, y - 300, 2500, 2000], [20000, y + 900, 2000, -900]].map(([x, yy, dx, dy]) => ({ x, y: yy, ox: x + dx, oy: yy + dy, ix: x - dx, iy: yy - dy })); };
  p.app.change([0, 1, 2, 3, 4].map((i) => ({ op: 'add_shape', page: P, kind: 'path', anchors: curve(i), closed: false, stroke: ink })), { quiet: true }); p.S.sel.clear(); p.app.zoomFit(); p.app.setTool('line'); timed(() => { p.press('down', [1000, 12000]); for (let i = 0; i < 30; i++) p.press('move', [1000 + i * 600, 12000 - i * 300]); p.press('up', [18400, 3300]); }, 1500, '30 moves'); assert.equal(p.nodes().length, 6);
  const l = p.nodes()[5]; p.key('Escape'); p.app.setTool('trim'); timed(() => p.tap([l.anchors[0].x + 200, l.anchors[0].y - 100]), 3000, 'a trim'); assert.ok(p.nodes()[5].anchors[0].x > l.anchors[0].x + 300, 'cut back to the first curve'); assert.deepEqual(p.errors, []); p.close();
});

/** A Worker that does what offset-worker.js does, later. */
const aside = (log, fail = false) => class { constructor(file) { log.push(file); this.on = true; } postMessage({ n, by }) { setTimeout(() => { if (!this.on) return; if (fail) { this.onerror({}); return; } const m = structuredClone({ n, by }); try { this.onmessage({ data: { lists: offsetOf(m.n, m.by, 60000) } }); } catch (e) { this.onmessage({ data: { error: e.message } }); } }, 30); } terminate() { this.on = false; log.push('stopped'); } };
test('a long offset is worked out off the page, which says so and can stop it', async () => {
  const log = [], p = await openPage({ worker: aside(log) }), P = p.S.page, put = (anchors) => { const id = p.app.change([{ op: 'add_shape', page: P, kind: 'path', closed: true, anchors, stroke: ink }], { quiet: true }).steps[0].op.id; p.S.sel = new Set([id]); p.app.runAction('offset'); return id; }, go = (by) => { const f = p.$('#bx-offby'); f.focus(); f.value = by; p.key('Enter'); }, until = async (f) => { for (let i = 0; i < 1500 && !f(); i++) await p.sleep(20); assert.ok(f()); };
  put(bed(100)); go('3'); assert.equal(p.nodes().length, 2, 'a quick one is there at once'); assert.deepEqual(log, []);
  const id = put(traced(900, 0.1)); go('3'); assert.match(p.text('#note'), /^Working on the offset\.Stop/); assert.deepEqual(log, ['offset.js']); assert.equal(p.nodes().length, 3); p.click(p.button('Stop', '#note')); assert.match(p.text('#note'), /Nothing was offset/); await p.sleep(80); assert.equal(p.nodes().length, 3); assert.deepEqual(log, ['offset.js', 'stopped']);
  go('3'); p.app.change([{ op: 'move_nodes', page: P, ids: [id], dx: 5, dy: 0 }], { quiet: true }); await until(() => log.length === 4); assert.match(p.text('#note'), /has changed meanwhile/); assert.equal(p.nodes().length, 3); go('3'); await until(() => p.nodes().length === 4); assert.match(p.text('#note'), /offset 3 mm out as Offset 2/); assert.deepEqual(p.errors, []); p.close();
});
