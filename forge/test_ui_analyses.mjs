// The four analyses in the browser, with no AI model and nothing downloaded (Playwright). On the generated starter enclosure and on the
// enclosure around a synthetic STEP assembly (built here with replicad, never a real model): each analysis runs from its chip in one tap,
// every result opens with one plain sentence, a passive airflow case shows no failed forced-flow check, a grid that cannot see the vents says so
// instead of showing zero flow, editing the vents changes the heat result, and a board with no power data runs on an ASSUMED 1 W that can be changed.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_analyses.mjs   (ANALYSES_NO_BUILD=1 skips the build)
// It takes several minutes (the CPU solvers are slow); it prints the measured time of each analysis. Not part of `npm test`: npm run test:analyses-ui.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_analyses: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.ANALYSES_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R));

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [], times = {};
const TE = 'xyz.mdhv.thermal-estimate';

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  return page;
}
const prompt = async (page, text) => {
  await page.fill('#ask', text); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send');
  await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2 && window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 120000 });
};
const metric = async (page, name) => page.evaluate((n) => { const m = (window.__af.analyze.state.result?.summary || []).find((x) => x.metric === n); return m ? m.value : null; }, name);
/** One tap on the chip of an analysis; resolves with the verdict and the seconds it took, from the tap to the result on screen. */
async function runChip(page, kind, label, { timeout = 600000 } = {}) {
  const t0 = Date.now();
  await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout, polling: 250 });
  const wall = (Date.now() - t0) / 1000;
  assert.equal(await page.locator('#an-error').count(), 0, `${label}: no error (${await page.locator('#an-error').textContent().catch(() => '')})`);
  const v = await page.evaluate(() => ({ text: document.querySelector('#an-verdict-text').textContent, level: document.querySelector('#an-verdict').dataset.level, reported: window.__af.analyze.state.result.seconds, failed: document.querySelectorAll('#an-result .verdict.fail').length, passed: document.querySelectorAll('#an-result .verdict.pass').length, invalid: window.__af.analyze.state.result.invalid || '' }));
  times[label] = { wall: +wall.toFixed(1), reported: +v.reported.toFixed(1) };
  console.log(`  ${label}: ${wall.toFixed(1)} s wall, ${v.reported.toFixed(1)} s reported · ${v.level} · ${v.text.slice(0, 150)}`);
  return { ...v, wall };
}
const edit = (page, fn) => page.evaluate((src) => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); new Function('P', src)(P); A.commit(P); }, fn.toString().replace(/^[^{]*\{|\}$/g, ''));

async function allFour(page, T, { airflowResolved }) {
  // the next-step strip offers all four analyses
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#reply .nextstrip [data-an]')].map((b) => b.dataset.an)), ['thermal', 'airflow', 'thermal3d', 'structural'], T + ': four chips in the next-step strip');
  // Heat: one tap, a sentence, no failed check
  let h = await runChip(page, 'thermal', T + ' heat');
  assert.match(h.text, /^The (board|hottest part) reaches about \d+ °C \(limit 85 °C\)/, T + ': ' + h.text); assert.equal(h.failed, 0, T + ': heat has no failed check'); assert.ok(h.reported < 8, T + ': Heat answers in a few seconds, took ' + h.reported);
  const board0 = await metric(page, 'board_temp'), area0 = await metric(page, 'vent_area_installed');
  assert.ok(area0 > 100, T + ': vent area counted ' + area0);
  // the vents are measured from the features: take them all away and the board gets hotter, the installed area is 0
  await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') f.suppressed = true; }); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  assert.equal(await page.evaluate(([id]) => (window.__af.S.project.ext[id] || {}).vents, [TE]), undefined, T + ': no vent features, no vents stored');
  h = await runChip(page, 'thermal', T + ' heat (sealed)');
  const board1 = await metric(page, 'board_temp'), area1 = await metric(page, 'vent_area_installed');
  assert.equal(area1, 0); assert.ok(board1 > board0 + 1.5, `${T}: sealing raises the board ${board0.toFixed(1)} -> ${board1.toFixed(1)} C`);
  // wider vents: cooler than the original
  await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') { f.suppressed = false; f.width = '6'; } }); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  await runChip(page, 'thermal', T + ' heat (wide vents)');
  const board2 = await metric(page, 'board_temp'), area2 = await metric(page, 'vent_area_installed'); assert.ok(area2 > area0 && board2 < board0 - 0.3, `${T}: wider vents cool it ${board0.toFixed(1)} -> ${board2.toFixed(1)} C`);
  if (!airflowResolved) { await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') f.width = '2.4'; }); }); await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 }); }
  // Heat 3D at its default resolution
  const d3 = await runChip(page, 'thermal3d', T + ' heat 3D');
  assert.match(d3.text, /^The (board|hottest part) reaches about \d+ °C \(limit 85 °C\)/, T + ': ' + d3.text); assert.ok(d3.wall < 60, T + ': Heat 3D under a minute here, took ' + d3.wall);
  if (/differ by \d+ K/.test(d3.text)) console.log('  ' + d3.text.match(/Heat and Heat 3D differ[^.]*\./)[0]);
  // Airflow: natural convection, a passive case: never a failed forced-flow check
  const af = await runChip(page, 'airflow', T + ' airflow');
  assert.equal(af.failed, 0, T + ': a passive case shows no failed check'); assert.equal(await page.locator('#an-result .verdict').count(), 0, T + ': no pass or fail rows for natural convection');
  if (airflowResolved) { assert.notEqual(af.level, 'invalid', T + ': ' + af.text); assert.match(af.text, /^Natural convection \(experimental/); }
  else { assert.equal(af.level, 'invalid'); assert.match(af.text, /grid is too coarse to see the vents/); assert.match(af.text, /Try Fine/); assert.equal(await metric(page, 'max_speed'), null, T + ': no normal-looking zero row'); }
  assert.ok(await page.locator('#an-result [data-warning]').first().textContent().then((t) => t.length > 20), T + ': the reason is stated');
  // Strength: a screening estimate with the board's weight
  const st = await runChip(page, 'structural', T + ' strength');
  assert.match(st.text, /^Strength: a 1 m drop gives a peak stress of [\d.]+ MPa against [\d.]+ MPa yield: safety factor [\d.]+ \(screening estimate/, T + ': ' + st.text);
  assert.ok(await metric(page, 'board_mass') > 1, T + ': the board weighs on the case'); assert.match(await page.textContent('#an-result'), /Resolution is automatic: draft/);
}

// ───────── 1. the starter: one prompt, no model
console.log('starter enclosure');
{
  const page = await open();
  await prompt(page, 'compact enclosure for this board, 1.5 W');
  assert.equal(await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].assumed || false), false, 'the starter board has a stated power');
  await allFour(page, 'starter', { airflowResolved: false });
  // a hole-size the grid can see: wide vents let the passive airflow run for real, with informational rows only
  await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') { f.width = '6'; f.length = '14'; } }); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  const af = await runChip(page, 'airflow', 'starter airflow (6 mm vents)');
  assert.notEqual(af.level, 'invalid', af.text); assert.equal(af.failed, 0); assert.match(af.text, /^Natural convection/); assert.ok(await metric(page, 'vents') >= 1, 'the vents are found');
  await page.context().close();
}

// ───────── 2. the enclosure around a synthetic assembly: no power in the file
console.log('synthetic assembly');
{
  const page = await open();
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board.step', mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => Object.values(window.__af.S.project.assets).some((a) => a.kind === 'assembly' && a.parts.length === 4), null, { timeout: 60000 });
  await prompt(page, 'compact enclosure for this board');
  const heat = await page.evaluate(() => window.__af.S.project.analysis.conditions.heat);
  assert.deepEqual(heat.map((x) => [x.power_W, x.assumed]), [[1, true]], 'no power in the file: 1 W, flagged assumed');
  assert.match(await page.evaluate(() => document.querySelector('#reply').innerText), /ASSUMED/);
  const h = await runChip(page, 'thermal', 'assembly heat');
  assert.match(h.text, /Assuming 1\.0 W of board heat/); assert.ok(await page.locator('#an-assume-btn').isVisible(), 'a one-tap control to change it');
  assert.match(await page.textContent('#an-assume-btn'), /Assuming 1\.0 W: change/);
  const t1 = await metric(page, 'board_temp');
  await page.click('#an-assume-btn'); await page.fill('#an-assume-w', '3'); await page.click('#an-assume-set');
  await page.waitForFunction(() => /reaches about/.test(document.querySelector('#an-verdict-text')?.textContent || '') && !/Assuming/.test(document.querySelector('#an-verdict-text').textContent) && window.__af.S.project.analysis.conditions.heat[0].power_W === 3, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].assumed), undefined, 'a number a person typed is not an assumption'); assert.ok((await metric(page, 'board_temp')) > t1 + 5, 'three times the power is clearly hotter');
  // remove all power: the result says it is meaningless and shows no green tick
  await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'remove_condition', list: 'heat', id: 'board' }], { actor: 'user' }).project); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  const z = await runChip(page, 'thermal', 'assembly heat (no power)');
  assert.equal(z.level, 'invalid'); assert.match(z.text, /^No heat source: result is meaningless/); assert.equal(z.passed, 0, 'no green ticks'); assert.equal(await page.locator('#an-result .verdict').count(), 0);
  // put 1.5 W back and run all four
  await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: A.S.project.pcb.components.find((c) => c.role === 'board').name }, power_W: 1.5 } }], { actor: 'user' }).project); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  await allFour(page, 'assembly', { airflowResolved: false });
  await page.context().close();
}

console.log('times (s):', JSON.stringify(times));
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
assert.deepEqual(nets, [], 'no request beyond the app origin: ' + nets.join(' | '));
await browser.close(); srv.close();
console.log('test_ui_analyses: ok');
