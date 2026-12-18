// Render tab, pixel side. Pure functions over RGBA byte arrays (top row first), no DOM: tested headless (test_render.mjs).
// The mask, the provider masks, depth and edge maps, the frame of the guide, resampling and the composite that keeps the object's pixels exact.

export const ASPECTS = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9 };
export const SIZES = [768, 1024, 1536];

/** Output pixel size for an aspect and a long edge: both edges multiples of 16 (what the image models take). */
export function outSize(aspect = '1:1', long = 1024) {
  const a = ASPECTS[aspect] || 1, r16 = (v) => Math.max(16, Math.round(v / 16) * 16);
  return a >= 1 ? { w: r16(long), h: r16(long / a) } : { w: r16(long * a), h: r16(long) };
}

/** The framing guide: the largest rectangle of the aspect inside the free part of the view (W x H, minus what a sheet covers), centred in it, pad px from its edges. */
export function frameRect(W, H, aspect = '1:1', { insetL = 0, insetB = 0, insetT = 0, pad = 24 } = {}) {
  const a = ASPECTS[aspect] || 1;
  const fx = insetL + pad, fy = insetT + pad, fw = Math.max(16, W - insetL - 2 * pad), fh = Math.max(16, H - insetB - insetT - 2 * pad);
  let w = fw, h = w / a; if (h > fh) { h = fh; w = h * a; }
  return { x: Math.round(fx + (fw - w) / 2), y: Math.round(fy + (fh - h) / 2), w: Math.round(w), h: Math.round(h) };
}

/** The object's alpha (0..255) from the mask layer (white object on black): its red channel. */
export function alphaOf(mask) { const n = mask.length / 4, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = mask[i * 4]; return a; }

/** The beauty layer with the object's alpha in its alpha channel (a PNG of the object alone). */
export function withAlpha(beauty, alpha) { const o = new Uint8ClampedArray(beauty.length); for (let i = 0; i < alpha.length; i++) { const k = i * 4; o[k] = beauty[k]; o[k + 1] = beauty[k + 1]; o[k + 2] = beauty[k + 2]; o[k + 3] = alpha[i]; } return o; }

/** Grow a binary mask (alpha > 0) by r px (square), so a soft edge pixel is never handed to the model to repaint. */
export function grow(alpha, w, h, r = 1) {
  const on = new Uint8Array(alpha.length); for (let i = 0; i < alpha.length; i++) on[i] = alpha[i] > 0 ? 1 : 0;
  if (r <= 0) return on;
  const o = new Uint8Array(on.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let hit = 0; for (let dy = -r; dy <= r && !hit; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -r; dx <= r; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && on[yy * w + xx]) { hit = 1; break; } } }
    o[y * w + x] = hit;
  }
  return o;
}

/**
 * Provider masks. 'keep-alpha' (OpenAI): opaque where the object is (kept), fully transparent where the model may paint.
 * 'white-edit' (Flux Fill, inpainting): white where the model paints, black where the object is.
 * Kept = the pixels the object covers fully (alpha 255), and nothing else: those are exactly the pixels the composite takes from the render, so no pixel the
 * model was told to keep is ever replaced by its output, and a partly covered edge pixel gets a real painted background to be blended over (composite).
 */
export function providerMask(alpha, w, h, kind = 'keep-alpha') {
  const g = new Uint8Array(alpha.length), o = new Uint8ClampedArray(alpha.length * 4); for (let i = 0; i < alpha.length; i++) g[i] = alpha[i] === 255 ? 1 : 0;
  for (let i = 0; i < g.length; i++) {
    const k = i * 4;
    if (kind === 'keep-alpha') { o[k] = o[k + 1] = o[k + 2] = 255; o[k + 3] = g[i] ? 255 : 0; }
    else { const v = g[i] ? 0 : 255; o[k] = o[k + 1] = o[k + 2] = v; o[k + 3] = 255; }
  }
  return o;
}

/** The beauty layer over a flat backdrop colour (an opaque picture for models that take no alpha). */
export function flatten(beauty, alpha, bg = [128, 128, 128]) {
  const o = new Uint8ClampedArray(beauty.length);
  for (let i = 0; i < alpha.length; i++) { const k = i * 4, a = alpha[i] / 255; for (let c = 0; c < 3; c++) o[k + c] = Math.round(beauty[k + c] * a + bg[c] * (1 - a)); o[k + 3] = 255; }
  return o;
}

/** Depth stretched over the object (near = white, far = dark grey, background black), the convention of depth ControlNets. */
export function depthMap(depth, alpha) {
  let lo = 255, hi = 0; for (let i = 0; i < alpha.length; i++) if (alpha[i] === 255) { const v = depth[i * 4]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1, hi - lo), o = new Uint8ClampedArray(depth.length);
  for (let i = 0; i < alpha.length; i++) { const k = i * 4, v = alpha[i] >= 128 ? Math.round(40 + 215 * Math.min(1, Math.max(0, (depth[k] - lo) / span))) : 0; o[k] = o[k + 1] = o[k + 2] = v; o[k + 3] = 255; }
  return o;
}

/** Edge map: white lines on black at the silhouette (the mask ends) and at creases (the depth bends: a Laplacian, so a flat face seen at an angle has none). */
export function edgeMap(depthRgba, alpha, w, h, { threshold = 24 } = {}) {
  const o = new Uint8ClampedArray(w * h * 4), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && alpha[y * w + x] >= 128, d = (x, y) => depthRgba[(y * w + x) * 4];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const me = on(x, y); let edge = false;
    if (me) {
      if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) edge = true;
      else edge = Math.abs(4 * d(x, y) - d(x - 1, y) - d(x + 1, y) - d(x, y - 1) - d(x, y + 1)) > threshold;
    }
    const k = (y * w + x) * 4, v = edge ? 255 : 0; o[k] = o[k + 1] = o[k + 2] = v; o[k + 3] = 255;
  }
  return o;
}

/** Resize src (sw x sh) to cover dw x dh (centre crop, bilinear): the model's picture laid over the render, whatever size it came back at. */
export function resampleCover(src, sw, sh, dw, dh) {
  const s = Math.max(dw / sw, dh / sh), ox = (sw * s - dw) / 2, oy = (sh * s - dh) / 2, o = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5 + oy) / s - 0.5)), y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5 + ox) / s - 0.5)), x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0, k = (y * dw + x) * 4;
      for (let c = 0; c < 4; c++) {
        const a = src[(y0 * sw + x0) * 4 + c], b = src[(y0 * sw + x1) * 4 + c], cc = src[(y1 * sw + x0) * 4 + c], dd = src[(y1 * sw + x1) * 4 + c];
        o[k + c] = Math.round((a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd * tx) * ty);
      }
    }
  }
  return o;
}

/**
 * Faithful composite: the render's own pixel wherever the object is (alpha 255), the model's pixel where it is not, a blend on the soft edge.
 * `bg` (rgb): the render was drawn over that backdrop, so an edge pixel already holds object x t + bg x (1 - t); the backdrop's share is swapped for the
 * model's (object x t + ai x (1 - t)), never blended in twice. Without `bg` the render's colour is taken as the object's own.
 */
export function composite(beauty, alpha, ai, bg = null) {
  const o = new Uint8ClampedArray(beauty.length);
  for (let i = 0; i < alpha.length; i++) {
    const k = i * 4, a = alpha[i];
    if (a === 255) { o[k] = beauty[k]; o[k + 1] = beauty[k + 1]; o[k + 2] = beauty[k + 2]; }
    else if (a === 0) { o[k] = ai[k]; o[k + 1] = ai[k + 1]; o[k + 2] = ai[k + 2]; }
    else { const t = a / 255; for (let c = 0; c < 3; c++) o[k + c] = Math.round(bg ? beauty[k + c] + (ai[k + c] - bg[c]) * (1 - t) : beauty[k + c] * t + ai[k + c] * (1 - t)); }
    o[k + 3] = 255;
  }
  return o;
}

/** How many object pixels (alpha 255) differ between the render and the result: 0 after a Faithful composite. */
export function changedInside(beauty, alpha, out) { let n = 0; for (let i = 0; i < alpha.length; i++) if (alpha[i] === 255) { const k = i * 4; if (beauty[k] !== out[k] || beauty[k + 1] !== out[k + 1] || beauty[k + 2] !== out[k + 2]) n++; } return n; }

/** Share of the picture the object covers (0..1): a pose with the object out of frame is caught before anything is sent. */
export function coverage(alpha) { let n = 0; for (let i = 0; i < alpha.length; i++) if (alpha[i] >= 128) n++; return alpha.length ? n / alpha.length : 0; }

/** base64 <-> bytes, for request bodies and responses (no DOM). */
export function b64ToBytes(b64) { const s = String(b64).replace(/^data:[^,]*,/, ''); if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const bin = atob(s), o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }
export function bytesToB64(bytes) { if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64'); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
