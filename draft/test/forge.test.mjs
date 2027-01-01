// Item 8: a drawing to Forge as sketches. Quick shapes stay quick shapes; rounded corners and arcs become true arcs (bulges).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act } from '../src/doc.js';
import { toForgeSketch, arcBulge } from '../src/forge-sketch.js';
import { fromSVG } from '../src/svg.js';
import { segmentDistance } from '../src/shapes.js';

const ink = { color: '#000000', width: 0.25, opacity: 1, cap: 'round', join: 'round' }, grey = { color: '#888888', opacity: 1 };
const near = (a, b, e = 1e-4, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`);

test('rectangles, circles and ellipses keep Forge\'s quick shapes, the right way up', () => {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_frame', page: pg, x: 0, y: 0, w: 100, h: 50, name: 'Sheet' }]).doc; const F = d.pages[0].nodes[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, parent: F, kind: 'rect', x: 10, y: 10, w: 30, h: 20, radius: 2, fill: grey, name: 'Plate' }, { op: 'add_shape', page: pg, parent: F, kind: 'ellipse', x: 60, y: 5, w: 10, h: 10, fill: grey, name: 'Hole' }, { op: 'add_shape', page: pg, parent: F, kind: 'ellipse', x: 80, y: 5, w: 10, h: 6, fill: grey, name: 'Oval' }, { op: 'add_shape', page: pg, parent: F, kind: 'text', x: 0, y: 40, w: 10, h: 5, text: 'A', fill: grey }]).doc;
  const f = d.pages[0].nodes[0], out = toForgeSketch([f], { box: { x0: 0, y0: 0, x1: 100, y1: 50 }, name: 'Bracket' });
  assert.deepEqual(out.sketches.map((s) => [s.name, s.shape]), [['Plate', 'rounded_rect'], ['Hole', 'circle'], ['Oval', 'ellipse']]);
  assert.deepEqual([out.sketches[0].cx, out.sketches[0].cy, out.sketches[0].r], ['25', '30', '2'], 'the frame\'s lower left corner is the origin, y up');
  assert.match(out.notes[0], /text/); assert.equal(out.format, 'alloy-sketch');
});

test('a rounded corner and an SVG arc become true arcs; other curves become short straight pieces', () => {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_shape', page: pg, kind: 'path', anchors: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], stroke: ink, name: 'L' }]).doc; const P = d.pages[0].nodes[0].id;
  d = act(d, [{ op: 'fillet', page: pg, id: P, index: 1, radius: 5 }]).doc;
  const out = toForgeSketch(d.pages[0].nodes); const pts = out.sketches[0].pts;
  assert.equal(out.sketches[0].closed, 'open'); assert.equal(pts.length, 4); near(Number(pts[1][2]), Math.tan(Math.PI / 8) * -1, 1e-4, 'a quarter circle, turning clockwise once y is up');
  const svg = fromSVG('<svg width="20mm" height="20mm" viewBox="0 0 20 20"><path d="M0 10 A10 10 0 0 1 20 10 Z" fill="#000"/></svg>').nodes[0];
  const half = toForgeSketch([{ ...svg, type: 'path', id: 's', name: 'Dome' }]).sketches[0].pts; assert.equal(half.filter((p) => p[2]).length, 2, 'a half circle is two quarter arcs');
  const wave = toForgeSketch([{ type: 'path', id: 'w', name: 'Wave', closed: false, anchors: [{ x: 0, y: 0, ox: 5, oy: 10 }, { x: 20, y: 0, ix: 15, iy: -10 }] }]); const C = [[0, 0], [5, 10], [15, -10], [20, 0]], on = (t) => [0, 1].map((k) => (1 - t) ** 3 * C[0][k] + 3 * (1 - t) ** 2 * t * C[1][k] + 3 * (1 - t) * t * t * C[2][k] + t ** 3 * C[3][k]), line = wave.sketches[0].pts.map(([x, y], _, a) => [Number(x) - Number(a[0][0]), Number(a[0][1]) - Number(y)]); assert.ok(Math.max(...Array.from({ length: 501 }, (_, i) => Math.min(...line.slice(1).map((q, j) => segmentDistance(on(i / 500), line[j], q))))) < 0.011, 'the straight pieces stay within a hundredth of a millimetre of the curve'); assert.match(wave.notes[0], /short straight pieces/);
  assert.equal(arcBulge([0, 0], [1, 0], [2, 0], [3, 0]), null);
  assert.throws(() => toForgeSketch([{ type: 'text', id: 't', name: 'T', x: 0, y: 0, w: 1, h: 1, text: 'a', size: 1 }]), /none here/);
});
