// What the page does with fingers, keys and fields (see page.mjs): picking several, guides, sizes typed over dimensions, styles for many layers,
// pages that were left, cards and the keyboard's place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, makeStores, shelf } from './page.mjs';

const TOUCH = { pointerType: 'touch' }, near = (a, b, d = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= d, `${m} ${a} is not ${b}`), PHONE = { coarse: true, w: 390, h: 844 };
async function at(o = {}) { const p = await openPage(o); p.S.cam = { x: 0, y: 0, z: 4 }; if (!o.snap) p.app.change([{ op: 'set_grid', snap: false }], { quiet: true }); return p; }
const add = (p, o) => p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'rect', fill: { color: '#c9ced4', opacity: 1 }, ...o }], { quiet: true }).steps[0].op.id, rect = (p, x = 20, y = 30, w = 20, h = 20, o = {}) => add(p, { x, y, w, h, ...o });
const pick = (p, ...ids) => { p.S.sel = new Set(ids); }, clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); };
/** Type in a field and press Enter, as a browser does it: the change is told when the field is left. */
const type = (p, q, text) => { const f = p.$(q); f.focus(); if (text !== undefined) f.value = text; p.key('Enter'); p.fire(f, 'change'); if (p.doc.activeElement === f) f.blur(); };
const ink = { color: '#000000', width: 0.25, opacity: 1 };

test('fingers pick several shapes: a tap adds or takes away, until Done', async () => {
  const p = await at(PHONE), [a, b, c] = [rect(p, 10, 40), rect(p, 40, 40), rect(p, 70, 40)]; pick(p); p.tap([15, 45], TOUCH); assert.deepEqual([...p.S.sel], [a]); const b1 = p.$('#selrow [data-action=several]'); assert.ok(b1, 'the row offers it on a touch screen'); p.click(b1); assert.equal(p.S.several, true); assert.equal(p.$('#scope').hidden, false); assert.equal(p.text('#scope-n'), '1 picked'); assert.equal(p.text('#scope button'), 'Done');
  p.tap([45, 45], TOUCH); p.tap([75, 45], TOUCH); assert.deepEqual([...p.S.sel], [a, b, c]); p.tap([45, 45], TOUCH); assert.deepEqual([...p.S.sel], [a, c]); p.tap([15, 120], TOUCH); assert.equal(p.S.sel.size, 2, 'a tap beside them lets nothing go'); assert.equal(p.text('#scope-n'), '2 picked');
  p.drag([45, 45], [45, 60], TOUCH); near(p.S.cam.y, -15, 1e-6, 'a drag on what is not picked moves the page'); p.S.cam = { x: 0, y: 0, z: 4 }; p.drag([15, 45], [15, 55], TOUCH); assert.deepEqual([...p.nodes()].map((n) => n.y), [50, 40, 50], 'and on what is picked moves all of it');
  p.app.runAction('group'); assert.equal(p.S.several, false, 'done with the first thing that is done to them'); assert.equal(p.nodes().length, 2); assert.equal(p.$('#scope').hidden, true); clean(p);
  const m = await at(PHONE), x = rect(m, 10, 40); rect(m, 40, 40); m.press('down', [15, 45], TOUCH); await m.sleep(600); const it = m.$('#cmenu [data-action=several]'); assert.ok(it, 'and so does the menu'); m.press('up', [15, 45], TOUCH); m.fire(it, 'pointerdown', TOUCH); m.fire(it, 'pointerup', TOUCH); m.click(it); m.tap([45, 45], TOUCH); assert.equal(m.S.sel.size, 2); m.click('#scope button'); assert.equal(m.S.several, false); assert.equal(m.S.sel.size, 2, 'what was picked stays picked'); assert.ok(x); clean(m);
});
test('the Layers list has a tick for each layer while several are picked', async () => {
  const p = await at(PHONE), [a, b] = [rect(p, 10), rect(p, 40)]; pick(p); p.click('#layersb'); p.click('#lpick'); assert.equal(p.$('#lpick').getAttribute('aria-pressed'), 'true'); assert.ok(p.$('#ltree').classList.contains('picking')); for (const id of [a, b]) p.click(p.$(`#ltree [data-id="${id}"]`)); assert.equal(p.S.sel.size, 2); p.click(p.$(`#ltree [data-id="${a}"]`)); assert.deepEqual([...p.S.sel], [b]); assert.ok(p.$(`#ltree [data-id="${b}"] .ltick`)); p.click('#lpick'); p.click(p.$(`#ltree [data-id="${a}"]`)); assert.deepEqual([...p.S.sel], [a]); clean(p);
});

test('a guide is met before the grid, while drawing and while sizing', async () => {
  const p = await at({ snap: true }); p.app.change([{ op: 'set_grid', size: 10, snap: true }, { op: 'add_guide', page: p.S.page, axis: 'x', pos: 53.7 }, { op: 'add_guide', page: p.S.page, axis: 'y', pos: 61.3 }], { quiet: true }); p.app.setTool('rect'); p.drag([54.2, 60.8], [91, 99]); let n = p.nodes()[0]; near(n.x, 53.7); near(n.y, 61.3); near(n.x + n.w, 90); near(n.y + n.h, 100);
  p.app.change([{ op: 'add_guide', page: p.S.page, axis: 'x', pos: 117.3 }], { quiet: true }); pick(p, n.id); p.drag([90, (n.y + 100) / 2], [117.9, 80]); n = p.nodes()[0]; near(n.x + n.w, 117.3); assert.equal(p.S.snapLines.length, 0); clean(p);
});
test('a thin drag makes a thin shape; only a tap gives the size used last', async () => {
  const p = await at({ snap: true }); p.app.change([{ op: 'set_grid', size: 5, snap: true }], { quiet: true }); p.S.cam = { x: 0, y: 0, z: 1 }; p.app.setTool('rect'); p.drag([20, 100], [220, 103]); let n = p.nodes()[0]; near(n.w, 200); assert.ok(n.h > 0.5 && n.h <= 5, `${n.h} high`); p.app.setTool('rect'); p.tap([300, 300]); n = p.nodes()[1]; near(n.w, 200); clean(p);
});

test('Enter in a size that was not changed changes nothing; a typed one is taken exactly', async () => {
  const p = await at(), id = rect(p, 0, 0, 100 / 3, 20); pick(p, id); p.app.runAction('size'); const was = p.app.toFile(); for (const q of ['#bx-w', '#bx-x', '#bx-h', '#bx-rad', '#bx-fillop']) type(p, q); assert.equal(p.app.toFile(), was); type(p, '#bx-w', '33,5'); near(p.nodes()[0].w, 33.5); assert.equal(p.$('#bx-w').value, '33.5'); p.$('#bx-w').focus(); p.$('#bx-w').value = '99'; p.key('Escape'); near(p.nodes()[0].w, 33.5, 1e-9, 'Esc puts it back');
  const l = add(p, { kind: 'path', anchors: [{ x: 0, y: 60 }, { x: 1000 / 3, y: 60 }], closed: false, fill: undefined, stroke: ink }); pick(p, l); p.app.runAction('size'); type(p, '#bx-ang', '30'); let a = p.nodes()[1].anchors; near(Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y), 1000 / 3, 1e-9); type(p, '#bx-len', '50'); a = p.nodes()[1].anchors; near(Math.atan2(a[0].y - a[1].y, a[1].x - a[0].x) * 180 / Math.PI, 30, 1e-9); type(p, '#bx-len', '1,500'); assert.match(p.text('#note'), /1\.5/, 'how it was read is said'); clean(p);
});
test('a size that a dimension holds is changed through it; one that follows a parameter says so', async () => {
  const p = await at(), id = rect(p, 20, 30, 40, 20); p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x', dim: { off: 5 } }], { quiet: true }); pick(p, id); p.app.runAction('size'); type(p, '#bx-w', '60'); near(p.nodes()[0].w, 60); near(p.page().constraints[0].value, 60); type(p, '#bx-h', '25'); near(p.nodes()[0].h, 25);
  p.app.change([{ op: 'set_param', name: 'w', expr: '70' }, { op: 'set_constraint', page: p.S.page, id: p.page().constraints[0].id, expr: 'w' }], { quiet: true }); type(p, '#bx-w', '90'); near(p.nodes()[0].w, 70); assert.equal(p.$('#bx-w').value, '70', 'the field shows what is so'); assert.match(p.text('#note'), /follows w/); p.click(p.button('Change the dimension', '#note')); assert.equal(p.$('#dpop').hidden, false); assert.equal(p.$('#dp-val').value, 'w'); clean(p);
});
test('the dimension card reads a plain number in the drawing\'s unit, and says which unit parameters are in', async () => {
  const p = await at(), id = rect(p, 20, 30, 40, 20); p.app.change([{ op: 'set_param', name: 'w', expr: '10' }], { quiet: true }); pick(p, id); p.app.runAction('dimension'); assert.equal(p.$('#dpop').hidden, false); p.app.change([{ op: 'set_units', units: 'in' }], { quiet: true }); assert.equal(p.$('#dp-u').hidden, false); assert.equal(p.text('#dp-u'), 'Parameters are in millimetres.'); const f = p.$('#dp-val'); f.focus(); p.key('Enter'); near(p.nodes()[0].w, 40, 1e-9, 'untouched, it stays exact'); f.value = '2'; p.key('Enter'); near(p.nodes()[0].w, 50.8); clean(p);
});

test('the card of many layers shows what they share, and changes all of them', async () => {
  const p = await at(), a = rect(p, 10, 30, 20, 20, { stroke: ink }), b = rect(p, 50, 30, 20, 20, { stroke: { ...ink, width: 1 }, fill: { color: '#ff0000', opacity: 1 } }), t = add(p, { kind: 'text', x: 10, y: 80, w: 20, h: 5, size: 4, text: 'Hi' }); pick(p, a, b); assert.ok(p.app.runAction('style')); assert.equal(p.$('#boxcard').hidden, false); assert.equal(p.text('#bx-t'), '2 layers'); assert.equal(p.$('#bx-fillhex').value, ''); assert.equal(p.$('#bx-fillhex').placeholder, 'Mixed'); assert.equal(p.$('#bx-sw').placeholder, 'Mixed'); assert.equal(p.$('#bx-strokehex').value, '#000000');
  type(p, '#bx-sw', '0.5'); assert.deepEqual([...p.nodes()].slice(0, 2).map((n) => [n.stroke.width, n.fill.color]), [[0.5, '#c9ced4'], [0.5, '#ff0000']]); p.$('#bx-dash').value = 'dashed'; p.fire(p.$('#bx-dash'), 'change'); assert.ok([...p.nodes()].slice(0, 2).every((n) => n.stroke.dash.length === 2)); assert.equal(p.$('#bx-dash').value, 'dashed'); assert.deepEqual([p.$('#bx-w').value, p.text('#bx-wf span'), p.$('#bx-w').getAttribute('aria-label')], ['20', 'W each', 'Width of each']); type(p, '#bx-w', '30'); assert.deepEqual([...p.nodes()].slice(0, 2).map((n) => [n.x, n.w, n.h]), [[5, 30, 20], [45, 30, 20]], 'each about its own middle');
  p.app.runAction('group'); p.app.runAction('style'); assert.equal(p.$('#bx-style').hidden, false, 'a group too'); type(p, '#bx-fillhex', 'teal'); assert.ok(p.nodes().find((n) => n.children).children.every((n) => n.fill.color === '#008080')); p.click('#bx-strokeon'); assert.ok(p.nodes().find((n) => n.children).children.every((n) => !n.stroke)); p.app.undo(); assert.ok(p.nodes().find((n) => n.children).children.every((n) => n.stroke), 'in one step'); assert.ok(t); clean(p);
});
test('a rectangle can be trimmed, and a double tap offers to make a path of it', async () => {
  const p = await at(), r = rect(p, 20, 30, 40, 20); add(p, { kind: 'path', anchors: [{ x: 40, y: 20 }, { x: 40, y: 60 }], closed: false, fill: undefined, stroke: ink }); p.app.setTool('trim'); p.tap([50, 30]); const n = p.nodes()[0]; assert.equal(n.type, 'path'); assert.equal(n.closed, false); assert.equal(n.id, r); p.app.undo(); assert.equal(p.nodes()[0].type, 'rect', 'one step');
  p.app.setTool('select'); p.tap([30, 40]); p.tap([30, 40]); assert.match(p.text('#note'), /sizes, not points/); p.click(p.button('Turn into a path', '#note')); assert.equal(p.nodes()[0].type, 'path'); assert.equal(p.S.edit, r, 'and its points are there to move'); clean(p);
});

test('undo goes to the page it changed', async () => {
  const p = await at(), first = p.S.page; rect(p); p.app.runAction('page-add'); assert.notEqual(p.S.page, first); rect(p, 50); p.app.undo(); assert.notEqual(p.S.page, first); p.S.page = first; p.app.undo(); assert.equal(p.S.doc.pages.length, 1); p.app.redo(); const second = p.S.doc.pages[1].id; assert.equal(p.S.page, second); p.app.change([{ op: 'move_nodes', page: first, ids: [p.S.doc.pages[0].nodes[0].id], dx: 5, dy: 0 }], { quiet: true }); p.app.undo(); assert.equal(p.S.page, first); assert.match(p.text('#note'), /on Page 1/); clean(p);
});
test('the text being typed stays over its place when the view moves', async () => {
  const p = await at(); p.app.setTool('text'); p.tap([40, 40]); const ted = p.$('#ted'); assert.equal(ted.hidden, false); ted.value = 'Hole'; await p.sleep(20); const x = parseFloat(ted.style.left); near(x, 22 + 160, 1); p.S.cam = { x: 10, y: 0, z: 8 }; p.app.zoomFit(); p.S.cam = { x: 10, y: 0, z: 8 }; await p.sleep(20); near(parseFloat(ted.style.left), 22 + 240, 1); ted.blur(); near(p.nodes()[0].x, 40, 0.5); clean(p);
});
test('the keyboard keeps its place: in the row, in the card it opened, and on the drawing', async () => {
  const p = await at(), id = rect(p); pick(p, id); p.app.setTool('select'); p.key('Tab'); const dup = p.$('#selrow [data-action=duplicate]'); dup.focus(); p.click(dup, 0); assert.equal(p.nodes().length, 2); assert.equal(p.doc.activeElement.dataset.action, 'duplicate'); assert.ok(p.doc.activeElement.isConnected); const bin = p.$('#selrow [data-action=delete]'); bin.focus(); p.click(bin, 0); assert.equal(p.doc.activeElement, p.$('#cv'), 'with nothing picked the drawing has it');
  p.$('#set').focus(); p.key('Enter'); p.click('#set', 0); assert.ok(p.$('#sheet').contains(p.doc.activeElement), 'a card opened with a key takes it'); p.key('Escape'); assert.equal(p.$('#sheet').hidden, true); assert.equal(p.doc.activeElement, p.$('#set'), 'and gives it back');
  assert.equal(p.$('#cv').getAttribute('tabindex'), '0'); p.$('#cv').focus(); p.key('o', { code: 'KeyO' }); p.key('Enter'); const n = p.nodes().at(-1); assert.equal(n.type, 'ellipse'); assert.equal(p.S.tool, 'select'); const x = n.x; p.key('ArrowRight'); near(p.nodes().at(-1).x, x + 1); clean(p);
});

test('a parameter\'s name is not taken twice without a word', async () => {
  const p = await at(); p.click('#paramsb'); const put = (n, v) => { p.$('#pn-new').value = n; p.$('#pe-new').value = v; p.click(p.$('#params [data-act=p-add]')); }; put('w', '40'); put('w', '90'); assert.equal(p.S.doc.params.length, 1); assert.equal(p.S.doc.params[0].expr, '40'); assert.match(p.text('#note'), /already/); clean(p);
});
test('two drawings taken in turns leave one of each in Recent drawings', async () => {
  const stores = makeStores(), p = await at({ stores }); rect(p); p.click('#pn'); p.click(p.button('New', '#files')); await p.sleep(100); rect(p, 90); for (let i = 0; i < 4; i++) { rect(p, 30 + i * 9); p.click('#pn'); await p.sleep(60); const other = p.$('#f-list').querySelectorAll('.open'); p.click(other[0]); await p.sleep(150); } assert.equal(shelf(stores).length, 2, shelf(stores).join()); clean(p);
});
test('the steps of an answer land on the page that was asked about', async () => {
  const p = await at({}), first = p.S.page, id = rect(p); let go = null; p.g.fetch = () => new Promise((r) => { go = () => r({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ type: 'text', text: JSON.stringify({ explanation: 'Wider.', ops: [{ op: 'set_box', id, x: 20, y: 30, w: 60, h: 20 }] }) }], stop_reason: 'end_turn' }), text: async () => '' }); }); p.stores.ls.set('alloy.draft.ai', JSON.stringify({ provider: 'anthropic', key: 'k', model: 'm', base: '' }));
  p.click('#askb'); p.$('#askin').value = 'wider'; p.key('Enter'); await p.sleep(20); assert.ok(go, 'the model is asked'); p.app.change([{ op: 'add_page' }], { quiet: true }); p.S.page = p.S.doc.pages[1].id; go(); await p.sleep(60); assert.equal(p.S.page, first, 'and it is shown'); near(p.S.doc.pages[0].nodes[0].w, 60); clean(p);
});
test('a card opened with nothing picked leaves the drawing in sight, and gives the view back', async () => {
  const p = await at({ w: 1280, h: 720 }); rect(p, 200, 60, 60, 30); pick(p); p.app.setTool('select'); const was = { ...p.S.cam }, right = () => p.spot([260, 0]).clientX; assert.ok(right() > 1280 - 24 - 48 - 320); p.click('#paramsb'); assert.ok(right() <= 1280 - 24 - 48 - 320, `${right()}`); p.click('#paramsb'); assert.deepEqual({ ...p.S.cam }, was); clean(p);
});
test('the colour tags are one row, and the menu keeps rare things behind a name', async () => {
  const p = await at(PHONE), id = rect(p); pick(p, id); p.fire(p.$('#cv'), 'contextmenu', p.spot([30, 40])); const m = p.$('#cmenu'), open = m.querySelectorAll('button').filter((b) => b.getAttribute('role') && !b.closest('.mbox')); assert.equal(m.querySelectorAll('.mtags button').length, 8); assert.ok(open.length <= 12, `${open.length} stand open: ${open.map((b) => b.textContent).join()}`); assert.ok(m.querySelector('.mbox [data-action=to-path]')); assert.ok(m.querySelector('.mbox [data-action=lock]')); clean(p);
});
test('the Dimension tool places a window in a wall without changing either, and says so when a size has to give way', async () => {
  for (const taps of [[[20, 40], [40, 45]], [[40, 45], [20, 40]], [[20, 20], [40, 35]]]) {
    const p = await at(), wall = rect(p, 20, 20, 100, 60, { name: 'Wall' }), win = rect(p, 40, 35, 30, 20, { name: 'Window' }), is = (id) => { const n = p.nodes().find((q) => q.id === id); return [n.x, n.w, n.h]; }; p.app.setTool('dim'); p.tap(taps[0]); p.tap(taps[1]); assert.equal(p.$('#dpop').hidden, false);
    for (const v of ['30', '60']) { type(p, '#dp-val', v); assert.deepEqual(is(wall), [20, 100, 60], `${taps} ${v}`); assert.deepEqual(is(win).slice(1), [30, 20]); } assert.ok(is(win)[0] > 60); p.click('[data-act=dp-close]');
    p.S.sel = new Set([win]); p.app.setTool('select'); const x = is(win)[0]; p.drag([x + 9, 45], [x + 21, 45]); assert.ok(is(win)[0] > x + 5, 'it is dragged'); assert.deepEqual([is(wall).slice(1), is(win).slice(1)], [[100, 60], [30, 20]]); clean(p);
  }
  const p = await at(), wall = rect(p, 20, 20, 100, 60, { name: 'Wall' }), win = rect(p, 40, 35, 30, 20, { name: 'Window' }), con = (a, b) => p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'distance', refs: [a, b], axis: 'x', dim: { off: 5 } }], { quiet: true }); con(`${wall}:nw`, `${wall}:ne`); con(`${win}:ne`, `${wall}:ne`); p.app.setTool('dim'); p.tap([20, 30]); p.tap([40, 45]); type(p, '#dp-val', '24'); assert.match(p.text('#note'), /^Window is now 26 mm wide\./); clean(p);
});
test('a file that gives no size says how wide it came in, and takes the other reading in one step', async () => {
  const p = await at(), text = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 283.465 141.732"><rect width="283.465" height="141.732"/></svg>', f = { name: 'plate.svg', size: text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer }; p.fire(p.$('#cv'), 'drop', { dataTransfer: { files: [f], types: ['Files'] } }); await p.sleep(60);
  const wide = () => p.nodes()[0].children[0].w; near(wide(), 75, 0.01); assert.match(p.text('#note'), /gives no size\. At 96 units to the inch it is 75 mm wide/); p.click(p.button('Use 72 to the inch', '#note')); near(wide(), 100, 0.01); assert.equal(p.nodes().length, 1); p.app.undo(); near(wide(), 75, 0.01); p.app.undo(); assert.equal(p.nodes().length, 0); clean(p);
});
test('a new drawing starts in the unit chosen last, on a grid that suits it', async () => {
  const p = await at({ snap: true }), u = p.$('#units'); u.value = 'in'; p.fire(u, 'change'); assert.equal(p.$('#gsize').value, '0.25'); p.app.setTool('rect'); p.drag([3, 3], [102, 52]); near(p.nodes()[0].w, 4 * 25.4); p.app.runAction('new'); await p.sleep(100); assert.equal(p.S.doc.units, 'in'); near(p.S.doc.grid.size, 6.35); clean(p);
});
test('lines drawn end to end are joined with a key, and keypads have a minus where a number may need one', async () => {
  const p = await at(); p.app.setTool('line', true); for (const [a, b] of [[[20, 20], [60, 20]], [[60, 20], [60, 50]], [[60, 50], [20, 50]], [[20, 50], [20, 20]]]) p.drag(a, b); p.app.setTool('select'); p.app.runAction('select-all'); p.key('j', { code: 'KeyJ', ctrlKey: true }); assert.equal(p.nodes().length, 1); assert.equal(p.nodes()[0].closed, true); assert.deepEqual([...p.S.sel], [p.nodes()[0].id]); assert.match(p.text('#note'), /a closed outline/);
  for (const id of ['bx-x', 'bx-y', 'bx-ang', 'bx-turnby', 'bx-offby', 'gp-pos']) assert.equal(p.$('#' + id).getAttribute('inputmode'), 'text', `${id}: the iPhone's decimal keys have no minus`); clean(p);
});

test('with Shift a line goes level, upright or at 45 degrees and lands along that way: on a guide, a corner, a side or the grid', async () => {
  const p = await at({ snap: true }); p.app.change([{ op: 'set_grid', size: 10, snap: true }], { quiet: true }); const S = { shiftKey: true }, line = (a, b, o = S) => { p.app.setTool('line'); p.drag(a, b, o); const n = p.nodes().at(-1).anchors; p.key('Escape'); return n.map((q) => [q.x, q.y]); };
  assert.deepEqual(line([0, 0], [83.3, 1.1]), [[0, 0], [80, 0]]); assert.deepEqual(line([0, 0], [2, 47]), [[0, 0], [0, 50]]); assert.deepEqual(line([0, 0], [33.3, 31.1]), [[0, 0], [30, 30]]); assert.deepEqual(line([10, 50], [12.2, 50.3]), [[10, 50], [12.2, 50]], 'shorter than the grid: as short as it was drawn');
  rect(p, 103, 0, 40, 37); pick(p); assert.deepEqual(line([20, 20], [101.9, 20.6]), [[20, 20], [103, 20]], 'the side of a shape'); assert.deepEqual(line([20, 30], [101.8, 36.4]), [[20, 30], [103, 30]]); p.app.change([{ op: 'add_guide', page: p.S.page, axis: 'x', pos: 66.6 }], { quiet: true }); assert.deepEqual(line([20, 20], [65.9, 20.6]), [[20, 20], [66.6, 20]]); const [, z] = line([70, 0], [102.2, 32.4]); near(z[0], 103); near(z[1], 33, 1e-9, 'at 45 degrees too');
  const [, free] = line([0, 0], [83.3, 1.1], { shiftKey: true, altKey: true }); near(free[0], 83.3, 1e-9, 'Alt lets go of all but the way'); assert.equal(free[1], 0); p.app.setTool('pen'); p.tap([0, 60]); p.tap([43.3, 61], S); p.tap([41, 97.7], S); p.key('Enter'); assert.deepEqual(p.nodes().at(-1).anchors.map((q) => [q.x, q.y]), [[0, 60], [40, 60], [40, 100]]); clean(p);
});
test('with Shift a move keeps its way whatever lies beside it, and a picked shape is let go of only by a tap', async () => {
  const p = await at(), S = { shiftKey: true }, a = rect(p, 1.7, 3.3), b = rect(p, 60, 4.1, 20, 22), [x, y] = [() => p.nodes()[0].x, () => p.nodes()[0].y]; pick(p, a); p.press('down', [5, 10]); p.press('move', [20, 10.4], S); p.press('move', [35, 10.5], S); p.press('up', [35, 10.5], S); assert.equal(y(), 3.3); near(x(), 31.7, 1.6); p.app.undo();
  pick(p, a); p.drag([5, 10], [25, 10.5], S); assert.equal(y(), 3.3, 'Shift held before the press'); assert.ok(x() > 20); assert.deepEqual([...p.S.sel], [a]); const was = x(); p.tap([was + 3, 10], S); assert.equal(p.S.sel.size, 0); assert.equal(x(), was); p.tap([was + 3, 10], S); p.tap([65, 10], S); assert.deepEqual([...p.S.sel], [a, b]); p.tap([65, 10], S); assert.deepEqual([...p.S.sel], [a]); p.drag([65, 10], [65, 30], S); assert.equal(p.S.sel.size, 2, 'one that was not picked comes along'); assert.ok(p.nodes()[1].y > 15 && y() > 15); clean(p);
});
test('what is drawn inside a group is in it, a frame is not, and a group goes with its last layer', async () => {
  const p = await at(), P = p.S.page, [a, b] = [rect(p, 0, 0), rect(p, 40, 0)], g = p.app.change([{ op: 'group_nodes', page: P, ids: [a, b] }], { quiet: true }).steps[0].op.id, now = () => p.nodes().find((n) => n.id === g); p.S.scope = g; pick(p); p.app.setTool('rect'); p.drag([80, 0], [100, 20]); assert.equal(now().children.length, 3); assert.equal(p.nodes().length, 1); assert.equal(p.S.scope, g); p.tap([150, 90]); p.tap([85, 10]); assert.equal([...p.S.sel][0], now().children[2].id, 'and the first tap picks it');
  p.app.setTool('frame'); p.drag([0, 40], [60, 80]); assert.deepEqual([...p.nodes()].map((n) => n.type), ['group', 'frame']); assert.equal(p.S.scope, null); pick(p, ...now().children.map((n) => n.id)); p.app.runAction('delete'); assert.deepEqual([...p.nodes()].map((n) => n.type), ['frame']); p.app.undo(); assert.equal(now().children.length, 3); p.app.change([{ op: 'remove_nodes', page: P, ids: [a] }], { quiet: true }); assert.equal(now().children.length, 2); clean(p);
});
test('a group with dimensions in it grows with them when both ways grow alike; else there is a way on', async () => {
  const p = await at(), P = p.S.page, a = rect(p, 0, 0, 40, 30), h = add(p, { kind: 'ellipse', x: 10, y: 10, w: 10, h: 10 }); p.app.change([{ op: 'add_constraint', page: P, type: 'distance', refs: [`${a}:nw`, `${a}:ne`], axis: 'x' }, { op: 'add_constraint', page: P, type: 'radius', refs: [h] }], { quiet: true }); const dims = () => [...p.page().constraints].map((c) => [Math.round(c.value * 1e6) / 1e6, c.driving !== false]), g = p.app.change([{ op: 'group_nodes', page: P, ids: [a, h] }], { quiet: true }).steps[0].op.id, kid = () => p.nodes()[0].children[0];
  pick(p, g); p.drag([40, 30], [80, 60], { shiftKey: true }); near(kid().w, 80); near(kid().h, 60); assert.deepEqual(dims(), [[80, true], [10, true]]); p.app.undo(); pick(p, g); p.app.runAction('size'); type(p, '#bx-w', '80'); assert.match(p.text('#note'), /The 40 mm distance on Rectangle 1 cannot hold at this size/); near(kid().w, 40); p.click(p.button('Make them reference only', '#note')); near(kid().w, 80); near(kid().h, 30); assert.deepEqual(dims(), [[80, false]], 'it shows what is so now, and the oval has no radius'); clean(p);
});
test('Cut says what Paste will not bring back', async () => {
  const p = await at(), a = rect(p, 0, 0, 40, 30), b = rect(p, 60, 0); p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'distance', refs: [`${a}:ne`, `${b}:nw`], axis: 'x' }], { quiet: true }); pick(p, a); p.app.runAction('cut'); assert.match(p.text('#note'), /Paste puts Rectangle 1 back, without that dimension\./); p.app.runAction('paste'); assert.equal(p.nodes().length, 2); assert.ok(!p.page().constraints); pick(p, p.nodes()[0].id); p.app.runAction('cut'); assert.match(p.text('#note'), /^Cut\. Paste puts it back, here or on another page\./); clean(p);
});
test('while one layer is shown by itself, the rows of the others are faint', async () => {
  const p = await at(), [a, b] = [rect(p, 10), rect(p, 40)], row = (id) => p.$(`#ltree [data-id="${id}"]`).classList.contains('away'); if (p.$('#layers').hidden) p.click('#layersb'); assert.equal(row(b), false); p.click(p.$(`#ltree [data-id="${a}"] [data-l="solo"]`)); assert.deepEqual([row(a), row(b)], [false, true]); p.click('#scope button'); assert.deepEqual([row(a), row(b)], [false, false]); clean(p);
});
