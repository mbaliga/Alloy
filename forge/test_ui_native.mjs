// The app shell, in Chromium with a fake Capacitor runtime (no device here): safe areas arrive as the CSS variables Capacitor's
// SystemBars plugin injects on Android (--safe-area-inset-*) and as env() on iOS (Chromium cannot emulate env(), so for the iPhone the
// same variables stand in); the page-tab bar must clear the home indicator / gesture bar; the service worker is NOT registered in a
// shell and the offline popover says so; the Android back button closes a sheet, then the tab, then minimises.
// SHOTS=dir saves screenshots.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process'; import assert from 'node:assert/strict';
let chromium; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_native: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const AND = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const DEV = [['iphone15pro', 'ios', 393, 852, 3, IOS, [59, 0, 34, 0]], ['pixel7-gesture-nav', 'android', 412, 915, 2.6, AND, [24, 0, 24, 0]]];
for (const [name, plat, W, H, dpr, ua, [t, r, b, l]] of DEV) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr, userAgent: ua, hasTouch: true, isMobile: true });
  await ctx.addInitScript(([plat, t, r, b, l]) => {
    window.__calls = []; window.__backCb = null;
    const plugins = { App: { addListener: (e, fn) => { if (e === 'backButton') window.__backCb = fn; return 1; }, minimizeApp: () => window.__calls.push('minimize') },
      StatusBar: { setStyle: (o) => window.__calls.push('style:' + o.style) }, SplashScreen: { hide: () => window.__calls.push('hide') } };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => plat, registerPlugin: (n) => plugins[n] || {} };
    const set = () => { const s = document.documentElement.style; s.setProperty('--safe-area-inset-top', t + 'px'); s.setProperty('--safe-area-inset-right', r + 'px'); s.setProperty('--safe-area-inset-bottom', b + 'px'); s.setProperty('--safe-area-inset-left', l + 'px'); };
    document.addEventListener("DOMContentLoaded", set); if (document.documentElement) set();
  }, [plat, t, r, b, l]);
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(url); await page.waitForSelector('body.ready', { timeout: 60000 });
  const T = name;
  assert.ok(await page.evaluate(() => document.body.classList.contains('native')), `${T}: the page knows it is in a shell`);
  const g = await page.evaluate(() => { const bar = document.querySelector('#ptabs').getBoundingClientRect(), cs = getComputedStyle(document.documentElement), hd = document.querySelector('header,#top,.top'); return { barB: bar.bottom, barT: bar.top, barH: bar.height, vh: innerHeight, sab: getComputedStyle(document.body).getPropertyValue('--sab'), padB: getComputedStyle(document.querySelector('#ptabs')).paddingBottom, sat: cs.getPropertyValue('--sat'), reg: navigator.serviceWorker && navigator.serviceWorker.controller ? 1 : 0 }; });
  assert.ok(g.barB <= g.vh + 0.5 && g.barH >= 50 + b - 6, `${T}: the tab bar (h ${g.barH}) is padded by the bottom inset ${b}px (${JSON.stringify(g)})`);
  // the last tappable row inside the bar must sit above the inset
  const btn = await page.evaluate(() => { const r = document.querySelector('#pt-design').getBoundingClientRect(); return { b: r.bottom }; });
  assert.ok(btn.b <= H - b + 0.5, `${T}: the Design tab button (${btn.b}) is above the home indicator / gesture bar (${H - b})`);
  assert.equal(g.reg, 0, `${T}: no service worker controls the page inside a shell`);
  const regs = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length); assert.equal(regs, 0, `${T}: nothing registered`);
  await page.waitForFunction(() => window.__af.offline.state.phase !== 'checking', null, { timeout: 20000 }).catch(() => {});
  assert.equal(await page.evaluate(() => window.__af.offline.state.phase), 'native', `${T}: the offline state is 'native' (no service worker, no cache)`);
  assert.match(await page.evaluate(() => document.querySelector('#s-offline').textContent), /built into this app/i, `${T}: the Settings row says the app carries everything`);
  if (shots) await page.screenshot({ path: path.join(shots, name + '-tabs.png') });
  if (plat === 'android') {
    assert.ok(await page.evaluate(() => !!window.__backCb), `${T}: back handler registered`);
    await page.tap('#pt-design'); await page.waitForSelector('#left.show', { timeout: 3000 });
    await page.evaluate(() => window.__backCb()); await page.waitForFunction(() => !document.querySelector('#left.show'), null, { timeout: 3000 });
    await page.tap('#t-an'); await page.waitForFunction(() => document.body.dataset.page === 'analysis', null, { timeout: 3000 });
    for (let i = 0; i < 3 && (await page.evaluate(() => document.body.dataset.page)) !== 'design'; i++) await page.evaluate(() => window.__backCb());
    assert.equal(await page.evaluate(() => document.body.dataset.page), 'design', `${T}: back leaves the Analysis tab for Design`);
    await page.evaluate(() => { document.querySelectorAll('#left.show').forEach((e) => e.classList.remove('show')); window.__calls.length = 0; window.__backCb(); });
    assert.ok((await page.evaluate(() => window.__calls)).includes('minimize'), `${T}: back with nothing open minimises the app`);
    if (shots) await page.screenshot({ path: path.join(shots, name + '-back.png') });
  }
  assert.deepEqual(errs, [], `${T}: no page errors`);
  console.log('ok', name, JSON.stringify(g)); await ctx.close();
}
await browser.close(); srv.close(); console.log('test_ui_native: pass');
