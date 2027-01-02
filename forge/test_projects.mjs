// The words of a recent project, and that a replaced one is put away before the new one comes. node --test test_projects.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shelfLine } from './src/projects-ui.js';

test('a recent project says what is in it, how large it is and when it was put away', () => {
  const now = new Date(2026, 11, 25, 18, 0).getTime();
  assert.match(shelfLine({ info: '3 steps', bytes: 412000, at: new Date(2026, 11, 25, 9, 5).getTime() }, now, 'en-GB'), /^3 steps, 412 KB, 0?9:05/);
  assert.match(shelfLine({ info: '', bytes: 6.2e6, at: new Date(2026, 11, 3).getTime() }, now, 'en-GB'), /^6\.2 MB, 3 Dec 2026$/);
});
test('every replacement goes through the question that puts the project away; a failed copy asks again', () => {
  const src = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), body = src.slice(src.indexOf('const confirmReplace'), src.indexOf('const putAway'));
  assert.match(body, /if \(!work \|\| await putAway\(P\)\) return true;\s+return confirmDialog\(\{ title: 'No room to keep it', kind: 'lose'/);
  assert.equal((src.match(/confirmDialog\(\{ title, kind: 'replace', confirmLabel: 'Replace project'/g) || []).length, 1, 'one question');
});
