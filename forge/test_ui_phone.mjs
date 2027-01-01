// Phone pass (Playwright): iPhone first, then Android; portrait and landscape; small and large. Needs a browser:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_phone.mjs
// Skips without Playwright. This is Chromium with each phone's screen size, pixel ratio and touch; it is NOT WebKit, so iOS Safari's own
// quirks (the keyboard, the rubber band, Dynamic Island insets) are checked through the CSS variables the app reads, not on a device.
// Checks per device: no sideways scroll; the header, the view rail, the tool bar, the prompt and the tab bar never overlap and stay on
// screen; fields are 16 px (below that iOS Safari zooms on focus); touch targets; the "more" panel and the section flyout stay on screen;
// safe-area insets are honoured (notch, home indicator, landscape side insets); the keyboard lifts the prompt and hides the tab bar.
// SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_phone: Playwright is not available.'); process.exit(0); }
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
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
// [name, width, height, pixel ratio, user agent, safe-area insets t/r/b/l as the device would report them]
const DEVICES = [
  ['iPhone 15 Pro', 393, 852, 3, IOS, [59, 0, 34, 0]], ['iPhone 15 Pro landscape', 852, 393, 3, IOS, [0, 59, 21, 59]],
  ['iPhone SE', 375, 667, 2, IOS, [20, 0, 0, 0]], ['iPhone 15 Pro Max landscape', 932, 430, 3, IOS, [0, 59, 21, 59]],
  ['Pixel 7', 412, 915, 2.6, ANDROID, [24, 0, 0, 0]], ['Android small 360x640', 360, 640, 2, ANDROID, [24, 0, 0, 0]], ['Pixel 7 landscape', 915, 412, 2.6, ANDROID, [0, 0, 0, 0]],
];
const errors = [];
const rect = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const overlap = (a, b) => a && b && a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;

for (const [name, W, H, dpr, ua, inset] of DEVICES) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, userAgent: ua });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  // the device's safe areas (Chromium has no notch): the app reads them from custom properties, so set those
  await page.evaluate(([t, r, b, l]) => { const s = document.documentElement.style; s.setProperty('--sat', t + 'px'); s.setProperty('--sar', r + 'px'); s.setProperty('--sab', b + 'px'); s.setProperty('--sal', l + 'px'); window.dispatchEvent(new Event('resize')); }, inset);
  // The insets move the header and tabs, whose measured edges position the rest of the layout.
  await page.waitForFunction(() => {
    const style = document.documentElement.style;
    const header = document.querySelector('header').getBoundingClientRect();
    const tabs = document.querySelector('#botstrip').getBoundingClientRect();
    const bottom = document.querySelector('#bottom').getBoundingClientRect();
    const tabsHeight = tabs.top > innerHeight / 2 ? innerHeight - tabs.top : 0;
    return style.getPropertyValue('--hdr-b') === `${Math.round(header.bottom)}px`
      && style.getPropertyValue('--tabs-h') === `${Math.round(tabsHeight)}px`
      && style.getPropertyValue('--bot-top') === `${Math.round(bottom.top)}px`;
  });
  const T = `${name} (${W}x${H})`;
  const wide = W >= 900;
  // the product name and the project name are both shown, and are two different things
  {
    const L = await rect(page, '.logo'), B = await rect(page, '.brand'), N = await rect(page, '#pname');
    assert.ok(B && N && L, T + ': the logo, FORGE and the project name are all visible');
    assert.equal((await page.textContent('.brand')).trim(), 'FORGE', T + ': the product name');
    assert.ok(N.w >= 56, T + ': the project name field has room (' + N.w + ' px)');
    assert.ok(L.r <= B.l + 1, T + ': the logo does not run into the text');
    if (W < 900) { // the mark and FORGE on a small line, the name on a line of its own under them; the field is 44 px to tap, so its top padding lies over that small line
      const pad = await page.$eval('#pname', (e) => parseFloat(getComputedStyle(e).paddingTop));
      assert.ok(B.b <= N.t + pad + 1 && L.b <= N.t + pad + 1, `${T}: the mark and FORGE sit above the project name ${JSON.stringify({ L, B, N, pad })}`); assert.ok(Math.abs(L.l - N.l) <= 4, T + ': and start where it starts'); assert.ok(N.h >= 43.5, T + ': the name is 44 px to tap');
    }
    else assert.ok(B.r <= N.l && L.r <= N.l + 1, T + ': FORGE comes before the project name');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.body.scrollHeight <= innerHeight + 1), true, T + ': no scrolling of the page itself');
  const R = { header: await rect(page, 'header'), rail: await rect(page, '#rail'), dock: await rect(page, '#dock'), prompt: await rect(page, '#promptbar'), tabs: await rect(page, '#botstrip'), bottom: await rect(page, '#bottom') };
  for (const [k, r] of Object.entries(R)) if (r) assert.ok(r.l >= -0.5 && r.r <= W + 0.5 && r.t >= -0.5 && r.b <= H + 0.5, `${T}: ${k} is on screen ${JSON.stringify(r)}`);
  for (const [a, b] of [['header', 'rail'], ['header', 'dock'], ['rail', 'dock'], ['rail', 'prompt'], ['dock', 'prompt'], ['dock', 'tabs'], ['prompt', 'tabs'], ['rail', 'tabs'], ['header', 'tabs']]) assert.ok(!overlap(R[a], R[b]), `${T}: ${a} and ${b} overlap ${JSON.stringify([R[a], R[b]])}`);
  // safe areas: below the notch, above the home indicator, inside the side insets
  assert.ok(R.header.t >= inset[0] + 4, `${T}: the header sits below the status bar / notch (${R.header.t} >= ${inset[0]})`);
  assert.ok(R.header.l >= inset[3] + 4 && R.header.r <= W - inset[1] - 4, `${T}: the header stays inside the side insets`);
  assert.ok(R.rail.r <= W - inset[1] - 2, `${T}: the rail stays inside the right inset`);
  const lowest = Math.max(...[R.dock, R.prompt, R.tabs].filter(Boolean).map((r) => r.b));
  assert.ok(lowest <= H - inset[2] + 0.5 || R.tabs, `${T}: nothing under the home indicator (${lowest} <= ${H - inset[2]})`);
  // design moved on purpose: the bar is a floating glass bar inset by --edge, so instead of growing by the home-indicator inset it sits above it
  if (R.tabs && R.tabs.t > H / 2) assert.ok(R.tabs.h >= 44 && R.tabs.b <= H - inset[2] + 0.5, `${T}: the bar is 44 px+ tall and sits above the home indicator (${R.tabs.b} <= ${H - inset[2]})`);
  // design moved on purpose (AutoCAD chrome): on a phone the status bar is one "..." item at the right of the tab row and opens as a sheet
  const compact = W < 900;
  if (compact) {
    assert.ok(await page.isVisible('#sb-more'), T + ': the status bar has a "..." item');
    assert.equal(await page.isVisible('#ortho'), false, T + ': the controls wait behind it');
    // design moved on purpose: the bottom stack is one column from edge to edge on every screen (test_ui_align), so the right column sits above it, landscape included
    assert.ok(R.rail.b <= R.bottom.t + 1, `${T}: the navigation bar ends above the bottom bar (${R.rail.b} <= ${R.bottom.t})`);
    await page.tap('#sb-more'); await page.waitForSelector('#sbitems.open');
    const x = await rect(page, '#sbitems'); assert.ok(x && x.l >= 0 && x.r <= W && x.t >= 0 && x.b <= H, `${T}: the sheet is on screen ${JSON.stringify(x)}`);
    for (const id of ['ortho', 'kchip', 'theme', 'gear', 'sb-units']) {
      assert.ok(await page.isVisible('#' + id), T + ': ' + id);
      // really tappable: the topmost element at its centre is the button (not the canvas, not something over it)
      const top = await page.evaluate((id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === e || e.contains(hit)); }, id);
      assert.ok(top, T + ': ' + id + ' is the topmost element at its centre');
    }
    // the section flyout stays above its button and on screen
    await page.tap('#sec-btn'); await page.waitForSelector('#secctl:not([hidden])'); await page.waitForTimeout(150);
    const sc = await rect(page, '#secctl'), sb = await rect(page, '#sec-btn');
    assert.ok(sc && sc.l >= 0 && sc.r <= W && sc.b <= sb.t + 1 && sc.t >= 0, `${T}: the section controls fly out above the button, on screen ${JSON.stringify(sc)}`);
    for (const sel of ['#secctl [data-axis=x]', '#secctl [data-axis=z]', '#sec-pos']) { const ok = await page.evaluate((sel) => { const e = document.querySelector(sel), r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === e || e.contains(hit)); }, sel); assert.ok(ok, `${T}: ${sel} is tappable`); }
    await page.tap('#sec-btn'); await page.tap('#sb-more'); await page.waitForFunction(() => !document.querySelector('#sbitems.open'));
  }
  // touch targets: the tab bar, the tool bar, the rail's own buttons
  const small = await page.evaluate(() => [...document.querySelectorAll('#dock .ib, #dock .btn-add, #ptabs button, #rail .itog, #rail .rbtn:not(.rsm), #undo, #redo, #gear, #hmore, #spark, #send')].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, w: r.width, h: r.height }; }).filter((x) => x.w && x.h && (x.w < 36 || x.h < 36)));
  assert.deepEqual(small, [], T + ': touch targets are at least 36 px');
  // fields are 16 px on a phone (iOS Safari zooms the page below that)
  if (W < 900) {
    const tiny = await page.evaluate(() => [...document.querySelectorAll('input:not([type=range]):not([type=color]):not([type=checkbox]),select,textarea')].filter((e) => e.offsetParent !== null).map((e) => ({ id: e.id || e.className, f: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.f < 16));
    assert.deepEqual(tiny, [], T + ': fields are at least 16 px');
    await openPane(page, 'params'); await page.waitForSelector('#left.show');
    const tiny2 = await page.evaluate(() => [...document.querySelectorAll('#left input,#left select')].filter((e) => e.offsetParent !== null).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((f) => f < 16));
    assert.deepEqual(tiny2, [], T + ': fields in the sheet are 16 px');
    const sh = await rect(page, '#left'), pr = await rect(page, '#promptbar');
    assert.ok(sh.l >= -0.5 && sh.r <= W + 0.5 && sh.b <= H + 0.5 && sh.t >= inset[0], `${T}: the panel sheet is on screen ${JSON.stringify(sh)}`);
    assert.ok(sh.b <= (R.tabs ? R.tabs.t : H) + 1, T + ': the sheet stops at the tab bar'); // the page tab bar is at the bottom on every phone orientation now
    if (shots) await page.screenshot({ path: path.join(shots, `phone-${name.replace(/\W+/g, '_')}-sheet.png`) });
    await page.tap('#pt-design'); // the selected Design tab closes its panels
    // the keyboard: the prompt rises above it and the tab bar gives way
    await page.evaluate(() => window.__af.viewport.setKeyboard(290));
    await page.waitForFunction(() => document.body.classList.contains('kbd'));
    const kb = await rect(page, '#bottom'), kt = await rect(page, '#ptabs');
    assert.ok(kb.b <= H - 290 + 0.5, `${T}: the prompt sits above a 290 px keyboard (${kb.b} <= ${H - 290})`); assert.equal(kt, null, T + ': the tab bar hides while typing');
    await page.evaluate(() => window.__af.viewport.setKeyboard(null));
  }
  if (shots) await page.screenshot({ path: path.join(shots, `phone-${name.replace(/\W+/g, '_')}.png`) });
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
console.log('ok test_ui_phone: ' + DEVICES.map((d) => d[0]).join(', '));
