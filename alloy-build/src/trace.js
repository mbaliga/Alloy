// Drawings under the model, to trace: a picture or the lines of a DXF. The document keeps where one lies and its scale; the drawing itself is an
// asset beside the document, so undo steps stay small. A saved copy carries its assets along.
import { rot, add, sub, mul, bounds } from './geom.js';
import { readDxf, tracer, DxfError } from './dxf-in.js';

const MAX = 1800, r1 = (v) => Math.round(v * 1000) / 1000;
/** A point of the drawing (its own units, y up, from its lower left corner) in the building, and back. */
export const placed = (u, p) => add(u.at, rot(mul(p, u.scale), u.turn || 0));
export const unplaced = (u, p) => mul(rot(sub(p, u.at), -(u.turn || 0)), 1 / u.scale);
export const corners = (u, a) => [[0, 0], [a.w, 0], [a.w, a.h], [0, a.h]].map((p) => placed(u, p));
/** The visible lines of a DXF underlay, in the building. */
export const lines = (u, a) => a.layers.filter((l) => !u.off.includes(l.name)).flatMap((l) => l.lines.map((q) => q.map((p) => placed(u, p))));

/** A drawing without the few things that lie far from all the rest, a forgotten dot kilometres off: with them it would be too small to see, and its size would tell nothing. */
function onlyNear(d) {
  const join = (L) => bounds(L.flatMap((x) => [x.min, x.max])), all = d.layers.flatMap((l) => l.lines.map((q) => ({ q, ...bounds(q) }))); let main = all;
  for (const k of [0, 1]) { // along each axis: the largest run of lines with no space between them, and what lies within three times its size
    const S = [...main].sort((a, b) => a.min[k] - b.min[k]), runs = []; let end = -Infinity; for (const x of S) { if (x.min[k] > end) runs.push([]); runs.at(-1).push(x); end = Math.max(end, x.max[k]); } const G = runs.map((l) => ({ l, ...join(l) })); let i = G.reduce((a, g, j) => (g.l.length > G[a].l.length ? j : a), 0), j = i; if (!G.length) return d;
    const far = 3 * Math.max(G[i].max[0] - G[i].min[0], G[i].max[1] - G[i].min[1]); while (i > 0 && G[i].min[k] - G[i - 1].max[k] < far) i--; while (j < G.length - 1 && G[j + 1].min[k] - G[j].max[k] < far) j++; main = G.slice(i, j + 1).flatMap((g) => g.l);
  }
  const far = all.length - main.length; if (!far || main.length < 4 || far > Math.max(2, all.length / 20)) return d; const keep = new Set(main.map((x) => x.q)); return { ...d, box: join(main), layers: d.layers.map((l) => ({ ...l, lines: l.lines.filter((q) => keep.has(q)) })), skipped: { ...d.skipped, far } };
}
/** The lines of a DXF as an asset, moved so that its lower left corner is the origin. Returns { asset, scale (mm per unit), sure, skipped }. */
export function dxfAsset(text) {
  const d = onlyNear(readDxf(text)), o = d.box.min, w = d.box.max[0] - o[0], h = d.box.max[1] - o[1]; if (!(Math.max(w, h) > 0)) throw new DxfError('There are no lines to trace in this DXF');
  const guess = Math.max(w, h) < 400 ? 1000 : Math.max(w, h) < 4000 ? 25.4 : 1, scale = d.unit ?? guess, real = Math.max(w, h) * scale; // without a unit, a building is taken to be 4 to 400 m long
  return { asset: { kind: 'dxf', w: r1(w), h: r1(h), layers: d.layers.map((l) => ({ name: l.name, on: l.on, lines: l.lines.map((q) => q.map((p) => [r1(p[0] - o[0]), r1(p[1] - o[1])])) })) }, scale, sure: d.unit != null && real > 1500 && real < 2e6, skipped: d.skipped };
}
const PARTS = { text: ['text', 'texts'], hatches: ['hatch', 'hatches'], dimensions: ['dimension', 'dimensions'], mesh: ['mesh', 'meshes'], other: ['other part', 'other parts'], far: ['line far from all the rest', 'lines far from all the rest'] };
/** What of a DXF did not come along, in words, or '' when all of it did: "Not in it: 3 texts and 2 other parts". */
export function leftOut(skipped) { const l = Object.entries(PARTS).filter(([k]) => skipped?.[k]).map(([k, [one, many]]) => `${skipped[k]} ${skipped[k] === 1 ? one : many}`); return l.length ? `Not in it: ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]}${Object.keys(skipped).some((k) => k !== 'far' && skipped[k]) ? '. Only lines and curves are traced' : ''}` : ''; }
/** A picture as an asset, made smaller when it is large. Browser only. */
export async function imageAsset(file) {
  const url = URL.createObjectURL(file); try {
    const im = new Image(); im.src = url; try { await im.decode(); } catch (_) { throw new DxfError('That picture could not be read'); } const k = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); return { asset: { kind: 'image', w, h, url: c.toDataURL('image/jpeg', 0.82) } };
  } finally { URL.revokeObjectURL(url); }
}
/** An asset out of a file someone else may have written: only a picture inside the file itself, or plain numbers. Null when it is neither. */
export function checkAsset(a) {
  const n = (v) => Number.isFinite(v) && Math.abs(v) < 1e9; if (!a || !n(a.w) || !n(a.h) || a.w < 0 || a.h < 0) return null;
  if (a.kind === 'image') return typeof a.url === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a.url) && a.w > 0 && a.h > 0 ? { kind: 'image', w: a.w, h: a.h, url: a.url } : null;
  if (a.kind !== 'dxf' || !Array.isArray(a.layers)) return null;
  const layers = a.layers.filter((l) => l && Array.isArray(l.lines)).map((l) => ({ name: String(l.name).slice(0, 255), on: l.on !== false, lines: l.lines.filter((q) => Array.isArray(q) && q.length > 1 && q.every((p) => Array.isArray(p) && n(p[0]) && n(p[1]))) })); return layers.length ? { kind: 'dxf', w: a.w, h: a.h, layers } : null;
}
/** The assets a document uses, taken from a saved file. */
export function takeAssets(file) { const out = new Map(); for (const u of Array.isArray(file?.underlays) ? file.underlays : []) { const a = checkAsset(file.assets?.[u?.asset]); if (a) out.set(u.asset, a); } return out; }

/** A short id from the content, so the same drawing is kept once. */
export function assetId(a) { const s = a.kind === 'image' ? a.url : JSON.stringify(a.layers); let h = 2166136261, k = 5381; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 16777619); k = (Math.imul(k, 33) + s.charCodeAt(i)) | 0; } return 'a' + (h >>> 0).toString(36) + (k >>> 0).toString(36) + s.length.toString(36); }

/** One tracer for the drawings shown on a level; made again only when they change. */
export function makeTracer() { let key = '', T = null; return (list, assets) => { const L = list.filter((u) => u.kind === 'dxf' && !u.hidden && assets.get(u.asset)), k = L.map((u) => [u.asset, u.at, u.scale, u.turn, u.off].join('|')).join('#'); if (k !== key) { key = k; T = L.length ? tracer(L.flatMap((u) => lines(u, assets.get(u.asset)))) : null; } return T; }; }
