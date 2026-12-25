// GeoTIFF as drones, GIS programs and soil services write it: a picture of the ground, or a grid of measured numbers. The packing is read by
// packages/site/src/tiff.js, which the free heights use too.
import { openTiff, fromBuffer, TiffError } from '../../site/src/tiff.js';
import { FileError } from './err.js';
import { fromEpsg, fromWkt } from './crs.js';
import { unescape } from './text.js';

const said = async (f) => { try { return await f(); } catch (e) { if (e instanceof TiffError || e instanceof FileError) throw new FileError(e.message.replace(/^This is not a TIFF file\.$/, 'This TIFF file is damaged.')); if (e instanceof RangeError || e instanceof TypeError) throw new FileError('This TIFF file is damaged.'); throw e; } };
/**
 * Returns { kind: 'photo' | 'numbers', w, h, world: [a, b, c, d, e, f] | null, crs, unknown (a grid's code Plan does not know), bands: [names], images }.
 * world goes from a picture's upper left corner, in pixels, to the file's own coordinates.
 */
export const readTiff = (bytes, name = '') => said(async () => {
  const b = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), all = (await openTiff(fromBuffer(b))).filter((q) => !(q.part & 4)), I = all[0]; if (!I) throw new FileError('There is no picture in this TIFF file.');
  const photo = I.colours === 2 || I.colours === 6 || (I.colours === 3 && !!I.palette) || (I.bands >= 3 && I.bits === 8 && I.whole) || (I.bands === 1 && I.bits === 8 && I.whole && !I.place && !/dem|dtm|dsm|height|elev/i.test(name)); let crs = null, unknown = null; if (I.epsg) { crs = fromEpsg(I.epsg); if (!crs) unknown = `EPSG:${I.epsg}`; } else if (/^(PROJCS|GEOGCS|ESRI PE String = )/.test(I.citation)) { try { crs = fromWkt(I.citation.replace('ESRI PE String = ', '')); } catch { unknown = 'a grid of its own'; } }
  const names = Array.from({ length: Math.min(I.bands, 60) }, () => ''); for (const m of I.names.matchAll(/<Item name="(?:DESCRIPTION|description|Band_\d+)"(?: sample="(\d+)")?[^>]*>([^<]{1,80})</g)) if (names[+m[1] || 0] === '') names[+m[1] || 0] = unescape(m[2]);
  const P = I.place; return { kind: photo ? 'photo' : 'numbers', w: I.width, h: I.height, world: P ? [P[1], 0, P[0] - P[1] / 2, 0, P[3], P[2] - P[3] / 2] : null, crs, unknown, bands: names, images: all };
});
/** The numbers of one band as { at(col, row) -> value | NaN, step }, for the part between two corners in pixels, thinned to about `most` cells. */
export const readBand = (T, band, [c0, r0, c1, r1], most = 4e6) => said(async () => {
  const I = T.images[0]; c0 = Math.max(0, Math.floor(c0)); r0 = Math.max(0, Math.floor(r0)); c1 = Math.min(I.width - 1, Math.ceil(c1)); r1 = Math.min(I.height - 1, Math.ceil(r1)); if (c1 < c0 || r1 < r0) return null; const step = Math.max(1, Math.ceil(Math.sqrt(((c1 - c0 + 1) * (r1 - r0 + 1)) / most))), w = Math.floor((c1 - c0) / step) + 1, h = Math.floor((r1 - r0) / step) + 1, z = new Float32Array(w * h).fill(NaN), rows = Math.max(step, Math.floor(1.5e7 / (c1 - c0 + 1) / step) * step);
  if (I.packing === 7) throw new FileError('This grid of numbers was packed as a photo (JPEG), which spoils the numbers. Ask for it packed with LZW or deflate.'); if ((c1 - c0 + 1) * (r1 - r0 + 1) > 1.2e9) throw new FileError('This file is far larger than the open area. Cut it to your area first.');
  for (let r = r0; r <= r1; r += rows) { const q = await I.read(c0, r, c1, Math.min(r1, r + rows - 1), { band, most: Infinity }); for (let y = 0; y < q.height; y += step) for (let x = 0; x < q.width; x += step) z[((r - r0 + y) / step) * w + x / step] = q.z[y * q.width + x]; I.forget(); }
  return { c0, r0, step, w, h, z, at(c, r) { const i = Math.round((c - c0) / step), j = Math.round((r - r0) / step); return i < 0 || j < 0 || i >= w || j >= h ? NaN : z[j * w + i]; } };
});
/** A photo drawn on a canvas no wider or higher than `most`. Only a browser can: `canvas(w, h)` makes one. */
export const drawPhoto = (T, canvas, most = 2400) => said(async () => {
  const fits = T.images.filter((q) => q.bands === T.images[0].bands && Math.abs(q.width / q.height / (T.w / T.h) - 1) < 0.02), I = fits.filter((q) => Math.max(q.width, q.height) >= most).at(-1) || fits[0], k = Math.min(1, most / Math.max(I.width, I.height)), W = Math.max(1, Math.round(I.width * k)), H = Math.max(1, Math.round(I.height * k)); if (I.width * I.height > 1.5e9) throw new FileError('This photo is too large to open here. Save it with a pixel of 10 cm or more, or cut it to your area.');
  const c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true }), { across, tw, th, count } = I.tiles; x.imageSmoothingQuality = 'high';
  if (I.colours === 5) throw new FileError('This photo is in printing colours (CMYK). Save it as RGB first.');
  const plain = Uint8Array.of(0xff, 0xee, 0, 14, 65, 100, 111, 98, 101, 0, 100, 0, 0, 0, 0, 0); // tells the browser that the colours are red, green and blue already
  if (I.packing === 7) { for (let i = 0; i < count; i++) { let r = await I.raw(i); if (!r || !r.length) continue; if (I.tables && I.tables.length > 4) { const t = I.tables.subarray(0, I.tables.length - 2), o = new Uint8Array(t.length + r.length - 2); o.set(t); o.set(r.subarray(2), t.length); r = o; } if (I.colours === 2) { const o = new Uint8Array(r.length + plain.length); o.set(r.subarray(0, 2)); o.set(plain, 2); o.set(r.subarray(2), 2 + plain.length); r = o; } let m; try { m = await createImageBitmap(new Blob([r], { type: 'image/jpeg' })); } catch { throw new FileError('A part of this photo is damaged.'); } x.drawImage(m, (i % across) * tw * k, Math.floor(i / across) * th * k, m.width * k + 0.5, m.height * k + 0.5); m.close(); } return c; }
  const im = x.createImageData(W, H), d = im.data, n = I.bands, pal = I.palette, div = I.bits === 16 ? 257 : 1; if (![8, 16].includes(I.bits)) throw new FileError(`This picture has ${I.bits} bits to a colour, which Plan cannot draw. Save it as PNG.`); const band = Math.max(1, Math.floor(1.5e7 / I.width / th) || 1) * th;
  for (let r = 0; r < I.height; r += band) { const e = Math.min(I.height - 1, r + band - 1), q = []; for (let b = 0; b < (pal || n < 3 ? 1 : Math.min(4, n)); b++) q.push(await I.read(0, r, I.width - 1, e, { band: b, most: Infinity })); I.forget(); for (let Y = Math.ceil(r * k); Y < H && Math.floor((Y + 0.5) / k) <= e; Y++) { const y = Math.floor((Y + 0.5) / k) - r; if (y < 0) continue; for (let X = 0; X < W; X++) { const o = (Y * W + X) * 4, i = y * I.width + Math.min(I.width - 1, Math.floor((X + 0.5) / k)), v = q.map((p) => p.z[i]); if (v.every((q) => q !== q)) continue; for (let b = 0; b < v.length; b++) if (v[b] !== v[b]) v[b] = 0; if (pal) { const m = pal.length / 3; d[o] = pal[v[0]] >> 8; d[o + 1] = pal[m + v[0]] >> 8; d[o + 2] = pal[2 * m + v[0]] >> 8; } else if (n < 3) d[o] = d[o + 1] = d[o + 2] = I.colours === 0 ? 255 - v[0] / div : v[0] / div; else { d[o] = v[0] / div; d[o + 1] = v[1] / div; d[o + 2] = v[2] / div; } d[o + 3] = n >= 4 && !pal && v.length > 3 ? v[3] / div : 255; } } }
  x.putImageData(im, 0, 0); return c;
});
