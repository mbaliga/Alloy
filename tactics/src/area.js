// One area: heights, ground cover, streets, buildings, water and names, in metres from its south-west corner (x east, y north).
import { fromGrid } from '../../packages/site/src/map.js';

const bytes = (s) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < o.length; i++) o[i] = b.charCodeAt(i); return o; };
/** Points stored as steps of a tenth of a metre, back to [x, y, x, y, ...] in metres. */
export const unpack = (d) => { const o = new Float32Array(d.length); let x = 0, y = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o[i] = x / 10; o[i + 1] = y / 10; } return o; };
export const areaOf = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; };
export const within = (p, x, y) => { let on = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) on = !on; return on; };
export const COVER = { 10: 'wood', 20: 'scrub', 30: 'grass', 40: 'crop', 50: 'built', 60: 'bare', 70: 'snow', 80: 'water', 90: 'marsh', 95: 'wood', 100: 'bare' };

export function openArea(raw, id = raw.name) {
  const { nx, ny, step } = raw, zi = new Int16Array(bytes(raw.z).buffer), z = Float32Array.from(zi, (v) => v / 10 + (raw.z0 || 0)), cover = bytes(raw.cover), W = (nx - 1) * step, H = (ny - 1) * step;
  let lo = Infinity, hi = -Infinity; for (const v of z) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const line = (r) => ({ ...r, p: unpack(r.p) }), a = { id, name: raw.name, state: raw.state, epsg: raw.epsg, x0: raw.x0, y0: raw.y0, nx, ny, step, z, cover, W, H, lo, hi, picture: raw.picture, pictureDate: raw.pictureDate, credit: raw.credit, roads: raw.roads.map(line), rails: raw.rails.map(line), water: raw.water.map(line), streams: raw.streams.map(line), areas: raw.areas.map(line), places: raw.places.map((p) => ({ ...p, x: p.p[0] / 10, y: p.p[1] / 10 })) };
  a.buildings = raw.buildings.map(([h, p, n], i) => { const q = unpack(p), size = Math.abs(areaOf(q)); let x = 0, y = 0; for (let j = 0; j < q.length; j += 2) { x += q[j]; y += q[j + 1]; } x /= q.length / 2; y /= q.length / 2; return { i, p: q, n, size, known: h > 0, h: h > 0 ? h / 10 : guessHeight(size, i, a.W < 8000), x, y }; });
  return a;
}
/** Most buildings have no height on the map. This one is a guess, and the app says so. */
export const guessHeight = (size, i, city) => { const r = ((i * 2654435761) >>> 0) / 4294967296; return city ? 3.2 * (size > 1500 ? 3 + Math.floor(r * 5) : size > 300 ? 3 + Math.floor(r * 3) : 1 + Math.floor(r * 3)) : 3.2 * (size > 400 ? 2 : 1); };

/** Height of the ground at a place, metres above sea level. */
export function heightAt(a, x, y) { const u = Math.max(0, Math.min(a.nx - 1.001, x / a.step)), v = Math.max(0, Math.min(a.ny - 1.001, y / a.step)), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * a.nx + i, z = a.z; return (z[k] * (1 - f) + z[k + 1] * f) * (1 - g) + (z[k + a.nx] * (1 - f) + z[k + a.nx + 1] * f) * g; }
export const coverAt = (a, x, y) => COVER[a.cover[Math.max(0, Math.min(a.ny - 1, Math.round(y / a.step))) * a.nx + Math.max(0, Math.min(a.nx - 1, Math.round(x / a.step)))]] || 'grass';
export const latLon = (a, x, y) => fromGrid(a.epsg, a.x0 + x, a.y0 + y);

const COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], ROWS = 'ABCDEFGHJKLMNPQRSTUV', BANDS = 'CDEFGHJKLMNPQRSTUVWX';
/** The military grid reference of a place, to ten metres: 43Q CV 8521 8803. */
export function gridRef(a, x, y, digits = 4) {
  const e = a.x0 + x, n = a.y0 + y, zone = a.epsg % 100, [lat] = latLon(a, x, y), k = 10 ** (5 - digits), cut = (v) => String(Math.floor((v % 1e5) / k)).padStart(digits, '0');
  return `${zone}${BANDS[Math.floor((lat + 80) / 8)]} ${COLS[(zone - 1) % 3][Math.floor(e / 1e5) - 1]}${ROWS[(Math.floor(n / 1e5) + (zone % 2 ? 0 : 5)) % 20]} ${cut(e)} ${cut(n)}`;
}
