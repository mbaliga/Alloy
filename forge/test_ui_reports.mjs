// The REPORTS page (Playwright, software rendering, no AI model, nothing downloaded from elsewhere). Geometry is generated here: the PCB
// enclosure template and a synthetic board in an old two-part case (tools/synth-case.mjs), never a real or owner-supplied model.
//   desktop 1440 x 900: the template, Reports with Heat + Strength: every section and number (units and method tags), the exact B-rep void,
//                       HTML and CSV exports (no script, no network); the panel stays left of the middle; the page pops out and back in.
//   desktop, imported:  the synthetic old case alone (Original case): the closed void and the unused space match the hand numbers within
//                       0.5 %, the locating post that dips into the USB connector is flagged; after Design, both enclosures are offered.
//   phone 390 x 844 (touch): the tab is an icon with its name in aria-label, the page opens on a one-row peek bar (the middle is the model), expands to a full sheet and folds back, 44 px targets, no sideways page scroll.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_reports.mjs   (REPORTS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_reports: Playwright is not available.'); process.exit(0); }
if (!process.env.REPORTS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep } = await import('./tools/synth-case.mjs');
const caseStep = Buffer.from(await syntheticCaseWithHookStep(R));

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let browser = null; // one browser per part, so a long part never leaves the next one a busy renderer
const launch = () => chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
async function open(viewport, touch = false) {
  if (browser) await browser.close(); browser = await launch();
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept()); page.on('crash', () => errors.push('the page crashed'));
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  return page;
}
async function template(page) {
  await page.evaluate(() => { document.querySelector('#tmpl').click(); }); await page.click('#tmplm [data-tmpl="pcb-enclosure"]');
  await page.waitForSelector('dialog.confirm[open]', { timeout: 5000 }).then(() => page.click('dialog.confirm [data-act=confirm]')).catch(() => {});
  await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && A.S.result.bodies.some((b) => b.name === 'Cap'); }, null, { timeout: 300000 });
}
async function pick(page, kinds) { for (const k of ['thermal', 'thermal3d', 'structural', 'fatigue', 'cost', 'airflow']) { const on = kinds.includes(k), box = page.locator(`#p-reports input[data-an=${k}]`); if ((await box.isChecked()) !== on) await box.click(); } }
async function runReport(page, timeout = 900000) {
  await page.click('#rp-run');
  await page.waitForSelector('#rp-progress', { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => !!document.querySelector('#rp-out') || !!document.querySelector('#rp-error'), null, { timeout, polling: 500 });
  assert.equal(await page.locator('#rp-error').count(), 0, 'no error: ' + (await page.locator('#rp-error').textContent().catch(() => '')));
}
const tile = (page, name) => page.evaluate((n) => { const d = [...document.querySelectorAll('#r-summary .score>div')].find((x) => x.querySelector('.k').textContent === n); return d ? { v: d.querySelector('b').textContent, m: (d.querySelector('.m') || {}).textContent || '' } : null; }, name);
async function exports(page, tag) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#rp-html')]);
  const html = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(dl.suggestedFilename(), /_detailed_report\.html$/);
  assert.doesNotMatch(html, /<script|<link|<iframe|@import/i, tag + ': self-contained'); assert.doesNotMatch(html, /(src|href)\s*=\s*["']\s*(https?:)?\/\//i, tag + ': nothing from the network');
  for (const id of ['r-summary', 'r-space', 'r-analyses', 'r-assumptions', 'r-warnings']) assert.ok(html.includes(`id="${id}"`), `${tag}: section ${id} in the HTML`);
  assert.match(html, /Unused space/); assert.match(html, /mm³/); assert.match(html, /class="m (exact|sampled)"/);
  const [dc] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#rp-csv')]);
  const csv = fs.readFileSync(await dc.path(), 'utf8').trim().split('\n');
  assert.equal(csv[0], 'part,family,tag,status,min_clearance_mm,nearest_wall,overlap_mm3,method');
  const n = await page.evaluate(() => window.__af.reports.state.report.rep.clearances.length);
  assert.equal(csv.length - 1, n, `${tag}: one CSV row per part`);
  return { html, csv };
}

const ONLY = process.env.REPORTS_ONLY || ''; // template | defaults | case | phone: one part alone while working on it
// ───────── desktop: the template
if (!ONLY || ONLY === 'template') {
  const page = await open({ width: 1440, height: 900 });
  await template(page);
  await page.click('#pt-reports');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'reports');
  assert.equal(await page.getAttribute('#pt-reports', 'aria-selected'), 'true');
  assert.equal(await page.locator('#rp-subj-shell').getAttribute('aria-pressed'), 'true'); assert.equal(await page.locator('#rp-subj-case').count(), 0, 'no original case in the template');
  assert.deepEqual(await page.$$eval('#p-reports input[data-an]', (b) => b.map((x) => [x.dataset.an, x.checked])), [['thermal', true], ['thermal3d', true], ['structural', true], ['fatigue', true], ['cost', true], ['airflow', false]], 'airflow off by default');
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#p-reports .rp-an .eta')].every((e) => /s|min/.test(e.textContent))), 'a time estimate on each analysis');
  await pick(page, ['thermal', 'structural']);
  const t0 = Date.now(); await runReport(page);
  console.log(`  template report in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const id of ['r-summary', 'r-space', 'rp-analyses', 'rp-assumptions', 'rp-warnings', 'rp-export']) assert.ok(await page.locator('#p-reports #' + id).isVisible(), 'section ' + id);
  const inside = await tile(page, 'Inside space'), unused = await tile(page, 'Unused space'), minc = await tile(page, 'Min clearance to walls'), maxc = await tile(page, 'Max of the minimum clearances');
  assert.match(inside.v, /^[\d,]+ mm³$/); assert.equal(inside.m, 'exact', 'the designed shell: exact B-rep void');
  assert.match(unused.v, /mm³ · \d+ %/); assert.match(minc.v, /^\d+\.\d\d mm · /); assert.match(maxc.v, /^\d+\.\d\d mm · /);
  const st = await page.evaluate(() => { const r = window.__af.reports.state.report.rep; return { cav: r.cavity.volume_mm3.value, parts: r.parts.volume_mm3.value, unused: r.unused.volume_mm3.value, n: r.clearances.length, methods: r.clearances.map((c) => c.method) }; });
  assert.ok(st.cav > st.parts && st.unused > 0 && st.unused < st.cav, JSON.stringify(st));
  assert.equal(st.n, 5, 'the five template parts'); assert.ok(st.methods.every((m) => m === 'exact'), 'exact distances on the B-rep: ' + st.methods);
  assert.equal(await page.locator('#rp-analyses [data-analysis$="/thermal-estimate"]').count(), 1, 'Heat in the report'); assert.equal(await page.locator('#rp-analyses [data-analysis$="/structural"]').count(), 1, 'Strength in the report');
  assert.match(await page.locator('#rp-assumptions').textContent(), /assumed/i, 'assumed inputs carried over');
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#r-space td.num')].filter((t) => t.textContent.trim() && t.textContent.trim() !== '–').every((t) => /mm|%|\d/.test(t.textContent))), 'numbers carry units');
  assert.ok(await page.locator('#r-space .barw .bar').count() > 0, 'the per-side bar');
  const lr = await page.evaluate(() => document.querySelector('#left').getBoundingClientRect().right);
  assert.ok(lr <= 1440 * 0.5 + 4, 'the Reports panel stays in the left half: ' + lr);
  await exports(page, 'template');
  if (shots) { await page.screenshot({ path: path.join(shots, 'reports-desktop.png') }); await page.evaluate(() => { document.querySelector('#r-summary').scrollIntoView(); }); await page.screenshot({ path: path.join(shots, 'reports-desktop-top.png') }); }
  // pop out and back in: the pane moves into its window
  await page.click('#pt-design');
  assert.ok(await page.evaluate(() => window.__af.popout.popOut('reports')));
  assert.ok(await page.locator('#pw-reports #p-reports #r-summary').isVisible(), 'the page in its window');
  assert.equal(await page.getAttribute('#pt-reports', 'data-popped'), 'true');
  await page.evaluate(() => window.__af.popout.popIn('reports'));
  assert.equal(await page.locator('#left #p-reports').count(), 1, 'the pane back in the panel');
  await page.context().close();
  console.log('ok desktop: template report, exports, pop-out');
}

// ───────── desktop, r18 Q3: Heat 3D and Strength in Analysis, then Reports with the default picks: the export never says NOT RUN
// for an analysis whose result it also carries (Fatigue ran on the Reports page; its risk row comes from the same stored result)
if (!ONLY || ONLY === 'defaults') {
  const page = await open({ width: 1440, height: 900 });
  await template(page);
  await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 300000 });
  for (const k of ['thermal3d', 'structural']) {
    await page.evaluate((x) => window.__af.openAnalysis(x, { run: true }), k);
    await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 600000, polling: 250 });
    assert.equal(await page.locator('#an-error').count(), 0, k + ': no error');
  }
  await page.click('#pt-reports');
  assert.deepEqual(await page.$$eval('#p-reports input[data-an]', (b) => b.filter((x) => x.checked).map((x) => x.dataset.an)), ['thermal', 'thermal3d', 'structural', 'fatigue', 'cost'], 'the default picks');
  await runReport(page);
  const shown = await page.$$eval('#rp-analyses [data-analysis]', (d) => d.map((x) => x.dataset.analysis.split('/')[1]));
  assert.deepEqual(shown.sort(), ['fatigue', 'print-cost', 'structural', 'thermal-3d', 'thermal-estimate'], 'five results on the page');
  const { html } = await exports(page, 'defaults');
  assert.match(html, /data-analysis="[^"]*\/fatigue"/, 'the Fatigue result is in the export');
  assert.doesNotMatch(html, /NOT RUN/, 'no NOT RUN row next to the results');
  assert.doesNotMatch(html, /not run yet/i, 'no "not run yet" in the summary or the warnings');
  await page.context().close();
  console.log('ok desktop: default picks after Heat 3D + Strength: no NOT RUN in the export');
}

// ───────── desktop: an imported model in its own (synthetic) case
if (!ONLY || ONLY === 'case') {
  const page = await open({ width: 1440, height: 900 });
  await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'old-case.step', mimeType: 'application/step', buffer: caseStep });
  await page.waitForFunction(() => { const a = Object.values(window.__af.S.project.assets || {})[0]; return a && a.parts.filter((p) => p.tag === 'case').length === 2; }, null, { timeout: 60000 });
  await page.click('#pt-reports');
  assert.equal(await page.locator('#rp-subj-case').getAttribute('aria-pressed'), 'true'); assert.equal(await page.locator('#rp-subj-shell').count(), 0);
  await pick(page, []);
  await runReport(page, 300000);
  const r = await page.evaluate(() => window.__af.reports.state.report.rep);
  // hand numbers: void 49 x 29 x 8 less the locating post below the lid (4 x 2 x 3), parts inside it = board + nuts + USB less the 10.4 mm³ the post takes
  const VOID = 49 * 29 * 8 - 4 * 2 * 3, PARTS_IN = 40 * 24 * 1.6 + 2 * 5.5 * 5.5 * 2.4 + 7.4 * 9 * 3.2 - 4 * 2 * 1.3;
  assert.equal(r.cavity.volume_mm3.method, 'exact'); assert.ok(Math.abs(r.cavity.volume_mm3.value - VOID) / VOID < 0.005, `void ${r.cavity.volume_mm3.value} vs ${VOID}`);
  assert.ok(Math.abs(r.unused.volume_mm3.value - (VOID - PARTS_IN)) / (VOID - PARTS_IN) < 0.005, `unused ${r.unused.volume_mm3.value} vs ${VOID - PARTS_IN}`);
  const usb = r.clearances.find((c) => /^USB/.test(c.name));
  assert.equal(usb.status, 'interferes'); assert.ok(Math.abs(usb.overlap_mm3 - 10.4) < 0.1, 'the post overlaps the connector by 10.4 mm³: ' + usb.overlap_mm3);
  assert.ok(await page.locator('#r-space tr.fail').count() >= 1, 'the overlap is flagged in the table');
  assert.match((await tile(page, 'Overlapping the walls')).v, /^1 part/);
  assert.ok(await page.locator('#rp-case-note').isVisible(), 'analyses need a designed enclosure: said');
  await exports(page, 'original case');
  // design a new shell: both enclosures are offered, the original case stays measurable
  await page.click('#pt-design'); await page.click('[data-pane=layers]');
  await page.waitForSelector('#design-enc', { timeout: 30000 }); await page.click('#design-enc');
  await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 300000 });
  await page.click('#pt-reports');
  assert.equal(await page.locator('#rp-subj-shell').count(), 1); assert.equal(await page.locator('#rp-subj-case').count(), 1);
  await page.click('#rp-subj-case'); assert.equal(await page.locator('#rp-subj-case').getAttribute('aria-pressed'), 'true');
  await pick(page, ['thermal', 'structural']);
  await runReport(page);
  assert.equal(await page.locator('#rp-analyses [data-analysis$="/thermal-estimate"]').count(), 1); assert.equal(await page.locator('#rp-analyses [data-analysis$="/structural"]').count(), 1);
  assert.match(await page.locator('#r-summary .sub').first().textContent(), /Original case/);
  await page.context().close();
  console.log('ok desktop: original case measured against the hand numbers; both enclosures offered after Design');
}

// ───────── phone
if (!ONLY || ONLY === 'phone') {
  const page = await open({ width: 390, height: 844 }, true);
  await template(page);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#pt-reports .pt-l')).display), 'none', 'icon only on a phone');
  assert.equal(await page.getAttribute('#pt-reports', 'aria-label'), 'Reports');
  await page.tap('#pt-reports');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'reports');
  // Q12: the page opens on the peek bar (state, Run, expand) above the page bar, so the central 5 x 5 region is the model
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__af.reports.peek()), true, 'phone: Reports opens on the peek bar');
  const central = () => page.evaluate(() => { const cv = document.querySelector('#vp canvas'), out = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = innerWidth * (0.25 + 0.125 * i), y = innerHeight * (0.25 + 0.125 * j), e = document.elementFromPoint(x, y); if (e !== cv) out.push(`${Math.round(x)},${Math.round(y)}:${e && (e.id || e.tagName)}`); } return out; });
  assert.deepEqual(await central(), [], 'phone: the central region is the model while the report is folded');
  const bar = await page.evaluate(() => { const r = document.querySelector('#left').getBoundingClientRect(), t = document.querySelector('#ptabs').getBoundingClientRect(); return { t: r.top, b: r.bottom, tabs: t.top, h: innerHeight }; });
  assert.ok(bar.t > bar.h * 0.75 && bar.b <= bar.tabs + 1, 'phone: the peek bar sits above the page bar, below the middle: ' + JSON.stringify(bar));
  assert.match(await page.locator('#rp-peek-t').textContent(), /Report on the new shell/);
  assert.ok(await page.locator('#rp-run-peek').isVisible() && await page.locator('#rp-expand').isVisible(), 'phone: Run and expand on the peek bar');
  await page.tap('#rp-expand');
  assert.equal(await page.evaluate(() => window.__af.reports.peek()), false, 'phone: expand shows the whole page');
  assert.ok(await page.locator('#rp-fold').isVisible(), 'phone: the whole page has a fold button');
  await page.tap('#rp-fold');
  assert.equal(await page.evaluate(() => window.__af.reports.peek()), true, 'phone: fold goes back to the peek bar');
  await page.tap('#rp-expand');
  await pick(page, ['thermal', 'structural']);
  await runReport(page);
  const sheet = await page.evaluate(() => { const r = document.querySelector('#left').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight }; });
  assert.ok(sheet.l <= 12 && sheet.r >= sheet.w - 12 && sheet.t < sheet.h * 0.15, 'a full sheet: ' + JSON.stringify(sheet));
  const small = await page.evaluate(() => [...document.querySelectorAll('#p-reports button,#p-reports label,#p-reports input,#p-reports .chip')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && (e.matches('input[type=checkbox]') ? false : r.height < 43.5 && !e.classList.contains('i')); }).map((e) => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height)));
  assert.deepEqual(small, [], '44 px targets on touch');
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'no sideways page scroll');
  for (const id of ['r-summary', 'r-space', 'rp-analyses', 'rp-assumptions', 'rp-warnings']) assert.equal(await page.locator('#p-reports #' + id).count(), 1, 'phone: section ' + id);
  await exports(page, 'phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'reports-phone.png') });
  // fold the finished report: the page stays Reports, the peek bar says the report is ready and the middle is the model again
  await page.tap('#rp-fold'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__af.reports.peek()), true, 'phone: fold after the run');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'reports', 'phone: folding stays on Reports');
  assert.match(await page.locator('#rp-peek-t').textContent(), /^Ready: [\d,]+ mm³ unused, tightest/);
  assert.deepEqual(await central(), [], 'phone: the central region is the model again');
  await page.context().close();
  console.log('ok phone: icon tab, peek bar, full sheet, 44 px, exports');
}

assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
assert.deepEqual(nets, [], 'no requests beyond the app: ' + nets.join(', '));
if (browser) await browser.close(); srv.close();
console.log('ok test_ui_reports');
