// Tests for the benchmark (node --test tools/benchmark/benchmark.test.mjs). Real kernel, no mocks for geometry; the real-model path runs
// against a scripted model so no key and no network are needed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syntheticBoards, privateBoards, REQUIRED_CHECKS } from './boards.mjs';
import { judge, makeKernel, runRules, runModel, summarise, formatTable, main, modelKey } from './run.mjs';
import { runDesignLoop } from '../../src/design-loop.js';
import { BOARDS } from '../synth-boards.mjs';

let client;
before(async () => { ({ client } = await makeKernel()); });

const okChecks = () => ({ passed: true, checks: [
  { id: 'features', label: 'No failing features', pass: true }, { id: 'bodies', label: 'Produces a valid solid body', pass: true },
  { id: 'brep_1', label: 'wall around USB >= 2.0 mm', pass: true }, { id: 'brep_2', label: 'solid bodies are valid', pass: true }] });

test('the synthetic set is every board in synth-boards, each with a brief and the required checks', () => {
  const bs = syntheticBoards();
  assert.equal(bs.length, Object.keys(BOARDS).length);
  assert.equal(new Set(bs.map((b) => b.id)).size, bs.length, 'ids are unique');
  for (const b of bs) { assert.ok(b.brief.length > 10, b.name); assert.deepEqual(b.expect.requiredChecks, REQUIRED_CHECKS); assert.ok(b.expect.minWallRows >= 1); assert.equal(b.expect.passed, true); }
});

test('judge: a good check passes; a failed row, a missing required check and too few wall rows all fail it', () => {
  const b = { expect: { passed: true, requiredChecks: REQUIRED_CHECKS, minWallRows: 1 } };
  assert.deepEqual(judge(b, okChecks()), []);
  const bad = okChecks(); bad.checks[3].pass = false; bad.passed = false;
  assert.match(judge(b, bad).join('|'), /solid bodies are valid/);
  const missing = okChecks(); missing.checks.splice(3, 1);
  assert.match(judge(b, missing).join('|'), /"solid bodies are valid" did not run/);
  assert.match(judge({ expect: { ...b.expect, minWallRows: 3 } }, okChecks()).join('|'), /only 1 wall checks ran, expected at least 3/);
  const failedButTrue = { passed: false, checks: okChecks().checks };
  assert.match(judge(b, failedButTrue).join('|'), /did not pass/);
});

test('rules reader: the thin board and the corner-origin board pass on the real kernel, with rounds 1 and no spend', async () => {
  for (const id of ['S09', 'S08']) {
    const b = syntheticBoards().find((x) => x.id === id), r = await runRules(b, { client });
    assert.equal(r.pass, true, b.name + ': ' + r.why.join(' | '));
    assert.equal(r.rounds, 1); assert.equal(r.tokens, 0); assert.equal(r.cost, 0);
  }
});

test('a wrong expectation FAILS: asking for more wall rows than the board has', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09'); b.expect = { ...b.expect, minWallRows: 99 };
  const r = await runRules(b, { client }); assert.equal(r.pass, false); assert.match(r.why.join('|'), /wall checks ran/);
});

test('a board the reader cannot build is a FAIL with the reason, not a crash', async () => {
  const r = await runRules({ id: 'X', name: 'broken', expect: { passed: true }, build: () => { throw new Error('no such board'); } }, { client });
  assert.equal(r.pass, false); assert.match(r.why[0], /no such board/);
});

test('private boards come from a folder outside the repo; bad files are skipped with a reason; nothing else is printed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-')); try {
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ name: 'secret-board-name', parts: [['BOARD', [-15, 15, -9, 9, 0, 1.6]], ['CHIP', [-6, 6, -5, 5, 1.6, 2.6]]] }));
    writeFileSync(join(dir, 'b.json'), '{not json');
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ name: 'bad parts', parts: [['BOARD', [1, 2, 3]]] }));
    writeFileSync(join(dir, 'd.txt'), 'ignored');
    const p = privateBoards(dir);
    assert.equal(p.boards.length, 1); assert.equal(p.boards[0].id, 'P01'); assert.equal(p.skipped.length, 2);
    assert.ok(p.skipped.some((s) => s.file === 'b.json') && p.skipped.some((s) => /x0,x1/.test(s.why)));
    const r = await runRules(p.boards[0], { client }); assert.equal(r.pass, true, r.why.join('|'));
    const out = formatTable([{ id: 'P01', name: 'secret-board-name', ...r }]);
    assert.doesNotMatch(out, /-15|1\.6\]|CHIP/, 'no geometry in the output');
    assert.deepEqual(privateBoards('/nonexistent-dir-xyz').skipped.map((s) => s.why), ['folder not found']);
    assert.deepEqual(privateBoards('').boards, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('real-model path: a scripted model drives the design loop on the real kernel; rounds and tokens are counted, spend is priced only when prices are set', async () => {
  const b = syntheticBoards().find((x) => x.id === 'S09');
  const model = async (cfg, messages, signal, system, meta) => {
    if (meta) meta.usage = { inputTokens: 1000, outputTokens: 200 };
    if (/Score the design/.test(system)) return '{"score": 9, "notes": ["fine"]}';
    return JSON.stringify({ explanation: 'design it', ops: [{ op: 'design_enclosure', asset: 'a1' }] });
  };
  assert.equal(cfg0().provider, 'anthropic');
  const priced = await runModel(b, { client, key: 'k', env: { ALLOY_BENCH_PRICE_IN: '3', ALLOY_BENCH_PRICE_OUT: '15' }, callModel: model, runDesignLoop });
  assert.equal(priced.pass, true, priced.why.join('|')); assert.ok(priced.rounds >= 1); assert.ok(priced.tokens >= 1200 && priced.tokens % 1200 === 0, 'tokens counted from the usage the model reports: ' + priced.tokens);
  assert.ok(priced.cost > 0, 'priced spend');
  const unpriced = await runModel(b, { client, key: 'k', env: {}, callModel: model, runDesignLoop });
  assert.equal(unpriced.cost, null, 'no prices, no invented dollars');
  const dud = await runModel(b, { client, key: 'k', env: {}, callModel: async () => 'not json at all', runDesignLoop });
  assert.equal(dud.pass, false, 'a model that returns nothing usable fails');
});
function cfg0() { return { provider: 'anthropic' }; }

test('no key: main runs the rules reader only and says the real-model run was skipped; a key is read from the environment only', async () => {
  assert.equal(modelKey({}), ''); assert.equal(modelKey({ ANTHROPIC_API_KEY: 'a' }), 'a'); assert.equal(modelKey({ ALLOY_BENCH_KEY: 'b', ANTHROPIC_API_KEY: 'a' }), 'b');
  const lines = []; const log = console.log; console.log = (s) => lines.push(String(s));
  try { await main(['--only', 'S09'], {}); } finally { console.log = log; }
  const out = lines.join('\n');
  assert.match(out, /READER: rules/); assert.doesNotMatch(out, /READER: real model/);
  assert.match(out, /real-model run: SKIPPED\. No model key in the environment/);
  assert.match(out, /rules: 1\/1 pass \(100%\)/);
});

test('summarise: pass rate, mean rounds, tokens and spend', () => {
  const rows = [{ reader: 'rules', pass: true, rounds: 1, tokens: 0, cost: 0 }, { reader: 'rules', pass: false, rounds: 3, tokens: 10, cost: 0 }];
  assert.deepEqual(summarise(rows, 'rules'), { reader: 'rules', boards: 2, passed: 1, rate: 50, rounds: 2, tokens: 10, cost: 0 });
  assert.equal(summarise(rows, 'model'), null);
});
