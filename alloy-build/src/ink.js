// Words in any script as a picture of their ink, for a PDF whose own fonts only hold Latin letters. The browser does the shaping, with the
// fonts the person has, so conjuncts and right-to-left scripts come out as they do on the screen.
const PX = 160, PAD = 40; // pixels to one letter height: about 1700 to the inch at the size of a room name

/** Returns ink(text, bold) -> { px, w, h, x, base, adv, bits } (1 bit a pixel, rows padded to bytes; x and base = where the writing starts) or null. */
export function createInk(doc) {
  const kept = new Map(), c = doc.createElement('canvas');
  return (s, bold) => {
    const k = (bold ? 'b' : '') + s; if (kept.has(k)) return kept.get(k); let g = c.getContext?.('2d', { willReadFrequently: true }); if (!g) return null;
    const font = `${bold ? 700 : 400} ${PX}px Helvetica, Arial, "Noto Sans", system-ui, sans-serif`; g.font = font; const m = g.measureText(s), adv = m.width, x = PAD + Math.max(0, Math.ceil(m.actualBoundingBoxLeft || 0)), up = Math.ceil(Math.max(PX, m.actualBoundingBoxAscent || 0)) + 4, down = Math.ceil(Math.max(PX * 0.35, m.actualBoundingBoxDescent || 0)) + 4;
    const w = c.width = Math.min(16000, Math.ceil(x + Math.max(adv, m.actualBoundingBoxRight || 0) + PAD)), h = c.height = up + down; g = c.getContext('2d', { willReadFrequently: true }); g.font = font; g.fillStyle = '#000'; g.fillText(s, x, up); // a new size clears the canvas and its settings
    const d = g.getImageData(0, 0, w, h).data, row = Math.ceil(w / 8), bits = new Uint8Array(row * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 127) bits[j * row + (i >> 3)] |= 128 >> (i & 7);
    const r = { px: PX, w, h, x, base: up, adv, bits }; kept.set(k, r); return r;
  };
}
