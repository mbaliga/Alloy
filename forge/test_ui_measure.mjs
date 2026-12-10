// Browser test: Measure mode. Hover anything on a designed enclosure and read its sizes (shell face, vent, connector opening, assembly part),
// click two points for a distance, no Probe button, an analysis value on hover after a Heat run, in an orthographic view the on-screen size,
// and on a 390 px touch phone a tap shows the same card pinned in the Measure panel.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_measure.mjs   (MEASURE_NO_BUILD=1 skips the build; SHOTS=<dir> saves screenshots)
// Skips without Playwright. The B-rep kernel loads on the first build, so this takes a minute or two. No customer geometry: the board is the built-in starter.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_measure: Playwright is not available.'); process.exit(0); }
if (!process.env.MEASURE_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
await new Promise((r) => srv.on('listening', r));
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

async function open(opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.fill('#ask', 'compact enclosure'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send');
  await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.length >= 2 && window.__af.S.result.status && Object.values(window.__af.S.result.status).every((s) => s.ok !== undefined), null, { timeout: 120000 });
  await page.waitForFunction(() => !/Checking|Thinking/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 });
  await page.evaluate(() => { const c = document.querySelector('#pclose'); if (c && c.offsetParent) c.click(); });
  await page.waitForTimeout(600);
  return { ctx, page };
}
/** Scan the canvas for a spot whose hit satisfies `want` (a function body over (hit, info)); returns { x, y } in page coordinates. */
const find = (page, want, step = 10) => page.evaluate(({ want, step }) => {
  const A = window.__af, cv = document.querySelector('#vp canvas'), r = cv.getBoundingClientRect(), fn = new Function('hit', 'info', want); let memoHit = null, memo = null; const info = (h) => (memoHit === h ? memo : (memoHit = h, memo = A.infoFor(h)));
  for (let y = r.top + 8; y < r.bottom - 8; y += step) for (let x = r.left + 8; x < r.right - 8; x += step) {
    if (document.elementFromPoint(x, y) !== cv) continue;
    const hit = A.view.pickAt(x, y); if (!hit) continue;
    if (fn(hit, info)) return { x, y };
  } return null;
}, { want, step });
const card = (page) => page.evaluate(() => { const c = document.querySelector('#hovercard'); return c.hidden ? null : c.textContent; });
const hoverAt = async (page, p) => { await page.mouse.move(p.x - 6, p.y - 6); await page.mouse.move(p.x, p.y); await page.waitForSelector('#hovercard:not([hidden])', { timeout: 5000 }); };

// ───────────────────────── desktop
{
  const { ctx, page } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  // the Probe button is gone; the tools are Select, Measure, Move, Rotate (and Add)
  assert.equal(await page.$('[data-mode="pick"]'), null, 'no Probe button');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#dock button, #dock .lb')].filter((b) => /probe/i.test((b.dataset.lbl || '') + b.textContent + (b.dataset.tip || ''))).length), 0, 'nothing in the toolbar says Probe');
  assert.deepEqual(await page.$$eval('#dock [data-mode], #dock [data-gz]', (b) => b.map((x) => x.dataset.lbl)), ['Select', 'Measure', 'Move', 'Rotate']);
  assert.match(await page.getAttribute('[data-mode=measure]', 'data-tip'), /Hover for sizes; tap two points/); // tip tightened to the 6-word tooltip limit; the panel line below keeps the full sentence
  assert.ok(!(await page.evaluate(() => (document.querySelector('#shortcuts, dialog') || document.body).innerHTML.includes('Pick mode'))), 'no Pick mode in the page');
  await page.click('[data-mode=measure]');
  assert.match(await page.textContent('#pickbar'), /Hover anything to see its sizes; tap two points for a distance/, 'the Measure panel says what to do');

  // the shell: name, size, area, which way it faces, thickness, distances to the edges, volume and an estimated mass
  const big = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && info(hit).rows.some((r) => r[0] === 'Face area' && parseFloat(r[1]) > 300)");
  assert.ok(big, 'a big flat face of the shell is under some pixel');
  await hoverAt(page, big);
  let t = await card(page);
  for (const re of [/Shell/, /Face size\s*\d+\.\d mm x \d+\.\d mm/, /Face area\s*\d+ mm²/, /Faces\s*(?:the (?:top|bottom) side|the (?:front|back|left|right))/, /Material thickness here\s*\d+\.\d mm/, /Length to nearest edge\s*\d+\.\d mm \((?:low|high) X end\)/, /Height to nearest edge/, /Width to nearest edge/, /Size\s*67\.8 mm long x 13\.3 mm high x 33\.2 mm wide/, /Volume\s*10\.\d+ cm³/, /Mass \(estimate\)\s*13\.\d g at 1\.24 g\/cm³/, /Point\s*X -?\d+\.\d, Y -?\d+\.\d, Z -?\d+\.\d mm/]) assert.match(t, re, 'shell card: ' + re);
  assert.ok(!/\b(pcbL|pcbW|clr|wall|undefined|NaN)\b/.test(t), 'no raw variable names or NaN: ' + t);
  assert.ok(await page.evaluate(() => window.__af.view.hoverCount()) > 0, 'the face is highlighted in the view');
  const box = await page.$eval('#hovercard', (c) => { const r = c.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, pe: getComputedStyle(c).pointerEvents }; });
  assert.ok(box.l >= 0 && box.t >= 0 && box.r <= box.w && box.b <= box.h && box.pe === 'none', 'the card is on screen and never blocks the pointer: ' + JSON.stringify(box));
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-desktop-shell.png') });
  // the card follows the pointer
  const at1 = await page.$eval('#hovercard', (c) => c.getBoundingClientRect().left);
  const big2 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && Math.abs(hit.point[0] - " + 0 + ") > 12", 14);
  await hoverAt(page, big2); assert.notEqual(await page.$eval('#hovercard', (c) => c.getBoundingClientRect().left), at1, 'the card moved with the pointer');
  // moving off the model hides it and clears the highlight
  await page.mouse.move(2, 400); await page.waitForFunction(() => document.querySelector('#hovercard').hidden && window.__af.view.hoverCount() === 0, null, { timeout: 3000 });

  // a connector opening: its size
  await page.evaluate(() => window.__af.view.setView('iso')); await page.waitForTimeout(300);
  const op = await find(page, "return !!hit.opening && info(hit) && info(hit).kind === 'opening'", 4);
  assert.ok(op, 'a connector opening is under some pixel'); await hoverAt(page, op);
  t = await card(page); assert.match(t, /opening/i); assert.match(t, /Opening\s*\d+\.\d x \d+\.\d mm/); assert.match(t, /Opening faces/);

  // an assembly part (the board and its parts behind the shell)
  const part = await find(page, "return !!hit.asm && info(hit) && info(hit).kind === 'part'", 4);
  assert.ok(part, 'an assembly part is under some pixel'); await hoverAt(page, part);
  t = await card(page); assert.match(t, /Size\s*\d+\.\d mm long x \d+\.\d mm high x \d+\.\d mm wide/); assert.match(t, /to nearest edge\s*\d+\.\d mm/);
  assert.ok(await page.evaluate(() => window.__af.view.hoverCount()) > 0, 'the part is outlined');

  // a vent: zoom to the slots in the front wall and hover one (a feature of the design, named as such)
  const vb = await page.evaluate(() => { const P = window.__af.S.project, f = P.features.find((x) => x.type === 'slot' && /low/i.test(x.name)) || P.features.find((x) => x.type === 'slot'); return { name: f.name, pos: f.pos.map(Number), patN: +f.patN || 1, patD: (f.patD || [0, 0, 0]).map(Number) }; });
  await page.evaluate((v) => { const A = window.__af, e = v.pos.map((p, i) => p + v.patD[i] * (v.patN - 1)); A.view.setView('iso'); A.view.fit({ min: v.pos.map((p, i) => Math.min(p, e[i]) - 4), max: v.pos.map((p, i) => Math.max(p, e[i]) + 4) }); }, vb);
  await page.waitForTimeout(400);
  const vent = await find(page, `return hit.body === 'Shell' && hit.point[1] < 0 && Math.abs(hit.normal[1]) < 0.3 && info(hit) && info(hit).title.startsWith(${JSON.stringify(vb.name)})`, 2);
  assert.ok(vent, 'a vent slot is under some pixel');
  await hoverAt(page, vent); t = await card(page); assert.match(t, new RegExp('^' + vb.name)); assert.match(t, /Face (?:size|area)|Diameter/); assert.match(t, /Material thickness here\s*\d/);
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-desktop-vent.png') });

  // two clicks: dx, dy, dz and the straight-line distance in the card; a third click starts again; Escape clears
  await page.evaluate(() => window.__af.view.setView('iso')); await page.evaluate(() => window.__af.view.fit()); await page.waitForTimeout(300);
  const c1 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && hit.point[0] < -10", 14), c2 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && hit.point[0] > 15", 14);
  assert.ok(c1 && c2);
  await page.mouse.click(c1.x, c1.y); assert.equal(await page.evaluate(() => window.__af.S.measure.length), 1); assert.match(await page.textContent('#pickbar'), /Point 1\s*X -?\d+\.\d\s+Y -?\d+\.\d\s+Z -?\d+\.\d mm/); assert.match(await page.textContent('#pickbar'), /Tap a second point/);
  await page.mouse.click(c2.x, c2.y);
  const m = await page.evaluate(() => window.__af.S.measure); assert.equal(m.length, 2);
  const d = m[1].map((v, i) => v - m[0][i]), tx = await page.textContent('#pickbar');
  assert.ok(tx.includes(`Distance${Math.hypot(...d).toFixed(1)} mm`), 'straight-line distance in the card: ' + tx);
  for (const [k, v] of [['Along length (X)', d[0]], ['Along height (Y)', d[1]], ['Along width (Z)', d[2]]]) assert.ok(tx.includes(`${k}${Math.abs(v).toFixed(1)} mm`), `${k}: ${tx}`);
  assert.match(tx, /Point 2/); assert.ok(!/Face area/.test(tx), 'with a mouse the details follow the pointer, the pinned card stays small');
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-desktop-distance.png') });
  await page.mouse.click(c1.x, c1.y); assert.equal(await page.evaluate(() => window.__af.S.measure.length), 1, 'a third click starts again');
  await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => window.__af.S.measure.length), 0, 'Escape clears'); assert.match(await page.textContent('#pickbar'), /Hover anything/);

  // orthographic and section: the two on-screen dimensions as drawn
  await page.evaluate(() => window.__af.view.setView('front')); await page.keyboard.press('p'); await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => window.__af.view.isOrtho()), 'orthographic');
  await page.evaluate(() => window.__af.view.fit()); await page.waitForTimeout(300);
  const sh = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face'", 10); await hoverAt(page, sh);
  assert.match(await card(page), /As drawn in this front view\s*67.8 mm across x 33.2 mm up/, await card(page));
  await page.evaluate(() => window.__af.view.setSection('x', 0)); await page.waitForTimeout(300);
  const sh2 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face'", 10); await hoverAt(page, sh2);
  assert.match(await card(page), /As drawn in this section\s*\d+\.\d mm across x 33.2 mm up/, await card(page));
  await page.evaluate(() => window.__af.view.setSection(null)); await page.keyboard.press('p'); await page.waitForTimeout(300);
  await page.evaluate(() => window.__af.view.setView('iso'));
  // perspective: no "as drawn" (it is not to scale), and a light theme still reads
  await page.evaluate(() => window.__af.view.fit()); await page.waitForTimeout(300);
  const sh3 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face'", 10); await hoverAt(page, sh3); assert.ok(!/As drawn/.test(await card(page)), 'perspective is not drawn to scale: no drawn size');
  await page.evaluate(() => document.body.classList.add('light')); await page.waitForTimeout(200);
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-desktop-light.png') });
  const cl = await page.$eval('#hovercard', (c) => { const s = getComputedStyle(c); return { c: s.color, bg: s.backgroundColor }; }); assert.notEqual(cl.c, cl.bg);
  await page.evaluate(() => document.body.classList.remove('light'));

  // an analysis value under the pointer: Heat, then hover the model in Select mode (the old Probe job) and in Measure mode
  await page.click('[data-mode=orbit]');
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 120000, polling: 250 });
  assert.equal(await page.locator('#an-error').count(), 0, 'Heat ran');
  await page.evaluate(() => { const c = document.querySelector('#pclose'); if (c && c.offsetParent) c.click(); document.querySelector('dialog[open]')?.close?.(); });
  await page.evaluate(() => window.__af.view.fit()); await page.waitForTimeout(500);
  const pv = await page.evaluate(() => { const v = window.__af.view, cv = document.querySelector('#vp canvas'), r = cv.getBoundingClientRect(); for (let y = r.top + 6; y < r.bottom - 6; y += 5) for (let x = r.left + 6; x < r.right - 6; x += 5) { if (document.elementFromPoint(x, y) !== cv) continue; const p = v.probe(x, y); if (p) return { x, y, label: p.label, unit: p.unit }; } return null; });
  assert.ok(pv, 'a Heat result is drawn on the model');
  await page.mouse.move(pv.x - 5, pv.y - 5); await page.mouse.move(pv.x, pv.y);
  await page.waitForSelector('#probe:not([hidden])', { timeout: 5000 });
  const pt = await page.textContent('#probe'); assert.ok(pt.includes(pv.label) && /-?\d+(\.\d+)? ?°?C|-?\d/.test(pt) && (!pv.unit || pt.includes(pv.unit)), 'the analysis name, value and unit on hover: ' + pt);
  await page.mouse.move(2, 400); await page.waitForSelector('#probe', { state: 'hidden', timeout: 3000 });
  if (shots) { await page.mouse.move(pv.x, pv.y); await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, 'measure-desktop-analysis.png') }); }
  await page.click('[data-mode=measure]'); await page.mouse.move(pv.x - 5, pv.y - 5); await page.mouse.move(pv.x, pv.y);
  await page.waitForSelector('#hovercard:not([hidden])'); assert.ok((await card(page)).includes(pv.label), 'the Measure card carries the analysis value too: ' + await card(page));
  await ctx.close();
}

// ───────────────────────── 390 px touch phone: a tap shows the same card, pinned in the Measure panel
{
  const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await page.evaluate(() => document.querySelector('[data-mode="measure"]').click());
  assert.equal(await page.evaluate(() => window.__af.S.mode), 'measure');
  assert.match(await page.textContent('#pickbar'), /Hover anything to see its sizes; tap two points for a distance/);
  await page.tap('#dock-more'); // on a phone the tools are one button that opens a flyout above the row
  const bb = await page.$eval('[data-mode=measure]', (b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; }); assert.ok(bb.w >= 43.5 && bb.h >= 43.5, 'Measure is a 44 px target: ' + JSON.stringify(bb));
  const a = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && info(hit).rows.some((r) => r[0] === 'Face area' && parseFloat(r[1]) > 150)", 8);
  assert.ok(a, 'a face to tap');
  await page.touchscreen.tap(a.x, a.y);
  await page.waitForFunction(() => /Face area/.test(document.querySelector('#pickbar').textContent), null, { timeout: 5000 });
  let t = await page.textContent('#pickbar');
  for (const re of [/Shell/, /Face size/, /Face area\s*\d+ mm²/, /Mass \(estimate\)/, /Point 1\s*X/, /Tap a second point/]) assert.match(t, re, 'phone card: ' + re);
  assert.ok(await page.$eval('#hovercard', (c) => c.hidden), 'no floating card without a hover');
  const pb = await page.$eval('#pickbar', (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, sw: document.scrollingElement.scrollWidth }; });
  assert.ok(pb.l >= 0 && pb.r <= pb.w && pb.sw <= pb.w, 'the card fits a 390 px phone: ' + JSON.stringify(pb));
  const bx = await page.$$eval('#pickbar button', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [r.width, r.height]; })); assert.ok(bx.every(([w, h]) => h >= 43.5 && w >= 43.5), '44 px buttons in the card: ' + JSON.stringify(bx));
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-phone-tap.png') });
  const b2 = await find(page, "return hit.body === 'Shell' && info(hit) && info(hit).kind === 'face' && Math.hypot(hit.point[0] - " + (await page.evaluate(() => window.__af.S.measure[0][0])) + ", 0) > 12", 12);
  await page.touchscreen.tap(b2.x, b2.y);
  await page.waitForFunction(() => window.__af.S.measure.length === 2);
  t = await page.textContent('#pickbar'); const m = await page.evaluate(() => window.__af.S.measure), d = m[1].map((v, i) => v - m[0][i]);
  assert.ok(t.includes(`Distance${Math.hypot(...d).toFixed(1)} mm`), 'phone distance: ' + t);
  if (shots) await page.screenshot({ path: path.join(shots, 'measure-phone-distance.png') });
  await page.click('#pickbar .mclear'); assert.equal(await page.evaluate(() => window.__af.S.measure.length), 0, 'the Clear button works with a finger');
  // leaving Measure hides the card
  await page.evaluate(() => document.querySelector('[data-mode="orbit"]').click()); assert.ok(await page.$eval('#pickbar', (e) => e.hidden));
  await ctx.close();
}

assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
assert.deepEqual(nets, [], 'no network requests outside the page origin: ' + nets.join(' '));
await browser.close(); srv.close();
console.log('test_ui_measure OK');
