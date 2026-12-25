// Three invented files to try the layers with, made for the invented district and nowhere else: soil tests, a surveyor's contours and an
// architect's drawing. They are opened like any file a person picks, so what works with them works with a real one.
import { gridOf, bounds, centroid } from './geo.js';
import { groundOf, inventedHeights } from './ground.js';
import { fromEpsg, grid } from '../../packages/survey/src/index.js';

/** An ASCII DXF of polylines: lines = [[layer, [[x, y, z?], ...], closed]], unit = its $INSUNITS code (4 mm, 6 m). */
export const dxf = (lines, unit = 6) => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', unit, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...lines.flatMap(([l, p, closed]) => ['0', 'POLYLINE', '8', l, '66', 1, '70', (closed ? 1 : 0) + (p[0].length > 2 ? 8 : 0), ...p.flatMap((q) => ['0', 'VERTEX', '8', l, '10', q[0], '20', q[1], '30', q[2] ?? 0]), '0', 'SEQEND']), '0', 'ENDSEC', '0', 'EOF'].join('\n');
export const phAt = (x, y) => 6.9 + 0.9 * Math.sin(x / 160) + 0.5 * Math.cos(y / 140);
/** Forty soil tests in latitude and longitude, headed the way laboratories head them. */
export function soilTests(base) {
  const G = gridOf(base), r = ['Sample No,Latitude,Longitude,pH,EC (dS/m),OC (%),N (kg/ha),P (kg/ha),K (kg/ha),Soil type']; let n = 0;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { const x = -330 + i * 80 + ((i * 7 + j * 3) % 5) * 6, y = -180 + j * 85 + ((i * 3 + j) % 4) * 7, [la, lo] = G.from(x, y), v = phAt(x, y); r.push([`S${++n}`, la.toFixed(6), lo.toFixed(6), v.toFixed(2), (0.4 + 0.1 * (n % 5)).toFixed(2), (0.3 + 0.08 * v).toFixed(2), Math.round(180 + 20 * v), Math.round(6 + 3 * (n % 7)), Math.round(120 + 90 * (v - 5.5)), ['Red loam', 'Black clay', 'Sandy loam'][(i + j) % 3]].join()); } return r.join('\n');
}
const HILL = [-150, -60];
/** Half-metre contours round a low hill in UTM metres, as a surveyor sends them. */
export function levels(base) {
  const G = gridOf(base), U = grid(fromEpsg(32600 + Math.floor((base.origin[1] + 180) / 6) + 1)), utm = (x, y) => U.to(...G.from(x, y)), z0 = Math.round(groundOf(base, inventedHeights(base)).heightAt(...HILL)), L = [];
  for (let k = 0; k <= 12; k++) L.push(['CONTOUR', Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 2 * Math.PI, r = 14 + (12 - k) * (8 + 1.5 * Math.sin(2 * a + 1)); return [...utm(HILL[0] + r * Math.cos(a), HILL[1] + r * Math.sin(a) * 0.8), z0 + k / 2]; }), true]); L.push(['WALL', [[-90, -70], [90, -70], [90, 70]].map(([x, y]) => utm(HILL[0] + x, HILL[1] + y))]); return { text: dxf(L), top: z0 + 6, at: HILL };
}
/** A site in millimetres round its own zero and turned, with the buildings around it, so that their corners can be matched. */
export function sitePlan(base) {
  const near = base.buildings.map((b) => ({ r: b.ring, c: centroid(b.ring) })).sort((p, q) => Math.hypot(...p.c) - Math.hypot(...q.c)), O = near[0].c, all = near.filter((b) => Math.hypot(b.c[0] - O[0], b.c[1] - O[1]) < 90).map((b) => b.r), a = 0.3, C = Math.cos(a), S = Math.sin(a), to = ([x, y]) => [O[0] + (C * x - S * y) / 1000, O[1] + (S * x + C * y) / 1000], from = (p) => { const X = (p[0] - O[0]) * 1000, Y = (p[1] - O[1]) * 1000; return [Math.round(C * X + S * Y), Math.round(C * Y - S * X)]; }, B = bounds(all.flat().map(from)), m = 6000, box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const far = all.flat(), one = far.reduce((p, q) => (q[0] + q[1] < p[0] + p[1] ? q : p)), two = far.reduce((p, q) => (q[0] + q[1] > p[0] + p[1] ? q : p)), three = far.reduce((p, q) => (q[0] - q[1] > p[0] - p[1] ? q : p));
  return { to, corners: [one, two, three].map(from), text: dxf([...all.map((r) => ['Existing buildings', r.map(from), true]), ['Boundary', box(B[0] - m, B[1] - m, B[2] - B[0] + 2 * m, B[3] - B[1] + 2 * m), true], ['New paths', [[B[0] - m, 0], [B[2] + m, 0]]], ['New trees', Array.from({ length: 17 }, (_, i) => [B[0] + 9000 + 2500 * Math.cos((i * Math.PI) / 8), B[1] + 9000 + 2500 * Math.sin((i * Math.PI) / 8)])]], 4) };
}
const E = { soil: ['Soil tests', 'Soil tests.csv', soilTests], levels: ['Contours', 'Site levels.dxf', (b) => levels(b).text], site: ['Site drawing', 'Site plan.dxf', (b) => sitePlan(b).text] };
export const exampleNames = Object.entries(E).map(([id, [name]]) => [id, name]), exampleFile = (id, base) => new File([E[id][2](base)], E[id][1]);
