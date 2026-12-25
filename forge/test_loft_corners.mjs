// A loft on the mesh kernel goes through its profiles: every corner of every sketch is on the solid, and the volume is that of straight sides between them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { loftRings } from '../packages/kernel/src/profile.js';

const wasm = await Module(); wasm.setup();
const sk = (name, offset, o) => ({ op: 'add_feature', feature: { type: 'sketch', name, plane: 'xy', offset: String(offset), ...o } }), rect = (w, h, o = {}) => ({ shape: 'rect', w: String(w), h: String(h), ...o });
function loft(shapes, height, style = 'ruled') {
  const P = applyOps(emptyProject(), [...shapes.map((s, i) => sk(`S${i}`, height * i / (shapes.length - 1), s)), { op: 'add_feature', feature: { type: 'loft', body: 'Part', op: 'add', style, profiles: shapes.map((_, i) => `S${i}`).join('|') } }], { actor: 'user' }).project, r = build(P, wasm);
  assert.deepEqual(Object.values(r.status).filter((s) => !s.ok).map((s) => s.error), []); return r.bodies[0];
}
const gap = (b, p) => { let d = Infinity; for (let i = 0; i < b.mesh.pos.length; i += 3) d = Math.min(d, Math.hypot(b.mesh.pos[i] - p[0], b.mesh.pos[i + 1] - p[1], b.mesh.pos[i + 2] - p[2])); return d; };
const corners = (w, h, z) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => [x * w / 2, y * h / 2, z]);
/** Volume between two rectangles joined corner to corner (the prismoid rule is exact for it). */
const frustum = (w0, h0, w1, h1, H) => H / 6 * (w0 * h0 + 4 * ((w0 + w1) / 2) * ((h0 + h1) / 2) + w1 * h1);

test('rectangles of any proportions keep their corners and their volume', () => {
  for (const [w0, h0, w1, h1, H] of [[100, 60, 70, 45, 20], [80, 50, 80, 30, 30], [90, 35, 60, 60, 30], [30, 120, 100, 20, 15], [40, 40, 40, 40, 10]]) {
    const b = loft([rect(w0, h0), rect(w1, h1)], H); for (const p of [...corners(w0, h0, 0), ...corners(w1, h1, H)]) assert.ok(gap(b, p) < 1e-3, `${w0}x${h0} to ${w1}x${h1}: a corner is off by ${gap(b, p).toFixed(2)} mm`);
    assert.ok(Math.abs(b.volume / frustum(w0, h0, w1, h1, H) - 1) < 1e-4, `${b.volume} against ${frustum(w0, h0, w1, h1, H)}`);
  }
});
test('profiles of different kinds keep every corner too, in two or three steps, ruled or smooth', () => {
  const poly = (n, d) => [...Array(n)].map((_, i) => [d / 2 * Math.cos(2 * Math.PI * i / n), d / 2 * Math.sin(2 * Math.PI * i / n)]);
  for (const style of ['ruled', 'smooth']) for (const [mid, at] of [[{ shape: 'circle', w: '40' }, []], [{ shape: 'polygon', w: '40', n: '6' }, poly(6, 40)], [{ shape: 'polygon', w: '40', n: '3' }, poly(3, 40)], [rect(50, 30, { shape: 'rounded_rect', r: '4' }), []], [{ shape: 'points', pts: [['-20', '-10'], ['25', '-12'], ['18', '14'], ['0', '22'], ['-22', '9']] }, [[-20, -10], [25, -12], [18, 14], [0, 22], [-22, 9]]]]) {
    const b = loft([rect(60, 40), mid, rect(30, 50)], 40, style); for (const p of [...corners(60, 40, 0), ...corners(30, 50, 40), ...at.map(([x, y]) => [x, y, 20])]) assert.ok(gap(b, p) < 1e-3, `${style} ${mid.shape} ${mid.n || ''}: ${p} is off by ${gap(b, p).toFixed(2)} mm`); assert.ok(b.volume > 20000);
  }
});
test('rings stay in step: as many points each, none lost, whichever way round and wherever a profile starts', () => {
  const sq = [[-10, -10, 0], [10, -10, 0], [10, 10, 0], [-10, 10, 0]], tri = [[0, 12, 20], [-10, -8, 20], [10, -8, 20]];
  for (const t of [tri, [...tri].reverse(), [tri[1], tri[2], tri[0]]]) { const r = loftRings([sq, t]); assert.equal(r[0].length, r[1].length); for (const [ring, own] of [[r[0], sq], [r[1], tri]]) for (const p of own) assert.ok(ring.some((q) => Math.hypot(...q.map((v, i) => v - p[i])) < 1e-9)); }
});
test('any two kinds of profile make a closed solid, the same size whichever comes first', () => {
  const kinds = { rect: rect(20, 20), wide: rect(40, 12), circle: { shape: 'circle', w: '10' }, big: { shape: 'circle', w: '40' }, ellipse: { shape: 'ellipse', w: '10', h: '25' }, hex: { shape: 'polygon', w: '20', n: '6' }, tri: { shape: 'polygon', w: '20', n: '3' }, soft: rect(30, 20, { shape: 'rounded_rect', r: '4' }) };
  for (const [a, A] of Object.entries(kinds)) for (const [b, B] of Object.entries(kinds)) { const u = loft([A, B], 15), v = loft([B, A], 15); assert.ok(u.volume > 100 && Math.abs(u.volume / v.volume - 1) < 0.03, `${a} to ${b}: ${u.volume} and ${v.volume} mm3`); }
});
