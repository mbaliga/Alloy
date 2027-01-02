// The three creation tools in the browser (Playwright), desktop and phone touch:
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_tools.mjs     (SHOTS=<dir> saves screenshots)
// Feature / Draw / Modify are three distinct dock buttons; the old single Add select is gone. Feature and Draw are placement tools:
// plus cursor, face tint, ghost preview that never touches the project, one typed op per click, Esc cancels, locked bodies refuse with a reason.
// After placing, the Inspector has the size fields (round hole d; rectangular w and h; slot length and width) and editing rebuilds the part.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_tools: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const open = async (opts) => {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await built(page); return { ctx, page };
};
const built = (page) => page.waitForFunction(() => window.__af.S.result && !window.__af.buildGate.isBuilding(), null, { timeout: 120000 });
const state = (page) => page.evaluate(() => ({ n: window.__af.S.project.features.length, undo: window.__af.S.undo.length, json: JSON.stringify(window.__af.S.project), last: window.__af.S.project.features.at(-1) }));
const lidTop = (page) => page.evaluate(() => window.__af.view.toScreen([8, -10, 26]));
const vol = (page, name) => page.evaluate((n) => window.__af.S.result.bodies.find((b) => b.name === n).volume, name);
const ghosts = (page) => page.evaluate(() => window.__af.view.ghostCount());

// ───────────── desktop
{
  const { ctx, page } = await open({ viewport: { width: 1440, height: 900 } });
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };

  // three distinct tools, no Add select
  const tools = await page.evaluate(() => ['t-feature', 't-draw', 't-modify'].map((id) => { const b = document.getElementById(id); return b && { id, icon: b.querySelector('svg')?.innerHTML, tip: b.title, label: b.getAttribute('aria-label'), menu: b.getAttribute('aria-haspopup') }; }));
  assert.ok(tools.every(Boolean), 'the three tool buttons exist');
  assert.equal(new Set(tools.map((t) => t.icon)).size, 3, 'three different icons'); assert.equal(new Set(tools.map((t) => t.tip)).size, 3, 'three different tips');
  assert.ok(tools.every((t) => t.menu === 'menu' && t.icon));
  assert.equal(await page.locator('#addf, #addwrap').count(), 0, 'the old Add select is gone');
  assert.equal(await page.locator('#dock select').count(), 0);
  assert.match(tools[0].tip, /\(A\)|\bA\b/, 'the tip names the shortcut'); // Feature: A

  // the Feature menu: hole, rect hole and slot are three different things
  await page.click('#t-feature');
  const fm = await page.$$eval('#pop-feature [data-tool-item]', (b) => b.map((x) => [x.dataset.toolItem, x.textContent.trim()]));
  const fmap = Object.fromEntries(fm);
  assert.equal(fmap.hole, 'Hole'); assert.equal(fmap.rect_hole, 'Rect hole'); assert.equal(fmap.slot_hole, 'Slot');
  assert.ok(['standoff', 'rib', 'vents', 'cbore', 'csk'].every((k) => k in fmap), JSON.stringify(fmap));
  assert.equal(new Set(await page.$$eval('#pop-feature [data-tool-item] svg', (s) => s.map((x) => x.innerHTML))).size, fm.length, 'every item has its own icon');
  assert.deepEqual(await page.$eval('#pop-feature [data-tool-item=hole] + .mtip', (e) => { const c = getComputedStyle(e, '::before'); return [c.content, c.borderTopWidth, c.width]; }), ['"i"', '1px', '15px'], 'the i stands in its circle, as everywhere else');
  await page.click('#pop-feature [data-tool-item=hole] + .mtip'); assert.ok(await page.isVisible('#pop-feature .mdesc'), 'the i opens the short tip');
  await shot('01-feature-menu');

  // placement: plus cursor, ghost on hover, project untouched
  await page.click('#pop-feature [data-tool-item=hole]');
  assert.match(await page.evaluate(() => window.__af.view.cursor()), /data:image\/svg\+xml/, 'the cursor is the plus');
  assert.equal(await page.evaluate(() => window.__tools.armed.id), 'hole');
  const before = await state(page);
  const [x, y] = await lidTop(page);
  await page.mouse.move(x - 30, y + 10); await page.mouse.move(x, y);
  await page.waitForFunction(() => window.__af.view.ghostCount() > 0, null, { timeout: 10000 });
  assert.ok(await page.evaluate(() => window.__af.view.hoverCount()) > 0, 'the face under the cursor is tinted');
  const mid = await state(page); assert.equal(mid.json, before.json, 'hovering does not change the project'); assert.equal(mid.undo, before.undo, 'nor the undo stack');
  await shot('02-hover-preview');
  // click: one typed feature on that face, normal-oriented
  await page.mouse.click(x, y);
  const placed = await state(page);
  assert.equal(placed.n, before.n + 1, 'one feature'); assert.equal(placed.undo, before.undo + 1, 'one undo step');
  assert.deepEqual([placed.last.type, placed.last.op, placed.last.dir, placed.last.body], ['hole', 'cut', '-z', 'Lid']);
  assert.ok(Math.abs(+placed.last.pos[2] - 26) < 0.05, 'on the top face of the lid'); assert.ok(Math.abs(+placed.last.pos[0] - 8) < 3);
  assert.equal(await page.evaluate(() => window.__tools.armed), null, 'one placement, then the tool is done');
  assert.equal(await page.evaluate(() => window.__af.view.cursor()), '', 'the plus is gone');
  assert.equal(await page.evaluate(() => window.__af.S.sel), placed.last.id, 'the new hole is selected');

  // the Inspector: diameter first, editing rebuilds
  await built(page);
  assert.equal(await page.locator('#insp .ihead b').textContent(), 'Hole');
  assert.equal(await page.locator('#insp [data-f=d]').count(), 1); assert.equal(await page.locator('#insp [data-f=w]').count(), 0);
  assert.equal(await page.locator('#insp .holekind [aria-pressed=true]').textContent(), 'Round');
  const v0 = await vol(page, 'Lid');
  await page.fill('#insp [data-f=d]', '6'); await page.locator('#insp [data-f=d]').dispatchEvent('change'); await built(page);
  const v1 = await vol(page, 'Lid');
  assert.equal((await state(page)).last.d, '6'); assert.ok(v0 - v1 > 3.5, `a wider hole removes more (${v0} -> ${v1})`);
  assert.equal((await state(page)).undo, placed.undo + 1, 'the edit is one undo step');
  await page.keyboard.press('Control+z'); await built(page); assert.equal((await state(page)).last.d, '3');
  await page.keyboard.press('Control+z'); await built(page); assert.equal((await state(page)).n, before.n, 'undo removes the hole'); assert.ok((await vol(page, 'Lid')) > v0 + 0.1, 'the lid is whole again (v0 was measured with the 3 mm hole)');

  // rectangular hole: w and h; slot: length and width; the Inspector can change the kind
  await page.keyboard.press('Escape');
  await page.click('#t-feature'); await page.click('#pop-feature [data-tool-item=rect_hole]');
  await page.mouse.move(x - 20, y); await page.mouse.move(x, y); await page.waitForFunction(() => window.__af.view.ghostCount() > 0);
  await page.mouse.click(x, y); await built(page);
  assert.equal(await page.locator('#insp .ihead b').textContent(), 'Rect hole');
  assert.equal(await page.locator('#insp [data-f=w]').count(), 1); assert.equal(await page.locator('#insp [data-f=h]').count(), 1); assert.equal(await page.locator('#insp [data-f=d]').count(), 0);
  const r0 = await vol(page, 'Lid');
  await page.fill('#insp [data-f=w]', '10'); await page.locator('#insp [data-f=w]').dispatchEvent('change'); await built(page);
  assert.ok(r0 - (await vol(page, 'Lid')) > 3, 'a wider rectangle removes more');
  await shot('03-rect-hole-inspector');
  await page.click('#insp .holekind [data-kind=slot_hole]'); await built(page);
  assert.equal(await page.locator('#insp .ihead b').textContent(), 'Slot');
  assert.equal(await page.locator('#insp [data-f=length]').count(), 1); assert.equal(await page.locator('#insp [data-f=width]').count(), 1);
  const kinds = await page.evaluate(() => window.__af.S.project.features.at(-1).type); assert.equal(kinds, 'slot_hole');

  // Esc cancels
  await page.click('#t-feature'); await page.click('#pop-feature [data-tool-item=hole]');
  const cnt = (await state(page)).n; await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__tools.armed), null); assert.equal(await page.evaluate(() => window.__af.view.cursor()), ''); assert.equal(await ghosts(page), 0);
  await page.mouse.move(x, y); await page.mouse.click(x, y); assert.equal((await state(page)).n, cnt, 'a click after Esc places nothing');

  // shift keeps the tool armed
  await page.keyboard.press('a'); assert.ok(await page.isVisible('#pop-feature'), 'A opens the Feature menu');
  await page.click('#pop-feature [data-tool-item=hole]');
  const [x2, y2] = await page.evaluate(() => window.__af.view.toScreen([-22, 10, 26])); // away from the gizmo of the selected slot
  await page.mouse.move(x2, y2); await page.mouse.move(x2 + 1, y2); await page.keyboard.down('Shift'); await page.mouse.click(x2 + 1, y2); await page.keyboard.up('Shift');
  assert.equal((await state(page)).n, cnt + 1); assert.equal(await page.evaluate(() => window.__tools.armed && window.__tools.armed.id), 'hole', 'still armed');
  await page.keyboard.press('Escape');

  // no pointer: the menu, then Enter, places at the centre of the selected body; Draw with nothing selected starts at the origin; two sketches get two names
  const steps = () => page.evaluate(() => window.__af.S.project.features.map((f) => ({ type: f.type, name: f.name, body: f.body, pos: f.pos })));
  await page.evaluate(() => { const { S } = window.__af; S.sel = null; S.selBody = 'Lid'; S.pick = null; });
  await page.focus('#t-feature'); await page.keyboard.press('Enter'); await page.focus('#pop-feature [data-tool-item=hole]'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tool-centre', 'the next Enter places it'); let had = (await steps()).length; await page.keyboard.press('Enter'); await built(page);
  assert.equal((await steps()).length, had + 1); assert.equal((await steps()).at(-1).type, 'hole'); assert.equal((await steps()).at(-1).body, 'Lid');
  for (let i = 0; i < 2; i++) { await page.focus('#t-draw'); await page.keyboard.press('Enter'); await page.focus('#pop-draw [data-tool-item=sketch]'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await built(page); }
  const drawn = (await steps()).filter((f) => f.type === 'sketch').map((f) => f.name); assert.equal(new Set(drawn).size, drawn.length, 'each sketch has a name of its own: ' + drawn);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Control+z'); await built(page); } assert.equal((await steps()).length, had, 'the rest of this test has what it had');

  // a locked body refuses with a reason
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.bodies = { ...(P.bodies || {}), Lid: { ...((P.bodies || {}).Lid || {}), locked: true } }; A.commit(P); });
  await built(page);
  await page.click('#t-feature'); await page.click('#pop-feature [data-tool-item=hole]');
  const n2 = (await state(page)).n;
  await page.mouse.move(x - 5, y); await page.mouse.move(x, y);
  await page.waitForFunction(() => !document.getElementById('toolwhy').hidden, null, { timeout: 10000 });
  assert.match(await page.textContent('#toolwhy'), /locked/); assert.equal(await ghosts(page), 0, 'no ghost on a locked body');
  await page.mouse.click(x, y); assert.equal((await state(page)).n, n2, 'nothing placed on a locked body');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.bodies.Lid.locked = false; A.commit(P); }); await built(page);

  // Draw: sphere and box with a preview, on a surface and on the ground
  await page.click('#t-draw');
  const dm = await page.$$eval('#pop-draw [data-tool-item]', (b) => b.map((x) => x.dataset.toolItem));
  assert.ok(['box', 'sphere', 'cylinder', 'cylinder:cone', 'slot', 'sketch'].every((k) => dm.includes(k)), dm.join());
  assert.ok(dm.includes('org:skin'), 'organic shapes stay reachable');
  await page.click('#pop-draw [data-tool-item=sphere]');
  const g0 = await state(page); const [gx, gy] = await page.evaluate(() => { const v = window.__af.view; for (let yy = 640; yy > 110; yy -= 15) for (let xx = 380; xx < 1040; xx += 15) if (document.elementFromPoint(xx, yy)?.tagName === 'CANVAS' && !v.pickAt(xx, yy) && v.groundAt(xx, yy)) return [xx, yy]; return [0, 0]; }); // empty ground in view
  await page.mouse.move(gx - 10, gy); await page.mouse.move(gx, gy); await page.waitForFunction(() => window.__af.view.ghostCount() > 0);
  assert.equal((await state(page)).json, g0.json, 'the draw preview does not change the project');
  await page.mouse.click(gx, gy); await built(page);
  const sp = (await state(page)).last; assert.deepEqual([sp.type, sp.op, sp.body], ['sphere', 'add', 'Sphere']); assert.ok(Math.abs(+sp.pos[2] - 10) < 0.1, 'sits on the ground');
  await page.click('#t-draw'); await page.click('#pop-draw [data-tool-item=box]');
  const [x3, y3] = await page.evaluate(() => window.__af.view.toScreen([-10, -14, 26]));
  await page.mouse.move(x3, y3); await page.mouse.move(x3 + 1, y3); await page.waitForFunction(() => window.__af.view.ghostCount() > 0); await page.mouse.click(x3 + 1, y3); await built(page);
  const bx = (await state(page)).last; assert.deepEqual([bx.type, bx.body], ['box', 'Box']);
  await shot('04-draw-menu-after');

  // Modify: lists operations for the selection with reasons; applies mirror
  await page.evaluate(() => { const A = window.__af; A.S.sel = null; A.S.selBody = null; A.refreshSel(); });
  await page.click('#t-modify');
  assert.match(await page.getAttribute('#pop-modify [data-tool-item=mirror_body]', 'title'), /Select a body/, 'disabled with a reason');
  assert.ok(await page.isDisabled('#pop-modify [data-tool-item=mirror_body]')); await page.keyboard.press('Escape');
  await page.evaluate(() => { const A = window.__af; A.S.selBody = 'Base'; A.S.sel = null; A.refreshSel(); });
  await page.click('#t-modify');
  const mm = await page.$$eval('#pop-modify [data-tool-item]', (b) => b.map((x) => [x.dataset.toolItem, x.disabled]));
  const ops = Object.fromEntries(mm); assert.ok(['extrude', 'revolve', 'fillet', 'hollow', 'offset_body', 'mirror_body', 'pattern_body', 'combine', 'align', 'move', 'rotate', 'scale'].every((k) => k in ops), JSON.stringify(mm));
  assert.equal(ops.mirror_body, false); assert.equal(ops.combine, false, 'several bodies: combine is on'); assert.equal(ops.extrude, true, 'no sketch yet: extrude is off');
  await shot('05-modify-menu');
  const m0 = (await state(page)).n; await page.click('#pop-modify [data-tool-item=mirror_body]'); await built(page);
  const mf = (await state(page)).last; assert.equal((await state(page)).n, m0 + 1); assert.deepEqual([mf.type, mf.body], ['mirror_body', 'Base']);
  await page.keyboard.press('Control+z'); await built(page);
  await page.click('#t-modify'); await page.click('#pop-modify [data-tool-item=fillet]');
  assert.equal((await state(page)).last.type, 'fillet', 'fillet writes a typed feature'); await page.keyboard.press('Control+z');

  assert.deepEqual(errors, [], errors.join('\n'));
  await ctx.close();
}

// ───────────── phone, touch: a first tap previews, Place (or a second tap on the ghost) commits
{
  const { ctx, page } = await open({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const openTools = async () => { if (!(await page.evaluate(() => document.querySelector('#dock').classList.contains('tools-open')))) await page.tap('#dock-more'); }; // on a phone the six tools are one button that opens a flyout above the row
  await openTools();
  const sizes = await page.$$eval('#t-feature, #t-draw, #t-modify', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [r.width, r.height]; }));
  assert.ok(sizes.every(([w, h]) => w >= 43.5 && h >= 43.5), 'touch targets: ' + JSON.stringify(sizes));
  await page.tap('#t-feature'); await page.tap('#pop-feature [data-tool-item=rect_hole]');
  assert.ok(await page.isVisible('#tool-place'), 'a Place button on touch'); assert.ok(await page.isDisabled('#tool-place'));
  const [x, y] = await lidTop(page); const n0 = (await state(page)).n;
  await page.touchscreen.tap(x, y);
  await page.waitForFunction(() => window.__af.view.ghostCount() > 0, null, { timeout: 10000 });
  assert.equal((await state(page)).n, n0, 'the first tap only previews'); assert.ok(await page.isEnabled('#tool-place'));
  await shot('06-phone-preview');
  await page.tap('#tool-place'); await page.waitForFunction((n) => window.__af.S.project.features.length === n + 1, n0);
  assert.equal((await state(page)).last.type, 'rect_hole');
  await shot('06b-phone-inspector'); // on a phone the Inspector sheet opens over the dock: close it before the next tool
  await page.evaluate(() => document.querySelector('#inspsec').classList.remove('show'));
  // second flow: tap the ghost itself
  await openTools(); await page.tap('#t-feature'); await page.tap('#pop-feature [data-tool-item=hole]');
  const [x2, y2] = await page.evaluate(() => window.__af.view.toScreen([-22, 10, 26])); // away from the gizmo of the selected rect hole
  await page.touchscreen.tap(x2, y2); await page.waitForFunction(() => window.__af.view.ghostCount() > 0);
  await page.touchscreen.tap(x2, y2); await page.waitForFunction((n) => window.__af.S.project.features.length === n + 2, n0);
  assert.equal((await state(page)).last.type, 'hole');
  await shot('07-phone-dock');
  assert.deepEqual(errors, [], errors.join('\n'));
  await ctx.close();
}
// ───────────── phone, touch, r17 Q4: the status bar's "..." panel never stays open over the tool tray
// Reproduction from the report: Pi Zero example, tap "..." (#sb-more), tap Tools (#dock-more): the panel stayed open over the tray and a real tap on Draw hit the units readout.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); const page = await ctx.newPage(); // the report's route starts at the example on the empty start card
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url.replace('?start=box', '')); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.tap('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!window.__af.view.asmBox(), null, { timeout: 60000 }); await page.waitForTimeout(500);
  const tapAt = async (sel) => { const b = await page.locator(sel).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(250); };
  const sbOpen = () => page.evaluate(() => document.querySelector('#sbitems').classList.contains('open') && getComputedStyle(document.querySelector('#sbitems')).display !== 'none');
  await tapAt('#sb-more'); assert.ok(await sbOpen(), 'the status panel opens');
  await tapAt('#dock-more');
  assert.equal(await sbOpen(), false, 'tapping Tools closes the status panel');
  assert.equal(await page.getAttribute('#sb-more', 'aria-expanded'), 'false');
  assert.equal(await page.getAttribute('#dock-more', 'aria-expanded'), 'true', 'the tool tray is open');
  const hits = await page.evaluate(() => [...document.querySelectorAll('#dock .dfly button')].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [b.id || b.title, !!e && (e === b || b.contains(e))]; }));
  assert.ok(hits.length >= 6 && hits.every(([, ok]) => ok), 'every tool in the tray is on top and hit-testable: ' + JSON.stringify(hits));
  await tapAt('#t-draw'); assert.equal(await page.getAttribute('#t-draw', 'aria-expanded'), 'true', 'a real tap on Draw opens its menu');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // the panel also closes on Escape, on a second tap of "...", and on a tap of another control (the panel itself covers the prompt row, so the header "..." stands in)
  await tapAt('#sb-more'); assert.ok(await sbOpen()); await page.keyboard.press('Escape'); assert.equal(await sbOpen(), false, 'Escape closes the status panel');
  await tapAt('#sb-more'); assert.ok(await sbOpen()); await tapAt('#sb-more'); assert.equal(await sbOpen(), false, 'a second tap of "..." closes the status panel');
  await tapAt('#sb-more'); assert.ok(await sbOpen()); await tapAt('#hmore'); assert.equal(await sbOpen(), false, 'tapping another control (the header "...") closes the status panel'); await tapAt('#hmore'); assert.equal(await page.getAttribute('#hmore', 'aria-expanded'), 'false');
  // opening the panel while the tray is open closes the tray, so the two never overlap
  await tapAt('#dock-more'); assert.equal(await page.getAttribute('#dock-more', 'aria-expanded'), 'true');
  await tapAt('#sb-more'); assert.ok(await sbOpen()); assert.equal(await page.getAttribute('#dock-more', 'aria-expanded'), 'false', 'the "..." panel closes the tool tray');
  if (shots) await page.screenshot({ path: path.join(shots, '08-phone-sbmore-tools.png') });
  assert.deepEqual(errors, [], errors.join('\n'));
  await ctx.close();
}
await browser.close(); srv.close();
console.log('test_ui_tools: ok');
