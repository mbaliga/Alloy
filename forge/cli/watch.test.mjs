import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./alloy-forge.mjs', import.meta.url));
const fixture = (ext) => readFile(new URL(`../fixtures/idf/demo.${ext}`, import.meta.url), 'utf8');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
async function until(description, check, child) {
  const limit = Date.now() + 60_000;
  while (Date.now() < limit) {
    let value;
    try { value = await check(); } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    if (value) return value;
    if (child.exitCode !== null) break;
    await delay(100);
  }
  assert.fail(`Did not observe ${description} (CLI exit: ${child.exitCode})`);
}

test('CLI watch rebuilds after edits to either IDF companion and recovers after an invalid save', { timeout: 180_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'alloy-idf-watch-'));
  const board = join(directory, 'demo.emn'), library = join(directory, 'demo.emp'), out = join(directory, 'out');
  const [emn, emp] = await Promise.all([fixture('emn'), fixture('emp')]);
  await Promise.all([writeFile(board, emn), writeFile(library, emp)]);
  const child = spawn(process.execPath, [cli, 'run', '--board', board, '--out', out, '--watch'], {
    env: { ...process.env, ALLOY_FORGE_KEY: '', ANTHROPIC_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'close');
  t.after(async () => {
    child.kill('SIGTERM');
    await stopped;
    await rm(directory, { recursive: true, force: true });
  });
  let stderr = '', stdout = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  const summary = () => readJson(join(out, 'summary.json'));
  const first = await until('first IDF build', async () => (await summary()).variants.length && summary(), child);
  assert.equal(first.reader, 'rules');
  assert.equal(first.variants[0].built, true, stdout + stderr);

  await writeFile(board, 'incomplete');
  await until('visible import error', () => stderr.includes('IDF'), child);
  const stale = await summary();
  assert.equal(stale.stale, true);
  assert.equal(stale.passed, false);
  assert.equal(stale.best, null);

  const changed = emn.replace('15 14 0.5 90', '17 14 0.5 90');
  await writeFile(board + '.new', changed);
  await rename(board + '.new', board);
  const second = await until('rebuilt enclosure after an atomic board save', async () => {
    const s = await summary();
    return s.boardDiff?.moved.some(({ refdes }) => refdes === 'U1') && !s.stale && s;
  }, child);
  assert.equal(second.variants[0].built, true);
  assert.match(stdout, /U1.*moved/i);

  await writeFile(library, emp.replace('THOU 100', 'THOU 120'));
  const third = await until('rebuilt enclosure after a library save', async () => {
    const s = await summary();
    return s.boardDiff?.modified.includes('U1') && s.boardDiff.moved.length === 0 && !s.stale && s;
  }, child);
  assert.equal(third.variants[0].built, true);
  assert.match(stdout, /U1.*changed/i);
});

test('a watch started over prior output flags an invalid input and exits nonzero', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'alloy-idf-stale-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const board = join(directory, 'demo.emn'), summary = join(directory, 'summary.json');
  await Promise.all([
    writeFile(board, 'incomplete'),
    writeFile(join(directory, 'demo.emp'), await fixture('emp')),
    writeFile(summary, JSON.stringify({ board: 'demo.emn', passed: true, best: 1, variants: [{}] })),
  ]);
  const child = spawn(process.execPath, [cli, 'run', '--board', board, '--out', directory, '--watch'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const stopped = once(child, 'close');
  t.after(async () => { child.kill('SIGTERM'); await stopped; });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  await until('visible import error', () => stderr.includes('IDF'), child);
  const stale = await readJson(summary);
  assert.equal(stale.stale, true);
  assert.equal(stale.passed, false);
  child.kill('SIGTERM');
  assert.deepEqual(await stopped, [2, null]);
});
