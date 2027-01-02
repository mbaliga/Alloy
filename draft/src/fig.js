// Figma files (.fig) in. A .fig is either the canvas itself ("fig-kiwi", then a schema and a message, each compressed) or a ZIP that
// holds it as canvas.fig beside pictures and a preview. The canvas is Evan Wallace's kiwi format: the file carries its own schema, so
// the reader below decodes whatever version of the schema the file was written with, then maps what Draft draws (frames, groups,
// rectangles, ellipses, vectors, lines, text, solid fills and strokes) into the same layers SVG import makes. Whatever Draft cannot
// carry (pictures, gradients, effects, component overrides, FigJam objects) is counted in the notes, never dropped silently.
// Figma's format is not published; this follows the layout open-source readers have documented. No DOM, no network.
import { UNITS } from './units.js';
import { wordsWidth } from './words.js';

const utf8 = new TextDecoder();

// ───────── bytes
class Bytes {
  constructor(u8) { this.b = u8; this.i = 0; }
  byte() { if (this.i >= this.b.length) throw new Error('The file ends too soon.'); return this.b[this.i++]; }
  bool() { return this.byte() !== 0; }
  uint() { let v = 0, s = 0, c; do { c = this.byte(); v |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return v >>> 0; }
  int() { const v = this.uint(); return v & 1 ? ~(v >>> 1) : v >>> 1; }
  uint64() { let v = 0n, s = 0n, c; do { c = this.byte(); v |= BigInt(c & 127) << s; s += 7n; } while (c & 128 && s < 56n); if (c & 128) v |= BigInt(this.byte()) << s; return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v; }
  int64() { const v = this.uint64(), b = BigInt(v); const r = b & 1n ? ~(b >> 1n) : b >> 1n; return r >= BigInt(Number.MIN_SAFE_INTEGER) && r <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(r) : r; }
  float() { const f = this.byte(); if (f === 0) return 0; let bits = f | (this.byte() << 8) | (this.byte() << 16) | (this.byte() << 24); bits = (bits << 23) | (bits >>> 9); const dv = new DataView(new ArrayBuffer(4)); dv.setUint32(0, bits >>> 0, true); return dv.getFloat32(0, true); }
  string() { const s = this.i; while (this.byte() !== 0); return utf8.decode(this.b.subarray(s, this.i - 1)); }
  bytes() { const n = this.uint(); if (this.i + n > this.b.length) throw new Error('The file ends too soon.'); const out = this.b.subarray(this.i, this.i + n); this.i += n; return out; }
}

// ───────── kiwi: a schema read from bytes, then a message read with it
const BUILTIN = ['bool', 'byte', 'int', 'uint', 'float', 'string', 'int64', 'uint64'], KINDS = ['ENUM', 'STRUCT', 'MESSAGE'];
export function readSchema(u8) {
  const r = new Bytes(u8), defs = [], n = r.uint();
  for (let d = 0; d < n; d++) {
    const name = r.string(), kind = KINDS[r.byte()], fields = [], fc = r.uint();
    for (let f = 0; f < fc; f++) { const fname = r.string(), type = r.int(), isArray = !!(r.byte() & 1), value = r.uint(); fields.push({ name: fname, type, isArray, value }); }
    if (!kind) throw new Error('The drawing\'s schema is damaged.');
    defs.push({ name, kind, fields });
  }
  for (const d of defs) for (const f of d.fields) f.type = f.type < 0 ? BUILTIN[~f.type] : defs[f.type] ? defs[f.type].name : null;
  return Object.fromEntries(defs.map((d) => [d.name, d]));
}
export function readMessage(schema, root, u8) {
  const r = new Bytes(u8);
  const one = (type) => {
    switch (type) {
      case 'bool': return r.bool(); case 'byte': return r.byte(); case 'int': return r.int(); case 'uint': return r.uint(); case 'float': return r.float();
      case 'string': return r.string(); case 'int64': return r.int64(); case 'uint64': return r.uint64();
    }
    const d = schema[type]; if (!d) throw new Error(`The drawing uses a type its schema lacks (${type}).`);
    if (d.kind === 'ENUM') { const v = r.uint(), f = d.fields.find((x) => x.value === v); return f ? f.name : v; }
    const o = {};
    if (d.kind === 'STRUCT') { for (const f of d.fields) o[f.name] = field(f); return o; }
    for (;;) { const id = r.uint(); if (id === 0) return o; const f = d.fields.find((x) => x.value === id); if (!f) throw new Error('The drawing has a field its schema does not describe.'); o[f.name] = field(f); }
  };
  const field = (f) => { if (!f.isArray) return one(f.type); if (f.type === 'byte') return r.bytes(); const n = r.uint(), a = new Array(n); for (let i = 0; i < n; i++) a[i] = one(f.type); return a; };
  return one(root);
}

// ───────── unpacking
async function inflate(u8, format) {
  if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unpack Figma files.');
  const ds = new DecompressionStream(format), out = new Response(new Blob([u8]).stream().pipeThrough(ds)); return new Uint8Array(await out.arrayBuffer());
}
/** A chunk, compressed by zstd, zlib or raw deflate (Figma has used all three over the years), or stored. */
async function unpack(u8) {
  if (u8[0] === 0x28 && u8[1] === 0xb5 && u8[2] === 0x2f && u8[3] === 0xfd) { let z; try { z = await import('fzstd'); } catch (_) { throw new Error('The part of Draft that unpacks this Figma file did not load. Reload the page and try again.'); } return z.decompress(u8); }
  if ((u8[0] & 0x0f) === 8 && ((u8[0] << 8) | u8[1]) % 31 === 0) return inflate(u8, 'deflate');
  try { return await inflate(u8, 'deflate-raw'); } catch (_) { return u8; }
}
const le32 = (u8, i) => (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0;
const le16 = (u8, i) => u8[i] | (u8[i + 1] << 8);
/** The files of a ZIP, read from its central directory: { name: () => Promise<Uint8Array> }. */
export function readZip(u8) {
  let e = u8.length - 22; while (e >= 0 && le32(u8, e) !== 0x06054b50) e--; if (e < 0) throw new Error('This file is not a Figma file: its archive is damaged.');
  const count = le16(u8, e + 10), out = {}; let p = le32(u8, e + 16);
  for (let k = 0; k < count; k++) {
    if (le32(u8, p) !== 0x02014b50) throw new Error('This Figma file\'s archive is damaged.');
    const method = le16(u8, p + 10), size = le32(u8, p + 20), nl = le16(u8, p + 28), xl = le16(u8, p + 30), cl = le16(u8, p + 32), at = le32(u8, p + 42), name = utf8.decode(u8.subarray(p + 46, p + 46 + nl));
    const data = () => { const s = at + 30 + le16(u8, at + 26) + le16(u8, at + 28), raw = u8.subarray(s, s + size); if (method === 0) return Promise.resolve(raw); if (method === 8) return inflate(raw, 'deflate-raw'); throw new Error(`This Figma file packs ${name} in a way Draft cannot read.`); };
    out[name] = data; p += 46 + nl + xl + cl;
  }
  return out;
}
/** The decoded canvas of a .fig: { message, schema }. */
export async function readFig(u8) {
  if (u8[0] === 0x50 && u8[1] === 0x4b) { const z = readZip(u8), k = Object.keys(z).find((n) => /(^|\/)canvas\.fig$/.test(n)); if (!k) throw new Error('This archive has no Figma canvas in it.'); return readFig(await z[k]()); }
  const head = utf8.decode(u8.subarray(0, 8));
  if (head === 'fig-jam.') throw new Error('This is a FigJam board. Draft opens Figma design files.');
  if (head !== 'fig-kiwi') throw new Error('This is not a Figma file Draft can read. Save it from Figma with "Save local copy", or export the frame as SVG.');
  const chunks = []; let i = 12; while (i + 4 <= u8.length) { const n = le32(u8, i); chunks.push(u8.subarray(i + 4, i + 4 + n)); i += 4 + n; }
  if (chunks.length < 2) throw new Error('This Figma file is damaged: it has no drawing in it.');
  const schema = readSchema(await unpack(chunks[0])); if (!schema.Message) throw new Error('This Figma file is from a version Draft cannot read.');
  return { schema, message: readMessage(schema, 'Message', await unpack(chunks[1])) };
}

// ───────── Figma layers to Draft layers
const K = UNITS.px; // Figma works in pixels; Draft in millimetres
const I = [1, 0, 0, 0, 1, 0]; // m00 m01 m02 m10 m11 m12
const mul = (a, b) => [a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2], a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5]];
const ap = (m, x, y) => [(m[0] * x + m[1] * y + m[2]) * K, (m[3] * x + m[4] * y + m[5]) * K];
const axisAligned = (m) => Math.abs(m[1]) < 1e-9 && Math.abs(m[3]) < 1e-9 && m[0] > 0 && m[4] > 0;
const keyOf = (g) => (g ? `${g.sessionID}:${g.localID}` : '');
const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, Math.round((v || 0) * 255))).toString(16).padStart(2, '0')).join('');
/** Figma's path commands (0 close, 1 move, 2 line, 3 quadratic, 4 cubic; little-endian float32 points) as subpaths of anchors in mm. */
export function commandsToSubpaths(blob, m) {
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength), subs = []; let i = 0, cur = null, last = [0, 0], start = [0, 0];
  const f = () => { const v = dv.getFloat32(i, true); i += 4; return v; }, pt = () => { const x = f(), y = f(); return [x, y]; }, A = (p) => ap(m, p[0], p[1]);
  while (i < blob.length) {
    const c = blob[i++];
    if (c === 0) { if (cur) { const a = cur.anchors[0], z = cur.anchors.at(-1); if (cur.anchors.length > 1 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-9) { if (z.ix !== undefined) { a.ix = z.ix; a.iy = z.iy; } cur.anchors.pop(); } cur.closed = true; } cur = null; last = start; }
    else if (c === 1) { last = start = pt(); const [x, y] = A(last); cur = { anchors: [{ x, y }], closed: false }; subs.push(cur); }
    else if (c === 2) { const p = pt(); if (!cur) { const [x, y] = A(last); cur = { anchors: [{ x, y }], closed: false }; subs.push(cur); } const [x, y] = A(p); cur.anchors.push({ x, y }); last = p; }
    else if (c === 3 || c === 4) {
      const ps = c === 3 ? [pt(), pt()] : [pt(), pt(), pt()]; if (!cur) { const [x, y] = A(last); cur = { anchors: [{ x, y }], closed: false }; subs.push(cur); }
      const [c1, c2, q] = c === 3 ? [[last[0] + (2 / 3) * (ps[0][0] - last[0]), last[1] + (2 / 3) * (ps[0][1] - last[1])], [ps[1][0] + (2 / 3) * (ps[0][0] - ps[1][0]), ps[1][1] + (2 / 3) * (ps[0][1] - ps[1][1])], ps[1]] : ps;
      const pa = cur.anchors.at(-1), [ox, oy] = A(c1), [ix, iy] = A(c2), [x, y] = A(q); pa.ox = ox; pa.oy = oy; cur.anchors.push({ x, y, ix, iy }); last = q;
    } else throw new Error('A Figma shape has a path command Draft does not know.');
  }
  return subs.filter((s) => s.anchors.length >= 2);
}

/**
 * The layers of a decoded Figma canvas as import inputs (the same as SVG import makes, plus frames and groups), in mm: { nodes, notes }.
 * Each page of the file is a group named after it; frames stay frames; component copies show their main component.
 */
export function figToLayers({ message }) {
  const notes = new Map(), note = (s) => notes.set(s, (notes.get(s) || 0) + 1), blobs = (message.blobs || []).map((b) => b.bytes);
  const all = (message.nodeChanges || []).filter((n) => n.guid), byKey = new Map(all.map((n) => [keyOf(n.guid), n])), kids = new Map();
  for (const n of all) { const p = n.parentIndex && keyOf(n.parentIndex.guid); if (!p) continue; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
  for (const list of kids.values()) list.sort((a, b) => (a.parentIndex.position < b.parentIndex.position ? -1 : a.parentIndex.position > b.parentIndex.position ? 1 : 0));
  const paint = (list, opacity) => { const v = (list || []).filter((p) => p.visible !== false); if (!v.length) return null; const p = v.find((q) => q.type === 'SOLID'); if (!p) { note(v.some((q) => q.type === 'IMAGE') ? 'pictures, drawn as flat grey' : 'gradient fills, drawn as flat grey'); return { color: '#9aa3ad', opacity: Math.round(opacity * 1000) / 1000 }; } if (v.length > 1) note('layers with more than one fill, drawn with the top solid one'); return { color: hex(p.color || {}), opacity: Math.round((p.color ? p.color.a ?? 1 : 1) * (p.opacity ?? 1) * opacity * 1000) / 1000 }; };
  const strokeOf = (n, op) => { const s = paint(n.strokePaints, op); if (!s || !(n.strokeWeight > 0)) return null; const o = { color: s.color, opacity: s.opacity, width: Math.max(n.strokeWeight * K, 0.001), cap: { ROUND: 'round', SQUARE: 'square' }[n.strokeCap] || 'butt', join: { ROUND: 'round', BEVEL: 'bevel' }[n.strokeJoin] || 'miter' }; if (Array.isArray(n.dashPattern) && n.dashPattern.some((v) => v > 0)) o.dash = n.dashPattern.slice(0, 8).map((v) => v * K); return o; };
  const geomOf = (list, m) => (list || []).flatMap((g) => (typeof g.commandsBlob === 'number' && blobs[g.commandsBlob] ? commandsToSubpaths(blobs[g.commandsBlob], m) : []));
  const asPath = (subs, fill, stroke, name) => { const closed = subs.filter((s) => s.closed), open = subs.filter((s) => !s.closed), out = []; if (closed.length) out.push({ kind: 'path', anchors: closed[0].anchors, closed: true, rings: closed.slice(1).map((s) => s.anchors), fill, stroke, name }); for (const s of open) out.push({ kind: 'path', anchors: s.anchors, closed: false, fill: null, stroke: stroke || (fill ? { color: fill.color, opacity: fill.opacity, width: 0.25, cap: 'butt', join: 'miter' } : null), name }); return out; };
  const mtx = (n) => (n.transform ? [n.transform.m00, n.transform.m01, n.transform.m02, n.transform.m10, n.transform.m11, n.transform.m12] : I);
  const seen = new Set(), rounded = (n) => [n.cornerRadius, n.rectangleTopLeftCornerRadius, n.rectangleTopRightCornerRadius, n.rectangleBottomLeftCornerRadius, n.rectangleBottomRightCornerRadius].some((v) => v > 0);
  const walk = (n, parentM, depth) => {
    if (n.visible === false) { note('hidden layers, left out'); return []; } if (depth > 40) { note('layers nested deeper than 40'); return []; }
    const key = keyOf(n.guid); if (seen.has(key)) return []; seen.add(key);
    try { return convert(n, parentM, depth); } finally { seen.delete(key); }
  };
  const children = (n, m, depth) => (kids.get(keyOf(n.guid)) || []).flatMap((k) => walk(k, m, depth + 1));
  const convert = (n, parentM, depth) => {
    const m = mul(parentM, mtx(n)), op = n.opacity ?? 1, name = n.name || undefined, w = (n.size && n.size.x) || 0, h = (n.size && n.size.y) || 0, fill = paint(n.fillPaints, op), stroke = strokeOf(n, op);
    if ((n.effects || []).some((e) => e.visible !== false)) note('shadows and blurs');
    switch (n.type) {
      case 'DOCUMENT': return children(n, I, depth);
      case 'CANVAS': { if (n.internalOnly) return []; const c = children(n, I, depth); return c.length ? [{ kind: 'group', name: name || 'Page', children: c }] : []; }
      case 'FRAME': case 'COMPONENT': case 'COMPONENT_SET': case 'SYMBOL': case 'SECTION': case 'INSTANCE': {
        let c = children(n, m, depth);
        if (n.type === 'INSTANCE' && !c.length && n.symbolData && n.symbolData.symbolID) { const sym = byKey.get(keyOf(n.symbolData.symbolID)); if (sym) c = children(sym, m, depth); if ((n.symbolData.symbolOverrides || []).length) note('changes made to copies of components (they show the main component)'); }
        if (axisAligned(m) && w > 0 && h > 0) { const [x0, y0] = ap(m, 0, 0), [x1, y1] = ap(m, w, h); if (stroke) note('outlines of frames, left off'); if (rounded(n)) note('round corners of frames, drawn square'); return [{ kind: 'frame', name, x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill, children: c }]; }
        if (fill || stroke) note('fills and outlines of turned frames, left off'); note('turned frames, kept as groups'); return c.length ? [{ kind: 'group', name, children: c }] : [];
      }
      case 'GROUP': { const c = children(n, m, depth); return c.length ? [{ kind: 'group', name, children: c }] : []; }
      case 'BOOLEAN_OPERATION': { const g = geomOf(n.fillGeometry, m); if (g.length) return asPath(g, fill, stroke, name); const c = children(n, m, depth); return c.length ? [{ kind: 'group', name, children: c }] : []; }
      case 'RECTANGLE': case 'ROUNDED_RECTANGLE': {
        if (axisAligned(m) && w > 0 && h > 0) { const [x0, y0] = ap(m, 0, 0), [x1, y1] = ap(m, w, h), r = Math.max(n.cornerRadius || 0, n.rectangleTopLeftCornerRadius || 0) * m[0] * K; if (n.rectangleCornerRadiiIndependent) note('rectangles with different corners, given one corner size'); return [{ kind: 'rect', name, x: x0, y: y0, w: x1 - x0, h: y1 - y0, ...(r > 0 ? { radius: Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2) } : {}), fill, stroke }]; }
        break;
      }
      case 'ELLIPSE': {
        const arc = n.arcData, whole = !arc || (Math.abs((arc.endingAngle ?? 2 * Math.PI) - (arc.startingAngle ?? 0)) >= 2 * Math.PI - 1e-6 && !(arc.innerRadius > 0));
        if (whole && axisAligned(m) && w > 0 && h > 0) { const [x0, y0] = ap(m, 0, 0), [x1, y1] = ap(m, w, h); return [{ kind: 'ellipse', name, x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill, stroke }]; }
        break;
      }
      case 'LINE': { const [x0, y0] = ap(m, 0, 0), [x1, y1] = ap(m, w, 0); return [{ kind: 'path', name, anchors: [{ x: x0, y: y0 }, { x: x1, y: y1 }], closed: false, fill: null, stroke: stroke || { color: '#000000', opacity: 1, width: K, cap: 'butt', join: 'miter' } }]; }
      case 'TEXT': {
        const t = n.textData && n.textData.characters; if (!t || !t.trim()) return [];
        if (!axisAligned(m)) note('turned or slanted text, set straight');
        const [x, y] = ap(m, 0, 0), fam = String((n.fontName && n.fontName.family) || '').toLowerCase(), style = String((n.fontName && n.fontName.style) || '');
        const size = Math.max((n.fontSize || 12) * Math.abs(m[4] || 1) * K, 0.1), lines = t.split('\n');
        const face = { font: /mono|code|courier|consol/.test(fam) ? 'mono' : /serif|times|georgia|garamond/.test(fam) && !/sans/.test(fam) ? 'serif' : 'sans', weight: /bold|black|heavy|semibold|extrabold/i.test(style) ? 700 : 400 };
        return [{ kind: 'text', name, x, y, w: Math.max(w * K, wordsWidth({ text: t, size, ...face })), h: Math.max(h * K, lines.length * size * 1.25), size, text: t, ...face, align: { CENTER: 'center', RIGHT: 'right' }[n.textAlignHorizontal] || 'left', fill: fill || { color: '#000000', opacity: 1 } }];
      }
      case 'VECTOR': case 'STAR': case 'REGULAR_POLYGON': case 'POLYGON': break;
      case 'SLICE': return [];
      default: note(`${String(n.type).toLowerCase().replace(/_/g, ' ')} layers`); return [];
    }
    // anything else with outlines: the shape's own path, or its stroke's outline when it has only a stroke
    const g = geomOf(n.fillGeometry, m); if (g.length) return asPath(g, fill, stroke, name);
    const sg = geomOf(n.strokeGeometry, m); if (sg.length) return asPath(sg, paint(n.strokePaints, op), null, name);
    note('shapes with no outline in the file'); return [];
  };
  const doc = all.find((n) => n.type === 'DOCUMENT'), roots = doc ? walk(doc, I, 0) : all.filter((n) => n.type === 'CANVAS').flatMap((c) => walk(c, I, 0));
  const nodes = roots.length === 1 && roots[0].kind === 'group' ? roots[0].children : roots; // one page needs no wrapper of its own
  return { nodes, notes: [...notes].map(([what, n]) => `${n} × ${what}`) };
}
