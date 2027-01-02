// What the page does with pointers, keys, the clipboard, the store and a second window, without a browser (see page.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, makeStores, kept, shelf } from './page.mjs';
import { CLIP_TYPE } from '../src/clipboard.js';

const TOUCH = { pointerType: 'touch' }, near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);
/** A page with a plain view: 4 px to a millimetre, and the grid's snap off unless asked. */
async function at(o = {}) { const p = await openPage(o); p.S.cam = { x: 0, y: 0, z: 4 }; if (!o.snap) p.app.change([{ op: 'set_grid', snap: false }], { quiet: true }); return p; }
const rect = (p, x = 20, y = 30, w = 40, h = 30, more = {}) => p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'rect', x, y, w, h, fill: { color: '#c9ced4', opacity: 1 }, ...more }], { quiet: true }).steps[0].op.id;
const pick = (p, ...ids) => { p.S.sel = new Set(ids); };
const clean = (p) => { assert.deepEqual(p.errors.map((e) => e.stack), []); p.close(); };
const clipboard = () => { const d = {}; return { d, setData: (t, v) => { d[t] = v; }, getData: (t) => d[t] || '', files: [] }; };

test('a drawing is saved as it changes, and comes back', async () => {
  const stores = makeStores(), p = await at({ stores }); assert.equal(p.text('#pstate'), 'Draft'); p.app.setTool('rect'); p.drag([20, 30], [60, 60]); assert.equal(p.nodes().length, 1); assert.equal(p.S.tool, 'select');
  await p.sleep(600); assert.equal(kept(stores).pages[0].nodes.length, 1); clean(p);
  const q = await openPage({ stores }); assert.equal(q.nodes().length, 1); assert.equal(q.S.cam.z, 4, 'the view comes back too'); clean(q);
});
test('closing the page saves what is not saved yet', async () => {
  const stores = makeStores(), p = await at({ stores }); rect(p); p.tell('pagehide'); await p.sleep(60); assert.equal(kept(stores).pages[0].nodes.length, 1); clean(p);
});

test('a store that cannot be read is never saved over; the drawing opens when it can be read again', async () => {
  const stores = makeStores(), p = await at({ stores }); rect(p); await p.sleep(600); const was = stores.disk.get('project').text; clean(p);
  stores.ctl.deny = true; const q = await openPage({ stores }); assert.equal(q.text('#pstate'), 'Not saved'); assert.equal(q.nodes().length, 0); rect(q, 100); rect(q, 160); await q.sleep(700);
  assert.match(q.text('#dlg'), /could not be read/); stores.ctl.deny = false; await q.sleep(600); q.app.change([{ op: 'rename_drawing', name: 'Meanwhile' }]); await q.sleep(600); assert.equal(stores.disk.get('project').text, was, 'the old drawing is untouched');
  await q.ask('Try again'); await q.sleep(200); assert.equal(q.nodes().length, 1); assert.deepEqual(shelf(stores), ['Meanwhile']); assert.equal(q.text('#pstate'), 'Draft'); assert.match(q.text('#note'), /Recent drawings/);
  rect(q, 200); await q.sleep(600); assert.equal(kept(stores).pages[0].nodes.length, 2, 'and it is saved again'); clean(q);
});
test('a drawing that cannot be opened goes to Recent drawings whole', async () => {
  const stores = makeStores(); stores.disk.set('project', { text: '{"format":"alloy-draft","broken', at: 1 }); const p = await openPage({ stores });
  assert.match(p.text('#note'), /could not be opened/); assert.ok(p.button('Save it as a file')); assert.equal(stores.disk.get('shelf').length, 1); assert.equal(stores.disk.get('shelf' + stores.disk.get('shelf')[0].id), '{"format":"alloy-draft","broken');
  rect(p); await p.sleep(600); assert.equal(kept(stores).pages[0].nodes.length, 1); clean(p);
});
test('a failed save is said, stays on the screen, and ends when saving works again', async () => {
  const stores = makeStores(), p = await at({ stores }); stores.ctl.quota = true; rect(p); await p.sleep(600);
  assert.equal(p.text('#pstate'), 'Not saved'); assert.match(p.text('#note'), /no room/); assert.ok(p.button('Save a copy', '#note')); p.click('#pn'); assert.equal(p.$('#f-warn').hidden, false); assert.match(p.text('#f-warn-t'), /no room/);
  stores.ctl.quota = false; rect(p, 90); await p.sleep(600); assert.equal(p.text('#pstate'), 'Draft'); assert.equal(p.$('#f-warn').hidden, true); assert.equal(kept(stores).pages[0].nodes.length, 2); clean(p);
});

test('two windows: neither saves over the other, and the drawing that gives way is kept', async () => {
  const stores = makeStores(), a = await at({ stores }); rect(a); await a.sleep(600); const b = await openPage({ stores }); assert.equal(b.nodes().length, 1);
  // with nothing unsaved in the other window, the newer drawing is simply shown there
  rect(a, 90); await a.sleep(700); assert.equal(b.nodes().length, 2); assert.equal(b.$('#dlg').open, false);
  // both changed at once: the one that saves second is asked
  rect(a, 120); rect(b, 150); b.app.change([{ op: 'rename_drawing', name: 'From B' }]); await a.sleep(900); const [won, asked] = b.$('#dlg').open ? [a, b] : [b, a]; assert.equal(asked.$('#dlg').open, true); assert.equal(won.$('#dlg').open, false);
  assert.match(asked.text('#dlg'), /changed in another window/); assert.equal(asked.text('#pstate'), 'Not saved'); const before = stores.disk.get('project').text; rect(asked, 180); await a.sleep(600); assert.equal(stores.disk.get('project').text, before);
  const other = won.app.toFile(); await asked.ask('Keep this one'); await a.sleep(300); assert.equal(stores.disk.get('shelf' + stores.disk.get('shelf')[0].id), other); assert.equal(kept(stores).pages[0].nodes.length, 4); assert.equal(asked.text('#pstate'), 'Draft');
  clean(a); clean(b);
});
test('two windows: the newer one is shown and this one goes to Recent drawings', async () => {
  const stores = makeStores(), a = await at({ stores }); rect(a); await a.sleep(600); const b = await openPage({ stores }); b.doc.hidden = true; rect(a, 90); await a.sleep(600); rect(b, 150); b.app.change([{ op: 'rename_drawing', name: 'From B' }]); await a.sleep(600);
  assert.equal(b.$('#dlg').open, false, 'a window nobody looks at asks nothing'); assert.equal(kept(stores).pages[0].nodes.length, 2); b.doc.hidden = false; b.tell('focus'); await a.sleep(50); await b.ask('Show the newer one'); await a.sleep(200);
  assert.deepEqual([...b.nodes()].map((n) => n.x), [20, 90]); assert.deepEqual(shelf(stores), ['From B']); clean(a); clean(b);
});

test('New, Open and the example put the old drawing in Recent drawings, from where it opens again', async () => {
  const stores = makeStores(), p = await at({ stores }); rect(p); p.app.change([{ op: 'rename_drawing', name: 'First' }]); p.click('#pn'); p.click(p.button('New', '#files')); await p.sleep(100);
  assert.equal(p.nodes().length, 0); assert.deepEqual(shelf(stores), ['First']); assert.match(p.text('#note'), /Recent drawings/); assert.equal(p.$('#start').hidden, false, 'an empty drawing offers a start');
  p.click(p.button('Try an example')); await p.sleep(100); assert.equal(p.text('#dname'), 'Mounting plate'); assert.ok(p.nodes().length > 4); assert.deepEqual(shelf(stores), ['First'], 'an empty drawing is not worth keeping');
  p.click('#pn'); await p.sleep(60); assert.equal(p.$('#f-recent').hidden, false); p.click(p.$('#f-list .open')); await p.sleep(150); assert.equal(p.text('#dname'), 'First'); assert.equal(p.nodes().length, 1); assert.deepEqual(shelf(stores).sort(), ['First', 'Mounting plate']);
  p.app.undo(); assert.equal(p.text('#dname'), 'Mounting plate', 'and it is one step back');
  p.click('#pn'); await p.sleep(60); p.click(p.$('#f-list .ib')); assert.match(p.text('#dlg'), /cannot be taken back/); await p.ask('Cancel'); assert.equal(shelf(stores).length, 2); p.click(p.$('#f-list .ib')); await p.ask('Remove'); await p.sleep(60); assert.equal(shelf(stores).length, 1); clean(p);
});
test('with no room in Recent drawings nothing is replaced unasked', async () => {
  const stores = makeStores(), p = await at({ stores }); rect(p); await p.sleep(600); stores.ctl.quota = (k) => k.startsWith('shelf'); p.key('n', { altKey: true, ctrlKey: true, code: 'KeyN' }); if (!p.$('#dlg').open) { p.click('#pn'); p.click(p.button('New', '#files')); } await p.sleep(100);
  assert.match(p.text('#dlg'), /no room to keep this drawing/); await p.ask('Cancel'); assert.equal(p.nodes().length, 1); p.click(p.button('New', '#files')); await p.sleep(100); await p.ask('Replace it'); await p.sleep(50); assert.equal(p.nodes().length, 0); clean(p);
});

test('a second finger turns whatever a finger began into a zoom', async () => {
  const p = await at({ coarse: true, w: 390, h: 844 }), id = rect(p); const two = (tool, a = [30, 40]) => { p.app.setTool(tool); const before = p.app.toFile(), sel = [...p.S.sel], pen = JSON.stringify(p.S.pen); p.press('down', a, { ...TOUCH, pointerId: 1 }); p.press('down', [60, 80], { ...TOUCH, pointerId: 2 }); const z = p.S.cam.z; p.press('move', [70, 95], { ...TOUCH, pointerId: 2 }); p.press('up', a, { ...TOUCH, pointerId: 1 }); p.press('up', [70, 95], { ...TOUCH, pointerId: 2 }); assert.notEqual(p.S.cam.z, z, `${tool} zooms`); assert.equal(p.app.toFile(), before, `${tool} changes nothing`); assert.deepEqual([...p.S.sel], sel); assert.equal(JSON.stringify(p.S.pen), pen); p.S.cam = { x: 0, y: 0, z: 4 }; };
  for (const t of ['select', 'rect', 'frame', 'ellipse', 'line', 'pencil', 'text', 'trim', 'dim', 'pen']) two(t);
  p.app.setTool('pen'); p.tap([10, 10], TOUCH); p.tap([20, 10], TOUCH); p.tap([20, 20], TOUCH); two('pen', [10, 10]); assert.equal(p.S.pen.anchors.length, 3, 'a finger on the first point closes the path only when it lifts'); p.tap([10, 10], TOUCH); assert.equal(p.S.pen, null); assert.equal(p.nodes().length, 2); assert.equal(p.nodes()[1].closed, true); assert.ok(id); clean(p);
});
test('two fingers tapping undo, three redo', async () => {
  const p = await at({ coarse: true }); rect(p); const t = (ids) => { for (const i of ids) p.press('down', [30 + i * 9, 40], { ...TOUCH, pointerId: i }); for (const i of ids) p.press('up', [30 + i * 9, 40], { ...TOUCH, pointerId: i }); };
  t([1, 2]); assert.equal(p.nodes().length, 0); t([1, 2, 3]); assert.equal(p.nodes().length, 1); clean(p);
});
test('with a pen, a hand on the screen does nothing and fingers only move the page', async () => {
  const p = await at({ coarse: true }); p.app.setTool('pencil'); const PEN = { pointerType: 'pen', pointerId: 9 }; p.press('down', [90, 90], { ...TOUCH, pointerId: 1 }); p.press('down', [10, 10], PEN); p.press('down', [95, 95], { ...TOUCH, pointerId: 2 }); for (let i = 1; i < 12; i++) { p.press('move', [10 + i * 2, 10 + (i % 3)], PEN); p.press('move', [95, 95 + i], { ...TOUCH, pointerId: 2 }); } p.press('up', [34, 12], PEN); p.press('up', [95, 106], { ...TOUCH, pointerId: 2 }); p.press('up', [90, 90], { ...TOUCH, pointerId: 1 });
  assert.equal(p.nodes().length, 1); assert.deepEqual([p.S.cam.x, p.S.cam.y, p.S.cam.z], [0, 0, 4]); p.app.setTool('pencil'); p.drag([50, 50], [60, 60], TOUCH); assert.equal(p.nodes().length, 1); near(p.S.cam.x, -10); clean(p);
});

test('resizing with Shift keeps the proportions on a grid, and a flat box keeps its height', async () => {
  const p = await at({ snap: true }); p.app.change([{ op: 'set_grid', size: 5, snap: true }], { quiet: true }); const id = rect(p, 20, 20, 40, 20); pick(p, id); p.drag([60, 40], [83, 47], { shiftKey: true }); let n = p.nodes()[0]; near(n.w / n.h, 2); near(n.w % 5, 0);
  const l = p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'path', anchors: [{ x: 20, y: 80 }, { x: 60, y: 80 }], closed: false, stroke: { color: '#000000', width: 1 } }], { quiet: true }).steps[0].op.id; pick(p, l); p.drag([60, 80], [80, 83]); n = p.nodes()[1]; near(n.anchors[1].x, 80); near(n.anchors[1].y, 80); near(n.anchors[0].y, 80); clean(p);
});
test('a layer dropped on a frame goes into it, and one dragged off leaves it', async () => {
  const p = await at(), f = p.app.change([{ op: 'add_frame', page: p.S.page, x: 100, y: 20, w: 80, h: 80 }], { quiet: true }).steps[0].op.id, id = rect(p, 20, 30, 20, 20); p.press('down', [30, 40]); p.press('move', [90, 50]); p.press('move', [140, 60]); assert.equal(p.S.drag.into, f, 'the frame it would go into is shown'); p.press('up', [140, 60]);
  assert.equal(p.nodes().length, 1); assert.equal(p.nodes()[0].children[0].id, id); near(p.nodes()[0].children[0].x, 130); assert.deepEqual([...p.S.sel], [id]);
  p.drag([140, 60], [40, 60]); assert.equal(p.nodes().length, 2); near(p.nodes()[1].x, 30); p.app.undo(); assert.equal(p.nodes().length, 1, 'the move and the new place are one step'); clean(p);
});
test('Esc and Ctrl+Z in the middle of a drag put everything back', async () => {
  const p = await at(), id = rect(p), was = p.app.toFile(); for (const k of [{ key: 'Escape' }, { key: 'z', ctrlKey: true }]) { p.press('down', [30, 40]); p.press('move', [70, 80]); p.key(k.key, k); p.press('move', [75, 85]); p.press('up', [75, 85]); assert.equal(p.app.toFile(), was); assert.equal(p.S.drag, null); } assert.ok(id); clean(p);
});
test('Ctrl+Z takes back the last point of a path that is being drawn', async () => {
  const p = await at(); rect(p); p.app.setTool('pen'); for (const q of [[80, 10], [90, 10], [90, 20]]) p.tap(q); p.key('z', { ctrlKey: true }); assert.equal(p.S.pen.anchors.length, 2); assert.equal(p.nodes().length, 1); p.key('Enter'); assert.equal(p.nodes().length, 2); assert.equal(p.nodes()[1].anchors.length, 2); clean(p);
});

test('copy, cut and paste: beside itself, on another page, in another window, and as SVG elsewhere', async () => {
  const stores = makeStores(), p = await at({ stores }), a = rect(p, 20, 30, 20, 20), b = rect(p, 60, 30, 20, 20); p.app.change([{ op: 'add_constraint', page: p.S.page, type: 'distance', refs: [`${a}:ne`, `${b}:nw`], axis: 'x' }], { quiet: true }); pick(p, a, b); const cd = clipboard(); p.key('c', { ctrlKey: true }); let e = p.fire(p.doc.body, 'copy', { clipboardData: cd });
  assert.ok(e.defaultPrevented); assert.match(cd.d['text/plain'], /<svg[\s\S]*<rect/); assert.ok(cd.d[CLIP_TYPE]); const step = p.S.doc.grid.size;
  p.key('v', { ctrlKey: true }); p.fire(p.doc.body, 'paste', { clipboardData: cd }); await p.sleep(200); assert.equal(p.nodes().length, 4, 'once, not twice'); near(p.nodes()[2].x, 20 + step); assert.equal(p.page().constraints.length, 2, 'the dimension between them comes along'); p.fire(p.doc.body, 'paste', { clipboardData: cd }); near(p.nodes()[4].x, 20 + 2 * step);
  pick(p, a); e = p.fire(p.doc.body, 'cut', { clipboardData: cd }); assert.equal(p.nodes().length, 5); p.app.runAction('page-add'); p.S.cam = { x: 0, y: 0, z: 4 }; p.fire(p.doc.body, 'paste', { clipboardData: cd }); assert.equal(p.nodes().length, 1); near(p.nodes()[0].x, 20); await p.sleep(600);
  clean(p); const other = makeStores(); other.ls.set('alloy.draft.clip', stores.ls.get('alloy.draft.clip')); const q = await at({ stores: other }); assert.ok(q.app.runAction('paste')); assert.equal(q.nodes().length, 1, 'from the menu, in another window');
  q.fire(q.doc.body, 'paste', { clipboardData: { getData: (t) => (t === 'text/plain' ? '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' : '') } }); await q.sleep(20); assert.equal(q.nodes().length, 2); q.fire(q.doc.body, 'paste', { clipboardData: { getData: () => 'hello' } }); assert.match(q.text('#note'), /nothing to paste/); clean(q);
});
test('a browser that sends no clipboard events still copies and pastes; a locked layer is not cut', async () => {
  const p = await at(), a = rect(p); pick(p, a); p.key('c', { ctrlKey: true }); await p.sleep(200); p.key('v', { ctrlKey: true }); await p.sleep(200); assert.equal(p.nodes().length, 2); p.app.change([{ op: 'lock_nodes', page: p.S.page, ids: [a] }]); pick(p, a); p.fire(p.doc.body, 'cut', { clipboardData: clipboard() }); assert.equal(p.nodes().length, 2); assert.match(p.text('#note'), /locked/); clean(p);
});

test('keys: a button with the keyboard on it has Enter and Space, a question has every key, and a click gives the keyboard back', async () => {
  const p = await at(), id = rect(p); pick(p, id); p.$('#set').focus(); assert.equal(p.key(' ').defaultPrevented, false); assert.equal(p.S.space, false); assert.equal(p.key('Enter').defaultPrevented, false); p.doc.activeElement.blur(); p.key(' '); assert.equal(p.S.space, true); p.up(' ');
  p.click('#pn'); p.click(p.button('New', '#files')); await p.sleep(60); p.app.undo(); pick(p, p.nodes()[0].id); p.app.runAction('page-rename'); assert.equal(p.$('#dlg').open, true); p.$('#dlg-a button').focus(); p.key('Delete'); assert.equal(p.nodes().length, 1); p.$('#dlg-i').value = 'Front'; await p.ask('Rename'); await p.sleep(20); assert.equal(p.page().name, 'Front');
  const b = p.$('#tbar [data-tool=rect]'); b.focus(); p.click(b); assert.equal(p.doc.activeElement, p.doc.body); b.focus(); p.click(b, 0); assert.equal(p.doc.activeElement, b, 'pressed from the keyboard, it keeps it'); clean(p);
});
test('keys: menus go with the arrows, and Esc gives the keyboard back', async () => {
  const p = await at(); p.$('#zoomv').focus(); p.click('#zoomv', 0); const all = p.$('#zmenu').querySelectorAll('button'); assert.equal(p.doc.activeElement, all[0]); p.key('ArrowDown'); assert.equal(p.doc.activeElement, all[1]); p.key('End'); assert.equal(p.doc.activeElement, all.at(-1)); p.key('ArrowDown'); assert.equal(p.doc.activeElement, all[0]); p.key('Escape'); assert.equal(p.$('#zmenu'), null); assert.equal(p.doc.activeElement, p.$('#zoomv')); clean(p);
});
test('turn, mirror and the pages have keys and menus', async () => {
  const p = await at(), id = rect(p, 20, 30, 40, 20); pick(p, id); assert.ok(p.app.runAction('turn-right')); let n = p.nodes()[0]; near(n.w, 20); near(n.h, 40); near(n.x + n.w / 2, 40); assert.ok(p.app.runAction('mirror-x')); p.tap([40, 40]); p.app.runAction('size'); if (p.$('#boxcard').hidden) { p.key('Enter'); }
  p.click('#pageb'); assert.match(p.text('#pmenu'), /Add a page/); assert.doesNotMatch(p.text('#pmenu'), /Delete this page/, 'the only page stays'); p.click(p.$('#pmenu [data-action=page-add]')); assert.equal(p.S.doc.pages.length, 2); assert.equal(p.$('#pmenu'), null); p.app.runAction('page-delete'); await p.sleep(10); assert.equal(p.S.doc.pages.length, 1, 'an empty page goes without a question'); rect(p, 90); p.app.runAction('page-add'); p.S.page = p.S.doc.pages[0].id; p.app.runAction('page-delete'); assert.match(p.text('#dlg'), /2 layers/); await p.ask('Delete'); assert.equal(p.S.doc.pages.length, 1); assert.equal(p.nodes().length, 0); clean(p);
});
test('Ctrl+S says the drawing is kept and offers a file', async () => {
  const p = await at(); rect(p); assert.ok(p.key('s', { ctrlKey: true }).defaultPrevented); await p.sleep(80); assert.match(p.text('#note'), /Saved on this device/); assert.ok(p.button('Save a copy', '#note')); assert.equal(kept(p.stores).pages[0].nodes.length, 1); clean(p);
});

test('what was left out of a file stays on the screen until it is closed', async () => {
  const p = await at(); p.fire(p.doc.body, 'paste', { clipboardData: { getData: (t) => (t === 'text/plain' ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="4" height="4"/><image href="x.png" width="5" height="5"/></svg>' : '') } }); await p.sleep(20);
  assert.match(p.text('#note'), /Left out or changed/); assert.ok(p.button('Undo', '#note')); await p.sleep(5300); assert.equal(p.$('#note').hidden, false); p.click(p.$('#note [aria-label="Close this note"]')); assert.equal(p.$('#note').hidden, true); clean(p);
});
test('every button, tool, menu and card opens without a fault', async () => {
  for (const o of [{}, { w: 375, h: 667, coarse: true }, { w: 844, h: 390, coarse: true }]) {
    const p = await at(o), id = rect(p), ids = [id, rect(p, 90)]; const line = p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'path', anchors: [{ x: 10, y: 100 }, { x: 60, y: 100 }], closed: false, stroke: { color: '#000000', width: 1 } }]).steps[0].op.id, t = p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'text', x: 10, y: 120, w: 20, h: 5, text: 'Hello', size: 4, fill: { color: '#1e2328', opacity: 1 } }]).steps[0].op.id, f = p.app.change([{ op: 'add_frame', page: p.S.page, x: 200, y: 0, w: 50, h: 50, grids: [] }]).steps[0].op.id;
    for (const b of p.doc.querySelectorAll('[data-act]')) { if (/^(x-|f-open|f-save|f-update|f-install|ask-go|ai-test)/.test(b.dataset.act)) continue; p.click(b); if (p.$('#dlg').open) p.$('#dlg').close(); await p.sleep(2); } for (const b of p.doc.querySelectorAll('[data-tool]')) p.click(b); p.app.setTool('select');
    await p.sleep(20); while (!p.S.doc.pages[0].nodes.length && p.app.H.canUndo()) p.app.undo(); while (p.app.H.canUndo() && p.S.doc.pages.flatMap((q) => q.nodes).length < 5) p.app.undo();
    for (const sel of [[id], ids, [line], [t], [f], []]) { pick(p, ...sel.filter((x) => p.nodes().some((n) => n.id === x))); p.fire(p.$('#cv'), 'contextmenu', p.spot([30, 40])); assert.ok(p.$('#cmenu')); p.key('Escape'); p.app.runAction('size'); await p.sleep(5); }
    p.app.runAction('keys'); assert.equal(p.$('#keys').hidden, false); p.key('Escape'); p.app.zoomFit(); await p.sleep(10); clean(p);
  }
});
test('a page of 3,000 layers stays quick to hover, drag and change', async () => {
  const p = await at(), fill = { color: '#c9ced4', opacity: 1 }, nodes = Array.from({ length: 3000 }, (_, i) => ({ kind: 'path', closed: true, fill, anchors: Array.from({ length: 8 }, (_, k) => ({ x: 10 + (i % 60) * 4 + Math.cos(k * Math.PI / 4), y: 10 + Math.floor(i / 60) * 3 + Math.sin(k * Math.PI / 4) })) })), g = p.app.change([{ op: 'import_nodes', page: p.S.page, nodes, name: 'Many' }], { quiet: true }).steps[0].op.id; p.app.change([{ op: 'ungroup', page: p.S.page, id: g }], { quiet: true });
  assert.equal(p.nodes().length, 3000); assert.ok(p.$('#ltree').childElementCount <= 300, 'the panel makes rows as they are scrolled to'); await p.sleep(50); const t = performance.now(); for (let i = 0; i < 20; i++) p.press('move', [14 + i, 13 + i]); p.drag([14, 13], [40, 32]); p.app.runAction('select-all'); p.drag([54, 13], [60, 20]); assert.ok(performance.now() - t < 2500, `${Math.round(performance.now() - t)} ms`); clean(p);
});

test('near-black ink can be read on the dark canvas, and stays as it is in the file', async () => {
  const p = await at(); p.doc.body.classList.remove('light'); p.click('#theme'); p.click('#theme'); const ink = { color: '#1e2328', opacity: 1 }, t = (text, x, parent) => ({ op: 'add_shape', page: p.S.page, kind: 'text', x, y: 10, w: 20, h: 5, text, size: 4, fill: ink, parent }), said = async (w) => { p.$('#cv').getContext('2d').said.length = 0; p.app.zoomFit(); await p.sleep(20); return p.$('#cv').getContext('2d').said.findLast((q) => q[0] === w)[1]; };
  const f = p.app.change([{ op: 'add_frame', page: p.S.page, x: 100, y: 0, w: 60, h: 40 }]).steps[0].op.id; p.app.change([{ op: 'set_style', page: p.S.page, id: f, ids: [f], fill: { color: '#ffffff', opacity: 1 } }, t('Bare', 0), t('Paper', 110, f)]); assert.equal(await said('Bare'), 'rgba(230,234,238,1)'); assert.equal(await said('Paper'), 'rgba(30,35,40,1)', 'on white it stays dark'); assert.equal(p.nodes()[1].fill.color, '#1e2328'); p.click('#theme'); assert.equal(await said('Bare'), 'rgba(30,35,40,1)'); clean(p);
});
test('on a phone one sheet is open at a time; an expression says its unit when it is not the drawing\'s', async () => {
  const p = await at({ w: 390, h: 844, coarse: true }), id = rect(p), open = () => ['#sheet', '#files', '#boxcard', '#layers', '#params'].filter((q) => !p.$(q).hidden); for (const [go, q] of [[() => p.click('#pn'), '#files'], [() => p.click('#set'), '#sheet'], [() => p.click('#layersb'), '#layers'], [() => { pick(p, id); p.app.runAction('size'); }, '#boxcard'], [() => p.click('#paramsb'), '#params']]) { go(); assert.deepEqual(open(), [q]); } assert.ok(!p.$('#boxcard').style.left, 'a sheet has its place from the style rules');
  p.$('#pn-new').value = 'w'; p.$('#pe-new').value = '40'; p.click(p.$('#params [data-act=p-add]')); assert.equal(p.$('#p-unit').hidden, true); p.app.change([{ op: 'set_units', units: 'in' }]); assert.equal(p.$('#p-unit').hidden, false); assert.match(p.text('#p-unit'), /millimetres/); clean(p);
});
test('an empty drawing offers a start until a tool is picked or something is there', async () => {
  const p = await openPage(); assert.equal(p.$('#start').hidden, false); p.key('r', { code: 'KeyR' }); assert.equal(p.$('#start').hidden, true); p.key('Escape'); assert.equal(p.$('#start').hidden, true, 'it does not come back by itself'); assert.equal(p.$('#undo').disabled, true); clean(p); const stores = makeStores(), a = await openPage({ stores }); rect(a); await a.sleep(600); clean(a); const b = await openPage({ stores }); assert.equal(b.$('#start').hidden, true); clean(b);
});

test('press and hold opens the menu, and lifting the finger presses nothing in it', async () => {
  const p = await at({ coarse: true, w: 390, h: 844 }), id = rect(p), was = p.app.toFile(); p.press('down', [30, 40], TOUCH); await p.sleep(600); assert.ok(p.$('#cmenu'), 'the menu is there while the finger is still down'); assert.deepEqual([...p.S.sel], [id]);
  const under = p.$('#cmenu [data-action=duplicate]'), head = p.$('#cmenu .fold'); p.press('up', [30, 40], TOUCH); p.click(under); p.click(head); assert.ok(p.$('#cmenu'), 'it stays'); assert.equal(p.app.toFile(), was, 'the click that follows the finger is not a press'); assert.equal(head.getAttribute('aria-expanded'), 'false');
  p.fire(under, 'pointerdown', TOUCH); p.fire(under, 'pointerup', TOUCH); p.click(under); assert.equal(p.$('#cmenu'), null); assert.equal(p.nodes().length, 2, 'a press of its own works'); clean(p);
});
test('the menu of a layer keeps its sets folded, one open at a time, and the arrows pass over what is folded', async () => {
  const p = await at(), id = rect(p); pick(p, id); p.fire(p.$('#cv'), 'contextmenu', p.spot([30, 40])); const m = p.$('#cmenu'), heads = m.querySelectorAll('.fold'), names = heads.map((q) => q.textContent); assert.ok(names.includes('Turn') && names.includes('Arrange'), names.join()); assert.ok(m.querySelectorAll('.mbox').every((q) => q.hidden));
  assert.equal(p.doc.activeElement, m, 'opened with the mouse, no item is marked yet'); p.click(heads[0]); assert.equal(m.querySelectorAll('.mbox')[0].hidden, false); p.click(heads[1]); assert.deepEqual(m.querySelectorAll('.mbox').map((q) => q.hidden).slice(0, 2), [true, false]); p.click(heads[1]);
  heads[0].focus(); p.key('ArrowDown'); assert.equal(p.doc.activeElement, heads[1]); heads[0].focus(); p.key('ArrowRight'); assert.equal(heads[0].getAttribute('aria-expanded'), 'true'); p.key('ArrowDown'); assert.equal(p.doc.activeElement.dataset.action, 'turn-left'); p.click(p.doc.activeElement); assert.equal(p.nodes()[0].w, 30); clean(p);
});
test('a card opened by touch leaves the keyboard down; with a mouse its first number is ready to type over', async () => {
  for (const [o, want] of [[{ coarse: true, w: 390, h: 844 }, null], [{}, '#bx-w']]) { const p = await at(o), id = rect(p); pick(p, id); p.app.runAction('size'); assert.equal(p.$('#boxcard').hidden, false); assert.equal(p.doc.activeElement, want ? p.$(want) : p.doc.body); p.click('#paramsb'); assert.equal(p.doc.activeElement, want ? p.$('#pn-new') : p.doc.body); clean(p); }
});
test('cards at the right take turns, and what is picked comes out from under the one that opens', async () => {
  const p = await at(), id = rect(p, 220, 60, 30, 30); pick(p, id); const x = () => p.spot([p.nodes()[0].x + 30, 0]).clientX; const before = x(); p.click('#paramsb'); assert.equal(p.$('#params').hidden, false); assert.ok(x() < before, 'the first card brings it out'); p.app.runAction('size'); assert.equal(p.$('#params').hidden, true); assert.equal(p.$('#boxcard').hidden, false);
  assert.ok(before > 1280 - 24 - 48 - 320 && x() <= 1280 - 24 - 48 - 320 - 8, `${before} to ${x()}`); assert.equal(p.S.cam.z, 4, 'moved, not zoomed'); p.click('#set'); assert.equal(p.$('#boxcard').hidden, true); assert.equal(p.$('#sheet').hidden, false); clean(p);
});
test('on a phone an open card stands in place of the tools, and the tools there is no room for are behind More', async () => {
  const p = await at({ coarse: true, w: 390, h: 844 }); rect(p); assert.ok(!p.doc.body.classList.contains('sheet')); p.click('#set'); assert.ok(p.doc.body.classList.contains('sheet')); p.click('#set'); assert.ok(!p.doc.body.classList.contains('sheet')); p.click('#pn'); assert.ok(p.doc.body.classList.contains('sheet')); p.click('#pn'); assert.ok(!p.doc.body.classList.contains('sheet'));
  p.click('#toolsb'); const items = p.$('#tmenu').querySelectorAll('button'); assert.deepEqual(items.map((b) => b.textContent), ['Ellipse', 'Pencil', 'Trim', 'Dimension', 'Hand']); p.click(items[3]); assert.equal(p.$('#tmenu'), null); assert.equal(p.S.tool, 'dim'); assert.equal(p.text('#toolsb'), 'Dimension', 'it shows the tool it stands for'); assert.ok(p.$('#toolsb').classList.contains('on')); p.app.setTool('select'); assert.equal(p.text('#toolsb'), 'More'); clean(p);
  const d = await at(); rect(d); d.click('#set'); assert.ok(!d.doc.body.classList.contains('sheet'), 'a wide screen keeps its bars'); clean(d);
});
test('the choices beside the selection are icons with names, and a finger held on one reads it', async () => {
  const p = await at({ coarse: true, w: 390, h: 844 }), id = rect(p); pick(p, id); p.app.setTool('select'); const row = p.$('#selrow').querySelectorAll('button'); assert.ok(row.length >= 5); for (const b of row) { assert.equal(b.textContent, ''); assert.ok(b.getAttribute('aria-label') && b.title); } assert.equal(row.at(-1).dataset.action, 'more'); assert.ok(!row.at(-1).closest('.strip'), 'More choices is never scrolled out of view');
  const b = p.$('#selrow [data-action=duplicate]'); p.fire(b, 'pointerdown', TOUCH); assert.equal(p.$('#says').hidden, true); await p.sleep(480); assert.equal(p.$('#says').hidden, false); assert.equal(p.text('#says'), 'Duplicate'); p.fire(b, 'pointerup', TOUCH); p.click(b); assert.equal(p.$('#says').hidden, true); assert.equal(p.nodes().length, 1, 'reading it does not press it'); clean(p);
});
test('the card names the real colour, says when the page shows another, and takes a colour as text', async () => {
  const p = await at(), line = p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'path', anchors: [{ x: 10, y: 60 }, { x: 60, y: 60 }], stroke: { color: '#20303a', width: 0.5 } }]).steps[0].op.id; pick(p, line); p.app.runAction('size'); await p.sleep(20); assert.equal(p.$('#bx-strokehex').value, '#20303A'); assert.equal(p.$('#bx-shown').hidden, false); assert.match(p.text('#bx-shown'), /lighter/);
  const set = (q, v) => { p.$(q).value = v; p.fire(p.$(q), 'change'); }; set('#bx-strokehex', 'nonsense'); assert.match(p.text('#note'), /Type a colour/); assert.equal(p.nodes()[0].stroke.color, '#20303a'); set('#bx-strokehex', 'ffcc00'); assert.equal(p.nodes()[0].stroke.color, '#ffcc00'); await p.sleep(20); assert.equal(p.$('#bx-shown').hidden, true);
  assert.equal(p.$('#bx-fillon').getAttribute('aria-label'), 'Add a fill'); assert.equal(p.$('#bx-fillhue').hidden, true); const id = rect(p, 20, 80); pick(p, id); p.app.runAction('size'); assert.equal(p.$('#bx-fillon').getAttribute('aria-label'), 'Remove the fill'); p.click('#bx-fillon'); assert.equal(p.nodes()[1].fill ?? null, null); clean(p);
});
test('a dark plate without a line is shown light on the dark page, and words on it turn with it', async () => {
  const p = await at(), id = rect(p, 20, 30, 60, 30, { fill: { color: '#101418', opacity: 1 } }), ctx = p.$('#cv').getContext('2d'); p.app.change([{ op: 'add_shape', page: p.S.page, kind: 'text', x: 30, y: 40, w: 20, h: 5, text: 'Label', size: 4, fill: { color: '#ffffff', opacity: 1 } }]); const said = async () => { ctx.said.length = 0; p.app.zoomFit(); await p.sleep(20); return ctx.said.findLast((q) => q[0] === 'Label')[1]; };
  assert.equal(await said(), 'rgba(17,34,51,1)', 'dark words on the plate that is shown light'); p.app.change([{ op: 'set_style', page: p.S.page, id, ids: [id], fill: { color: '#3366cc', opacity: 1 } }]); assert.equal(await said(), 'rgba(255,255,255,1)'); clean(p);
});
const until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); };
test('two windows that save in the same moment: the second finds the first one\'s drawing in the store and asks', async () => {
  const stores = makeStores(), a = await at({ stores }); rect(a); await until(() => stores.disk.has('project') && !a.app.work.dirty); const b = await openPage({ stores }); stores.ctl.lag = 60; stores.ctl.delay = 5; // neither sees the other's stamp in time
  rect(a, 90); rect(b, 150); await until(() => [a, b].some((w) => w.$('#dlg').open)); await a.sleep(200); const open = [a, b].filter((w) => w.$('#dlg').open); assert.equal(open.length, 1, 'one of the two is asked'); const asked = open[0], won = asked === a ? b : a; assert.deepEqual(kept(stores), JSON.parse(won.app.toFile()), 'the other one is saved, and stays as it is'); assert.equal(won.nodes().length, 2); assert.equal(won.$('#note').hidden || !/other window/.test(won.text('#note')), true);
  stores.ctl.lag = 0; const mine = asked.app.toFile(); await asked.ask('Show the newer one'); await until(() => stores.disk.get('shelf')); assert.equal(stores.disk.get('shelf' + stores.disk.get('shelf')[0].id), mine, 'nothing is lost'); clean(a); clean(b);
});

// ───────── a path still being drawn, and the sides of one
const blobs = (p) => { const list = []; p.g.Blob = class extends Blob { constructor(a, o) { super(a, o); list.push(String(a)); } }; return list; }, half = (p, pts = [[80, 20], [120, 20], [120, 60]]) => { p.app.setTool('pen'); for (const q of pts) p.tap(q); };
test('a path still being drawn is in every file, in what is kept here, and stays on its page', async () => {
  const stores = makeStores(), p = await at({ stores }), made = blobs(p); p.app.setTool('rect'); p.drag([20, 20], [60, 60]); half(p); p.click('[data-act=files]'); p.click('[data-act=f-save]'); await p.sleep(80); assert.match(made.at(-1), /"path"/); assert.equal(p.S.pen, null);
  p.app.setTool('select'); pick(p); half(p, [[80, 80], [120, 80], [120, 110]]); p.click('[data-act=files]'); p.click('[data-act=files]'); p.click('[data-act=x-dxf]'); await p.sleep(80); assert.equal((made.at(-1).match(/\nPOLYLINE/g) || []).length, 3, 'the rectangle and both paths');
  const first = p.S.page; half(p, [[20, 80], [60, 80], [60, 110]]); p.app.runAction('page-add'); assert.equal(p.nodes().length, 0, 'the new page is empty'); assert.equal(p.S.doc.pages.find((q) => q.id === first).nodes.length, 4); half(p); p.tell('pagehide'); await p.sleep(80); assert.equal(kept(stores).pages[1].nodes.length, 1, 'closing the page keeps it'); clean(p);
  const q = await at(), only = blobs(q); half(q); q.key('s', { ctrlKey: true, code: 'KeyS' }); assert.equal(q.nodes().length, 1); half(q, [[10, 90], [40, 90]]); q.app.runAction('export'); q.click('[data-act=x-svg]'); await q.sleep(80); assert.equal((only.at(-1).match(/<path/g) || []).length, 2); clean(q);
});
test('while a path is drawn the page says how it ends, with a button that ends it', async () => {
  const p = await at({ w: 390, h: 844, coarse: true }), bar = p.$('#scope'); p.app.setTool('pen'); p.tap([20, 40], TOUCH); assert.equal(bar.hidden, true); p.tap([60, 40], TOUCH); assert.equal(bar.hidden, false); assert.match(p.text('#scope-p'), /last point to finish/); p.tap([60, 80], TOUCH); assert.equal(p.text('#scope-p'), 'Tap the first point to close, the last one to finish');
  p.app.undo(); p.app.undo(); assert.equal(bar.hidden, true); p.tap([60, 40], TOUCH); p.click(p.button('Done', '#scope')); assert.equal(p.nodes().length, 1); assert.equal(p.nodes()[0].closed, false); assert.equal(bar.hidden, true); assert.equal(p.$('#scope-p').hidden, true); clean(p);
});
test('a side of an outline is picked while its points are edited, and takes a size or is held straight', async () => {
  const p = await at(); p.app.setTool('pen'); for (const q of [[20, 20], [100, 20], [104, 60], [20, 60], [20, 20]]) p.tap(q); const n = () => p.nodes()[0]; pick(p, n().id); assert.equal(p.app.runAction('con-v'), false, 'no side is picked yet'); p.app.runAction('edit'); assert.match(p.text('#note'), /Tap a side/);
  p.tap([102, 40]); assert.deepEqual([...p.S.sides], [`${n().id}~1`]); assert.ok(p.app.runAction('con-v')); assert.deepEqual([...n().anchors].map((a) => a.x), [20, 100, 100, 20]); p.tap([100, 40]); assert.deepEqual([...p.S.sides], [], 'a second tap lets it go');
  p.tap([60, 20]); assert.ok(p.app.runAction('dimension')); const f = p.$('#dp-val'); f.value = '90'; p.fire(f, 'keydown', { key: 'Enter' }); assert.deepEqual([...n().anchors].map((a) => [a.x, a.y]), [[20, 20], [110, 20], [110, 60], [20, 60]]); p.click('[data-act=dp-close]');
  p.tap([20, 40]); assert.equal(p.S.sides.length, 2); assert.ok(p.app.runAction('con-perp')); assert.equal(p.page().constraints.at(-1).type, 'perpendicular'); p.key('Escape'); assert.equal(p.app.runAction('con-v'), false); clean(p);
});
test('Delete with a constraint or a dimension open takes that off, not the shape', async () => {
  const p = await at(); p.app.setTool('line'); p.drag([20, 20], [100, 24]); p.app.runAction('con-h'); const mark = [60 + 14 / 4, p.nodes()[0].anchors[0].y - 3]; await p.sleep(20); p.tap(mark); assert.equal(p.$('#dpop').hidden, false); p.key('Delete'); assert.deepEqual([p.nodes().length, p.page().constraints, p.$('#dpop').hidden], [1, undefined, true]); p.key('Delete'); assert.equal(p.nodes().length, 0); clean(p);
});
test('the label of an angle is dragged to another side of the corner', async () => {
  const p = await at(); for (const [a, b] of [[[120, 80], [180, 80]], [[170, 50], [120, 80]]]) { p.app.setTool('line'); p.drag(a, b); } p.app.setTool('dim'); p.tap([150, 80]); p.tap([145, 65]); assert.equal(p.$('#dp-val').value, '30.96'); p.click('[data-act=dp-close]'); pick(p); await p.sleep(20);
  const c = p.page().constraints[0], m = [120 + 9 * Math.cos(0.27), 80 - 9 * Math.sin(0.27)]; p.drag(m, [112, 76]); assert.equal(Math.round(Math.abs(p.page().constraints[0].value) * 100) / 100, 149.04); assert.notDeepEqual(p.page().constraints[0].rays, c.rays); assert.equal(p.nodes()[1].anchors[0].y, 50, 'nothing moves'); clean(p);
});
test('an inch drawing has all the letters for a length on a phone; a DXF without a unit can be read the other way', async () => {
  const p = await at({ coarse: true, w: 390, h: 844 }), mode = () => ['bx-w', 'bx-h', 'bx-len', 'bx-rad', 'bx-sw', 'gsize2'].map((id) => p.$('#' + id).getAttribute('inputmode')); assert.ok(mode().every((m) => m === 'decimal')); p.app.change([{ op: 'set_units', units: 'in' }]); assert.ok(mode().every((m) => m === 'text')); clean(p);
  for (const [head, first, then, wide] of [[[], 'millimetres', 'inches', 10], [[9, '$MEASUREMENT', 70, 0], 'inches', 'millimetres', 254]]) {
    const q = await at(), t = [0, 'SECTION', 2, 'HEADER', ...head, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 10, 21, 0, 0, 'ENDSEC', 0, 'EOF'].join('\n'); q.fire(q.$('#cv'), 'drop', { dataTransfer: { files: [{ name: 'bar.dxf', size: t.length, arrayBuffer: async () => new TextEncoder().encode(t).buffer }], types: ['Files'] } }); await q.sleep(80);
    const long = () => { const a = q.nodes()[0].children[0].anchors; return a[1].x - a[0].x; }; assert.match(q.text('#note'), new RegExp(`read as ${first}`)); near(long(), wide); q.click(q.button(`Read as ${then}`, '#note')); near(long(), 264 - wide); assert.equal(q.nodes().length, 1); assert.ok(q.button(`Read as ${first}`, '#note')); clean(q);
  }
});
