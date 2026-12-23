// Golden path of the client demo (Playwright), part of `npm test`; SHOTS=<dir> saves desktop and phone screenshots of every step.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_golden.mjs
// Import a PCB assembly STEP that carries the old case (built in code, never a real model) -> design the enclosure -> keep the old case's
// clamp (keep_from, locked) -> checks/scorecard -> heat with mounts and per-part temperatures -> the printable report -> a 3MF print plate.
// No AI is called: the design comes from the built-in planner. Run on a desktop and a phone viewport.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_golden: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep, KEEP_BOX_STEP } = await import('./tools/synth-case.mjs');
const { orientBox } = await import('../packages/core/src/assembly.js');
const step = Buffer.from(await syntheticCaseWithHookStep(R));
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const T3D = 'xyz.mdhv.thermal-3d';

async function golden(label, vp, phone) {
  const errors = [], nets = [];
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true, ...(phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  const page = await ctx.newPage(); 
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); };
  const noSideways = async (what) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: no sideways page scroll ${what}`);
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => { const A = window.__af; A.commit({ ...A.S.project, features: [], bodies: {} }); A.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board-in-case.step', mimeType: 'application/step', buffer: step });
  // 1. the assembly is in, each solid its own row, the old case tagged
  await page.waitForSelector('#design-enc', { state: 'attached', timeout: 60000 });
  if (phone) { // the import leaves the sheet closed on a phone (round 15 Q7/Q10): the reply card's Parts chip opens it
    assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, `${label}: the import leaves the sheet closed`);
    await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 }); await page.tap('#reply [data-act="parts"]'); await page.waitForSelector('#design-enc', { timeout: 5000 });
  }
  const parts = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.map((p) => p.name));
  assert.ok(parts.includes('CASE_TOP') && parts.length >= 5, 'the solids are listed separately: ' + parts.join(','));
  await noSideways('after import'); await shot('1-import');
  // 2. design the enclosure
  await page.click('#design-enc');
  await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false) && !A.S.busy; }, null, { timeout: 240000 });
  const top0 = await page.evaluate(() => window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1]);
  await shot('2-designed');
  // nothing in a Layers row spills out of it (a long part name or flag line wraps; the row must grow, not let its text sit on the next row)
  const overlaps = await page.evaluate(() => { const bad = []; for (const r of document.querySelectorAll('#p-layers .row')) { if (!r.offsetParent) continue; const rb = r.getBoundingClientRect(); for (const c of r.children) { const cb = c.getBoundingClientRect(); if (cb.height && cb.bottom > rb.bottom + 1) bad.push(r.innerText.slice(0, 30).replace(/\n/g, ' ')); } } return bad; });
  assert.deepEqual(overlaps, [], label + ': Layers rows do not overlap');
  // 3. keep the old case's clamp: the typed op (the box in the enclosure frame, as the AI or the keep panel would send it)
  const box = await page.evaluate((k) => { const A = window.__af, M = Object.values(A.S.project.assets)[0].orient; return { M, id: Object.keys(A.S.project.assets)[0] }; }, KEEP_BOX_STEP);
  const o = orientBox({ min: [KEEP_BOX_STEP[0], KEEP_BOX_STEP[2], KEEP_BOX_STEP[4]], max: [KEEP_BOX_STEP[1], KEEP_BOX_STEP[3], KEEP_BOX_STEP[5]] }, box.M);
  const kb = [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]].map((v) => Math.round(v * 10) / 10);
  await page.evaluate(({ kb, asset }) => { const A = window.__af, r = A.applyOps(A.S.project, [{ op: 'keep_from', asset, part: 'CASE_TOP', box: kb }], { actor: 'ai' }); if (r.errors && r.errors.length) throw new Error(JSON.stringify(r.errors)); A.commit(r.project); }, { kb, asset: box.id });
  await page.waitForFunction((t) => { const A = window.__af; return !A.S.busy && A.S.result && A.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1] > t + 3; }, top0, { timeout: 240000 });
  const kf = await page.evaluate(() => { const A = window.__af, f = A.S.project.features.find((x) => x.type === 'keep_from'); return { locked: f.locked, ok: A.S.result.status[f.id].ok }; });
  assert.deepEqual(kf, { locked: true, ok: true }); await shot('3-kept');
  // the lock holds against the AI: removing it is refused, plainly
  const refused = await page.evaluate(() => { const A = window.__af, f = A.S.project.features.find((x) => x.type === 'keep_from'); try { A.applyOps(A.S.project, [{ op: 'remove_feature', id: f.id }], { actor: 'ai' }); return ''; } catch (e) { return String(e.message); } });
  assert.match(refused, /locked/, 'the locked keep_from survives an AI remove');
  // 4. checks and the scorecard (exact rows on the final shell, kept region included)
  await page.evaluate(() => window.__af.runCard(true));
  await page.waitForFunction(() => window.__af.S.card && window.__af.S.card.res, null, { timeout: 240000 });
  const card = await page.evaluate(() => { const c = window.__af.S.card.res; return { n: c.checks.length, failed: c.checks.filter((k) => k.ok === false && !/advisory|sampled/i.test(JSON.stringify(k))).map((k) => k.name || k.id) }; });
  assert.ok(card.n > 5 && card.failed.length === 0, 'the scorecard passes: ' + JSON.stringify(card));
  await page.click('[data-pane=check], #t-check, #n-check').catch(() => {}); await shot('3b-checks');
  // 5. heat with mounts and per-part temperatures (the 3D package, coarse)
  await page.evaluate(() => window.__af.openAnalysis('thermal3d'));
  await page.waitForSelector('#an-run', { timeout: 60000 });
  await page.evaluate((id) => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'ext_set', id, key: 'settings', value: { quality: 'normal', backend: 'cpu' } }], { actor: 'user' }).project); }, T3D);
  await page.waitForSelector('#an-run'); await noSideways('in Analyze'); await shot('4-analyze-ready');
  await page.click('#an-run');
  await page.waitForFunction(() => document.querySelector('#an-result') || document.querySelector('#an-error'), null, { timeout: 240000 });
  assert.equal(await page.$('#an-error'), null, 'heat ran: ' + await page.evaluate(() => document.querySelector('#an-error')?.textContent));
  const parts3 = await page.evaluate(() => { const r = window.__af.analyze.state.result; return (r.summary || []).filter((s) => /part_mean/.test(JSON.stringify(s))).length; });
  assert.ok(parts3 >= 1, 'per-part temperatures are in the result');
  assert.match(await page.textContent('#an-result'), /estimate/i, 'the result keeps its estimate label');
  await noSideways('with a result'); await shot('5-heat');
  // 6. the report and 3MF (desktop menu, phone menu)
  const exportItem = async (lbl) => {
    if (!(await page.isVisible('#exp'))) await page.click('#hmore'); // on a phone the header's Export lives behind the overflow button
    await page.click('#exp'); const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click(`#expm button:has-text("${lbl}")`)]);
    return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
  };
  const rep = await exportItem('Report (.html)'), html = rep.bytes.toString('utf8');
  assert.match(rep.name, /_report\.html$/); assert.doesNotMatch(html, /<script|<link|@import/i);
  assert.ok([...html.matchAll(/<img [^>]*src="data:image/g)].length >= 3, 'the report carries its renders');
  assert.match(html, /mark p">PASS|FAIL/); assert.match(html, /estimate/i); assert.match(html, /assumed/i);
  const m3 = await exportItem('3MF (print plate)'); assert.match(m3.name, /\.3mf$/); assert.equal(m3.bytes.subarray(0, 2).toString(), 'PK');
  assert.match(m3.bytes.toString('latin1'), /3D\/3dmodel\.model/);
  if (shots) { fs.writeFileSync(path.join(shots, `${label}-report.html`), rep.bytes); fs.writeFileSync(path.join(shots, `${label}-plate.3mf`), m3.bytes); }
  await shot('6-exported');
  assert.deepEqual(errors, [], label + ' no page errors: ' + errors.join(' | '));
  assert.deepEqual(nets, [], label + ' nothing left the browser: ' + nets.join(', '));
  await ctx.close();
}
if (!process.env.GOLDEN_PHONE_ONLY) await golden('desktop', { width: 1440, height: 900 }, false);
await golden('phone', { width: 390, height: 844 }, true);
await browser.close(); srv.close();
console.log('ok test_ui_golden: import, design, keep the old clamp, checks, heat, report, 3MF on desktop and phone');
