// Browser smoke test for the one-tap timing page (E9): the built dist/timing.html on an emulated phone, one tap, every step done, a
// row that fits the roadmap table, nothing requested from another origin, no page error, 44 px targets on touch. The timings it
// sees are the test machine's, not a device result: they are never written anywhere.
// Needs Playwright (skips without it):  PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node tools/timing/ui-smoke.mjs
// TIMING_NO_BUILD=1 uses the dist that is there.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { serveDist } from '../demo-drive.mjs';
import { TABLE_COLUMNS, rowCells, STEPS } from './timing.mjs';

let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_timing_ui: Playwright is not available.'); process.exit(0); }
const forge = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
if (!process.env.TIMING_NO_BUILD) execSync('node build.mjs', { cwd: forge, stdio: 'ignore' });
const { srv, url } = serveDist(path.join(forge, 'dist'));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage(), errors = [], foreign = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(url) && !/^(data|blob):/.test(u)) foreign.push(u); });
  await page.goto(url + 'timing.html');
  assert.equal(await page.locator('#run').count(), 1, 'one run button');
  assert.equal(await page.locator('#steps li').count(), STEPS.length);
  // phone-first: no sideways scroll, and every visible control is at least 44 x 44 on touch
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow on a phone');
  const small = await page.evaluate(() => [...document.querySelectorAll('button,input,textarea,summary')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); const hit = e.classList.contains('i') ? r.width >= 44 && r.height >= 44 : r.height >= 44; return hit ? null : `${e.id || e.className || e.tagName} ${r.width.toFixed(0)}x${r.height.toFixed(0)} ${cs.borderWidth}`; }).filter(Boolean));
  assert.deepEqual(small, [], 'touch targets under 44 px');
  await page.locator('#dev').fill('CI emulated phone');
  await page.locator('#run').tap();
  await page.waitForFunction(() => window.__timing && window.__timing.state === 'done', null, { timeout: 8 * 60 * 1000 });
  const t = await page.evaluate(() => window.__timing);
  assert.deepEqual(t.result.failed, {}, 'every step ran: ' + JSON.stringify(t.result.failed));
  assert.equal(t.result.complete, true);
  for (const s of STEPS) assert.ok(t.result.steps[s.id] > 0, s.id);
  assert.equal(t.result.device.class, 'phone'); assert.equal(t.result.device.name, 'CI emulated phone');
  assert.equal(rowCells(t.row).length, TABLE_COLUMNS.length, 'the row fits the roadmap table');
  assert.equal(await page.locator('#row').inputValue(), t.row, 'the row on the page is the row measured');
  assert.equal(await page.locator('#steps li[data-state=done]').count(), STEPS.length);
  assert.ok(await page.locator('#out').isVisible());
  assert.deepEqual(foreign, [], 'nothing requested from another origin');
  assert.deepEqual(errors, [], 'no page errors');
  console.log(`ok test_timing_ui: ${STEPS.map((s) => `${s.id} ${t.result.steps[s.id].toFixed(2)} s`).join(', ')} (this machine, not a device result)`);
} finally { await browser.close(); srv.close(); }
