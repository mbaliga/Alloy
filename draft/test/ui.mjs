// The built app in a real browser engine, on a desktop and a phone: a guide is pulled out of a ruler, typed, locked and undone;
// units, the grid and the zoom change; the theme switches; the drawing survives a reload; frames are drawn, moved with snapping,
// sized by a handle and by typing, duplicated, grouped, ungrouped from the menu at the cursor and deleted; rectangles, ellipses,
// lines, pen paths, pencil strokes and text are drawn, styled and edited; shapes are combined, lined up and spaced out, a line snaps
// to a corner and takes a typed length and angle; a line is trimmed, a rectangle offset and a corner rounded; SVG and DXF files and pasted
// SVG come in, every export downloads, a drawing is saved, replaced and opened again; two windows, a full store, copy and paste and the
// bars on small screens are tried; nothing leaves the browser.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome node test/ui.mjs [--shots dir]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
const page = new URL('../dist/index.html', import.meta.url), shots = process.argv.includes('--shots') ? process.argv.at(-1) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
let chromium; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch { console.error('Playwright is not installed. Set PLAYWRIGHT to its index.mjs'); process.exit(process.env.CI ? 1 : 0); }
const TYPES = { html: 'text/html', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
const srv = http.createServer((q, r) => { // the build folder, as a host serves it: the page, its icons, its manifest and its service worker
  const f = q.url === '/' ? 'index.html' : decodeURIComponent(q.url.slice(1).split('?')[0]), file = new URL('../dist/' + f, import.meta.url);
  if (f.includes('..') || !fs.existsSync(file)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(file)); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const url = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox'] });

async function open(o = {}, c0 = null) {
  const c = c0 || await b.newContext({ viewport: { width: 1360, height: 820 }, ...o }), p = await c.newPage(), bad = [], out = [];
  p.on('pageerror', (e) => bad.push(e.stack)); p.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); }); p.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(url)) out.push(r.url()); });
  await p.goto(url); await p.waitForFunction(() => window.__draft?.ready);
  return { c, p, bad, out, shot: async (n) => { if (shots) { await p.waitForTimeout(150); await p.screenshot({ path: path.join(shots, n + '.png') }); } } };
}
const ok = async ({ bad, out }) => { assert.deepEqual(bad, []); assert.deepEqual(out, [], 'nothing leaves the browser'); };
const st = (p, f) => p.evaluate(f);
const count = async (p, n) => { try { await p.waitForFunction((k) => window.__draft.page().nodes.length === k, n, { timeout: 5000 }); } catch (_) { throw new Error(`expected ${n} layers; the note says: ${await p.textContent('#note')}`); } }; // a file is read in the background
const nodes = (p) => st(p, () => window.__draft.page().nodes);
const guides = (p) => st(p, () => window.__draft.S.doc.pages.find((q) => q.id === window.__draft.S.page).guides);
async function screenOf(p, axis, pos) { return p.evaluate(([a, v]) => { const { S } = window.__draft, r = document.querySelector('#cv').getBoundingClientRect(); return a === 'x' ? r.left + (v - S.cam.x) * S.cam.z : r.top + (v - S.cam.y) * S.cam.z; }, [axis, pos]); }

const TESTS = {
  async 'desktop: a guide is pulled from the ruler, snapped, typed in another unit, locked, removed and undone'() {
    const t = await open(), { p, shot } = t;
    const sz = await st(p, () => ['#cv', '#rx', '#ry'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [Math.round(r.right), Math.round(r.bottom)]; }));
    assert.deepEqual(sz.map((r) => r[0]), [1360, 1360, sz[2][0]], 'the canvas and the top ruler reach the right edge'); assert.deepEqual([sz[0][1], sz[2][1]], [820, 820], 'the canvas and the left ruler reach the bottom');
    await st(p, () => { const d = window.__draft; d.S.cam = { x: -10, y: -10, z: 4 }; });
    const rx = await p.locator('#rx').boundingBox(), cvb = await p.locator('#cv').boundingBox();
    await p.mouse.move(rx.x + 300, rx.y + 10); await p.mouse.down(); await p.mouse.move(rx.x + 300, cvb.y + 163, { steps: 6 }); await p.mouse.up();
    let g = await guides(p); assert.equal(g.length, 1); assert.equal(g[0].axis, 'y'); assert.equal(g[0].pos % 10, 0, 'snapped to the 10 mm grid'); await shot('guide');
    const y = await screenOf(p, 'y', g[0].pos); await p.mouse.dblclick(cvb.x + 500, y); await p.waitForSelector('#gpop:not([hidden])');
    await p.fill('#gp-pos', '1in'); await p.press('#gp-pos', 'Enter'); g = await guides(p); assert.ok(Math.abs(g[0].pos - 25.4) < 1e-9, 'a length in inches in a millimetre drawing');
    await p.click('#gp-lock'); assert.equal((await guides(p))[0].locked, true); assert.equal(await p.isDisabled('#gp-del'), true); await shot('locked');
    const y2 = await screenOf(p, 'y', 25.4); await p.click('[data-act=gp-close]'); await p.mouse.move(cvb.x + 500, y2); await p.mouse.down(); await p.mouse.move(cvb.x + 500, y2 + 80, { steps: 5 }); await p.mouse.up();
    assert.equal((await guides(p))[0].pos, 25.4, 'a locked guide does not move');
    await p.keyboard.press('Control+z'); assert.equal((await guides(p))[0].locked, undefined, 'undo takes the lock back');
    await p.mouse.move(cvb.x + 500, y2); await p.mouse.down(); await p.mouse.move(rx.x + 500, rx.y + 8, { steps: 8 }); await p.mouse.up();
    assert.equal((await guides(p)).length, 0, 'dragged back onto its ruler, the guide goes'); await p.click('#note .link'); assert.equal((await guides(p)).length, 1, 'and Undo in the note brings it back');
    await ok(t); await t.c.close();
  },
  async 'desktop: units, grid size, zoom and theme; the rulers follow; the drawing survives a reload'() {
    const t = await open(), { p, shot, c } = t;
    await p.selectOption('#units', 'in'); assert.equal(await p.textContent('#corner'), 'in'); assert.equal(await p.inputValue('#gsize'), '0.25', 'the grid goes to a round step of the new unit');
    await p.fill('#gsize', '5mm'); await p.press('#gsize', 'Enter'); assert.equal(await st(p, () => window.__draft.S.doc.grid.size), 5);
    await p.fill('#gsize', 'abc'); await p.press('#gsize', 'Enter'); assert.equal(await p.getAttribute('#gsize', 'class'), 'bad'); assert.equal(await st(p, () => window.__draft.S.doc.grid.size), 5);
    await p.click('#gridb'); assert.equal(await st(p, () => window.__draft.S.doc.grid.show), false); await p.click('#gridb');
    await p.click('#zoomv'); await p.click('[data-zoom="Zoom to 100%"]'); await p.waitForFunction(() => document.querySelector('#zoomv').textContent === '100%');
    const cvb = await p.locator('#cv').boundingBox(); await p.mouse.move(cvb.x + 400, cvb.y + 300); const z0 = await st(p, () => window.__draft.S.cam.z); await p.keyboard.down('Control'); await p.mouse.wheel(0, -300); await p.keyboard.up('Control');
    assert.ok(await st(p, () => window.__draft.S.cam.z) > z0, 'Ctrl+wheel zooms in'); await p.keyboard.press('Shift+Digit1'); await shot('inches');
    const dark = await st(p, () => getComputedStyle(document.body).backgroundColor); const was = await st(p, () => document.body.classList.contains('light')); await p.click('#theme'); assert.equal(await st(p, () => document.body.classList.contains('light')), !was); assert.notEqual(await st(p, () => getComputedStyle(document.body).backgroundColor), dark); await shot('light');
    await st(p, () => { const d = window.__draft; d.change([{ op: 'add_guide', page: d.S.page, axis: 'x', pos: 42 }]); });
    await p.waitForTimeout(700); const t2 = await open({}, c); const back = await st(t2.p, () => window.__draft.S.doc);
    assert.equal(back.units, 'in'); assert.equal(back.grid.size, 5); assert.equal(back.pages[0].guides.at(-1).pos, 42); assert.equal(await st(t2.p, () => document.body.classList.contains('light')), !was, 'the theme picked survives a reload');
    await ok(t); await ok(t2); await c.close();
  },
  async 'phone: nothing spills off the screen, every control is a 44 px target, one finger pans and pages can be added'() {
    const t = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), { p, shot } = t;
    assert.equal(await st(p, () => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(await st(p, () => { const r = document.querySelector('#cv').getBoundingClientRect(); return [Math.round(r.right), Math.round(r.bottom)]; }), [390, 844], 'the canvas fills the phone screen');
    const small = await st(p, () => [...document.querySelectorAll('#hr button,#bot button,#bot select,#tbar button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 39); }).map((e) => e.outerHTML.slice(0, 80)));
    assert.deepEqual(small, []); const bot = await p.locator('#bot').boundingBox(); assert.ok(bot.x >= 0 && bot.x + bot.width <= 390, 'the bottom bar fits');
    await p.tap('#pageb'); await p.waitForSelector('#pmenu'); const at = await st(p, () => { const r = document.querySelector('#pmenu [data-action=page-add]').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && e.closest('[data-action]') ? e.closest('[data-action]').dataset.action : e && e.outerHTML.slice(0, 80); });
    assert.equal(at, 'page-add', 'nothing covers Add a page');
    await p.tap('#pmenu [data-action=page-add]'); await p.waitForFunction(() => window.__draft.S.doc.pages.length === 2, null, { timeout: 3000 }).catch(() => {}); // the click that follows a tap can come a moment after it
    assert.equal(await st(p, () => window.__draft.S.doc.pages.length), 2, `page not added; page errors: ${t.bad.join(' | ')}; note: ${await p.textContent('#note')}`); await p.tap('#set'); await p.waitForSelector('#sheet:not([hidden])'); await shot('phone-settings');
    const sh = await p.locator('#sheet').boundingBox(); assert.ok(sh.x >= 0 && sh.x + sh.width <= 390);
    await p.tap('#set'); await p.waitForSelector('#sheet', { state: 'hidden' }); // close it, then pan: taps come before the scripted touches, which can leave the browser's touch state behind
    const x0 = await st(p, () => window.__draft.S.cam.x), cvb = await p.locator('#cv').boundingBox();
    const cdp = await t.c.newCDPSession(p); const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await tp('touchStart', cvb.x + 200, cvb.y + 300); for (let i = 1; i <= 6; i++) await tp('touchMove', cvb.x + 200 - i * 15, cvb.y + 300); await tp('touchEnd');
    assert.ok(await st(p, () => window.__draft.S.cam.x) > x0, 'a one-finger drag pans');
    await ok(t); await t.c.close();
  },
  async 'desktop: a frame is drawn, moved with snapping, sized by a handle and by typing, then duplicated, grouped, ungrouped and deleted'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]'); // a wide screen opens with the layers panel; start without it
    await st(p, () => { const d = window.__draft; d.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2];
    await p.keyboard.press('f'); assert.equal(await st(p, () => window.__draft.S.tool), 'frame');
    await p.mouse.move(...at(40, 40)); await p.mouse.down(); await p.mouse.move(...at(140, 90), { steps: 6 }); await p.mouse.up();
    let n = await nodes(p); assert.equal(n.length, 1); assert.deepEqual([n[0].x, n[0].y, n[0].w, n[0].h], [40, 40, 100, 50]);
    assert.equal(await st(p, () => window.__draft.S.tool), 'select', 'the Frame tool goes back to Select after one frame');
    assert.deepEqual(await st(p, () => [...window.__draft.S.sel]), [n[0].id], 'the new frame is picked'); await p.waitForSelector('#selrow:not([hidden])'); await shot('frame');
    await p.mouse.move(...at(90, 65)); await p.mouse.down(); await p.mouse.move(at(110.5, 65)[0], at(0, 65)[1], { steps: 8 }); await p.mouse.up();
    n = await nodes(p); assert.equal(n[0].x, 60, 'moved 20.5 mm and snapped to the grid'); assert.equal(n[0].y, 40);
    await p.mouse.move(...at(160, 90)); await p.mouse.down(); await p.mouse.move(...at(180, 100), { steps: 6 }); await p.mouse.up();
    n = await nodes(p); assert.deepEqual([n[0].x, n[0].w, n[0].h], [60, 120, 60], 'the corner handle sizes it');
    await p.keyboard.press('Enter'); await p.waitForSelector('#boxcard:not([hidden])'); await p.fill('#bx-w', '5cm'); await p.press('#bx-w', 'Enter');
    assert.equal((await nodes(p))[0].w, 50, 'a width typed in another unit'); await p.selectOption('#bx-gkind', 'columns'); assert.equal((await nodes(p))[0].grids[0].count, 12); await shot('box');
    await p.press('#bx-w', 'Escape'); await p.keyboard.press('Control+d'); assert.equal((await nodes(p)).length, 2, 'Ctrl+D duplicates');
    await p.keyboard.press('Control+a'); assert.equal(await st(p, () => window.__draft.S.sel.size), 2); await p.keyboard.press('Control+g');
    n = await nodes(p); assert.equal(n.length, 1); assert.equal(n[0].type, 'group'); assert.equal(n[0].children.length, 2);
    await p.keyboard.press('Alt+Digit1'); await p.waitForSelector('#layers:not([hidden])'); assert.equal(await p.locator('#ltree .lrow').count(), 3, 'the layers panel shows the group and both frames'); await shot('layers');
    await p.mouse.click(...at(70, 50), { button: 'right' }); await p.waitForSelector('#cmenu'); await shot('menu');
    await p.click('#cmenu [data-action=ungroup]'); n = await nodes(p); assert.equal(n.length, 2, 'Ungroup from the menu at the cursor'); assert.equal(await p.locator('#cmenu').count(), 0);
    await p.keyboard.press('?'); await p.waitForSelector('#keys:not([hidden])'); assert.ok(await p.locator('#keylist .krow').count() >= 22, 'every action is in the list of shortcuts'); await p.keyboard.press('Escape');
    await p.keyboard.press('Delete'); assert.equal((await nodes(p)).length, 0, 'Delete removes both'); await p.keyboard.press('Control+z'); assert.equal((await nodes(p)).length, 2, 'and undo brings them back');
    await ok(t); await t.c.close();
  },
  async 'phone: a tap with the Frame tool places a page-sized frame; the choices beside it stay on the screen'() {
    const t = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), { p, shot } = t;
    const small = await st(p, () => [...document.querySelectorAll('#tbar button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).length); assert.equal(small, 0);
    await p.tap('[data-tool=frame]'); await p.waitForFunction(() => window.__draft.S.tool === 'frame', null, { timeout: 3000 });
    await st(p, () => { const d = window.__draft; d.S.cam = { x: -20, y: -20, z: 1.2 }; });
    const cvb = await p.locator('#cv').boundingBox(); await p.touchscreen.tap(cvb.x + 40, cvb.y + 120);
    await p.waitForFunction(() => window.__draft.page().nodes.length === 1, null, { timeout: 3000 }).catch(() => {});
    const n = await nodes(p); assert.equal(n.length, 1, 'a tap places a frame'); assert.deepEqual([n[0].w, n[0].h], [210, 297], 'the size last used, or A4');
    await p.waitForSelector('#selrow:not([hidden])'); const r = await p.locator('#selrow').boundingBox(); assert.ok(r.x >= 0 && r.x + r.width <= 390 && r.y >= 0 && r.y + r.height <= 844, 'the row fits the screen'); await shot('phone-frame');
    await ok(t); await t.c.close();
  },
  async 'desktop: rectangle, ellipse, line, pen, pencil and text; a fill is added; a path point is dragged; the style is remembered'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2], kinds = async () => (await nodes(p)).map((n) => n.type);
    const drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    await p.keyboard.press('r'); await drag([0, 0], [40, 20]); let n = await nodes(p); assert.deepEqual([n[0].type, n[0].w, n[0].h, n[0].fill, n[0].stroke.color], ['rect', 40, 20, null, '#000000'], 'a new shape is a line, so that what lies on it is seen'); const esc = () => p.keyboard.press('Escape');
    assert.equal(await st(p, () => window.__draft.S.tool), 'select');
    await esc(); await p.keyboard.press('o'); await p.mouse.click(...at(60, 0)); n = await nodes(p); assert.deepEqual([n[1].type, n[1].w, n[1].h], ['ellipse', 40, 40], 'a tap places an ellipse');
    await esc(); await p.keyboard.press('l'); await drag([0, 60], [50, 60]); n = await nodes(p); assert.deepEqual(n[2].anchors.map((a) => [a.x, a.y]), [[0, 60], [50, 60]]); assert.equal(n[2].name, 'Line 1');
    await esc(); await p.keyboard.press('p'); for (const q of [[120, 0], [160, 0], [140, 30], [120, 0]]) await p.mouse.click(...at(...q));
    n = await nodes(p); assert.equal(n[3].type, 'path'); assert.equal(n[3].closed, true, 'tapping the first point closes the pen path'); assert.equal(n[3].anchors.length, 3);
    await esc(); await p.keyboard.press('Shift+P'); await p.mouse.move(...at(0, 100)); await p.mouse.down(); for (let i = 1; i <= 30; i++) { const a = (i / 30) * Math.PI; await p.mouse.move(...at(40 - 40 * Math.cos(a), 100 - 25 * Math.sin(a))); } await p.mouse.up();
    n = await nodes(p); assert.equal(n[4].type, 'path'); assert.ok(n[4].anchors.length >= 3 && n[4].anchors.length < 30, `the pencil keeps ${n[4].anchors.length} smooth points`); assert.ok(n[4].anchors.some((a) => a.ox !== undefined), 'and curves through them');
    await esc(); await p.keyboard.press('t'); await p.mouse.click(...at(120, 60)); await p.waitForSelector('#ted:not([hidden])'); await p.keyboard.type('Section A'); await p.keyboard.press('Escape');
    n = await nodes(p); assert.deepEqual([n[5].type, n[5].text], ['text', 'Section A']); assert.ok(n[5].w > 0 && n[5].h > 0); await shot('shapes');
    await esc(); await p.mouse.click(...at(20, 10)); assert.deepEqual(await st(p, () => [...window.__draft.S.sel]), [n[0].id]);
    await p.keyboard.press('Control+Shift+F'); await p.waitForSelector('#boxcard:not([hidden])'); await p.click('#bx-fillon'); await p.fill('#bx-sw', '2'); await p.press('#bx-sw', 'Enter');
    n = await nodes(p); assert.equal(n[0].fill.color, '#c9ced4', 'a fill added'); assert.equal(n[0].stroke.width, 2, 'and its line set to 2 mm'); await p.press('#bx-sw', 'Escape');
    await p.keyboard.press('r'); await drag([0, 140], [20, 150]); n = await nodes(p); assert.equal(n.at(-1).stroke.width, 2, 'the next rectangle starts in the style last used');
    await esc(); await p.mouse.dblclick(...at(25, 60)); assert.equal(await st(p, () => window.__draft.S.edit), n[2].id, 'a double click on a line edits its points');
    await drag([50, 60], [50, 80]); n = await nodes(p); assert.deepEqual([n[2].anchors[1].x, n[2].anchors[1].y], [50, 80], 'a point dragged');
    await p.keyboard.press('Escape'); await p.keyboard.press('Control+z'); n = await nodes(p); assert.equal(n[2].anchors[1].y, 60, 'and undone');
    await ok(t); await t.c.close();
  },
  async 'desktop: a hole has one size, several take it each, Ctrl+S takes what is typed, and a PDF has Polish letters'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { const d = window.__draft, e = (x) => ({ op: 'add_shape', page: d.S.page, kind: 'ellipse', x, y: 10, w: 10, h: 10, stroke: { color: '#000000', width: 0.35 } }); d.S.cam = { x: -150, y: -10, z: 2 }; d.change([e(10), e(50)]); d.S.sel = new Set([d.page().nodes[0].id]); d.runAction('size'); });
    await p.waitForSelector('#boxcard:not([hidden])'); assert.equal(await p.textContent('#bx-wf span'), 'Diameter'); assert.equal(await p.isHidden('#bx-hf'), true); await shot('diameter');
    await p.fill('#bx-w', '6.5'); await p.press('#bx-w', 'Enter'); let n = await nodes(p); assert.deepEqual([n[0].x, n[0].w, n[0].h], [11.75, 6.5, 6.5]);
    await p.press('#bx-w', 'Escape'); await p.keyboard.press('Control+a'); await p.keyboard.press('Enter'); await p.waitForSelector('#boxcard:not([hidden])'); assert.equal(await p.textContent('#bx-wf span'), 'Diameter each');
    await p.fill('#bx-w', '8'); await p.press('#bx-w', 'Control+s'); await p.waitForFunction(() => /Saved on this device/.test(document.querySelector('#note').textContent)); n = await nodes(p); assert.deepEqual(n.map((q) => [q.x, q.w, q.h]), [[11, 8, 8], [51, 8, 8]]); await p.press('#bx-w', 'Escape');
    await p.keyboard.press('Escape'); await p.keyboard.press('t'); const cvb = await p.locator('#cv').boundingBox(); await p.mouse.click(cvb.x + 340, cvb.y + 120); await p.waitForSelector('#ted:not([hidden])'); await p.keyboard.type('Łożysko'); await p.keyboard.press('Escape'); await p.keyboard.press('Control+p'); await p.waitForSelector('#files:not([hidden])');
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#note .link')]), pdf = fs.readFileSync(await d.path()).toString('latin1'); assert.match(pdf, /\/ImageMask true/); assert.match(await p.textContent('#note'), /"Łożysko" is drawn as a picture/); await shot('polish');
    await ok(t); await t.c.close();
  },
  async 'desktop: shapes combine, line up and space out; a line snaps to a corner and takes a typed length and angle'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2], esc = () => p.keyboard.press('Escape');
    const drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    await p.keyboard.press('r'); await drag([0, 0], [40, 20]); await esc(); await p.keyboard.press('r'); await drag([20, 10], [60, 40]); await esc();
    await p.keyboard.press('Control+a'); await p.keyboard.press('Control+Alt+KeyU'); let n = await nodes(p);
    assert.deepEqual([n.length, n[0].type, n[0].name], [1, 'path', 'Union 1'], 'Ctrl+Alt+U makes one shape'); await shot('union');
    await p.keyboard.press('Control+z'); assert.equal((await nodes(p)).length, 2); await p.keyboard.press('Control+a'); await p.keyboard.press('Alt+KeyW');
    n = await nodes(p); assert.deepEqual(n.map((q) => q.y), [0, 0], 'Alt+W lines the tops up');
    await esc(); await p.keyboard.press('r'); await drag([100, 0], [110, 10]); await esc(); await p.keyboard.press('Control+a'); await p.keyboard.press('Alt+Shift+KeyH');
    n = await nodes(p); assert.deepEqual(n.map((q) => q.x), [0, 50, 100], 'Alt+Shift+H spaces them evenly');
    await esc(); await p.mouse.click(...at(105, 5)); await p.keyboard.press('Enter'); await p.waitForSelector('#boxcard:not([hidden])'); await p.fill('#bx-w', '33'); await p.press('#bx-w', 'Enter'); await p.press('#bx-w', 'Escape');
    assert.equal((await nodes(p))[2].w, 33); await esc();
    await p.keyboard.press('l'); await drag([134, 11], [160, 40]); n = await nodes(p); assert.deepEqual([n[3].anchors[0].x, n[3].anchors[0].y], [133, 10], 'the line starts on the corner, not the grid');
    await p.keyboard.press('Enter'); await p.waitForSelector('#bx-line:not([hidden])'); await p.fill('#bx-len', '50'); await p.press('#bx-len', 'Enter'); await p.fill('#bx-ang', '90'); await p.press('#bx-ang', 'Enter');
    n = await nodes(p); const [a, z] = n[3].anchors; assert.ok(Math.abs(z.x - 133) < 1e-9 && Math.abs(z.y + 40) < 1e-9, `a 50 mm line straight up from 133,10 ends at ${z.x},${z.y}`); void a; await shot('line');
    await ok(t); await t.c.close();
  },
  async 'desktop: a line is trimmed back to a rectangle, the rectangle offset, and a pen corner rounded'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2], esc = () => p.keyboard.press('Escape');
    const drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    await p.keyboard.press('r'); await drag([0, 0], [40, 20]); await esc(); await p.keyboard.press('l'); await drag([-10, 10], [60, 10]); await esc();
    await p.keyboard.press('Shift+T'); await p.mouse.click(...at(50, 10)); let n = await nodes(p);
    assert.deepEqual(n[1].anchors.map((a) => [a.x, a.y]), [[-10, 10], [40, 10]], 'the overhang past the rectangle is cut away'); await esc();
    assert.equal(await st(p, () => window.__draft.S.tool), 'select');
    await p.mouse.click(...at(20, 3)); await p.keyboard.press('Control+Alt+KeyO'); await p.waitForSelector('#bx-off:not([hidden])'); await p.fill('#bx-offby', '2'); await p.press('#bx-offby', 'Enter');
    n = await nodes(p); assert.deepEqual([n[1].type, n[1].x, n[1].w, n[1].radius], ['rect', -2, 44, 2], 'a 2 mm offset copy with rounded corners'); await p.press('#bx-offby', 'Escape'); await esc();
    await p.keyboard.press('p'); for (const q of [[100, 0], [120, 0], [120, 20]]) await p.mouse.click(...at(...q)); await p.keyboard.press('Enter'); await esc();
    await p.mouse.dblclick(...at(120, 15)); assert.ok(await st(p, () => !!window.__draft.S.edit), 'editing the pen path');
    await p.mouse.click(...at(120, 0)); await p.keyboard.press('Control+Alt+KeyF'); await p.waitForSelector('#bx-fil:not([hidden])'); await p.fill('#bx-filr', '5'); await p.press('#bx-filr', 'Enter');
    n = await nodes(p); const pen = n.at(-1); assert.equal(pen.anchors.length, 4, 'the corner became an arc'); assert.deepEqual([pen.anchors[1].x, pen.anchors[2].y], [115, 5]); await shot('trim-offset-fillet');
    await ok(t); await t.c.close();
  },
  async 'desktop: with Shift a line is level and lands on the grid; the offset of a long outline is worked out beside the page, and can be stopped'() {
    const t = await open(), { p, shot } = t; if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; }); const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2];
    await p.keyboard.press('l'); await p.mouse.move(...at(0, 20)); await p.mouse.down(); await p.keyboard.down('Shift'); await p.mouse.move(...at(83, 22), { steps: 6 }); await p.mouse.up(); await p.keyboard.up('Shift'); let n = await nodes(p); assert.deepEqual(n[0].anchors.map((a) => [a.x, a.y]), [[0, 20], [80, 20]]);
    await st(p, () => { // a flower of thousands of points, each a little off
      const d = window.__draft; let s = 5; const R = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }, anchors = Array.from({ length: 6000 }, (_, i) => { const a = (-i / 6000) * 2 * Math.PI, r = 60 + 8 * Math.sin(5 * a) + (R() - 0.5) * 0.1; return { x: 100 + r * Math.cos(a), y: 120 + r * Math.sin(a) }; });
      const id = d.change([{ op: 'add_shape', page: d.S.page, kind: 'path', closed: true, anchors, stroke: { color: '#000000', width: 0.35 } }]).steps[0].op.id; d.S.sel = new Set([id]); d.runAction('offset');
    });
    await p.waitForSelector('#bx-off:not([hidden])'); await p.fill('#bx-offby', '3'); await p.press('#bx-offby', 'Enter'); await p.waitForFunction(() => /Working on the offset/.test(document.querySelector('#note').textContent)); await shot('offset-working'); await p.click('#note .link'); assert.match(await p.textContent('#note'), /Nothing was offset/); assert.equal((await nodes(p)).length, 2);
    await p.fill('#bx-offby', '0.5'); await p.press('#bx-offby', 'Enter'); await p.waitForFunction(() => window.__draft.page().nodes.length === 3 || document.querySelector('#note').classList.contains('bad'), null, { timeout: 45000 }); assert.equal((await nodes(p)).length, 3, await p.textContent('#note')); await ok(t); await t.c.close();
  },
  async 'desktop: a line ends on the side of a plate, off the grid; one layer is shown by itself, and the rest is out of reach until all are shown'() {
    const t = await open(), { p, shot } = t; if (await p.isHidden('#layers')) await p.keyboard.press('Alt+Digit1');
    await st(p, () => { const d = window.__draft, r = (x, w) => ({ op: 'add_shape', page: d.S.page, kind: 'rect', x, y: 0, w, h: 47, stroke: { color: '#000000', width: 0.35 } }); d.S.cam = { x: -150, y: -60, z: 3 }; d.change([r(0, 83), r(120, 40)]); d.S.sel.clear(); });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 3, cvb.y + (y + 60) * 3], drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    await p.keyboard.press('l'); await drag([40, 20], [82.6, 20.4]); let n = await nodes(p); assert.deepEqual(n[2].anchors.map((a) => [a.x, a.y]), [[40, 20], [83, 20]]); await p.keyboard.press('Escape');
    await p.click('#ltree [aria-label="Show only Rectangle 1"]'); await p.waitForSelector('#scope:not([hidden])'); assert.match(await p.textContent('#scope'), /Only Rectangle 1\s*Show all/); await shot('only-one');
    await p.mouse.click(...at(120, 20)); assert.equal(await st(p, () => window.__draft.S.sel.size), 0, 'what is out of sight is not picked'); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); n = await nodes(p); assert.deepEqual(n.map((q) => q.name), ['Rectangle 2', 'Line 1'], 'nor deleted');
    await p.keyboard.press('Control+z'); await p.click('#ltree [aria-label="Show only Rectangle 1"]'); await p.click('#scope button'); assert.equal(await p.isHidden('#scope'), true); await p.mouse.click(...at(120, 20)); assert.equal(await st(p, () => window.__draft.S.sel.size), 1); await ok(t); await t.c.close();
  },
  async 'desktop: SVG, DXF and pasted SVG come in; every export downloads; a drawing is saved, replaced, opened and undone'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><rect width="40" height="20" rx="2" fill="#3366cc"/><circle cx="10" cy="10" r="5" fill="#fff"/><path d="M20 5h15v10H20z" fill="none" stroke="#000"/><image href="a.png" width="1" height="1"/></svg>';
    await p.setInputFiles('#fpick', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    await count(p, 1); let n = await nodes(p); assert.deepEqual([n.length, n[0].type, n[0].name, n[0].children.map((q) => q.type)], [1, 'group', 'logo', ['rect', 'ellipse', 'path']]);
    assert.equal(await p.textContent('#dname'), 'logo', 'a drawing without a name takes that of its first file'); assert.match(await p.textContent('#note'), /logo brought in: 3 shapes\. Left out or changed: 1 × pictures/); const r0 = n[0].children[0]; assert.deepEqual([r0.w, r0.h, r0.radius], [40, 20, 2], 'true size, in millimetres');
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '30', '21', '0', '0', 'CIRCLE', '8', '0', '10', '15', '20', '10', '40', '5', '0', 'ENDSEC', '0', 'EOF'].join('\n');
    await p.setInputFiles('#fpick', { name: 'plate.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) }); await count(p, 2); n = await nodes(p);
    assert.deepEqual([n.length, n[1].name, n[1].children.map((q) => q.type)], [2, 'plate', ['path', 'ellipse']]);
    await st(p, () => { const dt = new DataTransfer(); dt.setData('text/plain', '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt })); });
    n = await nodes(p); assert.deepEqual([n.length, n[2].name], [3, 'Pasted SVG']);
    await p.click('#pn'); await p.waitForSelector('#files:not([hidden])'); await p.fill('#fname', 'Bracket'); await p.press('#fname', 'Enter'); assert.equal(await p.textContent('#dname'), 'Bracket');
    assert.equal(await p.inputValue('#xwhat'), 'page', 'what has just come in is picked, and the whole page goes out all the same'); await shot('files');
    const got = {};
    for (const k of ['svg', 'dxf', 'pdf', 'png']) { const [d] = await Promise.all([p.waitForEvent('download'), p.click(`[data-act=x-${k}]`)]); got[k] = [d.suggestedFilename(), fs.readFileSync(await d.path())]; }
    assert.deepEqual(Object.values(got).map((g) => g[0]), ['Bracket.svg', 'Bracket.dxf', 'Bracket.pdf', 'Bracket.png']);
    assert.match(got.svg[1].toString(), /^<\?xml[\s\S]*<svg[^>]+width="[\d.]+mm"/); assert.match(got.dxf[1].toString(), /AC1009[\s\S]*EOF\n$/); assert.equal(got.pdf[1].subarray(0, 8).toString(), '%PDF-1.4'); assert.equal(got.png[1].readUInt32BE(0), 0x89504e47);
    const pw = got.png[1].readUInt32BE(16); assert.ok(pw > 400, `a 300 dpi picture of a drawing some 40 mm wide or more is ${pw} px wide`);
    const [sd] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=f-save]')]); assert.equal(sd.suggestedFilename(), 'Bracket.alloy-draft'); const saved = fs.readFileSync(await sd.path());
    if (await p.isHidden('#files')) await p.click('#pn'); await p.click('[data-act=f-new]'); await count(p, 0); assert.match(await p.textContent('#note'), /Your last drawing is in Recent drawings/);
    await p.click('#pn'); await p.waitForSelector('#f-recent:not([hidden])'); assert.match(await p.textContent('#f-list'), /Bracket/); await shot('recent'); await p.click('#pn');
    await p.setInputFiles('#fpick', { name: 'Bracket.alloy-draft', mimeType: 'application/json', buffer: saved }); await count(p, 3); n = await nodes(p);
    assert.deepEqual([n.length, await p.textContent('#dname')], [3, 'Bracket'], 'the saved drawing opens whole');
    await p.keyboard.press('Control+z'); assert.equal((await nodes(p)).length, 0, 'Undo takes the open back'); await p.keyboard.press('Control+z'); assert.equal((await nodes(p)).length, 3, 'and the new drawing');
    await p.setInputFiles('#fpick', { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); await p.waitForFunction(() => /opens/.test(document.querySelector('#note').textContent)); assert.match(await p.textContent('#note'), /opens \.alloy-draft, Figma, SVG and DXF/);
    await shot('imported'); await ok(t); await t.c.close();
  },
  async 'desktop: dimensions drive sizes, a parameter drives a dimension, lines are made level, and a clash is refused in words'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2], esc = () => p.keyboard.press('Escape');
    const drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    const cons = () => st(p, () => window.__draft.page().constraints || []);
    await p.keyboard.press('r'); await drag([0, 0], [40, 20]); await p.keyboard.press('Shift+D');
    await p.waitForSelector('#dpop:not([hidden])'); assert.equal((await cons()).length, 2, 'Shift+D dimensions the width and the height');
    await p.fill('#dp-val', '60'); await p.press('#dp-val', 'Enter'); assert.equal((await nodes(p))[0].w, 60, 'typing 60 makes it 60 mm wide');
    await p.press('#dp-val', 'Escape'); await p.keyboard.press('Alt+Digit2'); await p.waitForSelector('#params:not([hidden])'); await p.fill('#pn-new', 'w'); await p.fill('#pe-new', '45'); await p.click('[data-act=p-add]');
    assert.deepEqual(await st(p, () => window.__draft.S.doc.params), [{ name: 'w', expr: '45' }]);
    const k = (await cons())[0];
    await p.evaluate((id) => window.__draft.change([{ op: 'set_constraint', page: window.__draft.S.page, id, expr: 'w' }]), k.id); assert.equal((await nodes(p))[0].w, 45);
    await p.fill('[data-param=w]', '50'); await p.press('[data-param=w]', 'Enter'); await p.waitForFunction(() => window.__draft.page().nodes[0].w === 50); await shot('dimensions');
    await esc(); await esc(); await p.mouse.click(...at(25, 3)); await p.keyboard.press('Enter'); await p.waitForSelector('#boxcard:not([hidden])');
    assert.match(await p.textContent('#bx-clist'), /50 mm distance on Rectangle 1/); await p.fill('#bx-w', '70'); await p.press('#bx-w', 'Enter');
    assert.equal((await nodes(p))[0].w, 50, 'the width stays with its dimension'); assert.match(await p.textContent('#note'), /follows w[\s\S]*Change the dimension/); assert.equal(await p.inputValue('#bx-w'), '50', 'and the field shows it'); await p.press('#bx-w', 'Escape'); await esc(); await esc();
    await p.keyboard.press('l'); await drag([100, 0], [140, 8]); await p.keyboard.press('Shift+H'); const ln = (await nodes(p))[1].anchors; assert.ok(Math.abs(ln[0].y - ln[1].y) < 1e-9, `Shift+H makes the line level: ${ln[0].y}, ${ln[1].y}`);
    await esc(); await p.keyboard.press('d'); await p.mouse.click(...at(...[ln[0].x, ln[0].y])); await p.mouse.click(...at(...[ln[1].x, ln[1].y]));
    const dims = (await cons()).filter((c) => c.type === 'distance'); assert.equal(dims.length, 3, 'the Dimension tool measured the line'); assert.equal(dims[2].axis, 'x', 'a level line gets an across dimension');
    await p.press('#dp-val', 'Escape'); await p.keyboard.press('Control+z'); assert.equal((await cons()).filter((c) => c.type === 'distance').length, 2, 'undo takes it back');
    await ok(t); await t.c.close();
  },
  async 'desktop: the Ask bar sends the drawing to the model the person set up, and its answer lands as one undoable change'() {
    const t = await open(), { p, shot } = t; let sent = null;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await p.route('https://api.anthropic.com/v1/messages', (route) => { if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors }); sent = route.request(); route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ explanation: 'Added a 30 mm square.', ops: [{ op: 'add_shape', kind: 'rect', x: 0, y: 0, w: 30, h: 30, fill: { color: '#336699', opacity: 1 }, name: 'Square' }] }) }] }) }); });
    await p.keyboard.press('Slash'); await p.waitForSelector('#ask:not([hidden])'); await p.fill('#askin', 'add a 30 mm square'); await p.press('#askin', 'Enter');
    await p.waitForSelector('#sheet:not([hidden])'); assert.match(await p.textContent('#note'), /add your key in Settings/, 'no key yet: Settings opens');
    await p.selectOption('#ai-prov', 'anthropic'); await p.fill('#ai-key', 'test-key'); await p.press('#ai-key', 'Enter'); await p.click('#set');
    await p.click('#askin'); await p.press('#askin', 'Enter'); await p.waitForFunction(() => window.__draft.page().nodes.length === 1, null, { timeout: 5000 });
    const n = (await nodes(p))[0]; assert.deepEqual([n.type, n.w, n.name], ['rect', 30, 'Square']); assert.match(await p.textContent('#note'), /Added a 30 mm square/);
    assert.equal(sent.headers()['x-api-key'], 'test-key', 'the key goes only to the provider'); assert.match(sent.postData(), /THE DRAWING/);
    assert.equal(await st(p, () => window.__draft.S.doc.pages[0].nodes.length), 1); await shot('ask');
    await p.press('#askin', 'Escape'); await p.keyboard.press('Control+z'); assert.equal((await nodes(p)).length, 0, 'one undo takes the whole answer back');
    assert.deepEqual(t.bad, []); assert.deepEqual([...new Set(t.out)], ['https://api.anthropic.com/v1/messages'], 'the only request is the one to the provider the person chose'); await t.c.close();
  },
  async 'phone: press and hold opens the menu and lifting the finger leaves it open; a sheet stands in place of the tools; the keys stay down'() {
    const t = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), { p, shot } = t; await st(p, () => { const d = window.__draft; d.change([{ op: 'add_shape', page: d.S.page, kind: 'rect', x: 20, y: 60, w: 60, h: 40, fill: { color: '#c9ced4', opacity: 1 } }], { quiet: true }); d.S.cam = { x: -10, y: -10, z: 2 }; });
    await p.tap('#toolsb'); await p.waitForSelector('#tmenu'); await shot('phone-tools'); await p.tap('#tmenu [data-tool=ellipse]'); assert.equal(await st(p, () => window.__draft.S.tool), 'ellipse'); assert.equal((await p.textContent('#toolsb')).trim(), 'Ellipse'); await p.tap('[data-tool=select]');
    const at = [(await screenOf(p, 'x', 50)), (await screenOf(p, 'y', 80))]; await p.touchscreen.tap(...at); await p.waitForSelector('#selrow:not([hidden])'); const row = await p.locator('#selrow').boundingBox(), tools = await p.locator('#tbar').boundingBox(); assert.ok(row.x >= 0 && row.x + row.width <= 390 && row.y + row.height <= tools.y, 'the choices are whole and above the tools');
    await p.tap('#selrow [data-action=size]'); await p.waitForSelector('#boxcard:not([hidden])'); assert.equal(await st(p, () => document.activeElement === document.body), true, 'no field takes the keyboard'); assert.equal(await p.isVisible('#tbar'), false); const card = await p.locator('#boxcard').boundingBox(), low = await screenOf(p, 'y', 100); assert.ok(low <= card.y, `the shape ends at ${low}, above the card at ${card.y}`); await shot('phone-card'); await p.tap('[data-act=bx-close]'); assert.equal(await p.isVisible('#tbar'), true);
    const was = await nodes(p), at2 = [(await screenOf(p, 'x', 50)), (await screenOf(p, 'y', 80))], cdp = await t.c.newCDPSession(p), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }); await touch('touchStart', [at2]); await p.waitForSelector('#cmenu'); await touch('touchEnd', []); await p.waitForTimeout(400);
    assert.equal(await p.locator('#cmenu').count(), 1, 'the menu stays'); assert.deepEqual(await nodes(p), was, 'and nothing in it was pressed'); await shot('phone-menu'); await ok(t); await t.c.close();
  },
  async 'phone: taps pick several shapes, their style is changed together, and the colour tags are one row'() {
    const t = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), { p, shot } = t; await st(p, () => { const d = window.__draft, s = (x, color) => ({ op: 'add_shape', page: d.S.page, kind: 'rect', x, y: 60, w: 30, h: 30, fill: { color, opacity: 1 } }); d.change([s(10, '#c9ced4'), s(60, '#e8c27a'), s(110, '#c9ced4')], { quiet: true }); d.S.cam = { x: -10, y: -10, z: 2 }; d.S.sel.clear(); });
    const tap = async (x) => p.touchscreen.tap(await screenOf(p, 'x', x), await screenOf(p, 'y', 75)); await tap(25); await p.tap('#selrow [data-action=several]'); await p.waitForSelector('#scope:not([hidden])'); await tap(75); await tap(125); await tap(75); assert.equal(await p.textContent('#scope-n'), '2 picked'); await tap(75); await shot('phone-several');
    await p.tap('#selrow [data-action=style]'); await p.waitForSelector('#boxcard:not([hidden])'); assert.equal(await p.getAttribute('#bx-fillhex', 'placeholder'), 'Mixed'); await p.fill('#bx-fillhex', 'teal'); await p.press('#bx-fillhex', 'Enter'); assert.ok((await nodes(p)).every((n) => n.fill.color === '#008080')); await shot('phone-style'); await p.tap('[data-act=bx-close]'); await p.tap('#scope button'); assert.equal(await st(p, () => window.__draft.S.sel.size), 3);
    await p.tap('#selrow [data-action=more]'); await p.waitForSelector('#cmenu'); const tops = await p.locator('#cmenu .mtags button').evaluateAll((l) => l.map((b) => Math.round(b.getBoundingClientRect().top))); assert.equal(tops.length, 8); assert.equal(new Set(tops).size, 1, 'one row of tags'); await shot('phone-menu-several'); await ok(t); await t.c.close();
  },
  async 'desktop: a shape is placed, moved and sized with the keyboard alone'() {
    const t = await open(), { p } = t; await p.keyboard.press('r'); await p.keyboard.press('Enter'); let n = await nodes(p); assert.equal(n.length, 1, 'Enter puts it in the middle of the view'); const x = n[0].x; await p.keyboard.press('ArrowRight'); assert.ok(Math.abs((await nodes(p))[0].x - x - 1) < 1e-9); await p.keyboard.press('Enter'); await p.waitForSelector('#boxcard:not([hidden])'); await p.keyboard.type('25'); await p.keyboard.press('Enter'); n = await nodes(p); assert.equal(n[0].w, 25); await p.keyboard.press('Escape');
    await p.focus('#set'); await p.keyboard.press('Enter'); await p.waitForSelector('#sheet:not([hidden])'); assert.equal(await st(p, () => !!document.activeElement.closest('#sheet')), true); await p.keyboard.press('Escape'); assert.equal(await p.isHidden('#sheet'), true); assert.equal(await st(p, () => document.activeElement.id), 'set', 'the card gives the keyboard back'); await ok(t); await t.c.close();
  },
  async 'desktop: the inspector stands beside the tools, clear of the bars, and the shape stays in view; a switch that is off has a track in both themes'() {
    for (const [w, h] of [[1024, 768], [1280, 720], [1920, 1080]]) {
      const t = await open({ viewport: { width: w, height: h } }), { p, shot } = t, box = (q) => p.locator(q).boundingBox(), meet = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
      await st(p, () => { const d = window.__draft, r = document.querySelector('#tbar').getBoundingClientRect(); d.S.cam = { x: 0, y: 0, z: 2 }; d.change([{ op: 'add_shape', page: d.S.page, kind: 'rect', x: (r.left - 22 - 160) / 2, y: 60, w: 60, h: 40, fill: { color: '#c9ced4', opacity: 1 } }], { quiet: true }); d.S.sel = new Set([d.page().nodes[0].id]); d.runAction('size'); }); await p.waitForTimeout(100);
      const n = (await nodes(p))[0], x = await screenOf(p, 'x', n.x + n.w), card = await box('#boxcard'); assert.ok(x <= card.x, `${w}: the shape ends at ${x}, left of the card at ${card.x}`); for (const q of ['#tbar', '#bot', '#hr', '#hl', '#layers', '#selrow']) if (await p.isVisible(q)) assert.ok(!meet(card, await box(q)), `${w}: the card and ${q}`); await shot(`inspector-${w}`);
      await p.click('#set'); assert.equal(await p.isVisible('#boxcard'), false, 'one card at the right'); await p.click('#theme'); for (const light of [1, 2]) { const on = await p.getAttribute('#snapb2', 'aria-checked'); if (on === 'true') await p.click('#snapb2'); await p.waitForTimeout(200); const [track, field] = await st(p, () => [getComputedStyle(document.querySelector('#snapb2'), '::before').backgroundColor, getComputedStyle(document.querySelector('#gsize2')).backgroundColor]); assert.match(track, /^rgb\(/, `a solid track, got ${track}`); const dark = await st(p, () => !document.body.classList.contains('light')); assert.match(field, dark ? /rgba\(2\d\d/ : /rgba\(\d\d,/, `the field is made from the ink of its theme: ${field}`); await p.click('#theme'); void light; }
      await shot(`settings-${w}`); await ok(t); await t.c.close();
    }
  },
  async 'phone: the file sheet fits the screen and opens from the drawing name'() {
    const t = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), { p, shot } = t;
    await p.tap('#pn'); await p.waitForSelector('#files:not([hidden])'); const r = await p.locator('#files').boundingBox();
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 390 && r.y + r.height <= 844, `the sheet sits inside the screen: ${JSON.stringify(r)}`);
    assert.equal(await st(p, () => getComputedStyle(document.querySelector('#fname')).fontSize), '16px', 'no zoom when the name field takes focus'); await shot('phone-files');
    await ok(t); await t.c.close();
  },
  async 'two windows: the one behind never saves over the other; both drawings are kept'() {
    const a = await open(), b2 = await open({}, a.c), add = (p, x) => p.evaluate((q) => { const d = window.__draft; d.change([{ op: 'add_shape', page: d.S.page, kind: 'rect', x: q, y: 0, w: 10, h: 10, fill: { color: '#c9ced4', opacity: 1 } }]); }, x);
    await add(a.p, 0); await b2.p.waitForFunction(() => window.__draft.page().nodes.length === 1, null, { timeout: 8000 }); // nothing of its own is unsaved there, so it shows the newer drawing
    await b2.p.evaluate(() => { const d = window.__draft; d.work.flush(); }); await Promise.all([add(a.p, 20), add(b2.p, 40)]); await a.p.waitForTimeout(1200); const asked = []; for (const t of [a, b2]) { await t.p.bringToFront(); await t.p.evaluate(() => window.dispatchEvent(new Event('focus'))); if (await t.p.evaluate(() => document.querySelector('#dlg').open)) asked.push(t); }
    assert.equal(asked.length, 1, 'one of the two is asked'); await asked[0].shot('two-windows'); assert.equal(await asked[0].p.textContent('#pstate'), 'Not saved'); await asked[0].p.click('#dlg-a button:has-text("Show the newer one")'); await asked[0].p.waitForFunction(() => !document.querySelector('#dlg').open);
    await asked[0].p.click('#pn'); await asked[0].p.waitForSelector('#f-recent:not([hidden])'); assert.equal(await asked[0].p.locator('#f-list .rec').count(), 1, 'the other drawing is in Recent drawings'); await ok(a); await ok(b2); await a.c.close();
  },
  async 'a drawing that cannot be saved says so, and says so until it can'() {
    const t = await open(), { p, shot } = t; await p.evaluate(() => { window.realPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function put() { throw new DOMException('full', 'QuotaExceededError'); }; const d = window.__draft; d.change([{ op: 'add_guide', page: d.S.page, axis: 'x', pos: 10 }]); });
    await p.waitForFunction(() => document.querySelector('#pstate').textContent === 'Not saved'); assert.match(await p.textContent('#note'), /no room/); await p.click('#pn'); assert.match(await p.textContent('#f-warn'), /no room[\s\S]*Save a copy/); await shot('not-saved');
    await p.evaluate(() => { IDBObjectStore.prototype.put = window.realPut; const d = window.__draft; d.change([{ op: 'add_guide', page: d.S.page, axis: 'x', pos: 20 }]); }); await p.waitForFunction(() => document.querySelector('#pstate').textContent === 'Draft'); assert.equal(await p.isHidden('#f-warn'), true); await ok(t); await t.c.close();
  },
  async 'desktop: layers are copied, cut and pasted with the keys, and turned, mirrored and dropped into a frame'() {
    const t = await open(), { p, shot } = t; if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await p.evaluate(() => { const d = window.__draft, page = d.S.page, fill = { color: '#c9ced4', opacity: 1 }; d.change([{ op: 'add_frame', page, x: 100, y: 0, w: 100, h: 100 }, { op: 'add_shape', page, kind: 'rect', x: 0, y: 0, w: 40, h: 20, fill }]); d.S.cam = { x: -150, y: -40, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 40) * 2]; await p.mouse.click(...at(20, 10)); await p.keyboard.press('Control+c'); await p.waitForTimeout(250); await p.keyboard.press('Control+v'); await count(p, 3); let n = await nodes(p); assert.deepEqual([n[2].x, n[2].w], [10, 40], 'a grid step beside the first');
    await p.keyboard.press('Control+x'); await count(p, 2); await p.waitForTimeout(250); await p.keyboard.press('Control+v'); await count(p, 3); await p.keyboard.press('Delete'); await count(p, 2);
    await p.mouse.click(...at(20, 10)); await p.evaluate(() => window.__draft.runAction('turn-right')); n = await nodes(p); assert.deepEqual([n[1].w, n[1].h], [20, 40]); await p.mouse.move(...at(20, 10)); await p.mouse.down(); await p.mouse.move(...at(150, 50), { steps: 8 }); await shot('into-frame'); await p.mouse.up(); n = await nodes(p); assert.equal(n.length, 1); assert.equal(n[0].children.length, 1, 'dropped on the frame, it is in the frame');
    await ok(t); await t.c.close();
  },
  async 'the bars fit: nothing overlaps or is cut off on phones, on a phone on its side and on a tablet'() {
    for (const [w, h] of [[320, 568], [375, 667], [390, 844], [667, 375], [844, 390], [768, 1024], [1024, 768]]) {
      const t = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), { p, shot } = t, box = async (q) => p.locator(q).boundingBox(), [hl, hr, tb, bot] = [await box('#hl'), await box('#hr'), await box('#tbar'), await box('#bot')], name = `${w} × ${h}`, meet = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
      assert.ok(!meet(hl, hr), `${name}: the header's two parts`); assert.ok(!meet(hr, tb) && !meet(hl, tb), `${name}: the tools and the header`); assert.ok(!meet(tb, bot), `${name}: the tools and the page bar`); for (const r of [hl, hr, tb, bot]) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= w + 0.5 && r.y + r.height <= h + 0.5, `${name}: ${JSON.stringify(r)} is on the screen`);
      const cut = await p.evaluate(() => ['#tbar', '#bot', '#hr'].filter((q) => { const e = document.querySelector(q); return e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1; })); assert.deepEqual(cut, [], `${name}: every control is in view`); await shot(`bars-${w}x${h}`);
      await p.tap('#pn'); await p.waitForSelector('#files:not([hidden])'); const f = await box('#files'); assert.ok(f.y >= 0 && f.y + f.height <= h + 0.5 && f.x + f.width <= w + 0.5, `${name}: the File sheet is on the screen`); await shot(`file-${w}x${h}`); await ok(t); await t.c.close();
    }
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(TESTS)) { try { await fn(); console.log('ok -', name); } catch (e) { failed++; console.log('not ok -', name, '\n', e.stack); } }
await b.close(); srv.close(); process.exit(failed ? 1 : 0);
