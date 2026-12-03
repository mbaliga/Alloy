// Browser test: AI availability. With no model the prompt bar shows a "No AI" chip whose note says why and what still works;
// with Alloy credits, Settings checks the access code with the server and says whether it was accepted. The server is mocked.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_ai.mjs
// Skips without Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_ai: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), shots = process.env.SHOTS || '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], checks = [];
// the mocked credits function: one good code, the rest refused
const credits = (route) => {
  const code = route.request().headers()['x-alloy-access'], body = route.request().postDataJSON() || {};
  checks.push({ code, body });
  if (code !== 'sample-code-7f3k') return route.fulfill({ status: 401, json: { error: { message: 'That access code is not valid. Ask for a new one, or use your own API key.' } } });
  return route.fulfill({ json: body.check ? { ok: true, name: 'sample', models: ['claude-sonnet-5-5'] } : { content: [{ type: 'text', text: '{"explanation":"ok","ops":[]}' }] } });
};
const open = async (opts, cfg) => {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/claude', credits);
  if (cfg) await page.addInitScript((c) => localStorage.setItem('af.cfg', JSON.stringify(c)), cfg);
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  return page;
};
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && !!e.offsetParent);

// ───── no key: the chip shows, its note says why and what still works
let page = await open({ viewport: { width: 1440, height: 900 } });
assert.ok(await visible(page, '#aichip'), 'No AI chip shown without a key');
await page.click('#aichip');
const note = await page.$eval('#aipop', (e) => ({ shown: !e.hidden, text: e.textContent }));
assert.ok(note.shown); assert.match(note.text, /AI is off/); assert.match(note.text, /No API key/); assert.match(note.text, /Still works/); assert.match(note.text, /Analysis/); assert.match(note.text, /Needs AI/);
if (shots) await page.screenshot({ path: `${shots}/ai_off_desktop.png` });
// the note's button opens Settings
await page.click('#aipop .btn'); assert.ok(await page.$eval('#settings', (d) => d.open));

// ───── Settings: Alloy credits, the code is checked as it is typed
await page.selectOption('#s-provider', 'alloy');
await page.fill('#s-key', 'abc1234');
await page.waitForFunction(() => /Too short/.test(document.querySelector('#s-key-st').textContent));
await page.fill('#s-key', 'wrongcode123');
await page.waitForFunction(() => /not recognised/.test(document.querySelector('#s-key-st').textContent), null, { timeout: 5000 });
assert.ok(await page.$eval('#s-key-st', (e) => e.classList.contains('bad')));
await page.fill('#s-key', 'sample-code-7f3k');
await page.waitForFunction(() => /accepted \(sample\)/.test(document.querySelector('#s-key-st').textContent), null, { timeout: 5000 });
assert.ok(await page.$eval('#s-key-st', (e) => e.classList.contains('ok')));
if (shots) await page.screenshot({ path: `${shots}/ai_code_accepted.png` });
assert.ok(checks.every((c) => c.body.check === true), 'Settings only sends the free check');
await page.click('#sclose');
assert.equal(await visible(page, '#aichip'), false, 'chip goes away once the code is accepted');
await page.waitForFunction(() => /Code accepted/.test(document.body.textContent));
await page.context().close();

// ───── a remembered code that has since been revoked: checked on load, the chip comes back with the reason
page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, { provider: 'alloy', base: '', model: 'claude-sonnet-5-5', key: 'revoked-code-1' });
await page.waitForFunction(() => { const c = document.querySelector('#aichip'); return c && !c.hidden; }, null, { timeout: 5000 });
await page.click('#aichip');
assert.match(await page.$eval('#aipop', (e) => e.textContent), /not recognised/);
const r = await page.$eval('#aipop', (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top }; });
assert.ok(r.l >= 0 && r.r <= 390 && r.t >= 0, 'note fits the phone screen');
if (shots) await page.screenshot({ path: `${shots}/ai_off_phone.png` });
await page.context().close();

assert.deepEqual(errors, []);
await browser.close(); srv.close();
console.log('ok test_ui_ai');
