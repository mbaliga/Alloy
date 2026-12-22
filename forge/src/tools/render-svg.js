// Headless views: orthographic, flat-shaded, painter's algorithm, returned as SVG (no WebGL, no canvas, no DOM). Used by the tool registry's
// `render` tool so the report has pictures with no browser. Pure functions of the meshes.
//
//   renderSvg(bodies, { view: 'iso'|'top'|'front'|'right', width, height }) -> string (an SVG document)
//   svgDataUrl(svg) -> 'data:image/svg+xml;base64,...'

import { VIEWPORT } from '../../../packages/core/src/tokens.js';

const VIEWS = {
  // [right, up, toward the viewer] unit vectors: a point p is drawn at (p.right, p.up) and its depth is p.toward
  iso: null, // set below from a computed basis
  top: { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] },
  front: { r: [1, 0, 0], u: [0, 0, 1], f: [0, -1, 0] },
  right: { r: [0, 1, 0], u: [0, 0, 1], f: [1, 0, 0] },
};
// a clean isometric basis, computed instead of typed
{
  const f = [1, -1, 1].map((v) => v / Math.sqrt(3)); // looking from +x, -y, +z towards the origin
  const up0 = [0, 0, 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
  const r = norm(cross(up0, f)), u = cross(f, r);
  VIEWS.iso = { r, u, f };
}
export const VIEW_LABELS = { iso: 'Isometric', top: 'Top', front: 'Front', right: 'Right' };
const PALETTE = VIEWPORT.body_palette; // packages/tokens/theme.json
const BACKDROP = VIEWPORT.fixed.svg_backdrop;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderSvg(bodies, { view = 'iso', width = 640, height = 480, title = '' } = {}) {
  const V = VIEWS[view]; if (!V) throw new Error(`no view "${view}" (iso, top, front, right)`);
  const tris = [];
  let i0 = 0;
  for (const b of bodies) {
    const m = b.mesh || b.view; if (!m || !m.pos || !m.idx) continue;
    const base = hex(b.color && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : PALETTE[i0++ % PALETTE.length]), p = m.pos, ix = m.idx;
    for (let t = 0; t < ix.length; t += 3) {
      const A = ix[t] * 3, B = ix[t + 1] * 3, C = ix[t + 2] * 3, P = [[p[A], p[A + 1], p[A + 2]], [p[B], p[B + 1], p[B + 2]], [p[C], p[C + 1], p[C + 2]]];
      const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const nl = Math.hypot(...n); if (nl < 1e-12) continue; n = n.map((v) => v / nl);
      const facing = n[0] * V.f[0] + n[1] * V.f[1] + n[2] * V.f[2];
      if (facing < -0.02) continue; // back face (the meshes are closed, so the front faces cover everything)
      const pts = P.map((q) => [q[0] * V.r[0] + q[1] * V.r[1] + q[2] * V.r[2], q[0] * V.u[0] + q[1] * V.u[1] + q[2] * V.u[2], q[0] * V.f[0] + q[1] * V.f[1] + q[2] * V.f[2]]);
      tris.push({ pts, depth: (pts[0][2] + pts[1][2] + pts[2][2]) / 3, shade: 0.45 + 0.55 * Math.max(0, facing * 0.8 + n[2] * 0.2 + 0.1), base });
    }
  }
  if (!tris.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${BACKDROP}"/><text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-family="monospace" font-size="14" fill="${VIEWPORT.fixed.svg_note}">nothing to draw</text></svg>`;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const t of tris) for (const q of t.pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
  const pad = 24, s = Math.min((width - 2 * pad) / Math.max(x1 - x0, 1e-9), (height - 2 * pad) / Math.max(y1 - y0, 1e-9));
  const ox = (width - (x1 - x0) * s) / 2 - x0 * s, oy = (height + (y1 - y0) * s) / 2 + y0 * s;
  const X = (v) => (v * s + ox).toFixed(1), Y = (v) => (oy - v * s).toFixed(1);
  tris.sort((a, b) => a.depth - b.depth); // far to near
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(title || VIEW_LABELS[view])}"><rect width="100%" height="100%" fill="${BACKDROP}"/>`];
  for (const t of tris) {
    const [a, b, c] = t.pts, area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * s * s / 2;
    if (area < 0.15) continue; // smaller than a fraction of a pixel
    const col = t.base.map((v) => Math.round(Math.min(255, v * t.shade))).join(',');
    out.push(`<path d="M${X(a[0])} ${Y(a[1])}L${X(b[0])} ${Y(b[1])}L${X(c[0])} ${Y(c[1])}Z" fill="rgb(${col})" stroke="rgb(${col})" stroke-width="0.4"/>`);
  }
  out.push('</svg>');
  return out.join('');
}

export function svgDataUrl(svg) {
  const b64 = typeof Buffer !== 'undefined' ? Buffer.from(svg, 'utf8').toString('base64') : btoa(unescape(encodeURIComponent(svg)));
  return 'data:image/svg+xml;base64,' + b64;
}
