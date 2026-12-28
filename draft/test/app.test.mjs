// The built app installs on iPhone, iPad and Android: the shared check of packages/pwa, run on a fresh build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkApp } from '../../packages/pwa/tools/check-app.mjs';

test('the build is an app that can be installed and run offline', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-build-'));
  try {
    execFileSync(process.execPath, ['build.mjs'], { env: { ...process.env, OUT: out }, stdio: 'pipe' });
    assert.deepEqual(checkApp(out, { app: 'alloy-draft' }), []);
    const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.webmanifest'), 'utf8'));
    assert.deepEqual([m.name, m.short_name, m.id], ['Alloy Draft', 'Draft', './'], 'the id must never change: a new id is a second app on every device');
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
