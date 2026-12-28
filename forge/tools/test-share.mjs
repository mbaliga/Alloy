/*
 * Runs one share of `npm test`, so the headless tests can be spread over several machines in the checks:
 *
 *   node tools/test-share.mjs 1/3
 *
 * The one list of tests stays the `test` script in package.json. This reads it, deals its test files and its
 * single commands out in turn, and runs the share asked for. test_test_share.mjs keeps the shares whole: every
 * test in exactly one of them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const testScript = () => JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).scripts.test;

export function parseShare(text) {
  const m = /^(\d+)\/(\d+)$/.exec(String(text || ''));
  const [index, total] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  if (!m || index < 1 || index > total) throw new Error('say which share to run, such as 1/3');
  return { index, total };
}

/** The commands of one share, each as the list of arguments that node gets. */
export function shareOf(script, { index, total }) {
  let turn = 0;
  const mine = () => turn++ % total === index - 1;
  const out = [];
  for (const command of script.split('&&').map((c) => c.trim()).filter(Boolean)) {
    const [program, ...args] = command.split(/\s+/);
    if (program !== 'node') throw new Error(`npm test runs "${command}", which this can't share out: only node commands`);
    if (args[0] === '--test') {
      const files = args.slice(1).filter(mine);
      if (files.length) out.push(['--test', ...files]);
    } else if (mine()) out.push(args);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const share = parseShare(process.argv[2]);
  // Every command runs even after one fails, so one report shows all that is wrong.
  let failed = 0;
  for (const args of shareOf(testScript(), share)) {
    const run = spawnSync(process.execPath, args, { cwd: path.join(HERE, '..'), stdio: 'inherit' });
    if (run.status !== 0) { failed++; console.error(`failed: node ${args.slice(0, 4).join(' ')}${args.length > 4 ? ' …' : ''}`); }
  }
  process.exit(failed ? 1 : 0);
}
