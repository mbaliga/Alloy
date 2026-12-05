// Regenerate analysis-validation/benchmark/register-benchmark.json DELIBERATELY: `node analysis-validation/gen-register-benchmark.mjs --write`.
// Without --write it only prints what a run gives and how it differs from the stored file (nothing is written). It is never run by the tests or by CI:
// a regression is meant to FAIL until a person has looked at the difference and decided the new register is right (say so in the commit message).
// The tolerances come from register-benchmark.mjs; this script does not change them.
import fs from 'node:fs';
import { runReference, snapshotOf, compareRegister, TOLERANCES, SCHEMA } from './register-benchmark.mjs';
import { loadDeps } from './register-benchmark-deps.mjs';

const FILE = new URL('./benchmark/register-benchmark.json', import.meta.url), write = process.argv.includes('--write');
const deps = await loadDeps();
let out;
try {
  const run = await runReference(deps);
  const stored = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
  if (stored) { const c = compareRegister(stored, run.entries); console.log(c.ok ? 'the stored register matches this run within tolerance' : 'DIFFERENCES from the stored register:\n  ' + c.problems.join('\n  ')); }
  else console.log('no stored register yet');
  for (const e of run.entries) console.log(`${e.key}: ${e.flags.length} flags (${e.validity})`);
  out = { schema: SCHEMA, reference: 'generic PCB-enclosure demo template (invented board and parts) with a cross-bolt clamp onto a 3 mm steel rail, PETG, handheld-light placeholder duty, CPU draft quality. No rail-mount template exists in forge/templates, so the benchmark is built on the demo template. Every number is invented or typical; every result is an estimate.',
    tolerances: { ...TOLERANCES }, analyses: snapshotOf(run.entries), generated: { by: 'analysis-validation/gen-register-benchmark.mjs', note: 'regenerated deliberately; the diff of this file is the review' } };
  if (write) { fs.mkdirSync(new URL('./benchmark/', import.meta.url), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n'); console.log(`written ${FILE.pathname} (${run.seconds.toFixed(0)} s of analysis)`); }
  else console.log('not written (pass --write to store this register)');
} finally { for (const h of deps.hosts) h.stopAll(); }
process.exit(0);
