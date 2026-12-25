// Browser smoke test: the packages that ship with Forge in Settings > Extensions (logo, one line, install, installed, update) and Print cost
// from a tap to its sentence, on a desktop and a phone. SKIPs without a browser:
//   npm run build && PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_catalogue.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PACKED } from './src/ext/catalogue.js';
let chromium; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP: no Playwright'); process.exit(0); }
if (!fs.existsSync('dist/index.html')) { console.log('SKIP: run npm run build first'); process.exit(0); }
const dist = path.resolve('dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.alloyext': 'application/zip' }, shots = process.env.SHOTS;
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`, browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const errors = [];
for (const [name, vp, touch] of [['desktop', { width: 1280, height: 860 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }), page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length, null, { timeout: 90000 });
  if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); await page.click('#gear'); await page.click('#s-ext'); await page.waitForSelector('#extdlg[open]');
  const rows = await page.$$eval('.xitem', (l) => l.map((e) => ({ file: e.querySelector('button').dataset.sample, word: e.querySelector('button').textContent, wide: e.scrollWidth > e.clientWidth + 1, h: e.querySelector('button').getBoundingClientRect().height })));
  assert.deepEqual(rows.map((r) => r.file).sort(), PACKED.map((d) => d + '.alloyext').sort(), 'every package is offered once'); assert.ok(rows.every((r) => !r.wide), `${name}: no row is cut`);
  if (touch) assert.ok(rows.every((r) => r.h >= 39.5), 'a finger can press install');
  await page.waitForFunction(() => [...document.querySelectorAll('.xitem img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10000 }); // every logo is served
  assert.equal(await page.evaluate(() => document.querySelector('#extdlg').scrollWidth <= document.querySelector('#extdlg').clientWidth + 1), true, name + ': no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `catalogue-${name}.png`) });
  const btn = '[data-sample="print-cost.alloyext"]'; await page.click(btn); await page.waitForSelector('#extconsent[open]');
  assert.ok(await page.$eval('#extc-body img.xicon', (i) => i.src.startsWith('data:image/svg+xml')), 'the permission prompt shows whose package it is'); if (shots) await page.screenshot({ path: path.join(shots, `consent-${name}.png`) });
  await page.click('#extc-ok'); await page.waitForSelector('.xpkg[data-ext="xyz.mdhv.print-cost"].on img.xicon'); assert.equal(await page.textContent(btn), '✓ installed'); await page.click('#extclose');
  // the tap: one plain sentence, and the faces that need supports drawn on the model
  await page.evaluate(() => document.querySelector('[data-an="cost"]')?.click()); if (!(await page.isVisible('#an-run'))) await page.evaluate(() => document.querySelector('#t-analyze,#n-analyze')?.click());
  await page.waitForSelector('#an-run', { timeout: 10000 }); await page.click('#an-run');
  await page.waitForFunction(() => /About [\d.]+ EUR and [\d.]+ (h|min) to print/.test(document.querySelector('#p-analyze')?.textContent || ''), null, { timeout: 60000 });
  if (shots) await page.screenshot({ path: path.join(shots, `cost-${name}.png`) });
  await ctx.close(); console.log(`ok ${name}`);
}
await browser.close(); srv.close(); assert.deepEqual(errors, []); console.log('test_ui_catalogue: ok');
