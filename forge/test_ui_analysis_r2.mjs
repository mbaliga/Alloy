// Round two of the analyses in the browser, on the starter enclosure with no AI model (Playwright):
//   - Airflow says BEFORE it runs that it cannot see the 2.4 mm vents in the time limit (a preflight with one tap); run anyway and the result is invalid
//     with the same one tap, no flow rows; the tap raises the time limit and starts the run, which shows the time left and can be cancelled,
//   - Strength answers in one plain sentence with the technical caveats behind an i tip, quickly, and shows the time left while it runs,
//   - Heat and Heat 3D give ONE verdict (the same words and level on both pages).
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_analysis_r2.mjs   (ANALYSES_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_analysis_r2: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.ANALYSES_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [], AFX = 'xyz.mdhv.airflow';
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
await page.fill('#ask', 'compact enclosure for this board, 1.5 W'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send');
await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2 && window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 120000 });
const verdict = () => page.evaluate(() => ({ text: document.querySelector('#an-verdict-text').textContent, level: document.querySelector('#an-verdict').dataset.level }));
async function runChip(kind) {
  const t0 = Date.now(); await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
  assert.equal(await page.locator('#an-error').count(), 0, kind + ': no error'); return { ...(await verdict()), wall: (Date.now() - t0) / 1000 };
}

// ───── Airflow: said before it runs, then the same in the result, one tap each
await page.evaluate(() => window.__af.openAnalysis('airflow')); await page.waitForSelector('#an-run');
// the quick default is Resolution fast (coarse, labelled); the strict vent preflight belongs to a run the person set up with Resolution 'Normal (slower)' (detail 'more'), so set that as a person's edit
await page.evaluate((id) => { const A = window.__af, cur = (((A.S.project.ext || {})[id] || {}).settings) || {}; const { assumed_mode, ...rest } = cur; A.commit(A.applyOps(A.S.project, [{ op: 'ext_set', id, key: 'settings', value: { ...rest, detail: 'more' } }], { actor: 'user' }).project); }, AFX);
await page.waitForSelector('#an-run');
await page.waitForSelector('#an-preflight', { timeout: 10000 });
const pre = await page.textContent('#an-preflight'); assert.match(pre, /Airflow would not run: the 2\.4 mm vents need 1\.20 mm voxels/); assert.match(pre, /a coarser grid would close the slots/);
assert.match(await page.textContent('#an-preflight-fix'), /^Allow \d+ (min|s) and run$/); assert.match(await page.textContent('#an-eta'), /^~\d+(\.\d)? (s|min|h)( est\.)?$/);
const af = await runChip('airflow');
assert.equal(af.level, 'invalid'); assert.match(af.text, /too coarse to see the vents/); assert.match(af.text, /Heat and Heat 3D give the temperatures and the vent flow/);
assert.equal(await page.evaluate(() => (window.__af.analyze.state.result.summary || []).filter((x) => ['through_flow', 'dead_zone_fraction', 'max_speed'].includes(x.metric)).length), 0, 'no normal-looking zero rows');
assert.equal(await page.locator('#an-result .facts [data-metric="through_flow"]').count(), 0); assert.ok(await page.locator('#an-fix').isVisible(), 'the one tap is in the result too');
// the tap raises the time limit and starts the run; the time left is said while it works; cancel it (a real run is minutes)
await page.click('#an-fix'); await page.waitForSelector('#an-cancel', { timeout: 20000 });
assert.ok(await page.evaluate((id) => window.__af.S.project.ext[id].settings.max_seconds > 100, AFX), 'the time limit was raised');
// the pane now says the stage and the time left ("Solving the airflow (12 %) · ~40 s left")
await page.waitForSelector('#an-remaining'); assert.match(await page.textContent('#an-remaining'), /^(.+ · )?(about \d+ (s|min|h) left|~\d+ (s|min|h) left|working…|almost done)$/);
await page.click('#an-cancel'); await page.waitForSelector('#an-run'); assert.equal(await page.locator('#an-preflight').count(), 0, 'with the time it needs there is nothing to warn about');

// ───── Strength: one plain sentence, quick, the caveats behind an i tip
{
  const t0 = Date.now(); await page.evaluate(() => window.__af.openAnalysis('structural', { run: true }));
  await page.waitForSelector('#an-remaining', { timeout: 20000 }); const left = await page.textContent('#an-remaining'); assert.match(left, /^(.+ · )?(about \d+ (s|min|h) left|~\d+ (s|min|h) left|working…|almost done)$/, left);
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
  const wall = (Date.now() - t0) / 1000, v = await verdict();
  assert.match(v.text, /^Strength: the plastic takes .* times the stress worked out for a 1 m drop onto its bottom\. That is a steady push on the whole side, so it does not show that it survives a real drop\.$/, v.text); assert.ok(!/MPa|voxel|screening/.test(v.text), 'no technical words in the sentence');
  assert.ok(wall < 60, `strength took ${wall.toFixed(0)} s`); console.log(`  strength: ${wall.toFixed(1)} s, ${v.text}`);
  await page.click('#an-verdict button.i'); const tip = await page.locator('.averdict-wrap .tip').textContent(); assert.match(tip, /not a drop test/); assert.match(tip, /MPa against/);
  assert.match(await page.textContent('#an-result'), /Resolution is automatic: draft/);
  // the assumptions are folded behind "All numbers" (one details element for every number, assumption and note), no longer a separate #an-assumptions
  assert.equal(await page.locator('#an-result details#an-numbers').count(), 1, 'the long list of assumptions is folded'); assert.equal(await page.locator('#an-result details#an-numbers').evaluate((d) => d.open), false, 'folded, not open');
}

// ───── Heat and Heat 3D: one verdict
{
  const h = await runChip('thermal'), d3 = await runChip('thermal3d'), again = await runChip('thermal');
  console.log(`  heat: ${h.text}\n  heat 3D: ${d3.text}`);
  // each Heat card is one named analysis with its own verdict (np-analyses): Heat talks about the board, Heat 3D about the hottest part, and both name the other reading and say whether they agree
  assert.match(again.text, /^The board reaches/); assert.match(d3.text, /^The hottest point reaches/); assert.match(again.text, /Heat and Heat 3D (agree within \d+(\.\d)? K|differ by \d+(\.\d)? K)/); assert.ok(again.level && d3.level);
  assert.match(d3.text, /Heat and Heat 3D (agree within \d+ K|differ by \d+ K)/); assert.ok(d3.wall < 90, `heat 3D took ${d3.wall.toFixed(0)} s`);
  const gap = await page.evaluate(() => { const A = window.__af.analyze, m = (r, n) => r.summary.find((x) => x.metric === n).value, a = A.state.result, b = A.state.recent['thermal-3d'].result; return Math.max(Math.abs(m(a, 'max_component_temp') - m(b, 'max_temp')), Math.abs(m(a, 'max_outer_surface_temp') - m(b, 'max_outer_surface_temp'))); });
  assert.ok(gap < 6, `Heat and Heat 3D within 6 K on the starter, ${gap.toFixed(1)} K`);
}
assert.deepEqual(nets, [], 'no request left the page'); assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
await browser.close(); srv.close(); console.log('ok: test_ui_analysis_r2');
