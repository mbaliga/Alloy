// The Shortcuts space (Playwright): opens with ? and from Settings; searchable table grouped by area; Change a key and the tool answers the new key and not the
// old one; conflict and reserved-key prompts; reset; persistence across a reload; export / import; tooltips follow a rebind; keys never reach the app while
// the dialog is listening; on a phone it opens from Settings, reads well and says rebinding needs a hardware keyboard.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_shortcuts.mjs   (LAYERS_NO_BUILD=1 skips the build; SHOTS=dir saves screenshots)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_shortcuts: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/index.html`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
async function open(vp, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, isMobile: !!vp.touch, deviceScaleFactor: 2, serviceWorkers: 'block', acceptDownloads: true, ...ctxOpts });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?start=pizero'); await ready(page); return { ctx, page };
}
const shot = async (page, name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };
const row = (id) => `#kbbody tr[data-cmd="${id}"]`;
const mode = (page) => page.evaluate(() => window.__af.S.mode);
const keysOf = (page, id) => page.$$eval(`#kbbody tr[data-cmd="${id}"] .kc kbd`, (k) => k.map((x) => x.textContent).join(' '));

// ───── 1. desktop: opens with ?, table semantics, groups, fixed width, scrolls inside
let { ctx, page } = await open({ width: 1440, height: 900 });
await page.click('#vp canvas', { position: { x: 700, y: 300 } });
await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]');
assert.equal((await page.textContent('#kb-title')).trim(), 'Shortcuts');
assert.equal(await page.getAttribute('#kbdlg', 'aria-labelledby'), 'kb-title');
assert.equal(await page.$$eval('#kbbody table th[scope=col]', (e) => e.length), 3, 'a real table with column headers');
assert.ok((await page.$$eval('#kbbody th[scope=row]', (e) => e.length)) > 30, 'one row header per command');
const groups = await page.$$eval('#kbbody tr.kgrp th', (e) => e.map((x) => x.textContent));
assert.deepEqual(groups, ['View', 'Selection', 'Tools', 'Edit', 'Analysis', 'Export', 'App']);
const g = await page.evaluate(() => { const d = document.querySelector('#kbdlg').getBoundingClientRect(), b = document.querySelector('#kbbody'); return { w: d.width, h: d.height, top: d.top, bottom: d.bottom, sh: b.scrollHeight, ch: b.clientHeight, overflowY: getComputedStyle(b).overflowY }; });
assert.ok(g.w <= 641 && g.w >= 500, 'fixed width ' + g.w); assert.ok(g.top >= 0 && g.bottom <= 900, 'inside the window'); assert.ok(g.sh > g.ch, 'the table scrolls inside the dialog'); assert.equal(g.overflowY, 'auto');
assert.equal(await keysOf(page, 'm-measure'), 'M'); assert.equal(await keysOf(page, 'undo'), 'Ctrl Z'); assert.equal(await keysOf(page, 'redo'), 'Ctrl Shift Z Ctrl Y');
assert.equal(await keysOf(page, 'frame'), 'F'); assert.equal(await keysOf(page, 'fit'), 'Shift F'); assert.equal(await keysOf(page, 'shortcuts'), '?');
assert.equal((await page.textContent(row('frame') + ' th')).trim(), 'Centre');
assert.ok((await page.textContent(row('rename'))).includes('Fixed'), 'mouse gestures are listed but fixed');
await shot(page, 'desktop_dark');
await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#kbdlg').open); // Esc closes
assert.equal(await mode(page), 'orbit');

// ───── 2. search
await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]');
await page.fill('#kb-q', 'measure'); assert.deepEqual(await page.$$eval('#kbbody tr.krow', (r) => r.map((x) => x.dataset.cmd)), ['m-measure']);
await page.fill('#kb-q', 'ctrl'); assert.ok((await page.$$eval('#kbbody tr.krow', (r) => r.length)) >= 5, 'search matches key text');
await page.fill('#kb-q', 'zzzz'); assert.equal((await page.textContent('#kbbody')).includes('No match'), true);
await page.fill('#kb-q', 'view'); assert.ok((await page.$$eval('#kbbody tr.krow', (r) => r.length)) >= 8, 'search matches a group name'); await page.fill('#kb-q', '');

// ───── 3. Change: Measure from M to K. The tool answers K and not M.
await page.click(row('m-measure') + ' [data-act=change]');
assert.equal((await page.textContent(row('m-measure') + ' .kpress')).trim(), 'Press keys...');
await page.keyboard.press('m'); // M is Measure's own key: binding it again is not a conflict, the row keeps M, and the app never saw the key
assert.equal(await mode(page), 'orbit', 'a key pressed while listening never reaches the app'); assert.equal(await keysOf(page, 'm-measure'), 'M');
await page.click(row('m-measure') + ' [data-act=change]'); await page.keyboard.press('k');
await page.waitForSelector(row('m-measure') + ' [data-act=reset]');
assert.equal(await keysOf(page, 'm-measure'), 'K'); assert.ok((await page.textContent('#kb-note')).includes('Measure mode: K'));
assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('forge.keys'))['m-measure'].join()), 'K');
await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#kbdlg').open);
await page.click('#vp canvas', { position: { x: 700, y: 300 } });
await page.keyboard.press('m'); assert.equal(await mode(page), 'orbit', 'the old key does nothing now');
await page.keyboard.press('k'); assert.equal(await mode(page), 'measure', 'the new key switches to Measure');
await page.keyboard.press('v'); assert.equal(await mode(page), 'orbit');
assert.match(await page.$eval('[data-tip-key="m-measure"]', (e) => e.title), /\(K\)$/, 'the tooltip follows the rebind');
assert.match(await page.$eval('[data-tip-key="m-measure"]', (e) => e.getAttribute('aria-label')), /\(K\)$/);
// default keys still work: view, fit, centre, projection
await page.keyboard.press('2'); assert.equal(await page.evaluate(() => window.__af.S.viewName), 'top'); await page.keyboard.press('1');
await page.keyboard.press('p'); assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), true); await page.keyboard.press('p');
await page.keyboard.press('Control+z'); // undo with nothing to undo must not throw

// ───── 4. conflict: Section onto K (Measure's key) asks first
await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]');
await page.click(row('section') + ' [data-act=change]'); await page.keyboard.press('k');
await page.waitForSelector('.kmrow [data-act=replace]');
assert.match(await page.textContent('.kmrow'), /Already used by Measure mode/);
assert.equal(await keysOf(page, 'section'), 'S', 'nothing changed yet'); await page.click('.kmrow [data-act=cancel]');
assert.equal(await page.$('.kmrow'), null);
await page.click(row('section') + ' [data-act=change]'); await page.keyboard.press('k'); await page.click('.kmrow [data-act=replace]');
assert.equal(await keysOf(page, 'section'), 'K'); assert.ok((await page.textContent(row('m-measure'))).includes('None'), 'the other row lost the key');
// reserved keys: refused with a plain message, still listening, Esc cancels the row only
await page.click(row('hide') + ' [data-act=change]'); await page.keyboard.press('Control+w');
await page.waitForSelector('.kmsg.bad'); assert.match(await page.textContent('.kmsg.bad'), /Ctrl\+W belongs to the browser/);
assert.equal((await page.textContent(row('hide') + ' .kpress')).trim(), 'Press keys...', 'still listening');
await page.keyboard.press('F5'); assert.match(await page.textContent('.kmsg.bad'), /F5/);
await page.keyboard.press('Escape'); assert.ok(await page.evaluate(() => document.querySelector('#kbdlg').open), 'Esc while listening cancels the row, not the dialog');
assert.equal(await keysOf(page, 'hide'), 'H'); assert.equal(await page.$('.kmsg'), null);
// set to none, a chord, listening blocks the app
await page.click(row('lock') + ' [data-act=change]'); await page.click(row('lock') + ' [data-act=none]'); assert.ok((await page.textContent(row('lock'))).includes('None'));
await page.click(row('dup') + ' [data-act=change]'); await page.keyboard.press('Control+Alt+Shift+KeyJ'); await page.waitForSelector(row('dup') + ' [data-act=reset]'); assert.equal(await keysOf(page, 'dup'), 'Ctrl Alt Shift J');
await page.click(row('proj') + ' [data-act=change]'); await page.keyboard.press('p'); // P is Perspective's own key
assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), false, 'listening: P did not flip the projection');
assert.equal(await keysOf(page, 'proj'), 'P', 'pressing a command\'s own key keeps it');
// Tab stays in the dialog
for (let i = 0; i < 80; i++) await page.keyboard.press('Tab');
assert.ok(await page.evaluate(() => document.querySelector('#kbdlg').contains(document.activeElement)), 'focus stays inside the dialog: ' + await page.evaluate(() => document.activeElement.tagName + '#' + document.activeElement.id + '.' + document.activeElement.className));
// reset one, reset all
await page.click(row('lock') + ' [data-act=reset]'); assert.equal(await keysOf(page, 'lock'), 'L');
await page.click(row('m-measure') + ' [data-act=change]'); await page.keyboard.press('Escape');
assert.equal(await page.isDisabled('#kb-reset-all'), false); await page.click('#kb-reset-all'); await page.click('dialog.confirm[open] [data-act=confirm]');
assert.equal(await keysOf(page, 'm-measure'), 'M'); assert.equal(await keysOf(page, 'section'), 'S'); assert.equal(await page.isDisabled('#kb-reset-all'), true);
assert.equal(await page.$('[data-act=reset]'), null);

// ───── 5. persistence across a reload
await page.click(row('m-measure') + ' [data-act=change]'); await page.keyboard.press('j'); await page.waitForSelector(row('m-measure') + ' [data-act=reset]');
await page.click('#kbclose'); await page.reload(); await ready(page);
await page.click('#vp canvas', { position: { x: 700, y: 300 } });
await page.keyboard.press('m'); assert.equal(await mode(page), 'orbit'); await page.keyboard.press('j'); assert.equal(await mode(page), 'measure', 'the binding survived a reload');
assert.match(await page.$eval('[data-tip-key="m-measure"]', (e) => e.title), /\(J\)$/);
await page.keyboard.press('v');

// ───── 6. export and import
await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#kb-export')]);
const exported = fs.readFileSync(await dl.path(), 'utf8'); assert.equal(dl.suggestedFilename(), 'forge-keys.json');
assert.deepEqual(JSON.parse(exported).keys, { 'm-measure': ['J'] });
await page.click('#kb-reset-all'); await page.click('dialog.confirm[open] [data-act=confirm]'); assert.equal(await keysOf(page, 'm-measure'), 'M');
await page.setInputFiles('#kb-file', { name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
await page.waitForFunction(() => /Loaded 1 changed key/.test(document.querySelector('#kb-note').textContent)); assert.equal(await keysOf(page, 'm-measure'), 'J');
await page.setInputFiles('#kb-file', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'alloy-forge-keys', keys: { hide: ['Ctrl+W'] } })) });
await page.waitForFunction(() => document.querySelector('#kb-note').classList.contains('bad')); assert.match(await page.textContent('#kb-note'), /browser/); assert.equal(await keysOf(page, 'm-measure'), 'J', 'a refused file changes nothing');
await page.click('#kb-reset-all'); await page.click('dialog.confirm[open] [data-act=confirm]'); await page.click('#kbclose');

// ───── 7. from Settings, light theme
await page.click('#gear'); await page.waitForSelector('#settings[open]'); await page.click('#s-keys'); await page.waitForSelector('#kbdlg[open]');
await page.click('#kbclose'); await page.click('#sclose');
await page.click('#theme'); await page.waitForFunction(() => document.body.classList.contains('light'));
await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]'); await shot(page, 'desktop_light');
await page.click(row('m-measure') + ' [data-act=change]'); await page.keyboard.press('Control+w'); await page.waitForSelector('.kmsg.bad'); await shot(page, 'desktop_light_reserved'); await page.keyboard.press('Escape');
await page.click(row('section') + ' [data-act=change]'); await page.keyboard.press('p'); await page.waitForSelector('.kmrow [data-act=replace]'); await shot(page, 'desktop_light_conflict');
await ctx.close();

// ───── 8. phone: opens from Settings, readable, Change needs a hardware keyboard
({ ctx, page } = await open({ width: 390, height: 844, touch: true }));
await page.click('#nokey-set'); await page.waitForSelector('#settings[open]'); // Settings from the no-key line
await page.click('#s-keys'); await page.waitForSelector('#kbdlg[open]');
const ph = await page.evaluate(() => { const d = document.querySelector('#kbdlg'), r = d.getBoundingClientRect(), b = document.querySelector('#kbbody'); return { l: r.left, r: r.right, bottom: r.bottom, sw: d.scrollWidth, cw: d.clientWidth, bw: b.scrollWidth, bcw: b.clientWidth, change: document.querySelectorAll('[data-act=change]').length, hw: !document.querySelector('#kb-hw').hidden, doneH: document.querySelector('#kbclose').getBoundingClientRect().height, doneB: document.querySelector('#kbclose').getBoundingClientRect().bottom, qh: document.querySelector('#kb-q').getBoundingClientRect().height, rows: document.querySelectorAll('#kbbody tr.krow').length, small: [...document.querySelectorAll('#kbdlg .chip,#kbdlg .btn')].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43).length }; });
assert.ok(ph.l >= 0 && ph.r <= 390 && ph.sw <= ph.cw + 1 && ph.bw <= ph.bcw + 1, 'no sideways scroll on a phone ' + JSON.stringify(ph));
assert.equal(ph.change, 0, 'no Change buttons on a touch device'); assert.equal(ph.hw, true); assert.match(await page.textContent('#kb-hw'), /hardware keyboard/);
assert.ok(ph.doneH >= 44 && ph.qh >= 44 && ph.small === 0, '44 px targets ' + JSON.stringify(ph)); assert.ok(ph.doneB <= 844, 'Done on screen'); assert.ok(ph.rows > 30);
assert.equal(await keysOf(page, 'm-measure'), 'M'); await page.fill('#kb-q', 'undo'); assert.equal(await page.$$eval('#kbbody tr.krow', (r) => r.length), 1); await page.fill('#kb-q', '');
await shot(page, 'phone_dark');
await ctx.close();
({ ctx, page } = await open({ width: 390, height: 844, touch: true, }));
await page.evaluate(() => { document.body.classList.add('light'); }); await page.click('#nokey-set'); await page.click('#s-keys'); await page.waitForSelector('#kbdlg[open]'); await page.fill('#kb-q', 'view'); await shot(page, 'phone_light');
await ctx.close();
// ───── 9. r17: Ctrl+Z after changing an analysis setting reverts it (a setting is an op on the project), also with the focus still in that number box
// after Tab (or Enter) applied it; while a number is being typed the box keeps its own undo.
({ ctx, page } = await open({ width: 1440, height: 900 }));
await page.goto(url + '?start=box'); await ready(page); await page.waitForFunction(() => window.__af.S.result, null, { timeout: 90000 });
await page.click('#t-an'); await page.click('#p-analyze button:has-text("Airflow")'); await page.click('#p-analyze summary:has-text("Settings")');
const afSet = () => page.evaluate(() => (((window.__af.S.project.ext || {})['xyz.mdhv.airflow'] || {}).settings || {}).max_seconds ?? null);
const before = await afSet();
await page.fill('[data-setting=max_seconds]', '5'); await page.press('[data-setting=max_seconds]', 'Tab'); assert.equal(await afSet(), 5, 'the time limit is set');
await page.focus('[data-setting=max_seconds]'); await page.keyboard.press('Control+z'); assert.equal(await afSet(), before, 'Ctrl+Z with the focus back in the applied box reverts the setting');
await page.keyboard.press('Control+Shift+z'); assert.equal(await afSet(), 5, 'redo brings it back');
await page.click('#vp canvas', { position: { x: 700, y: 300 } }); await page.keyboard.press('Control+z'); assert.equal(await afSet(), before, 'and from the view');
const nUndo = await page.evaluate(() => window.__af.S.undo.length);
await page.focus('[data-setting=max_seconds]'); await page.keyboard.type('7'); await page.keyboard.press('Control+z'); assert.equal(await page.evaluate(() => window.__af.S.undo.length), nUndo, 'while typing, Ctrl+Z stays in the box');
await ctx.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
await browser.close(); srv.close();
console.log('OK test_ui_shortcuts');
