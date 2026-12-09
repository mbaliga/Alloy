// Tests for the benchmark (node --test tools/benchmark/benchmark.test.mjs). Real kernel, no mocks for geometry; the real-model path runs
// against a scripted model or a stubbed loop so no key and no network are needed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syntheticBoards, privateBoards, REQUIRED_CHECKS } from './boards.mjs';
import { judge, makeKernel, runRules, runModel, summarise, formatTable, main, modelKey, readPrices, exitCode, redact } from './run.mjs';
import { runDesignLoop } from '../../src/design-loop.js';
import { BOARDS } from '../synth-boards.mjs';

let client;
before(async () => { ({ client } = await makeKernel()); });

const okChecks = () => ({ passed: true, checks: [
  { id: 'features', label: 'No failing features', pass: true }, { id: 'bodies', label: 'Produces a valid solid body', pass: true },
  { id: 'brep_1', label: 'wall around USB >= 2.0 mm', pass: true }, { id: 'brep_2', label: 'solid bodies are valid', pass: true }] });
const GOOD = { passed: true, requiredChecks: REQUIRED_CHECKS, minWallRows: 1 };
const capture = async (fn) => { const lines = []; const log = console.log; console.log = (s) => lines.push(String(s)); try { const r = await fn(); return { r, out: lines.join('\n') }; } finally { console.log = log; } };
const withDir = (files, fn) => { const dir = mkdtempSync(join(tmpdir(), 'bench-')); try { for (const [n, c] of Object.entries(files)) writeFileSync(join(dir, n), c); return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const parts = (extra = []) => [['BOARD', [-15, 15, -9, 9, 0, 1.6]], ['CHIP', [-6, 6, -5, 5, 1.6, 2.6]], ...extra];
const scripted = (usage) => async (cfg, messages, signal, system, meta) => {
  if (usage && meta) meta.usage = usage;
  if (/Score the design/.test(system)) return '{"score": 9, "notes": ["fine"]}';
  return JSON.stringify({ explanation: 'design it', ops: [{ op: 'design_enclosure', asset: 'a1' }] });
};

test('the synthetic set is every board in synth-boards, each with a brief and the required checks', () => {
  const bs = syntheticBoards();
  assert.equal(bs.length, Object.keys(BOARDS).length);
  assert.equal(new Set(bs.map((b) => b.id)).size, bs.length, 'ids are unique');
  for (const b of bs) { assert.ok(b.brief.length > 10, b.name); assert.deepEqual(b.expect.requiredChecks, REQUIRED_CHECKS); assert.ok(b.expect.minWallRows >= 1); assert.equal(b.expect.passed, true); assert.equal(b.priv, false); }
});

test('judge: a good check passes; a failed row, a missing required check and too few wall rows all fail it', () => {
  assert.deepEqual(judge({ expect: GOOD }, okChecks()), []);
  const bad = okChecks(); bad.checks[3].pass = false; bad.passed = false;
  assert.match(judge({ expect: GOOD }, bad).join('|'), /solid bodies are valid/);
  const missing = okChecks(); missing.checks.splice(3, 1);
  assert.match(judge({ expect: GOOD }, missing).join('|'), /"solid bodies are valid" did not run/);
  assert.match(judge({ expect: { ...GOOD, minWallRows: 3 } }, okChecks()).join('|'), /only 1 wall checks ran, expected at least 3/);
  assert.match(judge({ expect: GOOD }, { passed: false, checks: okChecks().checks }).join('|'), /the check did not pass/);
});

test('judge: a required check is matched exactly, so "solid bodies are valid" cannot stand in for "bodies"', () => {
  const c = okChecks(); c.checks.splice(1, 1); // the real "bodies" row is gone; the label "solid bodies are valid" still contains the word
  assert.match(judge({ expect: GOOD }, c).join('|'), /the check "bodies" did not run/);
  const f = okChecks(); f.checks[0] = { id: 'x', label: 'No failing features at all', pass: true };
  assert.match(judge({ expect: GOOD }, f).join('|'), /the check "features" did not run/);
});

test('every synthetic board passes on the real kernel at the default size, each build is disposed, and the rules rows cost nothing', async () => {
  let built = 0, disposed = 0;
  const spy = { build: async (P, o) => { built++; const b = await client.build(P, o); const d = b.dispose; b.dispose = () => { disposed++; d(); }; return b; } };
  const rows = [];
  for (const b of syntheticBoards()) rows.push({ id: b.id, ...(await runRules(b, { client: spy })) });
  for (const r of rows) { assert.equal(r.pass, true, r.id + ': ' + r.why.join(' | ')); assert.equal(r.rounds, 1); assert.equal(r.tokens, 0); assert.equal(r.cost, 0); }
  assert.equal(rows.length, 9); assert.equal(built, 9); assert.equal(disposed, 9, 'no build is left open');
});

test('compact is passed to the rules reader: the tightest case is smaller than the default', async () => {
  const seen = [];
  const spy = { build: (P, o) => { seen.push(P); return client.build(P, o); } };
  const b = syntheticBoards().find((x) => x.id === 'S03');
  for (const compact of [0, 2]) assert.equal((await runRules(b, { client: spy, compact })).pass, true);
  const env = (P) => JSON.stringify(P.features.find((f) => f.type === 'enclosure').spec.stations);
  assert.notEqual(env(seen[0]), env(seen[1]), 'the stations differ, so the level was used');
});

test('a wrong expectation FAILS: asking for more wall rows than the board has', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09'); b.expect = { ...b.expect, minWallRows: 99 };
  const r = await runRules(b, { client }); assert.equal(r.pass, false); assert.match(r.why.join('|'), /wall checks ran/);
});

test('a board the reader cannot build is a FAIL with the reason, not a crash', async () => {
  const r = await runRules({ id: 'X', name: 'broken', expect: { passed: true }, build: () => { throw new Error('no such board'); } }, { client });
  assert.equal(r.pass, false); assert.match(r.why[0], /no such board/);
});

test('private boards: read from a folder, bad files skipped with a FIXED reason (no file snippet, no path, symlinks not followed)', () => withDir({
  'a.json': JSON.stringify({ name: 'secret-board-name', brief: 'my brief', parts: parts() }),
  'b.json': 'garbage 12.5 33.7 clientname',
  'c.json': JSON.stringify({ name: 'bad parts', parts: [['BOARD', [1, 2, 3]]] }),
  'd.json': JSON.stringify({ name: 'inverted', parts: [['BOARD', [60, 0, 30, 0, 1.6, 0]]] }),
  'e.json': JSON.stringify({ name: 'huge', parts: [['BOARD', [0, 1e300, 0, 1e300, 0, 1e300]]] }),
  'f.json': JSON.stringify({ name: 'zero', parts: [['BOARD', [0, 0, 0, 0, 0, 0]]] }),
  'g.txt': 'ignored',
}, (dir) => {
  symlinkSync('/etc/hostname', join(dir, 'link.json'));
  symlinkSync('/nonexistent/target', join(dir, 'broken.json'));
  const p = privateBoards(dir);
  assert.equal(p.boards.length, 1); assert.equal(p.boards[0].id, 'P01'); assert.equal(p.boards[0].priv, true); assert.equal(p.boards[0].brief, 'my brief');
  assert.deepEqual(p.skipped.map((s) => s.file).sort(), ['b.json', 'broken.json', 'c.json', 'd.json', 'e.json', 'f.json', 'link.json']);
  const text = JSON.stringify(p.skipped);
  assert.doesNotMatch(text, /garbage|12\.5|clientname|hostname|nonexistent|\/tmp|bench-/, 'no content, no path');
  assert.match(p.skipped.find((s) => s.file === 'b.json').why, /^is not valid JSON$/);
  assert.match(p.skipped.find((s) => s.file === 'link.json').why, /symbolic link/);
  for (const f of ['c.json', 'd.json', 'e.json', 'f.json']) assert.match(p.skipped.find((s) => s.file === f).why, /x0<x1/, f);
  assert.deepEqual(privateBoards('/nonexistent-dir-xyz').skipped, [{ file: 'private folder', why: 'folder not found' }]);
  assert.deepEqual(privateBoards('').boards, []);
}));

test('private expect can ask for MORE but never switch a guard off; a hostile name cannot forge table rows', () => withDir({
  'a.json': JSON.stringify({ name: 'loose\nS99  fake board   PASS', parts: parts(), expect: { passed: false, requiredChecks: [], minWallRows: 0 } }),
  'b.json': JSON.stringify({ name: 'strict', parts: parts(), expect: { requiredChecks: ['No failing features', 5], minWallRows: 7 } }),
  'c.json': JSON.stringify({ name: 'odd expect', parts: parts(), expect: 'abc' }),
}, (dir) => {
  const [a, b, c] = privateBoards(dir).boards;
  assert.deepEqual(a.expect, { passed: true, requiredChecks: REQUIRED_CHECKS, minWallRows: 1 }, 'defaults hold');
  assert.deepEqual(b.expect.requiredChecks, [...REQUIRED_CHECKS, 'No failing features']); assert.equal(b.expect.minWallRows, 7);
  assert.deepEqual(c.expect, { passed: true, requiredChecks: REQUIRED_CHECKS, minWallRows: 1 });
  assert.doesNotMatch(a.name, /\n/); const out = formatTable([{ id: 'P01', name: a.name, reader: 'rules', pass: true, rounds: 1, tokens: 0, cost: 0, ms: 1, why: [] }]);
  assert.equal(out.split('\n').filter((l) => /^S99/.test(l)).length, 0, 'a name cannot start a row');
}));

test('a failing private board prints counts only: no part names, labels or sizes in the table or the JSON', () => withDir({
  'a.json': JSON.stringify({ name: 'client case', parts: [['BOARD', [-900, 900, -500, 500, 0, 1.6]], ['SECRETPART', [-6, 6, -5, 5, 1.6, 40]]] }),
}, async (dir) => {
  const { r, out } = await capture(() => main(['--private', dir, '--only', 'P01', '--json', '--no-real'], {}, { client }));
  assert.equal(r[0].pass, false, 'a 1800 mm board does not fit the print volume');
  assert.match(r[0].why[0], /^\d+ checks? did not pass or did not run$/);
  assert.doesNotMatch(out, /SECRETPART|900|wall around|print volume|envelope/i);
  assert.deepEqual(redact(['x', 'y'], 2), ['2 checks did not pass or did not run']);
}));

test('real-model path: a scripted model drives the design loop on the real kernel; tokens and spend', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09');
  const priced = await runModel(b, { client, key: 'k', env: { ALLOY_BENCH_PRICE_IN: '3', ALLOY_BENCH_PRICE_OUT: '15' }, callModel: scripted({ inputTokens: 1000, outputTokens: 200 }), runDesignLoop });
  assert.equal(priced.pass, true, priced.why.join('|')); assert.ok(priced.rounds >= 1); assert.equal(priced.estimated, false);
  assert.ok(priced.tokens >= 1200 && priced.tokens % 1200 === 0, 'tokens counted from the reported usage: ' + priced.tokens);
  assert.ok(priced.cost > 0, 'priced spend');
  const unpriced = await runModel(b, { client, key: 'k', env: {}, callModel: scripted({ inputTokens: 1000, outputTokens: 200 }), runDesignLoop });
  assert.equal(unpriced.cost, null, 'no prices, no invented dollars');
  const est = await runModel(b, { client, key: 'k', env: {}, callModel: scripted(null), runDesignLoop });
  assert.equal(est.estimated, true, 'a provider that reports no usage gives estimated tokens, and the row says so');
  assert.match(formatTable([{ id: 'S09', name: 'x', ...est }]), /~\d+ +n\/a/);
  const dud = await runModel(b, { client, key: 'k', env: {}, callModel: async () => 'not json at all', runDesignLoop });
  assert.equal(dud.pass, false); assert.ok(dud.why.length && typeof dud.rounds === 'number');
});

test('real-model path: the loop reaching SUCCEEDED is not enough; the same expectations apply to its last check. cfg, key and rounds reach the loop', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09'); let seen = null;
  const stub = (rounds, checks) => (o) => { seen = o; return { promise: Promise.resolve({ ok: true, state: 'SUCCEEDED_VERIFIED', reason: '', rounds, checks, usage: { tokens: 10, cost: 0.01, estimated: false } }) }; };
  const lax = await runModel(b, { client, key: 'KEY1', env: { ALLOY_BENCH_MODEL: 'm-x', ALLOY_BENCH_ROUNDS: '2', ALLOY_BENCH_PRICE_IN: '1', ALLOY_BENCH_PRICE_OUT: '2' }, runDesignLoop: stub([{}], []) });
  assert.equal(lax.pass, false, 'no required check ran in the last round');
  assert.match(lax.why.join('|'), /did not run/);
  assert.equal(seen.cfg.provider, 'anthropic'); assert.equal(seen.cfg.key, 'KEY1'); assert.equal(seen.cfg.model, 'm-x'); assert.equal(seen.maxRounds, 2); assert.equal(seen.occt, client); assert.equal(seen.project.settings.kernel, 'occt'); assert.equal(seen.goal, b.brief);
  const real = await runModel(b, { client, key: 'k', env: {}, runDesignLoop: stub([{}], [...okChecks().checks, { id: 'brep_9', label: 'wall around PAD >= 1.0 mm', pass: true }]) });
  assert.equal(real.pass, true, real.why.join('|'));
});

test('real-model path: a thrown error is reported, and the key never appears in a row; prices must be numbers', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09');
  const boom = () => { throw new Error('401 for x-api-key: SECRETKEY-123456789 and SECRETKEY-123456789'); };
  const r = await runModel(b, { client, key: 'SECRETKEY-123456789', env: {}, runDesignLoop: boom });
  assert.equal(r.pass, false); assert.match(r.why[0], /the run threw/); assert.doesNotMatch(JSON.stringify(r), /SECRETKEY/);
  for (const bad of [{ ALLOY_BENCH_PRICE_IN: 'abc', ALLOY_BENCH_PRICE_OUT: '1' }, { ALLOY_BENCH_PRICE_IN: '3' }, { ALLOY_BENCH_PRICE_IN: '-1', ALLOY_BENCH_PRICE_OUT: '1' }, { ALLOY_BENCH_PRICE_IN: '', ALLOY_BENCH_PRICE_OUT: '1' }]) {
    assert.ok(readPrices(bad).error, JSON.stringify(bad));
    const x = await runModel(b, { client, key: 'k', env: bad, runDesignLoop: boom }); assert.equal(x.pass, false); assert.match(x.why[0], /must both be set/);
  }
  assert.deepEqual(readPrices({}), { prices: null }); assert.deepEqual(readPrices({ ALLOY_BENCH_PRICE_IN: '0', ALLOY_BENCH_PRICE_OUT: '0' }), { prices: { inPerM: 0, outPerM: 0 } });
});

test('main: no key runs the rules reader only and says so; with a key it adds the model rows; --no-real turns them off', async () => {
  assert.equal(modelKey({}), ''); assert.equal(modelKey({ ANTHROPIC_API_KEY: 'a' }), 'a'); assert.equal(modelKey({ ALLOY_BENCH_KEY: 'b', ANTHROPIC_API_KEY: 'a' }), 'b');
  const none = await capture(() => main(['--only', 'S09'], {}, { client }));
  assert.match(none.out, /READER: rules/); assert.doesNotMatch(none.out, /READER: real model/);
  assert.match(none.out, /real-model run: SKIPPED\. No model key in the environment/); assert.match(none.out, /rules: 1\/1 pass \(100%\)/);
  assert.equal(exitCode(none.r), 0);
  const withKey = await capture(() => main(['--only', 'S09'], { ALLOY_BENCH_KEY: 'k' }, { client, callModel: scripted({ inputTokens: 10, outputTokens: 5 }) }));
  assert.match(withKey.out, /READER: real model/); assert.match(withKey.out, /model: 1\/1 pass/); assert.doesNotMatch(withKey.out, /SKIPPED/);
  assert.deepEqual(withKey.r.map((x) => x.reader), ['rules', 'model']);
  const off = await capture(() => main(['--only', 'S09', '--no-real'], { ALLOY_BENCH_KEY: 'k' }, { client }));
  assert.doesNotMatch(off.out, /READER: real model/); assert.match(off.out, /Turned off with --no-real/);
});

test('main: bad arguments are errors, and the exit code is 1 when any row fails (either reader) and 2 when nothing ran', async () => {
  for (const argv of [['--only', 'S99'], ['--only'], ['--only', '--json'], ['--compact', '7'], ['--bogus']]) await assert.rejects(() => main(argv, {}, { client }), Error, argv.join(' '));
  assert.equal(exitCode([]), 2);
  assert.equal(exitCode([{ reader: 'rules', pass: true }]), 0);
  assert.equal(exitCode([{ reader: 'rules', pass: true }, { reader: 'model', pass: false }]), 1, 'a failing model row fails the run');
  assert.equal(exitCode([{ reader: 'rules', pass: false }]), 1);
});

test('summarise: pass rate, mean rounds, tokens, estimated flag and spend', () => {
  const rows = [{ reader: 'rules', pass: true, rounds: 1, tokens: 0, cost: 0 }, { reader: 'rules', pass: false, rounds: 3, tokens: 10, estimated: true, cost: 0 }];
  assert.deepEqual(summarise(rows, 'rules'), { reader: 'rules', boards: 2, passed: 1, rate: 50, rounds: 2, tokens: 10, estimated: true, cost: 0 });
  assert.equal(summarise(rows, 'model'), null);
});
