// Files in and out, the parts that need no browser: what a file is, what an export holds, file names, and placing what came in.
// The browser parts (picking, saving, drawing a PNG) are in ui/main.js.
import { fromFile, usable, FORMAT, LIMIT } from './doc.js';
import { readText } from './decode.js';
import { inkBox, inkBoxes } from './words.js';
import { fromSVG } from './svg.js';
import { fromDXF } from './dxf.js';
import { readFig, figToLayers } from './fig.js';
import { boxOf, inputsBox, isEmpty, inside } from './scene.js';
import { dimensionGroup } from './dims.js';

/** The largest file Draft reads: past this a phone runs out of memory before the drawing is useful. */
export const MAX_FILE = 30 * 1024 * 1024;
export const OPEN_TYPES = '.alloy-draft,.json,.svg,.dxf,.fig,image/svg+xml,application/dxf';

/** What a file is, from its name and its first bytes: 'drawing', 'svg', 'dxf', or an Error that says why it cannot be read. */
export function kindOf(name, text) {
  const ext = (String(name).toLowerCase().match(/\.([a-z0-9-]+)$/) || [])[1] || '', head = String(text).slice(0, 2048).replace(/^\uFEFF/, '').trimStart();
  if (ext === 'alloy-draft' || (head.startsWith('{') && head.includes(`"${FORMAT}"`))) return 'drawing';
  if (ext === 'svg' || /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  if (ext === 'dxf' || /^\s*(999|0)\s*\r?\n/.test(head)) { if (head.startsWith('AutoCAD Binary DXF')) return new Error('This is a binary DXF. Save it as an ASCII DXF and open that.'); return 'dxf'; }
  if (ext === 'dwg' || head.startsWith('AC10')) return new Error('DWG files cannot be opened. Save the drawing as DXF in your CAD program and open that.');
  return new Error(`Draft opens .alloy-draft, Figma, SVG and DXF files. "${name}" is none of these.`);
}

/**
 * Shapes that lie further out than a drawing reaches, as a survey or a map in national coordinates does, brought to the middle; the same list when
 * they are near enough. The middle is that of the shapes one by one, so that a stray one far off does not carry the rest away.
 */
export function bringNear(nodes) {
  const boxes = [], look = (list) => { for (const n of list) { if (n.kind === 'group') look(n.children || []); else { const b = inputsBox([n]); if (!isEmpty(b)) boxes.push(b); } } }; look(nodes);
  if (!boxes.some((b) => b.x0 < -LIMIT || b.y0 < -LIMIT || b.x1 > LIMIT || b.y1 > LIMIT)) return nodes;
  const mid = (f) => { const v = boxes.map(f).sort((a, b) => a - b); return v[v.length >> 1]; }; return shiftInputs(nodes, -mid((b) => (b.x0 + b.x1) / 2), -mid((b) => (b.y0 + b.y1) / 2));
}
/** Leaves out the layers Draft could not hold, and says how many: one letter too small to draw does not refuse a whole file. */
function sift(r) {
  const near = bringNear(r.nodes), { nodes, left } = usable(near), notes = left ? [...r.notes, `${left} × layers with no size, or too small or too far out to draw`] : r.notes;
  return { nodes: neat(nodes), notes, ...(r.layer ? { layer: r.layer } : {}), ...(r.sizeless ? { sizeless: true } : {}), ...(r.unitless ? { unitless: r.unitless } : {}), ...(near !== r.nodes ? { moved: true } : {}) };
}

/**
 * Read a file: { kind: 'drawing', doc } or { kind: 'shapes', nodes, notes, layer?, moved?, sizeless?, unitless? }. `layer` is the DXF layer everything in it was on, `moved`
 * says that it lay far out and was brought to the middle, `sizeless` that an SVG gives no size and was read at `ppi` to the inch, and `unitless` the unit ('mm' or 'in') a DXF that names none was read in, which `unit` can set. Errors are in words.
 */
export function readAny(name, text, { ppi, unit } = {}) {
  if (text.length > MAX_FILE) throw new Error(`"${name}" is larger than 30 MB, which is more than Draft can open on a phone.`);
  const k = kindOf(name, text); if (k instanceof Error) throw k;
  if (k === 'drawing') return { kind: 'drawing', doc: fromFile(text) };
  const r = sift(k === 'svg' ? fromSVG(text, { ppi }) : fromDXF(text, { unit }));
  if (!r.nodes.length) throw new Error(`"${name}" has nothing in it that Draft can draw.${r.notes.length ? ` It holds ${r.notes.join(', ')}.` : ''}`);
  return { kind: 'shapes', ...r };
}

/** 'fig' when the bytes are a Figma file (its own header, or an archive named .fig), else null: then read it as text. */
export function kindOfBytes(name, u8) {
  const head = String.fromCharCode(...u8.subarray(0, 8));
  if (head === 'fig-kiwi' || head === 'fig-jam.') return 'fig';
  if (u8[0] === 0x50 && u8[1] === 0x4b && (/\.fig$/i.test(name) || new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 4096))).includes('canvas.fig'))) return 'fig';
  return /\.fig$/i.test(name) ? 'fig' : null;
}
/** Read any file Draft opens, from its bytes: as readAny, plus Figma files. */
export async function readFile(name, u8) {
  if (u8.length > MAX_FILE) throw new Error(`"${name}" is larger than 30 MB, which is more than Draft can open on a phone.`);
  if (kindOfBytes(name, u8) === 'fig') { const got = figToLayers(await readFig(u8)), r = sift(got.pages > 1 ? { nodes: sideBySide(got.nodes), notes: [...got.notes, `${got.pages} pages, set side by side`] } : got); if (!r.nodes.length) throw new Error(`"${name}" has nothing in it that Draft can draw.${r.notes.length ? ` It holds ${r.notes.join(', ')}.` : ''}`); return { kind: 'shapes', ...r }; }
  return readAny(name, readText(u8));
}

export { inputsBox };
/** The pages of a file, each a group, in a row from left to right with their tops level: a file's pages all start at the same place. */
export function sideBySide(pages) {
  const boxes = pages.map((p) => { const b = inputsBox([p]); return isEmpty(b) ? { x0: 0, y0: 0, x1: 0, y1: 0 } : b; }), gap = Math.max(10, ...boxes.map((b) => b.x1 - b.x0)) / 10; let x = boxes[0].x0;
  return pages.flatMap((p, i) => { const b = boxes[i], out = shiftInputs([p], x - b.x0, boxes[0].y0 - b.y0); x += b.x1 - b.x0 + gap; return out; });
}
/** add_shape inputs with their lengths to a millionth of a micron: a file's own units and its place on the page leave digits such as 39.99999999999999 behind, and 40 is meant. */
export function neat(nodes) {
  const r = (v) => Math.round(v * 1e9) / 1e9 + 0, pts = (l) => l.map((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Number.isFinite(v) ? r(v) : v])));
  return nodes.map((n) => { const o = { ...n }; for (const k of ['x', 'y', 'w', 'h', 'radius', 'size']) if (Number.isFinite(o[k])) o[k] = r(o[k]); if (o.anchors) o.anchors = pts(o.anchors); if (o.rings) o.rings = o.rings.map(pts); if (o.stroke) o.stroke = { ...o.stroke, width: r(o.stroke.width), ...(o.stroke.dash ? { dash: o.stroke.dash.map(r) } : {}) }; if (o.children) o.children = neat(o.children); return o; });
}
const shiftAnchor = (a, dx, dy) => { const o = { ...a, x: a.x + dx, y: a.y + dy }; if (a.ix !== undefined) { o.ix = a.ix + dx; o.iy = a.iy + dy; } if (a.ox !== undefined) { o.ox = a.ox + dx; o.oy = a.oy + dy; } return o; };
/** add_shape inputs moved so the middle of their box is at `at` [x, y]. */
export function placeAt(nodes, at) {
  const b = inputsBox(nodes); if (isEmpty(b)) return nodes; return neat(shiftInputs(nodes, at[0] - (b.x0 + b.x1) / 2, at[1] - (b.y0 + b.y1) / 2));
}
function shiftInputs(nodes, dx, dy) {
  return nodes.map((n) => (n.kind === 'group' ? { ...n, children: shiftInputs(n.children || [], dx, dy) } : n.kind === 'frame' ? { ...n, x: n.x + dx, y: n.y + dy, children: shiftInputs(n.children || [], dx, dy) } : n.kind === 'path' ? { ...n, anchors: n.anchors.map((a) => shiftAnchor(a, dx, dy)), ...(n.rings ? { rings: n.rings.map((r) => r.map((a) => shiftAnchor(a, dx, dy))) } : {}) } : { ...n, x: n.x + dx, y: n.y + dy }));
}

/**
 * What an export holds: { nodes, box, what } for the picked layers or the page. One frame picked is cut to the frame's edge, as it is
 * printed; anything else to the layers' own box. Hidden layers are left out. `beside`: with one frame on the page and layers that reach past it,
 * { frame, n }, as the file is larger than the sheet then. With several frames, `sheets` is the same as one export for each of them, with what touches
 * it, and `off` is how many layers lie on none: a PDF has a page for each.
 */
export function exportSet(pageNodes, picked) {
  const shown = (picked && picked.length ? picked : pageNodes).filter((n) => !n.hidden);
  if (!shown.length) return null;
  if (shown.length === 1 && shown[0].type === 'frame') { const f = shown[0]; return { nodes: shown, box: boxOf(f), what: f.name }; }
  const b = inkBoxes(shown);
  if (isEmpty(b)) return null;
  const frames = shown.filter((n) => n.type === 'frame'), n = !(picked && picked.length) && frames.length === 1 ? shown.filter((q) => { const o = inkBox(q), f = boxOf(frames[0]); return q !== frames[0] && !isEmpty(o) && !inside(o, { x0: f.x0 - 1e-6, y0: f.y0 - 1e-6, x1: f.x1 + 1e-6, y1: f.y1 + 1e-6 }); }).length : 0;
  const sheets = frames.length < 2 ? null : frames.map((f) => { const box = boxOf(f), on = (q) => { const o = inkBox(q); return o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0; }; return { nodes: shown.filter((q) => q === f || (q.type !== 'frame' && on(q))), box, what: f.name }; });
  return { nodes: shown, box: null, what: picked && picked.length ? (picked.length === 1 ? picked[0].name : `${picked.length} layers`) : 'page', ...(n ? { beside: { frame: frames[0], n } } : {}), ...(sheets ? { sheets, off: shown.filter((q) => !sheets.some((one) => one.nodes.includes(q))).length } : {}) };
}
/** The same export cut to the one frame on the page. */
export const onlySheet = (set) => (set.beside ? { nodes: set.nodes, box: boxOf(set.beside.frame), what: set.beside.frame.name } : set);

/** An export with the page's dimensions on it: those whose layers are all in the export. Forge sketches take none. `cutOff` says, in words, which of them a frame's edge cuts through or leaves out. */
export function withDimensions(set, page, unit) {
  const g = dimensionGroup(page, set.nodes, unit); if (!g) return set; const f = set.box, out = new Set(); if (f) for (const k of g.children) { const b = inkBox(k); if (b.x0 < f.x0 - 1e-6 || b.y0 < f.y0 - 1e-6 || b.x1 > f.x1 + 1e-6 || b.y1 > f.y1 + 1e-6) out.add(k.of); }
  return { ...set, nodes: [...set.nodes, g], ...(out.size ? { cutOff: `${out.size === 1 ? '1 dimension reaches' : `${out.size} dimensions reach`} past the edge of ${set.what} and ${out.size === 1 ? 'is' : 'are'} cut off there. Drag ${out.size === 1 ? 'it' : 'them'} in, or make the frame larger` } : {}) };
}

/** What a file's name says is in it: the page, when a drawing has several, and the layers picked. */
export const partName = (doc, page, what) => [doc.pages.length > 1 && what !== 'all pages' ? page.name : '', what === 'page' ? '' : what].filter(Boolean).join(' - ') || 'page';
/** A file name from a drawing's name and what is in the file: letters, digits, spaces and a few marks; never empty. */
export function fileName(drawing, what, ext) {
  const clean = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const base = clean(drawing) || 'Drawing', part = clean(what);
  return `${(part && part !== 'page' && part !== base ? `${base} - ${part}` : base).slice(0, 100)}.${ext}`;
}

/** The size in pixels of a PNG at `dpi`, held under what browsers draw (16,384 px a side, 64 million pixels): { w, h, dpi } with the dpi lowered if it had to be. */
export function pngSize(box, dpi) {
  const wmm = box.x1 - box.x0, hmm = box.y1 - box.y0, px = (d) => [Math.max(1, Math.round((wmm / 25.4) * d)), Math.max(1, Math.round((hmm / 25.4) * d))];
  let d = dpi, [w, h] = px(d);
  const k = Math.min(1, 16384 / Math.max(w, h), Math.sqrt(64e6 / (w * h))); if (k < 1) { d = Math.floor(dpi * k); [w, h] = px(d); }
  return { w, h, dpi: d };
}
