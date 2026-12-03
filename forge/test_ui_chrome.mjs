// Browser test for the AutoCAD-style chrome: layout tabs (bottom left, slanted), status bar (bottom right, universal controls), navigation bar
// (right edge), view toolkit (lower left, replaces the UCS icon) and the units configurator. Needs a browser:
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_chrome.mjs     (SHOTS=<dir> saves full-window screenshots)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_chrome: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const SIZES = [['1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, 'desktop'], ['1024', { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true }, 'tablet'], ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, 'phone']];
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const hit = (a, b) => a && b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
const click = (page, sel, touch) => (touch ? page.tap(sel) : page.click(sel));

for (const [size, opts, kind] of SIZES.filter((z) => !process.env.ONLY || z[0] === process.env.ONLY)) for (const theme of ['dark', 'light']) {
  const T = `${size}/${theme}`, touch = kind !== 'desktop', phone = kind === 'phone';
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  if ((await page.evaluate(() => window.__af.S.theme)) !== theme) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForFunction((t) => window.__af.S.theme === t, theme); await page.waitForTimeout(900); }
  await page.waitForTimeout(500);
  const W = opts.viewport.width, H = opts.viewport.height;

  // layout tabs: bottom left, slanted, on a strip that spans the width
  const strip = await rect(page, '#botstrip'), tabs = await rect(page, '#ptabs');
  assert.ok(strip.b >= H - 1 && strip.l <= 1 && strip.r >= W - 1, T + ': the strip spans the bottom');
  assert.ok(strip.h >= (touch ? 44 : 27) && strip.h <= (touch ? 60 : 32), T + ': strip height ' + strip.h);
  assert.ok(tabs.l < 40 && tabs.b >= H - 1, T + ': tabs at the bottom left');
  if (!phone) assert.ok(tabs.r < W / 2, T + ': tabs do not span the width');
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('#pt-design'), '::before').clipPath), /polygon/, T + ': slanted tab');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#pt-design')).fontWeight), '800', T + ': the active tab is bold');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#pt-design'), '::before').backgroundColor), await page.evaluate(() => getComputedStyle(document.querySelector('#pt-loops'), '::before').backgroundColor), T + ': active tab has its own fill');

  // status bar: items present (behind "..." on a phone)
  const ids = ['ortho', 'gridtog', 'sec-btn', 'edges', 'sb-units', 'theme', 'gear', 'sb-sound', 'kchip', 'sb-read'];
  if (phone) { assert.equal(await page.isVisible('#ortho'), false, T + ': items wait behind ...'); await page.tap('#sb-more'); await page.waitForSelector('#sbitems.open'); }
  for (const id of ids) assert.ok(await rect(page, '#' + id), `${T}: status item #${id} is visible`);
  assert.ok(await page.evaluate(() => !!document.querySelector('#statusbar [data-gz=snap]')), T + ': snap');
  const labels = await page.evaluate(() => ['#ortho', '#gridtog', '[data-gz=snap]', '#sec-btn', '#edges', '#sb-units'].map((s) => getComputedStyle(document.querySelector(s), '::after').content));
  assert.deepEqual(labels, ['"PERSP"', '"GRID"', '"SNAP"', '"SECT"', '"EDGE"', '"UNIT"'], T + ': short labels');
  const sbr = await rect(page, '#statusbar'); if (!phone) assert.ok(sbr.r >= W - 12 && sbr.l > W / 5, T + ': status bar at the bottom right ' + JSON.stringify(sbr));

  // perspective toggles the camera
  assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), false);
  await click(page, '#ortho', touch); await page.waitForFunction(() => window.__af.view.isOrtho());
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#ortho'), '::after').content), '"ORTH"', T + ': label follows');
  assert.equal(await page.getAttribute('#ortho', 'aria-checked'), 'true', T + ': pressed state');
  await click(page, '#ortho', touch); await page.waitForFunction(() => !window.__af.view.isOrtho());
  // grid, snap, section
  await click(page, '#gridtog', touch); assert.equal(await page.evaluate(() => window.__af.view.gridOn()), false, T + ': grid off'); await click(page, '#gridtog', touch); assert.equal(await page.evaluate(() => window.__af.view.gridOn()), true);
  const snap0 = await page.evaluate(() => window.__af.S.snap); await click(page, '#statusbar [data-gz=snap]', touch); assert.equal(await page.evaluate(() => window.__af.S.snap), !snap0, T + ': snap toggles'); await click(page, '#statusbar [data-gz=snap]', touch);
  await click(page, '#sec-btn', touch); await page.waitForSelector('#secctl:not([hidden])'); assert.equal(await page.evaluate(() => window.__af.S.sec.on), true, T + ': section on'); await click(page, '#sec-btn', touch); await page.waitForSelector('#secctl', { state: 'hidden' });

  // units: popover changes a displayed value from mm to in, and back
  await page.evaluate(() => { const b = window.__af.S.project.features.find((f) => f.type); window.__af.S.sel = b ? b.id : null; });
  const stat0 = await page.evaluate(() => document.querySelector('#stats').textContent);
  await click(page, '#sb-units', touch); await page.waitForSelector('#unitpop:not([hidden])');
  const pr = await rect(page, '#unitpop'); assert.ok(pr.l >= 0 && pr.r <= W && pr.t >= 0 && pr.b <= H, T + ': popover on screen');
  await click(page, '#unitpop [data-v=in]', touch); await page.waitForTimeout(250);
  const stat1 = await page.evaluate(() => document.querySelector('#stats').textContent);
  assert.match(stat0, /\d mm/, T + ': stats in mm first: ' + JSON.stringify(stat0)); assert.match(stat1, /\d in(?![a-z])/, T + ': stats in inches'); assert.doesNotMatch(stat1, /\d mm/);
  assert.equal(await page.evaluate(() => document.querySelector('#sb-read').textContent.trim().startsWith('in')), true, T + ': readout');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('forge.units')).len), 'in', T + ': saved on the device');
  assert.equal(await page.evaluate(() => window.__af.S.project.settings.units.len), 'in', T + ': saved in the project');
  await click(page, '#u-dec-plus', touch); assert.equal(await page.textContent('#u-dec'), '3');
  await click(page, '#u-reset', touch); await page.waitForTimeout(200);
  assert.match(await page.evaluate(() => document.querySelector('#stats').textContent), /\d mm/, T + ': reset returns to mm');
  await page.keyboard.press('Escape'); await page.mouse.click(W / 2, 60); if (phone) await page.evaluate(() => document.querySelector('#sbitems').classList.remove('open'));

  // navigation bar: right edge, vertically centred (below the header on a phone), navigation tools only
  const nav = await rect(page, '#rail'); assert.ok(nav.r >= W - 20 && nav.l > W - 80, T + ': navigation bar on the right edge ' + JSON.stringify(nav));
  if (!phone) assert.ok(Math.abs((nav.t + nav.b) / 2 - H / 2) < 40, T + ': centred');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#rail > button')].map((b) => b.id)), ['nav-orbit', 'nav-pan', 'nav-zoom', 'fit-btn', 'view-face'], T + ': navigation tools only');
  await click(page, '#nav-pan', touch); assert.equal(await page.evaluate(() => window.__af.view.getNav()), 'pan'); await click(page, '#nav-orbit', touch);
  await click(page, '#view-face', touch); await page.waitForSelector('#viewpop:not([hidden])'); await click(page, '#viewpop [data-view=top]', touch); await page.waitForFunction(() => window.__af.S.viewName === 'top'); await page.keyboard.press('Escape');

  // view toolkit: lower left above the tabs, never over the left panel or the strip; clicking a tip changes the camera
  const vk = await rect(page, '#viewkit'); assert.ok(vk.l < 40 && vk.b <= strip.t + 1 && (phone || vk.b > strip.t - 40), T + ': toolkit lower left above the tabs ' + JSON.stringify(vk));
  await page.evaluate(() => document.querySelector('#vk-home').click()); await page.waitForFunction(() => window.__af.S.viewName === 'iso');
  const tip = await page.evaluate(() => { const k = window.__af.S; return null; });
  const pos = await page.evaluate(() => { const cv = document.querySelector('#vk-cv'), r = cv.getBoundingClientRect(); return { l: r.left, t: r.top, k: r.width / cv.width }; });
  const tips = await page.evaluate(() => window.__vk && window.__vk.tips());
  assert.ok(tips && tips.length === 6, T + ': six axis tips');
  const top = tips.find((t) => t.view === 'top'); await page.mouse.click(pos.l + top.x * pos.k, pos.t + top.y * pos.k);
  await page.waitForFunction(() => window.__af.S.viewName === 'top', null, { timeout: 4000 }); assert.equal(await page.evaluate(() => window.__af.S.viewName), 'top', T + ': Z tip looks from the top');
  await click(page, '#vk-proj', touch); assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), true, T + ': the toolkit flips projection'); await click(page, '#vk-proj', touch);
  await page.evaluate(() => document.querySelector('#vk-home').click());

  // nothing overlaps
  const boxes = {}; for (const s of ['#viewkit', '#rail', '#botstrip', 'header', '#left.show', '#inspsec.show']) boxes[s] = await rect(page, s);
  assert.ok(!hit(boxes['#viewkit'], boxes['#rail']) && !hit(boxes['#viewkit'], boxes['#botstrip']) && !hit(boxes['#rail'], boxes['#botstrip']), T + ': toolkit, nav bar and strip do not overlap');
  assert.ok(!hit(boxes['#viewkit'], boxes['#left.show']), T + ': toolkit clear of the left panel');
  const kids = await page.evaluate(() => [...document.querySelectorAll('#bottom > *')].map((e) => { const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; }).filter(Boolean));
  for (const k of kids) assert.ok(!hit(boxes['#viewkit'], k), T + ': toolkit clear of the prompt area ' + JSON.stringify([boxes['#viewkit'], k]));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), T + ': no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `chrome-${size}-${theme}.png`) });
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors');
console.log('test_ui_chrome: ok');
await browser.close(); srv.close();
