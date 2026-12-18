// Reachability (Playwright): a client with no setup can run Heat 3D, Strength and Airflow. Fresh load, no enclosure: every way of asking for
// an analysis (typed prompt, the code path behind the chips, the Analysis run button) says "Design an enclosure first" with a "Design one"
// chip. Then design one, tap "More analyses" in the reply card: the Analysis tab lists Heat, Heat 3D, Airflow and Strength by plain names (chips under one short line when nothing is on yet), picking Heat 3D installs and switches it on from the app's own files (no Settings, no network) and it runs at draft quality.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_reach.mjs   (REACH_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_reach: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.REACH_NO_BUILD && !process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const T3D = 'xyz.mdhv.thermal-3d';

async function scenario(label, viewport) {
  const ctx = await browser.newContext({ viewport }), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  const reply = () => page.evaluate(() => document.querySelector('#reply')?.textContent || '');
  const noEnc = async (how) => { await page.waitForFunction(() => /Design an enclosure first/.test(document.querySelector('#reply')?.textContent || ''), null, { timeout: 15000 }); assert.ok(await page.isVisible('#reply [data-act=design-one]'), `${label}: ${how}: a Design one chip`); };

  // 0. the Analysis tab's empty state: one short line and the chips, no select, no second ANALYZE heading, no sentence repeating the names
  await page.click('#t-an'); await page.waitForSelector('#an-builtin', { state: 'visible', timeout: 15000 });
  const chipsN = await page.evaluate(() => [...document.querySelectorAll('#an-builtin .chip')].map((o) => o.textContent));
  for (const n of ['Heat (estimate)', 'Heat 3D', 'Airflow', 'Strength']) assert.ok(chipsN.includes(n), `${label}: chip ${n} in ${JSON.stringify(chipsN)}`);
  assert.equal(await page.locator('#p-analyze select').count(), 0, label + ': no picker in the empty state');
  assert.equal(await page.locator('#p-analyze .sub').count(), 0, label + ': no second ANALYZE heading');
  const lines = await page.evaluate(() => [...document.querySelectorAll('#p-analyze .hint')].map((o) => o.textContent));
  assert.equal(lines.length, 1, label + ': one short line: ' + lines); assert.ok(lines[0].split(/\s+/).length <= 12 && !/Heat 3D|Airflow|Strength/.test(lines[0]), label + ': terse, names not repeated: ' + lines[0]);
  if (label.includes('phone')) assert.equal(await page.isVisible('#ask'), false, label + ': no prompt behind the Analysis sheet');
  await page.click('#pt-design');

  // 1. no enclosure yet: never a silent nothing
  assert.equal(await page.evaluate(() => window.__af.S.project.features.some((f) => f.type === 'enclosure')), false);
  await page.evaluate(() => window.__af.openAnalysis('thermal3d', { run: true })); await noEnc('chip path');
  await page.evaluate(() => { document.querySelector('#reply .rc-x')?.click(); window.__af.replyCard.show(''); });
  await page.fill('#ask', 'is it too hot?'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send'); await noEnc('typed prompt');
  await page.evaluate(() => window.__af.replyCard.show(''));
  await page.evaluate(() => { window.__af.openAnalysis('thermal'); }); await page.waitForSelector('#an-run', { timeout: 30000 }); // opens the pane (no run)
  assert.equal(await page.isDisabled('#an-run'), false, label + ': the run button is live and answers');
  await page.click('#an-run'); await noEnc('run button');

  // 2. Design one, from the chip
  await page.click('#reply [data-act=design-one]');
  await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2 && window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 180000 });
  await page.waitForSelector('#reply [data-act=more]', { timeout: 30000 });
  assert.equal(await page.evaluate((e) => !!window.__af.S.project.extensions?.some((x) => x.id === e), T3D), false, 'Heat 3D is not switched on yet');

  // 3. the reply card: three coach chips plus More analyses; the details list the whole strip
  const labels = await page.evaluate(() => [...document.querySelectorAll('#reply .nextstrip[data-coach] .chip')].map((c) => c.textContent));
  for (const l of ['Heat', 'Make smaller', 'Point', 'More analyses']) assert.ok(labels.includes(l), `${label}: chip ${l} in ${JSON.stringify(labels)}`);
  const det = await page.evaluate(() => [...document.querySelectorAll('#reply .nsmore .chip')].map((c) => c.dataset.an).filter(Boolean));
  for (const k of ['airflow', 'thermal3d', 'structural']) assert.ok(det.includes(k), `${label}: details list ${k}: ${det}`);

  // 4. More analyses: only switches to the Analysis tab (no popover or sheet of its own); the tab lists the analyses by plain names
  await page.click('#reply [data-act=more]');
  await page.waitForSelector('#p-analyze select[aria-label="Analysis"]', { state: 'visible', timeout: 15000 });
  assert.equal(await page.getAttribute('#t-an', 'aria-selected'), 'true', label + ': More analyses ends on the Analysis tab');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'analysis');
  const opts = await page.evaluate(() => [...document.querySelectorAll('#p-analyze select[aria-label="Analysis"] option')].map((o) => o.textContent));
  for (const n of ['Heat (estimate)', 'Heat 3D', 'Airflow', 'Strength']) assert.ok(opts.includes(n), `${label}: option ${n} in ${JSON.stringify(opts)}`);
  assert.ok((await page.textContent('#an-what')).length > 10, 'a one-line description under the picker'); // terse since the copy pass (BUILT_IN.what)

  // 5. Heat 3D with no Settings step
  const reqs = []; page.on('request', (r) => reqs.push(r.url()));
  await page.selectOption('#p-analyze select[aria-label="Analysis"]', `${T3D}/thermal-3d`);
  await page.waitForFunction((e) => (window.__af.S.project.extensions || []).some((x) => x.id === e && x.enabled), T3D, { timeout: 60000 });
  assert.ok(reqs.some((u) => /ext-samples\/thermal-3d\.alloyext/.test(u)), 'installed from the app\'s own bundled sample');
  await page.waitForSelector('#an-run', { timeout: 30000 });
  assert.match(await page.textContent('#an-what'), /Heat through walls and parts/i);
  await page.evaluate((id) => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'ext_set', id, key: 'settings', value: { quality: 'draft', backend: 'cpu' } }], { actor: 'user' }).project); }, T3D);
  await page.waitForSelector('#an-run:not([disabled])'); await page.click('#an-run');
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 420000, polling: 500 });
  assert.equal(await page.locator('#an-error').count(), 0, label + ': ' + await page.locator('#an-error').textContent().catch(() => ''));
  const v = await page.evaluate(() => window.__af.analyze.state.result && { validity: window.__af.analyze.state.result.validity, id: window.__af.analyze.state.sel });
  assert.ok(v && /thermal-3d/.test(v.id), label + ': a Heat 3D result ' + JSON.stringify(v));
  console.log(`  ${label}: Heat 3D draft result: ${v.validity}`);

  // 6. a Heat run offers "See it in 3D" and says which is which
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
  await page.waitForFunction(() => /thermal-estimate/.test(window.__af.analyze.state.sel) && window.__af.analyze.state.result, null, { timeout: 120000 });
  await page.click('#pt-design'); // the reply card lives on the Model page; the prompt and dock stay hidden behind the Analysis page on a phone
  await page.waitForSelector('#reply [data-an=thermal3d]', { timeout: 15000 });
  assert.match(await reply(), /Heat is a quick estimate; Heat 3D is slower and more detailed/);
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), true, label + ': no sideways scroll');
  await ctx.close();
}
await scenario('desktop 1440', { width: 1440, height: 900 });
await scenario('phone 390', { width: 390, height: 780 });
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
assert.deepEqual(nets, [], 'nothing left this origin: ' + nets.join(', '));
console.log('test_ui_reach OK');
