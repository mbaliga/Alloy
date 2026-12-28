import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./forge-browser-smoke.mjs', import.meta.url));
const passingScripts = {
  'test_ui_point.mjs': 'console.log("ok test_ui_point: completed");',
  'test_ui_modelling.mjs': 'console.log("test_ui_modelling: ok");',
  'test_ui_assembly.mjs': 'console.log("ok test_ui_assembly: completed");',
  'test_ui_phone.mjs': 'console.log("ok test_ui_phone: completed");',
  'test_ui_draft_sketch.mjs': 'console.log("ok test_ui_draft_sketch: completed");',
};

function runSmoke(t, scripts = {}, githubActions = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'forge-browser-smoke-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries({ ...passingScripts, ...scripts })) {
    writeFileSync(join(cwd, name), source);
  }
  const result = spawnSync(process.execPath, [runner], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: githubActions },
  });
  assert.ifError(result.error);
  return result;
}

test('point-and-improve, modelling, assembly and phone must all complete', (t) => {
  const result = runSmoke(t);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ok test_ui_point: completed/);
  assert.match(result.stdout, /test_ui_modelling: ok/);
  assert.match(result.stdout, /ok test_ui_assembly: completed/);
  assert.match(result.stdout, /ok test_ui_phone: completed/);
});

test('a zero-exit Playwright skip fails the check and the remaining scripts still run', (t) => {
  const result = runSmoke(t, {
    'test_ui_point.mjs': 'console.log("SKIP test_ui_point: Playwright is not available.");',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /test_ui_point\.mjs.*completion/);
  assert.match(result.stdout, /ok test_ui_phone: completed/);
});

test('a failure after a completion message still fails the check', (t) => {
  const result = runSmoke(t, {
    'test_ui_modelling.mjs': `${passingScripts['test_ui_modelling.mjs']} process.exitCode = 7;`,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /test_ui_modelling\.mjs.*7/);
});

test('one script cannot satisfy another script’s completion check', (t) => {
  const result = runSmoke(t, { 'test_ui_assembly.mjs': passingScripts['test_ui_phone.mjs'] });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /test_ui_assembly\.mjs.*completion/);
});

test('GitHub receives the failing script and escaped diagnostic as one annotation', (t) => {
  const result = runSmoke(t, {
    'test_ui_phone.mjs': 'console.error("AssertionError: target has 100% overlap\\nviewport: 390x844"); process.exitCode = 1;',
  }, 'true');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^::error file=forge\/test_ui_phone\.mjs::test_ui_phone\.mjs: exited with status 1%0AAssertionError: target has 100%25 overlap%0Aviewport: 390x844$/m);
  assert.match(result.stderr, /AssertionError: target has 100% overlap/);
});
