// Browser smoke test for A6c (Playwright). Part of `npm test` (needs PLAYWRIGHT and CHROME; without Playwright it says so and skips with exit 0):
//   npm run build && PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_modal.mjs
// Install Modes and vibration, give the starter design a material, mounts and a duty profile with a vibration spectrum, run it on the CPU: the mode list
// shows frequency and effective mass, the mode picker swaps the shape overlay (one colour scale per field, the frequency in the legend), a stated excitation
// near the first mode is a located resonance flag in the A6a Risk list (pins, card, table), Apply fix is one undo step and a locked body refuses it.
// On the desktop run it also runs the same design on WebGPU (software, SwiftShader) and requires the frequencies to agree with the CPU run.
// Then the same on a 390 px phone: no sideways scroll, touch targets of at least 36 px, pins and the legend that leave the model visible.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_modal: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const MOD = 'xyz.mdhv.modal';
const FLAGS = ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: FLAGS });
const errors = [], nets = [];

async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage();
  // the viewport renders continuously with a software WebGL, which would starve the software WebGPU: slow the loop to 2 fps
  await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), 500); });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForSelector('#p-layers .row', { state: 'attached', timeout: 30000 });
  if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); /* phone: the gear is in the status-bar sheet */ await page.click('#gear'); await page.click('#s-ext'); await page.waitForSelector('#extdlg[open]');
  await page.click('button[data-sample="modal.alloyext"]'); await page.waitForSelector('#extconsent[open]');
  assert.match(await page.textContent('#extc-body'), /GPU|WebGPU/i, 'the consent shows the GPU permission'); await page.click('#extc-ok');
  await page.waitForSelector(`.xpkg[data-ext="${MOD}"].on`); await page.click('#extclose');
  return { ctx, page };
}
const openAnalyze = async (page, mobile) => {
  try { await page.click('#t-an', { timeout: 10000 }); /* the Analysis tab is #t-an on every viewport */ await page.waitForSelector('#an-run'); }
  catch (e) { if (process.env.MODAL_SHOT) await page.screenshot({ path: process.env.MODAL_SHOT }); throw e; }
};
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && (() => { const l = document.querySelector('#left'); return !l || l.scrollWidth <= l.clientWidth + 1; })());
const smallTargets = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.classList.contains('i') && e.type !== 'checkbox' && (e.getBoundingClientRect().height < 36 || (e.getBoundingClientRect().width < 36 && e.tagName !== 'INPUT' && e.tagName !== 'SELECT'))).map((e) => e.outerHTML.slice(0, 80)), sel);
const setSettings = (page, settings) => page.evaluate(({ id, settings }) => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'ext_set', id, key: 'settings', value: settings }], { actor: 'user' }).project); }, { id: MOD, settings });
const setDuty = (page, excitation) => page.evaluate((exc) => {
  const A = window.__af, duty = { preset: 'ui', placeholder: false, life: { years: 5, hours_per_day: 1, target_years: 5 }, shots: { per_day: 100, total: 182500, peak_g: 500, pulse_ms: 2 },
    vibration: { preset: 'handheld', psd: [[10, 0.02], [20000, 0.02]], hours: 10, ...(exc ? { excitation_hz: [exc] } : {}) }, temperature: { min_C: -20, max_C: 55, cycles_per_day: 1 }, humidity: 'dry', safety_factor: 3 };
  A.commit(A.applyOps(A.S.project, [{ op: 'set_duty', duty }], { actor: 'user' }).project);
}, excitation);
const modesOf = (page) => page.$$eval('#modes-pane [data-mode]', (els) => els.map((e) => ({ i: +e.dataset.mode, f: +e.dataset.freq, pressed: e.getAttribute('aria-pressed') })));
const runModal = async (page) => { await page.click('#an-run'); await page.waitForSelector('#an-cancel', { timeout: 10000 }).catch(() => {}); await page.waitForSelector('#an-run', { timeout: 280000 }); await page.waitForSelector('#modes-pane', { timeout: 280000 }); return modesOf(page); }; // the old result stays on screen while a run goes: wait for the run to end
let hasGpu = null;

async function flow(page, { phone }) {
  if (hasGpu === null) hasGpu = await page.evaluate(async () => !!(navigator.gpu && await navigator.gpu.requestAdapter()));
  const bodies = await page.evaluate(() => window.__af.S.result.bodies.map((b) => b.name)), b0 = bodies[0];
  await page.evaluate(({ bodies }) => {
    const A = window.__af, mats = bodies.map((b) => ({ op: 'set_body_material', body: b, material: 'petg' })), mount = bodies.map((b, i) => ({ op: 'set_condition', list: 'mounts', item: { id: 'm' + i, kind: 'fixed', body: b, face: '-z' } }));
    A.commit(A.applyOps(A.S.project, [...mats, ...mount], { actor: 'user' }).project);
  }, { bodies });
  await setDuty(page, null); await setSettings(page, { quality: 'draft', backend: 'cpu', modes: 4 });
  await openAnalyze(page, phone);
  await page.screenshot({ path: process.env.MODAL_SHOT || '/dev/null' }).catch(() => {});
  await page.selectOption('#p-analyze select[aria-label="Analysis"]', `${MOD}/modal`); await page.waitForSelector('#an-run');
  assert.ok(await page.$('[data-setting="q_factor"]') && await page.$('[data-setting="supports"]'), 'Q and the supports are settings of the analysis');
  // the first run: no excitation
  let modes = await runModal(page);
  assert.match(await page.textContent('#an-validity'), /estimate/);
  assert.ok(modes.length >= 3, `modes listed: ${modes.length}`); assert.deepEqual(modes.map((m) => m.f), modes.map((m) => m.f).slice().sort((a, b) => a - b), 'ascending');
  assert.match(await page.textContent('#modes-pane'), /% of mass along/, 'each mode row shows the effective mass');
  assert.ok(await page.$(`#an-result [data-field="mode_shape_1:${b0}"]`), 'the mode shape field is offered');
  assert.equal(modes[0].pressed, 'true', 'the first mode is drawn by default'); await page.waitForSelector('#legend:not([hidden])');
  assert.match(await page.textContent('#legend'), /mode 1/, 'the legend names the mode and its frequency'); assert.match(await page.textContent('#legend'), /Hz/);
  // the picker: pick the second mode, the overlay and the legend follow
  if (phone) await page.evaluate(() => document.querySelector('#left')?.classList.add('show'));
  await page.click('#modes-pane [data-mode="2"]'); await page.waitForFunction(() => /mode 2/.test(document.querySelector('#legend').textContent));
  modes = await modesOf(page); assert.deepEqual(modes.map((m) => m.pressed), modes.map((m) => (m.i === 2 ? 'true' : 'false')), 'one mode shown at a time');
  const shown = await page.evaluate(() => [...document.querySelectorAll('#an-result [data-field^="mode_shape_"].on')].map((b) => b.dataset.field)); assert.ok(shown.length >= 1 && shown.every((n) => n.startsWith('mode_shape_2:')), 'only the picked mode is drawn: ' + shown);
  await page.click('#modes-pane [data-mode="1"]'); await page.waitForFunction(() => /mode 1/.test(document.querySelector('#legend').textContent));
  if (phone) assert.deepEqual(await smallTargets(page, '#modes-pane [data-mode]'), [], 'the mode rows are at least 36 px');
  // the Layers sheet lists the mode shape fields
  if (phone) await page.evaluate(() => document.querySelector('#left')?.classList.remove('show'));
  await page.click('#layers-btn'); await page.waitForSelector('#layersdlg[open]'); assert.match(await page.textContent('#layersbody'), /mode 1 · [\d.]+ Hz/, 'the mode shape layer is listed with its frequency'); await page.click('#layersbody [data-act=close]');
  if (phone) { await page.click('#t-an'); await page.waitForSelector('#modes-pane'); }
  // GPU against CPU on the same grid (desktop only: it is the slow part)
  if (!phone && hasGpu) {
    const h = await page.evaluate(() => { const g = [...document.querySelectorAll('#an-result .facts > div')].find((d) => /voxel/.test(d.dataset.metric || d.textContent)); return g ? parseFloat(g.dataset.value || g.querySelector('b').textContent) : 0; });
    assert.ok(h > 0, 'the voxel size is reported');
    await setSettings(page, { quality: 'draft', backend: 'cpu', modes: 4, h_mm: h });
    const cpuAgain = (await runModal(page)).map((m) => m.f); await setSettings(page, { quality: 'draft', backend: 'gpu', modes: 4, h_mm: h });
    const gpu = (await runModal(page)).map((m) => m.f);
    assert.match(await page.textContent('#an-result'), /WebGPU|GPU/, 'the result says it ran on the GPU');
    const worst = Math.max(...gpu.slice(0, 3).map((f, i) => Math.abs(f - cpuAgain[i]) / cpuAgain[i]));
    console.log(`GPU vs CPU (software WebGPU), h ${h} mm, first three modes: cpu ${cpuAgain.slice(0, 3).map((x) => x.toFixed(1)).join(' ')} gpu ${gpu.slice(0, 3).map((x) => x.toFixed(1)).join(' ')} Hz, worst difference ${(worst * 100).toFixed(3)} %`);
    assert.ok(worst < 5e-3, `GPU and CPU frequencies agree to 0.5 %: ${worst}`);
    await setSettings(page, { quality: 'draft', backend: 'cpu', modes: 4, h_mm: h });
  }
  // a stated excitation 3 % above the first mode: a located resonance flag in the Risk list
  const f1 = Math.round(modes[0].f * 1.03); await setDuty(page, f1);
  if (phone) { await page.click('#t-an'); }
  await runModal(page); await page.waitForSelector('#risk-pane', { timeout: 60000 });
  const rows = await page.$$eval('.rflag', (els) => els.map((e) => ({ id: e.dataset.flag, sev: e.dataset.severity }))), order = ['high', 'medium', 'low', 'info'];
  assert.deepEqual(rows.map((r) => r.sev), rows.map((r) => r.sev).slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'flags are listed by severity');
  const exc = rows.find((r) => r.id.startsWith('resonance:mode1:exc')); assert.ok(exc && exc.sev === 'high', 'the mode within 3 % of the excitation is a high flag: ' + JSON.stringify(rows));
  for (const el of await page.$$('.rflag .ico')) assert.ok((await el.textContent()).trim().length >= 1, 'each flag has a shape as well as a word');
  await page.click(`.rflag[data-flag="${exc.id}"]`); const det = await page.textContent('.rdetail'); assert.match(det, /margin/); assert.match(det, /confidence/); assert.match(await page.textContent('#an-result'), /Q = 10 is an assumption/, 'Q is labelled as an assumption in the result');
  if (phone) await page.click('#risk-view');
  await page.waitForSelector('button.pin', { state: 'attached' });
  if (!phone) await page.waitForFunction(() => [...document.querySelectorAll('button.pin')].some((p) => p.style.display !== 'none'), null, { timeout: 30000 }); else await page.waitForTimeout(800);
  const [innerW, innerH] = await page.evaluate(() => [innerWidth, innerHeight]);
  const geo = await page.evaluate(() => [...document.querySelectorAll('button.pin')].filter((p) => p.style.display !== 'none').map((p) => { const r = p.getBoundingClientRect(), g = p.querySelector('.pg').getBoundingClientRect(); return { hit: [r.width, r.height], vis: [g.width, g.height] }; }));
  assert.ok(phone || geo.length >= 1, 'a pin is drawn on desktop'); for (const g of geo) { assert.ok(g.hit[0] >= 36 && g.hit[1] >= 36, 'pin hit area'); assert.ok(g.vis[0] <= 24 && g.vis[1] <= 24, 'drawn pin is small'); }
  assert.ok(geo.reduce((a, g) => a + g.vis[0] * g.vis[1], 0) / (innerW * innerH) < 0.01, 'pins cover under 1 % of the viewport');
  const hiddenWhy = await page.$$eval('button.pin', (ps) => ps.filter((p) => p.style.display === 'none').map((p) => p.dataset.hidden)); assert.ok(hiddenWhy.every((w) => w === 'under-panel' || w === 'off-screen'), 'a pin is hidden under a panel rather than drawn over it: ' + hiddenWhy);
  const legendBox = await page.evaluate(() => { const r = document.querySelector('#legend').getBoundingClientRect(), v = document.querySelector('#vp').getBoundingClientRect(); return { share: (r.width * r.height) / (v.width * v.height) }; });
  if (legendBox.share >= 0.12 && process.env.MODAL_SHOT) { console.log(await page.evaluate(() => [...document.querySelectorAll('#legend .lg')].map((r) => r.getBoundingClientRect().height + ' ' + r.innerText.replace(/\n/g, ' | ')).join('\n') + '\nvp ' + JSON.stringify(document.querySelector('#vp').getBoundingClientRect()) + ' legend ' + JSON.stringify(document.querySelector('#legend').getBoundingClientRect()))); await page.screenshot({ path: process.env.MODAL_SHOT }); }
  assert.ok(legendBox.share < 0.12, `the legend covers ${(legendBox.share * 100).toFixed(1)} % of the model view`);
  if (geo.length) {
    await page.click('button.pin:not([style*="display: none"])'); await page.waitForSelector('#pincard:not([hidden])');
    const cardH = await page.evaluate(() => ({ h: document.querySelector('#pincard').getBoundingClientRect().height, vh: innerHeight })); assert.ok(cardH.h <= cardH.vh * 0.4, 'the card leaves the model visible');
    assert.match(await page.textContent('#pincard'), /margin/); await page.click('#pincard-close');
  }
  // Apply fix: a rib is one typed-op step; a locked body refuses it and nothing changes
  if (phone) { await page.click('#t-an'); await page.waitForSelector('#risk-pane'); }
  if (!(await page.$(`.rdetail[data-flag-detail="${exc.id}"]`))) await page.click(`.rflag[data-flag="${exc.id}"]`); await page.waitForSelector(`.rdetail[data-flag-detail="${exc.id}"]`);
  const found = await page.getAttribute('.rdetail [data-apply-fix$="|rib"]', 'data-apply-fix'); assert.ok(found, 'the resonance flag offers a rib as a typed-op proposal');
  const before = await page.evaluate(() => ({ n: window.__af.S.project.features.length, u: window.__af.S.undo.length }));
  await page.evaluate((b) => { const P = window.__af.S.project; P.bodies[b] = { ...(P.bodies[b] || {}), locked: true }; }, b0);
  await page.click(`.rdetail [data-apply-fix="${found}"]`); await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => ({ n: window.__af.S.project.features.length, u: window.__af.S.undo.length })), before, 'a locked body refuses the geometric fix: nothing changed, no undo step');
  await page.evaluate((b) => { delete window.__af.S.project.bodies[b].locked; }, b0);
  await page.click(`.rdetail [data-apply-fix="${found}"]`); await page.waitForFunction((n) => window.__af.S.project.features.length === n + 1, before.n);
  assert.equal(await page.evaluate(() => window.__af.S.undo.length), before.u + 1, 'one undo step');
  await page.click('#undo'); await page.waitForFunction((n) => window.__af.S.project.features.length === n, before.n);
  assert.equal(await page.evaluate(() => window.__af.S.undo.length), before.u, 'undo returns to the state before the fix');
}

// desktop (MODAL_ONLY=phone skips it while debugging)
if (process.env.MODAL_ONLY !== 'phone') {
  const { ctx, page } = await open({ width: 1280, height: 860 }, false);
  await flow(page, { phone: false });
  assert.equal(await noSideways(page), true, 'no sideways scroll on desktop');
  await ctx.close();
}
// phone
if (process.env.MODAL_ONLY !== 'desktop') {
  const { ctx, page } = await open({ width: 390, height: 844 }, true);
  assert.equal(await noSideways(page), true, 'no sideways page scroll');
  await flow(page, { phone: true });
  assert.equal(await noSideways(page), true, 'no sideways scroll after the flow');
  assert.deepEqual(await smallTargets(page, '#p-analyze button, #p-analyze select, #p-analyze summary, #pincard button, button.pin'), [], 'touch targets stay at least 36 px with the mode list and the risk list open');
  await ctx.close();
}
if (!hasGpu) console.log('NOTE: this browser has no WebGPU; the GPU against CPU comparison was skipped.');
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no request leaves the origin');
await browser.close(); srv.close();
console.log('ok test_ui_modal');
