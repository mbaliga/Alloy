// Heat 3D and the section tool are ONE plane (Playwright). After a Heat 3D result the section is on at the slice's axis and place; moving the section bar moves
// the slice (legend slider, layer number); moving the legend slider (or its axis) moves the section; switching the section off leaves the slice alone.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_section_link.mjs   (SECLINK_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_section_link: Playwright is not available.'); process.exit(0); }
if (!process.env.SECLINK_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const state = (page) => page.evaluate(() => {
  const S = window.__af.S, sl = document.querySelector('#legend .lgslice'), rng = sl && sl.querySelector('input[type=range]'), ax = sl && sl.querySelector('select');
  return { on: !!S.sec.on, axis: S.sec.axis, pos: +document.querySelector('#sec-pos').value, bar: document.querySelector('#sec-val')?.textContent || '', sliceAxis: ax && ax.value, sliceIdx: rng ? +rng.value : null, sliceMax: rng ? +rng.max : null, sliceText: sl ? sl.querySelector('.tag').textContent : '' };
});
for (const [w, h, touch] of [[1440, 900, 0], [390, 844, 1]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch });
  await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  const T = `${w}x${h}`;
  assert.equal((await state(page)).on, false, T + ': the section starts off');
  await page.evaluate(() => window.__af.openAnalysis('thermal3d', { run: true }));
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
  assert.equal(await page.locator('#an-error').count(), 0, T + ': no error');
  await page.waitForSelector('#legend .lgslice', { timeout: 20000 });
  let s = await state(page);
  assert.equal(s.on, true, T + ': the slice switched the section on: ' + JSON.stringify(s));
  assert.equal(s.axis, s.sliceAxis, T + ': one axis for the section and the slice ' + JSON.stringify(s));
  const set = (sel, v) => page.evaluate(([q, v]) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, String(v)]);
  // the section bar moves: the slice follows it, both ways of looking at the coordinate agree
  const lo = await page.evaluate(() => +document.querySelector('#sec-pos').min), hi = await page.evaluate(() => +document.querySelector('#sec-pos').max);
  await set('#sec-pos', lo + (hi - lo) * 0.2); const a = await state(page);
  await set('#sec-pos', lo + (hi - lo) * 0.8); const b = await state(page);
  assert.ok(b.sliceIdx > a.sliceIdx, T + `: moving the section bar up moves the slice (${a.sliceIdx} -> ${b.sliceIdx}, ${a.sliceText} -> ${b.sliceText})`);
  assert.equal(b.sliceAxis, b.axis, T + ': still one axis');
  // the legend slider moves: the section moves with it, onto the centre of that layer
  await set('#legend .lgslice input[type=range]', 1); const c = await state(page);
  assert.equal(c.sliceIdx, 1, T + ': the slice is at layer 2'); assert.ok(Math.abs(c.pos - b.pos) > 0.5 && c.pos < b.pos, T + `: and the section moved with it (${b.pos} -> ${c.pos})`);
  const plane = await page.evaluate(() => window.__af.view.getSection ? window.__af.view.getSection() : null);
  if (plane) assert.ok(Math.abs(plane.offset - c.pos) < 0.11, T + ': the clipping plane is where the bar says');
  // the legend's axis menu moves both to the new axis
  const other = c.axis === 'y' ? 'x' : 'y';
  await page.evaluate((o) => { const e = document.querySelector('#legend .lgslice select'); e.value = o; e.dispatchEvent(new Event('change', { bubbles: true })); }, other);
  const d = await state(page);
  assert.equal(d.axis, other, T + ': the section changed axis with the slice'); assert.equal(d.sliceAxis, other, T + ': and the slice shows that axis');
  // switching the section off leaves the colours where they were
  await page.evaluate(() => document.querySelector('#sec-btn').click()); const e = await state(page);
  assert.equal(e.on, false, T + ': section off'); assert.equal(e.sliceAxis, other, T + ': the slice stays');
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('test_ui_section_link: ok');
