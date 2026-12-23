// Vignette edges test, see below.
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
// Vignette edges (Playwright): on by default, the edge fades and the layout bar and navigation bar have no boxes; Settings turns it off and the boxes
// come back; the navigation bar sits on the right edge at mid height and the triad at the bottom; the triad can be hidden. Nothing is stored off the device.
async function open(vp, init) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, isMobile: !!vp.touch, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); if (init) await page.addInitScript(init);
  await page.goto(url + '?start=pizero'); await ready(page); return { ctx, page };
}
const look = (page) => page.evaluate(() => { const bar = getComputedStyle(document.querySelector('#botstrip')), rail = getComputedStyle(document.querySelector('#rcol #rail')); const r = document.querySelector('#rail').getBoundingClientRect(); return { vig: document.body.classList.contains('vignette'), barBg: bar.backgroundColor, barBf: bar.backdropFilter, railBf: rail.backdropFilter, scrim: getComputedStyle(document.querySelector('#vig')).backgroundImage.split('linear-gradient').length - 1, mid: (r.top + r.bottom) / 2, H: innerHeight, tri: getComputedStyle(document.querySelector('#viewkit')).display }; });
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  let L = await look(page);
  assert.equal(L.vig, true, 'vignette is the default'); assert.equal(L.barBg, 'rgba(0, 0, 0, 0)', 'no box on the layout bar'); assert.equal(L.barBf, 'none'); assert.equal(L.railBf, 'none', 'no box on the navigation bar'); assert.ok(L.scrim >= 2, 'edge fades (top, bottom, sides)');
  const col = await page.evaluate(() => { const s = document.querySelector('#stats'), v = document.querySelector('#viewkit'), r = document.querySelector('#rail').getBoundingClientRect(); const top = Math.min(...[s, v].filter((e) => e && e.getBoundingClientRect().height).map((e) => e.getBoundingClientRect().top)); return { gap: top - r.bottom }; });
  assert.ok(Math.abs(L.mid - L.H / 2) <= 4 || Math.abs(col.gap - 8) <= 2, 'the navigation bar is at mid height, or rests one gap above the triad when the bottom stack (here with the starter reply) is tall ' + L.mid); // test_ui_align: nothing overlaps
  { const c = await page.evaluate(() => ({ bar: document.querySelector('#botstrip').getBoundingClientRect().top, cv: document.querySelector('#vk-cv').getBoundingClientRect().bottom, gap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')), shadow: getComputedStyle(document.querySelector('#vk-cv')).backgroundColor })); assert.ok(Math.abs(c.bar - c.gap - c.cv) <= 1.5, 'on the vignette the triad sits one --gap above the page bar ' + JSON.stringify(c)); assert.equal(c.shadow, 'rgba(0, 0, 0, 0)', 'and has no backdrop'); }
  await page.click('#gear'); await page.waitForSelector('#settings[open]');
  assert.equal(await page.$eval('#s-edge', (e) => e.checked), true); await page.click('#s-edge'); await page.click('#s-triad'); await page.click('#sclose'); await page.waitForTimeout(400);
  L = await look(page); assert.equal(L.vig, false, 'Settings turns the vignette off'); assert.notEqual(L.barBf, 'none', 'the boxes are back'); assert.notEqual(L.railBf, 'none'); assert.equal(L.tri, 'none', 'the triad can be hidden');
  await page.reload(); await ready(page); L = await look(page); assert.equal(L.vig, false, 'the choice is remembered on the device'); assert.equal(L.tri, 'none');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 390, height: 844, touch: true });
  const L = await look(page); assert.equal(L.vig, true); assert.equal(L.barBg, 'rgba(0, 0, 0, 0)');
  const g = await page.evaluate(() => { const r = document.querySelector('#rail').getBoundingClientRect(), t = document.querySelector('#viewkit').getBoundingClientRect(); return { rb: r.bottom, tt: t.top, rr: r.right, w: innerWidth }; });
  assert.ok(g.tt >= g.rb - 1, 'on a phone the triad sits below the navigation bar'); assert.ok(g.rr <= g.w - 4);
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
await browser.close(); srv.close();
console.log('ok test_ui_vignette: default on, boxes back from Settings, bar at mid height, triad at the bottom and hideable, phone');
