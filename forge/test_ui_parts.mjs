// Browser test for parts management (Playwright), part of `npm test`:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_parts.mjs
// A synthetic multi-solid STEP is imported (never a real model). Desktop: the parts list is first (above the design form), a row click
// selects the part in the view and the selection bar offers Move, Delete, Hide, Rename, Isolate, Frame, Improve this; a click on the part in
// the view selects its row; hide, rename, move by typing (the 3D box of that part moves by that much), nudge buttons, the gizmo callbacks,
// the Delete key with an undo, a locked part refuses; a fused file is split into separate solids (undoable) and a file of one connected
// solid says why it cannot be. Phone (iPhone SE, 375 px): 44 px targets, no sideways scroll. SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_parts: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });

const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const bx = (a, b, c, x = 0, y = 0, z = 0) => R.makeBaseBox(a, b, c).translate(x, y, z);
const stepOf = async (shapes) => { const w = process.stdout.write; process.stdout.write = () => true; try { return Buffer.from(await R.exportSTEP(shapes).arrayBuffer()); } finally { process.stdout.write = w; } };
const multi = await stepOf([{ shape: bx(40, 24, 1.6), name: 'BOARD' }, { shape: bx(10, 10, 2.2, -5, -5, 1.6), name: 'SOC_U1' }, { shape: bx(8, 9, 3.2, -22, -4.5, 1.6), name: 'USB_C' },
  { shape: bx(5.5, 5.5, 2.4, 14, 6, 1.6), name: 'M3_NUT_1' }, { shape: bx(5.5, 5.5, 2.4, 14, -6, 1.6), name: 'M3_NUT_2' }]);
const fusedStep = await stepOf([{ shape: bx(10, 10, 2).fuse(bx(3, 3, 3, 2, 2, 0)), name: 'ONE_BLOCK' }]);

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [], nets = [];
const open = async (ctx) => {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 }); return page;
};
const importStep = async (page, buffer, rows) => {
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'synthetic-board.step', mimeType: 'application/step', buffer });
  await page.waitForFunction((n) => document.querySelectorAll('#p-layers .asmrow').length === n && window.__af.view.asmInfo().length === 1, rows, { timeout: 30000 });
};
const info = (page) => page.evaluate(() => window.__af.view.asmInfo()[0]);
const proj = (page) => page.evaluate(() => { const P = window.__af.S.project, id = Object.keys(P.assets).find((k) => P.assets[k].kind === 'assembly'); return { id, a: P.assets[id], pcb: P.pcb }; });
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const row = (i) => `#p-layers .asmrow[data-part="${i}"]`;
const stage = (n) => { if (process.env.STAGES) console.log('stage', n, Math.round(process.memoryUsage().rss / 1e6) + 'MB'); };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

// ───── desktop
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
let page = await open(desk);
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await importStep(page, multi, 5);
const names = await page.$$eval('#p-layers .asmrow .nm', (e) => e.map((x) => x.firstChild.textContent));
assert.deepEqual(names, ['BOARD', 'SOC_U1', 'USB_C', 'M3_NUT_1', 'M3_NUT_2']);
// the list is first: above the design form, which sits behind a disclosure
const order = await page.evaluate(() => { const l = document.querySelector('#p-layers .asmlist'), d = document.querySelector('#asm-design'), det = document.querySelector('#asm-det'); return { before: !!(l.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING), listTop: l.getBoundingClientRect().top, formTop: d.getBoundingClientRect().top, det: !!det && det.tagName === 'DETAILS', sum: det.querySelector('summary').textContent };
});
assert.ok(order.before && order.listTop < order.formTop && order.det && order.sum === 'Design enclosure', JSON.stringify(order));
// each row: swatch, name, size, tag select, and visible hide / delete / more buttons
const rowBits = await page.evaluate(() => { const r = document.querySelector('#p-layers .asmrow[data-part="2"]'); return { sw: !!r.querySelector('.sw'), dims: !!r.querySelector('.dims'), sel: !!r.querySelector('select'), vis: !!r.querySelector('[data-pact="vis"]'), del: !!r.querySelector('[data-pact="del"]'), more: !!r.querySelector('[data-pact="more"]') }; });
assert.deepEqual(rowBits, { sw: true, dims: true, sel: true, vis: true, del: true, more: true });

// a click on a row selects the part in the view (highlight) and the selection bar offers the part actions
await page.click(`${row(2)} .nm`); await settle(page);
assert.deepEqual(await page.evaluate(() => window.__af.S.asmSel && window.__af.S.asmSel.i), 2);
assert.ok((await info(page)).colors[2][3] > 100, 'the selected part is lit');
const acts = await page.$$eval('#selbar [data-act]', (e) => e.map((x) => x.dataset.act));
for (const a of ['pmove', 'pdel', 'phide', 'prename', 'pisolate', 'pframe', 'improve']) assert.ok(acts.includes(a), `selection bar offers ${a}: ${acts}`);
// a click on the part in the view selects its row and scrolls it into view
await page.evaluate(() => { window.__af.S.asmSel = null; window.__af.view.hoverPart(null, null); });
await page.click(row(1)); await settle(page);
const c1 = await page.evaluate(() => { const i = window.__af.view.asmInfo()[0], b = i.partBoxes[3]; return window.__af.view.toScreen(b.min.map((m, k) => (m + b.max[k]) / 2)); });
await page.mouse.click(c1.x ?? c1[0], c1.y ?? c1[1]); await settle(page);
const picked = await page.evaluate(() => ({ i: window.__af.S.asmSel && window.__af.S.asmSel.i, vis: (() => { const r = document.querySelector('#p-layers .asmrow.sel'); if (!r) return null; const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })() }));
assert.ok(picked.i != null && picked.vis, 'a click in the view selects its row, in view: ' + JSON.stringify(picked));

stage('hide');
// hide
await page.click(`${row(3)} [data-pact="vis"]`); await settle(page);
assert.equal((await proj(page)).a.parts[3].hidden, true);
assert.equal((await info(page)).colors[3][3], 0, 'a hidden part is not drawn');
assert.ok(await page.$(`${row(3)}.hid`));
await page.click(`${row(3)} [data-pact="vis"]`); await settle(page);
assert.ok((await info(page)).colors[3][3] > 0, 'shown again');

stage('rename');
// rename
await page.click(`${row(1)} [data-pact="more"]`); await page.click('.ptray [data-tact="rename"]');
await page.fill('.ptray .prename input', 'SoC'); await page.keyboard.press('Enter'); await settle(page);
assert.equal((await proj(page)).a.parts[1].name, 'SoC');
assert.equal(await page.textContent(`${row(1)} .nm`), 'SoC');

stage('move');
// move by typing: the 3D box of that part changes by that much
const before = (await info(page)).partBoxes[1];
await page.click('.ptray [data-tact="move"]');
await page.fill('.pmove input[data-axis="x"]', '3'); await page.press('.pmove input[data-axis="x"]', 'Enter'); await settle(page);
let after = (await info(page)).partBoxes[1];
assert.ok(near(after.min[0] - before.min[0], 3) && near(after.max[0] - before.max[0], 3) && near(after.min[1], before.min[1]), `typed +3 mm in x: ${before.min} -> ${after.min}`);
assert.deepEqual((await proj(page)).a.parts[1].offset, [3, 0, 0]);
await page.click('.pmove [data-nudge="y:1"]'); await settle(page);
await page.click('.pmove [data-nudge="y:0.1"]'); await settle(page);
after = (await info(page)).partBoxes[1];
assert.ok(near(after.min[1] - before.min[1], 1.1), `nudged 1.1 mm up: ${after.min[1] - before.min[1]}`);
// arrow keys in a field nudge it by 1 mm (0.1 with shift)
await page.focus('.pmove input[data-axis="z"]'); await page.keyboard.press('ArrowUp'); await settle(page);
await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.axis === 'z');
assert.ok(near((await proj(page)).a.parts[1].offset[2], 1), 'arrow up in the field moves 1 mm');
await page.keyboard.press('Shift+ArrowDown'); await settle(page);
assert.ok(near((await proj(page)).a.parts[1].offset[2], 0.9), 'shift+arrow moves 0.1 mm');
// the view's moved part and the model agree after a reload of the preview from the project
await page.click('#parts-reset-pos'); await settle(page);
after = (await info(page)).partBoxes[1];
assert.ok(near(after.min[0], before.min[0]) && near(after.min[1], before.min[1]), 'reset puts it back');
assert.equal((await proj(page)).a.parts[1].offset, undefined);

stage('gizmo');
// the gizmo: dragging the arrows in the view calls back with a new position; the offset is stored when it ends
await page.evaluate(() => { const v = window.__af.view, orig = v.attachGizmo; window.__gz = null; v.attachGizmo = (...a) => { window.__gz = a; return orig(...a); }; });
await page.click(row(1) + " .nm"); await page.click(row(1) + " .nm"); await settle(page); // deselect, select again so the gizmo attaches through the patched view
const gz = await page.evaluate(() => { const a = window.__gz; if (!a) return null; return { pos: a[0], mode: a[2] }; });
assert.ok(gz && gz.mode === 'translate', 'the gizmo attaches to the selected part: ' + JSON.stringify(gz));
const b0 = (await info(page)).partBoxes[1];
await page.evaluate(() => { const [pos, , , , cbs] = window.__gz, np = [pos[0] + 2, pos[1], pos[2]]; cbs.change({ pos: np, rot: [0, 0, 0] }); window.__gzEnd = () => cbs.end({ pos: np, rot: [0, 0, 0] }); });
assert.ok(near((await info(page)).partBoxes[1].min[0] - b0.min[0], 2), 'live preview follows the drag');
await page.evaluate(() => window.__gzEnd()); await settle(page);
assert.deepEqual((await proj(page)).a.parts[1].offset, [2, 0, 0]);
await page.evaluate(() => { const v = window.__af.view; }); // keep the offset for the lock test below

stage('lock');
// a locked part refuses; delete is disabled on the row
await page.click(`${row(1)} [data-pact="more"]`); await page.click('.ptray [data-tact="lock"]'); await settle(page);
assert.ok(await page.isDisabled(`${row(1)} [data-pact="del"]`), 'a locked part cannot be deleted from its row');
assert.ok(await page.isDisabled('#selbar [data-act="pdel"]'), 'nor from the selection bar');
const lockErr = await page.evaluate(() => { try { window.__af.applyOps(window.__af.S.project, [{ op: 'move_part', part: 1, dx: 1 }], { actor: 'user' }); return null; } catch (e) { return e.message; } });
assert.match(lockErr, /locked by the user/);
await page.click('.ptray [data-tact="lock"]'); await settle(page); // the tray stays open: unlock
await page.click(`${row(1)} [data-pact="more"]`); await settle(page); // close the tray

stage('isolate');
// isolate and frame
await page.click(`#selbar [data-act="pisolate"]`); await settle(page);
assert.deepEqual((await proj(page)).a.parts.map((p) => !!p.hidden), [true, false, true, true, true]);
await page.click(`#selbar [data-act="pisolate"]`); await settle(page);
assert.ok((await proj(page)).a.parts.every((p) => !p.hidden), 'isolate again shows everything');
await page.click(`#selbar [data-act="pframe"]`); await settle(page);

stage('delkey');
// delete with the Delete key, an undo in the toast
await page.click(`${row(4)} .nm`); await settle(page);
await page.evaluate(() => document.activeElement && document.activeElement.blur());
await page.keyboard.press('Delete'); await settle(page);
assert.equal((await proj(page)).a.parts[4].deleted, true, 'the Delete key deletes the selected part');
assert.equal(await page.locator('#p-layers .asmrow').count(), 4);
assert.equal((await info(page)).colors[4][3], 0, 'a deleted part is not drawn');
await page.waitForSelector('text=Deleted "M3_NUT_2"');
await page.click('#undo'); await settle(page);
assert.equal(await page.locator('#p-layers .asmrow').count(), 5, 'undo brings it back');
assert.ok((await info(page)).colors[4][3] > 0);
// delete from the row, then restore from the list of deleted parts
await page.click(`${row(4)} [data-pact="del"]`); await settle(page);
assert.equal(await page.locator('#p-layers .asmrow').count(), 4);
await page.click('#parts-deleted summary'); await page.click('[data-restore="4"]'); await settle(page);
assert.equal(await page.locator('#p-layers .asmrow').count(), 5);

stage('enclosure');
// deleting a part the enclosure was designed around: the design is flagged out of date, one tap redesigns
await page.click('#design-enc'); await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 30000 });
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 120000 });
await page.click(`${row(2)} [data-pact="more"]`); await page.click('.ptray [data-tact="move"]');
await page.fill('.pmove input[data-axis="y"]', '2'); await page.press('.pmove input[data-axis="y"]', 'Enter'); await settle(page);
await page.waitForSelector('#parts-stale');
assert.match(await page.textContent('#parts-stale'), /out of date/);
const pr = await proj(page); assert.deepEqual(pr.pcb.stale.parts, ['USB_C']);
await page.click('#parts-redesign'); await page.waitForFunction(() => !window.__af.S.project.pcb.stale, null, { timeout: 30000 });
await page.waitForSelector('#parts-stale', { state: 'detached', timeout: 60000 }); // redesign clears the notice
if (shots) { await page.screenshot({ path: path.join(shots, 'parts-desktop.png') }); }
await page.close();

stage('fused');
// ───── a fused file: one solid with two pieces that do not touch is split into separate solids (undoable); one connected solid says why not
page = await open(desk);
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await page.evaluate(() => {
  const box = (x0, x1) => { const v = [], i = []; const c = [[x0, 0, 0], [x1, 0, 0], [x1, 4, 0], [x0, 4, 0], [x0, 0, 4], [x1, 0, 4], [x1, 4, 4], [x0, 4, 4]];
    for (const p of c) v.push(...p); for (const q of [[0, 2, 1, 0, 3, 2], [4, 5, 6, 4, 6, 7], [0, 1, 5, 0, 5, 4], [2, 3, 7, 2, 7, 6], [1, 2, 6, 1, 6, 5], [3, 0, 4, 3, 4, 7]]) i.push(...q); return { v, i }; };
  const a = box(0, 4), b = box(10, 14), pos = new Float32Array([...a.v, ...b.v]), idx = new Uint32Array([...a.i, ...b.i.map((x) => x + 8)]);
  const { asset, preview } = window.__afParts.assemblyFromMeshes([{ name: 'FUSED_BODY', attributes: { position: { array: pos } }, index: { array: idx } }], null, 'fused-file');
  window.__afParts.previewCache.put('fz', asset, preview);
  const P = JSON.parse(JSON.stringify(window.__af.S.project)); P.assets = { fz: asset }; window.__af.commit(P);
});
await page.waitForSelector('#parts-single');
assert.equal(await page.locator('#p-layers .asmrow').count(), 1);
assert.match(await page.textContent('#parts-single'), /one solid/);
await page.click('#parts-split-one'); await settle(page);
await page.waitForFunction(() => document.querySelectorAll('#p-layers .asmrow').length === 2);
assert.deepEqual(await page.$$eval('#p-layers .asmrow .nm', (e) => e.map((x) => x.firstChild.textContent)), ['FUSED_BODY 1', 'FUSED_BODY 2']);
assert.equal((await page.$('#parts-single')) === null, true);
assert.equal((await info(page)).parts, 2);
await page.click('#undo'); await settle(page);
await page.waitForFunction(() => document.querySelectorAll('#p-layers .asmrow').length === 1);
assert.equal((await info(page)).parts, 1, 'undo puts the solid back together');
await page.close();
page = await open(await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })); // a fresh browser profile: the project saved by the page above is not restored
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await importStep(page, fusedStep, 1);
await page.waitForSelector('#parts-single');
await page.click('#parts-split-one');
await page.waitForSelector('text=one connected solid');
assert.match(await page.textContent('body'), /(?:ONE_BLOCK|One block)" is one connected solid/);
assert.equal(await page.locator('#p-layers .asmrow').count(), 1, 'nothing changed');
await page.close();

stage('phone');
// ───── phone (iPhone SE)
const phone = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
page = await open(phone);
await page.evaluate(() => { localStorage.clear(); window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await importStep(page, multi, 5);
// on a phone the import leaves the sheet closed (round 15 Q7/Q10): the reply card's Parts chip opens it
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, 'the import leaves the sheet closed on a phone');
await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 }); await page.tap('#reply [data-act="parts"]');
await page.waitForSelector('#left.show');
const lay = await page.evaluate(() => {
  const pane = document.querySelector('#p-layers'), rows = [...document.querySelectorAll('#p-layers .asmrow')];
  return { sideways: pane.scrollWidth > pane.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1,
    rows: rows.map((r) => ({ h: r.getBoundingClientRect().height, btn: [...r.querySelectorAll('.pbtn')].map((b) => { const q = b.getBoundingClientRect(); return [q.width, q.height, q.right <= r.getBoundingClientRect().right + 0.5]; }), sel: r.querySelector('select').getBoundingClientRect().height })) };
});
assert.equal(lay.sideways, false, 'no sideways scroll');
for (const r of lay.rows) { assert.ok(r.h >= 44 && r.sel >= 40, 'row tall enough: ' + JSON.stringify(r)); for (const [w, h, inside] of r.btn) assert.ok(w >= 44 && h >= 44 && inside, 'icon buttons 44 px and inside the row: ' + JSON.stringify(r.btn)); }
await page.tap(`${row(2)} [data-pact="more"]`); await page.tap('.ptray [data-tact="move"]');
const tray = await page.evaluate(() => { const t = document.querySelector('.ptray'), pane = document.querySelector('#p-layers'); return { sideways: pane.scrollWidth > pane.clientWidth + 1, right: t.getBoundingClientRect().right <= innerWidth + 0.5, nb: [...t.querySelectorAll('.nb, .chip, input')].map((e) => e.getBoundingClientRect().height) }; });
assert.ok(!tray.sideways && tray.right, 'the move form fits the phone');
for (const hgt of tray.nb) assert.ok(hgt >= 44, 'move controls are 44 px: ' + hgt);
await page.tap('.pmove [data-nudge="x:1"]'); await settle(page);
assert.deepEqual((await proj(page)).a.parts[2].offset, [1, 0, 0], 'a tap nudges 1 mm');
if (shots) await page.screenshot({ path: path.join(shots, 'parts-phone.png') });
await page.close();

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_parts: list first, select both ways, hide, rename, move (typed, nudge, arrows, gizmo), lock, delete + undo, out-of-date + redesign, split, phone');
