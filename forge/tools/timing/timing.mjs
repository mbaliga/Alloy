// E9 device timings: the measuring sequence behind the one-tap timing page (tools/timing/page.js, served as dist/timing.html) and the
// result format the owner pastes into docs/FORGE_ROADMAP.md ("Device timings (E9)"). Pure apart from what is injected: the kernel
// client, the analysis runner and the clock. The page passes the browser's OCCT worker and a Worker running the thermal-3d package;
// the headless test passes a local OCCT session or fakes. Nothing is sent anywhere: the numbers are shown for the owner to copy.
import { starterProject, STARTER } from '../../src/starter.js';
import { localPlan } from '../../src/local-prompt.js';
import { applyOps } from '../../../packages/core/src/model.js';
import { prepareInput } from '../../../packages/core/src/analysis/setup.js';
import { etaSeconds } from '../../src/analysis/eta.js';

export const SCHEMA = 'alloy-timing/1';
export const ANALYSIS_ID = 'thermal-3d';
/** Where the rows go: the heading in docs/FORGE_ROADMAP.md that holds the table. */
export const PASTE_FILE = 'docs/FORGE_ROADMAP.md';
export const PASTE_HEADING = '## Device timings (E9)';

/** What is timed, in order. `id` is the key in result.steps (seconds). */
export const STEPS = [
  { id: 'kernel_load', label: 'Kernel load', tip: 'Start the B-rep worker and load the 22 MB Open CASCADE wasm (from the network, the browser cache or the offline copy).' },
  { id: 'starter_build', label: 'Starter build', tip: 'First build of the starter design: the Pi Zero 2 W with the enclosure from the first example prompt.' },
  { id: 'starter_rebuild', label: 'Rebuild', tip: 'The same build again with the kernel warm (median of the runs).' },
  { id: 'scorecard', label: 'Scorecard', tip: 'The exact B-rep checks on the built enclosure.' },
  { id: 'analysis', label: 'Heat 3D', tip: 'The 3D heat analysis at the automatic resolution: WebGPU when the browser has it, the CPU solver otherwise.' },
];

/** The table in the roadmap: this header and its separator, then one pasted row per device. */
export const TABLE_COLUMNS = ['Date', 'Device', 'Browser / OS', 'CPU / memory', 'WebGPU', 'Kernel load s', 'Starter build s', 'Rebuild s', 'Scorecard s', 'Heat 3D s', 'Heat 3D run', 'Guess s'];
export const TABLE_HEADER = `| ${TABLE_COLUMNS.join(' | ')} |`;
export const TABLE_SEPARATOR = `| ${TABLE_COLUMNS.map(() => '---').join(' | ')} |`;

/** The starter design as a first visit makes it: the starter board and the ops of the first example prompt (rules, no model). */
export function starterDesign() {
  const P0 = starterProject();
  const lp = localPlan(STARTER.prompts[0], P0);
  if (!lp.understood || !lp.ops.length) throw new Error('the first example prompt no longer makes an enclosure');
  return { project: applyOps(P0, lp.ops, { actor: 'user' }).project, prompt: STARTER.prompts[0] };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export { median };

/** A build that is not a solid result: no bodies, or a feature that failed. Returns the reason, or '' when the build is good. */
export function buildProblem(b) {
  if (!b) return 'the kernel returned nothing';
  if (b.fatal) return String(b.fatal);
  const bad = Object.entries(b.status || {}).filter(([, s]) => s && s.ok === false);
  if (bad.length) return `feature ${bad[0][0]} failed: ${bad[0][1].error || 'no message'}`;
  if (!(b.bodies || []).length) return 'the build produced no solid';
  return '';
}

/** Quality, backend and grid of an analysis run, read from its summary rows and its own warnings (the package states them). */
export function analysisFacts(summary = [], warnings = []) {
  const row = (m) => { const r = summary.find((x) => x.metric === m); return r && Number.isFinite(r.value) ? r.value : null; };
  const res = warnings.map((w) => String(w).match(/^Resolution is automatic: (\w+)/)).find(Boolean);
  const grid = warnings.map((w) => String(w).match(/^Grid: .* for (\w+) on /)).find(Boolean);
  const solver = warnings.map((w) => String(w).match(/^Solver: ([^,]+),/)).find(Boolean);
  return {
    quality: (res && res[1]) || (grid && grid[1]) || null,
    backend: solver ? (/gpu/i.test(solver[1]) ? 'GPU' : 'CPU') : null,
    solver: solver ? solver[1] : null,
    active_voxels: row('active_voxels'), voxel_mm: row('voxel_size'), solve_s: row('solve_seconds'),
  };
}

/** The device as the page sees it. `nav` is navigator, `scr` is screen, `gpuInfo` the WebGPU adapter info (or null); `name` what the owner typed. */
export function deviceInfo({ nav = {}, scr = {}, dpr = 1, gpuInfo = null, name = '', swControlled = false } = {}) {
  const ua = String(nav.userAgent || '');
  const mobile = !!(nav.userAgentData && nav.userAgentData.mobile) || /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const gpu = gpuInfo ? [gpuInfo.vendor, gpuInfo.architecture, gpuInfo.device, gpuInfo.description].filter((x) => x && String(x).trim()).join(' ') : '';
  return {
    name: String(name || '').trim().slice(0, 60),
    class: mobile ? 'phone' : 'laptop',
    browser: browserOf(ua), ua,
    cores: Number.isFinite(nav.hardwareConcurrency) ? nav.hardwareConcurrency : null,
    memory_gb: Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null,
    screen: scr.width && scr.height ? `${scr.width}x${scr.height}@${dpr}` : null,
    webgpu: !!nav.gpu, gpu: gpu || (nav.gpu ? 'adapter info hidden' : ''),
    offline_copy: !!swControlled,
  };
}

/** "Chrome 131 / Android 14" from a user agent; the raw string stays in the JSON. */
export function browserOf(ua = '') {
  // the brand that names itself last wins over the Chrome or Safari tokens it also carries (Edge says Chrome and Edg)
  const b = ['Edg', 'OPR', 'SamsungBrowser', 'CriOS', 'FxiOS', 'Firefox', 'Chrome'].map((k) => ua.match(new RegExp(`(${k})/(\\d+)`))).find(Boolean)
    || (/Safari\//.test(ua) && ua.match(/Version\/(\d+)/) ? ['', 'Safari', ua.match(/Version\/(\d+)/)[1]] : null);
  const names = { Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Samsung Internet', CriOS: 'Chrome', FxiOS: 'Firefox' };
  const os = (ua.match(/Android [\d.]+/) || ua.match(/(iPhone|iPad); CPU (?:iPhone )?OS ([\d_]+)/) || ua.match(/Windows NT [\d.]+|Mac OS X [\d_]+|CrOS|Linux/) || [''])[0]
    .replace(/(iPhone|iPad); CPU (?:iPhone )?OS ([\d_]+)/, 'iOS $2').replace(/_/g, '.').replace('Windows NT 10.0', 'Windows 10/11').replace('Mac OS X', 'macOS');
  return [b ? `${names[b[1]] || b[1]} ${b[2]}` : 'unknown browser', os].filter(Boolean).join(' / ');
}

/**
 * Run the sequence. deps: { client, analyze(input) -> { summary, warnings }, now() -> ms, onStep(id, state, detail), rebuilds, gpu, device, runIndex, when }.
 * `client` is an OCCT client (createOcctClient in the page, createLocalClient in Node): ready(), build(project), dispose on the result.
 * Every step either has a positive time or is marked failed with its reason; a failed build stops the steps that need it. Never throws.
 */
export async function runTimings({ client, analyze, now = () => performance.now(), onStep = () => {}, rebuilds = 3, gpu = false, device = null, runIndex = 1, when = new Date() }) {
  const result = { schema: SCHEMA, when: new Date(when).toISOString(), run: runIndex, device, steps: {}, failed: {}, analysis: null, notes: [] };
  const timed = async (id, fn) => {
    onStep(id, 'running');
    const t0 = now();
    try {
      const out = await fn();
      const s = (now() - t0) / 1000;
      if (!(s > 0) || !Number.isFinite(s)) throw new Error('the clock gave no time for this step');
      result.steps[id] = s; onStep(id, 'done', s); return out;
    } catch (e) {
      const m = String((e && e.message) || e) || 'failed'; result.failed[id] = m; onStep(id, 'failed', m); return undefined;
    }
  };
  const skip = (id, why) => { result.failed[id] = why; onStep(id, 'failed', why); };
  let design;
  try { design = starterDesign(); result.prompt = design.prompt; } catch (e) { for (const s of STEPS) skip(s.id, String(e.message || e)); return finish(result); }

  const ok = await timed('kernel_load', async () => { await client.ready(); return true; });
  if (!ok) { for (const s of STEPS.slice(1)) skip(s.id, 'the kernel did not load'); return finish(result); }

  const checked = async (P) => { const b = await client.build(P); const why = buildProblem(b); if (why) { if (b && b.dispose) b.dispose(); throw new Error(why); } return b; };
  let built = await timed('starter_build', () => checked(design.project));
  if (!built) { for (const s of STEPS.slice(2)) skip(s.id, 'the starter build failed'); return finish(result); }

  // warm rebuilds: the median of `rebuilds` runs; each must be a good build too
  onStep('starter_rebuild', 'running');
  const times = []; let rebuildError = '';
  for (let i = 0; i < Math.max(1, rebuilds); i++) {
    const t0 = now();
    try { const b = await checked(design.project); times.push((now() - t0) / 1000); built.dispose && built.dispose(); built = b; } catch (e) { rebuildError = String(e.message || e); break; }
  }
  if (rebuildError || !times.length || !times.every((t) => t > 0 && Number.isFinite(t))) skip('starter_rebuild', rebuildError || 'the clock gave no time for this step');
  else { result.steps.starter_rebuild = median(times); result.rebuild_runs = times; onStep('starter_rebuild', 'done', result.steps.starter_rebuild); }

  await timed('scorecard', async () => { const c = await built.check({}); if (!c || !Array.isArray(c.checks) || !c.checks.length) throw new Error('the scorecard came back empty'); result.scorecard_passed = !!c.passed; return c; });

  // the analysis input exactly as the app's runner makes it, then the package run, timed around the whole call
  let input = null;
  try { input = prepareInput(design.project, built, { analysis: ANALYSIS_ID }); } catch (e) { skip('analysis', 'could not prepare the analysis input: ' + String(e.message || e)); }
  if (input) {
    const r = await timed('analysis', async () => { const out = await analyze(input); if (!out || !Array.isArray(out.summary) || !out.summary.length) throw new Error('the analysis returned no result'); return out; });
    if (r) {
      const facts = analysisFacts(r.summary, r.warnings || []);
      const e = etaSeconds({ id: ANALYSIS_ID, quality: 'auto', gpu, history: null });
      result.analysis = { id: ANALYSIS_ID, ...facts, guess_s: e.seconds };
    }
  }
  try { built.dispose && built.dispose(); } catch (_) { /* the worker may be gone */ }
  return finish(result);
}

function finish(result) {
  result.complete = STEPS.every((s) => Number.isFinite(result.steps[s.id]) && result.steps[s.id] > 0) && !Object.keys(result.failed).length;
  if (result.run > 1) result.notes.push('Not the first run in this tab: the kernel files came from the browser cache.');
  if (result.device && result.device.offline_copy) result.notes.push('The offline copy served the files (Forge was opened here before).');
  return result;
}

/** Seconds as the table shows them: two decimals under 10 s, one under 100 s, whole above. */
export function secText(s) {
  if (!Number.isFinite(s) || s <= 0) return '';
  return s < 10 ? s.toFixed(2) : s < 100 ? s.toFixed(1) : String(Math.round(s));
}

const cell = (x) => String(x == null || x === '' ? '-' : x).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

/** One table row for the roadmap. A failed step reads "failed", never a number. */
export function markdownRow(r) {
  const d = r.device || {}, a = r.analysis;
  const t = (id) => (r.failed && r.failed[id] ? 'failed' : secText(r.steps[id]) || 'failed');
  const run = a ? [a.quality, a.backend, Number.isFinite(a.active_voxels) ? `${a.active_voxels.toLocaleString('en')} voxels` : ''].filter(Boolean).join(', ') : (r.failed && r.failed.analysis ? 'failed' : '');
  const cpu = [Number.isFinite(d.cores) ? `${d.cores} threads` : '', Number.isFinite(d.memory_gb) ? `${d.memory_gb} GB` : ''].filter(Boolean).join(', ');
  const cells = [
    String(r.when || '').slice(0, 10),
    [d.name || '(unnamed)', d.class ? `(${d.class})` : ''].filter(Boolean).join(' '),
    d.browser, cpu, d.webgpu ? (d.gpu || 'yes') : 'no',
    t('kernel_load'), t('starter_build'), t('starter_rebuild'), t('scorecard'), t('analysis'), run,
    a && Number.isFinite(a.guess_s) ? secText(a.guess_s) : '',
  ];
  return `| ${cells.map(cell).join(' | ')} |`;
}

/** The full record, for the details under the table (and for anyone checking a row later). */
export function resultJson(r) { return JSON.stringify(r, null, 2); }

/** Cells of a markdown table row (for the tests and for checking a pasted row). */
export function rowCells(line) { return String(line).trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()); }

/** The source of the analysis Worker: the thermal-3d package bundle (examples/ext/thermal-3d/main.js) followed by this harness. */
export const WORKER_HARNESS = `
;self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === 'ping') { self.postMessage({ type: 'ready' }); return; }
  if (m.type !== 'run') return;
  try {
    const r = await runThermal3D(m.input, { progress: (p) => self.postMessage({ type: 'progress', p }), signal: { aborted: false } });
    self.postMessage({ type: 'done', summary: r.summary, warnings: (r.warnings || []).filter((w) => /^(Resolution|Grid|Solver|WebGPU)/.test(String(w))) });
  } catch (err) { self.postMessage({ type: 'error', message: String((err && err.message) || err) }); }
};
`;
