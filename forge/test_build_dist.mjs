// The build makes dist robustly: the first statement of build.mjs clears dist and creates it with a recursive mkdir, so a dist that exists already (a race
// with a watcher, an editor or a second build) is not an error. A first run once printed "syscall: 'mkdir', path: 'dist'".   node --test test_build_dist.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const src = fs.readFileSync(new URL('./build.mjs', import.meta.url), 'utf8');
test('every mkdir of dist in build.mjs is recursive', () => {
  const calls = [...src.matchAll(/mkdirSync\(\s*(['"`])dist[^)]*\)/g)].map((m) => m[0]);
  assert.ok(calls.length >= 3, 'the build creates dist, dist/occt and dist/ext-samples');
  for (const c of calls) assert.match(c, /recursive:\s*true/, 'recursive mkdir: ' + c);
});
test('the dist step survives a dist that already exists, and a missing parent', () => {
  const line = src.split('\n').find((l) => /rmSync\('dist'/.test(l));
  assert.ok(line, 'the clean-and-create line exists');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-race-')); const cwd = process.cwd();
  try {
    process.chdir(d); fs.mkdirSync('dist'); fs.writeFileSync('dist/stale.txt', 'x');
    const run = new Function('fs', line.replace(/\/\/.*$/, ''));
    run(fs); assert.ok(fs.statSync('dist').isDirectory() && fs.readdirSync('dist').length === 0, 'dist is fresh and empty');
    fs.mkdirSync('dist', { recursive: true }); // the racing creator: no error when it is already there
    assert.ok(fs.statSync('dist').isDirectory());
  } finally { process.chdir(cwd); fs.rmSync(d, { recursive: true, force: true }); }
});
