// First visit (Playwright): Forge opens on an open board, one prompt designs the enclosure without a model, the heat analysis gives
// real numbers, and the Models dialog lists the inventory. Desktop and a 390 px phone.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_start.mjs   (START_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_start: Playwright is not available.'); process.exit(0); }
if (!process.env.START_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} }); return c; }; } // the Analyze pane keeps its settings behind a disclosure (closed for a new visitor): these tests drive the settings, so they open it first, as a person would
const errors = [];

async function visit(vp, touch, full) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1 });
  if (full) { // the DEFAULT (START_EMPTY = false): a fresh visit opens the Pi Zero 2 W starter and no start card
    const dctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1 }), dp = await dctx.newPage(); dp.on('pageerror', (e) => errors.push(e.message));
    await dp.goto(url); await dp.waitForFunction(() => document.body.classList.contains('ready') && !!window.__af.view.asmBox(), null, { timeout: 60000 });
    const d = await dp.evaluate(() => ({ a: Object.values(window.__af.S.project.assets).map((x) => [x.name, !!x.starter]), card: !document.querySelector('#startcard').hidden, start: !!window.__af.S.start }));
    assert.deepEqual(d, { a: [['Raspberry Pi Zero 2 W', true]], card: false, start: false }, `${vp.width}x${vp.height}: the default fresh visit is the Pi Zero starter`); await dctx.close();
  }
  await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); // the rest of this test walks the empty start (src/start-card.js START_EMPTY, owner decision pending)
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  // a host that gates its files behind a login cookie (a preview deployment): the built-in analyses are fetched with that cookie or not at all
  await ctx.addCookies([{ name: 'gate', value: '1', url }]);
  await page.route('**/ext-samples/**', (route) => (route.request().headers().cookie || '').includes('gate=1') ? route.continue() : route.abort('failed'));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  const T = `${vp.width}x${vp.height}`;
  // every text field is readable in both themes: the prompt box once took the browser's black on the dark glass
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => document.body.classList.toggle('light', t === 'light'), theme);
    const c = await page.evaluate(() => [...document.querySelectorAll('textarea, input[type=text], input:not([type])')].filter((e) => e.offsetParent).map((e) => { const m = getComputedStyle(e).color.match(/[\d.]+/g).map(Number); return [e.id || e.className || e.tagName, 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]]; }));
    for (const [id, lum] of c) assert.ok(theme === 'dark' ? lum > 150 : lum < 100, `${T} ${theme}: the text in ${id} is readable (luma ${lum.toFixed(0)})`);
  }
  await page.evaluate(() => document.body.classList.remove('light'));
  // the theme button sends a ripple through the screen: a view transition runs, a ring travels, and the theme has changed when it ends
  const rip = await page.evaluate(async () => {
    const seen = { vt: 0, ring: 0 }, orig = document.startViewTransition ? document.startViewTransition.bind(document) : null;
    if (orig) document.startViewTransition = (cb) => { seen.vt++; return orig(cb); };
    const mo = new MutationObserver(() => { if (document.querySelector('.theme-ring')) seen.ring++; }); mo.observe(document.body, { childList: true });
    const before = window.__af.S.theme; document.querySelector('#theme').click();
    await new Promise((r) => setTimeout(r, 1500)); mo.disconnect();
    const after = window.__af.S.theme; document.querySelector('#theme').click(); await new Promise((r) => setTimeout(r, 1500));
    return { ...seen, before, after, back: window.__af.S.theme, has: !!orig, left: document.querySelectorAll('.theme-ring').length };
  });
  assert.notEqual(rip.after, rip.before, T + ': the theme changed'); assert.equal(rip.back, rip.before, T + ': and back');
  if (rip.has) { assert.ok(rip.vt >= 1, T + ': a view transition ran'); assert.ok(rip.ring >= 1, T + ': the ring travelled'); }
  assert.equal(rip.left, 0, T + ': nothing is left behind');
  // the first screen is empty: the grid and one card that asks for a board; the Pi Zero 2 W example is the second button on it
  { const e = await page.evaluate(() => ({ f: window.__af.S.project.features.length, a: Object.keys(window.__af.S.project.assets).length, name: window.__af.S.project.name, box: !!window.__af.view.asmBox(), card: !document.querySelector('#startcard').hidden, ph: document.querySelector('#ask').dataset.full || document.querySelector('#ask').placeholder, shown: document.querySelector('#ask').placeholder }));
    assert.deepEqual([e.f, e.a, e.name, e.box, e.card], [0, 0, 'Untitled', false, true], T + ': the first visit is an empty project with the start card'); assert.match(e.ph, /Describe your case, or upload a PCB/, T + ': the prompt asks for the board first'); assert.ok(e.shown === e.ph || e.shown === 'Design a case…' || e.ph.startsWith(e.shown.replace(/…$/, '')), T + ': a line too short for it shows a short one that is whole: ' + e.shown); assert.ok(await page.isVisible('#sc-upload') && await page.isVisible('#sc-example'), T + ': Upload a PCB and the example are on the card'); }
  await page.click('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!window.__af.view.asmBox(), null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => document.querySelector('#startcard').hidden), true, T + ': the card is gone once the example is loaded');
  // the board is there, with no enclosure and no box and lid
  const s0 = await page.evaluate(() => ({ f: window.__af.S.project.features.length, a: Object.values(window.__af.S.project.assets).map((a) => [a.name, a.parts.length]), box: !!window.__af.view.asmBox(), say: document.querySelector('#reply').innerText }));
  assert.equal(s0.f, 0, T + ': no feature yet'); assert.deepEqual(s0.a, [['Raspberry Pi Zero 2 W', 10]]); assert.ok(s0.box, T + ': the board is drawn');
  assert.match(s0.say, /Describe the enclosure/); { const ph = await page.evaluate(() => { const a = document.querySelector('#ask'); return { shown: a.placeholder, full: a.dataset.full || a.placeholder }; }); assert.equal(ph.full, 'Design around this board…', T); assert.ok(ph.shown === ph.full || ph.shown === 'Design a case…' || ph.full.startsWith(ph.shown.replace(/…$/, '')) && /^Design \w/.test(ph.shown), T + ': what is shown is the whole hint or its short form: ' + JSON.stringify(ph)); } // shortened to fit the line; on a phone the tools button takes room beside the prompt (the full line is its title)
  assert.equal(await page.locator('#reply .chip').count(), 3, T + ': three example prompts');
  assert.equal(await page.textContent('#pname').catch(() => '') || await page.inputValue('#pname'), 'Pi Zero enclosure');
  // one prompt, typed, no model configured
  await page.fill('#ask', 'compact enclosure with a honeycomb pattern'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true })));
  await page.click('#send');
  await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2, null, { timeout: 90000 });
  const s1 = await page.evaluate(() => ({ types: window.__af.S.project.features.map((f) => f.type), say: document.querySelector('#reply').textContent, heat: window.__af.S.project.analysis.conditions.heat.length, bodies: window.__af.S.result.bodies.map((b) => b.name) }));
  assert.ok(s1.types.includes('enclosure') && s1.types.filter((t) => t === 'slot').length === 2, T + ': enclosure and vents ' + s1.types); assert.match(s1.say, /no AI model was used/); assert.equal(s1.heat, 1);
  assert.equal(await page.evaluate(() => window.__af.S.project.pcb.cutouts.length), 5, T + ': openings for the five connectors');
  // the heat chip under the reply does something: it opens the analysis and runs it
  await page.click('#reply [data-an=thermal]');
  // the result card is the verdict first; the numbers sit behind "All numbers" (a folded details), so wait for the verdict
  await page.waitForSelector('#an-result #an-verdict', { timeout: 60000 });
  // the heat analysis: real numbers, not 25 °C everywhere
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
  await page.waitForSelector('#an-result #an-verdict', { timeout: 60000 });
  await page.evaluate(() => { document.querySelector('#an-numbers').open = true; }); // All numbers holds the board temperature and the vent area
  const txt = await page.evaluate(() => document.querySelector('#p-analyze').innerText);
  const board = +/BOARD TEMPERATURE\s*\n?\s*([\d.]+)/i.exec(txt)[1], vents = +/DESIGNED VENT AREA\s*\n?\s*([\d.]+)/i.exec(txt)[1]; // the plain names of board_temp and vent_area_installed (src/labels.js)
  assert.ok(board > 35 && board < 120, T + ': the board runs warm, ' + board + ' °C'); assert.ok(vents > 100, T + ': the vents are counted, ' + vents + ' mm²');
  if (full) {
    // the other three analyses are runnable without anything set up by hand (not run to the end here: they are slow)
    for (const k of ['airflow', 'thermal3d', 'structural']) { await page.evaluate((k) => window.__af.openAnalysis(k), k); assert.ok(await page.isVisible('#an-run'), T + ': ' + k + ' has a Run button'); }
    const cond = await page.evaluate(() => { const P = window.__af.S.project; return { mounts: P.analysis.conditions.mounts.length, af: P.ext['xyz.mdhv.airflow']?.settings?.mode, st: P.ext['xyz.mdhv.structural']?.settings?.preset }; });
    assert.deepEqual(cond, { mounts: 1, af: 'natural', st: 'drop' });
    // Models dialog
    await page.click('#gear'); await page.click('#s-models'); await page.waitForSelector('#modelsdlg[open]');
    assert.ok((await page.locator('#modelsdlg .mrow').count()) >= 5, T + ': the inventory lists models'); assert.ok(await page.isVisible('#modelsdlg >> text=No model')); assert.ok(await page.isVisible('#modelsdlg >> text=Ollama'));
    assert.match(await page.innerText('#modelsdlg'), /Not available in the browser/);
    await page.click('#modelsdlg >> text=Ollama'); assert.equal(await page.evaluate(() => window.__af.S.cfg.provider), 'local');
    await page.click('#modelsclose'); await page.click('#sclose');
  }
  await ctx.close();
}
await visit({ width: 1440, height: 900 }, false, true);
await visit({ width: 390, height: 844 }, true, false);
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ui start ok');
