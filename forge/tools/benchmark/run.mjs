// The benchmark runner. For each board it asks a reader to design the enclosure, builds it on the B-rep kernel, runs the exact checks and
// reports pass rate, rounds and spend.
//
//   node tools/benchmark/run.mjs [--private <dir>] [--only S01,S02] [--compact 0|1|2] [--architecture sleeve|clamshell|snap|slide]
//                                [--mount din-rail|wall-mount|desk-stand] [--json] [--no-real]
//   npm run benchmark
//
// --mount adds one mount to every board with its default options: the sample package (examples/ext/<mount>) is installed into a real
// registry, run in a Worker host and expanded by the resolver, the way test_mounts.mjs does. A board then also needs every row of the
// mount to run and pass, the base to build as one valid solid, and no resolver warning. The model reader does not apply mounts, so with
// --mount it is skipped and the output says so.
//
// Readers: "rules" is the deterministic reader (the design_enclosure op: no model, no network, $0). "model" runs the design loop with a real
// model and only when a key is in the environment (ALLOY_BENCH_KEY or ANTHROPIC_API_KEY); without one it is skipped and the output says so.
// The key stays in this process: it goes to the model endpoint and nowhere else. Optional: ALLOY_BENCH_MODEL, ALLOY_BENCH_PRICE_IN and
// ALLOY_BENCH_PRICE_OUT (USD per million tokens, to price the spend), ALLOY_BENCH_ROUNDS (default 4).
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { fileURLToPath } from 'node:url';
import { makeOps } from '../../../packages/kernel/src/occt/ops.js';
import { createSession } from '../../../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../../../packages/kernel/src/occt/client.js';
import { applyOps } from '../../../packages/core/src/model.js';
import { advises } from '../../../packages/core/src/labels.js';
import { PROVIDERS } from '../../../packages/core/src/ai.js';
import { syntheticBoards, privateBoards } from './boards.mjs';

/** The mounts the benchmark can add (CC-9a): the sample template packages in examples/ext, each with its default options. */
export const MOUNTS = ['din-rail', 'wall-mount', 'desk-stand'];

const r2 = (v) => Math.round(v * 100) / 100;

/** Judge a finished check against what the board must show. Returns the reasons it failed (empty when it passed). */
export function judge(board, sc) {
  const why = [], checks = sc.checks || [], e = board.expect;
  for (const c of checks) if (!c.pass && !advises(c)) why.push(`${c.label}: ${c.detail}`);
  if (e.passed && !sc.passed && !why.length) why.push('the check did not pass');
  for (const id of e.requiredChecks || []) {
    const hit = checks.filter((x) => x.id === id || x.label === id); // exact id or exact label: a longer label that merely contains the word does not count
    if (!hit.length) why.push(`the check "${id}" did not run`);
  }
  const wall = checks.filter((c) => /wall around/.test(c.label || '')).length;
  if (wall < (e.minWallRows || 0)) why.push(`only ${wall} wall checks ran, expected at least ${e.minWallRows}`);
  return why;
}

/** What a private board's row may say: counts and ids only, never a label or detail (they carry part names and sizes). */
export const redact = (why, n) => (n ? [`${n} check${n > 1 ? 's' : ''} did not pass or did not run`] : []);

export async function makeKernel() {
  const oc = await initOC(); R.setOC(oc);
  const S = createSession(makeOps(R, oc));
  return { S, client: createLocalClient(S) };
}

/** The clamshell's own rows (E3): a clamshell run must show them, so a run that silently built a sleeve cannot pass. */
export const CLAMSHELL_REQUIRED = ['boss wall around every screw pilot', 'screw engagement', 'lip clearance between the halves', 'board held in the clamshell'];
/** The snap-fit's and the sliding lid's own rows (E4), for the same reason. */
export const SNAP_REQUIRED = ['snap hooks engage the lid', 'snap strain at assembly (estimate)', 'lip clearance between the halves', 'board held between the halves', 'two halves, one solid each'];
export const SLIDE_REQUIRED = ['slide rails hold the lid with clearance', 'lid slides out and stops', 'board held in the slide box', 'two halves, one solid each'];
const ARCH_REQUIRED = { clamshell: CLAMSHELL_REQUIRED, snap: SNAP_REQUIRED, slide: SLIDE_REQUIRED };

/**
 * Install one mount's sample package into its own registry and Worker host. Returns { name, label, ext, rows, set, resolver, stop }:
 * `rows` are the scorecard ids of every check the template declares (`<ext>:<check>`), all required; `set` is {} (default options).
 * Call stop() when done, so the Worker ends and the template is unregistered.
 */
export async function loadMount(name) {
  if (!MOUNTS.includes(name)) throw new Error(`--mount is ${MOUNTS.join(', ')}`);
  const [{ Worker }, { emptyProject }, { ExtRegistry, memoryStore }, { ExtHost }, { ExtApi }, { createResolver }, { findTemplate }, { packDir }] = await Promise.all([
    import('node:worker_threads'), import('../../../packages/core/src/model.js'), import('../../../packages/core/src/ext/registry.js'), import('../../../packages/core/src/ext/host.js'), import('../../../packages/core/src/ext/api.js'),
    import('../../../packages/core/src/ext/resolve.js'), import('../../../packages/core/src/ext/templates.js'), import('../pack-ext.mjs')]);
  const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
  const reg = new ExtRegistry({ store: memoryStore() }), kv = new Map();
  const host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get: (k) => kv.get(k), set: (k, v) => kv.set(k, v) } }) });
  const { pkg } = await reg.install(await packDir(fileURLToPath(new URL(`../../examples/ext/${name}`, import.meta.url))));
  const t = findTemplate(`${pkg.manifest.id}/${name}`);
  return { name, label: t.label, ext: t.ext, rows: (t.checks || []).map((c) => `${t.ext}:${c}`), set: {}, resolver: createResolver({ registry: reg, host }), stop: async () => { host.stopAll(); await reg.remove(pkg.manifest.id); } };
}

/**
 * The rules reader: one design_enclosure op, one build, one check. `architecture` 'clamshell' asks for the two-part case (E3).
 * `mount` (from loadMount) adds one apply_template op with mount.set; the package is expanded by mount.resolver before the build, and the
 * board must also show every row in mount.rows, a base ("Shell") that is one valid solid, and no resolver warning.
 */
export async function runRules(board, { client, compact = 0, architecture = null, mount = null }) {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
  try {
    const r = applyOps(board.build(), [{ op: 'design_enclosure', asset: 'a1', ...(compact ? { compact } : {}), ...(architecture ? { architecture } : {}) }], { actor: 'user' });
    let P = r.project, prep = null;
    const clamps = architecture === 'clamshell' && r.log.some((l) => /edge clamps/.test(l));
    if (mount) {
      P = applyOps(P, [{ op: 'apply_template', template: `${mount.ext}/${mount.name}`, ...(mount.set && Object.keys(mount.set).length ? { set: mount.set } : {}) }], { actor: 'user' }).project;
      prep = await mount.resolver.prepare(P);
    }
    const b = await client.build(prep ? prep.project : P);
    try {
      if (prep) mount.resolver.mergeStatus(b, prep, P);
      const req = [...(Object.hasOwn(ARCH_REQUIRED, architecture || '') ? ARCH_REQUIRED[architecture] : []), ...(mount ? mount.rows : [])];
      const exp = req.length ? { ...board, expect: { ...board.expect, requiredChecks: [...(board.expect.requiredChecks || []), ...req] } } : board;
      const sc = mount ? mount.resolver.mergeChecks(await b.check({}), await mount.resolver.checkRows(P, { build: b })) : await b.check({});
      const why = judge(exp, sc);
      if (mount) {
        const shell = (b.bodies || []).find((x) => x.name === 'Shell');
        if (!shell || !shell.valid || shell.solids !== 1) why.push(`the base (Shell) is not one valid solid${shell ? ` (${shell.solids} solid(s)${shell.valid ? '' : ', invalid'})` : ''}`);
        if (prep.warnings.length) why.push(`the mount was not expanded cleanly: ${prep.warnings.map((w) => w.message).join('; ')}`);
      }
      const tag = mount ? { mount: mount.name } : {};
      const out = (extra) => ({ reader: 'rules', ...extra, ...tag, pass: why.length === 0, why: board.priv ? redact(why, why.length) : why, rounds: 1, tokens: 0, estimated: false, cost: 0, ms: ms() });
      if (architecture === 'snap' || architecture === 'slide') return out({ architecture, holding: architecture === 'snap' ? 'snaps, edge clamps' : 'sliding lid, corner pads' });
      if (architecture === 'clamshell') return out({ architecture, holding: clamps ? 'edge clamps' : 'mounting holes' });
      return out(mount ? { architecture: architecture || 'sleeve' } : {});
    } finally { b.dispose(); }
  } catch (e) { return { reader: 'rules', ...(mount ? { mount: mount.name } : {}), pass: false, why: board.priv ? ['the run threw an error (details withheld for a private board)'] : ['the run threw: ' + String(e.message || e)], rounds: 1, tokens: 0, estimated: false, cost: 0, ms: ms() }; }
}

export const modelKey = (env = process.env) => env.ALLOY_BENCH_KEY || env.ANTHROPIC_API_KEY || '';

/** Prices are USD per million tokens. Both or neither; each a finite number of at least 0. Returns { prices } or { error }. */
export function readPrices(env) {
  const a = env.ALLOY_BENCH_PRICE_IN, b = env.ALLOY_BENCH_PRICE_OUT;
  if (a == null && b == null) return { prices: null };
  const pi = Number(a), po = Number(b);
  if (a == null || b == null || a === '' || b === '' || !Number.isFinite(pi) || !Number.isFinite(po) || pi < 0 || po < 0) return { error: 'ALLOY_BENCH_PRICE_IN and ALLOY_BENCH_PRICE_OUT must both be set to numbers of 0 or more (USD per million tokens)' };
  return { prices: { inPerM: pi, outPerM: po } };
}

const scrub = (text, key) => { let t = String(text); if (key && key.length >= 8) t = t.split(key).join('[key]'); return t.replace(/(sk-|x-api-key[:=]\s*)[A-Za-z0-9_-]{8,}/g, '$1[key]'); };

/** A real model through the design loop, judged by the same rules as the rules reader. `callModel` is injectable so the path runs without a key. */
export async function runModel(board, { client, key, env = process.env, callModel = null, runDesignLoop }) {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
  const fail = (why, extra = {}) => ({ reader: 'model', pass: false, why: board.priv ? ['the run failed (details withheld for a private board)'] : [scrub(why, key)], rounds: 0, tokens: 0, estimated: false, cost: null, ms: ms(), ...extra });
  const pr = readPrices(env); if (pr.error) return fail(pr.error);
  const cfg = { provider: 'anthropic', key, model: env.ALLOY_BENCH_MODEL || PROVIDERS.anthropic.model }; // the app's own default for the provider: the endpoint refuses a request with no model
  try {
    const P = board.build(); P.settings.kernel = 'occt';
    const base = callModel || (await import('../../../packages/core/src/ai.js')).callModel; let estimated = false;
    const counting = async (c, messages, signal, system, meta) => { const m = meta || {}; const out = await base(c, messages, signal, system, m); if (!m.usage) estimated = true; if (meta && m.usage) meta.usage = m.usage; return out; }; // the loop's own flag only describes its last step: note any call that came back without usage
    const r = await runDesignLoop({ project: P, occt: client, goal: board.brief, cfg, maxRounds: Number(env.ALLOY_BENCH_ROUNDS || 4), prices: pr.prices, callModel: counting }).promise;
    const why = r.ok ? judge(board, { passed: true, checks: r.checks || [] }) : [`${r.state}: ${r.reason}`]; // the loop says it succeeded; the same expectations still have to hold on its last check
    return { reader: 'model', pass: r.ok && !why.length, why: board.priv ? redact(why, why.length) : why.map((w) => scrub(w, key)), rounds: r.rounds.length, tokens: r.usage.tokens, estimated, cost: pr.prices ? r.usage.cost : null, ms: ms() };
  } catch (e) { return fail('the run threw: ' + String(e.message || e)); }
}

export function summarise(rows, reader) {
  const mine = rows.filter((r) => r.reader === reader);
  if (!mine.length) return null;
  const passed = mine.filter((r) => r.pass).length, costs = mine.map((r) => r.cost);
  return { reader, boards: mine.length, passed, rate: r2((passed / mine.length) * 100), rounds: r2(mine.reduce((a, r) => a + r.rounds, 0) / mine.length), tokens: mine.reduce((a, r) => a + r.tokens, 0), estimated: mine.some((r) => r.estimated), cost: costs.some((c) => c == null) ? null : r2(costs.reduce((a, c) => a + c, 0)) };
}

const oneLine = (v, n) => String(v).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, n);

export function formatTable(rows, { skippedModel = '', mount = null } = {}) {
  const pad = (s, n) => String(s).padEnd(n);
  const lines = [];
  for (const reader of ['rules', 'model']) {
    const mine = rows.filter((r) => r.reader === reader);
    if (!mine.length) continue;
    lines.push('', `READER: ${reader === 'rules' ? 'rules (no model, $0)' : 'real model (design loop)'}${reader === 'rules' && mount ? `, mount ${mount.name} (${mount.label}, default options)` : ''}`, `${pad('id', 4)} ${pad('board', 56)} ${pad('result', 6)} ${pad('rounds', 6)} ${pad('tokens', 9)} ${pad('spend', 9)} ${pad('ms', 6)} reason`);
    for (const r of mine) lines.push(`${pad(oneLine(r.id, 4), 4)} ${pad(oneLine(r.name, 56), 56)} ${pad(r.pass ? 'PASS' : 'FAIL', 6)} ${pad(r.rounds, 6)} ${pad((r.estimated ? '~' : '') + r.tokens, 9)} ${pad(r.cost == null ? 'n/a' : '$' + r.cost.toFixed(4), 9)} ${pad(r.ms, 6)} ${r.holding || r.mount ? `[${[r.architecture || (r.holding ? 'clamshell' : 'sleeve'), r.holding, r.mount].filter(Boolean).join(', ')}] ` : ''}${oneLine(r.why.join(' | '), 160)}`.trimEnd());
    const s = summarise(rows, reader);
    lines.push(`${reader}: ${s.passed}/${s.boards} pass (${s.rate}%), ${s.rounds} rounds on average, ${s.estimated ? '~' : ''}${s.tokens} tokens${s.estimated ? ' (~ = estimated from text length: the provider reported no usage)' : ''}, spend ${s.cost == null ? 'n/a (set ALLOY_BENCH_PRICE_IN and ALLOY_BENCH_PRICE_OUT to price it)' : '$' + s.cost.toFixed(4)}`);
  }
  if (skippedModel) lines.push('', `real-model run: SKIPPED. ${skippedModel}`);
  return lines.join('\n').replace(/^\n/, '');
}

/** 0 when every row passed, 1 when any row failed (either reader), 2 when nothing ran or the arguments were wrong. */
export const exitCode = (rows) => (!rows.length ? 2 : rows.some((r) => !r.pass) ? 1 : 0);

export async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  const known = new Set(['--private', '--only', '--compact', '--architecture', '--mount', '--json', '--no-real']);
  for (const a of argv) if (a.startsWith('--') && !known.has(a)) throw new Error(`unknown flag ${a}`);
  const arg = (n) => { const i = argv.indexOf(n); if (i < 0) return null; const v = argv[i + 1]; if (v == null || v.startsWith('--')) throw new Error(`${n} needs a value`); return v; };
  const priv = privateBoards(arg('--private') || env.ALLOY_BENCH_PRIVATE || '');
  let boards = [...syntheticBoards(), ...priv.boards];
  const only = arg('--only');
  if (only) { const ids = only.split(','), have = new Set(boards.map((b) => b.id)); for (const i of ids) if (!have.has(i)) throw new Error(`no board ${i} (have ${[...have].join(', ')})`); boards = boards.filter((b) => ids.includes(b.id)); }
  const compact = Number(arg('--compact') || 0);
  if (![0, 1, 2].includes(compact)) throw new Error('--compact is 0, 1 or 2');
  const architecture = arg('--architecture');
  if (architecture != null && !['sleeve', 'clamshell', 'snap', 'slide'].includes(architecture)) throw new Error('--architecture is sleeve, clamshell, snap or slide');
  const mountName = arg('--mount');
  if (mountName != null && !MOUNTS.includes(mountName)) throw new Error(`--mount is ${MOUNTS.join(', ')}`);
  const client = deps.client || (await makeKernel()).client;
  const rows = [];
  const mount = mountName ? await loadMount(mountName) : null;
  try { for (const b of boards) rows.push({ id: b.id, name: b.name, ...(await runRules(b, { client, compact, architecture, mount })) }); } finally { if (mount) await mount.stop(); }
  const key = argv.includes('--no-real') ? '' : modelKey(env);
  let skippedModel = '';
  if (key && mount) skippedModel = '--mount runs the rules reader only (the model reader does not apply mounts).';
  else if (key) {
    const runDesignLoop = deps.runDesignLoop || (await import('../../src/design-loop.js')).runDesignLoop;
    for (const b of boards) rows.push({ id: b.id, name: b.name, ...(await runModel(b, { client, key, env, callModel: deps.callModel || null, runDesignLoop })) });
  } else skippedModel = argv.includes('--no-real') ? 'Turned off with --no-real.' : 'No model key in the environment (set ALLOY_BENCH_KEY or ANTHROPIC_API_KEY). Only the rules reader ran.';
  if (argv.includes('--json')) console.log(JSON.stringify({ rows, ...(mount ? { mount: { name: mount.name, label: mount.label, options: 'default' } } : {}), summary: ['rules', 'model'].map((r) => summarise(rows, r)).filter(Boolean), skippedModel, privateSkipped: priv.skipped }, null, 2));
  else {
    console.log(formatTable(rows, { skippedModel, mount }));
    if (priv.boards.length) console.log(`\nprivate boards read: ${priv.boards.length} (names and numbers only are printed)`);
    for (const s of priv.skipped) console.log(`private board skipped: ${oneLine(s.file, 60)}: ${s.why}`);
  }
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then((rows) => process.exit(exitCode(rows))).catch((e) => { console.error('benchmark: ' + e.message); process.exit(2); });
}
