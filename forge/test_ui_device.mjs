// Browser test for a DEVICE import (Playwright), part of `npm test`. It needs a browser:
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_device.mjs
// Without Playwright it says so and skips (exit 0). The STEP is a synthetic look-alike built here with replicad (tools/synth-device.mjs, 226 solids:
// a plate whose box wraps tiny parts, a speck, a battery, a switch, pins, magnets, hardware, tiny parts, a five-solid old case; never a real model).
// Desktop 1440x900 and phone 390x844 (touch): import through the file input, the page stays responsive while the file is read, the board is the plate
// (not the speck), the one-line summary and the families (one role each, 44 px targets on the phone, no sideways scroll), the per-solid list is drawn
// on demand and in windows (the panel stays fast with 226 solids), the reply says what it wrapped, "Slimmer" then "Organic" re-design (the scorecard row
// "Every kept part is inside" passes), a family role changes in one tap, and nothing overlaps or lands in the central part of the view.
// SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_device: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });

const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticDeviceStep } = await import('./tools/synth-device.mjs');
const step = Buffer.from(await syntheticDeviceStep(R, { smalls: 207 }));
const deep = Buffer.from(await syntheticDeviceStep(R, { smalls: 40, deepStick: true, magnetsFlush: true })); // r19 Q9: pogo pins between two magnets that reach their tip plane
const FILE = 'device-assembly-rev-A.step';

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
const open = async (ctx) => {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 }); return page;
};
const reply = (page) => page.evaluate(() => (document.querySelector('#reply') || {}).textContent || '');
const waitReply = (page, re, ms = 150000) => page.waitForFunction((src) => new RegExp(src).test((document.querySelector('#reply') || {}).textContent || ''), re.source, { timeout: ms });
const press = async (page, sel, touch) => { if (touch) await page.tap(sel); else await page.click(sel); };
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, W: innerWidth, H: innerHeight } : null; }, sel);
const hit = (a, b) => a && b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;

async function run(label, ctx, touch) {
  const page = await open(ctx);
  await page.evaluate(() => { localStorage.clear(); window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
  // the page stays responsive while the file is read: a timer keeps ticking in the page
  await page.evaluate(() => { window.__ticks = 0; window.__tk = setInterval(() => { window.__ticks++; }, 50); window.__af.S.asmPending = true; });
  const t0 = Date.now();
  await page.setInputFiles('#file', { name: FILE, mimeType: 'application/step', buffer: step });
  await waitReply(page, /Read device-assembly-rev-A/, 120000);
  const tRead = Date.now() - t0, ticks = await page.evaluate(() => window.__ticks);
  assert.ok(tRead < 60000, `${label}: import took ${tRead} ms`); assert.ok(ticks >= 3, `${label}: the page kept ticking while the file was read (${ticks} ticks in ${tRead} ms)`);
  assert.match(await reply(page), /226 solids, board found, 220 parts to wrap, old case 5\.[^]*226 solids: board/, label + ': the plate is the board'); // r18 Q7: the headline names the solids, the board and the case
  const st = await page.evaluate(() => { const A = window.__af, a = Object.values(A.S.project.assets)[0], b = a.parts.findIndex((p) => p.tag === 'board'); return { board: a.parts[b].name, speck: a.parts.find((p) => p.name === 'THERMAL_TAB').tag, cases: a.parts.filter((p) => p.tag === 'case').length, kept: a.parts.filter((p) => p.tag === 'component').length }; });
  assert.equal(st.board, 'OPEN_CASCADE_STEP_TRANSLATOR-1', label + ': the speck is not the board'); assert.equal(st.speck, 'component'); assert.equal(st.cases, 5); assert.equal(st.kept, 226 - 6);

  // the families: one line, one role per family, 44 px targets on a phone, no sideways scroll, the per-solid list is not drawn until asked
  // on a phone the import leaves the Layers sheet closed (the model fills the view; round 15 Q7/Q10): the reply card's Parts chip opens it
  if (touch) {
    await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 });
    assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, label + ': the import does not open the sheet');
    await page.tap('#reply [data-act="parts"]'); await page.waitForSelector('#left.show');
  } else await page.click('#left [data-pane=layers]');
  await page.waitForSelector('#fam-summary');
  const sum = await page.textContent('#fam-summary'); assert.match(sum, /^226 solids: board, battery/); assert.match(sum, /4 pins/); assert.match(sum, /2 magnets/); assert.match(sum, /old case 5/);
  { const big = await page.evaluate(() => [...document.querySelectorAll('#fam-list .famrow .fnm b')].map((b) => /^(\d+) × (.+)$/.exec(b.textContent)).filter(Boolean).map((m) => [+m[1], m[2]]).sort((x, y) => y[0] - x[0])[0]);
    assert.ok(big && new RegExp(`\\b${big[0]} ${big[1]}s?\\b`).test(sum), `${label}: the summary names the biggest family by count (${big}): ${sum}`); }
  // idle is idle (round 14 Q9.1): after the import nothing redraws the view or keeps the main thread busy while nobody touches the page
  const idle = await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 1500)); const lt = []; const ob = new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push(e.duration); }); ob.observe({ type: 'longtask' }); const f0 = window.__af.view.frames(); await new Promise((r) => setTimeout(r, 3000)); ob.disconnect(); return { frames: window.__af.view.frames() - f0, long: lt.length, sum: Math.round(lt.reduce((a, b) => a + b, 0)) }; });
  assert.equal(idle.frames, 0, `${label}: no frame is drawn while idle: ${JSON.stringify(idle)}`); assert.ok(idle.long <= 2 && idle.sum < 300, `${label}: the main thread is idle at idle: ${JSON.stringify(idle)}`);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#p-layers .asmrow').length), 0, label + ': 226 per-solid rows are not drawn until the list is opened');
  const fam = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#fam-list .famrow')], pane = document.querySelector('#p-layers');
    return { n: rows.length, words: Math.max(...rows.map((r) => r.querySelector('.fnm').textContent.trim().split(/\s+/).length)), sideways: pane.scrollWidth > pane.clientWidth + 1, btn: Math.min(...[...document.querySelectorAll('#fam-list .famroles .chip')].map((c) => c.getBoundingClientRect().height)), exp: Math.min(...[...document.querySelectorAll('#fam-list .fexp')].map((c) => c.getBoundingClientRect().height)),
      pin: document.querySelector('#fam-list .famrow[data-fam="n:pin"]') && document.querySelector('#fam-list .famrow[data-fam="n:pin"]').dataset.role };
  });
  assert.ok(fam.n >= 8 && fam.n <= 40, `${label}: ${fam.n} families for 226 solids`); assert.ok(fam.words <= 12, label + ': a row is at most 12 words'); assert.equal(fam.sideways, false, label + ': no sideways scroll');
  assert.equal(fam.pin, 'sticks', label + ': pins stick out by name');
  if (touch) { assert.ok(fam.btn >= 44 && fam.exp >= 44, `${label}: 44 px targets (${fam.btn}, ${fam.exp})`); }
  // the per-solid list: drawn on demand, in windows
  await page.evaluate(() => document.querySelector('#asm-all').scrollIntoView());
  let t1 = Date.now(); await page.evaluate(() => { document.querySelector('#asm-all').open = true; });
  await page.waitForFunction(() => document.querySelectorAll('#p-layers .asmrow').length > 0); const tList = Date.now() - t1;
  const rows = await page.evaluate(() => document.querySelectorAll('#p-layers .asmrow').length); assert.ok(rows <= 80, `${label}: at most 80 rows drawn (${rows})`); assert.ok(tList < 2500, `${label}: the 226-solid list opened in ${tList} ms`);
  assert.equal(await page.evaluate(() => !!document.querySelector('#asm-more')), true, label + ': a "show more" for the rest');
  await page.evaluate(() => { document.querySelector('#asm-all').open = false; });

  // Slimmer then Organic, through the reply chips
  t1 = Date.now(); await press(page, '#import-chips [data-act=slimmer]', touch);
  await waitReply(page, /Wrapped \d+ parts, 4 pin tips stick out; the switch reachable through an opening, [\d.]+ mm below the surface \(the board slides in behind the wall\); [\d.]+ x [\d.]+ x [\d.]+ mm against the old case [\d.]+ x [\d.]+ x [\d.]+; say organic or less tight to change/);
  const tSlim = Date.now() - t1; assert.ok(tSlim < 90000, `${label}: Slimmer took ${tSlim} ms`);
  const sc = await page.evaluate(async () => { const A = window.__af; await new Promise((r) => setTimeout(r, 300)); const c = A.S.result && A.S.result.check ? await A.S.result.check({}) : null; return c && { passed: c.passed, row: (c.checks.find((k) => /Every kept part is inside/.test(k.label)) || {}) }; });
  assert.ok(sc && sc.row.pass, label + ': the row "Every kept part is inside" passes: ' + JSON.stringify(sc && sc.row));
  const fit1 = await page.evaluate(() => { const f = window.__af.S.project.features.find((x) => x.type === 'enclosure'); return { level: f.spec.compact.level, style: f.style }; });
  assert.deepEqual(fit1, { level: 1, style: 'monolith' }, label + ': Slimmer is the compact level');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#reply [data-act]')].map((b) => b.dataset.act).filter((a) => ['slimmer', 'organic', 'roomier'].includes(a)).join()), 'slimmer,organic,roomier', label + ': the three levers sit on the reply');
  if (shots) await page.screenshot({ path: path.join(shots, `device-${label}-slim.png`) });
  t1 = Date.now(); await press(page, '#reply [data-act=organic]', touch);
  await waitReply(page, /Wrapped \d+ parts, 4 pin tips stick out; the switch reachable through an opening, [\d.]+ mm below the surface \(the board slides in behind the wall\);.*say boxy or less tight to change/);
  const tOrg = Date.now() - t1; assert.ok(tOrg < 120000, label + ': Organic took ' + tOrg + ' ms');
  console.log(`${label}: 226 solids, import ${tRead} ms (${ticks} timer ticks while it read), list opened in ${tList} ms (${rows} rows), Slimmer ${tSlim} ms, Organic ${tOrg} ms`);
  const fit2 = await page.evaluate(async () => { const A = window.__af, f = A.S.project.features.find((x) => x.type === 'enclosure'); const c = await A.S.result.check({}); return { style: f.style, level: f.spec.compact.level, stations: f.spec.stations.organic.length, row: c.checks.find((k) => /Every kept part is inside/.test(k.label)), env: c.metrics.envelope_mm }; });
  assert.equal(fit2.style, 'organic'); assert.equal(fit2.level, 1); assert.ok(fit2.stations >= 11); assert.ok(fit2.row && fit2.row.pass, label + ': organic: ' + JSON.stringify(fit2.row));

  // one tap changes a family's role; the design says it is out of date and can be redone
  const before = await page.textContent('#fam-summary');
  // (a re-render can land between the locating and the tap: press again, at most three times, until the summary says it)
  const until = async (sel, cond, what) => { for (let i = 0; i < 3; i++) { await press(page, sel, touch); try { await page.waitForFunction(cond, null, { timeout: 7000 }); return; } catch (_) { /* press again */ } } throw new Error(`${label}: ${what}: summary "${await page.textContent('#fam-summary')}", reply "${(await reply(page)).slice(0, 200)}"`); };
  await until('#fam-list .famrow[data-fam="n:pin"] [data-set-role="out"]', () => /4 left out/.test(document.querySelector('#fam-summary').textContent), 'the family role did not change to Leave out');
  assert.notEqual(await page.textContent('#fam-summary'), before); assert.ok(await page.evaluate(() => !!document.querySelector('#parts-stale')), label + ': the design says it is out of date');
  await until('#fam-list .famrow[data-fam="n:pin"] [data-set-role="sticks"]', () => !/left out/.test(document.querySelector('#fam-summary').textContent), 'the family role did not change back to Sticks out');
  // a family opens one level down
  await press(page, '#fam-list .famrow[data-fam="n:pin"] .fexp', touch);
  await page.waitForSelector('#fam-list .famrow[data-fam="n:pin"] .famsolid'); assert.equal(await page.evaluate(() => document.querySelectorAll('#fam-list .famrow[data-fam="n:pin"] .famsolid').length), 4);
  // role taps and family expands paint within 500 ms (pointerdown to the first frame after the change; round 14 Q9.1), and a role tap does not redraw the panel
  await page.waitForTimeout(3000);
  await page.evaluate(() => { window.__lat = (cond) => new Promise((res) => { let t0 = 0; const on = () => { t0 = performance.now(); removeEventListener('pointerdown', on, true); const chk = () => { if (cond()) requestAnimationFrame(() => res(Math.round(performance.now() - t0))); else requestAnimationFrame(chk); }; requestAnimationFrame(chk); }; addEventListener('pointerdown', on, true); }); });
  const lat = [];
  for (const [fam, role] of [['n:magnet', 'sticks'], ['n:magnet', 'inside'], ['n:pin', 'inside'], ['n:pin', 'sticks']]) {
    const sel = `#fam-list .famrow[data-fam="${fam}"] [data-set-role="${role}"]`; await page.locator(sel).scrollIntoViewIfNeeded();
    const same = await page.evaluate(() => { window.__row = document.querySelector('#fam-list'); return true; });
    const p = page.evaluate(({ fam, role }) => window.__lat(() => { const r = document.querySelector(`#fam-list .famrow[data-fam="${fam}"]`); return r && r.dataset.role === role; }), { fam, role });
    await page.waitForTimeout(30); await press(page, sel, touch); lat.push(['role ' + fam + ' ' + role, await p]);
    assert.ok(same && await page.evaluate(() => window.__row === document.querySelector('#fam-list')), `${label}: the role tap updated the rows in place`);
    await page.waitForTimeout(2500);
  }
  for (const want of ['false', 'true']) { const p = page.evaluate((want) => window.__lat(() => { const b = document.querySelector('#fam-list .famrow[data-fam="n:pin"] .fexp'); return b && b.getAttribute('aria-expanded') === want; }), want); await page.waitForTimeout(30); await press(page, '#fam-list .famrow[data-fam="n:pin"] .fexp', touch); lat.push(['expand ' + want, await p]); await page.waitForTimeout(800); }
  for (const [what, ms] of lat) assert.ok(ms < 500, `${label}: ${what} painted in ${ms} ms (${JSON.stringify(lat)})`);
  console.log(`${label}: tap to paint ${lat.map(([w, ms]) => w + ' ' + ms).join(', ')} ms`);
  // a role change marks the design out of date: "slimmer body" then redesigns, never "Already at the smallest" (round 14 Q9.4)
  await until('#fam-list .famrow[data-fam="n:magnet"] [data-set-role="sticks"]', () => !!document.querySelector('#parts-stale') && document.querySelector('#fam-list .famrow[data-fam="n:magnet"]').dataset.role === 'sticks', 'the magnet role change did not mark the design out of date');
  await page.evaluate(() => window.__af.ask('slimmer body'));
  await waitReply(page, /Wrapped \d+ parts/); assert.doesNotMatch(await reply(page), /Already at the smallest/, label + ': a stale design is redesigned');
  assert.equal(await page.evaluate(() => !!(window.__af.S.project.pcb && window.__af.S.project.pcb.stale)), false, label + ': and is up to date again');
  // layout: nothing overlaps, the reply stays out of the central part of the view
  const bx = {}; for (const s of ['#reply', '#left.show', '#viewkit', '#rail', '#botstrip']) bx[s] = await rect(page, s);
  assert.ok(!hit(bx['#reply'], bx['#viewkit']) && !hit(bx['#viewkit'], bx['#botstrip']) && !hit(bx['#rail'], bx['#botstrip']), label + ': the periphery does not overlap');
  if (!touch) assert.ok(!hit(bx['#viewkit'], bx['#left.show']), label + ': toolkit clear of the left panel');
  const central = await page.evaluate(() => { const W = innerWidth, H = innerHeight, bad = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const e = document.elementFromPoint(W * (0.25 + 0.5 * i / 4), H * (0.25 + 0.5 * j / 4)); if (!e || e.tagName === 'CANVAS') continue; const c = e.closest('#reply,#gzhint,#selbar,#viewkit,#rail,#botstrip'); if (c) bad.push(c.id); } return bad; });
  if (!touch) assert.deepEqual(central, [], label + ': the reply and the toolbars stay out of the central region of the view');
  if (shots) await page.screenshot({ path: path.join(shots, `device-${label}.png`) });
  await page.close();
}
// a STEP imported as a MODEL, then "make a smaller enclosure" (no AI): it is read again as an assembly, and the FINAL reply says so (round 14 Q9.5)
async function modelPath(label, ctx) {
  const page = await open(ctx);
  await page.evaluate(() => { localStorage.clear(); window.__af.commit({ ...window.__af.S.project, features: [], bodies: {}, assets: {} }); }); // the context saved the device of the run above: start from nothing
  await page.setInputFiles('#file', { name: 'device-model.step', mimeType: 'application/step', buffer: step }); // Import > Model
  await page.waitForFunction(() => Object.values(window.__af.S.project.assets).some((a) => a && a.stepB64 && a.kind !== 'assembly'), null, { timeout: 120000 });
  try { await waitReply(page, /Imported device-model/, 60000); await page.waitForFunction(() => !(window.__af.review && window.__af.review.busy && window.__af.review.busy()), null, { timeout: 60000 }); await page.waitForTimeout(1500); } catch (e) { throw new Error(`${label}: the model import did not land: "${(await reply(page)).slice(0, 300)}"`); } // the import (and its review by rules) has landed
  // a real double press (round 15 Q9.5): Enter, then Send again 200 ms later while the file is being read. The second press says "Still working"
  // (the busy guard is set before the read starts), never a second read that fails with a false "Could not read the model as an assembly".
  await page.evaluate(() => { window.__replies = []; const r = document.querySelector('#reply'); new MutationObserver(() => window.__replies.push(r.textContent || '')).observe(r, { childList: true, subtree: true, characterData: true }); });
  await page.fill('#ask', 'make a smaller enclosure'); await page.press('#ask', 'Enter');
  await page.waitForTimeout(200); await page.click('#send');
  try { await waitReply(page, /Wrapped \d+ parts/); } catch (e) { throw new Error(`${label}: no design after "make a smaller enclosure": the reply says "${(await reply(page)).slice(0, 300)}"`); }
  const head = await page.evaluate(() => { const r = document.querySelector('#reply'), t = r.querySelector('.txt'); return (t ? t.textContent : r.textContent).trim(); });
  assert.match(head, /^Read device-model as an assembly of 226 solids to design around it\. Wrapped \d+ parts/, label + ': the final reply says the model was read as an assembly: ' + head);
  const seen = await page.evaluate(() => window.__replies);
  assert.ok(seen.some((t) => /Still working on your last request/.test(t)), label + ': the second press while reading says "Still working"');
  assert.ok(!seen.some((t) => /Could not read the model as an assembly/.test(t)), label + ': the second press never gives a false refusal');
  await page.close();
}
// r19 Q9: pogo pin tips that two Inside magnets keep 1.6 mm below the surface. The card never says they stick out, the scorecard row
// "Sticks-out tips flush or proud" fails with the depth and the magnets, and "Make them flush" (one undoable step) sets the magnets to
// Sticks out on that side and designs again: the tips are flush, the row passes, DETAILS names the parts it opened, one Undo goes back.
async function flushFlow(label, ctx, touch) {
  const page = await open(ctx);
  await page.evaluate(() => { localStorage.clear(); window.__af.commit({ ...window.__af.S.project, features: [], bodies: {}, assets: {} }); window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'dock-rev-B.step', mimeType: 'application/step', buffer: deep });
  await waitReply(page, /Read dock-rev-B/, 120000);
  await press(page, '#import-chips [data-act=slimmer]', touch);
  await waitReply(page, /4 pogo pin tips reachable through openings, [\d.]+ mm below the surface \(the base magnets reach as far\)/);
  const head = await page.evaluate(() => document.querySelector('#reply .txt span').textContent);
  assert.doesNotMatch(head, /pogo pin tips?[^;]* stick/, label + ': the pogo pin tips are never said to stick out: ' + head);
  const row = (re) => page.evaluate(async (src) => { const c = await window.__af.S.result.check({}); const r = c.checks.find((k) => new RegExp(src).test(k.label)); return r && { pass: r.pass, detail: r.detail }; }, re.source);
  const r1 = await row(/^Sticks-out tips flush or proud$/);
  assert.ok(r1 && !r1.pass && /^POGO_PIN1, POGO_PIN2, POGO_PIN3, POGO_PIN4 [\d.]+ mm below the outer surface on [-+][xyz] \(the base magnets reach as far\)$/.test(r1.detail), label + ': ' + JSON.stringify(r1));
  assert.ok((await row(/has an opening through the wall/)).pass, label + ': the openings exit');
  await page.waitForSelector('#reply [data-act=flush]', { timeout: 30000 });
  const undo0 = await page.evaluate(() => window.__af.S.undo.length);
  await page.locator('#reply [data-act=flush]').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
  await press(page, '#reply [data-act=flush]', touch);
  await page.waitForFunction(() => { const a = Object.values(window.__af.S.project.assets).find((x) => x.kind === 'assembly'); return a && a.parts.filter((p) => /^BASE_MAGNET/.test(p.name)).every((p) => p.role === 'sticks'); }, null, { timeout: 30000 });
  await waitReply(page, /Wrapped \d+ parts, [^;]*4 pogo pin tips[^;]* stick out;/);
  assert.doesNotMatch(await page.evaluate(() => document.querySelector('#reply .txt span').textContent), /below the surface/, label + ': every tip at the surface');
  assert.match(await reply(page), /Opened Base magnet 1, Base magnet 2 \(now Sticks out, on the same side as the tips\)/, label + ': DETAILS names the parts it opened');
  const r2 = await row(/^Sticks-out tips flush or proud$/); assert.ok(r2 && r2.pass, label + ': ' + JSON.stringify(r2));
  assert.equal(await page.evaluate(() => window.__af.S.undo.length), undo0 + 1, label + ': one undoable step');
  await page.evaluate(() => window.__af.undo ? window.__af.undo() : document.querySelector('#undo').click());
  await page.waitForFunction(() => { const a = Object.values(window.__af.S.project.assets).find((x) => x.kind === 'assembly'); return a.parts.filter((p) => /^BASE_MAGNET/.test(p.name)).every((p) => p.role !== 'sticks'); }, null, { timeout: 30000 });
  await page.close();
}
if (process.env.ONLY !== 'phone') { const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); await run('desktop', c, false); await modelPath('desktop', c); await flushFlow('desktop', c, false); }
if (process.env.ONLY !== 'desktop') { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); await run('phone', c, true); await flushFlow('phone', c, true); }
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_device: a 226-solid device reads without freezing, families and roles in one tap, Slimmer and Organic wrap every part and say so, desktop and phone');
