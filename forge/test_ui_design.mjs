// Browser test: import a PCB assembly, design a fitted enclosure around it (button and prompt op), and reach the heat and airflow
// analyses from the header without installing anything. The assembly is synthetic (replicad). Needs Playwright, skips without it:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_design.mjs
// SHOTS=<dir> saves screenshots. The B-rep kernel (22 MB wasm) loads on first build, so this test takes a minute.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_design: Playwright is not available.'); process.exit(0); }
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
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} }); return c; }; } // the Analyze pane keeps its settings behind a disclosure (closed for a new visitor): these tests drive the settings, so they open it first, as a person would
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [], nets = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });

// the Analyze entry is there before anything is installed, and offers the built-in analyses
assert.equal(await page.$('#analyze'), null, 'Analysis has one door: its page tab (no second button in the header)'); assert.equal(await page.isVisible('#t-an'), true, 'the ANALYSIS tab is there from the start');
await page.click('#t-an');
assert.ok(await page.waitForSelector('#an-builtin [data-an=thermal]'), 'built-in analyses are offered');

// import, then design
await page.evaluate(() => { window.__af.S.asmPending = true; });
await page.setInputFiles('#file', { name: 'board.step', mimeType: 'application/step', buffer: step });
await page.click('[data-pane=layers]');
await page.waitForSelector('#design-enc', { timeout: 30000 });
await page.selectOption('#d-style', 'cell'); await page.fill('#d-clr', '1.5'); await page.fill('#d-power', '2.5');
await page.click('#design-enc');
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 240000 });
const R1 = await page.evaluate(() => { const P = window.__af.S.project, r = window.__af.S.result, enc = P.features.find((f) => f.type === 'enclosure'); return { style: enc.style, clr: enc.clearance, comps: P.pcb.components.length, heat: P.analysis.conditions.heat, bodies: r.bodies.map((b) => b.name), refs: r.refs.length, status: r.status[enc.id] }; });
assert.equal(R1.style, 'cell'); assert.equal(R1.clr, '1.5'); assert.equal(R1.comps, 4); assert.deepEqual(R1.bodies.sort(), ['Cap', 'Shell']); assert.equal(R1.status.ok, true, JSON.stringify(R1.status));
assert.equal(R1.heat[0].power_W, 2.5);
assert.ok(await page.waitForSelector('#reply .nextstrip [data-an=thermal]'), 'next steps offered after the design');
if (shots) await page.screenshot({ path: path.join(shots, 'design-desktop.png') });

// heat: one press switches the analysis on and runs it
await page.click('#reply .nextstrip [data-an=thermal]');
await page.waitForSelector('#an-run', { timeout: 30000 });
await page.waitForFunction(() => window.__af.analyze.state.result || window.__af.analyze.state.error, null, { timeout: 120000 });
const T = await page.evaluate(() => ({ err: window.__af.analyze.state.error, res: window.__af.analyze.state.result && { validity: window.__af.analyze.state.result.validity, fields: window.__af.analyze.state.result.fields.map((f) => f.name) }, on: window.__af.S.project.extensions.map((e) => [e.id, e.enabled, e.checks]) }));
assert.equal(T.err, '', T.err); assert.ok(T.res && ['estimate', 'experimental'].includes(T.res.validity), JSON.stringify(T.res));
assert.deepEqual(T.on.find((e) => e[0] === 'xyz.mdhv.thermal-estimate'), ['xyz.mdhv.thermal-estimate', true, []], 'on in the project, gating no checks');
assert.equal(await page.isVisible('#p-analyze'), true);
if (shots) await page.screenshot({ path: path.join(shots, 'heat-desktop.png') });

// airflow: switched on from the header and selected in the pane
await page.evaluate(() => window.__af.openAnalysis('airflow'));
await page.waitForFunction(() => window.__af.analyze.state.sel === 'xyz.mdhv.airflow/airflow');
assert.ok(await page.$('#an-run'));
if (shots) await page.screenshot({ path: path.join(shots, 'airflow-desktop.png') });
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_design: import, design, heat, airflow');
