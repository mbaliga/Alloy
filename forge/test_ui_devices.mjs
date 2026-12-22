// Forge as an app on iPhone, iPad and Android, in the engines those devices use (Playwright): WebKit for iPhone and iPad, Chromium for Android.
// A desktop build of the engine with the device's screen, touch and name: it is NOT the device. The share sheet, Home Screen storage, memory
// limits and the real keyboard can only be seen on one (docs/APPS.md, "Try it on real devices").
//   PLAYWRIGHT=<path>/playwright/index.mjs node test_ui_devices.mjs         DEVICES=webkit|chromium picks one engine; DEVICES_NO_BUILD=1 skips the build
// Per device: opens and builds the example; nothing scrolls sideways; fields are 16 px (below that iOS zooms in); a tap picks, two fingers do not;
// a project with a large board survives a reload whole; the Settings rows say where it is kept; installing: steps on Apple devices, the browser's
// own prompt on Android; as an installed iPhone app a file goes to the share sheet, also when the export outlived the tap; a project that
// closes Forge twice is set aside; Back closes a sheet. SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let pw;
try { pw = await import(process.env.PLAYWRIGHT || 'playwright'); pw = pw.default || pw; } catch (_) { console.log('SKIP test_ui_devices: Playwright is not available.'); process.exit(0); }
if (!process.env.DEVICES_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), only = process.env.DEVICES || '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url.split('?')[0].replace(/^\/$/, '/index.html'));
  if (!f.startsWith(dist) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const DEVICES = [
  ['webkit', 'iPhone 17', 'iPhone 17'], ['webkit', 'iPhone 17 landscape', 'iPhone 17 landscape'], ['webkit', 'iPhone SE', 'iPhone SE (3rd gen)'],
  ['webkit', 'iPad Pro 11', 'iPad Pro 11'], ['webkit', 'iPad Pro 11 landscape', 'iPad Pro 11 landscape'], ['webkit', 'iPad Mini', 'iPad Mini'],
  ['chromium', 'Pixel 9', 'Pixel 9'], ['chromium', 'Galaxy Tab S9', 'Galaxy Tab S9'],
].filter(([e]) => !only || e === only);
const args = { chromium: { executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, webkit: {} };
const browsers = {}, errors = [], failed = [];
let ran = 0;
const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready') && window.__af.S.result, null, { timeout: 90000 });
const settings = async (page) => { await page.evaluate(() => { const d = document.querySelector('#settings'); if (!d.open) document.querySelector('#gear').click(); }); await page.waitForSelector('#settings[open]'); };

/** One part of a device's run. A failure is noted with a picture and the run goes on, so one run shows everything that is wrong; it still fails at the end. */
async function part(name, opened, run) {
  const { ctx, page } = await opened; page.setDefaultTimeout(30000);
  try { await run(page); }
  catch (e) { failed.push(name); console.log(`  FAIL ${name}: ${e.stack || e.message}`); if (shots) await page.screenshot({ path: path.join(shots, 'FAIL-' + name.replace(/\W+/g, '-') + '.png') }).catch(() => {}); }
  await ctx.close();
}
/** One device: a fresh profile. app: as if opened from its own icon. */
async function open(engine, preset, { app = false } = {}) {
  browsers[engine] = browsers[engine] || await pw[engine].launch(args[engine]);
  const known = pw.devices[preset]; assert.ok(known, 'Playwright knows ' + preset);
  const { defaultBrowserType, ...device } = known, ctx = await browsers[engine].newContext(device);
  if (app) await ctx.addInitScript(() => { // what the page sees when it was opened from the Home Screen
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    window.__shared = []; window.__denyShare = 0;
    navigator.canShare = (d) => !!(d && d.files); navigator.share = async (d) => { if (window.__denyShare-- > 0) throw new DOMException('no tap', 'NotAllowedError'); window.__shared.push([d.files[0].name, d.files[0].size]); };
  });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${preset}: ${e.message}`));
  return { ctx, page };
}

for (const [engine, name, preset] of DEVICES) {
  const apple = engine === 'webkit', T = name + ': ', phone = /iPhone|Pixel/.test(name);
  await part(name + ' in the browser', open(engine, preset), async (page) => {
    await page.goto(url + '?start=pizero'); await ready(page);
    const layout = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]):not([type=range]):not([type=color]),select,textarea')].filter((e) => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.className || e.outerHTML.slice(0, 60)) }));
    assert.ok(layout.over <= 0, T + 'nothing scrolls sideways: ' + layout.over); if (apple) assert.deepEqual(layout.small, [], T + 'fields are 16 px or more, or iOS zooms in');
    if (shots) await page.screenshot({ path: path.join(shots, name.replace(/\W+/g, '-') + '-1.png') });
    // the example has a 3D view that draws
    assert.ok(await page.evaluate(() => { const c = document.querySelector('#vp canvas'); return c && c.width > 100 && !!window.__af.view.asmBox(); }), T + 'the example board is in the view');
    // a tap picks a part; a second finger makes it no tap
    const box = await page.evaluate(() => { const r = document.querySelector('#vp canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.42 }; });
    const spread = await page.evaluate(({ x, y }) => { const c = document.querySelector('#vp canvas'), ev = (t, id, dx, primary) => c.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', isPrimary: primary, clientX: x + dx, clientY: y, bubbles: true, cancelable: true })); c.setPointerCapture = c.releasePointerCapture = () => {}; /* made-up fingers cannot be captured */ try { ev('pointerdown', 71, 0, true); ev('pointerdown', 72, 60, false); ev('pointerup', 72, 60, false); ev('pointerup', 71, 0, true); } catch (e) { return String(e); } delete c.setPointerCapture; delete c.releasePointerCapture; return window.__af.S.asmSel ? 'picked' : 'nothing'; }, box);
    assert.equal(spread, 'nothing', T + 'two fingers never pick');
    // Settings says where the project is and how to install
    await settings(page); await page.waitForSelector('#s-work-line'); const work = await page.textContent('#s-work');
    if (apple) assert.match(work, /Saved in this browser only.*7 days without a visit/, T + work); else assert.match(work, /Saved on this device/, T + work);
    if (apple) {
      await page.evaluate(() => document.querySelector('#s-install').click()); await page.waitForSelector('dialog[open] ol.steps');
      const steps = await page.textContent('dialog[open]:has(ol.steps)'); assert.match(steps, /Tap Share/); assert.match(steps, /Add to Home Screen/); assert.match(steps, /The app starts empty\. Bring this project as a file\./, T + 'the installed app cannot see what Safari saved');
      if (shots) await page.screenshot({ path: path.join(shots, name.replace(/\W+/g, '-') + '-2-install.png') });
      await page.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
    } else { // Chrome's own prompt, stood in for: headless Chrome has none
      await page.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.__cancelled = !window.dispatchEvent(e); });
      assert.ok(await page.evaluate(() => window.__cancelled), T + "the browser's own banner is held back"); await page.evaluate(() => document.querySelector('#s-install').click()); await page.waitForFunction(() => window.__prompted);
      await page.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); assert.ok(await page.evaluate(() => document.querySelector('#s-app').hidden), T + 'installed: the offer goes');
      await page.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
    }
    // the picker takes any file on a phone or tablet
    assert.equal(await page.evaluate(() => { const i = document.querySelector('#file'); i.setAttribute('accept', '.stp'); i.addEventListener('click', (e) => e.preventDefault(), { once: true }); i.click(); return i.hasAttribute('accept'); }), false, T + 'no file is greyed out');
    // a project too big for localStorage comes back whole
    const size = await page.evaluate(async () => { const A = window.__af, p = structuredClone(A.S.project); p.name = 'Big board'; p.assets.blob = { kind: 'note', name: 'pad', pad: 'x'.repeat(6e6) }; A.S.project = p; document.dispatchEvent(new Event('x')); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await new Promise((r) => setTimeout(r, 1500)); return [localStorage.getItem('af.projectIn'), (localStorage.getItem('af.project') || '').length]; });
    assert.deepEqual(size, ['idb', 0], T + 'the large project is in IndexedDB'); await page.reload(); await ready(page);
    assert.deepEqual(await page.evaluate(() => { const p = window.__af.S.project; return [p.name, p.assets.blob && p.assets.blob.pad.length]; }), ['Big board', 6e6], T + 'and back after a reload, whole');
    // Forge closed twice while opening it: it is set aside, offered, and Forge opens
    await page.evaluate(() => { window.addEventListener('pagehide', (e) => { e.stopImmediatePropagation(); localStorage.setItem('af.starts', '2'); }, true); localStorage.setItem('af.starts', '2'); }); await page.reload(); await ready(page);
    await page.waitForSelector('dialog[open]:has([data-act=aside-open])', { timeout: 20000 }); assert.match(await page.textContent('dialog[open]:has([data-act=aside-open])'), /Forge closed twice while opening "Big board"/); assert.notEqual(await page.evaluate(() => window.__af.S.project.name), 'Big board');
    await page.evaluate(() => document.querySelector('[data-act=aside-open]').click()); await page.waitForFunction(() => window.__af.S.project.name === 'Big board', null, { timeout: 30000 });
    if (!apple && phone) { // Android Back: the open sheet closes first
      const has = await page.evaluate(() => typeof window.CloseWatcher === 'function'); if (has) { await page.evaluate(() => document.querySelector('#pt-design').click()); await page.waitForSelector('#left.show');
        // Esc stands in for Back: both ask the page to close what is open. Back sends no key, so Forge's Esc shortcuts (Deselect) must not see one.
        await page.evaluate(() => window.addEventListener('keydown', (e) => e.stopImmediatePropagation(), true)); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#left').classList.contains('show')); }
    }
  });
  if (apple) await part(name + ' from the Home Screen', open(engine, preset, { app: true }), async (page) => { // files go through the share sheet
    await page.goto(url + '?start=box'); await ready(page);
    await settings(page); assert.match(await page.textContent('#s-work'), /Saved in this app.*Deleting the app from the Home Screen deletes it too.*No file copy yet/, T + 'installed'); assert.ok(await page.evaluate(() => document.querySelector('#s-app').hidden));
    await page.evaluate(() => document.querySelector('#s-work [data-act=save-project]').click()); await page.waitForFunction(() => window.__shared.length === 1); assert.match((await page.evaluate(() => window.__shared[0]))[0], /\.alloy\.json$/); await page.waitForFunction(() => /File copy saved/.test(document.querySelector('#s-work').textContent));
    await page.evaluate(() => { document.querySelector('#settings').close(); window.__denyShare = 1; window.__af.doExport('stl'); }); await page.waitForSelector('dialog[open] [data-act=save-file]', { timeout: 60000 }); // the export outlived its tap: a button brings the sheet
    await page.evaluate(() => document.querySelector('[data-act=save-file]').click()); await page.waitForFunction(() => window.__shared.length === 2); assert.match((await page.evaluate(() => window.__shared[1]))[0], /\.stl$/);
    assert.equal(page.url().split('?')[0], url, T + 'the app never navigated away');
  });
  if (!failed.some((f) => f.startsWith(name + ' in') || f.startsWith(name + ' from'))) console.log('  ok ' + name + ' (' + engine + ')'); ran++;
}
for (const b of Object.values(browsers)) await b.close(); srv.close();
for (const e of new Set(errors)) console.log('  page error ' + e);
assert.deepEqual(failed, [], 'failed: ' + failed.join(', '));
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log(`ok test_ui_devices: ${ran} devices`);
