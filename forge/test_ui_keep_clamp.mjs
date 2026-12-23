// Browser test: the "Keep just the clamp end" chip on generated old cases (Playwright). The chip alone (no typing) must box the hook with a margin and the Shell
// must grow to carry it: as generated (hook mid-lid), and a second generated board with the hook at the other end, turned 90 degrees about z.
//   PLAYWRIGHT=... node test_ui_keep_clamp.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_keep_clamp: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep } = await import('./tools/synth-case.mjs');
const { orientBox, orientOf } = await import('../packages/core/src/assembly.js');
const { synthLayout } = await import('./tools/synth-case.mjs');
const VARIANTS = [['as generated', {}], ['hook at the other end, turned 90 degrees about z', { hookX: -18, rotZ: 90 }]];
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
for (const [label, opts] of VARIANTS) {
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await page.evaluate(() => { window.__af.S.asmPending = true; });
await page.setInputFiles('#file', { name: 'old-case.step', mimeType: 'application/step', buffer: Buffer.from(await syntheticCaseWithHookStep(R, opts)) });
await page.click('[data-pane=layers]');
await page.waitForSelector('#design-enc', { timeout: 30000 });
await page.click('#design-enc');
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell'), null, { timeout: 240000 });

const lid = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.findIndex((p) => p.name === 'CASE_TOP'));
await page.click(`#p-layers .asmrow[data-part="${lid}"] .nm`);
await page.waitForSelector('[data-act=keep-region]:not([disabled])', { timeout: 10000 });
await page.click('[data-act=keep-region]'); await page.waitForSelector('[data-act=keep-end]');
await page.click('[data-act=keep-end]');
const box = await page.evaluate(() => window.__af.S.keepDraft.box.slice());
const M = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].orient);
const L = synthLayout(opts).hook, hs = [L.stem[0], L.stem[1], Math.min(L.stem[2], L.lip[2]), L.stem[3], L.stem[4], L.stem[5]];
const hk0 = opts.rotZ ? [-hs[3], -hs[2], hs[0], hs[1], hs[4], hs[5]] : hs, o = orientBox({ min: [hk0[0], hk0[2], hk0[4]], max: [hk0[1], hk0[3], hk0[5]] }, M);
const hk = [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]];
for (const q of [0, 2, 4]) assert.ok(box[q] <= hk[q] - 0.4 && box[q + 1] >= hk[q + 1] - 0.05, `${label}: the chip box ${box} covers the hook ${hk} (axis ${q / 2})`);
assert.ok(box[1] - box[0] < 20 && box[5] - box[4] < 20, 'a box around the hook, not a whole end: ' + box);
if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'clamp-chip.png') });
await page.click('[data-act=keep-apply]');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'keep_from'), null, { timeout: 10000 });
await page.waitForFunction((h) => { const b = window.__af.S.result && window.__af.S.result.bodies.find((x) => x.name === 'Shell'); return b && [0, 1, 2].every((q) => b.bbox.min[q] <= h[2 * q] + 0.05 && b.bbox.max[q] >= h[2 * q + 1] - 0.05); }, hk, { timeout: 150000 });
const st = await page.evaluate(() => window.__af.S.result.status[window.__af.S.project.features.find((x) => x.type === 'keep_from').id]);
assert.equal(st.ok, true, JSON.stringify(st));
console.log('ok clamp chip: ' + label + ' box ' + box);
await page.close();
}
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
assert.deepEqual(nets, [], 'no requests beyond the app: ' + nets.join(', '));
await browser.close(); srv.close();
console.log('ok test_ui_keep_clamp: the clamp chip boxes the hook and the Shell carries it (as generated; other end, turned 90 degrees)');
