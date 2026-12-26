/* The shares of `npm test` (tools/test-share.mjs): together they hold every test, and none twice. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseShare, shareOf, testScript } from './tools/test-share.mjs';

const names = (commands) => commands.flatMap((args) => (args[0] === '--test' ? args.slice(1) : [args.join(' ')]));

test('the shares together run everything npm test runs, each once', () => {
  const all = names(shareOf(testScript(), { index: 1, total: 1 }));
  assert.ok(all.length > 150, `${all.length} tests`);
  for (const total of [2, 3, 4]) {
    const dealt = Array.from({ length: total }, (_, i) => names(shareOf(testScript(), { index: i + 1, total }))).flat();
    assert.deepEqual([...dealt].sort(), [...all].sort());
  }
});

test('the checks run every share there is', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/forge.yml', import.meta.url), 'utf8');
  const shares = /share: \[([\d, ]+)\]/.exec(yml)[1].split(',').map(Number);
  const total = Number(/test-share\.mjs \$\{\{ matrix\.share \}\}\/(\d+)/.exec(yml)[1]);
  assert.deepEqual(shares, Array.from({ length: total }, (_, i) => i + 1));
});

test('a share that does not exist is refused, and so is a command that is not node', () => {
  for (const bad of ['', '0/3', '4/3', 'x']) assert.throws(() => parseShare(bad), /1\/3/);
  assert.throws(() => shareOf('node a.mjs && make b', { index: 1, total: 1 }), /make b/);
});
