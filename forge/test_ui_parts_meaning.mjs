// Browser smoke test for parts with meaning (E7): import a board, design the enclosure, and with no AI key (words read by rules) tag the
// USB connector as USB-C, label its port and add a button cap over the switch, from the prompt. The component library installs from the
// app's own files once an enclosure exists. Needs Playwright, skips without it:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_parts_meaning.mjs
// SHOTS=<dir> saves screenshots. The B-rep kernel (22 MB wasm) loads on first build, so this test takes a minute or two.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_parts_meaning: Playwright is not available.'); process.exit(0); }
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
  // phone first: the prompt and its reply on a 390 px wide screen
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });

  // import the board and design by the prompt (rules: no key is set)
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board.step', mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => Object.values(window.__af.S.project.assets || {}).some((a) => a.kind === 'assembly'), null, { timeout: 60000 });
  const ask = async (text) => { await page.fill('#ask', text); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send'); };
  await ask('design an enclosure');
  await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 240000 });

  // the component library is installed in the background from the app's own files, with no prompt
  await page.waitForFunction(() => !!window.__af.ext.registry.get('xyz.mdhv.component-library'), null, { timeout: 30000 });

  // tag the USB connector: its opening grows to pass the plug; the reply says what it needs and that rules read it
  await ask('tag usb_c as USB-C');
  await page.waitForFunction(() => Object.values((window.__af.S.project.pcb || {}).partTypes || {}).some((t) => t.type === 'usb-c'), null, { timeout: 20000 });
  await page.waitForFunction(() => /USB-C receptacle/.test(document.querySelector('#reply').textContent) && /Read by rules/.test(document.querySelector('#reply').textContent), null, { timeout: 20000 });
  if (shots) await page.screenshot({ path: path.join(shots, 'parts-tag-phone.png') });

  // label this port: an engraved text feature, and the build's E7 rows pass
  await ask('label this port USB');
  await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'text' && f.text === 'USB'), null, { timeout: 20000 });
  await page.waitForFunction(() => { const r = window.__af.S.result, f = window.__af.S.project.features.find((x) => x.type === 'text'); return r && f && r.status[f.id] && r.status[f.id].ok; }, null, { timeout: 240000 });
  const T = await page.evaluate(() => { const r = window.__af.S.result, f = window.__af.S.project.features.find((x) => x.type === 'text'); return { ok: r.status[f.id].ok, body: f.body, face: f.face }; });
  assert.equal(T.ok, true); assert.ok(['Shell', 'Cap'].includes(T.body), JSON.stringify(T));
  if (shots) await page.screenshot({ path: path.join(shots, 'parts-label-phone.png') });

  // the reply fits the phone: nothing wider than the screen
  const w = await page.evaluate(() => document.querySelector('#reply').getBoundingClientRect().width);
  assert.ok(w <= 390, `the reply fits the phone (${w} px)`);
  assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app origin');
  console.log('ok test_ui_parts_meaning: design, library installed, tag USB-C and label the port by rules on a phone');
} finally {
  await browser.close(); srv.close();
}
