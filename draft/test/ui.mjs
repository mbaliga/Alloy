// The built app in a real browser engine, on a desktop and a phone: a guide is pulled out of a ruler, typed, locked and undone;
// units, the grid and the zoom change; the theme switches; the drawing survives a reload; frames are drawn, moved with snapping,
// sized by a handle and by typing, duplicated, grouped, ungrouped from the menu at the cursor and deleted; rectangles, ellipses,
// lines, pen paths, pencil strokes and text are drawn, styled and edited; shapes are combined, lined up and spaced out, a line snaps
// to a corner and takes a typed length and angle; a line is trimmed, a rectangle offset and a corner rounded; nothing leaves the browser.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome node test/ui.mjs [--shots dir]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
const page = new URL('../dist/index.html', import.meta.url), shots = process.argv.includes('--shots') ? process.argv.at(-1) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
let chromium; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch { console.error('Playwright is not installed. Set PLAYWRIGHT to its index.mjs'); process.exit(process.env.CI ? 1 : 0); }
const srv = http.createServer((q, r) => { if (q.url !== '/') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/html' }); r.end(fs.readFileSync(page)); });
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
    assert.equal((await guides(p)).length, 0, 'dragged back onto its ruler, the guide goes'); await p.click('#note a'); assert.equal((await guides(p)).length, 1, 'and Undo in the note brings it back');
    await ok(t); await t.c.close();
  },
  async 'desktop: units, grid size, zoom and theme; the rulers follow; the drawing survives a reload'() {
    const t = await open(), { p, shot, c } = t;
    await p.selectOption('#units', 'in'); assert.equal(await p.textContent('#corner'), 'in'); assert.equal(await p.inputValue('#gsize'), '0.3937');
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
    await p.waitForTimeout(100); const at = await st(p, () => { const r = document.querySelector('[data-act=addpage]').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && e.closest('[data-act]') ? e.closest('[data-act]').dataset.act : e && e.outerHTML.slice(0, 80); });
    assert.equal(at, 'addpage', 'nothing covers Add a page');
    await p.tap('[data-act=addpage]'); await p.waitForFunction(() => window.__draft.S.doc.pages.length === 2, null, { timeout: 3000 }).catch(() => {}); // the click that follows a tap can come a moment after it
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
  async 'desktop: rectangle, ellipse, line, pen, pencil and text; a stroke is added; a path point is dragged; the style is remembered'() {
    const t = await open(), { p, shot } = t;
    if (await p.isVisible('#layers')) await p.click('#layers [data-act=layers]');
    await st(p, () => { window.__draft.S.cam = { x: -150, y: -10, z: 2 }; });
    const cvb = await p.locator('#cv').boundingBox(), at = (x, y) => [cvb.x + (x + 150) * 2, cvb.y + (y + 10) * 2], kinds = async () => (await nodes(p)).map((n) => n.type);
    const drag = async (a, b) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...b), { steps: 6 }); await p.mouse.up(); };
    await p.keyboard.press('r'); await drag([0, 0], [40, 20]); let n = await nodes(p); assert.deepEqual([n[0].type, n[0].w, n[0].h, n[0].fill.color], ['rect', 40, 20, '#c9ced4']); const esc = () => p.keyboard.press('Escape');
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
    await p.keyboard.press('Control+Shift+F'); await p.waitForSelector('#boxcard:not([hidden])'); await p.click('#bx-strokeon'); await p.fill('#bx-sw', '2'); await p.press('#bx-sw', 'Enter');
    n = await nodes(p); assert.equal(n[0].stroke.width, 2, 'a stroke added and set to 2 mm'); await p.press('#bx-sw', 'Escape');
    await p.keyboard.press('r'); await drag([0, 140], [20, 150]); n = await nodes(p); assert.equal(n.at(-1).stroke.width, 2, 'the next rectangle starts in the style last used');
    await esc(); await p.mouse.dblclick(...at(25, 60)); assert.equal(await st(p, () => window.__draft.S.edit), n[2].id, 'a double click on a line edits its points');
    await drag([50, 60], [50, 80]); n = await nodes(p); assert.deepEqual([n[2].anchors[1].x, n[2].anchors[1].y], [50, 80], 'a point dragged');
    await p.keyboard.press('Escape'); await p.keyboard.press('Control+z'); n = await nodes(p); assert.equal(n[2].anchors[1].y, 60, 'and undone');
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
};

let failed = 0;
for (const [name, fn] of Object.entries(TESTS)) { try { await fn(); console.log('ok -', name); } catch (e) { failed++; console.log('not ok -', name, '\n', e.stack); } }
await b.close(); srv.close(); process.exit(failed ? 1 : 0);
