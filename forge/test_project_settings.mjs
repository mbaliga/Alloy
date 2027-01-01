// The project settings in the Settings dialog: every common way to write a print volume is read, and what cannot be read is refused with a reason.
//   node --test test_project_settings.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPrintVolume, readProjectSettings } from './src/project-settings.js';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { DEFAULT_DENSITY } from '../packages/core/src/tokens.js';

test('print volume: commas, spaces, x and ×, with or without mm', () => {
  for (const t of ['220,220,250', '220 220 250', '220x220x250', '220 X 220 X 250', '220×220×250', ' 220 × 220 × 250 mm ', '220mm x 220mm x 250mm', '220; 220; 250', '220*220*250', '220, 220 ,250']) assert.deepEqual(readPrintVolume(t), { value: [220, 220, 250] }, t);
  assert.deepEqual(readPrintVolume('220.5 220 250').value, [220.5, 220, 250]);
});
test('print volume: anything else is refused with a reason, never dropped', () => {
  for (const t of ['', '220', '220 220', '220 220 250 300', 'big', '220 by 220 by 250', '220,5 220 250']) assert.match(readPrintVolume(t).why, /three sizes in mm/, t);
  for (const t of ['0 220 250', '-220 220 250', '220 220 99999']) assert.match(readPrintVolume(t).why, /10 to 5000/, t);
});
test('the dialog: each problem names its field; a blank density or detail is the default; nothing is clamped in silence', () => {
  const ok = readProjectSettings({ detail: '64', density: '1,27', printVolume: '180 180 180' }); assert.deepEqual(ok, { settings: { detail: 64, density: 1.27, printVolume: [180, 180, 180] }, problems: {} });
  assert.deepEqual(readProjectSettings({ detail: '', density: '', printVolume: '1x1' }).settings, { detail: 48, density: DEFAULT_DENSITY });
  assert.deepEqual(Object.keys(readProjectSettings({ detail: '500', density: '0', printVolume: 'x' }).problems), ['detail', 'density', 'printVolume']);
  assert.ok(readProjectSettings({ detail: '?', density: '?', printVolume: '1 1 1' }).problems.density, 'letters in a number field');
  assert.throws(() => applyOps(emptyProject(), [{ op: 'set_setting', key: 'density', value: 0 }], { actor: 'ai' }), /more than 0/);
});
