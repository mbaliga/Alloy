// Browser test: the prompt sits beside the tool bar; the sparkle opens it as a full panel with Pick and Select, the focus is sent to the
// model with the request, and the panel tabs and Params rows work on a touch screen (iPad). The model is mocked at the network layer.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_ask.mjs
// Skips without Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_ask: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const openPane = async (page, pane) => { for (let i = 0; i < 2 && !(await page.$('#left.show')); i++) await page.tap('#pt-design'); await page.tap(`#left .ptabs [data-pane=${pane}]`); }; // the phone's panels live under the Design tab now
const errors = [], sent = [];
const open = async (opts) => {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://api.anthropic.com/**', (route) => {
    sent.push(route.request().postDataJSON());
    route.fulfill({ json: { content: [{ type: 'text', text: JSON.stringify({ explanation: 'Thicker lid.', ops: [] }) }], usage: { input_tokens: 10, output_tokens: 5 } } });
  });
  await page.addInitScript(() => localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base: '', model: 'm', key: 'test-key' })));
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  return page;
};
const rect = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; });

// ───── desktop
let page = await open({ viewport: { width: 1440, height: 900 } });
// panel tabs: icons only, one row, with names for assistive tech
const tabs = await page.$$eval('#left .ptabs button', (b) => b.filter((x) => x.offsetParent).map((x) => ({ pane: x.dataset.pane, label: x.getAttribute('aria-label'), text: x.textContent.trim(), top: Math.round(x.getBoundingClientRect().top) })));
assert.deepEqual(tabs.map((t) => t.pane), ['layers', 'params', 'check']);
assert.ok(tabs.every((t) => t.text === '' && t.label), 'icons only, each with an accessible name: ' + JSON.stringify(tabs));
assert.equal(new Set(tabs.map((t) => t.top)).size, 1, 'one row');
// the prompt is beside the tool bar, in the bottom middle
const d = await rect(page, '#dock'), p0 = await rect(page, '#promptbar');
assert.ok(Math.abs((d.t + d.b) / 2 - (p0.t + p0.b) / 2) < 14 && p0.l >= d.r - 1, 'same row, prompt to the right of the tools: ' + JSON.stringify({ d, p0 }));
assert.ok(Math.abs(((d.l + p0.r) / 2) - 720) < 60 && p0.r - d.l <= 740, 'and the pair is compact and centred');
assert.equal(await page.getAttribute('#spark', 'aria-expanded'), 'false');
// the sparkle opens a full panel above the tool bar
await page.click('#spark');
assert.equal(await page.getAttribute('#spark', 'aria-expanded'), 'true');
const p1 = await rect(page, '#promptbar'), d1 = await rect(page, '#dock');
assert.ok(d1.r <= p1.l + 1 && Math.abs(p1.b - d1.b) <= 1 && p1.h > p0.h * 2, 'a bigger panel that grows upward, the tools stay beside it on the same row: ' + JSON.stringify({ p1, d1 })); // was: above the tools (the opened prompt used to take its own row)
assert.ok(await page.isVisible('#pf-pick') && await page.isVisible('#pf-sel'), 'Pick and Select are in the panel');
assert.equal(await page.isVisible('#pf-chip'), false, 'nothing selected, no focus yet');
// Select: focus on what is selected
await page.click('#pclose'); assert.equal(await page.getAttribute('#spark', 'aria-expanded'), 'false');
await page.evaluate(() => { [...document.querySelectorAll('#p-layers .row.grp')].find((r) => /Lid/.test(r.textContent)).click(); });
await page.click('#spark'); await page.waitForSelector('#pf-chip:not([hidden])');
assert.equal(await page.textContent('#pf-name'), 'body Lid', 'opening with a selection focuses on it');
assert.match(await page.getAttribute('#ask', 'placeholder'), /Ask about body Lid/);
await page.click('#pf-clear'); assert.equal(await page.isVisible('#pf-chip'), false);
// Pick: click a part in the view
await page.click('#pf-pick'); assert.equal(await page.getAttribute('#pf-pick', 'aria-pressed'), 'true'); assert.ok(await page.isVisible('#pf-hint'));
const at = await page.evaluate(() => { const b = window.__af.S.result.bodies.find((x) => x.name === 'Base'); const c = b.bbox.min.map((m, i) => (m + b.bbox.max[i]) / 2); return window.__af.view.toScreen([c[0], c[1] - 20, b.bbox.max[2]]); });
const hit = await page.evaluate((a) => window.__af.view.pickAt(a[0], a[1]), at);
assert.ok(hit && hit.body, 'the view picks a body at that spot: ' + JSON.stringify(hit));
await page.mouse.click(at[0], at[1]);
await page.waitForSelector('#pf-chip:not([hidden])');
assert.equal(await page.textContent('#pf-name'), hit.body + ', ' + { '+x': 'right', '-x': 'left', '+y': 'back', '-y': 'front', '+z': 'top', '-z': 'bottom' }[await page.evaluate(() => window.__af.S.focus.face)] + ' face', 'a click on the model keeps the spot: the chip names the body and the face'); assert.equal(await page.evaluate(() => window.__af.S.focus.kind), 'point'); assert.equal(await page.evaluate(() => window.__af.S.focusPick), false, 'one pick, then back to normal');
assert.equal(await page.evaluate(() => window.__af.S.selBody), 'Lid', 'the pick did not change the selection (still the Lid chosen earlier)');
// the focus travels with the request, and Enter sends
await page.fill('#ask', 'make it thicker'); await page.keyboard.press('Enter');
await page.waitForFunction(() => /Thicker lid/.test(document.querySelector('#reply').textContent), null, { timeout: 20000 });
const ctx = JSON.stringify(sent.at(-1));
assert.ok(ctx.includes('\\"focus\\":{\\"body\\":\\"' + hit.body + '\\",\\"point\\":['), 'selection.focus is sent with the point: ' + ctx.slice(ctx.indexOf('focus') - 20, ctx.indexOf('focus') + 80));
assert.match(ctx, /FOCUS: when selection\.focus is set/); assert.match(ctx, /normal_axis\\":\\"[+-][xyz]\\",\\"face\\"/, 'and the face axis and its name');
// Escape closes the panel; the focus is dropped if what it named is gone
await page.keyboard.press('Escape'); assert.equal(await page.getAttribute('#spark', 'aria-expanded'), 'false');
await page.context().close();

// ───── iPad portrait: Params rows show their values; the tabs fit on one row
page = await open({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await openPane(page, 'params'); await page.waitForSelector('#left.show');
const pe = await page.$$eval('#p-params .prow:not(.add) .pe', (e) => e.map((x) => ({ w: Math.round(x.getBoundingClientRect().width), v: x.value })));
assert.ok(pe.length >= 10 && pe.every((x) => x.w >= 90 && x.v !== ''), 'every parameter field is wide enough to read: ' + JSON.stringify(pe.slice(0, 4)));
const rows = await page.$$eval('#p-params .prow', (r) => r.map((x) => { const b = x.getBoundingClientRect(); return { r: b.right, w: b.width }; }));
assert.ok(rows.every((r) => r.r <= 820), 'no row runs off the screen');
const tt = await page.$$eval('#left .ptabs button', (b) => b.filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return [r.width, r.height, Math.round(r.top)]; }));
assert.ok(tt.every((t) => t[0] >= 44 && t[1] >= 44) && new Set(tt.map((t) => t[2])).size === 1, 'touch-sized tabs on one row: ' + JSON.stringify(tt));
// editing a value works by touch
await page.tap('#p-params .prow:first-child .pe'); await page.fill('#p-params .prow:first-child .pe', '61'); await page.keyboard.press('Enter'); await page.evaluate(() => document.activeElement.blur());
await page.waitForFunction(() => window.__af.S.project.params[0].expr === '61', null, { timeout: 8000 });
await page.context().close();

// ───── phone: tools (one button) and prompt are one row; the panel grows upward and the tools stay beside it
page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const pd = await rect(page, '#dock'), pp = await rect(page, '#promptbar');
assert.ok(pd.r <= pp.l + 1 && Math.abs(pd.b - pp.b) <= 1, 'on a phone the tools button is left of the prompt on one row'); // was: the prompt under the tools (two rows)
await page.tap('#spark'); await page.waitForSelector('#promptbar.open');
const po = await rect(page, '#promptbar'), pd2 = await rect(page, '#dock');
assert.ok(pd2.r <= po.l + 1 && Math.abs(po.b - pd2.b) <= 1 && po.l >= 0 && po.r <= 390, 'the open panel grows upward, the tools stay beside it, inside the screen: ' + JSON.stringify({ po, pd2 })); // was: above the tools
for (const sel of ['#spark', '#pf-pick', '#pf-sel', '#pclose', '#send']) { const r = await rect(page, sel); assert.ok(r.w >= 36 && r.h >= 36, sel + ' is a touch target: ' + r.w + 'x' + r.h); }
await page.context().close();

// ───── a key is set and the model cannot be reached: Stop ends a request that hangs, and with no connection the rules design the case and the reply says so
{ const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  let hang = true; await page.route('https://api.anthropic.com/**', (route) => (hang ? undefined : route.abort('internetdisconnected')));
  await page.addInitScript(() => localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base: '', model: 'm', key: 'test-key' })));
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.fill('#ask', 'design an enclosure'); await page.click('#send'); await page.waitForFunction(() => document.querySelector('#send').getAttribute('aria-label') === 'Stop');
  assert.equal(await page.isDisabled('#send'), false); await page.click('#send'); await page.waitForFunction(() => /^Stopped\./.test(document.querySelector('#reply .txt').textContent));
  assert.equal(await page.inputValue('#ask'), 'design an enclosure', 'the words are kept'); assert.equal(await page.getAttribute('#send', 'aria-label'), 'Send');
  hang = false; await page.click('#send'); await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'enclosure'), null, { timeout: 30000 });
  assert.equal(await page.textContent('#reply .rc-acts .tag[title^="Could not reach"]'), 'no AI: read by rules'); assert.match(await page.textContent('#reply .rc-body'), /Could not reach Anthropic/);
  await ctx.close(); }

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
console.log('ok test_ui_ask: prompt beside the tools, full panel, focus by Select and Pick, tabs, iPad params');
