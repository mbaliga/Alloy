// From the first line to the file that goes out, and back in: what an export holds, where a file that comes in lands, and work that was not finished
// when the page went away. On the page without a browser (page.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openPage, makeStores, kept } from './page.mjs';
import { boxOf, boxesOf } from '../src/scene.js';

const TOUCH = { pointerType: 'touch' }, near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`), clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); };
/** A page that holds on to what it saves: p.saved is [{ name, text }]. */
async function at(o = {}) {
  const p = await openPage(o), blobs = []; if (o.z !== 0) p.S.cam = { x: 0, y: 0, z: o.z || 4 }; if (!o.snap) p.app.change([{ op: 'set_grid', snap: false }], { quiet: true }); p.saved = [];
  p.g.URL = { createObjectURL: (b) => `blob:${blobs.push(b) - 1}`, revokeObjectURL() {} }; const make = p.doc.createElement; p.doc.createElement = (t) => { const e = make(t); if (t === 'a') e.click = () => p.saved.push({ name: e.download, blob: blobs[Number(e.href.slice(5))] }); return e; };
  p.send = async (kind) => { if (p.$('#files').hidden) p.click('#pn'); p.click(`[data-act=x-${kind}]`); await p.sleep(80); const s = p.saved.at(-1); return { name: s.name, text: await s.blob.text() }; };
  p.bring = async (...files) => { const f = p.$('#fpick'); f.files = files.map(([name, text]) => new File([text], name)); p.fire(f, 'change'); await p.sleep(120); }; return p;
}
const type = (p, q, v) => { const f = p.$(q); f.focus(); f.value = v; p.fire(f, 'change'); f.blur(); };
const inView = (p) => { const b = boxesOf(p.nodes()), c = p.S.cam, w = p.S.view; return b.x0 >= c.x && b.y0 >= c.y && b.x1 <= c.x + w.w / c.z && b.y1 <= c.y + w.h / c.z; };
const svg = (w, h, more = `<rect width="${w}" height="${h}"/>`, size = `width="${w}mm" height="${h}mm" `) => `<svg xmlns="http://www.w3.org/2000/svg" ${size}viewBox="0 0 ${w} ${h}">${more}</svg>`;
const file = (f) => fs.readFileSync(new URL('files/' + f, import.meta.url), 'utf8'), hide = (p, on) => { p.doc.hidden = on; for (const f of p.doc.on.visibilitychange) f({}); };

test('an export holds the whole page, whatever was drawn last; picked layers go out alone only when asked', async () => {
  const p = await at(); p.app.setTool('rect'); p.drag([20, 20], [120, 80]); for (const [x, y] of [[30, 30], [100, 30], [30, 60], [100, 60]]) { p.app.setTool('ellipse'); p.drag([x, y], [x + 10, y + 10]); } assert.equal(p.S.sel.size, 1, 'the last hole is picked');
  let f = await p.send('dxf'); assert.equal(f.name, 'Untitled.dxf'); assert.equal((f.text.match(/\n0\n(POLYLINE|CIRCLE)\n/g) || []).length, 5); assert.equal(p.text('#note').startsWith('Saved Untitled.dxf, in millimetres.'), true);
  const w = p.$('#xwhat'); w.value = 'sel'; p.fire(w, 'change'); f = await p.send('svg'); assert.equal(f.name, 'Untitled - Ellipse 4.svg'); assert.match(p.text('#note'), /: 1 of 5 layers\./); p.click('#pn'); p.click('#pn'); assert.equal(w.value, 'sel', 'the choice stays while the drawing is open');
  w.value = 'page'; p.fire(w, 'change'); p.click('#pn'); p.app.setTool('ellipse'); p.drag([60, 40], [70, 50]); p.click('#pn'); assert.equal(w.value, 'page', 'and is not turned back by another shape');
  w.value = 'sel'; p.fire(w, 'change'); p.S.sel = new Set(); p.app.change([{ op: 'show_nodes', page: p.S.page, ids: [p.nodes()[1].id], hidden: true }]); assert.equal(w.value, 'page', 'with nothing picked the page goes out'); await p.send('pdf'); assert.match(p.text('#note'), /: 5 of 6 layers/, 'a hidden layer is counted');
  p.click(p.button('New', '#files')); await p.sleep(80); p.app.setTool('rect'); p.drag([20, 20], [60, 60]); p.click('#pn'); assert.equal(w.value, 'page', 'a new drawing starts over'); clean(p);
});
test('a file larger than the view, or much smaller, is brought into sight', async () => {
  for (const o of [{}, { w: 390, h: 844, coarse: true }]) {
    const p = await at({ ...o, z: 0 }); await p.bring(['site-plan.dxf', file('site-plan.dxf')]); await p.sleep(20); assert.equal(p.nodes().length, 1); assert.ok(inView(p), 'all of a site plan is on the screen'); assert.ok((boxOf(p.nodes()[0]).x1 - boxOf(p.nodes()[0]).x0) * p.S.cam.z > p.S.view.w / 3, 'and fills a good part of it');
    const z = p.S.cam.z; await p.bring(['nut.svg', svg(8, 8)]); await p.sleep(20); assert.ok(p.S.cam.z > z * 20, 'a small part is shown large enough to see'); clean(p);
  }
  const far = await at(); far.app.change([{ op: 'add_page', name: 'Far' }], { quiet: true }); far.app.change([{ op: 'add_shape', page: far.S.doc.pages[1].id, kind: 'rect', x: 5000, y: 5000, w: 90, h: 50, fill: { color: '#c9ced4', opacity: 1 } }], { quiet: true }); const s = far.$('#page'); s.value = far.S.doc.pages[1].id; far.fire(s, 'change'); assert.ok(inView(far), 'so is a page whose shapes lie elsewhere'); clean(far);
  const p = await at(); p.app.setTool('rect'); p.drag([20, 20], [60, 60]); const cam = { ...p.S.cam }; await p.bring(['mark.svg', svg(60, 40)]); assert.deepEqual({ ...p.S.cam }, cam, 'what fits leaves the view alone'); clean(p);
});
test('a drawing without a name takes the one of its first file, without the ending', async () => {
  const p = await at(); await p.bring(['bracket.svg', svg(40, 20)]); assert.equal(p.S.doc.name, 'bracket'); assert.equal(p.nodes()[0].name, 'bracket'); assert.equal((await p.send('dxf')).name, 'bracket.dxf'); await p.bring(['logo.svg', svg(10, 10)]); assert.equal(p.S.doc.name, 'bracket'); p.app.undo(); p.app.undo(); assert.equal(p.S.doc.name, 'Untitled', 'one step back takes the name too'); clean(p);
});
test('several files at once stand side by side, in one step, and one note says what became of each', async () => {
  const p = await at(); await p.bring(['a.svg', svg(40, 20)], ['notes.txt', 'hello'], ['b.svg', svg(30, 30, undefined, '')]); assert.equal(p.nodes().length, 2); const [a, b] = p.nodes().map(boxOf); assert.ok(a.x1 < b.x0, 'clear of each other'); assert.equal(p.S.sel.size, 2);
  const t = p.text('#note'); assert.match(t, /2 files brought in/); assert.match(t, /"notes\.txt" is none of these/); assert.match(t, /b\.svg gives no size/); p.app.undo(); assert.equal(p.nodes().length, 0); clean(p);
});
test('reading a file in another unit keeps what was done to it since', async () => {
  const p = await at(); await p.bring(['plate.svg', svg(288, 144, '<rect width="288" height="144" stroke="#000" stroke-width="4"/><circle cx="72" cy="72" r="36"/>', '')]); const g = () => p.nodes()[0], wide = () => { const b = boxOf(g()); return b.x1 - b.x0; }; near(wide(), 76.2, 1e-6);
  const mid = (b) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], was = mid(boxOf(g())); p.app.change([{ op: 'remove_nodes', page: p.S.page, ids: [g().children[1].id] }, { op: 'set_style', page: p.S.page, ids: [g().children[0].id], part: true, fill: { color: '#ff0000' } }], { quiet: true });
  p.click(p.button('Use 72 to the inch', '#note')); near(wide(), 101.6, 1e-6); assert.equal(g().children.length, 1, 'the hole stays away'); assert.equal(g().children[0].fill.color, '#ff0000'); near(g().children[0].stroke.width, (4 * 25.4) / 72, 1e-6); near(mid(boxOf(g()))[0], was[0]);
  p.click(p.button('Use 96 to the inch', '#note')); near(wide(), 76.2, 1e-6); p.app.undo(); near(wide(), 101.6, 1e-6); clean(p);
});
test('a path or words half done are still there when a hidden page never comes back', async () => {
  const pen = async (stores) => { const p = await at({ stores }); p.app.setTool('pen'); for (const q of [[20, 20], [60, 20], [60, 50], [30, 50]]) p.tap(q, TOUCH); return p; };
  let stores = makeStores(), p = await pen(stores); hide(p, true); await p.sleep(60); p.close(); assert.equal(kept(stores)?.pages[0].nodes.length ?? 0, 0, 'it is not a layer yet');
  let q = await openPage({ stores }); assert.equal(q.S.pen.anchors.length, 4); assert.equal(q.S.tool, 'pen'); assert.equal(q.$('#scope').hidden, false); assert.match(q.text('#note'), /still here/); q.key('Enter'); assert.equal(q.nodes().length, 1); assert.equal(q.nodes()[0].anchors.length, 4); await q.sleep(600); clean(q);
  q = await openPage({ stores }); assert.equal(q.S.pen, null, 'and only once'); assert.equal(q.nodes().length, 1); clean(q);
  stores = makeStores(); p = await pen(stores); hide(p, true); hide(p, false); assert.equal(p.S.pen.anchors.length, 4, 'coming back, it goes on'); p.key('Enter'); await p.sleep(600); clean(p); q = await openPage({ stores }); assert.deepEqual([q.nodes().length, q.S.pen], [1, null]); clean(q);
  stores = makeStores(); p = await pen(stores); hide(p, true); p.tell('pagehide'); p.close(); await p.sleep(60); q = await openPage({ stores }); assert.deepEqual([q.nodes().length, q.S.pen], [1, null], 'closed for good, the path is a layer, once'); clean(q);
  stores = makeStores(); p = await at({ stores }); p.app.setTool('text'); p.tap([40, 40], TOUCH); p.$('#ted').value = 'Half typed'; hide(p, true); await p.sleep(60); p.close(); q = await openPage({ stores }); assert.deepEqual([...q.nodes()].map((n) => [n.type, n.text]), [['text', 'Half typed']]); assert.match(q.text('#note'), /typing are kept/); clean(q);
  for (const bad of ['{"pen":[{"x":1},{}]}', '{"text":5,"x":0,"y":0}', '[]', '7']) { stores = makeStores(); stores.ls.set('alloy.draft.open', bad); q = await openPage({ stores }); assert.deepEqual([q.nodes().length, q.S.pen], [0, null]); clean(q); }
});
test('a hint lets a tap through to the drawing under it, and its button does not', () => {
  const css = fs.readFileSync(new URL('../index.src.html', import.meta.url), 'utf8'); assert.match(css, /#scope,#note:not\(:has\([^)]*\)\)\{pointer-events:none\}#scope button,#note button\{pointer-events:auto\}/);
});
test('a shape smaller than the grid, with Shift or without, and a short line keep the size it was drawn', async () => {
  const p = await at({ snap: true, z: 2 }); p.app.setTool('ellipse'); p.drag([20, 20], [24, 23], { shiftKey: true }); let n = p.nodes()[0]; near(n.w, 4, 0.01); near(n.h, 4, 0.01); p.app.setTool('rect'); p.drag([60, 60], [57, 61], { shiftKey: true }); n = p.nodes()[1]; near(n.w, 3, 0.01); near(n.x, 57, 0.01); p.app.setTool('line'); p.drag([20, 60], [23, 61]); const [a, b] = p.nodes()[2].anchors; assert.deepEqual([a.x, a.y], [20, 60]); near(b.x, 23, 0.01); near(b.y, 61, 0.01); clean(p);
});
test('a pen point on the one before is left out, and on the first one closes the path', async () => {
  const p = await at({ snap: true, z: 2 }); p.app.setTool('pen'); for (const q of [[10, 10], [50, 10], [54, 11], [50, 40]]) p.tap(q); assert.deepEqual([...p.S.pen.anchors].map((a) => [a.x, a.y]), [[10, 10], [50, 10], [50, 40]]); p.tap([13.5, 10]); assert.equal(p.S.pen, null); assert.equal(p.nodes()[0].closed, true); clean(p);
});
test('Delete takes the picked point of a path, and never the path while its points are edited', async () => {
  const p = await at(); p.app.setTool('pen'); for (const q of [[20, 20], [100, 20], [100, 60], [20, 60], [20, 20]]) p.tap(q); p.app.runAction('edit'); p.tap([100, 60]); p.key('Delete'); assert.equal(p.nodes()[0].anchors.length, 3); p.key('Delete'); assert.equal(p.nodes().length, 1); assert.match(p.text('#note'), /Pick a point/); p.key('Escape'); p.key('Delete'); assert.equal(p.nodes().length, 0); clean(p);
});
test('a double tap on a corner, the middle of a side or the end of a line opens its points', async () => {
  for (const o of [{}, TOUCH]) for (const q of [[60, 20], [20, 20], [100, 40]]) { const p = await at(); p.app.setTool('pen'); for (const a of [[20, 20], [100, 20], [100, 60], [20, 60], [20, 20]]) p.tap(a); p.key('Escape'); p.tap(q, o); assert.equal(p.S.sel.size, 1); p.tap(q, o); assert.ok(p.S.edit, `${o.pointerType || 'mouse'} at ${q}`); clean(p); }
});
test('a shape whose fill goes gets a line, and the last thing that shows it is not taken off', async () => {
  const p = await at(); p.app.setTool('rect'); p.drag([20, 20], [80, 60]); p.app.runAction('size'); p.click('#bx-fillon'); p.click('#bx-strokeon'); assert.equal(p.nodes()[0].stroke, null); p.click('#bx-fillon'); let n = p.nodes()[0]; assert.equal(n.fill, null); assert.ok(n.stroke.width > 0); p.click('#bx-strokeon'); assert.ok(p.nodes()[0].stroke, 'its line stays'); assert.match(p.text('#note'), /all there is to see/); p.click('#bx-fillon'); p.click('#bx-strokeon'); n = p.nodes()[0]; assert.ok(n.fill && !n.stroke); p.app.undo(); p.app.undo(); clean(p);
});
test('the arrows say where the shape is now', async () => {
  const p = await at(); p.app.setTool('rect'); p.drag([20, 20], [60, 50]); p.key('ArrowRight'); p.key('ArrowDown', { shiftKey: true }); assert.equal(p.text('#said'), 'X 21 mm, Y 30 mm'); assert.equal(p.$('#cv').getAttribute('role'), 'application'); clean(p);
});
test('a hyphen between inches and a fraction is no minus, and that is said', async () => {
  const p = await at(); p.app.change([{ op: 'set_units', units: 'in' }]); p.app.setTool('rect'); p.drag([20, 20], [100, 60]); p.app.runAction('size'); type(p, '#bx-w', '5-1/2"'); near(p.nodes()[0].w, 139.7); assert.match(p.text('#note'), /5-1\/2" was read as 5 1\/2/); type(p, '#bx-h', `1'-6"`); near(p.nodes()[0].h, 457.2); p.click('[data-act=bx-close]');
  p.app.runAction('dimension'); const f = p.$('#dp-val'); f.value = '3-1/4'; p.fire(f, 'keydown', { key: 'Enter' }); near(p.page().constraints[0].value, 82.55); assert.match(p.text('#note'), /read as 3 1\/4/); p.app.change([{ op: 'set_param', name: 'w', expr: '5-1/2' }]); assert.equal(p.S.doc.params[0].expr, '5 1/2'); clean(p);
});
test('the hint for editing points is one sentence, with the rest behind its i', async () => {
  const p = await at(); p.app.setTool('line'); p.drag([20, 20], [80, 40]); p.app.runAction('edit'); assert.equal(p.text('#note span'), 'Tap a side to size it or hold it level.'); assert.ok(p.$('#note').classList.contains('up')); p.click('#note .tip'); assert.match(p.text('#note span'), /^Tap a side to size it or hold it level\. Drag a point/); p.app.change([{ op: 'set_grid', show: false }]); assert.equal(p.$('#note').classList.contains('up'), false); clean(p);
});
test('a model is told nothing of another drawing', async () => {
  const p = await at(), sent = []; p.stores.ls.set('alloy.draft.ai', JSON.stringify({ provider: 'local', base: 'http://localhost:1/v1', model: 'm' })); p.g.fetch = async (_, o) => { sent.push(o.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"explanation":"Noted.","ops":[]}' } }] }), { headers: { 'content-type': 'application/json' } }); };
  const ask = async (t) => { const f = p.$('#askin'); f.value = t; p.fire(f, 'input'); p.click('#asksend'); await p.sleep(60); }; p.app.runAction('ask'); await ask('the secret lid'); await ask('and again'); assert.match(sent.at(-1), /secret lid/, 'the same drawing goes on'); p.app.setTool('rect'); p.drag([20, 20], [60, 50]);
  p.app.runAction('new'); await p.sleep(80); await ask('a new one'); assert.equal(sent.length, 3); assert.doesNotMatch(sent.at(-1), /secret lid/); clean(p);
});
