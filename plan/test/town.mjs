// A made-up town for tests, in the shape that OpenStreetMap's servers answer in.
import { degree } from '../src/geo.js';
export const HYD = [17.4, 78.45];
/** A grid of streets 100 m apart, 21 by 21, with an avenue in the middle, in OpenStreetMap's shape. */
export function town(at = HYD) {
  const d = degree(at[0]), P = (x, y) => ({ lat: at[0] + y / d.y, lon: at[1] + x / d.x }), el = [], id = (i, j) => 1000 + i * 100 + j; for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) el.push({ type: 'node', id: id(i, j), ...P((i - 10) * 100, (j - 10) * 100) });
  for (let i = 0; i <= 20; i++) { el.push({ type: 'way', id: 1 + i, nodes: Array.from({ length: 21 }, (_, j) => id(i, j)), tags: { highway: i === 10 ? 'primary' : 'residential', name: `Column ${i}` } }, { type: 'way', id: 31 + i, nodes: Array.from({ length: 21 }, (_, j) => id(j, i)), tags: { highway: 'residential', name: `Row ${i}` } }); }
  let k = 9000; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) { const c = [[30, 30], [60, 30], [60, 60], [30, 60]].map(([x, y]) => { el.push({ type: 'node', id: ++k, ...P((i - 10) * 100 + x, (j - 10) * 100 + y) }); return k; }); el.push({ type: 'way', id: 50000 + k, nodes: [...c, c[0]], tags: { building: 'yes' } }); } return { elements: el };
}
