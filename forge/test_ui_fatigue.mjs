// Browser smoke test for A6b (Playwright). Part of `npm test` (needs PLAYWRIGHT and CHROME):
//   npm run build && PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_fatigue.mjs
// Install Structural and Fatigue, give the starter design a material, a duty profile, supports, the recoil preset, part masses (through the PCB parts
// rows: typed ops, a bad value refused) and a joint on a rail, run Strength, then run Fatigue: risk flags join the A6a Risk pane (list by severity, pins,
// detail card, table export), the life overlay is drawn with its legend and listed in the Layers sheet, Apply fix is one undoable step and a locked body
// refuses it. Then the same on a 390 px phone: no sideways scroll, touch targets of at least 36 px, pins and the card that leave the model visible.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_fatigue: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const STR = 'xyz.mdhv.structural', FAT = 'xyz.mdhv.fatigue';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const errors = [], nets = [];

async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForSelector('#p-layers .row', { state: 'attached', timeout: 30000 });
  for (const s of ['structural.alloyext', 'fatigue.alloyext']) {
    if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); /* phone: the gear is in the status-bar sheet */ await page.click('#gear'); await page.click('#s-ext'); await page.waitForSelector('#extdlg[open]');
    await page.click(`button[data-sample="${s}"]`); await page.waitForSelector('#extconsent[open]'); await page.click('#extc-ok');
    await page.waitForSelector(`.xpkg[data-ext="${s === 'fatigue.alloyext' ? FAT : STR}"].on`); await page.click('#extclose');
  }
  return { ctx, page };
}
const openAnalyze = async (page, mobile) => { await page.click('#t-an'); await page.waitForSelector('#an-run'); }; // the Analysis tab is #t-an on every viewport
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && (() => { const l = document.querySelector('#left'); return !l || l.scrollWidth <= l.clientWidth + 1; })());
const smallTargets = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.classList.contains('i') && e.type !== 'checkbox' && (e.getBoundingClientRect().height < 36 || (e.getBoundingClientRect().width < 36 && e.tagName !== 'INPUT' && e.tagName !== 'SELECT'))).map((e) => `${e.tagName}.${e.className}:${e.getAttribute('aria-label') || e.textContent.slice(0, 20)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`), sel);
const commitOps = (page, ops) => page.evaluate((o) => { const A = window.__af; A.commit(A.applyOps(A.S.project, o, { actor: 'user' }).project); }, ops);

async function flow(page, { phone }) {
  const bodies = await page.evaluate(() => window.__af.S.result.bodies.map((b) => b.name)), b0 = bodies[0];
  // parts with masses: the PCB parts rows are typed ops
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.pcb.components = [{ name: 'board', kind: 'box', role: 'board', box: [-20, 20, -10, 10, 5, 6.6] }, { name: 'mcu', kind: 'box', role: 'component', box: [-4, 4, -4, 4, 6.6, 8.6] }]; A.commit(P); });
  if (phone) await page.evaluate(() => document.querySelector('#left')?.classList.add('show'));
  await page.waitForSelector('[data-part-mass="mcu"] input');
  const mi = '[data-part-mass="mcu"] input[aria-label="Mass of mcu in grams"]';
  await page.fill(mi, '6'); await page.press(mi, 'Tab'); await page.waitForFunction(() => window.__af.S.project.pcb.components.find((c) => c.name === 'mcu').mass_g === 6);
  await page.fill(mi, '-3'); await page.press(mi, 'Tab'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__af.S.project.pcb.components.find((c) => c.name === 'mcu').mass_g), 6, 'a negative mass is refused and the project is unchanged');
  await page.selectOption('[data-part-mass="board"] select', 'rigid'); await page.waitForFunction(() => window.__af.S.project.pcb.components.find((c) => c.name === 'board').stiffness === 'rigid');
  await page.fill('[data-part-mass="board"] input', '9'); await page.press('[data-part-mass="board"] input', 'Tab'); await page.waitForFunction(() => window.__af.S.project.pcb.components.find((c) => c.name === 'board').mass_g === 9);
  // r19: the landed build redraws the panes; a redraw between typing and Tab once threw the typed number away (the line above timed out now and then).
  // Forced here: the field keeps its focus and the number, and Tab saves it
  const bi = '[data-part-mass="board"] input';
  await page.fill(bi, '11'); await page.evaluate(() => window.__af.renderPanes());
  assert.deepEqual(await page.evaluate((s) => { const e = document.querySelector(s); return [e === document.activeElement, e.value]; }, bi), [true, '11'], 'a redraw while typing keeps the field focused with the typed number');
  await page.press(bi, 'Tab'); await page.waitForFunction(() => window.__af.S.project.pcb.components.find((c) => c.name === 'board').mass_g === 11, null, { timeout: 5000 });
  await page.fill(bi, '9'); await page.press(bi, 'Tab'); await page.waitForFunction(() => window.__af.S.project.pcb.components.find((c) => c.name === 'board').mass_g === 9); // back to the mass the rest of the flow uses
  if (phone) assert.deepEqual(await smallTargets(page, '[data-part-mass] input, [data-part-mass] select'), [], 'the mass fields are at least 36 px');
  if (phone) await page.evaluate(() => document.querySelector('#left')?.classList.remove('show'));
  // the model: materials, duty, supports, the recoil preset, a joint on a rail
  await page.evaluate(({ bodies, STR }) => {
    const A = window.__af;
    const mats = bodies.map((b) => ({ op: 'set_body_material', body: b, material: 'petg' }));
    const mount = bodies.map((b, i) => ({ op: 'set_condition', list: 'mounts', item: { id: 'm' + i, kind: 'fixed', body: b, face: '-z' } }));
    const duty = { preset: 'ui', placeholder: false, life: { years: 5, hours_per_day: 1, target_years: 5 }, shots: { per_day: 100, total: 182500, peak_g: 60000, pulse_ms: 2 }, vibration: { preset: 'handheld', psd: [[10, 0.005], [200, 0.005]], hours: 10 }, temperature: { min_C: -20, max_C: 55, cycles_per_day: 1 }, humidity: 'dry', safety_factor: 3 };
    const joint = { id: 'J1', name: 'Clamp cross-bolt', where: [0, 0, 8], axis: '+z', bolt: { size: 'M3', grade: '8.8', length_mm: 16 }, tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.9, nut_factor: 0.2 }, mu_clamp: 0.2, thread_locker: false, clamps: [{ body: bodies[0], thickness_mm: 3 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }], insert: 'none', thread_in: 'metal' };
    A.commit(A.applyOps(A.S.project, [...mats, ...mount, { op: 'set_duty', duty }, { op: 'set_joint', joint }, { op: 'ext_set', id: STR, key: 'settings', value: { quality: 'draft', backend: 'cpu', h_mm: 3, preset: 'recoil', preset_g: 1000, preset_dir: '+y' } }], { actor: 'user' }).project);
  }, { bodies, STR });
  await openAnalyze(page, phone);
  // Strength first (recoil preset), then Fatigue
  await page.selectOption('#p-analyze select[aria-label="Analysis"]', `${STR}/structural`); await page.waitForSelector('#an-run');
  await page.click('#an-run'); await page.waitForSelector('#an-result', { timeout: 240000 });
  assert.match(await page.textContent('#an-result'), /lumped mass|Lumped mass/, 'the part masses are in the Strength result');
  await page.selectOption('#p-analyze select[aria-label="Analysis"]', `${FAT}/fatigue`);
  assert.ok(await page.$('[data-setting="mean_stress"]') && await page.$('[data-setting="thermal_restraint"]'), 'the Gerber option and the restraint are settings of the analysis');
  await page.click('#an-run'); await page.waitForSelector('#risk-pane', { timeout: 120000 });
  assert.match(await page.textContent('#an-validity'), /estimate/);
  const rows = await page.$$eval('.rflag', (els) => els.map((e) => e.dataset.severity)), order = ['high', 'medium', 'low', 'info'];
  assert.ok(rows.length >= 3, `flags listed: ${rows.length}`); assert.deepEqual(rows, rows.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'flags are listed by severity');
  assert.ok(await page.$(`.rflag[data-flag="fatigue:${b0}"]`), `the fatigue:${b0} flag is in the list`);
  for (const el of await page.$$('.rflag .ico')) assert.ok((await el.textContent()).trim().length >= 1, 'each flag has a shape as well as a word');
  { const vis = await page.$$eval('.rflag', (els) => els.map((e) => e.textContent.trim().replace(/\s+/g, ' '))); assert.equal(new Set(vis).size, vis.length, 'no two risk rows with the same visible text: ' + vis.join(' | ')); }
  // the life overlay: a field per body, drawn with a legend in years, listed in the Layers sheet
  const fieldNames = await page.$$eval('#an-result [data-field]', (b) => b.map((x) => x.getAttribute('data-field')));
  assert.ok(fieldNames.includes(`fatigue_life_years:${b0}`), 'the life field is offered: ' + fieldNames);
  await page.waitForSelector('#legend:not([hidden])'); assert.match(await page.textContent('#legend'), /years/);
  assert.match(await page.textContent('#legend'), /drawn up to 50 years \(capped\)/, 'r17: the legend names its draw cap (10 x the 5-year target), so a capped scale is not read as the life');
  for (const t of await page.$$eval('#an-numbers [data-capped] b', (b) => b.map((x) => x.textContent))) assert.match(t, /^over .+ \(capped\)$/, 'a capped row says so: ' + t);
  if (phone) await page.evaluate(() => document.querySelector('#left')?.classList.remove('show'));
  await page.click('#layers-btn'); await page.waitForSelector('#layersdlg[open]'); assert.match(await page.textContent('#layersbody'), /fatigue_life_years/); await page.click('#layersbody [data-act=close]');
  if (phone) { await page.click('#t-an'); await page.waitForSelector('#risk-pane'); }
  // a flag opens with why, numbers, confidence and fix; pins; the card
  await page.click('.rflag'); const det = await page.textContent('.rdetail'); assert.match(det, /margin/); assert.match(det, /confidence/); assert.match(det, /fix/);
  if (phone) await page.click('#risk-view');
  await page.waitForSelector('button.pin', { state: 'attached' });
  if (!phone) await page.waitForFunction(() => [...document.querySelectorAll('button.pin')].some((p) => p.style.display !== 'none'), null, { timeout: 30000 });
  else await page.waitForTimeout(800);
  const [innerW, innerH] = await page.evaluate(() => [innerWidth, innerHeight]);
  const geo = await page.evaluate(() => [...document.querySelectorAll('button.pin')].filter((p) => p.style.display !== 'none').map((p) => { const r = p.getBoundingClientRect(), g = p.querySelector('.pg').getBoundingClientRect(); return { hit: [r.width, r.height], vis: [g.width, g.height], vp: [innerWidth, innerHeight] }; }));
  assert.ok(phone || geo.length >= 1, 'a pin is drawn on desktop'); for (const g of geo) { assert.ok(g.hit[0] >= 36 && g.hit[1] >= 36, 'pin hit area'); assert.ok(g.vis[0] <= 24 && g.vis[1] <= 24, 'drawn pin is small'); }
  assert.ok(geo.reduce((a, g) => a + g.vis[0] * g.vis[1], 0) / (innerW * innerH) < 0.01, 'pins cover under 1 % of the viewport');
  const hiddenWhy = await page.$$eval('button.pin', (ps) => ps.filter((p) => p.style.display === 'none').map((p) => p.dataset.hidden)); assert.ok(hiddenWhy.every((w) => w === 'under-panel' || w === 'off-screen'), 'a pin is hidden under a panel rather than drawn over it: ' + hiddenWhy);
  const legendBox = await page.evaluate(() => { const r = document.querySelector('#legend').getBoundingClientRect(), v = document.querySelector('#vp').getBoundingClientRect(); return { share: (r.width * r.height) / (v.width * v.height) }; });
  assert.ok(legendBox.share < 0.12, `the legend covers ${(legendBox.share * 100).toFixed(1)} % of the model view`);
  if (geo.length) {
    await page.click('button.pin:not([style*="display: none"])'); await page.waitForSelector('#pincard:not([hidden])');
    const cardH = await page.evaluate(() => ({ h: document.querySelector('#pincard').getBoundingClientRect().height, vh: innerHeight })); assert.ok(cardH.h <= cardH.vh * 0.4, 'the card leaves the model visible');
    assert.match(await page.textContent('#pincard'), /margin/); await page.click('#pincard-close');
  }
  // the fatigue flag from the list: why, numbers, confidence, fix and a typed-op proposal (a rib: the starter design has no enclosure feature to thicken)
  if (phone) { await page.click('#t-an'); await page.waitForSelector('#risk-pane'); }
  const sel = `.rflag[data-flag="fatigue:${b0}"]`; if (!(await page.$(`.rdetail[data-flag-detail="fatigue:${b0}"]`))) await page.click(sel); await page.waitForSelector(`.rdetail[data-flag-detail="fatigue:${b0}"]`);
  const found = await page.getAttribute(`.rdetail [data-apply-fix$="|rib"]`, 'data-apply-fix'); assert.ok(found, 'a fatigue flag offers a rib as a typed-op proposal');
  assert.match(await page.textContent(`.rdetail[data-flag-detail="fatigue:${b0}"]`), /no fillet operation/, 'the missing fillet is said, not faked');
  const before = await page.evaluate(() => ({ n: window.__af.S.project.features.length, u: window.__af.S.undo.length }));
  // a locked body refuses the fix from the card and nothing changes (the lock is set in place so the open result and its card stay)
  await page.evaluate((b) => { const P = window.__af.S.project; P.bodies[b] = { ...(P.bodies[b] || {}), locked: true }; }, b0);
  await page.click(`.rdetail [data-apply-fix="${found}"]`); await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => ({ n: window.__af.S.project.features.length, u: window.__af.S.undo.length })), before, 'a locked body refuses the geometric fix: nothing changed, no undo step');
  assert.ok(await page.$(`.rdetail [data-apply-fix="${found}"]`), 'the flag stays open after a refusal');
  await page.evaluate((b) => { delete window.__af.S.project.bodies[b].locked; }, b0);
  await page.click(`.rdetail [data-apply-fix="${found}"]`);
  await page.waitForFunction((n) => window.__af.S.project.features.length === n + 1, before.n);
  assert.equal(await page.evaluate(() => window.__af.S.undo.length), before.u + 1, 'one undo step');
  await page.click('#undo'); await page.waitForFunction((n) => window.__af.S.project.features.length === n, before.n);
  assert.equal(await page.evaluate(() => window.__af.S.undo.length), before.u, 'undo returns to the state before the fix');
  // the table export
  await page.click('#an-run').catch(() => {}); await page.waitForSelector('#risk-pane', { timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#risk-csv')]);
  assert.match(dl.suggestedFilename(), /_risk_flags\.csv$/); assert.match(fs.readFileSync(await dl.path(), 'utf8').split(/\r?\n/)[0], /severity/);
}

// desktop
{
  const { ctx, page } = await open({ width: 1280, height: 860 }, false);
  await flow(page, { phone: false });
  assert.equal(await noSideways(page), true, 'no sideways scroll on desktop');
  await ctx.close();
}
// phone
{
  const { ctx, page } = await open({ width: 390, height: 844 }, true);
  assert.equal(await noSideways(page), true, 'no sideways page scroll');
  await flow(page, { phone: true });
  assert.equal(await noSideways(page), true, 'no sideways scroll after the flow');
  assert.deepEqual(await smallTargets(page, '#p-analyze button, #p-analyze select, #p-analyze summary, #pincard button, button.pin'), [], 'touch targets stay at least 36 px with the risk list open');
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no request leaves the origin');
await browser.close(); srv.close();
console.log('ok test_ui_fatigue');
