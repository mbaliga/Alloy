// Words as a picture of their ink, for a PDF whose own fonts hold only Western European letters. The browser does the shaping, in the font the
// page shows, so Polish, Greek, Hindi and right-to-left words come out as they do on the screen.
import { cssFont } from './shapes.js';

/** How fine: 600 dots to the inch, and for large letters no finer than this many pixels to a letter's height. */
const DPI = 600, MOST = 400, LEAST = 64, WIDEST = 12000;
/** Returns ink(line, n) -> { px, w, h, x, base, adv, bits }, or null when this browser cannot draw it: 1 bit a pixel, rows filled up to whole bytes, `x` and `base` where the writing starts, `adv` how wide it is, all in pixels, and `px` the pixels to the size of the letters. */
export function createInk(doc) {
  const c = doc.createElement('canvas');
  return (line, n) => {
    const fresh = () => c.getContext?.('2d', { willReadFrequently: true }); let g = fresh(), px = Math.round(Math.max(LEAST, Math.min(MOST, (n.size / 25.4) * DPI))); if (!g) return null;
    const size = () => { g.font = cssFont(n, px); const m = g.measureText(line); return { m, adv: m.width, x: px / 4 + Math.max(0, Math.ceil(m.actualBoundingBoxLeft || 0)) | 0 }; }; let s = size(); if (s.adv > WIDEST) { px = Math.max(8, Math.floor((px * WIDEST) / s.adv)); s = size(); }
    const base = Math.ceil(Math.max(px, s.m.actualBoundingBoxAscent || 0)) + 4, down = Math.ceil(Math.max(px * 0.35, s.m.actualBoundingBoxDescent || 0)) + 4, w = c.width = Math.ceil(s.x + Math.max(s.adv, s.m.actualBoundingBoxRight || 0) + px / 4), h = c.height = base + down;
    g = fresh(); g.font = cssFont(n, px); g.fillStyle = '#000'; g.textBaseline = 'alphabetic'; g.fillText(line, s.x, base); // a new size clears the canvas and its settings
    const d = g.getImageData(0, 0, w, h)?.data; if (!d) return null; const row = Math.ceil(w / 8), bits = new Uint8Array(row * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 127) bits[j * row + (i >> 3)] |= 128 >> (i & 7);
    return { px, w, h, x: s.x, base, adv: s.adv, bits };
  };
}
/** Bytes in the run-length code of PostScript and PDF: a picture of writing is mostly empty. As text with a character to a byte. */
export function runLength(b) {
  const out = []; let i = 0; const put = (from, to) => { out.push(to - from - 1); for (let k = from; k < to; k++) out.push(b[k]); };
  while (i < b.length) {
    let j = i + 1; while (j < b.length && j - i < 128 && b[j] === b[i]) j++; if (j - i > 2) { out.push(257 - (j - i), b[i]); i = j; continue; }
    j = i; while (j < b.length && j - i < 128 && !(j + 2 < b.length && b[j] === b[j + 1] && b[j] === b[j + 2])) j++; put(i, j); i = j;
  }
  out.push(128); let s = ''; for (let k = 0; k < out.length; k += 8192) s += String.fromCharCode(...out.slice(k, k + 8192)); return s;
}
