// Settings, the key and the phone chrome around them (Playwright). With no key the app runs "No AI (works offline)", so Settings must open on that;
// the key field is labelled; "Test key" makes ONE call, to the configured endpoint, only after a press (the endpoint is stubbed here, nothing real is
// contacted); the prompt chip names the active provider and opens Settings; the no-key line says so once, in plain sight; and on a 390 px phone Settings
// does not scroll sideways, Done stays reachable, the selection bar stays on screen with 44 px targets, one popover shows at a time and the view rail
// does not sit on the Layers sheet.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_settings.mjs   (LAYERS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_settings: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/index.html`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
async function open(vp, qs = '?start=pizero') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, isMobile: !!vp.touch, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url + qs); await ready(page); return { ctx, page };
}
const STUB = 'https://stub.example';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

// ───── 1. a first visit with no key: the app runs "No AI", and says so
let { ctx, page } = await open({ width: 390, height: 844, touch: true });
assert.equal(await page.evaluate(() => window.__af.S.cfg.provider), 'rules', 'with no key saved the app runs the rules provider');
assert.ok(await page.isVisible('#nokey'), 'the no-key line is on the first screen');
assert.equal((await page.textContent('#nokey .nk-t')).trim(), 'No AI key: working offline with simple rules. Add one in Settings.');
await page.click('#nokey-set'); await page.waitForSelector('#settings[open]');
assert.equal(await page.inputValue('#s-provider'), 'rules', 'Settings opens on the provider the app is running, not on Anthropic');
const opts = await page.$$eval('#s-provider option', (o) => o.map((x) => x.textContent));
assert.equal(opts[0], 'No AI (works offline)');
for (const t of ['Built-in Claude (hosted page, no key)', 'Anthropic key', 'Alloy credits code', 'Local server', 'OpenAI-compatible']) assert.ok(opts.some((o) => o.startsWith(t)), 'option ' + t);
assert.equal(await page.isHidden('#s-key'), true, 'no key field while no AI is chosen');

// ───── 2. the phone dialog fits, Done is always reachable
const fit = () => page.evaluate(() => {
  const d = document.querySelector('#settings'), r = d.getBoundingClientRect(), done = document.querySelector('#sclose').getBoundingClientRect();
  return { sw: d.scrollWidth, cw: d.clientWidth, left: r.left, right: r.right, doneBottom: done.bottom, doneTop: done.top, doneH: done.height, vh: innerHeight, over: [...d.querySelectorAll('input,select')].filter((i) => i.offsetParent && i.getBoundingClientRect().right > r.right + 0.5).map((i) => i.id) };
});
await page.selectOption('#s-provider', 'anthropic');
let f = await fit();
assert.ok(f.sw <= f.cw + 1, `Settings scrolls sideways on a phone: ${f.sw} > ${f.cw}`);
assert.deepEqual(f.over, [], 'no field runs past the dialog edge');
assert.ok(f.left >= 0 && f.right <= 390, 'dialog inside the screen');
assert.ok(f.doneBottom <= f.vh && f.doneH >= 44, `Done is on screen without scrolling (bottom ${f.doneBottom} of ${f.vh}, height ${f.doneH})`);

// ───── 2b. the print volume: the ways people write it are read; one that is not keeps the dialog open and says why
{
  const pv = () => page.evaluate(() => window.__af.S.project.settings.printVolume);
  await page.selectOption('#s-provider', 'rules');
  await page.fill('#s-pv', '200 wide'); await page.click('#sclose');
  assert.ok(await page.isVisible('#settings[open]'), 'an unreadable print volume keeps Settings open'); assert.match(await page.textContent('#s-pv-st'), /three sizes in mm/);
  await page.fill('#s-pv', '200x210x220'); await page.click('#sclose'); await page.waitForSelector('#settings', { state: 'hidden' });
  assert.deepEqual(await pv(), [200, 210, 220]);
  if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); await page.click('#gear'); await page.waitForSelector('#settings[open]');
  assert.equal(await page.inputValue('#s-pv'), '200 × 210 × 220'); assert.ok(await page.isHidden('#s-pv-st'));
  await page.selectOption('#s-provider', 'anthropic');
}

// ───── 3. the key: labelled, a hint per provider, a show/hide eye, reachable by keyboard
assert.equal(await page.getAttribute('label[for=s-key]', 'for'), 's-key');
assert.match(await page.getAttribute('#s-key', 'aria-label'), /API key/);
assert.equal(await page.getAttribute('#s-key', 'placeholder'), 'sk-ant-…');
await page.selectOption('#s-provider', 'openai'); assert.match(await page.getAttribute('#s-key', 'placeholder'), /^sk-/);
await page.selectOption('#s-provider', 'alloy'); assert.match(await page.getAttribute('#s-key', 'aria-label'), /Access code/); assert.match(await page.getAttribute('#s-key', 'placeholder'), /access code/);
await page.selectOption('#s-provider', 'anthropic');
assert.equal(await page.getAttribute('#s-key', 'type'), 'password');
await page.fill('#s-key', 'sk-ant-test-123');
await page.click('#s-eye'); assert.equal(await page.getAttribute('#s-key', 'type'), 'text'); assert.equal(await page.getAttribute('#s-eye', 'aria-pressed'), 'true');
await page.click('#s-eye'); assert.equal(await page.getAttribute('#s-key', 'type'), 'password');
await page.focus('#s-provider');
const order = []; for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement && document.activeElement.id)); }
for (const id of ['s-key', 's-eye', 's-test']) assert.ok(order.includes(id), `${id} is reachable by keyboard (got ${order.join(',')})`);

// ───── 4. Test key: nothing is sent until the press; then ONE call, to the configured endpoint only
const calls = []; let mode = 'ok';
await page.route(STUB + '/**', async (route) => {
  const rq = route.request(); if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  calls.push({ url: rq.url(), key: rq.headers()['x-api-key'] });
  if (mode === 'ok') return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 5, output_tokens: 1 } }) });
  return route.fulfill({ status: 401, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: 'invalid x-api-key' } }) });
});
const foreign = []; ctx.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && u.origin !== STUB && !/^(data|blob):/.test(r.url())) foreign.push(r.url()); });
await page.fill('#s-base', STUB); await page.fill('#s-key', 'sk-ant-test-123');
await page.waitForTimeout(500); assert.equal(calls.length, 0, 'typing a key sends nothing');
await page.click('#s-test'); await page.waitForFunction(() => /Key works/.test(document.querySelector('#s-key-st').textContent), null, { timeout: 15000 });
assert.equal(calls.length, 1, 'one call'); assert.equal(calls[0].url, STUB + '/v1/messages'); assert.equal(calls[0].key, 'sk-ant-test-123');
mode = 'bad'; await page.click('#s-test'); await page.waitForFunction(() => /refused the key/.test(document.querySelector('#s-key-st').textContent), null, { timeout: 15000 });
assert.equal(calls.length, 2, 'one call per press'); assert.equal(await page.getAttribute('#s-key-st', 'class'), 'bad');
await page.fill('#s-key', ''); await page.click('#s-test'); assert.match(await page.textContent('#s-key-st'), /Paste your key first/); assert.equal(calls.length, 2, 'an empty key makes no call');
await page.fill('#s-key', 'sk-ant-test-123');

// ───── 5. saving says so; the chip names the provider and opens Settings; Settings reopens on the running provider
assert.equal(await page.evaluate(() => document.querySelector('#s-remember').checked), false);
await page.click('#sclose');
assert.match(await page.textContent('#toast'), /Using Anthropic/);
assert.equal(await page.evaluate(() => window.__af.S.cfg.provider), 'anthropic');
assert.equal(await page.isHidden('#nokey'), true, 'the no-key line goes away once a key is set');
await page.click('#spark'); await page.waitForSelector('#pf-ai', { state: 'visible' });
assert.equal((await page.textContent('#pf-ai')).trim(), 'Anthropic');
await page.click('#pf-ai'); await page.waitForSelector('#settings[open]');
assert.equal(await page.inputValue('#s-provider'), 'anthropic'); assert.equal(await page.inputValue('#s-key'), 'sk-ant-test-123');
await page.click('#sclose');
assert.equal(foreign.length, 0, 'nothing but the configured endpoint was contacted: ' + foreign.join(' '));
await ctx.close();
// a reload without "remember" has no key: the app runs No AI, and Settings says so
({ ctx, page } = await open({ width: 390, height: 844, touch: true }));
await page.evaluate(() => localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base: '', model: 'claude-sonnet-5-5', key: '' })));
await page.reload(); await ready(page);
await page.click('#sb-more'); // on a phone the status bar items (settings among them) sit behind "..."
await page.click('#gear'); await page.waitForSelector('#settings[open]');
assert.equal(await page.inputValue('#s-provider'), 'rules', 'a keyed provider with no key runs as No AI, and Settings shows that');
await page.click('#sclose'); await ctx.close();

// ───── 6. phone chrome: one popover at a time, no show-through, rail clear of the Layers sheet
({ ctx, page } = await open({ width: 390, height: 844, touch: true }));
await page.click('#hmore'); await page.click('#tmpl'); await page.waitForSelector('#tmplm:not([hidden])');
assert.equal(await page.evaluate(() => document.querySelector('#hsec').classList.contains('open')), false, 'the "..." menu closed when the template list opened');
await page.click('#hmore'); await page.click('#exp'); await page.waitForSelector('#expm:not([hidden])');
let vis = await page.$$eval('.pop', (p) => p.filter((x) => !x.hidden).map((x) => x.id));
assert.deepEqual(vis, ['expm'], 'one popover at a time: ' + vis);
assert.equal(await page.evaluate(() => document.querySelector('#hsec').classList.contains('open')), false, 'the "..." menu is not drawn under the export list');
const box = await page.evaluate(() => { const e = document.querySelector('#expm').getBoundingClientRect(); return { l: e.left, r: e.right, t: e.top, b: e.bottom, hs: getComputedStyle(document.querySelector('#hsec')).backgroundColor }; });
assert.ok(box.l >= 0 && box.r <= 390 && box.t >= 0 && box.b <= 844, 'the export list is on screen');
assert.match(box.hs, /^rgb\(/, 'the "..." menu itself is opaque: no labels show through ' + box.hs);
await page.keyboard.press('Escape'); await page.click('#hmore'); await page.click('#offl'); vis = await page.$$eval('.pop', (p) => p.filter((x) => !x.hidden).map((x) => x.id));
assert.deepEqual(vis, ['offpop'], 'opening the offline note closes the others: ' + vis);
assert.equal(await page.evaluate(() => document.querySelector('#hsec').classList.contains('open')), false);
await page.click('#pt-design'); await page.waitForSelector('#left.show');
await page.waitForTimeout(400);
const rl = await page.evaluate(() => ({ rail: document.querySelector('#rail').getBoundingClientRect().bottom, left: document.querySelector('#left').getBoundingClientRect().top }));
assert.ok(rl.rail <= rl.left + 1, `the view rail ends above the Layers sheet (${rl.rail} vs ${rl.left})`);
await ctx.close();

// ───── 7. the phone selection bar stays on screen, every button 44 px, the first one not clipped. Since round 15 it is ONE row below 75 % of the height (it never wraps
//          into the middle of the model): its buttons scroll sideways inside it, each one reachable and whole once scrolled to, and the close button is always in view
({ ctx, page } = await open({ width: 390, height: 844, touch: true }, '?start=box'));
await page.waitForFunction(() => window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 120000 });
const vp = await page.locator('#vp canvas').boundingBox();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 }] });
await page.waitForTimeout(700); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await page.waitForSelector('#ctxmenu:not([hidden])', { timeout: 5000 }); await page.click('#ctxmenu button[data-act="frame"]');
await page.waitForSelector('#selbar:not([hidden])');
const sb = await page.evaluate(() => { const e = document.querySelector('#selbar'), r = e.getBoundingClientRect(); return { l: r.left, r: r.right, sw: e.scrollWidth, cw: e.clientWidth, btn: [...e.querySelectorAll('button')].map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: q.left, r: q.right, w: q.width, h: q.height }; }) }; });
assert.ok(sb.l >= 0 && sb.r <= 390, 'the bar is inside the screen');
const row = await page.evaluate(() => { const e = document.querySelector('#selbar'), r = e.getBoundingClientRect(), bs = [...e.querySelectorAll('button')]; return { top: r.top, H: innerHeight, ox: getComputedStyle(e).overflowX, tops: [...new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top)))], pageSW: document.documentElement.scrollWidth }; });
assert.equal(row.tops.length, 1, `the bar is one row: ${row.tops}`); assert.ok(row.top >= row.H * 0.75, `the bar sits below 75 % of the height: ${row.top}`);
assert.ok(sb.sw <= sb.cw + 1 || /auto|scroll/.test(row.ox), `extra buttons scroll inside the bar (${sb.sw} > ${sb.cw}, overflow-x ${row.ox})`); assert.ok(row.pageSW <= 390, 'the page itself does not scroll sideways');
assert.ok(sb.btn[0].l >= sb.l - 0.5, 'the first button is not clipped'); { const x = sb.btn[sb.btn.length - 1]; assert.ok(/✕/.test(x.t) && x.l >= 0 && x.r <= 390, 'the close button is in view without scrolling'); }
for (let i = 0; i < sb.btn.length; i++) {
  const b = await page.evaluate((k) => { const e = document.querySelector('#selbar'), q = e.querySelectorAll('button')[k]; q.scrollIntoView({ block: 'nearest', inline: 'center' }); const r = e.getBoundingClientRect(), x = q.getBoundingClientRect(), hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return { t: q.textContent.trim(), l: x.left, r: x.right, w: x.width, h: x.height, inBar: x.left >= r.left - 0.5 && x.right <= r.right + 0.5, hit: !!hit && (hit === q || q.contains(hit)) }; }, i);
  assert.ok(b.l >= 0 && b.r <= 390 && b.inBar && b.hit, `${b.t} is on screen and tappable once scrolled to ${JSON.stringify(b)}`); assert.ok(b.h >= 43.5 && b.w >= 43.5, `${b.t} is ${b.w}x${b.h}`);
}
await ctx.close();

assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
await browser.close(); srv.close();
console.log('test_ui_settings: ok');
