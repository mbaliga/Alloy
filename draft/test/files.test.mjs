// Item 5: SVG and DXF in and out, PDF out, and bringing a file's shapes into a drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct } from '../src/doc.js';
import { toSVG, fromSVG, readXML, parsePathData, arcToCubics, parseTransform } from '../src/svg.js';
import { toDXF, fromDXF } from '../src/dxf.js';
import { toPDF } from '../src/pdf.js';
import { pathBox, flatten } from '../src/shapes.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const grey = { color: '#888888', opacity: 1 }, ink = { color: '#112233', width: 0.5, opacity: 1, cap: 'round', join: 'round' };
function drawing() {
  let d = newDoc(); const pg = d.pages[0].id;
  d = act(d, [{ op: 'add_frame', page: pg, preset: 'a4', x: 0, y: 0 }]).doc; const f = d.pages[0].nodes[0].id;
  d = act(d, [
    { op: 'add_shape', page: pg, parent: f, kind: 'rect', x: 10, y: 10, w: 40, h: 20, radius: 3, fill: grey, stroke: ink },
    { op: 'add_shape', page: pg, parent: f, kind: 'ellipse', x: 60, y: 10, w: 30, h: 20, fill: { color: '#ff0000', opacity: 0.5 } },
    { op: 'add_shape', page: pg, parent: f, kind: 'path', anchors: [{ x: 10, y: 50, ox: 20, oy: 40 }, { x: 40, y: 50, ix: 30, iy: 40 }], stroke: { ...ink, dash: [2, 1] } },
    { op: 'add_shape', page: pg, parent: f, kind: 'text', x: 10, y: 70, w: 40, h: 6, text: 'Plan & section\nA <B>', fill: { color: '#000000', opacity: 1 } },
  ]).doc;
  return { d, pg, frame: d.pages[0].nodes[0] };
}

test('SVG out is sized in millimetres, keeps styles and escapes text', () => {
  const { frame } = drawing(), s = toSVG([frame]);
  assert.match(s, /width="210mm" height="297mm" viewBox="0 0 210 297"/); assert.match(s, /<rect id="[^"]+" x="10" y="10" width="40" height="20" rx="3" fill="#888888"/);
  assert.match(s, /fill-opacity="0.5"/); assert.match(s, /stroke-dasharray="2 1"/); assert.match(s, /Plan &amp; section/); assert.match(s, /A &lt;B&gt;/); assert.match(s, /clip-path="url\(#clip-0\)"/);
  assert.equal(toSVG([]), '');
});

test('SVG out and back in gives the same shapes at the same places', () => {
  const { frame } = drawing(), back = fromSVG(toSVG(frame.children)), kinds = back.nodes.map((n) => n.kind);
  assert.deepEqual(kinds, ['rect', 'ellipse', 'path', 'text']); assert.deepEqual(back.notes, []);
  const [r, e, p, t] = back.nodes, dx = r.x - 10, dy = r.y - 10; near(dx, -9.75, 1e-3, 'the file starts at its own top-left corner, half a stroke out'); near(r.w, 40, 1e-3); near(r.radius, 3, 1e-3); assert.equal(r.fill.color, '#888888'); near(r.stroke.width, 0.5, 1e-6);
  near(e.x - dx, 60, 1e-3); near(e.h, 20, 1e-3); near(e.fill.opacity, 0.5); assert.deepEqual(p.stroke.dash, [2, 1]);
  const b0 = pathBox(frame.children[2].anchors, false), b1 = pathBox(p.anchors, false); for (const k of ['x0', 'x1']) near(b1[k] - dx, b0[k], 1e-3); for (const k of ['y0', 'y1']) near(b1[k] - dy, b0[k], 1e-3);
  assert.equal(t.text, 'Plan & section\nA <B>'); near(t.size, frame.children[3].size, 1e-3); near(t.y - dy, 70, 0.1);
});

test('SVG in: units, viewBox, transforms, arcs, polygons, and what cannot come in is counted', () => {
  const svg = `<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100">
    <defs><linearGradient id="g"/></defs>
    <g transform="translate(20,10)"><rect width="40" height="20" fill="#0f0"/></g>
    <circle cx="100" cy="50" r="10" style="fill:rgb(0,0,255);stroke:none"/>
    <path d="M0 0 A10 10 0 0 1 20 0" fill="none" stroke="black" stroke-width="2"/>
    <polygon points="0,100 10,90 20,100" fill="url(#g)"/>
    <rect x="150" width="10" height="10" transform="rotate(45 155 5)" fill="red"/>
    <image href="x.png" width="10" height="10"/><rect display="none" width="5" height="5"/>
  </svg>`;
  const { nodes, notes } = fromSVG(svg);
  assert.deepEqual(nodes.map((n) => n.kind), ['rect', 'ellipse', 'path', 'path', 'path']);
  assert.deepEqual([nodes[0].x, nodes[0].y, nodes[0].w, nodes[0].h], [10, 5, 20, 10], 'half a millimetre per user unit, after the translate');
  assert.equal(nodes[0].fill.color, '#00ff00'); assert.equal(nodes[1].fill.color, '#0000ff'); near(nodes[1].w, 10);
  const arc = nodes[2]; near(arc.stroke.width, 1); const b = pathBox(arc.anchors, false); near(b.y0, -5, 1e-6); near(b.x1, 10, 1e-9); // a half circle of radius 5 mm, bulging up
  near(pathBox(nodes[4].anchors, true).x1 - pathBox(nodes[4].anchors, true).x0, 10 * Math.SQRT2 / 2 * 1, 1e-6); // the turned square spans its diagonal
  assert.ok(notes.some((n) => /gradient/.test(n)) && notes.some((n) => /pictures/.test(n)), notes.join('; '));
  assert.throws(() => fromSVG('<html><body/></html>'), /not an SVG/);
});

test('path data and arcs follow the SVG rules', () => {
  const s = parsePathData('M10 10 h10 v10 H10 z m30 0 c0-5 10-5 10 0 s10 5 10 0 q5 5 10 0 t10 0');
  assert.equal(s.length, 2); assert.equal(s[0].closed, true); assert.deepEqual(s[0].anchors.map((a) => [a.x, a.y]), [[10, 10], [20, 10], [20, 20], [10, 20]]);
  assert.deepEqual([s[1].anchors[0].x, s[1].anchors[0].y], [40, 10], 'a relative move after Z starts from the start of the last subpath'); assert.equal(s[1].anchors.at(-1).x, 80);
  const c = arcToCubics(0, 0, 5, 5, 0, 0, 1, 10, 0); const mid = flatten([{ x: 0, y: 0, ox: c[0][0], oy: c[0][1] }, { x: c[0][4], y: c[0][5], ix: c[0][2], iy: c[0][3] }], false, 2)[1];
  near(Math.hypot(mid[0] - 5, mid[1]), 5, 0.01); assert.deepEqual(parseTransform('translate(3) scale(2)'), [2, 0, 0, 2, 3, 0]);
  assert.equal(readXML('<a x="1 &amp; 2"><b/>t &lt; u</a>').kids[0].attrs.x, '1 & 2');
});

test('DXF out is R12 in millimetres with y up, and reads back the same', () => {
  const { frame } = drawing(), dx = toDXF([frame]);
  assert.match(dx, /\$ACADVER\n1\nAC1009/); assert.match(dx, /\$INSUNITS\n70\n4\n/); assert.match(dx, /\nEOF\n$/);
  const back = fromDXF(dx), [sheetLayer, layer] = back.nodes; assert.equal(back.nodes.length, 2, 'a group for each layer: the sheet and what is on it'); assert.ok(layer.children.length >= 4); const text = layer.children.find((n) => n.kind === 'text'); assert.equal(text.text, 'Plan & section');
  assert.equal(sheetLayer.name, 'FRAME', 'a laser cutter can leave the sheet out'); const sheet = sheetLayer.children ? sheetLayer.children[0] : sheetLayer; assert.deepEqual(pathBox(sheet.anchors, true), { x0: 0, y0: 0, x1: 210, y1: 297 }, 'the frame outline, back the right way up');
  let d = newDoc(); d = act(d, [{ op: 'add_shape', page: d.pages[0].id, kind: 'ellipse', x: 0, y: 0, w: 20, h: 20, stroke: ink }]).doc;
  const one = fromDXF(toDXF(d.pages[0].nodes)).nodes[0], c = one.kind === 'group' ? one.children[0] : one; assert.deepEqual([c.kind, c.x, c.y, c.w], ['ellipse', 0, 0, 20], 'a circle stays a circle');
});

test('DXF in: units, bulges as true arcs, arcs, and unknown entities counted', () => {
  const dx = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '0', '10', '0', '20', '0', '42', '1', '10', '1', '20', '0',
    '0', 'ARC', '8', '0', '10', '0', '20', '0', '40', '1', '50', '0', '51', '90',
    '0', 'INSERT', '8', '0', '2', 'BLOCK1', '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const { nodes, notes } = fromDXF(dx);
  const semi = pathBox(nodes[0].anchors, false); near(semi.x1, 25.4, 1e-9); near(semi.y1, 12.7, 1e-6, 'a bulge of 1 is a half circle, below the chord once y points down'); near(semi.y0, 0, 1e-9);
  const q = nodes[1].anchors; near(q[0].x, 25.4); near(q.at(-1).y, -25.4, 1e-9); assert.deepEqual(notes, ['1 × blocks that are kept in another file']);
  assert.throws(() => fromDXF('0\nEOF\n'), /no drawing/);
});

test('PDF out is a true-size vector page with a correct cross-reference table', () => {
  const { frame } = drawing(), { bytes, notes } = toPDF([frame]), s = Buffer.from(bytes).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4')); assert.match(s, /\/MediaBox \[0 0 595\.276 841\.89\]/); assert.match(s, /\/BaseFont \/Helvetica/); assert.match(s, /\/ca 0\.5/); assert.match(s, /f\*/); assert.deepEqual(notes, []);
  const xref = Number(s.match(/startxref\n(\d+)/)[1]); assert.ok(s.slice(xref).startsWith('xref'));
  const offs = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1])); offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1} sits where the table says`));
  let d = newDoc(); d = act(d, [{ op: 'add_shape', page: d.pages[0].id, kind: 'text', x: 0, y: 0, w: 10, h: 5, text: 'हैदराबाद', fill: grey }]).doc;
  assert.match(toPDF(d.pages[0].nodes).notes[0], /printed as "\?"/); assert.throws(() => toPDF([]), /nothing/);
});

test('a file\'s shapes come in as one group, by one undoable step', () => {
  const { d, pg } = drawing(), { nodes } = fromSVG('<svg width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="5" height="5" fill="#000"/><path d="M0 0L5 5" stroke="#000"/><path d="M0 0H10V10H0Z M2 2H8V8H2Z" fill="#000" fill-rule="evenodd"/></svg>');
  const r = act(d, [{ op: 'import_nodes', page: pg, nodes, name: 'logo.svg' }]); assert.equal(r.log[0], 'logo.svg brought in: 3 shapes');
  const g = r.doc.pages[0].nodes.at(-1); assert.deepEqual([g.type, g.name, g.children.map((n) => n.type)], ['group', 'logo.svg', ['rect', 'path', 'path']]); assert.equal(g.children[2].rings.length, 1, 'the hole came in');
  assert.match(tryAct(d, [{ op: 'import_nodes', page: pg, nodes: [] }]).error, /nothing in that file/);
  assert.match(tryAct(d, [{ op: 'import_nodes', page: pg, nodes: [{ kind: 'rect', w: 0, h: 1, fill: grey }] }]).error, /Layer 1 in the file/);
});

import { kindOf, readAny, placeAt, inputsBox, exportSet, fileName, pngSize } from '../src/files.js';
import { toFile } from '../src/doc.js';
test('a file is told by its name and its first bytes, and refusals say what to do', () => {
  assert.equal(kindOf('a.svg', ''), 'svg'); assert.equal(kindOf('x', '<?xml version="1.0"?>\n<!-- made by me -->\n<svg width="1">'), 'svg'); assert.equal(kindOf('a.DXF', ''), 'dxf'); assert.equal(kindOf('noext', '  0\nSECTION\n'), 'dxf');
  const { d } = drawing(); assert.equal(kindOf('mine.alloy-draft', ''), 'drawing'); assert.equal(readAny('copy.json', toFile(d)).doc.id, d.id);
  assert.match(kindOf('plan.dwg', '').message, /as DXF/); assert.match(kindOf('a.pdf', '%PDF').message, /opens .alloy-draft, Figma, SVG and DXF/);
  assert.match(kindOf('a.dxf', 'AutoCAD Binary DXF\r\n').message, /ASCII DXF/); assert.throws(() => readAny('e.svg', '<svg><image href="a.png"/></svg>'), /nothing in it.*pictures/);
});
test('what came in is placed in the middle of the view; an export holds the picked layers or the page', () => {
  const moved = placeAt([{ kind: 'rect', x: 0, y: 0, w: 10, h: 4 }, { kind: 'path', anchors: [{ x: 20, y: 0, ox: 21, oy: 1 }, { x: 30, y: 4 }], rings: [[{ x: 22, y: 1 }, { x: 23, y: 1 }, { x: 23, y: 2 }]] }], [100, 100]);
  const b = inputsBox(moved); near((b.x0 + b.x1) / 2, 100); near((b.y0 + b.y1) / 2, 100); assert.equal(moved[1].anchors[0].ox, 21 + 100 - 15); assert.equal(moved[1].rings[0][0].x, 22 + 85);
  const { frame } = drawing(); assert.deepEqual(exportSet([frame], [frame]).box, { x0: 0, y0: 0, x1: 210, y1: 297 }); const two = exportSet([frame], frame.children.slice(0, 2)); assert.equal(two.box, null); assert.equal(two.what, '2 layers'); assert.equal(exportSet([], null), null);
  assert.equal(fileName('Bracket: rev/2', 'A4', 'svg'), 'Bracket rev 2 - A4.svg'); assert.equal(fileName('', 'page', 'pdf'), 'Drawing.pdf');
  assert.deepEqual(pngSize({ x0: 0, y0: 0, x1: 210, y1: 297 }, 300), { w: 2480, h: 3508, dpi: 300 }); const big = pngSize({ x0: 0, y0: 0, x1: 2000, y1: 2000 }, 600); assert.ok(big.w <= 16384 && big.w * big.h <= 64e6 && big.dpi < 600);
});
test('a drawing can be named', () => {
  const { d } = drawing(); assert.equal(act(d, [{ op: 'rename_drawing', name: '  Bracket  ' }]).doc.name, 'Bracket'); assert.match(tryAct(d, [{ op: 'rename_drawing', name: ' ' }]).error, /needs a name/);
});
