// A browser without 3D graphics: the saved project is handed over as a file instead of a page that does not open. And the panel tabs answer to the arrow keys, and a drop-down has its chevron.
// Build Forge before running. PLAYWRIGHT and CHROME can point to external browser tools.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serveDist } from './tools/demo-drive.mjs';

let chromium; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_nographics: Playwright is not available.'); process.exit(0); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const { srv, url } = serveDist(), errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }), page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af && window.__af.S.result && window.__af.S.result.bodies.length);
  const count = await page.evaluate(() => window.__af.S.project.features.length); assert.ok(count > 0);

  const layers = '#left .ptabs [data-pane=layers]'; await page.click(layers); await page.focus(layers); await page.keyboard.press('ArrowRight');
  assert.deepEqual(await page.evaluate(() => { const t = document.activeElement; return [t.dataset.pane, t.getAttribute('aria-selected'), t.getAttribute('aria-controls'), document.getElementById(t.getAttribute('aria-controls')).getAttribute('role')]; }), ['params', 'true', 'p-params', 'tabpanel']);
  await page.keyboard.press('Home'); assert.equal(await page.evaluate(() => document.activeElement.dataset.pane), 'layers');
  await page.click('#gear'); await page.waitForSelector('#settings[open]');
  assert.match(await page.$eval('#s-provider', (e) => getComputedStyle(e).backgroundImage), /linear-gradient.*linear-gradient/); await page.click('#sclose');
  await page.evaluate(() => { const c = document.querySelector('#vp canvas'), x = c.getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); setTimeout(() => x.restoreContext(), 300); });
  await page.waitForFunction(() => /3D view is back/.test(document.querySelector('#reply').textContent), null, { timeout: 15000 });

  const bare = await context.newPage(); bare.on('pageerror', (e) => errors.push(e.message));
  await bare.addInitScript(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : real.call(this, kind, ...a); }; });
  await bare.goto(url); await bare.waitForSelector('#nographics'); assert.match(await bare.textContent('#nographics'), /3D graphics are off/);
  const [file] = await Promise.all([bare.waitForEvent('download'), bare.click('#nographics [data-act=save-project]')]); const kept = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  assert.match(file.suggestedFilename(), /\.alloy\.json$/); assert.equal(kept.features.length, count, 'the whole project is in the file');
  assert.deepEqual(errors, []); console.log('no 3D graphics, graphics lost and back, panel tab keys: passed');
} finally { await browser.close(); await new Promise((r) => srv.close(r)); }
