// The benchmark runner. For each board it asks a reader to design the enclosure, builds it on the B-rep kernel, runs the exact checks and
// reports pass rate, rounds and spend.
//
//   node tools/benchmark/run.mjs [--private <dir>] [--only S01,S02] [--compact 0|1|2] [--json] [--no-real]
//   npm run benchmark
//
// Readers: "rules" is the deterministic reader (the design_enclosure op: no model, no network, $0). "model" runs the design loop with a real
// model and only when a key is in the environment (ALLOY_BENCH_KEY or ANTHROPIC_API_KEY); without one it is skipped and the output says so.
// The key stays in this process: it goes to the model endpoint and nowhere else. Optional: ALLOY_BENCH_MODEL, ALLOY_BENCH_PRICE_IN and
// ALLOY_BENCH_PRICE_OUT (USD per million tokens, to price the spend), ALLOY_BENCH_ROUNDS (default 4).
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { fileURLToPath } from 'node:url';
import { makeOps } from '../../src/occt/ops.js';
import { createSession } from '../../src/occt/session.js';
import { createLocalClient } from '../../src/occt/client.js';
import { applyOps } from '../../src/model.js';
import { syntheticBoards, privateBoards } from './boards.mjs';

const r2 = (v) => Math.round(v * 100) / 100;

/** Judge a finished check against what the board must show. Returns the reasons it failed (empty when it passed). */
export function judge(board, sc) {
  const why = [], checks = sc.checks || [], e = board.expect;
  for (const c of checks) if (!c.pass) why.push(`${c.label}: ${c.detail}`);
  if (e.passed && !sc.passed && !why.length) why.push('the check did not pass');
  for (const id of e.requiredChecks || []) {
    const c = checks.find((x) => x.id === id || x.label === id || (x.label || '').toLowerCase().includes(id.toLowerCase()));
    if (!c) why.push(`the check "${id}" did not run`);
    else if (!c.pass) { /* already listed above */ }
  }
  const wall = checks.filter((c) => /wall around/.test(c.label || '')).length;
  if (wall < (e.minWallRows || 0)) why.push(`only ${wall} wall checks ran, expected at least ${e.minWallRows}`);
  return why;
}

export async function makeKernel() {
  const oc = await initOC(); R.setOC(oc);
  const S = createSession(makeOps(R, oc));
  return { S, client: createLocalClient(S) };
}

/** The rules reader: one design_enclosure op, one build, one check. */
export async function runRules(board, { client, compact = 0 }) {
  const t0 = performance.now();
  try {
    const P = applyOps(board.build(), [{ op: 'design_enclosure', asset: 'a1', ...(compact ? { compact } : {}) }], { actor: 'user' }).project;
    const b = await client.build(P);
    try {
      const sc = await b.check({});
      const why = judge(board, sc);
      return { reader: 'rules', pass: why.length === 0, rounds: 1, tokens: 0, cost: 0, ms: Math.round(performance.now() - t0), why };
    } finally { b.dispose(); }
  } catch (e) { return { reader: 'rules', pass: false, rounds: 1, tokens: 0, cost: 0, ms: Math.round(performance.now() - t0), why: ['the run threw: ' + String(e.message || e)] }; }
}

export const modelKey = (env = process.env) => env.ALLOY_BENCH_KEY || env.ANTHROPIC_API_KEY || '';

/** A real model through the design loop. `callModel` is injectable so the path can be tested without a key. */
export async function runModel(board, { client, key, env = process.env, callModel = null, runDesignLoop }) {
  const t0 = performance.now();
  const cfg = { provider: 'anthropic', key, model: env.ALLOY_BENCH_MODEL || undefined };
  if (!cfg.model) delete cfg.model;
  const prices = env.ALLOY_BENCH_PRICE_IN && env.ALLOY_BENCH_PRICE_OUT ? { inPerM: Number(env.ALLOY_BENCH_PRICE_IN), outPerM: Number(env.ALLOY_BENCH_PRICE_OUT) } : null;
  try {
    const P = board.build(); P.settings.kernel = 'occt';
    const r = await runDesignLoop({ project: P, occt: client, goal: board.brief, cfg, maxRounds: Number(env.ALLOY_BENCH_ROUNDS || 4), prices, ...(callModel ? { callModel } : {}) }).promise;
    return { reader: 'model', pass: !!r.ok, rounds: r.rounds.length, tokens: r.usage.tokens, cost: prices ? r.usage.cost : null, ms: Math.round(performance.now() - t0), why: r.ok ? [] : [`${r.state}: ${r.reason}`] };
  } catch (e) { return { reader: 'model', pass: false, rounds: 0, tokens: 0, cost: null, ms: Math.round(performance.now() - t0), why: ['the run threw: ' + String(e.message || e)] }; }
}

export function summarise(rows, reader) {
  const mine = rows.filter((r) => r.reader === reader);
  if (!mine.length) return null;
  const passed = mine.filter((r) => r.pass).length;
  const costs = mine.map((r) => r.cost);
  return { reader, boards: mine.length, passed, rate: r2((passed / mine.length) * 100), rounds: r2(mine.reduce((a, r) => a + r.rounds, 0) / mine.length), tokens: mine.reduce((a, r) => a + r.tokens, 0), cost: costs.some((c) => c == null) ? null : r2(costs.reduce((a, c) => a + c, 0)) };
}

export function formatTable(rows, { skippedModel = '' } = {}) {
  const pad = (s, n) => String(s).padEnd(n);
  const lines = [];
  for (const reader of ['rules', 'model']) {
    const mine = rows.filter((r) => r.reader === reader);
    if (!mine.length) continue;
    lines.push('', `READER: ${reader === 'rules' ? 'rules (no model, $0)' : 'real model (design loop)'}`, `${pad('id', 4)} ${pad('board', 56)} ${pad('result', 6)} ${pad('rounds', 6)} ${pad('tokens', 8)} ${pad('spend', 9)} ${pad('ms', 6)} reason`);
    for (const r of mine) lines.push(`${pad(r.id, 4)} ${pad(r.name.slice(0, 56), 56)} ${pad(r.pass ? 'PASS' : 'FAIL', 6)} ${pad(r.rounds, 6)} ${pad(r.tokens, 8)} ${pad(r.cost == null ? 'n/a' : '$' + r.cost.toFixed(4), 9)} ${pad(r.ms, 6)} ${r.why.slice(0, 1).join('')}`.trimEnd());
    const s = summarise(rows, reader);
    lines.push(`${reader}: ${s.passed}/${s.boards} pass (${s.rate}%), ${s.rounds} rounds on average, ${s.tokens} tokens, spend ${s.cost == null ? 'n/a (set ALLOY_BENCH_PRICE_IN and ALLOY_BENCH_PRICE_OUT to price it)' : '$' + s.cost.toFixed(4)}`);
  }
  if (skippedModel) lines.push('', `real-model run: SKIPPED. ${skippedModel}`);
  return lines.join('\n').replace(/^\n/, '');
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const priv = privateBoards(arg('--private') || env.ALLOY_BENCH_PRIVATE || '');
  let boards = [...syntheticBoards(), ...priv.boards];
  const only = arg('--only'); if (only) boards = boards.filter((b) => only.split(',').includes(b.id));
  const compact = Number(arg('--compact') || 0), { client } = await makeKernel();
  const rows = [];
  for (const b of boards) rows.push({ id: b.id, name: b.name, ...(await runRules(b, { client, compact })) });
  const key = argv.includes('--no-real') ? '' : modelKey(env);
  let skippedModel = '';
  if (key) {
    const { runDesignLoop } = await import('../../src/design-loop.js');
    for (const b of boards) rows.push({ id: b.id, name: b.name, ...(await runModel(b, { client, key, env, runDesignLoop })) });
  } else skippedModel = argv.includes('--no-real') ? 'Turned off with --no-real.' : 'No model key in the environment (set ALLOY_BENCH_KEY or ANTHROPIC_API_KEY). Only the rules reader ran.';
  if (argv.includes('--json')) console.log(JSON.stringify({ rows, summary: ['rules', 'model'].map((r) => summarise(rows, r)).filter(Boolean), skippedModel, privateSkipped: priv.skipped }, null, 2));
  else {
    console.log(formatTable(rows, { skippedModel }));
    if (priv.boards.length) console.log(`\nprivate boards read: ${priv.boards.length} (names and numbers only are printed)`);
    for (const s of priv.skipped) console.log(`private board skipped: ${s.file}: ${s.why}`);
  }
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then((rows) => process.exit(rows.some((r) => !r.pass && r.reader === 'rules') ? 1 : 0)).catch((e) => { console.error(e); process.exit(2); });
}
