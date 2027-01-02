// Item 7: Figma files. A small kiwi writer here makes .fig files the way Figma lays them out (the schema travels with the file), so
// the reader, the unpacking (raw deflate, zlib, zstd, ZIP) and the mapping to Draft's layers are all checked without a Figma file.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFig, figToLayers, readSchema, readMessage } from '../src/fig.js';
import { kindOfBytes, readFile as readAnyFile } from '../src/files.js';
import { newDoc, act } from '../src/doc.js';
import { UNITS } from '../src/units.js';

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`);
const K = UNITS.px;
// ── a kiwi writer, the mirror of the reader
class W { constructor() { this.a = []; } byte(v) { this.a.push(v & 255); } uint(v) { v >>>= 0; do { let b = v & 127; v >>>= 7; if (v) b |= 128; this.byte(b); } while (v); } int(v) { this.uint((v << 1) ^ (v >> 31)); }
  float(v) { const dv = new DataView(new ArrayBuffer(4)); dv.setFloat32(0, v, true); let bits = dv.getUint32(0, true); bits = (bits >>> 23) | (bits << 9); if ((bits & 255) === 0) { this.byte(0); return; } for (let i = 0; i < 4; i++) this.byte(bits >>> (8 * i)); }
  string(s) { for (const b of new TextEncoder().encode(s)) this.byte(b); this.byte(0); } bytes(u8) { this.uint(u8.length); for (const b of u8) this.byte(b); } out() { return Uint8Array.from(this.a); } }
const BUILT = ['bool', 'byte', 'int', 'uint', 'float', 'string', 'int64', 'uint64'];
const DEFS = [
  ['NodeType', 'ENUM', ['DOCUMENT', 'CANVAS', 'FRAME', 'RECTANGLE', 'ELLIPSE', 'TEXT', 'VECTOR', 'LINE', 'GROUP', 'INSTANCE', 'SYMBOL', 'STICKY'].map((n, i) => [n, null, false, i])],
  ['PaintType', 'ENUM', [['SOLID', null, false, 0], ['IMAGE', null, false, 1]]],
  ['GUID', 'STRUCT', [['sessionID', 'uint', false, 1], ['localID', 'uint', false, 2]]],
  ['Color', 'STRUCT', [['r', 'float', false, 1], ['g', 'float', false, 2], ['b', 'float', false, 3], ['a', 'float', false, 4]]],
  ['Vector', 'STRUCT', [['x', 'float', false, 1], ['y', 'float', false, 2]]],
  ['Matrix', 'STRUCT', ['m00', 'm01', 'm02', 'm10', 'm11', 'm12'].map((n, i) => [n, 'float', false, i + 1])],
  ['ParentIndex', 'MESSAGE', [['guid', 'GUID', false, 1], ['position', 'string', false, 2]]],
  ['Paint', 'MESSAGE', [['type', 'PaintType', false, 1], ['color', 'Color', false, 2], ['opacity', 'float', false, 3], ['visible', 'bool', false, 4]]],
  ['TextData', 'MESSAGE', [['characters', 'string', false, 1]]],
  ['Path', 'MESSAGE', [['commandsBlob', 'uint', false, 1]]],
  ['FontName', 'MESSAGE', [['family', 'string', false, 1], ['style', 'string', false, 2]]],
  ['SymbolData', 'MESSAGE', [['symbolID', 'GUID', false, 1]]],
  ['NodeChange', 'MESSAGE', [['guid', 'GUID', false, 1], ['parentIndex', 'ParentIndex', false, 2], ['type', 'NodeType', false, 3], ['name', 'string', false, 4], ['visible', 'bool', false, 5], ['opacity', 'float', false, 6], ['size', 'Vector', false, 7], ['transform', 'Matrix', false, 8], ['fillPaints', 'Paint', true, 9], ['strokePaints', 'Paint', true, 10], ['strokeWeight', 'float', false, 11], ['cornerRadius', 'float', false, 12], ['textData', 'TextData', false, 13], ['fontSize', 'float', false, 14], ['fontName', 'FontName', false, 15], ['fillGeometry', 'Path', true, 16], ['symbolData', 'SymbolData', false, 17], ['bigId', 'int64', false, 18]]],
  ['Blob', 'MESSAGE', [['bytes', 'byte', true, 1]]],
  ['Message', 'MESSAGE', [['nodeChanges', 'NodeChange', true, 1], ['blobs', 'Blob', true, 2]]],
];
const index = Object.fromEntries(DEFS.map((d, i) => [d[0], i]));
function schemaBytes() { const w = new W(); w.uint(DEFS.length); for (const [name, kind, fields] of DEFS) { w.string(name); w.byte(['ENUM', 'STRUCT', 'MESSAGE'].indexOf(kind)); w.uint(fields.length); for (const [fn, type, arr, v] of fields) { w.string(fn); w.int(type === null ? 0 : BUILT.includes(type) ? ~BUILT.indexOf(type) : index[type]); w.byte(arr ? 1 : 0); w.uint(v); } } return w.out(); }
function encode(type, val, w = new W()) {
  if (type === 'bool') w.byte(val ? 1 : 0); else if (type === 'uint') w.uint(val); else if (type === 'int') w.int(val); else if (type === 'float') w.float(val); else if (type === 'string') w.string(val); else if (type === 'int64') w.int(val);
  else { const [, kind, fields] = DEFS[index[type]];
    if (kind === 'ENUM') w.uint(fields.find((f) => f[0] === val)[3]);
    else if (kind === 'STRUCT') for (const [fn, ft] of fields) encode(ft, val[fn], w);
    else { for (const [fn, ft, arr, v] of fields) { if (val[fn] === undefined) continue; w.uint(v); if (arr && ft === 'byte') w.bytes(val[fn]); else if (arr) { w.uint(val[fn].length); for (const x of val[fn]) encode(ft, x, w); } else encode(ft, val[fn], w); } w.uint(0); } }
  return w;
}
const g = (id) => ({ sessionID: 1, localID: id }), at = (parent, pos) => ({ guid: g(parent), position: pos });
const T = (x, y, s = 1) => ({ m00: s, m01: 0, m02: x, m10: 0, m11: s, m12: y });
const solid = (r, gg, b, a = 1) => ({ type: 'SOLID', color: { r, g: gg, b, a }, opacity: 1, visible: true });
function triangle() { const b = []; const f32 = (v) => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, v, true); b.push(...new Uint8Array(d.buffer)); }; b.push(1); f32(0); f32(0); b.push(2); f32(20); f32(0); b.push(4); f32(20); f32(10); f32(10); f32(20); f32(0); f32(20); b.push(0); return Uint8Array.from(b); }
const MESSAGE = { blobs: [{ bytes: triangle() }], nodeChanges: [
  { guid: g(0), type: 'DOCUMENT', name: 'Document' },
  { guid: g(1), parentIndex: at(0, 'a'), type: 'CANVAS', name: 'Page 1' },
  { guid: g(2), parentIndex: at(1, 'a'), type: 'FRAME', name: 'Card', size: { x: 200, y: 100 }, transform: T(10, 20), fillPaints: [solid(1, 1, 1)] },
  { guid: g(4), parentIndex: at(2, 'b'), type: 'ELLIPSE', name: 'Dot', size: { x: 20, y: 20 }, transform: T(100, 10), fillPaints: [solid(1, 0, 0, 0.5)] },
  { guid: g(3), parentIndex: at(2, 'a'), type: 'RECTANGLE', name: 'Button', size: { x: 80, y: 30 }, transform: T(10, 10), cornerRadius: 6, fillPaints: [solid(0, 0, 1)], strokePaints: [solid(0, 0, 0)], strokeWeight: 2, bigId: -5 },
  { guid: g(5), parentIndex: at(2, 'c'), type: 'TEXT', name: 'Label', size: { x: 60, y: 16 }, transform: T(10, 50), textData: { characters: 'Hello' }, fontSize: 16, fontName: { family: 'Inter', style: 'Bold' }, fillPaints: [solid(0, 0, 0)] },
  { guid: g(6), parentIndex: at(2, 'd'), type: 'VECTOR', name: 'Arrow', size: { x: 20, y: 20 }, transform: T(150, 50), fillPaints: [solid(0, 0.5, 0)], fillGeometry: [{ commandsBlob: 0 }] },
  { guid: g(7), parentIndex: at(2, 'e'), type: 'RECTANGLE', name: 'Turned', size: { x: 10, y: 10 }, transform: { m00: 0.7071, m01: -0.7071, m02: 30, m10: 0.7071, m11: 0.7071, m12: 70 }, fillPaints: [{ type: 'IMAGE', visible: true }], fillGeometry: [{ commandsBlob: 0 }] },
  { guid: g(8), parentIndex: at(2, 'f'), type: 'RECTANGLE', name: 'Hidden', visible: false, size: { x: 5, y: 5 }, transform: T(0, 0), fillPaints: [solid(0, 0, 0)] },
  { guid: g(9), parentIndex: at(1, 'b'), type: 'SYMBOL', name: 'Badge', size: { x: 40, y: 40 }, transform: T(300, 0) },
  { guid: g(10), parentIndex: at(9, 'a'), type: 'ELLIPSE', name: 'Badge dot', size: { x: 40, y: 40 }, transform: T(0, 0), fillPaints: [solid(1, 0.5, 0)] },
  { guid: g(11), parentIndex: at(1, 'c'), type: 'INSTANCE', name: 'Badge copy', size: { x: 40, y: 40 }, transform: T(400, 0), symbolData: { symbolID: g(9) } },
  { guid: g(12), parentIndex: at(1, 'd'), type: 'STICKY', name: 'Note' },
] };
function figFile({ data = 'zstd', schemaPack = 'raw' } = {}) {
  const sb = schemaBytes(), mb = encode('Message', MESSAGE).out(), pack = (u8, how) => (how === 'zstd' ? zlib.zstdCompressSync(u8) : how === 'zlib' ? zlib.deflateSync(u8) : zlib.deflateRawSync(u8));
  const chunks = [pack(sb, schemaPack), pack(mb, data)], parts = [Buffer.from('fig-kiwi'), Buffer.from([20, 0, 0, 0])];
  for (const c of chunks) { const n = Buffer.alloc(4); n.writeUInt32LE(c.length); parts.push(n, Buffer.from(c)); }
  return new Uint8Array(Buffer.concat(parts));
}
function zip(name, data, deflate = true) { // one file, as Figma's "Save local copy" archives hold canvas.fig
  const body = deflate ? zlib.deflateRawSync(data) : Buffer.from(data), nm = Buffer.from(name), loc = Buffer.alloc(30), cen = Buffer.alloc(46), end = Buffer.alloc(22);
  loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(deflate ? 8 : 0, 8); loc.writeUInt32LE(body.length, 18); loc.writeUInt32LE(data.length, 22); loc.writeUInt16LE(nm.length, 26);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(deflate ? 8 : 0, 10); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(0, 42);
  const cdAt = 30 + nm.length + body.length; end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + nm.length, 12); end.writeUInt32LE(cdAt, 16);
  return new Uint8Array(Buffer.concat([loc, nm, body, cen, nm, end]));
}

test('the kiwi reader takes the schema from the file and reads every kind of field', () => {
  const s = readSchema(schemaBytes()); assert.equal(s.Message.kind, 'MESSAGE'); assert.equal(s.NodeChange.fields.find((f) => f.name === 'fillPaints').type, 'Paint');
  const m = readMessage(s, 'Message', encode('Message', MESSAGE).out()); assert.equal(m.nodeChanges.length, MESSAGE.nodeChanges.length); assert.equal(m.nodeChanges[4].bigId, -5);
  near(m.nodeChanges[3].fillPaints[0].color.a, 0.5); assert.deepEqual([...m.blobs[0].bytes], [...triangle()]);
});

test('a layer that is hidden in a Figma file is left out, and it is said', async () => {
  const { nodes, notes } = figToLayers(await readFig(figFile({ data: 'zlib', schemaPack: 'zlib' }))); assert.ok(!JSON.stringify(nodes).includes('"Hidden"')); assert.ok(notes.includes('1 × hidden layers, left out'), notes.join('; '));
});

test('a Figma file comes in as frames, shapes and text, in millimetres, packed any of the ways Figma packs it', async () => {
  for (const f of [figFile(), figFile({ data: 'raw' }), figFile({ data: 'zlib', schemaPack: 'zlib' }), zip('canvas.fig', figFile()), zip('canvas.fig', figFile(), false)]) {
    const { nodes, notes } = figToLayers(await readFig(f));
    assert.deepEqual(nodes.map((n) => [n.kind, n.name]), [['frame', 'Card'], ['frame', 'Badge'], ['frame', 'Badge copy']], 'one page needs no wrapper; the sticky note is left out');
    const card = nodes[0]; near(card.x, 10 * K); near(card.w, 200 * K); assert.equal(card.fill.color, '#ffffff');
    assert.deepEqual(card.children.map((n) => n.name), ['Button', 'Dot', 'Label', 'Arrow', 'Turned'], 'in Figma\'s order; the hidden layer is left out');
    const [btn, dot, label, arrow, turned] = card.children;
    assert.equal(btn.kind, 'rect'); near(btn.x, 20 * K); near(btn.y, 30 * K); near(btn.radius, 6 * K); assert.equal(btn.fill.color, '#0000ff'); near(btn.stroke.width, 2 * K);
    assert.equal(dot.kind, 'ellipse'); near(dot.fill.opacity, 0.5); assert.equal(label.kind, 'text'); assert.deepEqual([label.text, label.weight, label.font], ['Hello', 700, 'sans']); near(label.size, 16 * K);
    assert.equal(arrow.kind, 'path'); assert.equal(arrow.closed, true); assert.equal(arrow.anchors.length, 3); near(arrow.anchors[0].x, 160 * K, 1e-5); assert.ok(arrow.anchors[1].ox !== undefined, 'the curve keeps its handles');
    assert.equal(turned.kind, 'path', 'a turned rectangle keeps its outline as a path');
    assert.deepEqual(nodes[2].children.map((n) => [n.kind, n.name]), [['ellipse', 'Badge dot']], 'a copy of a component shows the main one'); near(nodes[2].children[0].x, 400 * K, 1e-5);
    assert.ok(notes.some((n) => /pictures/.test(n)) && notes.some((n) => /sticky layers/.test(n)), notes.join('; '));
  }
});

test('Figma files are told by their bytes, refused in words when they cannot be read, and come into the drawing as one step', async () => {
  assert.equal(kindOfBytes('x.fig', figFile()), 'fig'); assert.equal(kindOfBytes('anything', zip('canvas.fig', figFile())), 'fig'); assert.equal(kindOfBytes('a.svg', new TextEncoder().encode('<svg/>')), null);
  await assert.rejects(readFig(new TextEncoder().encode('fig-jam.0000')), /FigJam/); await assert.rejects(readFig(zip('other.txt', new Uint8Array([1]))), /no Figma canvas/);
  const got = await readAnyFile('Card.fig', figFile()); assert.equal(got.kind, 'shapes');
  let d = newDoc(); d = act(d, [{ op: 'import_nodes', page: d.pages[0].id, nodes: got.nodes, name: 'Card.fig' }]).doc; const top = d.pages[0].nodes[0];
  assert.deepEqual([top.type, top.children.map((n) => n.type)], ['group', ['frame', 'frame', 'frame']]); assert.equal(top.children[0].children.length, 5);
});

test('what a frame loses on the way from Figma is listed: its outline, round corners and a turn', () => {
  const nodeChanges = [MESSAGE.nodeChanges[0], MESSAGE.nodeChanges[1], { ...MESSAGE.nodeChanges[2], cornerRadius: 8, strokePaints: [solid(0, 0, 0)], strokeWeight: 1 }, { ...MESSAGE.nodeChanges[2], guid: g(20), name: 'Turned', transform: { m00: 0.7071, m01: -0.7071, m02: 30, m10: 0.7071, m11: 0.7071, m12: 70 } }, { ...MESSAGE.nodeChanges[3], guid: g(21), parentIndex: at(20, 'a'), fillGeometry: [{ commandsBlob: 0 }] }];
  const { nodes, notes } = figToLayers({ message: { blobs: MESSAGE.blobs, nodeChanges } }), all = notes.join('; '); assert.match(all, /outlines of frames/); assert.match(all, /round corners of frames/); assert.match(all, /turned frames/); assert.equal(nodes[1].kind, 'group');
});
