// Browser test for the page-level tabs (MODEL / LOOPS / ANALYSIS) docked to the bottom edge, shaped like browser tabs (Playwright). Needs a browser:
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_tabs.mjs     (SHOTS=<dir> saves screenshots)
// Per size (1440x900 desktop, 390x844 touch phone) and theme (dark, light): the strip is visible and labelled in words, a tab is 44 px
// on touch, nothing scrolls sideways, arrow keys move between tabs, the choice survives a reload, openAnalysis switches to ANALYSIS, the
// ANALYSIS tab carries a badge when a heat result is on screen, and the old icon strip keeps Layers / Params / Check.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_tabs: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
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
const SIZES = [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, false], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, true]];

async function open(opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('#ptabs [role=tab]')].every((b) => !b.getAnimations().length)); // the tabs' 0.15 s colour transition has ended (an idle page reaches this point sooner than the pill fills)
  return [ctx, page];
}
const setTheme = async (page, t) => { const cur = await page.evaluate(() => window.__af.S.theme); if (cur !== t) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForFunction((t) => window.__af.S.theme === t, t); await page.waitForTimeout(900); } };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
const page_ = (page) => page.evaluate(() => document.body.dataset.page);
const noSideScroll = async (page, T) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.body.scrollWidth <= innerWidth + 1), T + ': no sideways scroll');

for (const [size, opts, touch] of SIZES) {
  for (const theme of ['dark', 'light']) {
    const T = `${size}/${theme}`;
    const [ctx, page] = await open(opts);
    await setTheme(page, theme);
    // visible, labelled in words, on screen, 44 px on touch
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#ptabs [role=tab]')].map((b) => { const r = b.getBoundingClientRect(), cs = getComputedStyle(b); return { text: b.textContent.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height, sel: b.getAttribute('aria-selected'), tt: cs.textTransform, font: cs.fontFamily }; }));
    assert.deepEqual(tabs.map((t) => t.text.replace(/[✓●]/g, '').trim().toUpperCase()), ['MODEL', 'LOOPS', 'ANALYSIS', 'RENDER', 'REPORTS'], T + ': the five tabs, in words and in this order'); // final order decided by the orchestrator: Render next to Analysis
    assert.equal(await page.getAttribute('#ptabs', 'role'), 'tablist');
    for (const t of tabs) { assert.ok(t.l >= 0 && t.r <= opts.viewport.width && t.b <= opts.viewport.height, T + ': tab on screen'); assert.ok(t.h >= (touch ? 44 : 26), `${T}: tab height ${t.h}`); assert.equal(t.tt, 'none'); assert.doesNotMatch(t.font, /mono/i, T + ': a name, in the plain face'); }
    // design moved on purpose: rounded glass pills at the left of ONE inset glass bar (tabs left, status items right); no slant, equal radii, 8 px gaps
    const bar = await page.evaluate(() => { const r = document.querySelector('#botstrip').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('#botstrip')); return { t: r.top, b: r.bottom, l: r.left, r: r.right, pos: cs.position, glass: cs.backdropFilter, rad: parseFloat(cs.borderTopLeftRadius) }; });
    assert.equal(bar.pos, 'fixed'); assert.ok(bar.b < opts.viewport.height - 4 && bar.b >= opts.viewport.height - 60, T + ': the bar floats above the bottom edge ' + bar.b); assert.ok(bar.l >= 4 && bar.r <= opts.viewport.width - 4, T + ': the bar is inset from the sides'); assert.ok(bar.glass !== 'none' || (await page.evaluate(() => document.body.classList.contains('vignette'))), T + ': glass, or bare on the vignette'); assert.ok(bar.rad >= 16, T + ': rounded bar');
    assert.equal(await page.evaluate(() => document.querySelector('#tabs')), null, T + ': there is no second bottom nav');
    const shape = await page.evaluate(() => [...document.querySelectorAll('#ptabs [role=tab]')].map((b) => { const cs = getComputedStyle(b), r = b.getBoundingClientRect(); return { clip: getComputedStyle(b, '::before').clipPath, h: r.height, l: r.left, r: r.right, rad: cs.borderTopLeftRadius + '/' + cs.borderBottomLeftRadius + '/' + cs.borderTopRightRadius, bg: cs.backgroundColor, ic: !!b.querySelector('svg'), fw: +cs.fontWeight, pad: [cs.paddingTop, cs.paddingRight] }; }));
    for (const x of shape) { assert.ok(!/polygon/.test(x.clip), T + ': not slanted'); assert.ok(x.ic, T + ': an icon beside the word'); assert.ok(x.h >= (touch ? 44 : 26), T + ': height'); assert.equal(x.rad, shape[0].rad, T + ': equal radii'); assert.ok(parseFloat(x.rad) >= 12 && parseFloat(x.rad) <= 14.5, T + ': radius 12-14 ' + x.rad); }
    { const disp = await page.$$eval('#ptabs .pt-l', (es) => es.map((e) => getComputedStyle(e).display)), narrow = await page.evaluate(() => innerWidth < 600); assert.ok(disp.every((d) => narrow ? d === 'none' : d !== 'none'), T + ': the words show on a wide window and drop to icons only on a phone ' + disp + ' ' + narrow); assert.deepEqual(await page.$$eval('#ptabs > button', (bs) => bs.map((b) => b.getAttribute('aria-label'))), ['Model', 'Loops', 'Analysis', 'Render', 'Reports'], T + ': names stay for screen readers') /* final order decided by the orchestrator: Render next to Analysis */; }
    for (let k = 1; k < shape.length; k++) assert.ok(shape[k].l - shape[k - 1].r >= 7.5, T + ': gap >= 8 px ' + (shape[k].l - shape[k - 1].r));
    assert.ok(shape[0].fw > shape[1].fw, T + ': the selected tab is bold'); assert.notEqual(shape[0].bg, shape[1].bg, T + ': the selected tab is a filled pill'); assert.equal(shape[1].bg, 'rgba(0, 0, 0, 0)', T + ': inactive tabs are transparent');
    if (!touch) assert.deepEqual(shape[0].pad, ['8px', '16px'], T + ': label padding 8x16');
    // nothing sits over the bar: the stack above it (prompt, dock, reply, stats, rail, sheets) ends at its top edge
    assert.deepEqual(await page.evaluate((top) => ['#bottom', '#left.show', '#inspsec.show', '#rail', '#stats', '#moremenu:not([hidden])'].map((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.bottom > top + 1 ? s + ' ' + r.bottom : null; }).filter(Boolean), bar.t + 6), [], T + ': nothing overlaps the bar');
    assert.ok(tabs[0].b <= opts.viewport.height + 1);
    assert.deepEqual(tabs.map((t) => t.sel), ['true', 'false', 'false', 'false', 'false']); assert.equal(await page_(page), 'design'); // five tabs (REPORTS and RENDER added on purpose)
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#left .ptabs [data-pane]')].map((b) => b.dataset.pane).filter((p) => p !== 'ext')), ['layers', 'params', 'check'], T + ': the panel strip keeps Layers, Params, Check');
    if (touch) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#left .ptabs .phone-only')].map((b) => b.dataset.sec || b.id)), ['insp', 'n-more'], T + ': the old bottom-nav items Inspect and More moved into the Design strip');
    await noSideScroll(page, T);
    await shot(page, `${size}-${theme}-design`);

    // arrow keys move between tabs; Home/End too
    await page.focus('#pt-design'); await page.keyboard.press('ArrowRight');
    assert.equal(await page_(page), 'loops', T + ': ArrowRight selects LOOPS'); assert.equal(await page.evaluate(() => document.activeElement.id), 'pt-loops');
    await page.keyboard.press('ArrowRight'); assert.equal(await page_(page), 'analysis');
    await page.keyboard.press('ArrowRight'); assert.equal(await page_(page), 'render', T + ': RENDER is the fourth tab'); // two pages were added on purpose (Reports, Render); final order decided by the orchestrator: Render next to Analysis
    await page.keyboard.press('ArrowRight'); assert.equal(await page_(page), 'reports', T + ': REPORTS is the fifth tab');
    await page.keyboard.press('ArrowRight'); assert.equal(await page_(page), 'design', T + ': arrows wrap');
    await page.keyboard.press('ArrowLeft'); assert.equal(await page_(page), 'reports');
    await page.keyboard.press('ArrowLeft'); assert.equal(await page_(page), 'render');
    await page.keyboard.press('ArrowLeft'); assert.equal(await page_(page), 'analysis');
    await page.keyboard.press('ArrowLeft'); assert.equal(await page_(page), 'loops');
    assert.equal(await page.getAttribute('#pt-loops', 'aria-selected'), 'true'); assert.equal(await page.getAttribute('#t-an', 'tabindex'), '-1');
    await page.waitForSelector('#loopsurf', { state: 'visible' }); await noSideScroll(page, T + ' loops'); // the Loops page is its own surface now (was: the loop pane inside #left)
    if (touch) { const r = await page.evaluate(() => { const b = document.querySelector('#loopsurf').getBoundingClientRect(); return { t: b.top, b: b.bottom, w: b.width }; }); assert.ok(r.w >= 390 - 2 * 10 - 1 && r.b > 600, T + ': the Loops surface is full width (inset by --edge) and tall'); }
    await shot(page, `${size}-${theme}-loops`);

    // a tab is remembered across a reload
    await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
    assert.equal(await page_(page), 'loops', T + ': Loops is remembered'); assert.equal(await page.getAttribute('#pt-loops', 'aria-selected'), 'true');
    await page.click('#pt-design'); assert.equal(await page_(page), 'design');
    await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
    assert.equal(await page_(page), 'design', T + ': Model is remembered');

    // the old pane buttons still work and the Loop/Analyze buttons switch tab
    if (touch) { await page.tap('#pt-design'); assert.equal(await page.getAttribute('#pt-design', 'aria-expanded'), 'true', T + ': the selected Design tab opens its panels'); } await page.click(touch ? '#left .ptabs [data-pane=params]' : '[data-pane=params]'); assert.equal(await page_(page), 'design');
    await page.click('#t-an'); assert.equal(await page_(page), 'analysis'); await page.waitForSelector('#an-builtin [data-an=thermal]');
    await noSideScroll(page, T + ' analysis'); await shot(page, `${size}-${theme}-analysis-empty`);
    await page.click('#pt-design'); assert.equal(await page_(page), 'design'); assert.equal(await page.evaluate(() => window.__af.S.pane), 'params', T + ': Design comes back to the pane you had');
    if (touch) assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, T + ': on a phone Design is the viewport');
    // openAnalysis, from anywhere, switches to ANALYSIS
    await page.evaluate(() => window.__af.openAnalysis('thermal')); await page.waitForSelector('#an-run'); assert.equal(await page_(page), 'analysis', T + ': openAnalysis switches the tab');
    assert.equal(await page.isHidden('#pt-badge'), true, T + ': no badge without a result');
    await ctx.close();
  }
}

// a heat run: the badge and the tab, on both sizes (dark desktop, light phone), with the results screenshots
for (const [size, opts, touch, theme] of [['desktop', SIZES[0][1], false, 'dark'], ['phone', SIZES[1][1], true, 'light']]) {
  const T = `${size}/heat`, [ctx, page] = await open(opts); await setTheme(page, theme);
  await page.evaluate(() => { const a = document.querySelector('#ask'); a.value = 'Design a fitted enclosure around this board: compact, with a honeycomb pattern and vents over the chip.'; a.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.evaluate(() => document.querySelector('#send').click());
  await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2 && window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 120000 });
  await shot(page, `${size}-${theme}-design-model`);
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
  assert.equal(await page_(page), 'analysis', T + ': a run opened from a chip lands on ANALYSIS');
  await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
  assert.equal(await page.$('#an-error'), null, T + ': the run did not fail');
  await page.waitForFunction(() => !document.querySelector('#pt-badge').hidden, null, { timeout: 5000 });
  assert.equal(await page.getAttribute('#pt-badge', 'data-s'), 'done'); assert.match(await page.getAttribute('#t-an', 'aria-label'), /result ready/);
  await noSideScroll(page, T); await shot(page, `${size}-${theme}-analysis-result`);
  await page.click('#pt-design'); assert.equal(await page.isHidden('#pt-badge'), false, T + ': the badge stays on the other tabs while the result is current');
  await shot(page, `${size}-${theme}-design-overlay`);
  await page.click('#pt-loops'); await noSideScroll(page, T + ' loops'); await shot(page, `${size}-${theme}-loops-after`);
  await ctx.close();
}
// one door to Analysis: no standalone opener, the empty state is terse, chips only switch tabs, a phone sheet has nothing behind it, no wordy label
for (const [size, opts, touch] of [['desktop', SIZES[0][1], false], ['phone', SIZES[1][1], true]]) {
  const T = `${size}/door`, [ctx, page] = await open(opts);
  for (const sel of ['#analyze', '#dock [data-mode=analyze]', '#an-open', '#an-pop']) assert.equal(await page.$(sel), null, `${T}: no standalone analysis opener ${sel}`);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => /pick an analysis/i.test(b.textContent))), false, T + ': no "Pick an analysis" button');
  const wordy = () => page.evaluate(() => {
    const out = [], roots = ['#ptabs', '#dock', 'header', '#p-analyze'].map((q) => document.querySelector(q)).filter(Boolean);
    for (const r of roots) { const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const el = n.parentElement, t = n.textContent.trim(); if (!t || /^(SCRIPT|STYLE)$/.test(el.tagName) || !el.offsetParent && getComputedStyle(el).position !== 'fixed') continue; const k = t.split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length; if (k > 12) out.push(k + ': ' + t.slice(0, 60)); } }
    return out;
  });
  assert.deepEqual(await wordy(), [], T + ': no visible label over 12 words (tab bar, dock, header)');
  await page.click('#t-an'); await page.waitForSelector('#an-builtin');
  assert.equal(await page_(page), 'analysis');
  assert.deepEqual(await wordy(), [], T + ': the Analysis empty state has no text over 12 words');
  assert.equal(await page.locator('#p-analyze select').count(), 0, T + ': no picker in the empty state');
  assert.equal(await page.locator('#p-analyze .sub').count(), 0, T + ': no second ANALYZE heading');
  const hints = await page.$$eval('#p-analyze .hint', (e) => e.map((x) => x.textContent)); assert.equal(hints.length, 1, T + ': one short line: ' + hints);
  assert.ok(!/Heat|Airflow|Strength/.test(hints[0]), T + ': the line does not repeat the chip names: ' + hints[0]);
  // Fatigue is the fifth built-in analysis (np-analyses), so the empty state offers five chips
  assert.deepEqual(await page.$$eval('#an-builtin .chip', (c) => c.map((x) => x.textContent)), ['Heat (estimate)', 'Heat 3D', 'Airflow', 'Strength', 'Fatigue']);
  if (touch) { assert.equal(await page.isVisible('#ask'), false, T + ': no prompt behind the Analysis sheet'); assert.equal(await page.isVisible('#dock'), false, T + ': no dock behind the Analysis sheet'); }
  // the reply chips only switch to the Analysis tab (no second panel)
  await page.click('#pt-design');
  assert.equal(await page_(page), 'design');
  assert.equal(await page.isVisible('#ask'), true, T + ': the prompt is back on the Model tab');
  await page.evaluate(() => window.__af.openAnalysis('airflow')); await page.waitForSelector('#p-analyze:not([hidden])');
  assert.equal(await page_(page), 'analysis', T + ': a chip opens the Analysis tab');
  assert.equal(await page.$$eval('dialog[open], .popover, [popover]:popover-open', (e) => e.length), 0, T + ': no popover or dialog of its own');
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(nets, [], 'no requests leave the origin'); assert.deepEqual(errors, [], 'no page errors');
console.log('test_ui_tabs: ok');
