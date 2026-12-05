// The result legend stays out of the middle of the view (Playwright). After a Heat and a Heat 3D result, at 1440x900, 1280x800, 1024x768 and on a
// 390x844 phone, on the Analysis page and on the Model page: the #legend box is entirely outside the central box (25 % to 75 % of the width and height); on a
// desktop it starts at or right of 76 % of the width, and the sample point at (75 %, 75 %) is not the legend. test_ui_analyses.mjs checks the same for the slow analyses.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_legend.mjs   (LEGEND_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_legend: Playwright is not available.'); process.exit(0); }
if (!process.env.LEGEND_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.alloyext': 'application/zip', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const legendBox = (page) => page.evaluate(() => { const e = document.querySelector('#legend'); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); const px = innerWidth * 0.75, py = innerHeight * 0.75, hit = document.elementFromPoint(px, py); return { x: b.left, y: b.top, r: b.right, b: b.bottom, W: innerWidth, H: innerHeight, hitsSample: !!(hit && hit.closest('#legend')), w: b.width }; });
export function outsideCentre(b, desktop) {
  const out = b.r <= b.W * 0.25 + 0.5 || b.x >= b.W * 0.75 - 0.5 || b.b <= b.H * 0.25 + 0.5 || b.y >= b.H * 0.75 - 0.5;
  return out && (!desktop || b.x >= b.W * 0.76 - 1.5 || b.y >= b.H * 0.76 - 1.5);
}
for (const [w, h, touch] of [[1440, 900, 0], [1280, 800, 0], [1024, 768, 0], [390, 844, 1]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch });
  await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  for (const kind of ['thermal', 'thermal3d']) {
    await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
    await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
    assert.equal(await page.locator('#an-error').count(), 0, `${w}x${h} ${kind}: no error`);
    for (const pg of ['analysis', 'design']) {
      if (pg === 'design') { await page.evaluate(() => document.querySelector('#pt-design').click()); await page.waitForFunction(() => document.body.dataset.page === 'design'); await page.waitForTimeout(700); }
      const T = `${w}x${h} ${kind} on ${pg}`, b = await legendBox(page);
      assert.ok(b, T + ': the legend is shown');
      assert.ok(outsideCentre(b, w >= 900), T + ': the legend is outside the central 25-75 % box ' + JSON.stringify(b));
      assert.equal(b.hitsSample, false, T + ': the (75 %, 75 %) sample is not the legend');
      assert.ok(b.r <= b.W + 0.5 && b.x >= -0.5 && b.b <= b.H + 0.5 && b.y >= -0.5, T + ': on screen');
    }
    await page.evaluate(() => document.querySelector('#t-an').click()); await page.waitForFunction(() => document.body.dataset.page === 'analysis'); await page.waitForTimeout(400);
  }
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('test_ui_legend: ok');
