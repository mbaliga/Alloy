// The five analyses from a FRESH PCB enclosure template with nothing set (Playwright, software rendering, no AI model, nothing downloaded):
// Heat, Heat 3D, Airflow, Strength and Fatigue each give a real number, never a refusal; every result lists what was assumed (ASSUMED);
// the heat cards are one analysis each with their own verdict; Fatigue opens with a verdict sentence; Airflow (natural convection) is done in
// 45 s and shows a remaining-time text while it runs; an old error clears on a new run; the exported report never says NOT RUN for a stored result.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_analyses_defaults.mjs   (ANALYSES_NO_BUILD=1 skips the build)
// Several minutes (the CPU solvers are slow). Not part of `npm test` runs before it is asked for; listed in package.json after test_ui_analyses.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_analyses_defaults: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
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
const errors = [], nets = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });

// a fresh template: nothing set by the person
await page.click('#tmpl'); await page.click('#tmplm [data-tmpl="pcb-enclosure"]');
await page.waitForSelector('dialog.confirm[open]', { timeout: 5000 }).then(() => page.click('dialog.confirm [data-act=confirm]')).catch(() => {});
await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && A.S.result.bodies.some((b) => b.name === 'Cap') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 300000 });
await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 300000 });
const seeded = await page.evaluate(() => { const c = window.__af.S.project.analysis.conditions; return { heat: c.heat, mounts: c.mounts, duty: !!c.duty, undo: window.__af.S.undo.length }; });
assert.equal(seeded.heat.length, 1); assert.equal(seeded.heat[0].power_W, 1); assert.equal(seeded.heat[0].assumed, true, 'the template carries the assumed 1 W');

const out = {};
/** One tap on an analysis, from the template, with nothing else done. */
async function runKind(kind, label, { timeout = 600000, watchRemaining = false } = {}) {
  const t0 = Date.now(); let remaining = '';
  await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
  if (watchRemaining) { // the remaining-time text appears while it runs
    for (let i = 0; i < 40 && !remaining; i++) { remaining = await page.evaluate(() => { const e = document.querySelector('#an-remaining'); return e ? e.textContent : ''; }); if (!remaining) await page.waitForTimeout(250); }
  }
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout, polling: 250 });
  const wall = (Date.now() - t0) / 1000;
  assert.equal(await page.locator('#an-error').count(), 0, `${label}: no error (${await page.locator('#an-error').textContent().catch(() => '')})`);
  const v = await page.evaluate(() => ({
    text: document.querySelector('#an-verdict-text').textContent, level: document.querySelector('#an-verdict').dataset.level, label: (document.querySelector('#an-verdict-label') || {}).textContent || '',
    also: document.querySelector('#an-verdict-also') ? { text: document.querySelector('#an-verdict-also').textContent, level: document.querySelector('#an-verdict-also').dataset.level } : null,
    invalid: window.__af.analyze.state.result.invalid || '', summary: window.__af.analyze.state.result.summary.filter((s) => Number.isFinite(s.value)).length,
    failedRows: document.querySelectorAll('#an-result .verdict.fail').length, passedRows: document.querySelectorAll('#an-result .verdict.pass').length,
    assumed: [...document.querySelectorAll('#an-numbers [data-assumed]')].map((e) => e.textContent), reply: document.querySelector('#reply').textContent,
  }));
  out[label] = { ...v, wall, remaining };
  console.log(`  ${label}: ${wall.toFixed(1)} s · ${v.level} · ${v.text.slice(0, 130)}`);
  assert.ok(!v.invalid && v.level !== 'invalid', `${label}: a real result, not a refusal (${v.invalid})`); assert.ok(v.summary > 0, `${label}: numbers`);
  assert.ok(v.assumed.length > 0 && v.assumed.every((t) => /^ASSUMED/.test(t)), `${label}: ASSUMED items in All numbers: ${JSON.stringify(v.assumed)}`);
  // r15: the material (PLA for a body with none) and the 25 °C room are assumptions too, tagged ASSUMED on every card, as the report lists them
  assert.ok(v.assumed.some((t) => /^ASSUMED\s*Body "Shell" has no material[;:] PLA is assumed/.test(t)), `${label}: the assumed material is an ASSUMED item: ${JSON.stringify(v.assumed)}`);
  assert.ok(v.assumed.some((t) => /^ASSUMED\s*ambient 25 °C: room temperature, nothing was set/.test(t)), `${label}: the assumed room temperature is an ASSUMED item: ${JSON.stringify(v.assumed)}`);
  return out[label];
}

// Heat: 1 W on the board part, tagged ASSUMED and editable
const heat = await runKind('thermal', 'heat');
assert.equal(heat.label, 'Heat (estimate)'); assert.match(heat.assumed.join(' '), /1 W of heat in the board part pcb/); assert.match(heat.text, /^(The board|The hottest part) reaches about \d+ °C/);
assert.match(heat.reply, /Assumed: board heat/, 'the reply says what was assumed');
assert.ok(await page.locator('#p-analyze [data-heat="board"] .tag:has-text("assumed")').count(), 'the heat row is tagged assumed in Conditions');
// the card never contradicts itself: a headline that is not "too hot" has no failing row, and a "too hot" headline has no all-pass row
if (['ok', 'warn'].includes(heat.level) && !/close to the limit/.test(heat.text)) assert.equal(heat.failedRows, 0, 'headline fine, rows within the limits');
if (heat.level === 'bad') assert.ok(heat.failedRows > 0, 'headline too hot, a row over its limit');

const h3 = await runKind('thermal3d', 'heat3d');
assert.equal(h3.label, 'Heat 3D'); assert.ok(h3.also && /Heat \(estimate\)/.test(h3.also.text), 'both heat analyses exist: the other one is shown, labelled'); assert.match(h3.assumed.join(' '), /1 W of heat/);
if (['ok'].includes(h3.level)) assert.equal(h3.failedRows, 0); if (h3.level === 'bad') assert.ok(h3.failedRows > 0);
assert.match(h3.reply, /Heat 3D: /); assert.match(h3.reply, /Heat \(estimate\): /, 'the reply names both when both exist');

// Airflow: natural convection by default, ASSUMED, under 45 s, with a remaining-time text
const air = await runKind('airflow', 'airflow', { watchRemaining: true });
assert.ok(air.wall <= 45, `airflow took ${air.wall.toFixed(1)} s`); assert.match(air.assumed.join(' '), /natural convection/); assert.match(air.remaining, /(left|almost done|working|Building|Solving)/, 'remaining-time text while running: ' + air.remaining);
assert.ok(!/nothing drives the air/.test(await page.textContent('#p-analyze')), 'no stale "nothing drives the air" message');
assert.ok((await page.evaluate(() => window.__af.analyze.state.result.warnings.find((w) => /^Resolution:/.test(w)))) || true);
const grid = await page.evaluate(() => window.__af.analyze.state.result.warnings.filter((w) => /^Resolution:|^COARSE|^NOT CONVERGED/.test(w)));
assert.ok(grid.length > 0, 'the grid note says what was chosen and whether it settled: ' + grid.join(' | '));

// Strength: fixed base and the 1 m drop
const str = await runKind('structural', 'strength', { timeout: 600000 });
assert.match(str.text, /^Strength: (the plastic takes .* times the stress worked out for a 1 m drop onto its bottom|at risk)/);
{ // r15: every row of the FIELDS list shows its name (a long grid line squeezed it to 0 px), and no two rows read the same
  const rows = await page.evaluate(() => [...document.querySelectorAll('#an-result [data-frow]')].map((r) => { const n = r.querySelector('.nm'); return { name: n.textContent, w: n.getBoundingClientRect().width, text: r.innerText.replace(/\s+/g, ' ').trim() }; }));
  assert.ok(rows.length >= 2, 'Strength lists its fields');
  for (const r of rows) assert.ok(r.w >= 40, `the field name "${r.name}" is visible (${r.w.toFixed(0)} px)`);
  assert.equal(new Set(rows.map((r) => r.text)).size, rows.length, 'every field row reads differently: ' + rows.map((r) => r.text).join(' | '));
} assert.match(str.assumed.join(' '), /fixed mount on Shell -y/); assert.match(str.assumed.join(' '), /1 m drop onto the -y face/);

// Fatigue: Strength is used (stored) or run first with the same defaults; the headline starts with a verdict
const fat = await runKind('fatigue', 'fatigue');
assert.match(fat.text, /^(Likely to last the target life|At risk: |Not enough data)/, fat.text); assert.doesNotMatch(fat.text, /^Result:/); assert.match(fat.text, /Target life [\d.]+ years, service life [\d.]+ years/);
assert.ok(await page.locator('.rflag[data-severity]').count() >= 1, 'risks are listed');
{ // the fatigue risk shows a real margin; a capped one reads "over 1000" like the headline (r15: it read 1.00e+3), never in e-notation
  const tag = await page.locator('.rflag[data-flag^="fatigue:"] .tag').first().textContent();
  assert.ok(/margin (over 1000|[\d.]+)/.test(tag), 'a real margin on the fatigue risk: ' + tag); assert.doesNotMatch(tag, /\de[+-]\d/, 'no e-notation margin: ' + tag);
  if (/over 1000/.test(fat.text)) assert.match(tag, /margin over 1000/, 'the risk entry and the headline say the capped margin the same way');
}
assert.match(fat.assumed.join(' '), /duty profile/);
assert.equal(await page.evaluate(() => window.__af.S.undo.length), seeded.undo, 'the defaults and switching an analysis on added no undo step');

// r15: a refusal whose Converged row is no (Airflow natural, set by hand) says NOT CONVERGED on its badge; a new run removes the stale refusal and its fix button at once
const refusal = await page.evaluate(() => {
  const st = window.__af.analyze.state, r = st.result;
  st.result = { ...r, invalid: 'a snapshot, not an answer (test)', fix: { label: 'Allow 45 s and run', settings: {} }, summary: [...r.summary.filter((m) => m.metric !== 'converged'), { metric: 'converged', value: 0, unit: '' }] }; // the shape of a natural-convection run that did not settle, on the card in front
  window.__af.analyze.render();
  const out = { badge: (document.querySelector('#an-validity') || {}).textContent || '', fix: !!document.querySelector('#an-fix') };
  window.__af.analyze.run(); // starts the run and paints synchronously
  out.running = st.running; out.during = { result: !!document.querySelector('#an-result'), fix: !!document.querySelector('#an-fix') };
  return out;
});
assert.match(refusal.badge, /NOT CONVERGED/, 'the refusal badge says NOT CONVERGED: ' + refusal.badge); assert.ok(refusal.fix, 'the refusal offers its fix');
assert.ok(refusal.running, 'the new run started'); assert.deepEqual(refusal.during, { result: false, fix: false }, 'the stale refusal and its button are gone while the new run goes');
await page.waitForFunction(() => !window.__af.analyze.state.running, null, { timeout: 120000 });
// a stale message clears: force an error, change the setup, it goes away
await page.evaluate(() => { const st = window.__af.analyze.state; st.error = 'nothing drives the air (test)'; st.errKey = 'old-setup'; window.__af.analyze.run && 0; });
await page.evaluate(() => window.__af.analyze.select('xyz.mdhv.airflow', 'airflow'));
await page.waitForFunction(() => !document.querySelector('#an-error'), null, { timeout: 5000 });

// the exported report: no NOT RUN for an analysis with a stored result (Heat 3D fills the heat rows, named); NOT RUN only when truly not run
const exportItem = async (label) => {
  await page.click('#exp'); const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click(`#expm button:has-text("${label}")`)]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
};
const rep = await exportItem('Report (.html)'), html = rep.bytes.toString('utf8');
const score = (html.match(/<section id="r-score">[\s\S]*?<\/section>/) || [''])[0];
const nr = [...score.matchAll(/<tr[^>]*>(?:(?!<\/tr>)[\s\S])*?<\/tr>/g)].map((m) => m[0]).filter((r) => /mark n">NOT RUN/.test(r));
for (const r of nr) assert.ok(!/Hottest part|Outer surface|Heat/i.test(r), 'a heat row is not NOT RUN when Heat or Heat 3D has a result: ' + r.replace(/<[^>]+>/g, ' ').slice(0, 120));
assert.match(score, /Heat 3D|Hottest/, 'the heat rows are in the scorecard');
// Fatigue FIRST on another fresh template: Strength is switched on and run first with the same assumed defaults, so the risks show margins
{
  const c2 = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await c2.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const p2 = await c2.newPage(); p2.on('pageerror', (e) => errors.push(e.message)); p2.on('dialog', (d) => d.accept());
  await p2.goto(url + 'index.html?start=box'); await p2.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await p2.click('#tmpl'); await p2.click('#tmplm [data-tmpl="pcb-enclosure"]');
  await p2.waitForSelector('dialog.confirm[open]', { timeout: 5000 }).then(() => p2.click('dialog.confirm [data-act=confirm]')).catch(() => {});
  await p2.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 300000 });
  await p2.waitForFunction(() => !window.__af.S.busy, null, { timeout: 300000 });
  assert.equal(await p2.evaluate(() => (window.__af.S.project.extensions || []).some((e) => e.id === 'xyz.mdhv.structural')), false, 'Strength is not on yet');
  await p2.evaluate(() => window.__af.openAnalysis('fatigue', { run: true }));
  await p2.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 600000, polling: 250 });
  assert.equal(await p2.locator('#an-error').count(), 0, 'fatigue first: no error');
  const f2 = await p2.evaluate(() => ({ text: document.querySelector('#an-verdict-text').textContent, on: (window.__af.S.project.extensions || []).some((e) => e.id === 'xyz.mdhv.structural' && e.enabled !== false), gaps: [...document.querySelectorAll('.rflag')].map((e) => e.dataset.flag) }));
  assert.ok(f2.on, 'Strength was switched on for it'); assert.match(f2.text, /^(Likely to last the target life|At risk: )/, f2.text); assert.ok(!f2.gaps.includes('gap:structural-missing') && !f2.gaps.includes('gap:duty'), 'no missing-Strength or missing-duty gap: ' + f2.gaps.join(', ')); assert.ok(f2.gaps.some((g) => /^fatigue:/.test(g)), 'a fatigue risk with a margin');
  console.log('  fatigue first: ' + f2.text.slice(0, 120));
  await c2.close();
}
assert.deepEqual(nets, [], 'no network requests: ' + nets.join(', ')); assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ok: test_ui_analyses_defaults', JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +v.wall.toFixed(1)]))));
await browser.close(); srv.close();
