// Free heights for any place on earth, fetched only when the person asks to see the ground. Two sources, tried in this order:
// 1. Copernicus GLO-30, through a server of your own (its public store does not answer web pages directly; tools/heights-worker.js passes it on).
// 2. The Terrain Tiles kept by Amazon's open data programme, which answer any page and need no key. Over India they hold NASA's SRTM.
// Everything comes back as a record of the site format, grade C, with a grid in the caller's own metres.
import { gridFrom } from '../src/ground.js';
import { openTiff, inflate, TiffError } from '../src/tiff.js';

export const COPERNICUS = { id: 'copernicus', source: 'Copernicus GLO-30', short: 'Copernicus', date: '2011 to 2015', cell: 30, vertical: 4, relative: 2, datum: 'mean sea level (EGM2008)', surface: true,
  licence: 'Copernicus WorldDEM-30 licence, free of charge', credit: 'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.' };
const SRTM = { source: 'SRTM', short: 'NASA SRTM', date: 'February 2000', cell: 30, vertical: 9, relative: 5, datum: 'mean sea level (EGM96)', surface: true, licence: 'Public domain', credit: 'SRTM data courtesy of the U.S. Geological Survey, through Terrain Tiles on AWS' };
// what the tile store says it was made from, best first; the credit lines are the ones the tile project asks for
const MADE_OF = [[/^3dep|^ned/, { source: '3DEP', short: 'USGS 3DEP', date: '', cell: 10, vertical: 3, relative: 1.5, datum: 'mean sea level (NAVD 88)', surface: false, licence: 'Public domain', credit: '3DEP data courtesy of the U.S. Geological Survey, through Terrain Tiles on AWS' }], [/^srtm/, SRTM], [/^eudem/, { ...SRTM, source: 'EU-DEM', short: 'EU-DEM', date: '2011', cell: 25, licence: 'Copernicus', credit: 'Produced using Copernicus data and information funded by the European Union - EU-DEM layers, through Terrain Tiles on AWS' }], [/^gmted|^etopo/, { source: 'GMTED2010', short: 'GMTED2010', date: '2010', cell: 250, vertical: 30, relative: 20, datum: 'mean sea level (EGM96)', surface: true, licence: 'Public domain', credit: 'GMTED2010 data courtesy of the U.S. Geological Survey, through Terrain Tiles on AWS' }]];
const OTHER = { source: 'National heights, through Terrain Tiles', short: 'Terrain Tiles', date: '', cell: 30, vertical: 9, relative: 5, datum: 'mean sea level', surface: true, licence: 'See the credit', credit: 'Terrain Tiles on AWS: ArcticDEM, Geoscience Australia, data.gv.at, Open Government Licence Canada, EU-DEM, INEGI, LINZ, Kartverket, Environment Agency, USGS' };
export const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

/** Reads through a web address, a range at a time. */
export const fromUrl = (url, fetcher = fetch) => async (from, to) => { const r = await fetcher(url, { headers: { Range: `bytes=${from}-${to - 1}` } }); if (r.status === 404) { const e = new TiffError('There are no heights there.'); e.none = true; throw e; } if (!r.ok) throw new TiffError(`The height server said no (${r.status}).`); const b = await r.arrayBuffer(); return r.status === 200 ? b.slice(from, to) : b; };

/** The numbers in an 8-bit PNG without interlacing: { width, height, per, px }. Read here and not by the browser's canvas, which some browsers blur on purpose. */
export async function readPng(buf) {
  const u = new Uint8Array(buf), v = new DataView(buf); if (v.getUint32(0) !== 0x89504e47) throw new Error('That is not a height tile.'); let p = 8, W = 0, H = 0, per = 0; const parts = [];
  while (p + 8 <= u.length) { const n = v.getUint32(p), t = v.getUint32(p + 4); if (t === 0x49484452) { W = v.getUint32(p + 8); H = v.getUint32(p + 12); per = { 2: 3, 6: 4 }[u[p + 17]]; if (u[p + 16] !== 8 || !per || u[p + 20]) throw new Error('That height tile is of another kind.'); } if (t === 0x49444154) parts.push(u.subarray(p + 8, p + 8 + n)); if (t === 0x49454e44) break; p += n + 12; }
  const z = new Uint8Array(parts.reduce((s, q) => s + q.length, 0)); let o = 0; for (const q of parts) { z.set(q, o); o += q.length; } const raw = await inflate(z), row = W * per, px = new Uint8Array(row * H);
  for (let y = 0; y < H; y++) { const f = raw[y * (row + 1)], a = y * (row + 1) + 1, b = y * row; for (let i = 0; i < row; i++) { const l = i >= per ? px[b + i - per] : 0, up = y ? px[b + i - row] : 0, c = y && i >= per ? px[b + i - row - per] : 0; let e = 0; if (f === 1) e = l; else if (f === 2) e = up; else if (f === 3) e = (l + up) >> 1; else if (f === 4) { const q = l + up - c, A = Math.abs(q - l), B = Math.abs(q - up), C = Math.abs(q - c); e = A <= B && A <= C ? l : B <= C ? up : c; } px[b + i] = raw[a + i] + e; } }
  return { width: W, height: H, per, px };
}

/** The box to ask for: the area and a margin, so that nothing at its edge hangs in the air. */
export const withMargin = ([x0, y0, x1, y1]) => { const m = Math.max(120, 0.08 * Math.max(x1 - x0, y1 - y0)); return [x0 - m, y0 - m, x1 + m, y1 + m]; };
/** Cell size that keeps a large area to about a million heights. */
const cellFor = ([x0, y0, x1, y1], least) => Math.max(least, Math.ceil(Math.sqrt(((x1 - x0) * (y1 - y0)) / 1e6)));
const corners = ([x0, y0, x1, y1], from) => { const p = [from(x0, y0), from(x1, y0), from(x1, y1), from(x0, y1)]; return { s: Math.min(...p.map((q) => q[0])), n: Math.max(...p.map((q) => q[0])), w: Math.min(...p.map((q) => q[1])), e: Math.max(...p.map((q) => q[1])) }; };
const recordOf = (kind, grid, extra = {}) => { const { cell, ...k } = kind; return { id: 'free', name: kind.source, grade: 'C', ...k, cell, points: [], breaks: [], edge: null, grid, ...extra }; };
const known = (g) => { let n = 0; for (const v of g.z) if (v === v) n++; return n / g.z.length; };

/** Heights from the tile store. from(x, y) gives [lat, lon]. */
export async function fromTiles(box, from, { fetcher = fetch, tiles = TILES, signal } = {}) {
  const c = corners(box, from), X = (lon, z) => ((lon + 180) / 360) * 2 ** z, Y = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; }, span = (z) => [Math.floor(X(c.w, z)), Math.floor(Y(c.n, z)), Math.floor(X(c.e, z)), Math.floor(Y(c.s, z))]; let z = 14; const count = (q) => (q[2] - q[0] + 1) * (q[3] - q[1] + 1); while (z > 5 && (count(span(z)) > 16 || (156543 * Math.cos((c.s * Math.PI) / 180)) / 2 ** z < 9)) z--;
  const [x0, y0, x1, y1] = span(z), got = new Map(), names = new Set(); const jobs = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push((async () => { const r = await fetcher(`${tiles}/${z}/${x}/${y}.png`, { signal }); if (!r.ok) throw new Error(`The height server said no (${r.status}).`); for (const n of (r.headers.get('x-amz-meta-x-imagery-sources') || '').split(',')) if (n.trim()) names.add(n.trim().toLowerCase()); got.set(x + ',' + y, await readPng(await r.arrayBuffer())); })()); await Promise.all(jobs);
  const at = (px, py) => { const x = Math.floor(px / 256), y = Math.floor(py / 256), t = got.get(x + ',' + y); if (!t) return NaN; const i = ((py - y * 256) * 256 + px - x * 256) * t.per; return t.px[i] * 256 + t.px[i + 1] + t.px[i + 2] / 256 - 32768; }, lim = [x0 * 256, y0 * 256, (x1 + 1) * 256 - 1, (y1 + 1) * 256 - 1];
  const kind = MADE_OF.find(([re]) => [...names].some((n) => re.test(n)))?.[1] || OTHER, dx = cellFor(box, Math.max(10, Math.min(30, kind.cell))), grid = gridFrom(box, dx, (x, y) => { const [la, lo] = from(x, y), u = X(lo, z) * 256 - 0.5, v = Y(la, z) * 256 - 0.5, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, q = (a, b) => at(Math.max(lim[0], Math.min(lim[2], a)), Math.max(lim[1], Math.min(lim[3], b))); return (q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t; });
  return recordOf(kind, grid);
}
const tileName = (la, lo) => { const q = (v, n, a, b) => `${v < 0 ? b : a}${String(Math.abs(v)).padStart(n, '0')}`, s = `Copernicus_DSM_COG_10_${q(la, 2, 'N', 'S')}_00_${q(lo, 3, 'E', 'W')}_00_DEM`; return `${s}/${s}.tif`; };
/** Heights from the Copernicus files, read a piece at a time. server: an address that has the same folders as the public store. */
export async function fromCopernicus(box, from, { fetcher = fetch, server } = {}) {
  const c = corners(box, from), files = new Map(); for (let la = Math.floor(c.s - 0.001); la <= Math.floor(c.n + 0.001); la++) for (let lo = Math.floor(c.w - 0.001); lo <= Math.floor(c.e + 0.001); lo++) files.set(la + ',' + lo, null);
  if (files.size > 9) throw new Error('That area is too large for these heights.'); await Promise.all([...files.keys()].map(async (k) => { const [la, lo] = k.split(',').map(Number); try { const [t] = await openTiff(fromUrl(`${server.replace(/\/$/, '')}/${tileName(la, lo)}`, fetcher)); const [x0, dx, y0, dy] = t.place, a = Math.floor((c.w - x0) / dx) - 2, b = Math.ceil((c.e - x0) / dx) + 2, p = Math.floor((c.n - y0) / dy) - 2, q = Math.ceil((c.s - y0) / dy) + 2; if (b < 0 || a >= t.width || q < 0 || p >= t.height) return; const r = await t.read(a, p, b, q); files.set(k, { r, x0, dx, y0, dy }); } catch (e) { if (!(e instanceof TiffError && e.none)) throw e; } })); // no file at all means open sea
  const F = [...files.values()].filter(Boolean); if (!F.length) throw new Error('There are no heights there.'); const f0 = F[0], px = (i, j) => { for (const f of F) { const a = Math.round((f0.x0 + i * f0.dx - f.x0) / f.dx) - f.r.c0, b = Math.round((f0.y0 + j * f0.dy - f.y0) / f.dy) - f.r.r0; if (a >= 0 && b >= 0 && a < f.r.width && b < f.r.height) return f.r.z[b * f.r.width + a]; } return NaN; };
  const grid = gridFrom(box, cellFor(box, 30), (x, y) => { const [la, lo] = from(x, y), u = (lo - f0.x0) / f0.dx, v = (la - f0.y0) / f0.dy, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j; return (px(i, j) * (1 - s) + px(i + 1, j) * s) * (1 - t) + (px(i, j + 1) * (1 - s) + px(i + 1, j + 1) * s) * t; }); return recordOf(COPERNICUS, grid);
}
/** The best free heights that answer. Throws in plain words when none does. */
export async function freeHeights(box, from, o = {}) {
  const all = withMargin(box), why = []; if (o.server) { try { const r = await fromCopernicus(all, from, o); if (known(r.grid) > 0.5) return r; } catch (e) { why.push(e); } }
  try { return await fromTiles(all, from, o); } catch (e) { why.push(e); } throw new Error(why.some((e) => e instanceof TypeError) ? 'This page cannot reach the height server.' : why.at(-1).message);
}
