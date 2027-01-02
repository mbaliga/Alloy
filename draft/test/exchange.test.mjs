// Drawings that go to and come from other programs: what they write, and what they expect to read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act } from '../src/doc.js';
import { toSVG, fromSVG } from '../src/svg.js';
import { toDXF, fromDXF, splinePieces, CURVE_TOLERANCE } from '../src/dxf.js';
import { toPDF } from '../src/pdf.js';
import { textWidth, winAnsi } from '../src/pdf-fonts.js';
import { pathBox, flattenTo, segmentDistance } from '../src/shapes.js';
import { exportSet, withDimensions, readAny, placeAt } from '../src/files.js';
import { dimensionText } from '../src/dims.js';
import { exampleDrawing } from '../src/example.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), grey = { color: '#888888', opacity: 1 }, ink = { color: '#000000', width: 0.5, opacity: 1 };
const svg = (body, a = 'viewBox="0 0 100 100" width="100mm" height="100mm"') => fromSVG(`<svg xmlns="http://www.w3.org/2000/svg" ${a}>${body}</svg>`);
const dxf = (entities, header = '9,$INSUNITS,70,4', tables = '') => fromDXF(['0', 'SECTION', '2', 'HEADER', ...header.split(','), '0', 'ENDSEC', ...(tables ? ['0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', ...tables.split(','), '0', 'ENDTAB', '0', 'ENDSEC'] : []), '0', 'SECTION', '2', 'ENTITIES', ...entities.split(','), '0', 'ENDSEC', '0', 'EOF'].join('\n'));
const pdf = (nodes, o) => Buffer.from(toPDF(nodes, o).bytes).toString('latin1'), frame = (more = {}) => ({ id: 'f', type: 'frame', name: 'Sheet', x: 0, y: 0, w: 50, h: 50, fill: null, children: [], ...more });
const text = (more) => ({ id: 't', type: 'text', name: 't', x: 5, y: 5, w: 40, h: 10, text: 'Size', size: 5, font: 'sans', weight: 400, align: 'left', fill: { color: '#000000', opacity: 1 }, ...more });

test('SVG in: style sheets, classes and named colours, as Illustrator and Inkscape write them', () => {
  const { nodes: [a, b], notes } = svg('<style>.st0{fill:tomato;stroke:#00f;stroke-width:2} #b{fill:none;stroke:hsl(120,100%,50%)}</style><rect class="st0" width="10" height="10"/><rect id="b" x="5" width="10" height="10" style="stroke:rebeccapurple"/>'); assert.equal(a.fill.color, '#ff6347'); assert.equal(a.stroke.color, '#0000ff'); assert.equal(a.stroke.width, 2); assert.equal(b.fill, null); assert.equal(b.stroke.color, '#663399', 'its own style wins'); assert.deepEqual(notes, []);
});
test('SVG in: joined arc flags, percentages, open filled paths and opacity; clipped areas and mixed text are named', () => {
  const { nodes, notes } = svg('<path d="M0 0a5 5 0 0110 0" fill="none" stroke="black"/><text x="1" y="5" font-size="4">A<tspan font-weight="bold">b</tspan>c</text><rect width="50%" height="10%" opacity=".5" fill-opacity=".5"/><path d="M0 0H10V10" fill="red"/><g clip-path="url(#x)"><circle r="3" cx="5" cy="5"/></g>');
  const arc = pathBox(nodes[0].anchors, false); near(arc.x1, 10); near(arc.y0, -5); assert.equal(nodes[1].text, 'Abc'); assert.equal(nodes[2].w, 50); near(nodes[2].fill.opacity, 0.25); assert.equal(nodes[3].fill.color, '#ff0000'); assert.equal(nodes[3].closed, true); assert.match(notes.join(), /more than one style/); assert.match(notes.join(), /clipped/);
});
test('a frame with no fill is clear in every export, and its name cannot break the file', () => {
  const f = frame({ name: 'a"<b>&' }); assert.doesNotMatch(toSVG([f], { box: { x0: 0, y0: 0, x1: 50, y1: 50 } }).replace(/<defs>[\s\S]*?<\/defs>/, ''), /<rect/); assert.doesNotMatch(toSVG([f]), /<b>/); assert.doesNotMatch(pdf([f]), /1 1 1 rg/); assert.match(pdf([frame({ fill: { color: '#ffffff', opacity: 1 } })]), /1 1 1 rg/); assert.match(toSVG([frame({ fill: { color: '#ffffff', opacity: 1 } })]), /<rect[^>]+fill="#ffffff"/);
});

test('DXF out: arcs stay arcs, curves are within a hundredth of a millimetre, the sheet has its own layer', () => {
  let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'add_frame', page, x: 0, y: 0, w: 210, h: 297, name: 'A4' }, { op: 'add_shape', page, kind: 'rect', x: 20, y: 20, w: 40, h: 20, radius: 5, fill: grey }, { op: 'add_shape', page, kind: 'path', closed: false, stroke: ink, anchors: [{ x: 0, y: 0, ox: 200, oy: 0 }, { x: 300, y: 300, ix: 300, iy: 100 }] }]).doc; const out = toDXF(d.pages[0].nodes);
  assert.equal(out.match(/\n42\n/g).length, 4, 'a bulge for each round corner'); assert.match(out, /\nTABLES\n[\s\S]*\nFRAME\n/); const back = fromDXF(out), all = back.nodes.flatMap((n) => n.children || [n]), rect = all.find((n) => { const b = pathBox(n.anchors || [], true); return Math.abs(b.x1 - b.x0 - 40) < 1e-6; }); assert.ok(rect); near(pathBox(rect.anchors, true).y1, 40, 1e-6);
  const curve = all.find((n) => n.anchors && n.anchors.length > 20).anchors, real = flattenTo(d.pages[0].nodes[2].anchors, false, 0.0005); for (let i = 1; i < curve.length; i++) { const m = [(curve[i - 1].x + curve[i].x) / 2, (curve[i - 1].y + curve[i].y) / 2]; assert.ok(Math.min(...real.slice(1).map((q, k) => segmentDistance(m, real[k], q))) <= CURVE_TOLERANCE + 0.002); }
});
test('DXF in: mirrored circles, ellipses and splines as curves, switched-off layers hidden, colours, and no unit said', () => {
  const c = dxf('0,CIRCLE,8,Cut,62,1,10,10,20,5,40,3,230,-1').nodes[0]; near(c.x, -13); assert.equal(c.stroke.color, '#ff0000'); const e = dxf('0,ELLIPSE,8,0,10,0,20,0,11,10,21,0,40,.5,41,0,42,6.283185307179586').nodes[0]; assert.deepEqual([e.kind, e.w, e.h], ['ellipse', 20, 10]);
  assert.match(dxf('0,LINE,8,0,10,0,20,0,11,10,21,0', '9,$ACADVER,1,AC1009').notes.join(), /no unit/); assert.deepEqual(dxf('0,LINE,8,0,10,0,20,0,11,10,21,0').notes, []); near(dxf('0,LINE,8,0,10,0,20,0,11,1,21,0', '9,$INSUNITS,70,6').nodes[0].anchors[1].x, 1000, 1e-6);
  const r = dxf('0,LINE,8,Off,10,0,20,0,11,1,21,0,0,LINE,8,On,10,0,20,0,11,1,21,0', '9,$INSUNITS,70,4', '0,LAYER,2,Off,70,0,62,-7,0,LAYER,2,On,70,0,62,3'); assert.deepEqual(r.nodes.map((n) => [n.name, !!n.hidden]), [['Off', true], ['On', false]]);
  const pieces = splinePieces(2, [0, 0, 0, 1, 1, 1], [[1, 0], [1, 1], [0, 1]], [1, Math.SQRT1_2, 1]), path = [].concat(...[pieces].flat(1)); assert.ok(path.length); const s = dxf('0,SPLINE,8,0,70,8,71,3,72,8,73,4,40,0,40,0,40,0,40,0,40,1,40,1,40,1,40,1,10,0,20,0,10,0,20,10,10,10,20,10,10,10,20,0').nodes[0]; assert.ok(s.anchors.length <= 4, 'one curve, not a hundred lines'); near(s.anchors[0].oy, -10, 1e-6);
});

test('PDF text: lined up where the canvas lines it up, accents and dashes right, one opacity for each', () => {
  const s = pdf([frame({ children: [text({ align: 'right', text: 'Größe ⌀5 – “x”', fill: { color: '#000000', opacity: 0.5 } }), text({ id: 'u', y: 20 })] })]), w = textWidth('Größe ⌀5 – “x”', 'Helvetica'), at = Number(s.match(/1 0 0 1 ([\d.]+) [\d.]+ Tm/)[1]), size = Number(s.match(/\/F0 ([\d.]+) Tf/)[1]), pt = 72 / 25.4;
  near(at, 45 * pt - (w > 50 ? w / 1000 : w) * size, 0.6); assert.match(s, /Gr\xf6\xdfe \xd85 \x96 \x93x\x94/); assert.match(s, /\/GA0 gs[\s\S]*?Q\n[\s\S]*BT/, 'the opacity ends with what it is for'); assert.equal(winAnsi('ß'), 0xdf); assert.equal(winAnsi('漢'), 0);
});
test('dimensions are on exports: lines and words on a layer of their own, none for a shape that is left out, none in Forge sketches', () => {
  const d = exampleDrawing(newDoc()), p = d.pages[0], set = withDimensions(exportSet(p.nodes, null), p, 'mm'), dims = set.nodes.at(-1); assert.equal(dims.layer, 'DIMENSIONS'); assert.ok(dims.children.some((n) => n.type === 'text' && n.text === '120 mm')); assert.match(toSVG(set.nodes), />120 mm</); assert.match(toDXF(set.nodes), /\n8\nDIMENSIONS\n/); assert.match(pdf(set.nodes), /\(120 mm\) Tj/);
  const one = exportSet(p.nodes, [p.nodes.find((n) => n.type === 'text')]); assert.equal(withDimensions(one, p, 'mm').nodes.length, 1); assert.equal(dimensionText({ type: 'radius', value: 5, diameter: true, expr: 'd' }, 'mm', { withExpr: true }), 'd = ⌀5 mm'); assert.equal(dimensionText({ type: 'distance', value: 25.4, driving: false }, 'in'), '(1 in)');
});
test('the example is an ordinary drawing: one page, a parameter that drives it, and it reads back', () => {
  const d = exampleDrawing(newDoc()), w = (x) => x.pages[0].nodes.find((n) => n.name === 'Plate').w; near(w(d), 120); const e = act(d, [{ op: 'set_param', name: 'width', expr: '150' }]).doc; near(w(e), 150); assert.ok(e.pages[0].constraints.length >= 2);
});
test('a file that is a drawing, or is too large, or holds nothing, is told apart in words', () => {
  assert.throws(() => readAny('x.svg', '<svg xmlns="http://www.w3.org/2000/svg"><image href="a.png" width="5" height="5"/></svg>'), /nothing in it that Draft can draw/); assert.throws(() => readAny('x.dwg', 'AC1032'), /DWG/); assert.match(readAny('x.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="3" height="3"/><text font-size="0.00001">a</text></svg>').notes.join(), /too small/);
});
test('SVG in: layers and groups stay, with their names, and hidden ones come in hidden', () => {
  const layer = (name, body, more = '') => `<g inkscape:label="${name}" inkscape:groupmode="layer" id="layer1" ${more}>${body}</g>`, sq = '<rect width="5" height="5" fill="none" stroke="#000" stroke-width=".1"/>';
  const { nodes, notes } = svg(`<sodipodi:namedview id="n"><inkscape:grid/></sodipodi:namedview>${layer('Cut', sq)}${layer('Engrave', sq + sq)}${layer('Spare', sq, 'style="display:none"')}<g>${sq}</g><g id="g42">${sq}${sq}</g><g id="Logo"><g>${sq}${sq}</g></g><g/><rect width="1" height="1" display="none"/><hatch/>`);
  assert.deepEqual(nodes.map((n) => [n.kind, n.name, n.layer, n.hidden, (n.children || []).length]), [['group', 'Cut', 'Cut', undefined, 1], ['group', 'Engrave', 'Engrave', undefined, 2], ['group', 'Spare', 'Spare', true, 1], ['rect', undefined, undefined, undefined, 0], ['group', undefined, undefined, undefined, 2], ['group', 'Logo', undefined, undefined, 1]]); assert.deepEqual(notes, ['1 × hidden layers, brought in hidden', '1 × hidden shapes, left out', '1 × "hatch" items']);
  let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'import_nodes', page, name: 'job.svg', nodes }]).doc; const out = toDXF(d.pages[0].nodes); assert.ok(['Cut', 'Engrave'].every((l) => new RegExp(`\\n8\\n${l}\\n`, 'i').test(out)), 'cut and engrave stay on layers of their own'); assert.doesNotMatch(out, /\n8\nSpare\n/i);
  const back = fromSVG(toSVG(d.pages[0].nodes)).nodes[0]; assert.equal(back.name, 'job.svg'); assert.deepEqual(back.children.slice(0, 2).map((n) => n.name), ['Cut', 'Engrave'], 'its own SVG keeps them too');
});
test('SVG in: a line that does not scale with its shape has the width it says, and sizes come in as clean numbers', () => {
  const { nodes: [n] } = svg('<rect width="1" height="1" fill="none" stroke="#000" stroke-width="1" vector-effect="non-scaling-stroke"/>', 'viewBox="0 0 4 2" width="4in" height="2in"'); assert.ok(Math.abs(n.stroke.width - 25.4 / 96) < 1e-9, `${n.stroke.width}`);
  const r = readAny('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><rect width="40" height="20" rx="2" fill="#3366cc"/><path d="M20 5h15v10H20z" stroke="#000" stroke-width=".3"/></svg>'), [a, b] = placeAt(r.nodes, [71.3, 33.7]); assert.deepEqual([a.w, a.h, a.radius, a.x, a.y], [40, 20, 2, 51.3, 23.7]); assert.deepEqual(b.anchors.map((q) => q.x), [71.3, 86.3, 86.3, 71.3]); assert.equal(b.stroke.width, 0.3);
});
test('dimensions that a frame\'s edge cuts off are said', () => {
  let d = newDoc(); const page = d.pages[0].id, one = (ops) => { const r = act(d, ops); d = r.doc; return r.steps[0].op.id; }, f = one([{ op: 'add_frame', page, x: 10, y: 10, w: 210, h: 148, name: 'Sheet' }]), s = one([{ op: 'add_shape', page, parent: f, kind: 'rect', x: 15, y: 40, w: 100, h: 50, stroke: { color: '#000000', width: 0.3 } }]), dim = (a, b, axis, off) => one([{ op: 'add_constraint', page, type: 'distance', refs: [`${s}:${a}`, `${s}:${b}`], axis, dim: { off } }]), cut = () => withDimensions(exportSet(d.pages[0].nodes, null), d.pages[0], 'mm').cutOff;
  dim('nw', 'ne', 'x', 8); assert.equal(cut(), undefined); dim('nw', 'sw', 'y', -12); assert.match(cut(), /^1 dimension reaches past the edge of Sheet and is cut off/);
});
