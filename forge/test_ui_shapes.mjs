// Browser test (Playwright): the E5 "part shapes" switch on a phone. A board made in code (no third-party file) with a tall cylinder lying along
// its length is imported as STEP, the enclosure is designed with boxes, then the BOX / REAL chips are tapped:
//   - REAL sets pcb.partShapes, refits the enclosure (no larger on any axis), and the exact check rows say they measured the part's shape;
//   - BOX puts the box plan back, number for number; one undo step per tap; no page errors, no requests beyond the app.
//   PLAYWRIGHT=... node test_ui_shapes.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_shapes: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const w = process.stdout.write; process.stdout.write = () => true;
const step = Buffer.from(await R.exportSTEP([
  { shape: R.makeBaseBox(60, 30, 1.6), name: 'BOARD' },
  { shape: R.makeBaseBox(10, 8, 2).translate(-15, 0, 1.6), name: 'CHIP' },
  { shape: R.makeCylinder(4, 20, [-5, 11, 5.6], [1, 0, 0]), name: 'ROLL' },
]).arrayBuffer());
process.stdout.write = w;
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); window.__af.S.asmPending = true; });
await page.setInputFiles('#file', { name: 'roll-board.step', mimeType: 'application/step', buffer: step });
await page.evaluate(() => document.querySelector('[data-pane=layers]').click());
await page.waitForSelector('#design-enc', { state: 'attached', timeout: 30000 });
await page.evaluate(() => document.querySelector('#design-enc').click());
// a new build result (not the one before the tap) that has the Shell
const mark = () => page.evaluate(() => { window.__e5prev = window.__af.S.result; });
const shellBuilt = () => page.waitForFunction(() => { const r = window.__af.S.result; return r && r !== window.__e5prev && r.bodies.some((b) => b.name === 'Shell'); }, null, { timeout: 240000 });
await shellBuilt();
const state = () => page.evaluate(async () => {
  const A = window.__af, P = A.S.project, sh = A.S.result.bodies.find((b) => b.name === 'Shell');
  const chk = await A.S.result.check({});
  const roll = (chk.checks || []).find((c) => c.label === 'no interference: ROLL');
  return { mode: P.pcb && P.pcb.partShapes || 'box', outline: !!(P.pcb && P.pcb.components.find((c) => c.name === 'ROLL').outline),
    env: [0, 1, 2].map((q) => sh.bbox.max[q] - sh.bbox.min[q]), stations: JSON.stringify(P.features.find((f) => f.type === 'enclosure').spec.compact || null),
    measured: roll && roll.measured, detail: roll && roll.detail, passed: chk.passed, undo: A.S.undo.length,
    chips: [...document.querySelectorAll('[data-part-shapes]')].map((b) => b.dataset.partShapes + ':' + b.getAttribute('aria-pressed')) };
});
const s0 = await state();
assert.equal(s0.mode, 'box'); assert.deepEqual(s0.chips, ['box:true', 'real:false'], 'the switch shows, box pressed');
assert.equal(s0.measured, undefined, 'box mode rows are as before E5');
if (!await page.isVisible('[data-part-shapes=real]')) await page.tap('#asm-board>summary');
await page.waitForSelector('[data-part-shapes=real]', { state: 'visible' }); await mark(); await page.tap('[data-part-shapes=real]');
await page.waitForFunction(() => window.__af.S.project.pcb.partShapes === 'real', null, { timeout: 10000 }); await shellBuilt();
const s1 = await state();
assert.equal(s1.undo, s0.undo + 1, 'one undo step'); assert.ok(s1.outline, 'the cylinder carries its outline');
assert.deepEqual(s1.chips, ['box:false', 'real:true']);
assert.equal(s1.measured, 'shape', s1.detail); assert.match(s1.detail, /measured on the part's shape/);
for (let q = 0; q < 3; q++) assert.ok(s1.env[q] <= s0.env[q] + 1e-6, `real is no larger on axis ${q}: ${s1.env} vs ${s0.env}`);
await mark(); await page.tap('[data-part-shapes=box]');
await page.waitForFunction(() => !window.__af.S.project.pcb.partShapes, null, { timeout: 10000 }); await shellBuilt();
const s2 = await state();
assert.equal(s2.stations, s0.stations, 'back to box: the same plan'); assert.deepEqual(s2.env, s0.env);
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
assert.deepEqual(nets, [], 'no requests beyond the app: ' + nets.join(', '));
await browser.close(); srv.close();
console.log(`ok test_ui_shapes: the part-shapes switch refits (box ${s0.env.map((v) => v.toFixed(1))} -> real ${s1.env.map((v) => v.toFixed(1))}), rows measure the shape, box puts the plan back`);
