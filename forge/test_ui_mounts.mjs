// Browser smoke test for mounts and style packs as extensions (E8): import a board, design the enclosure, install the DIN rail clip and
// the Workshop style pack from the app's own sample files, then with no AI key (words read by rules) ask for "a DIN rail clip, workshop
// style" from the prompt on a phone. The clip's rows join the scorecard; removing the package keeps the design building with a warning.
// Needs Playwright, skips without it:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_mounts.mjs
// SHOTS=<dir> saves screenshots. The B-rep kernel (22 MB wasm) loads on first build, so this test takes a minute or two.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_mounts: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R));
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [], nets = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });

  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board.step', mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => Object.values(window.__af.S.project.assets || {}).some((a) => a.kind === 'assembly'), null, { timeout: 60000 });
  const ask = async (text) => { await page.fill('#ask', text); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send'); };
  await ask('design an enclosure');
  await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 240000 });

  // install the two sample packages from the app's own files (what Settings > Extensions > sample does)
  await page.evaluate(async () => {
    for (const n of ['din-rail', 'style-workshop']) { const r = await fetch(`ext-samples/${n}.alloyext`); await window.__af.ext.registry.install(new Uint8Array(await r.arrayBuffer())); }
  });
  await page.waitForFunction(() => !!window.__af.ext.registry.get('xyz.mdhv.din-rail') && !!window.__af.ext.registry.get('xyz.mdhv.style-workshop'), null, { timeout: 30000 });

  // ask by the prompt: the rules read the packages' words
  await ask('add a DIN rail clip, workshop style');
  await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.template === 'xyz.mdhv.din-rail/din-rail') && window.__af.S.project.features.some((f) => f.stylePack), null, { timeout: 20000 });
  await page.waitForFunction(() => /DIN rail clip/.test(document.querySelector('#reply').textContent) && /Read by rules/.test(document.querySelector('#reply').textContent), null, { timeout: 20000 });
  await page.waitForFunction(() => { const r = window.__af.S.result, f = window.__af.S.project.features.find((x) => x.template); return r && f && r.status[f.id] && r.status[f.id].ok && !r.status[f.id].skipped; }, null, { timeout: 240000 });
  if (shots) await page.screenshot({ path: path.join(shots, 'mounts-din-phone.png') });

  // remove the package: the design keeps building, the clip is kept and skipped with a warning
  await page.evaluate(async () => { await window.__af.ext.registry.remove('xyz.mdhv.din-rail'); await window.__af.rebuild?.(); });
  await page.waitForFunction(() => { const r = window.__af.S.result, f = window.__af.S.project.features.find((x) => x.template); return r && f && r.status[f.id] && r.status[f.id].skipped; }, null, { timeout: 240000 });
  assert.ok(await page.evaluate(() => window.__af.S.result.bodies.some((b) => b.name === 'Shell')));

  const w = await page.evaluate(() => document.querySelector('#reply').getBoundingClientRect().width);
  assert.ok(w <= 390, `the reply fits the phone (${w} px)`);
  assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app origin');
  console.log('ok test_ui_mounts: design, install a template and a style pack, apply both by rules on a phone, remove the package and keep building');
} finally {
  await browser.close(); srv.close();
}
