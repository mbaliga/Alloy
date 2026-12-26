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
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} }); return c; }; } // the Analyze pane keeps its settings behind a disclosure (closed for a new visitor): these tests drive the settings, so they open it first, as a person would
const errors = [], nets = [], times = {};
const TE = 'xyz.mdhv.thermal-estimate';

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  return page;
}
/** The next-step strip under the reply offers all four analyses. */
const chips = async (page, T) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#reply [data-an]')].map((b) => b.dataset.an)), ['thermal', 'airflow', 'thermal3d', 'structural'], T + ': four chips in the next-step strip');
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
  const v = await page.evaluate(() => ({ text: document.querySelector('#an-verdict-text').textContent, level: document.querySelector('#an-verdict').dataset.level, reported: window.__af.analyze.state.result.seconds, failed: document.querySelectorAll('#an-result .verdict.fail').length, passed: document.querySelectorAll('#an-result .verdict.pass').length, invalid: window.__af.analyze.state.result.invalid || '', label: (document.querySelector('#an-verdict-label') || {}).textContent || '', also: document.querySelector('#an-verdict-also') ? document.querySelector('#an-verdict-also').textContent : '' }));
  { const lg = await page.evaluate(() => { const e = document.querySelector('#legend'); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, W: innerWidth, H: innerHeight }; });
    if (lg) assert.ok(lg.x >= lg.W * 0.76 - 1.5 && lg.r <= lg.W + 0.5 || lg.y >= lg.H * 0.76 - 1.5 || lg.b <= lg.H * 0.25 + 0.5, `${label}: the result legend stays outside the central 25-75 % box ` + JSON.stringify(lg)); }
  times[label] = { wall: +wall.toFixed(1), reported: +v.reported.toFixed(1) };
  console.log(`  ${label}: ${wall.toFixed(1)} s wall, ${v.reported.toFixed(1)} s reported · ${v.level} · ${v.text.slice(0, 150)}`);
  return { ...v, wall };
}
const edit = (page, fn) => page.evaluate((src) => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); new Function('P', src)(P); A.commit(P); }, fn.toString().replace(/^[^{]*\{|\}$/g, ''));

async function allFour(page, T, { airflowRefused }) { // eslint-disable-line no-unused-vars
  // Heat: one tap, a sentence, no failed check
  let h = await runChip(page, 'thermal', T + ' heat');
  assert.match(h.text, /^The (board|hottest part) reaches about \d+ °C \(limit 85 °C\)/, T + ': ' + h.text); assert.equal(h.failed, 0, T + ': heat has no failed check'); assert.ok(h.reported < 15, T + ': Heat answers in seconds (about 1 to 4 s on a quiet machine), took ' + h.reported);
  // phone width: the sentence wraps inside the sheet, nothing scrolls sideways
  await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(400);
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true })); await page.click('#t-an'); /* a run on a phone answers in the card; the sheet opens when the person asks for the numbers */ await page.waitForSelector('#an-verdict', { state: 'visible', timeout: 60000 }); await page.waitForTimeout(300); // the cached result, in the phone sheet
  const pv = await page.evaluate(() => { const r = document.querySelector('#an-verdict').getBoundingClientRect(); return { right: r.right, w: innerWidth, sw: document.scrollingElement.scrollWidth, text: document.querySelector('#an-verdict-text').getBoundingClientRect().width }; });
  assert.ok(pv.right <= pv.w + 1 && pv.sw <= pv.w + 1 && pv.text > 150, T + ': the verdict fits a 390 px phone ' + JSON.stringify(pv));
  await page.setViewportSize({ width: 1280, height: 860 }); await page.waitForTimeout(300);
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
  await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') f.width = '2.4'; }); }); await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  // Heat 3D at its default resolution
  const d3 = await runChip(page, 'thermal3d', T + ' heat 3D');
  assert.match(d3.text, /^The (board|hottest point) reaches about \d+ °C \(limit 85 °C\)/, T + ': ' + d3.text); assert.ok(d3.wall < 60, T + ': Heat 3D under a minute here, took ' + d3.wall);
  // the two heat answers on one design: each card its own verdict, the other labelled, the agreement or the difference said, and which one to trust
  const again = await runChip(page, 'thermal', T + ' heat (after heat 3D)');
  const gap = await page.evaluate(() => { const A = window.__af.analyze, m = (r, n) => r.summary.find((x) => x.metric === n).value; const e = m(A.state.result, 'max_component_temp'), d = m(A.state.recent['thermal-3d'].result, 'max_temp'), o1 = m(A.state.result, 'max_outer_surface_temp'), o3 = m(A.state.recent['thermal-3d'].result, 'max_outer_surface_temp'); return Math.max(Math.abs(e - d), Math.abs(o1 - o3)); });
  const d3b = await runChip(page, 'thermal3d', T + ' heat 3D (after heat)'); // the cached Heat 3D result, now beside a Heat result of the same design
  // deliberate change (was: one merged verdict, the same words on both pages): each card is ONE named analysis with its own verdict and its own rows, and the other heat analysis is shown labelled under it
  assert.equal(again.label, 'Heat (estimate)'); assert.equal(d3b.label, 'Heat 3D'); assert.match(again.also || '', /^\W*Heat 3D/, T + ': Heat card shows Heat 3D labelled'); assert.match(d3b.also || '', /^\W*Heat \(estimate\)/, T + ': Heat 3D card shows Heat labelled');
  for (const c of [again, d3b]) { if (c.level === 'ok') assert.equal(c.failed, 0, T + ': ' + c.label + ': a fine headline has no failed row'); if (c.level === 'bad') assert.ok(c.failed > 0, T + ': ' + c.label + ': a too-hot headline has a row over its limit'); }
  if (gap > 5.5) { assert.match(again.text, /Heat and Heat 3D differ by \d+ K/); assert.match(again.text, /Trust Heat 3D for hot spots/); } else if (gap < 4.5) assert.match(again.text, /Heat and Heat 3D agree within \d+ K/);
  console.log(`  ${T}: heat vs heat 3D differ by ${gap.toFixed(1)} K: ${again.level}`);
  // Airflow: natural convection, a passive case: never a failed forced-flow check
  const af = await runChip(page, 'airflow', T + ' airflow');
  assert.equal(af.failed, 0, T + ': a passive case shows no failed check'); assert.equal(await page.locator('#an-result .verdict').count(), 0, T + ': no pass or fail rows for natural convection');
  // the starter's 2.4 mm vents need a 1.2 mm grid: too slow on a CPU, so it says so; the small assembly case fits the time limit and is solved
  // whether the grid the time allows can see the 2.4 mm vents depends on the speed measured on this device (a fast device or a GPU solves it): either way the result is honest
  airflowRefused = af.level === 'invalid';
  if (!airflowRefused) { assert.notEqual(af.level, 'invalid', T + ': ' + af.text); assert.match(af.text, /^(NOT CONVERGED\. )?Natural convection \(experimental/); assert.ok(await metric(page, 'vents') >= 1, T + ': the vents are found'); }
  else { assert.equal(af.level, 'invalid'); assert.match(af.text, /grid is too coarse to see the vents|had not settled when the run ended/); /* two honest reasons for an invalid result */ assert.match(af.text, /Allow \d+ (min|s)/); if (/grid is too coarse/.test(af.text)) assert.equal(await metric(page, 'max_speed'), null, T + ': no normal-looking zero row'); else assert.match(af.text, /snapshot, not an answer/, T + ': an unsettled run says it is a snapshot'); }
  assert.ok(await page.locator('#an-result [data-warning]').first().textContent().then((t) => t.length > 20), T + ': the reason is stated');
  { // one "no material" note per body on the card, and the airflow card discloses the gap to the Heat and Heat 3D numbers it has just been next to
    const notes = await page.locator('#an-result [data-warning]').allTextContents(), mats = notes.filter((t) => /has no material/.test(t)).map((t) => /Body "(.*?)"/.exec(t)[1]);
    assert.equal(new Set(mats).size, mats.length, T + ': one material note per body: ' + notes.filter((t) => /has no material/.test(t)).join(' | '));
    if (!airflowRefused && (await metric(page, 'max_temperature')) !== null) { assert.match(af.text, /Heat gives \d+ °C for the hottest point; Airflow and Heat (differ by|agree within) \d+ K/, T + ': ' + af.text); assert.match(af.text, /Heat 3D gives \d+ °C for the hottest point; Airflow and Heat 3D (differ by|agree within) \d+ K/, T + ': ' + af.text); }
  }
  // Strength: a screening estimate with the board's weight
  const st = await runChip(page, 'structural', T + ' strength');
  assert.match(st.text, /^Strength: (the plastic takes .* times the stress worked out for a 1 m drop onto its bottom|at risk)/, T + ': ' + st.text); assert.ok(await page.locator('#an-verdict button.i').count() > 0, T + ': the technical caveats sit behind an i tip'); assert.ok(st.wall < 45, T + ': strength under 45 s here, took ' + st.wall);
  assert.ok(await metric(page, 'board_mass') > 1, T + ': the board weighs on the case'); assert.match(await page.textContent('#an-result'), /Resolution is automatic: draft/);
}

// ───────── 1. the starter: one prompt, no model
console.log('starter enclosure');
{
  const page = await open();
  await prompt(page, 'compact enclosure for this board, 1.5 W'); await chips(page, 'starter');
  assert.equal(await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].assumed || false), false, 'the starter board has a stated power');
  await allFour(page, 'starter', { airflowRefused: true });
  // a hole-size the grid can see: wide vents let the passive airflow run for real, with informational rows only
  await edit(page, function () { P.features.forEach((f) => { if (f.type === 'slot') { f.width = '6'; f.length = '14'; } }); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  const af = await runChip(page, 'airflow', 'starter airflow (6 mm vents)');
  if (af.level === 'invalid') { assert.match(af.text, /had not settled when the run ended.*Allow \d+ (min|s) and run it again/, af.text); assert.ok(await page.locator('#an-fix').count() > 0, 'an unsettled run offers the one-tap fix'); }
  else { assert.equal(af.failed, 0); assert.match(af.text, /^Natural convection/); assert.ok(await metric(page, 'vents') >= 1, 'the vents are found'); }
  await page.context().close();
}

// ───────── 2. the enclosure around a synthetic assembly: no power in the file
console.log('synthetic assembly');
{
  const page = await open();
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board.step', mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => Object.values(window.__af.S.project.assets).some((a) => a.kind === 'assembly' && a.parts.length === 4), null, { timeout: 60000 });
  await prompt(page, 'compact enclosure for this board'); await chips(page, 'assembly');
  const heat = await page.evaluate(() => window.__af.S.project.analysis.conditions.heat);
  assert.deepEqual(heat.map((x) => [x.power_W, x.assumed]), [[1, true]], 'no power in the file: 1 W, flagged assumed');
  assert.match(await page.evaluate(() => document.querySelector('#reply').textContent), /ASSUMED/);
  const h = await runChip(page, 'thermal', 'assembly heat');
  assert.match(h.text, /Assuming 1\.0 W of board heat/); assert.ok(await page.locator('#an-assume-btn').isVisible(), 'a one-tap control to change it');
  assert.match(await page.textContent('#an-assume-btn'), /Assuming 1\.0 W: change/);
  const t1 = await metric(page, 'board_temp');
  await page.click('#an-assume-btn'); await page.fill('#an-assume-w', '3'); await page.click('#an-assume-set');
  await page.waitForFunction(() => /reaches about/.test(document.querySelector('#an-verdict-text')?.textContent || '') && !/Assuming/.test(document.querySelector('#an-verdict-text').textContent) && window.__af.S.project.analysis.conditions.heat[0].power_W === 3, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].assumed), undefined, 'a number a person typed is not an assumption'); assert.ok((await metric(page, 'board_temp')) > t1 + 5, 'three times the power is clearly hotter');
  // set the power to 0 W: the result says it is meaningless and shows no green tick
  await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: A.S.project.pcb.components.find((c) => c.role === 'board').name }, power_W: 0 } }], { actor: 'user' }).project); }); // 0 W typed by the person (an empty list is "nothing set" and gets the assumed 1 W: test_ui_analyses_defaults.mjs)
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  const z = await runChip(page, 'thermal', 'assembly heat (no power)');
  assert.equal(z.level, 'invalid'); assert.match(z.text, /^No heat source: result is meaningless/); assert.equal(z.passed, 0, 'no green ticks'); assert.equal(await page.locator('#an-result .verdict').count(), 0);
  // a small known power back (1.5 W would run this tiny sealed case over its limit, which is a fair answer too), and run all four
  await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: A.S.project.pcb.components.find((c) => c.role === 'board').name }, power_W: 0.6 } }], { actor: 'user' }).project); });
  await page.waitForFunction(() => !window.__af.analyze.state.result, null, { timeout: 30000 });
  await allFour(page, 'assembly', { airflowRefused: false });
  await page.context().close();
}

console.log('times (s):', JSON.stringify(times));
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
assert.deepEqual(nets, [], 'no request beyond the app origin: ' + nets.join(' | '));
await browser.close(); srv.close();
console.log('test_ui_analyses: ok');
