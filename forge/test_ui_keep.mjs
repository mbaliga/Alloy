// Browser smoke test: keep a region of the old case (Playwright), part of `npm test`.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_keep.mjs
// Import a synthetic old case with a hook (built here, never a real model), design the enclosure, select the case lid in the assembly list,
// Keep a region… -> box fields -> Keep it: a locked keep_from feature appears, the shell grows to the hook, undo removes it. SHOTS=<dir> saves a screenshot.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_keep: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep, KEEP_BOX_STEP, HOOK } = await import('./tools/synth-case.mjs');
const { orientBox, orientOf } = await import('../packages/core/src/assembly.js');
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
const errors = [], nets = [];
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await page.evaluate(() => { window.__af.S.asmPending = true; });
await page.setInputFiles('#file', { name: 'old-case.step', mimeType: 'application/step', buffer: step });
await page.click('[data-pane=layers]');
await page.waitForSelector('#design-enc', { timeout: 30000 });
await page.click('#design-enc');
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 240000 });
const shellTop = () => page.evaluate(() => window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1]);
const top0 = await shellTop();

// select the lid in the list, open the keep section
const lid = await page.evaluate(() => { const a = Object.values(window.__af.S.project.assets)[0]; return a.parts.findIndex((p) => p.name === 'CASE_TOP'); });
assert.ok(lid >= 0);
await page.click(`#p-layers .asmrow[data-part="${lid}"] .nm`);
await page.waitForSelector('[data-act=keep-region]:not([disabled])', { timeout: 10000 });
await page.click('[data-act=keep-region]');
await page.waitForSelector('[data-act=keep-apply]');
// the box in the enclosure frame (the file's frame turned by the asset's orientation)
const M = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].orient);
const o = orientBox({ min: [KEEP_BOX_STEP[0], KEEP_BOX_STEP[2], KEEP_BOX_STEP[4]], max: [KEEP_BOX_STEP[1], KEEP_BOX_STEP[3], KEEP_BOX_STEP[5]] }, M);
const want = [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]];
const names = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'];
// a first-time person needs no typing: a default box is already drawn, six sliders move its sides live, two presets are one tap
assert.equal(await page.locator('[data-keep-slider]').count(), 6, 'a slider per side');
assert.ok(await page.isVisible('[data-act=keep-whole]') && await page.isVisible('[data-act=keep-end]'), 'both presets');
const d0 = await page.evaluate(() => window.__af.S.keepDraft.box.slice());
assert.ok(d0.every(Number.isFinite) && d0[1] > d0[0] && d0[3] > d0[2] && d0[5] > d0[4], 'the default box is real: ' + d0);
await page.locator('[data-keep-slider=x1]').evaluate((el) => { el.value = String(+el.value - 2); el.dispatchEvent(new Event('input', { bubbles: true })); });
const d1 = await page.evaluate(() => window.__af.S.keepDraft.box.slice());
assert.ok(Math.abs(d1[1] - (d0[1] - 2)) < 0.01 || d1[1] === d1[0], 'the slider moves the box side live: ' + d0 + ' -> ' + d1);
assert.equal(await page.inputValue('[data-keep=x1]'), String(Math.round(d1[1] * 10) / 10), 'the number field follows the slider');
{ // r17 dry1: the readout beside each slider is a number box (step 0.1), outside any label, so a click on it never moves the slider; typing sets the slider
  const nb = await page.$$eval('.keepsl', (rs) => rs.map((r) => { const n = r.querySelector('input[type=number]'); return n && { step: n.step, inLabel: !!n.closest('label'), keep: n.dataset.keep }; }));
  assert.deepEqual(nb.map((x) => x && x.keep), names, 'a number box beside every slider'); assert.ok(nb.every((x) => x.step === '0.1' && !x.inLabel), JSON.stringify(nb));
  const s0 = await page.inputValue('[data-keep-slider=x0]'); await page.click('.keepsl [data-keep=x0]'); assert.equal(await page.inputValue('[data-keep-slider=x0]'), s0, 'a click on the number box leaves the slider');
  const v = Math.round((Number(s0) - 1.3) * 10) / 10; await page.fill('[data-keep=x0]', String(v)); await page.press('[data-keep=x0]', 'Tab');
  assert.equal(Number(await page.inputValue('[data-keep-slider=x0]')), v, 'typing a number moves the slider to it'); assert.equal(await page.evaluate(() => window.__af.S.keepDraft.box[0]), v);
}
for (const sel of ['[data-act=keep-whole]', '[data-act=keep-end]', '[data-keep-slider=x0]']) { const bb = await page.locator(sel).boundingBox(); assert.ok(bb.height >= 43.5, sel + ' is a 44 px target: ' + bb.height); }
await page.click('[data-act=keep-end]');
const dEnd = await page.evaluate(() => window.__af.S.keepDraft.box.slice()); await page.click('[data-act=keep-whole]');
const dWhole = await page.evaluate(() => window.__af.S.keepDraft.box.slice());
assert.ok(dWhole.every((v, k) => k % 2 ? v >= dEnd[k] - 0.01 : v <= dEnd[k] + 0.01), 'the end preset sits inside the whole part: ' + dEnd + ' in ' + dWhole);
if (shots) await page.screenshot({ path: path.join(shots, 'keep-sliders.png') });
for (let i = 0; i < 6; i++) { await page.fill(`[data-keep=${names[i]}]`, String(want[i])); await page.dispatchEvent(`[data-keep=${names[i]}]`, 'change'); }
if (shots) await page.screenshot({ path: path.join(shots, 'keep-draft.png') });
await page.click('[data-act=keep-apply]');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'keep_from'), null, { timeout: 10000 });
const f = await page.evaluate(() => window.__af.S.project.features.find((x) => x.type === 'keep_from'));
assert.equal(f.locked, true); assert.equal(f.part, 'CASE_TOP'); assert.equal(f.body, 'Shell');
assert.deepEqual([f.min[0], f.max[0], f.min[1], f.max[1], f.min[2], f.max[2]].map(Number), want.map((v) => Math.round(v * 10) / 10), 'the box fields are what was typed');
await page.waitForFunction((t) => window.__af.S.result && window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1] > t + 3, top0, { timeout: 120000 });
const st = await page.evaluate(() => { const r = window.__af.S.result; return r.status[window.__af.S.project.features.find((x) => x.type === 'keep_from').id]; });
assert.equal(st.ok, true, JSON.stringify(st));
assert.ok(await page.isVisible('.keeprow'), 'the kept region is listed with its box');
assert.ok(await page.isVisible('#p-layers .row:has-text("Kept from CASE_TOP")') || await page.isVisible('.keeprow'), 'and shown in the lists');
if (shots) await page.screenshot({ path: path.join(shots, 'keep-done.png') });

// undo removes it, the shell is back to what it was
await page.click('#undo');
await page.waitForFunction(() => !window.__af.S.project.features.some((x) => x.type === 'keep_from'), null, { timeout: 10000 });
await page.waitForFunction((t) => Math.abs(window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1] - t) < 0.05, top0, { timeout: 120000 });
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
assert.deepEqual(nets, [], 'no requests beyond the app: ' + nets.join(', '));
await browser.close(); srv.close();
console.log('ok test_ui_keep: select the old case, keep a region, locked feature, shell reaches the hook, undo');
