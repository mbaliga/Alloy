// Pictures: what kind a file is and how large, read from its first bytes, and the small world file some come with. Browsers draw them.
import { FileError } from './err.js';

const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0, tag = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
/** { type, w, h } or null when it is not a picture Plan can draw. */
export function sizeOf(b) {
  if (b.length > 24 && u32(b, 0) === 0x89504e47) return { type: 'image/png', w: u32(b, 16), h: u32(b, 20) };
  if (b[0] === 0xff && b[1] === 0xd8) { let turn = 1; for (let i = 2; i + 9 < b.length; ) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 1) { i += 2; continue; } const n = (b[i + 2] << 8) | b[i + 3]; if (m === 0xe1 && tag(b, i + 4, 4) === 'Exif') turn = exifTurn(b.subarray(i + 10, i + 2 + n)); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const h = (b[i + 5] << 8) | b[i + 6], w = (b[i + 7] << 8) | b[i + 8]; return { type: 'image/jpeg', ...(turn > 4 ? { w: h, h: w } : { w, h }) }; } i += 2 + n; } return null; }
  if (tag(b, 0, 4) === 'RIFF' && tag(b, 8, 4) === 'WEBP') { const k = tag(b, 12, 4); if (k === 'VP8X') return { type: 'image/webp', w: 1 + b[24] + (b[25] << 8) + (b[26] << 16), h: 1 + b[27] + (b[28] << 8) + (b[29] << 16) }; if (k === 'VP8 ') return { type: 'image/webp', w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff }; if (k === 'VP8L') return { type: 'image/webp', w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0xf) << 10) | (b[23] << 2) | (b[22] >> 6)) }; }
  if (/^GIF8/.test(tag(b, 0, 4))) return { type: 'image/gif', w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8) }; if (tag(b, 0, 2) === 'BM' && b.length > 26) { const v = new DataView(b.buffer, b.byteOffset); return { type: 'image/bmp', w: v.getInt32(18, true), h: Math.abs(v.getInt32(22, true)) }; } return null;
}
function exifTurn(t) { try { const v = new DataView(t.buffer, t.byteOffset, t.byteLength), le = v.getUint16(0) === 0x4949, o = v.getUint32(4, le), n = v.getUint16(o, le); for (let i = 0; i < n; i++) if (v.getUint16(o + 2 + i * 12, le) === 0x112) return v.getUint16(o + 10 + i * 12, le); } catch { /* no turn written */ } return 1; }
/** A world file (.jgw, .pgw, .tfw, .wld): six numbers from the middle of a pixel to the map. Returns [a, b, c, d, e, f] with X = a col + b row + c, Y = d col + e row + f from the picture's upper left corner. */
export function readWorld(text) { const v = text.trim().split(/\s+/).map(Number); if (v.length < 6 || !v.slice(0, 6).every(Number.isFinite) || !(Math.abs(v[0] * v[3] - v[1] * v[2]) > 0)) throw new FileError('The world file beside this picture cannot be read.'); const [a, d, b, e, c, f] = v; return [a, b, c - a / 2 - b / 2, d, e, f - d / 2 - e / 2]; }
/**
 * The pages of a scanned PDF, as scanners and phone apps write them: one JPEG that fills the page. Returns [{ bytes, type, w, h }], or null
 * when the PDF is a real drawing or is packed another way: a logo in the corner of a drawing is never taken for the drawing.
 */
export function scanInPdf(b) {
  const s = new TextDecoder('latin1').decode(b); if (s.includes('/Encrypt')) throw new FileError('This PDF has a password. Save it without one first.'); const out = [], shapes = [...s.matchAll(/\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/g)].slice(0, 500).map((m) => Math.abs((m[3] - m[1]) / (m[4] - m[2])));
  for (let i = 0; out.length < 50; ) { const at = s.indexOf('/DCTDecode', i); if (at < 0) break; const a0 = s.indexOf('stream', at), e = a0 < 0 ? -1 : s.indexOf('endstream', a0 + 6); if (e < 0) break; i = e; const a = a0 + 6 + (s[a0 + 6] === '\r' ? 2 : 1), j = b.subarray(a, e), z = sizeOf(j); if (!z || z.w * z.h < 4e5) continue; const r = z.w / z.h; if (shapes.some((q) => Math.abs(q / r - 1) < 0.03 || Math.abs(1 / q / r - 1) < 0.03)) out.push({ bytes: j, ...z }); }
  return out.length ? out : null;
}
