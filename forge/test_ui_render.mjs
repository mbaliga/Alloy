// Browser test for the RENDER page (Playwright), desktop 1440x900 and phone 390x844 touch. Needs a browser:
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_render.mjs     (SHOTS=<dir> saves screenshots)
// The image model is a MOCK served by this test on another port (an OpenAI-shaped /v1/images/edits that answers a flat magenta PNG); no real API is called.
// Per size: the tab is fourth and named, icon only on a phone; the middle of the view holds only the model and the guide; pose and a look; no model set ->
// it says so; the first send asks first and names the provider; Faithful -> the composite shows with the caption and every object pixel equals Forge's render
// inside the mask; Creative -> the mocked picture shows, with the maps sent and no mask; Cancel stops a slow call; the gallery survives a reload; offline,
// generating says it needs a connection while Render still works; the result viewer is the only thing over the middle, and only on this page.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_render: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const u = q.url.split('?')[0], f = path.join(dist, u === '/' ? 'index.html' : u);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/?start=box`;

// a PNG made in code: W x H of one colour
function png(W, H, [r, g, b]) {
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const MAGENTA = [255, 0, 255], OUT = png(64, 48, MAGENTA).toString('base64');
const seen = [];
const mock = http.createServer((q, s) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
  if (q.method === 'OPTIONS') { s.writeHead(204, cors); return s.end(); }
  const chunks = []; q.on('data', (c) => chunks.push(c)); q.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1'), names = [...body.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
    seen.push({ url: q.url, auth: q.headers.authorization, names, slow: /SLOW/.test(body) });
    const answer = () => { s.writeHead(200, { ...cors, 'content-type': 'application/json' }); s.end(JSON.stringify({ data: [{ b64_json: OUT }] })); };
    if (/SLOW/.test(body)) setTimeout(() => { try { answer(); } catch (_) { /* the page gave up */ } }, 8000); else answer();
  });
}).listen(0);
const mockBase = `http://127.0.0.1:${mock.address().port}/v1`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [], nets = [];
const SIZES = [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, false], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, true]];
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
const waitView = (page, timeout = 60000) => page.waitForSelector('#rview:not([hidden])', { timeout }).catch(async (e) => { throw new Error('no result shown: "' + await page.textContent('#r-status') + '" ' + e.message.split('\n')[0]); });
const tap = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);

for (const [size, opts, touch] of SIZES) {
  const T = size; seen.length = 0;
  const ctx = await browser.newContext(opts); // the tab is on by default (owner decision 9b: bring your own image model and key)
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(T + ': ' + e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (![new URL(url).origin, new URL(mockBase).origin].includes(u.origin) && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af.S.result && window.__af.S.result.bodies.length > 0, null, { timeout: 60000 });
  const W = opts.viewport.width, H = opts.viewport.height;

  // the tab: fourth, named, icon only on a phone
  assert.deepEqual(await page.$$eval('#ptabs [role=tab]', (b) => b.map((x) => x.getAttribute('aria-label'))), ['Model', 'Loops', 'Analysis', 'Render', 'Reports'], T + ': Render is the fourth tab, next to Analysis'); // five pages on purpose: REPORTS (of-b) and RENDER (of-a); final order decided by the orchestrator: Render next to Analysis
  assert.equal(await page.$eval('#pt-render .pt-l', (e) => getComputedStyle(e).display === 'none'), W < 600, T + ': the word shows on a wide window, the icon alone on a phone');
  await page.click('#pt-render'); await page.waitForFunction(() => document.body.dataset.page === 'render' && window.__af.render.frame());
  await page.waitForTimeout(400);
  const lay = await page.evaluate(() => { const l = document.querySelector('#left').getBoundingClientRect(), f = document.querySelector('#rframe').getBoundingClientRect(), b = document.querySelector('#botstrip').getBoundingClientRect(); return { l: l.toJSON(), f: f.toJSON(), bar: b.top, bottomShown: getComputedStyle(document.querySelector('#bottom')).display, insp: getComputedStyle(document.querySelector('#inspsec')).display }; });
  assert.equal(lay.bottomShown, 'none', T + ': the design prompt steps aside'); assert.equal(lay.insp, 'none', T + ': the Inspector steps aside');
  if (!touch) assert.ok(lay.l.right <= W * 0.25 + 0.5 && lay.f.left >= lay.l.right, T + ': the panel stays left of 25 % and the guide right of it ' + JSON.stringify(lay));
  else { assert.ok(lay.l.top >= H * 0.55 - 1 && lay.l.bottom <= lay.bar + 0.5, T + ': the sheet is the lower part, above the bar ' + JSON.stringify(lay.l)); assert.ok(lay.f.bottom <= lay.l.top + 0.5 && lay.f.top >= 0, T + ': the guide is above the sheet'); }
  // the middle of the free view (inside the guide) is the canvas, nothing else catches a tap
  const mid = await page.evaluate(() => { const f = document.querySelector('#rframe').getBoundingClientRect(), out = []; for (let i = 1; i < 4; i++) for (let j = 1; j < 4; j++) { const e = document.elementFromPoint(f.left + f.width * i / 4, f.top + f.height * j / 4); out.push(e && e.tagName); } return out; });
  assert.ok(mid.every((t) => t === 'CANVAS'), T + ': only the model inside the guide ' + mid);
  if (touch) { const small = await page.evaluate(() => [...document.querySelectorAll('#p-render button,#p-render select,#p-render input')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.textContent.trim() || e.getAttribute('aria-label'), r.width, r.height]; }).filter(([n, w, hh]) => hh < 43.5 && !/^i$/.test(n))); assert.deepEqual(small, [], T + ': 44 px targets in the sheet'); }
  await shot(page, size + '-render');
  if (touch) { // Q11: posing on a phone, the sheet is a peek bar (prompt, Generate, expand): the central 5 x 5 region is the model; expand shows the controls; a tap on the model stays on Render
    const peek = await page.evaluate(() => { const l = document.querySelector('#left').getBoundingClientRect(), out = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const e = document.elementFromPoint(innerWidth * (0.25 + 0.125 * i), innerHeight * (0.25 + 0.125 * j)); out.push(e && e.tagName); }
      const vis = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      return { top: l.top, hits: out, ask: vis('#r-ask-peek'), gen: vis('#r-gen-peek'), exp: vis('#r-expand'), looks: vis('#r-looks'), on: window.__af.render.peek() }; });
    assert.equal(peek.on, true, T + ': the Render page opens on the peek bar');
    assert.ok(peek.hits.every((t) => t === 'CANVAS'), T + ': the central 5 x 5 region is the model while posing ' + peek.hits + ' sheet top ' + peek.top);
    for (const k of ['ask', 'gen', 'exp']) assert.ok(peek[k] && peek[k][1] >= 43.5, `${T}: the peek bar shows the ${k} control at 44 px ${JSON.stringify(peek[k])}`);
    assert.equal(peek.looks, null, T + ': the rest of the controls are folded away');
    const fr0 = await page.evaluate(() => { const f = document.querySelector('#rframe').getBoundingClientRect(); return [f.left + f.width / 2, f.top + f.height / 2]; });
    await page.touchscreen.tap(fr0[0], fr0[1]); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.body.dataset.page), 'render', T + ': a single tap on the model stays on the Render tab');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#inspsec')).display), 'none', T + ': and opens no Inspector');
    await page.tap('#r-expand'); await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#r-looks'), true, T + ': expand shows the controls'); assert.equal(await page.isVisible('#r-fold'), true, T + ': and a button to fold them back');
    await page.tap('#r-fold'); await page.waitForTimeout(200); assert.equal(await page.evaluate(() => window.__af.render.peek()), true, T + ': fold gives the peek bar back');
    await page.tap('#r-expand'); await page.waitForTimeout(300);
    const box = await page.locator('#p-render [data-view=front]').boundingBox(); assert.ok(box && box.height >= 43.5, T + ': the expanded controls keep 44 px targets');
  }

  // pose and a look
  await tap(page, '#p-render [data-view=front]'); await page.waitForTimeout(150);
  if (!touch) { const f = lay.f; await page.mouse.move(f.left + f.width / 2, f.top + f.height / 2); await page.mouse.down(); await page.mouse.move(f.left + f.width / 2 + 60, f.top + f.height / 2 - 30, { steps: 6 }); await page.mouse.up(); }
  await page.waitForTimeout(300);
  const body0 = await page.evaluate(() => window.__af.S.result.bodies[0].name);
  await page.selectOption(`#p-render select[aria-label="Finish of ${body0}"]`, 'metal');
  await page.$eval(`#p-render input[aria-label="Colour of ${body0}"]`, (e) => { e.value = '#c83030'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.deepEqual(await page.evaluate((n) => window.__af.render.state().looks[n], body0), { color: '#c83030', finish: 'metal' }, T + ': the look is kept');

  // no image model: it says so, nothing is sent
  await tap(page, '#r-gen'); await page.waitForFunction(() => /Set an image model/.test(document.querySelector('#r-status').textContent));
  assert.equal(seen.length, 0);

  // set the image model in Settings
  await page.evaluate(() => document.querySelector('#gear').click()); await page.waitForSelector('#settings[open]');
  assert.equal(await page.isVisible('#s-img-box'), false, T + ': no fields while no image model is chosen');
  await page.selectOption('#s-img-provider', 'openai'); assert.equal(await page.isVisible('#s-img-box'), true);
  assert.match(await page.textContent('#s-img-note'), /OpenAI/);
  await page.fill('#s-img-base', mockBase); await page.fill('#s-img-key', 'test-img-key');
  await page.evaluate(() => document.querySelector('#sclose').click()); await page.waitForFunction(() => !document.querySelector('#settings').open);
  assert.match(await page.textContent('#r-prov'), /OpenAI Images/, T + ': the tab names the image model');

  // the first send asks first and names the provider; Cancel sends nothing
  await tap(page, '#r-gen'); await page.waitForSelector('#r-notice[open]');
  assert.match(await page.textContent('#r-notice'), /goes to OpenAI Images/, T + ': the notice names the provider');
  await tap(page, '#r-notice-no'); await page.waitForFunction(() => /Not sent/.test(document.querySelector('#r-status').textContent)); assert.equal(seen.length, 0, T + ': declined, nothing sent');
  // Faithful
  await tap(page, '#r-gen'); await page.waitForSelector('#r-notice[open]'); await tap(page, '#r-notice-ok');
  await waitView(page);
  assert.equal(await page.textContent('#rv-cap'), 'AI visualization, not to scale or spec', T + ': the fixed caption');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'render');
  const f1 = seen.at(-1); assert.equal(f1.url, '/v1/images/edits'); assert.equal(f1.auth, 'Bearer test-img-key'); assert.ok(f1.names.includes('mask') && f1.names.filter((n) => n === 'image[]').length === 1, T + ': Faithful sends the render and the mask ' + f1.names);
  const px = await page.evaluate(async () => {
    const R = window.__af.render, last = R.test.last, it = (await R.test.gallery().list()).find((x) => x.id === last.id);
    const read = async (blob) => { const bm = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const x = c.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height).data; };
    const out = await read(it.image), plain = await read(it.plain); let inside = 0, diff = 0, magenta = 0;
    for (let i = 0; i < last.alpha.length; i++) { const k = i * 4; if (last.alpha[i] === 255) { inside++; if (out[k] !== plain[k] || out[k + 1] !== plain[k + 1] || out[k + 2] !== plain[k + 2]) diff++; } else if (last.alpha[i] === 0 && out[k] === 255 && out[k + 1] === 0 && out[k + 2] === 255) magenta++; }
    const shown = document.querySelector('#rv-img'); return { inside, diff, magenta, n: last.alpha.length, w: it.w, h: it.h, shownOk: shown.complete && shown.naturalWidth === it.w };
  });
  assert.ok(px.inside > 500, T + ': the object is in the picture ' + JSON.stringify(px)); assert.equal(px.diff, 0, T + ': every object pixel is Forge’s render'); assert.ok(px.magenta > (px.n - px.inside) * 0.5, T + ': the scene came from the model ' + JSON.stringify(px)); assert.ok(px.shownOk, T + ': the composite is shown');
  // the viewer may cover the middle only here: leaving the page closes it
  await tap(page, '#rv-sbs'); assert.equal(await page.isVisible('#rv-plain'), true, T + ': side by side shows the plain render');
  await shot(page, size + '-faithful');
  await tap(page, '#pt-design'); await page.waitForTimeout(200);
  assert.equal(await page.isVisible('#rview'), false, T + ': the result viewer closes off this page'); assert.equal(await page.isVisible('#rframe'), false, T + ': and so does the guide');
  await tap(page, '#pt-render'); await page.waitForFunction(() => document.body.dataset.page === 'render');
  if (touch) { assert.equal(await page.evaluate(() => window.__af.render.peek()), true, T + ': back on the page, the phone is posing again'); await page.tap('#r-expand'); await page.waitForTimeout(300); }

  // Creative: the maps go, no mask, no second notice; the mocked picture is the result
  await page.click('#p-render [aria-label="Mode"] button[data-v=creative]');
  assert.equal(await page.isVisible('#r-drift'), true, T + ': Creative says the shape may drift');
  await tap(page, '#r-gen'); await waitView(page); assert.equal(await page.$('#r-notice'), null, T + ': asked once per provider');
  const c1 = seen.at(-1); assert.ok(!c1.names.includes('mask') && c1.names.filter((n) => n === 'image[]').length === 3, T + ': render, depth and edges ' + c1.names);
  assert.ok(await page.evaluate(() => { const o = window.__af.render.test.last.out; return o[0] === 255 && o[1] === 0 && o[2] === 255 && window.__af.render.test.last.mode === 'creative'; }), T + ': the mocked picture is shown');
  await tap(page, '#rv-close');

  // Cancel
  await page.fill('#r-final', 'SLOW scene');
  await tap(page, '#r-gen'); await page.waitForSelector('#r-prog:not([hidden])'); await page.waitForFunction(() => /Sending/.test(document.querySelector('#r-prog-t').textContent), null, { timeout: 30000 });
  await tap(page, '#r-cancel'); await page.waitForFunction(() => document.querySelector('#r-status').textContent === 'Cancelled.');
  assert.equal(await page.isVisible('#r-prog'), false); assert.equal(await page.isVisible('#rview'), false, T + ': nothing shown for a cancelled call');

  // the gallery survives a reload (this browser only)
  const n0 = await page.$$eval('#r-gal button', (b) => b.length); assert.equal(n0, 2, T + ': two results in the gallery');
  await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.waitForFunction(() => document.body.dataset.page === 'render', null, { timeout: 10000 }); // the tab is remembered too
  await page.waitForFunction(() => document.querySelectorAll('#r-gal button').length === 2, null, { timeout: 10000 });
  assert.ok(!JSON.stringify(await page.evaluate(() => window.__af.S.project)).includes('data:image'), T + ': no picture in the project');
  await tap(page, '#r-gal button'); await waitView(page); assert.equal(await page.textContent('#rv-cap'), 'AI visualization, not to scale or spec'); await tap(page, '#rv-close');

  // the key was kept for the visit only (Remember is off): after the reload the provider is remembered, the key is not
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('af.imgcfg')).key), '', T + ': no key stored');
  await tap(page, '#r-gen'); await page.waitForFunction(() => /Set an image model/.test(document.querySelector('#r-status').textContent));
  await page.evaluate(() => document.querySelector('#gear').click()); await page.waitForSelector('#settings[open]');
  assert.equal(await page.inputValue('#s-img-provider'), 'openai'); await page.fill('#s-img-key', 'test-img-key');
  await page.evaluate(() => document.querySelector('#sclose').click()); await page.waitForFunction(() => !document.querySelector('#settings').open);
  // offline: generating needs a connection, Render still works
  await ctx.setOffline(true); await page.waitForTimeout(100);
  await tap(page, '#r-gen'); await page.waitForFunction(() => /needs a connection/.test(document.querySelector('#r-status').textContent), null, { timeout: 5000 }).catch(async () => { throw new Error('offline: "' + await page.textContent('#r-status') + '" ' + await page.evaluate(() => navigator.onLine + ' ' + document.body.dataset.page)); });
  await tap(page, '#r-render'); await waitView(page); assert.equal(await page.textContent('#rv-cap'), 'Forge render', T + ': a plain render is not called AI');
  await tap(page, '#rv-close'); await ctx.setOffline(false);
  await ctx.close();
}
// ON by default, bring your own key (owner decision 9b): a fresh page has the tab and the Settings image section, offers no Alloy image service,
// and makes no image request by itself; a provider picked with no key sends nothing when Generate is pressed
for (const [size, opts] of SIZES) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(); const reqs = [];
  page.on('pageerror', (e) => errors.push('byok ' + size + ': ' + e.message)); page.on('request', (r) => reqs.push(r.url()));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af.S.result, null, { timeout: 60000 });
  const st = await page.evaluate(() => ({ tabs: [...document.querySelectorAll('#ptabs [role=tab]')].map((t) => t.dataset.page), opts: [...document.querySelectorAll('#s-img-provider option')].map((o) => o.value), tip: document.querySelector('#s-img-provider').closest('label').querySelector('.i').title }));
  assert.deepEqual(st.tabs, ['design', 'loops', 'analysis', 'render', 'reports'], size + ': five page tabs by default');
  assert.ok(!st.opts.includes('alloy') && st.opts[0] === 'none', size + ': no Alloy image service, None first ' + st.opts); assert.match(st.tip, /your own image model and key/i, size + ': the i tip says bring your own');
  await page.evaluate(() => document.querySelector('#gear').click()); await page.waitForSelector('#settings[open]');
  await page.selectOption('#s-img-provider', 'openai'); await page.fill('#s-img-key', '');
  await page.evaluate(() => document.querySelector('#sclose').click()); await page.waitForFunction(() => !document.querySelector('#settings').open);
  await page.click('#pt-render'); await page.waitForFunction(() => document.body.dataset.page === 'render');
  await tap(page, '#r-gen'); await page.waitForFunction(() => /Set an image model/.test(document.querySelector('#r-status').textContent));
  assert.ok(!reqs.some((u) => /\/api\/image|images\/edits|generativelanguage|fal\.run|replicate|:8188/.test(u)), size + ': no image request without a key'); await ctx.close();
}
assert.deepEqual(nets, [], 'no request to any other host');
assert.deepEqual(errors, [], 'no page errors');
await browser.close(); srv.close(); mock.close();
console.log('test_ui_render: ok');
