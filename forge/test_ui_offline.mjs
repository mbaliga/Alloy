// Offline, end to end in a browser (Playwright): load Forge online once, wait until it has saved itself, switch the network OFF,
// reload, and do real work with NO AI model configured: prompt an enclosure on the starter board, run heat, airflow and strength, import
// a synthetic STEP assembly, design around it by prompt, run heat, export STEP and STL. Nothing may fail and every request is
// same-origin. Then: an update waits (and never reloads under the person) until asked; a blocked worker says so plainly and an
// enclosure prompt never reads as a success when the kernel could not load; the phone menu reaches the status.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_offline.mjs
// OFFLINE_NO_BUILD=1 skips the build. Skips without Playwright. SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_offline: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.OFFLINE_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const { writeServiceWorker } = await import('../packages/pwa/tools/service-worker.mjs');
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R));

const dist = path.resolve('dist');
let root = dist; // swapped for a second version in the update test
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const srv = http.createServer((q, s) => {
  const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`, origin = new URL(url).origin;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), timeout: 90000 }).catch(() => {}); };
const errors = [], foreign = [], failed = [], seen = [];
let recording = false;
async function open(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); // the empty start (src/start-card.js START_EMPTY, owner decision pending); the default is the Pi Zero starter
  ctx.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).origin !== origin) foreign.push(r.url()); if (recording) seen.push(r.url()); });
  ctx.on('requestfailed', (r) => { if (recording) failed.push(r.url() + ' ' + (r.failure() || {}).errorText); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
const ask = async (page, text) => { await page.fill('#ask', text); await page.click('#send'); };
/** The finished reply: the card says "Working…" while the request is read. */
const reply = async (page) => { await page.waitForFunction(() => { const t = (document.querySelector('#reply') || {}).textContent || ''; return t && !/(?:Working|Thinking)…|Checking the fit…/.test(t) && !window.__af.S.busy; }, null, { timeout: 240000 }); return page.textContent('#reply'); };
const settled = (page) => page.waitForFunction(() => !document.body.classList.contains('kbusy') && !document.body.classList.contains('thinking'), null, { timeout: 240000 });
const hasShell = (page) => page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 240000 });
// Asks by prompt and waits for THAT analysis to finish. The Run button on screen can still be the previous analysis's: pressing it starts that one again, and the prompt's run is then dropped.
const analyse = async (page, words, ext) => {
  const at = () => page.evaluate(() => { const s = window.__af.analyze.state; return { sel: s.sel, running: s.running, progress: s.progress, error: s.error, result: !!s.result, ran: Object.keys(s.recent), reply: document.querySelector('#reply').textContent.slice(0, 300) }; });
  await page.waitForFunction(() => !window.__af.analyze.state.running, null, { timeout: 120000 });
  await page.evaluate(() => { window.__ranBefore = { ...window.__af.analyze.state.recent }; });
  await ask(page, `run the ${words} analysis`);
  await page.waitForFunction((x) => { const s = window.__af.analyze.state, [e, item] = s.sel.split('/'); return e === x && !s.running && (s.error || (s.recent[item] && s.recent[item] !== window.__ranBefore[item])); }, ext, { timeout: 300000 }).catch(async (e) => { throw new Error(`the ${words} analysis did not finish: ${JSON.stringify(await at())}\n${e.message}`); });
  assert.equal(await page.$('#an-error'), null, words + ': ' + JSON.stringify(await at())); await page.waitForSelector('#an-result', { timeout: 30000 });
};
const confirmIfAsked = async (page) => { const b = await page.waitForSelector('dialog[open] [data-act=confirm]', { timeout: 3000 }).catch(() => null); if (b) await b.click(); };
const download = async (page, label) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), (async () => { await page.click('#exp'); await page.click(`#expm button.mi:text-is("${label}")`); })()]);
  const p = await dl.path(); return { name: dl.suggestedFilename(), bytes: fs.readFileSync(p) };
};

// ───── 1. first visit, online: it saves itself and says so
let { ctx, page } = await open({ width: 1280, height: 860 });
await page.addInitScript(() => { window.__toastSeen = []; new MutationObserver(() => { const t = document.querySelector('#offtoast'); if (t && t.textContent) window.__toastSeen.push(t.textContent); }).observe(document, { subtree: true, childList: true, characterData: true }); });
await page.goto(url + 'index.html'); await ready(page);
assert.ok(await page.isVisible('#offl'), 'the offline icon is in the header');
await page.waitForFunction(() => window.__af.offline.state.phase === 'saving' || window.__af.offline.state.phase === 'ready', null, { timeout: 60000 });
await page.waitForFunction(() => window.__af.offline.state.phase === 'ready' && !!navigator.serviceWorker.controller, null, { timeout: 180000 });
{ const seen = await page.evaluate(() => window.__toastSeen); assert.ok(seen.length, 'the first-run note was shown'); assert.ok(seen.every((t) => !/null/.test(t)), 'no stray null in the first-run note: ' + seen.find((t) => /null/.test(t))); }
{ // r18 dry1: OK puts the first-run note away (and it stays away)
  await page.waitForSelector('#offtoast[data-mode=first]:not([hidden])', { timeout: 5000 });
  await page.click('#offtoast button:has-text("OK")'); await page.waitForSelector('#offtoast', { state: 'hidden', timeout: 2000 });
  assert.equal(await page.evaluate(() => localStorage.getItem('alloy.offline.seen')), '1', 'OK: the note is said once');
}
const info = await page.evaluate(() => { const s = window.__af.offline.state; return { total: s.total, bytes: s.bytes, persisted: s.persisted }; });
assert.ok(info.total >= 20 && info.bytes > 25e6, 'the whole app is on the device: ' + JSON.stringify(info));
await page.click('#offl'); await page.waitForSelector('#offpop:not([hidden])');
assert.match(await page.textContent('#offpop'), /Ready offline: \d+ files, \d+ MB/); assert.ok(await page.$('#offpop [data-act=save]'), 'Save again is there');
assert.match(await page.textContent('#offpop'), /first visit has to be online/i); assert.match(await page.textContent('#offpop'), /Safari after about 7 days/);
await page.waitForFunction(() => window.__af.offline.state.persisted !== null, null, { timeout: 10000 }); // asked once the cache was complete
assert.match(await page.textContent('#offpop'), /Kept: |Not guaranteed: /, 'the storage promise is said in plain words');
await shot(page, 'offline-1-popover'); await page.keyboard.press('Escape');
await page.click('#gear'); assert.match(await page.textContent('#s-offline'), /Ready offline: \d+ files, \d+ MB/); assert.match(await page.textContent('#s-offline'), /Kept: |Not guaranteed: /); assert.ok(await page.$('#s-offline [data-act=check]'), 'Check offline now is in Settings'); await page.click('#sclose');
const keys = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) out.push(k, (await (await caches.open(k)).keys()).length); return out; });
assert.match(keys[0], /^alloy-forge-/); assert.equal(keys[1], info.total, 'every file listed is in the cache');
// Check offline now: says plainly that a file is gone (no download), and a good cache says all files are there
await page.click('#offl'); await page.click('#offpop [data-act=check]'); await page.waitForFunction(() => /Checked just now: all \d+ files are on this device/.test(document.querySelector('#offpop').textContent), null, { timeout: 15000 }); await page.keyboard.press('Escape');
// Save again mends a missing file
await page.evaluate(async () => { const k = (await caches.keys())[0], c = await caches.open(k); await c.delete(new URL('occt-import-js.wasm', location.href).href); });
await page.evaluate(() => window.__af.offline.refresh()); await page.waitForFunction(() => window.__af.offline.state.phase === 'incomplete');
await page.click('#offl'); assert.match(await page.textContent('#offpop'), /Not ready yet: \d+ of \d+ files saved/); await page.click('#offpop [data-act=save]');
await page.waitForFunction(() => window.__af.offline.state.phase === 'ready', null, { timeout: 60000 });

// ───── 2. the network goes away. Reload: the app opens from the device.
await ctx.setOffline(true); recording = true;
await page.reload(); await ready(page);
assert.equal(await page.evaluate(() => navigator.onLine), false);
assert.equal(await page.evaluate(() => window.__af.S.cfg.key || ''), '', 'no AI key');
await page.waitForFunction(() => window.__af.offline.state.phase === 'ready', null, { timeout: 30000 }); // still ready after an offline reload

// 2a. the empty start opens offline too (nothing was saved: the first screen is the card); the example on it is the starter board, then an enclosure by rules (no AI)
assert.ok(await page.isVisible('#startcard'), 'offline: the empty start card is there');
assert.ok(await page.evaluate(() => window.__af.S.project.features.length === 0 && Object.keys(window.__af.S.project.assets).length === 0), 'offline: the project is empty');
await page.click('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!window.__af.view.asmBox(), null, { timeout: 30000 });
assert.ok(!(await page.isVisible('#startcard')), 'the card is gone once the example is loaded');
await ask(page, 'compact enclosure, 1.2 mm walls');
assert.match(await reply(page), /Read by rules|rules|no AI model/i);
await hasShell(page); await settled(page);
assert.ok(!/✕/.test(await reply(page)), 'no failure shown: ' + await reply(page));
const bodies = await page.evaluate(() => window.__af.S.result.bodies.map((b) => b.name));
assert.ok(bodies.includes('Shell'), 'the B-rep kernel built it offline: ' + bodies);
await shot(page, 'offline-2a-enclosure');
// 2b. heat
await analyse(page, 'heat', 'xyz.mdhv.thermal-estimate');
assert.match(await page.textContent('#an-result'), /°C|C\b/); await shot(page, 'offline-2b-heat');
// 2c. airflow, draft quality, with a stream in the project
await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'set_ambient', ambient: { airspeed_ms: 2 } }, { op: 'ext_set', id: 'xyz.mdhv.airflow', key: 'settings', value: { quality: 'draft', backend: 'cpu', max_seconds: 40, streamlines: 40, flow_throughs: 2 } }], { actor: 'user' }).project); });
await analyse(page, 'airflow', 'xyz.mdhv.airflow'); await shot(page, 'offline-2c-airflow');
// 2d. strength, draft quality, fixed at the bottom and a push
await page.evaluate(() => { const A = window.__af, b = A.S.result.bodies.map((x) => x.name); A.commit(A.applyOps(A.S.project, [{ op: 'ext_set', id: 'xyz.mdhv.structural', key: 'settings', value: { quality: 'draft', backend: 'cpu', h_mm: 3 } }, ...b.map((n, i) => ({ op: 'set_condition', list: 'mounts', item: { id: 'm' + i, kind: 'fixed', body: n, face: '-z' } })), { op: 'set_condition', list: 'loads', item: { id: 'l1', kind: 'acceleration', accel_ms2: 4903.3, direction: '+y' } }], { actor: 'user' }).project); });
await analyse(page, 'strength', 'xyz.mdhv.structural'); await shot(page, 'offline-2d-strength');

// 2e. a STEP assembly, imported offline, designed around by prompt, analysed
await page.click('#imp'); await page.click('#impasm');
await page.setInputFiles('#file', { name: 'sensor-board-rev-b.step', mimeType: 'application/step', buffer: step });
await confirmIfAsked(page); // the design on screen is replaced by one built around the board: asked first
await page.waitForSelector('#design-enc', { state: 'visible', timeout: 60000 });
assert.match(await reply(page), /Found the board|solids/, 'the STEP reader ran offline: ' + await reply(page));
await ask(page, 'compact enclosure, the board dissipates 3 W'); await hasShell(page); await settled(page);
assert.ok(!/✕/.test(await reply(page)), 'no failure: ' + await reply(page));
await analyse(page, 'heat', 'xyz.mdhv.thermal-estimate');
await page.waitForSelector('#an-result [data-verdict]', { timeout: 60000 }); await shot(page, 'offline-2e-assembly-heat');
// 2f. export STEP and STL
const stp = await download(page, 'STEP'); assert.match(stp.name, /\.(step|stp)$/i); assert.ok(stp.bytes.length > 5000 && /ISO-10303/.test(stp.bytes.subarray(0, 200).toString()), 'a real STEP file: ' + stp.bytes.length);
const stl = await download(page, 'STL (all bodies)'); assert.match(stl.name, /\.stl$/i); assert.ok(stl.bytes.length > 5000, 'an STL: ' + stl.bytes.length);
recording = false;
assert.deepEqual(failed, [], 'nothing failed while offline: ' + failed.join(', '));
assert.ok(seen.length > 5 && seen.every((u) => /^(data|blob):/.test(u) || new URL(u).origin === origin), 'every request was same-origin');
await page.close(); await ctx.close();

// ───── 3. an update waits; it never reloads under the person
({ ctx, page } = await open({ width: 1280, height: 860 }));
await page.goto(url + 'index.html'); await ready(page);
await page.waitForFunction(() => window.__af.offline.state.phase === 'ready' && !!navigator.serviceWorker.controller, null, { timeout: 180000 });
const v1 = await page.evaluate(async () => (await caches.keys())[0]);
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-v2-')); fs.cpSync(dist, copy, { recursive: true });
fs.appendFileSync(path.join(copy, 'index.html'), '\n<!-- version 2 -->\n'); const m2 = writeServiceWorker(copy, { app: 'alloy-forge' });
root = copy;
await page.evaluate(() => { window.__marker = 'still here'; return navigator.serviceWorker.getRegistration().then((r) => r.update()); });
await page.waitForFunction(() => window.__af.offline.state.update === true, null, { timeout: 120000 });
await page.waitForSelector('#offtoast:not([hidden])'); assert.match(await page.textContent('#offtoast'), /Update ready, reload/);
assert.equal(await page.evaluate(() => window.__marker), 'still here', 'the page was not reloaded under the person');
assert.ok(await page.isVisible('#offl.upd'), 'the header icon carries a quiet mark');
await page.waitForTimeout(1500); assert.equal(await page.evaluate(() => window.__marker), 'still here', 'and it still has not');
await page.click('#offtoast [data-act=update]'); await page.waitForFunction(() => window.__marker === undefined, null, { timeout: 60000 }); await ready(page);
const keys2 = await page.evaluate(async () => await caches.keys()); assert.deepEqual(keys2, ['alloy-forge-' + m2.version], 'the new version is in charge and the old one is gone (was ' + v1 + ')');
assert.equal(await page.evaluate(() => window.__af.offline.state.update), false);
await page.close(); await ctx.close(); root = dist;

// ───── 4. no worker (blocked): the status says so, and a failed kernel is never reported as a success
({ ctx, page } = await open({ width: 1280, height: 860 }, { serviceWorkers: 'block' }));
await page.goto(url + 'index.html'); await ready(page);
await page.waitForFunction(() => window.__af.offline.state.phase === 'unsupported', null, { timeout: 30000 });
await page.click('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1, null, { timeout: 30000 }); // the example board, so the prompt below has a board to design around
await page.click('#gear'); assert.match(await page.textContent('#s-offline'), /not available here/i); await page.click('#sclose');
await ctx.setOffline(true);
await ask(page, 'compact enclosure, 1.2 mm walls');
await page.waitForFunction(() => /✕/.test(document.querySelector('#reply').textContent), null, { timeout: 120000 });
const bad = await reply(page);
assert.match(bad, /This needs a file that is not saved on this device yet\. Connect once and it will be kept\./); assert.match(bad, /could not be built/); assert.ok(!/Designing a fitted enclosure.*\.$/.test(bad) || /✕/.test(bad));
assert.ok(await page.$('#reply .lnk'), 'Undo is offered'); assert.ok(!/NetworkError|Failed to fetch/.test(bad), 'no raw network error');
await page.click('#reply .lnk'); await page.waitForFunction(() => !window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 10000 });
await ask(page, 'run the heat analysis'); await page.waitForFunction(() => /Design an enclosure first|✕[^]*not saved on this device yet/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 }); // with no enclosure the honest answer is to design first; either way no raw network error
await page.click('#imp'); await page.click('#impasm'); await page.setInputFiles('#file', { name: 'b.step', mimeType: 'application/step', buffer: step });
await confirmIfAsked(page);
await page.waitForFunction(() => /not saved on this device yet/.test(document.body.innerText), null, { timeout: 60000 });
assert.ok(!/Serve the app over http/.test(await page.evaluate(() => document.body.innerText)));
await page.close(); await ctx.close();

// ───── 5. phone: the status is behind the "..." menu
({ ctx, page } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true }));
await page.goto(url + 'index.html'); await ready(page);
await page.waitForFunction(() => window.__af.offline.state.phase === 'ready', null, { timeout: 180000 });
// the first-run note is its first words on a phone; a tap on its words opens the whole sentence above the middle of the view, a second tap shortens it (r16 dry1 #3)
await page.waitForSelector('#offtoast[data-mode=first]:not([hidden]) .ot-t', { timeout: 15000 });
const ftOne = await page.$eval('#offtoast .ot-t', (e) => { const p = document.createElement('div'); p.style.cssText = 'position:fixed;height:var(--bar-h)'; document.body.append(p); const bar = p.getBoundingClientRect().height; p.remove(); return { cut: e.scrollWidth > e.clientWidth + 1, h: e.closest('#offtoast').getBoundingClientRect().height, bar }; });
assert.ok(!ftOne.cut && ftOne.h <= ftOne.bar + 0.5, 'the first-run note starts as one short line, whole, one bar high: ' + JSON.stringify(ftOne)); assert.equal((await page.$eval('#offtoast .ot-t', (e) => e.innerText)).trim(), 'Ready offline');
{ // on the narrowest phone the line may still be cut: then it shows a real ellipsis. text-overflow draws one only on a block (or inline-block) box, never on a flex box, so the words were cut bare
  const cs = await page.$eval('#offtoast .ot-t', (e) => { const c = getComputedStyle(e); return { display: c.display, to: c.textOverflow, ws: c.whiteSpace, ov: c.overflowX }; });
  assert.ok(['block', 'inline-block'].includes(cs.display) && cs.to === 'ellipsis' && cs.ws === 'nowrap' && cs.ov === 'hidden', 'the shortened banner draws an ellipsis: ' + JSON.stringify(cs));
  const mid = await page.$eval('#offtoast .ot-t', (e) => { const r = e.getBoundingClientRect(), t = e.closest('#offtoast').getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - (t.top + t.bottom) / 2); });
  assert.ok(mid <= 2, 'the one line stays centred in the bar: ' + mid);
}
await page.tap('#offtoast .ot-t');
const ftOpen = await page.evaluate(() => { const t = document.querySelector('#offtoast'), w = t.querySelector('.ot-t'), r = t.getBoundingClientRect(), c = w.getBoundingClientRect(), x = c.left + 10, y = c.top + c.height / 2; return { open: t.dataset.open, hidden: t.hidden, bottom: r.bottom, lim: innerHeight * 0.25, whole: w.scrollWidth <= w.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1, exp: w.getAttribute('aria-expanded'), hit: w.contains(document.elementFromPoint(x, y)), text: w.textContent }; });
assert.equal(ftOpen.open, '1', 'a tap on the words opens the note'); assert.equal(ftOpen.hidden, false); assert.equal(ftOpen.exp, 'true');
assert.ok(ftOpen.whole, 'the opened note shows its whole sentence: ' + JSON.stringify(ftOpen)); assert.ok(ftOpen.hit, 'the words are under the finger, not the canvas');
assert.ok(ftOpen.bottom <= ftOpen.lim + 0.5, 'the opened note ends above the middle of the view: ' + JSON.stringify(ftOpen)); assert.match(ftOpen.text, /The first visit has to be online/);
await shot(page, 'offline-5-phone-note-open');
await page.tap('#offtoast .ot-t');
assert.equal(await page.$eval('#offtoast', (t) => t.dataset.open || ''), '', 'a second tap shortens it'); assert.ok(await page.isVisible('#offtoast'));
{ // r18 dry1: unrelated taps (the no-key line, the model, the example button) leave the note up; it fades by itself after about 15 s (its timer restarted at the tap above)
  const t0 = Date.now();
  for (const [what, tap] of [['the no-key line', () => page.tap('#startcard #nokey .nk-t')], ['the model', () => page.touchscreen.tap(195, 420)], ['the example button', () => page.tap('#sc-example')]]) {
    await tap(); await page.waitForTimeout(600);
    assert.ok(await page.isVisible('#offtoast[data-mode=first]'), `a tap on ${what} does not put the first-run note away`);
  }
  await page.waitForSelector('#offtoast', { state: 'hidden', timeout: 25000 });
  const s = (Date.now() - t0) / 1000; assert.ok(s >= 12 && s <= 19, 'the note fades by itself after about 15 s: ' + s);
}
await page.click('#hmore'); assert.ok(await page.isVisible('#offl')); assert.match(await page.textContent('#offl'), /Offline/);
await page.click('#offl'); await page.waitForSelector('#offpop:not([hidden])');
assert.match(await page.textContent('#offpop'), /Ready offline/);
const box = await page.$eval('#offpop', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; });
assert.ok(box[0] >= 0 && box[1] <= 391 && box[2] >= 0 && box[3] <= 845, 'the popover is on the screen: ' + box);
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
await shot(page, 'offline-5-phone');
await page.close(); await ctx.close();

await browser.close(); srv.close();
assert.deepEqual(errors.filter((e) => !/Failed to fetch|NetworkError|not saved on this device|load error/i.test(e)), [], 'no page errors');
assert.deepEqual(foreign, [], 'no request beyond the app\'s own origin');
console.log('test_ui_offline: ok');
