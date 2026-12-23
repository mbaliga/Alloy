// E9 device timings: the one-tap timing page and the place to paste its results. Headless (Node), written from the E9 Done list:
// "Timings for the starter design and one analysis on a mid-range phone and a laptop with a real GPU, recorded in the roadmap ... the
// session prepares a one-tap timing page and a place to paste results."   node --test tools/timing/timing.test.mjs
// The device numbers themselves are the owner's to take; nothing here invents one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build as esbuild } from 'esbuild';
import {
  STEPS, TABLE_HEADER, TABLE_SEPARATOR, TABLE_COLUMNS, PASTE_FILE, PASTE_HEADING, SCHEMA, WORKER_HARNESS,
  runTimings, markdownRow, rowCells, resultJson, deviceInfo, browserOf, analysisFacts, buildProblem, starterDesign, secText, median,
} from './timing.mjs';
import { etaSeconds } from '../../src/analysis/eta.js';
import { createLocalClient } from '../../../packages/kernel/src/occt/client.js';
import { STARTER } from '../../src/starter.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FORGE = path.resolve(here, '..', '..'), REPO = path.resolve(FORGE, '..');
const T3D = fs.readFileSync(path.join(FORGE, 'examples/ext/thermal-3d/main.js'), 'utf8');

/** A clock that moves only when told: each step's work advances it by a set amount. */
const fakeClock = () => { let t = 1000; return { now: () => t, tick: (s) => { t += s * 1000; } }; };
const goodBuild = (clock, s, extra = {}) => ({ bodies: [{ name: 'Shell', view: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], idx: [0, 1, 2] }, mesh: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], idx: [0, 1, 2] }, bbox: { min: [0, 0, 0], max: [1, 1, 0] }, volume: 1 }], refs: [], status: { f1: { ok: true } }, params: {}, dispose() { this.gone = true; }, check: async () => { clock.tick(s.check); return { passed: true, checks: [{ name: 'x', ok: true }] }; }, ...extra });
/** A fake kernel client with timings in seconds: load, builds (a list, first is cold) and check. */
function fakeClient(clock, s, { failBuild = -1, failLoad = false } = {}) {
  let n = 0;
  return { ready: async () => { clock.tick(s.load); if (failLoad) throw new Error('Needs a file that is not on this device'); }, build: async () => { const i = n++; clock.tick(s.builds[Math.min(i, s.builds.length - 1)]); return i === failBuild ? goodBuild(clock, s, { status: { enc: { ok: false, error: 'fillet radius too large' } } }) : goodBuild(clock, s); } };
}
const SUMMARY = [{ metric: 'max_temp', value: 52.5, unit: '°C' }, { metric: 'voxel_size', value: 0.908, unit: 'mm' }, { metric: 'active_voxels', value: 38526, unit: '' }, { metric: 'solve_seconds', value: 2.28, unit: 's' }];
const WARN = ['Resolution is automatic: draft (no WebGPU here, ...).', 'Grid: 75×15×37 voxels of 0.908 mm, 38,526 active (budget 40,000 for draft on the CPU fallback; hard limit ...).', 'Solver: CPU (JS typed arrays), 2,898 CG iterations in 9 solve(s); voxelising 0.1 s, solving 2.3 s.'];
const S = { load: 3.2, builds: [4.1, 3.7, 3.5, 3.9], check: 2.3, analysis: 12.4 };
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const LAPTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fakeRun(opts = {}, s = S) {
  const clock = fakeClock(), steps = [];
  const r = await runTimings({ client: fakeClient(clock, s, opts), now: clock.now, onStep: (id, st) => steps.push(`${id}:${st}`), when: '2026-12-18T09:00:00Z', gpu: !!opts.gpu,
    device: deviceInfo({ nav: { userAgent: PHONE_UA, hardwareConcurrency: 8, deviceMemory: 8 }, scr: { width: 412, height: 915 }, dpr: 2.6, name: opts.name ?? 'Pixel 7a' }),
    analyze: opts.analyze || (async () => { clock.tick(s.analysis); return { summary: SUMMARY, warnings: WARN }; }), ...(opts.extra || {}) });
  return { r, steps, clock };
}

// --- the place to paste results -------------------------------------------------------------------------------------------------

test('the roadmap holds the place to paste: the E9 heading and the table header the page writes rows for', () => {
  const doc = fs.readFileSync(path.join(REPO, PASTE_FILE), 'utf8').split('\n');
  const h = doc.indexOf(PASTE_HEADING); assert.ok(h >= 0, `${PASTE_FILE} has the heading "${PASTE_HEADING}"`);
  const next = doc.findIndex((l, i) => i > h && /^## /.test(l)), body = doc.slice(h + 1, next < 0 ? doc.length : next);
  const hi = body.indexOf(TABLE_HEADER); assert.ok(hi >= 0, 'the section holds the table header the timing page writes rows for');
  assert.equal(body[hi + 1], TABLE_SEPARATOR, 'the separator follows the header');
  assert.match(body.join('\n'), /mid-range phone/i); assert.match(body.join('\n'), /real GPU/i);
  assert.match(body.join('\n'), /timing\.html|\/timing/, 'the section says where the page is');
  // every row already pasted (none yet: the owner runs the devices) has as many cells as the header
  for (const l of body.slice(hi + 2)) { if (!l.startsWith('|')) break; assert.equal(rowCells(l).length, TABLE_COLUMNS.length, 'pasted row fits the table: ' + l); }
});

test('a row from the page has exactly the table\'s columns, in its order, and reads back to the numbers measured', async () => {
  const { r } = await fakeRun();
  const row = markdownRow(r), c = rowCells(row);
  assert.equal(c.length, TABLE_COLUMNS.length); assert.deepEqual(rowCells(TABLE_HEADER), TABLE_COLUMNS);
  const at = (name) => c[TABLE_COLUMNS.indexOf(name)];
  assert.equal(at('Date'), '2026-12-18'); assert.equal(at('Device'), 'Pixel 7a (phone)'); assert.equal(at('Browser / OS'), 'Chrome 131 / Android 14');
  assert.equal(at('CPU / memory'), '8 threads, 8 GB'); assert.equal(at('WebGPU'), 'no');
  assert.equal(at('Kernel load s'), '3.20'); assert.equal(at('Starter build s'), '4.10'); assert.equal(at('Rebuild s'), '3.70'); assert.equal(at('Scorecard s'), '2.30'); assert.equal(at('Heat 3D s'), '12.4');
  assert.equal(at('Heat 3D run'), 'draft, CPU, 38,526 voxels'); assert.equal(at('Guess s'), '12.0');
  const j = JSON.parse(resultJson(r)); assert.equal(j.schema, SCHEMA); assert.equal(j.steps.starter_build, 4.1); assert.equal(j.device.name, 'Pixel 7a');
});

// --- the timing sequence: the starter design and one analysis ------------------------------------------------------------------

test('one run times the starter design and one analysis, in order, each step a positive time', async () => {
  const { r, steps } = await fakeRun();
  assert.equal(r.complete, true); assert.deepEqual(r.failed, {});
  assert.deepEqual(steps.filter((s) => s.endsWith(':running')).map((s) => s.split(':')[0]), STEPS.map((s) => s.id));
  for (const s of STEPS) assert.ok(r.steps[s.id] > 0, s.id);
  assert.equal(r.steps.kernel_load, 3.2); assert.equal(r.steps.starter_build, 4.1);
  assert.equal(r.steps.starter_rebuild, 3.7, 'the rebuild is the median of three warm builds (3.7, 3.5, 3.9)'); assert.deepEqual(r.rebuild_runs, [3.7, 3.5, 3.9]);
  assert.equal(r.analysis.id, 'thermal-3d'); assert.equal(r.analysis.quality, 'draft'); assert.equal(r.analysis.backend, 'CPU'); assert.equal(r.analysis.active_voxels, 38526);
  assert.equal(r.prompt, STARTER.prompts[0], 'the starter design is the one the first example prompt makes');
});

test('the starter design is the first-visit board with the enclosure of the first example prompt, built by the B-rep kernel', () => {
  const { project } = starterDesign();
  assert.ok(project.features.some((f) => f.type === 'enclosure')); assert.equal(project.settings.kernel, 'occt');
  assert.ok(Object.values(project.assets).some((a) => a.starter), 'built from the starter board, no file read');
});

test('the guess beside the measured time is eta.js\'s own estimate (CPU and WebGPU), not a number made up here', async () => {
  assert.equal((await fakeRun()).r.analysis.guess_s, etaSeconds({ id: 'thermal-3d', quality: 'auto', gpu: false }).seconds);
  assert.equal((await fakeRun({ gpu: true })).r.analysis.guess_s, etaSeconds({ id: 'thermal-3d', quality: 'auto', gpu: true }).seconds);
});

test('the analysis facts are read from what the package says, GPU or CPU', () => {
  assert.deepEqual(analysisFacts(SUMMARY, WARN), { quality: 'draft', backend: 'CPU', solver: 'CPU (JS typed arrays)', active_voxels: 38526, voxel_mm: 0.908, solve_s: 2.28 });
  const g = analysisFacts(SUMMARY, ['Resolution is automatic: normal (this browser has WebGPU).', 'Solver: WebGPU (compute shaders), 900 CG iterations in 9 solve(s); voxelising 0.3 s, solving 1.2 s.']);
  assert.equal(g.quality, 'normal'); assert.equal(g.backend, 'GPU');
  assert.deepEqual(analysisFacts([], []), { quality: null, backend: null, solver: null, active_voxels: null, voxel_mm: null, solve_s: null });
});

test('the device: phone or laptop, browser and OS, cores, memory and the WebGPU adapter as the browser reports them', () => {
  const p = deviceInfo({ nav: { userAgent: PHONE_UA, hardwareConcurrency: 8, deviceMemory: 4 }, scr: { width: 412, height: 915 }, dpr: 2.625, name: '  Pixel 7a ' });
  assert.equal(p.class, 'phone'); assert.equal(p.name, 'Pixel 7a'); assert.equal(p.browser, 'Chrome 131 / Android 14'); assert.equal(p.webgpu, false); assert.equal(p.gpu, ''); assert.equal(p.screen, '412x915@2.625');
  const l = deviceInfo({ nav: { userAgent: LAPTOP_UA, hardwareConcurrency: 16, gpu: {} }, gpuInfo: { vendor: 'nvidia', architecture: 'ampere', device: '', description: '' } });
  assert.equal(l.class, 'laptop'); assert.equal(l.browser, 'Chrome 131 / Windows 10/11'); assert.equal(l.webgpu, true); assert.equal(l.gpu, 'nvidia ampere'); assert.equal(l.memory_gb, null);
  assert.equal(deviceInfo({ nav: { userAgent: LAPTOP_UA, gpu: {} } }).gpu, 'adapter info hidden');
  assert.equal(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'), 'Safari 18 / iOS 18.2');
  assert.equal(browserOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Edge 131 / macOS 10.15.7');
  assert.equal(browserOf(''), 'unknown browser');
});

test('numbers read as a person reads them; the median of an even count is the middle pair', () => {
  assert.equal(secText(3.2), '3.20'); assert.equal(secText(12.44), '12.4'); assert.equal(secText(460.4), '460'); assert.equal(secText(0), ''); assert.equal(secText(NaN), '');
  assert.equal(median([4, 1, 3, 2]), 2.5); assert.equal(median([5]), 5);
});

// --- break: no failure is silent, no failed step shows a number ---------------------------------------------------------------

test('break: a starter build with a failed feature is a failed step, never a time, and the steps that need it say why', async () => {
  const { r } = await fakeRun({ failBuild: 0 });
  assert.equal(r.complete, false); assert.equal(r.steps.starter_build, undefined); assert.match(r.failed.starter_build, /fillet radius too large/);
  for (const id of ['starter_rebuild', 'scorecard', 'analysis']) assert.match(r.failed[id], /starter build failed/);
  const c = rowCells(markdownRow(r)); assert.equal(c[TABLE_COLUMNS.indexOf('Starter build s')], 'failed'); assert.equal(c[TABLE_COLUMNS.indexOf('Heat 3D s')], 'failed');
  assert.equal(c[TABLE_COLUMNS.indexOf('Kernel load s')], '3.20', 'what did run keeps its number');
});

test('break: a bad warm rebuild fails the rebuild row instead of averaging it in', async () => {
  const { r } = await fakeRun({ failBuild: 2 });
  assert.equal(r.steps.starter_rebuild, undefined); assert.match(r.failed.starter_rebuild, /fillet/); assert.equal(r.complete, false);
});

test('break: a kernel that does not load fails every step and the run still returns a row', async () => {
  const { r } = await fakeRun({ failLoad: true });
  assert.equal(r.complete, false); assert.match(r.failed.kernel_load, /not on this device/);
  for (const s of STEPS.slice(1)) assert.ok(r.failed[s.id]);
  assert.equal(rowCells(markdownRow(r)).filter((x) => x === 'failed').length, 6, 'five steps and the run column');
});

test('break: an analysis that throws or returns nothing is a failed step, with the build numbers kept', async () => {
  for (const analyze of [async () => { throw new Error('WebGPU device lost'); }, async () => ({ summary: [], warnings: [] }), async () => null]) {
    const { r } = await fakeRun({ analyze });
    assert.equal(r.complete, false); assert.ok(r.failed.analysis); assert.equal(r.analysis, null); assert.ok(r.steps.starter_build > 0);
    const c = rowCells(markdownRow(r)); assert.equal(c[TABLE_COLUMNS.indexOf('Heat 3D s')], 'failed'); assert.equal(c[TABLE_COLUMNS.indexOf('Heat 3D run')], 'failed');
  }
});

test('break: a clock that does not move gives "failed", not 0.00 s', async () => {
  const { r } = await fakeRun({}, { load: 0, builds: [0], check: 0, analysis: 0 });
  assert.equal(r.complete, false); for (const s of STEPS) assert.ok(r.failed[s.id], s.id);
  assert.ok(!/\b0\.00\b/.test(markdownRow(r)));
});

test('break: a kernel worker that crashes mid-build is a failed step, not a hang or a throw', async () => {
  const clock = fakeClock(); const c = fakeClient(clock, S); c.build = async () => { clock.tick(1); throw new Error('OCCT worker failed: memory access out of bounds'); };
  const r = await runTimings({ client: c, now: clock.now, analyze: async () => ({ summary: SUMMARY, warnings: WARN }) });
  assert.match(r.failed.starter_build, /memory access/); assert.equal(r.complete, false); assert.ok(r.steps.kernel_load > 0);
});

test('break: an empty scorecard is a failed step', async () => {
  const clock = fakeClock(); const c = fakeClient(clock, S); const build = c.build;
  c.build = async (P) => ({ ...(await build(P)), check: async () => { clock.tick(1); return { checks: [] }; } });
  const r = await runTimings({ client: c, now: clock.now, analyze: async () => { clock.tick(2); return { summary: SUMMARY, warnings: WARN }; } });
  assert.match(r.failed.scorecard, /empty/); assert.ok(r.steps.analysis > 0);
});

test('break: a build with no solid, or a fatal kernel error, is not a good build', () => {
  assert.match(buildProblem({ bodies: [], status: {} }), /no solid/); assert.match(buildProblem({ fatal: 'OCCT kernel: boom', bodies: [] }), /boom/);
  assert.match(buildProblem(null), /nothing/); assert.equal(buildProblem({ bodies: [{}], status: { a: { ok: true } } }), '');
});

test('break: a device name with a pipe or a newline cannot break the table row', async () => {
  const { r } = await fakeRun({ name: 'Pixel | 7a\nmid' });
  assert.equal(rowCells(markdownRow(r)).length, TABLE_COLUMNS.length); assert.ok(!markdownRow(r).includes('\n'));
});

// --- the page: one tap, the app's own code, nothing sent ---------------------------------------------------------------------

test('the page is one tap: one run button, the steps, the row and copy buttons; served from the build as timing.html', () => {
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  assert.equal((html.match(/<button id="run"/g) || []).length, 1); assert.match(html, /id="steps"/); assert.match(html, /id="row"/); assert.match(html, /id="copy-row"/);
  assert.match(html, /<script src="timing\.js"><\/script>/); assert.ok(!/https?:\/\//.test(html), 'the page loads nothing from another origin');
  assert.match(html, /backdrop-filter:blur\(16px\)/); assert.match(html, /border-radius:20px/); assert.match(html, /text-transform:uppercase/); assert.match(html, /--ctl:44px/, 'glass panels, mono uppercase labels, 44 px targets (docs/STYLE.md)');
  const ids = new Set([...html.matchAll(/id="([\w-]+)"/g)].map((m) => m[1])), used = [...fs.readFileSync(path.join(here, 'page.js'), 'utf8').matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]);
  assert.ok(used.length > 5); for (const id of used) assert.ok(ids.has(id), `page.js uses #${id}, which index.html has`);
  const b = fs.readFileSync(path.join(FORGE, 'build.mjs'), 'utf8');
  assert.match(b, /entryPoints: \['tools\/timing\/page\.js'\][^\n]*outfile: 'dist\/timing\.js'/); assert.match(b, /writeFileSync\('dist\/timing\.html', withTokens\(fs\.readFileSync\('tools\/timing\/index\.html', 'utf8'\)\)\)/, 'the page is copied with the shared theme tokens put in');
});

test('the page bundles with the app\'s own kernel client and thermal-3d package, and its code makes no network call', async () => {
  const out = await esbuild({ entryPoints: [path.join(here, 'page.js')], bundle: true, format: 'iife', write: false, minify: false, target: 'es2020', platform: 'browser', logLevel: 'silent' });
  const js = out.outputFiles[0].text;
  assert.ok(js.includes('runThermal3D'), 'the thermal-3d package is inside'); assert.match(js, /new Worker\(workerUrl\)/); assert.ok(js.includes('occt-worker.js'));
  for (const bad of [/\bfetch\(/, /XMLHttpRequest/, /sendBeacon/, /new WebSocket/, /EventSource/, /localStorage\.setItem/]) assert.ok(!bad.test(js), `no ${bad} in the page bundle`);
  for (const f of ['page.js', 'timing.mjs']) assert.ok(!/fetch\(|sendBeacon|XMLHttpRequest|WebSocket/.test(fs.readFileSync(path.join(here, f), 'utf8')), f);
});

// --- the real path, headless: the OCCT kernel and the thermal-3d package through the page's worker harness ---------------------

/** The page's analysis Worker (bundle + harness), run in a Node worker thread with a `self` shim. */
function nodeAnalyzer() {
  const shim = "const { parentPort } = require('node:worker_threads'); const self = { postMessage: (m) => parentPort.postMessage(m), set onmessage(f) { parentPort.on('message', (d) => f({ data: d })); } };\n";
  const w = new Worker(shim + T3D + WORKER_HARNESS, { eval: true });
  return { run: (input) => new Promise((res, rej) => { w.on('message', (m) => { if (m.type === 'done') res(m); else if (m.type === 'error') rej(new Error(m.message)); }); w.on('error', rej); w.postMessage({ type: 'run', input }); }), stop: () => w.terminate() };
}

test('real run (Node, CPU): the starter design builds with the OCCT kernel and the 3D heat analysis runs through the page\'s worker', { timeout: 300000 }, async () => {
  const { occtSession } = await import('../analysis-fixture.mjs');
  const client = createLocalClient(await occtSession()), A = nodeAnalyzer();
  try {
    const r = await runTimings({ client, analyze: (input) => A.run(input), rebuilds: 1, device: deviceInfo({ nav: { userAgent: 'node' }, name: 'sandbox' }) });
    assert.deepEqual(r.failed, {}, JSON.stringify(r.failed)); assert.equal(r.complete, true);
    for (const s of STEPS) assert.ok(r.steps[s.id] > 0 && Number.isFinite(r.steps[s.id]), s.id);
    assert.equal(r.analysis.backend, 'CPU', 'no WebGPU in Node'); assert.equal(r.analysis.quality, 'draft'); assert.ok(r.analysis.active_voxels > 1000);
    assert.equal(typeof r.scorecard_passed, 'boolean');
    assert.equal(rowCells(markdownRow(r)).length, TABLE_COLUMNS.length);
  } finally { A.stop(); }
});
