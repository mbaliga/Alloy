// Where the names of streets go on the map: on a straight stretch between two crossings where there is one, level with the street, and never
// over one another or over what is already there. Nothing here needs a browser.
import { cumLength, along } from '../geo.js';

/** The room words take when they are turned by `a`: [x, y, half width, half height]. */
export const boxAt = (x, y, w, h, a = 0) => { const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return [x, y, (w * c + h * s) / 2, (w * s + h * c) / 2]; };
export const clear = (b, used, gap = 4) => !used.some((u) => Math.abs(u[0] - b[0]) < u[2] + b[2] + gap && Math.abs(u[1] - b[1]) < u[3] + b[3] + gap);

/** The stretches of every named street between its crossings with other streets, in metres along it. Worked out once for a plan. */
export function stretches(roads) {
  const at = new Map(); for (const r of roads) for (const n of new Set(r.nodes || [])) at.set(n, [...(at.get(n) || []), r.name || r.id]);
  return roads.filter((r) => r.name && !r.ring && r.pts.length > 1).map((r) => { const c = cumLength(r.pts), L = c[c.length - 1], cuts = [0, ...(r.nodes || []).flatMap((n, i) => (c[i] > 0 && c[i] < L && new Set(at.get(n)).size > 1 ? [c[i]] : [])), L]; return { r, c, L, parts: cuts.slice(1).map((s, i) => [cuts[i], s]).filter(([a, b]) => b - a > 1) }; }).sort((a, b) => (b.r.f + b.r.b) * b.r.laneW - (a.r.f + a.r.b) * a.r.laneW || b.L - a.L);
}
/**
 * list: from stretches(); t: { k, x, y } from metres to the screen; width(text); size: the height of a letter; w, h: the screen; used: the room that is taken, to which this adds.
 * Gives [{ text, x, y, a, closed }]. A name comes again only `apart` pixels on.
 */
export function placeNames(list, t, { width, size = 11.5, w, h, used = [], apart = 560 }) {
  const out = [], seen = new Map(); for (const { r, c, L, parts } of list) {
    const wide = width(r.name); if (L * t.k < wide + 12) continue;
    /** The words laid along the street round `s`, or null where it bends too much for them or leaves the screen. */
    const lay = (s, bend) => { const half = wide / 2 / t.k, [p, q, m] = [s - half, s + half, s].map((v) => { const u = along(r.pts, c, Math.max(0, Math.min(L, v))); return [t.x + u.x * t.k, t.y - u.y * t.k]; }), x = (p[0] + q[0] + 2 * m[0]) / 4, y = (p[1] + q[1] + 2 * m[1]) / 4; if (Math.hypot(m[0] - (p[0] + q[0]) / 2, m[1] - (p[1] + q[1]) / 2) > bend) return null; let a = Math.atan2(q[1] - p[1], q[0] - p[0]); if (a > Math.PI / 2) a -= Math.PI; if (a <= -Math.PI / 2) a += Math.PI; const b = boxAt(x, y, wide, size * 1.2, a); return b[0] - b[2] < 2 || b[1] - b[3] < 2 || b[0] + b[2] > w - 2 || b[1] + b[3] > h - 2 ? null : { text: r.name, x, y, a, b, closed: !!r.closed }; };
    const fits = parts.filter(([a, b]) => (b - a) * t.k > wide + 16).map(([a, b]) => (a + b) / 2), spots = [...fits.sort((a, b) => Math.abs(a - L / 2) - Math.abs(b - L / 2)).map((s) => [s, 5]), ...parts.map(([a, b]) => (a + b) / 2).filter((s) => s * t.k > wide / 2 && (L - s) * t.k > wide / 2).sort((a, b) => Math.abs(a - L / 2) - Math.abs(b - L / 2)).map((s) => [s, 8]), ...(parts.length ? [] : [[L / 2, 8]])];
    const had = seen.get(r.name) || []; for (const [s, bend] of spots) { const q = lay(s, bend); if (!q || had.some((o) => Math.hypot(o[0] - q.x, o[1] - q.y) < apart) || !clear(q.b, used)) continue; had.push([q.x, q.y]); used.push(q.b); out.push(q); } if (had.length) seen.set(r.name, had);
  }
  return out;
}

const ROOM = 30;
/** How far to move the map, in pixels, so that a spot on the screen comes to the middle of what the controls leave free. Nothing in a direction where it is well in view. */
export function shiftTo([x, y], [l, t, r, d], w, h) { const go = (v, a, b) => { const m = Math.min(ROOM, Math.max(0, (b - a) / 4)); return v < a + m || v > b - m ? Math.round(v - (a + b) / 2) : 0; }; return [go(x, l, w - r), go(y, t, h - d)]; }
