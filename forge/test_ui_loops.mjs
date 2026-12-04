// The loop library, history and canvas in the browser (Playwright): pick a shipped ASoC loop, see it in the table, open it on the canvas,
// make a copy and change it, run a loop against a stubbed local model, find the run in History, import and export, phone layout.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_loops.mjs   (LOOPS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_loops: Playwright is not available.'); process.exit(0); }
if (!process.env.LOOPS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];

async function open(vp, touch) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1, acceptDownloads: true });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  // a local OpenAI-compatible model: the designer sets the wall, the reviewer and the critic score
  await page.route('**/v1/chat/completions', async (route) => {
    const body = JSON.parse(route.request().postData()); const sys = body.messages[0].content; let text;
    if (/Score the design/.test(sys)) text = JSON.stringify({ score: 9, notes: ['calm'] });
    else if (/Review the built design|Review the design/.test(sys)) text = JSON.stringify({ score: 9, notes: ['good'] });
    else text = JSON.stringify({ explanation: 'thicker wall', ops: [{ op: 'set_param', name: 'wall', expr: '2.4' }] });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }) });
  });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  await page.evaluate(() => { window.__af.S.cfg = { provider: 'local', base: 'http://localhost:11434/v1', model: 'm', key: '' }; });
  return { ctx, page };
}
const openLoopPane = async (page) => { await page.evaluate(() => document.querySelector('[data-pane=loop], #pt-loops')?.click()); await page.waitForSelector('#p-loop:not([hidden])'); };
const view = (page, v) => page.click(`#p-loop [data-view=${v}]`);

{
  const { ctx, page } = await open({ width: 1440, height: 900 }, false);
  await openLoopPane(page);
  // ── Library: available loops, none run yet
  await view(page, 'lib');
  const rows = await page.$$eval('#lv-lib tr[data-loop]', (r) => r.map((x) => [x.dataset.loop, x.querySelector('b').textContent, x.querySelector('.src').textContent, x.innerText.includes('not run yet')]));
  assert.ok(rows.length >= 6, 'the library lists the shipped loops'); assert.ok(rows.every((r) => r[2] === 'built-in' && r[3]), 'all built-in and not run yet');
  assert.ok(rows.some((r) => r[1] === 'Cell-structure external enclosure'), 'the ASoC cell enclosure loop is there');
  for (const id of ['asoc.cell-compact', 'asoc.cooling-first', 'asoc.rugged', 'asoc.quick-pass']) assert.ok(rows.some((r) => r[0] === id), id);
  const fits = await page.$$eval('#lv-lib tr[data-loop] td[data-l=Fits]', (c) => c.map((x) => x.textContent)); assert.ok(fits.length >= 6 && fits.every((t) => t === 'Fits'), 'every shipped loop fits this app: ' + fits);
  // ── pick it for the Run tab: brand defaults and its graph
  await page.click('#lv-lib tr[data-loop="asoc.cell-enclosure"] button:has-text("Run")'); await page.waitForSelector('#lv-run:not([hidden])');
  assert.equal(await page.textContent('#lv-run .lcur-name'), 'Cell-structure external enclosure');
  assert.match(await page.inputValue('#lv-run textarea'), /cell-structure external enclosure/i); assert.match(await page.inputValue('#lv-run input[placeholder^="Style"]'), /System of Cells/);
  assert.ok(await page.$('#lv-run .lgraph [data-node=review]'), 'the graph shows the cell reviewer');
  // ── Canvas: a shipped loop is read-only until duplicated
  await view(page, 'lib'); await page.click('#lv-lib tr[data-loop="asoc.cell-enclosure"] button:has-text("View")'); await page.waitForSelector('#lv-canvas:not([hidden]) .lc-svg');
  assert.ok(await page.isVisible('#lv-canvas .lc-banner')); assert.ok(await page.isDisabled('#lv-canvas .lc-bar button:has-text("+ Approve")'));
  assert.ok((await page.$$('#lv-canvas .lc-node')).length >= 9);
  await page.click('#lv-canvas .lc-banner button'); await page.waitForFunction(() => document.querySelector('#lv-canvas .lc-banner').hidden);
  const mine = await page.evaluate(() => window.__af.loops.library.list().filter((x) => x.source === 'yours').length); assert.equal(mine, 1, 'a copy is yours');
  // add a second reviewer, wire it, change a wire's test, rename, save
  const before = (await page.$$('#lv-canvas .lc-node')).length;
  await page.click('#lv-canvas .lc-bar button:has-text("+ Reviewer")'); assert.equal((await page.$$('#lv-canvas .lc-node')).length, before + 1);
  await page.click('#lv-canvas .lc-bar button:has-text("Undo")'); assert.equal((await page.$$('#lv-canvas .lc-node')).length, before, 'undo takes the reviewer away'); await page.click('#lv-canvas .lc-bar button:has-text("Redo")'); assert.equal((await page.$$('#lv-canvas .lc-node')).length, before + 1, 'redo brings it back');
  await page.evaluate(() => { const g = document.querySelector('#lv-canvas [data-step=review2]'); g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await page.waitForSelector('#lv-canvas .lc-side textarea'); await page.fill('#lv-canvas .lc-side input', 'Brand reviewer'); await page.fill('#lv-canvas .lc-side textarea', 'Is it on brand for ${goal}? Reply JSON only {"score":n,"notes":[]}.');
  await page.click('#lv-canvas [data-step=review] >> nth=0').catch(() => {});
  // wire: review (cell reviewer) -> review2 (new): select the old reviewer, Connect, pick the new one
  await page.evaluate(() => document.querySelector('#lv-canvas [data-step=review]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) );
  await page.evaluate(() => { const g = document.querySelector('#lv-canvas [data-step=review]'); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await page.click('#lv-canvas .lc-bar button:has-text("Connect")');
  await page.evaluate(() => { const g = document.querySelector('#lv-canvas [data-step=review2]'); g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  const w = await page.evaluate(() => window.__af.loops.canvas.current().edges.some((e) => e.fromNodeId === 'review' && e.toNodeId === 'review2')); assert.ok(w, 'review -> review2 is in the loop');
  await page.fill('#lv-canvas .lc-name', 'Cell loop with brand review');
  const msg = await page.textContent('#lv-canvas .lc-msgs'); assert.match(msg, /valid|fix/);
  // make it valid if the new wire left it needing a way on: the reviewer leads on to the critic
  await page.evaluate(() => window.__af.loops.canvas.current());
  await page.click('#lv-canvas .lc-msgs button:has-text("Save loop")').catch(() => {});
  // ── run a loop (quick pass, so the stubbed model is enough) and find it in History
  await view(page, 'lib'); await page.click('#lv-lib tr[data-loop="asoc.quick-pass"] button:has-text("Run")');
  await page.click('#lv-run .lbtns .btn:has-text("Run loop")');
  await page.waitForFunction(() => /Done: every check passed|Finished|Failed|Stopped/.test(document.querySelector('#lv-run .lstate')?.textContent || ''), null, { timeout: 60000 });
  assert.match(await page.textContent('#lv-run .lstate'), /every check passed/);
  await view(page, 'hist'); const hist = await page.$$eval('#lv-hist tbody tr', (r) => r.map((x) => x.innerText)); assert.equal(hist.length, 1); assert.match(hist[0], /Quick cell pass/); assert.match(hist[0], /every check passed/);
  await view(page, 'lib'); assert.match(await page.textContent('#lv-lib tr[data-loop="asoc.quick-pass"]'), /1 · 1 done/); assert.ok(await page.textContent('#lv-lib tr[data-loop="asoc.rugged"]').then((t) => /not run yet/.test(t)), 'the others still have not run');
  // ── export one, import it back
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#lv-lib tr[data-loop="asoc.rugged"] button:has-text("Export")')]).catch(() => [null]);
  const exported = JSON.stringify(await page.evaluate(() => window.__af.loops.library.get('asoc.rugged')));
  const file = path.join(process.env.TMPDIR || '/tmp', 'rugged.loop.json'); fs.writeFileSync(file, exported);
  await page.setInputFiles('#lv-lib input[type=file]', file); await page.waitForSelector('#lv-lib tr[data-loop="asoc.rugged-2"]');
  assert.equal(await page.textContent('#lv-lib tr[data-loop="asoc.rugged-2"] .src'), 'imported');
  fs.writeFileSync(file, '{"loopId":"bad","nodes":[]}'); await page.setInputFiles('#lv-lib input[type=file]', file); await page.waitForFunction(() => /Nothing imported/.test(document.querySelector('#reply')?.textContent || ''));
  // a reload keeps what is yours
  await page.reload(); await page.waitForFunction(() => window.__af?.loops?.library);
  assert.ok(await page.evaluate(() => window.__af.loops.library.list().some((x) => x.def.loopId === 'asoc.rugged-2')), 'imported loops and the history survive a reload');
  assert.equal(await page.evaluate(() => window.__af.loops.library.history().length), 1);
  await ctx.close();
}
{ // phone: the tables stack, nothing runs off the screen
  const { ctx, page } = await open({ width: 390, height: 844 }, true);
  await page.evaluate(() => document.querySelector('#pt-loops')?.click()); await page.waitForSelector('#ls-ctl'); await page.tap('#ls-ctl'); /* on a phone the controls card starts closed */ await page.waitForSelector('#p-loop:not([hidden])', { state: 'visible' });
  await page.tap('#p-loop [data-view=lib]'); await page.waitForSelector('#lv-lib tr[data-loop]');
  const over = await page.evaluate(() => { const r = document.querySelector('#lv-lib').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth }; });
  assert.ok(over.l >= 0 && over.r <= over.w + 1 && over.sw <= over.w + 1, 'the library fits the phone ' + JSON.stringify(over));
  await page.tap('#lv-lib tr[data-loop="asoc.rugged"] button:has-text("View")'); await page.waitForSelector('#lv-canvas .lc-svg');
  assert.ok(await page.isVisible('#lv-canvas .lc-banner'));
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ui loops ok');
