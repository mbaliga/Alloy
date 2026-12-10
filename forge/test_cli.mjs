// Tests for the command line (node --test test_cli.mjs): argument errors and exit codes, a full run on a synthetic STEP board with the real kernel
// (STEP, 3MF, scorecard and report per variant, no browser, no noise on stdout), the rules reader's size words and cap, and the model path with an
// injected loop (the key reaches the loop and never a file or the output).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { main, parseArgs, rulesLevels, UsageError, modelKey } from './cli/run.mjs';
import { syntheticAssemblyStep } from './tools/synth-assembly.mjs';

let work, boardPath;
before(async () => {
  const oc = await initOC(); R.setOC(oc);
  work = mkdtempSync(join(tmpdir(), 'alloy-cli-'));
  boardPath = join(work, 'board.step'); writeFileSync(boardPath, await syntheticAssemblyStep(R));
  writeFileSync(join(work, 'brief.md'), 'A case for this board.\n');
  writeFileSync(join(work, 'tight.md'), 'Make it super compact.\n');
  writeFileSync(join(work, 'junk.step'), 'this is not a STEP file');
  writeFileSync(join(work, 'board.txt'), 'x');
});
process.on('exit', () => { try { rmSync(work, { recursive: true, force: true }); } catch (_) { /* gone */ } });

const run = async (argv, deps = {}) => { const out = [], err = []; const code = await main(argv, { log: (s) => out.push(String(s)), err: (s) => err.push(String(s)), ...deps }); return { code, out: out.join('\n'), err: err.join('\n') }; };

test('parseArgs: the documented command parses; every mistake is a usage error with a plain message', () => {
  assert.deepEqual(parseArgs(['run', '--board', 'b.step', '--brief', 'x.md', '--variants', '3', '--out', 'o']), { cmd: 'run', board: 'b.step', brief: 'x.md', variants: 3, out: 'o' });
  assert.equal(parseArgs(['run', '--board', 'b.step', '--out', 'o']).variants, 1, 'one variant by default');
  assert.equal(parseArgs([]).cmd, 'help'); assert.equal(parseArgs(['--help']).cmd, 'help');
  const bad = (a, re) => assert.throws(() => parseArgs(a), (e) => e instanceof UsageError && re.test(e.message), a.join(' '));
  bad(['go'], /unknown command "go"/); bad(['run', '--board', 'b.step'], /needs --out/); bad(['run', '--out', 'o'], /needs --board/);
  bad(['run', '--board'], /--board needs a value/); bad(['run', '--board', '--out', 'o'], /--board needs a value/); bad(['run', '--bogus', '1'], /unknown flag --bogus/);
  for (const v of ['0', '13', '2.5', 'abc', '-1']) bad(['run', '--board', 'b', '--out', 'o', '--variants', v], /--variants is a whole number from 1 to 12/);
});

test('exit 2 and a plain message, with nothing written, for a missing board, a wrong extension, junk that is not STEP, and a missing brief', async () => {
  const out = join(work, 'never');
  for (const [argv, re] of [
    [['run', '--board', join(work, 'nope.step'), '--out', out], /the board not found/],
    [['run', '--board', join(work, 'board.txt'), '--out', out], /must be a step|stp/i],
    [['run', '--board', join(work, 'junk.step'), '--out', out], /could not read the board as STEP/],
    [['run', '--board', boardPath, '--brief', join(work, 'nobrief.md'), '--out', out], /the brief not found/],
    [['run', '--board', work, '--out', out], /is not a file/],
    [['go'], /unknown command/],
  ]) { const r = await run(argv); assert.equal(r.code, 2, argv.join(' ')); assert.match(r.err, re, r.err); }
  assert.equal(existsSync(join(out, 'summary.json')), false);
});

test('help and tools print and exit 0', async () => {
  const h = await run(['--help']); assert.equal(h.code, 0); assert.match(h.out, /alloy-forge run --board/);
  const t = await run(['tools']); assert.equal(t.code, 0); for (const n of ['read_board', 'apply_ops', 'build', 'check', 'render', 'export']) assert.match(t.out, new RegExp(n));
  const j = JSON.parse((await run(['tools', '--json'])).out); assert.equal(j.length, 7); assert.ok(j.every((x) => x.input && x.input.type === 'object'));
});

test('alloy-forge run --board --brief --variants 3 --out: STEP, 3MF, scorecard and report per variant, no browser, nothing on stdout from the kernel', async () => {
  const out = join(work, 'out3'); const wrote = []; const w = process.stdout.write;
  process.stdout.write = (s) => { wrote.push(String(s)); return true; };
  let r; try { r = await run(['run', '--board', boardPath, '--brief', join(work, 'brief.md'), '--variants', '3', '--out', out], { env: {} }); } finally { process.stdout.write = w; }
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(wrote.filter((s) => /Transferring Shape|WorkSession|Step File Name/.test(s)).length, 0, 'the kernel prints nothing');
  const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  assert.equal(sum.reader, 'rules'); assert.equal(sum.requested, 3); assert.equal(sum.variants.length, 3); assert.equal(sum.passed, true); assert.equal(sum.best, 1);
  assert.match(sum.notes.join(' '), /No model key.*not a model/);
  assert.match(r.out, /rules reader: 3 of 3 variants pass every hard check; best: #1/);
  assert.deepEqual(sum.variants.map((v) => v.level), [0, 1, 2], 'no size word in the brief, so the default order');
  for (let i = 1; i <= 3; i++) {
    const dir = join(out, 'variant-' + i), files = readdirSync(dir).sort();
    assert.deepEqual(files, ['board.3mf', 'board.step', 'board_report.html', 'board_scorecard.json'], dir);
    assert.match(readFileSync(join(dir, 'board.step')).subarray(0, 20).toString(), /ISO-10303-21/);
    assert.equal(readFileSync(join(dir, 'board.3mf')).subarray(0, 2).toString(), 'PK');
    const sc = JSON.parse(readFileSync(join(dir, 'board_scorecard.json'), 'utf8')); assert.equal(sc.passed, true); assert.ok(sc.checks.some((c) => c.label === 'solid bodies are valid' && c.pass), 'validity is in the scorecard');
    const html = readFileSync(join(dir, 'board_report.html'), 'utf8'); assert.match(html, /<!doctype html>/i); assert.equal((html.match(/data:image\/svg\+xml/g) || []).length, 4);
    assert.doesNotMatch(html, /<script|https?:\/\//i, 'the report is one offline page');
  }
});

test('the rules reader: size words in the brief set the order, three sizes at most (and says so), one variant by default', async () => {
  assert.deepEqual(rulesLevels('', 3), [0, 1, 2]); assert.deepEqual(rulesLevels('super compact', 3), [2, 0, 1]); assert.deepEqual(rulesLevels('compact', 2), [1, 0]); assert.deepEqual(rulesLevels('', 1), [0]);
  const out = join(work, 'out5'); const r = await run(['run', '--board', boardPath, '--brief', join(work, 'tight.md'), '--variants', '5', '--out', out], { env: {} });
  const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  assert.equal(sum.variants.length, 3); assert.equal(sum.requested, 5); assert.equal(sum.variants[0].level, 2); assert.match(sum.notes.join(' '), /3 sizes at most, so 5 variants became 3/); assert.match(r.out, /note: The rules reader makes 3 sizes/);
  const one = join(work, 'out1'); const r1 = await run(['run', '--board', boardPath, '--out', one], { env: {} });
  assert.equal(r1.code, 0); assert.deepEqual(readdirSync(one).sort(), ['summary.json', 'variant-1']);
});

test('with a key the design loop makes the variants (injected here); the key reaches the loop and never a file or the output', async () => {
  const KEY = 'sk-test-SECRET-0123456789'; let seen = null;
  const runVariants = async (o) => { seen = o; return [{ index: 0, ok: true, project: null, rounds: [{}, {}], usage: { tokens: 321 } }, { index: 1, ok: false, project: null, rounds: [{}], usage: { tokens: 10 } }]; };
  const out = join(work, 'outm'); const r = await run(['run', '--board', boardPath, '--brief', join(work, 'brief.md'), '--variants', '2', '--out', out], { env: { ANTHROPIC_API_KEY: KEY, ALLOY_FORGE_MODEL: 'm-1', ALLOY_FORGE_ROUNDS: '3' }, runVariants });
  assert.equal(seen.cfg.key, KEY); assert.equal(seen.cfg.provider, 'anthropic'); assert.equal(seen.cfg.model, 'm-1'); assert.equal(seen.n, 2); assert.equal(seen.maxRounds, 3);
  assert.equal(seen.project.settings.kernel, 'occt'); assert.match(seen.goal, /A case for this board/); assert.ok(seen.project.assets.a1);
  const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')); assert.equal(sum.reader, 'model'); assert.equal(sum.variants[0].rounds, 2); assert.equal(sum.variants[0].tokens, 321); assert.deepEqual(sum.notes, []);
  const all = [r.out, r.err, ...readdirSync(out, { recursive: true }).filter((f) => /\.(json|html)$/.test(f)).map((f) => readFileSync(join(out, f), 'utf8'))].join('\n');
  assert.equal(all.includes(KEY), false, 'the key is nowhere in what was written or printed');
  assert.equal(modelKey({}), ''); assert.equal(modelKey({ ANTHROPIC_API_KEY: 'a' }), 'a'); assert.equal(modelKey({ ALLOY_FORGE_KEY: 'b', ANTHROPIC_API_KEY: 'a' }), 'b');
});

test('exit 1 when no variant passes every hard check: a board whose enclosure cannot be built says why in the summary', async () => {
  const out = join(work, 'outfail'); const r = await run(['run', '--board', boardPath, '--out', out], { env: {}, kernelOverride: await (async () => {
    const { client, occt } = await (await import('./cli/run.mjs')).__kernelForTest(); return { client: { build: async () => { throw new Error('kernel out of memory'); } }, occt };
  })() });
  assert.equal(r.code, 1); const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  assert.equal(sum.passed, false); assert.equal(sum.best, null); assert.equal(sum.variants[0].built, false); assert.match(JSON.stringify(sum.variants[0].failing), /kernel out of memory/); assert.match(r.out, /best: none/);
});

test('a STEP export that fails fails the variant (the STEP is the main deliverable), and the console says so', async () => {
  const out = join(work, 'outstep'); const { client, occt } = await (await import('./cli/run.mjs')).__kernelForTest();
  const wrap = { build: async (...a) => { const b = await client.build(...a); return new Proxy(b, { get: (t, k) => (k === 'stepBlob' ? async () => { throw new Error('step writer failed'); } : t[k]) }); } };
  const r = await run(['run', '--board', boardPath, '--out', out], { env: {}, kernelOverride: { client: wrap, occt } });
  assert.equal(r.code, 1); const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  assert.equal(sum.variants[0].passed, false); assert.ok(sum.variants[0].failed.includes('step export')); assert.match(r.out, /FAIL \(.*step export/); assert.match(JSON.stringify(sum.variants[0].notes), /step writer failed/);
});

test('--out is cleaned of the last run\'s variant folders and summary, so stale files never pass for fresh ones; other files are left alone', async () => {
  const out = join(work, 'outstale'); writeFileSync(join(work, 'keep.txt'), 'x');
  await run(['run', '--board', boardPath, '--variants', '3', '--out', out], { env: {} }); writeFileSync(join(out, 'mine.txt'), 'keep me');
  await run(['run', '--board', boardPath, '--variants', '1', '--out', out], { env: {} });
  assert.deepEqual(readdirSync(out).sort(), ['mine.txt', 'summary.json', 'variant-1']);
});

test('with a key the provider rejects, the failure says why instead of "the build failed"', async () => {
  const runVariants = async () => [{ index: 0, ok: false, error: 'the model endpoint answered 401: bad key', rounds: [{}], usage: { tokens: 0 }, project: null }];
  const out = join(work, 'outkey'); const r = await run(['run', '--board', boardPath, '--out', out], { env: { ANTHROPIC_API_KEY: 'sk-test-0123456789' }, runVariants });
  assert.equal(r.code, 1); const sum = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')); assert.match(JSON.stringify(sum.variants[0].notes), /model loop: the model endpoint answered 401/);
});

test('with a key and no model named, the loop gets the app\'s default model for the provider (the endpoint refuses a request with none)', async () => {
  let seen = null; const runVariants = async (o) => { seen = o; return []; };
  await run(['run', '--board', boardPath, '--out', join(work, 'outdef')], { env: { ANTHROPIC_API_KEY: 'sk-test-0123456789' }, runVariants });
  assert.equal(seen.cfg.model, 'claude-sonnet-5-5');
});
