// What may be replaced without asking (src/replace.js). A reload empties undo, so undo is no sign that a project is untouched. node --test test_replace.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emptyProject, migrate, applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { hasWork, isUntouchedStarter } from './src/replace.js';

const reloaded = (P) => migrate(JSON.parse(JSON.stringify(P)));

test('an empty project and the untouched example have nothing to lose, also after a reload', () => {
  const read = starterProject(); read.settings.units = { len: 'in', dec: 3, ang: 'deg' }; // the page writes the person's unit into it at once
  for (const P of [emptyProject(), starterProject(), starterProject('a7'), read]) { assert.equal(hasWork(P), false); assert.equal(hasWork(reloaded(P)), false); }
});
test('a design, an imported board and a touched example are work, also after a reload', () => {
  const designed = applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  const board = starterProject(); delete Object.values(board.assets)[0].starter;
  const tagged = starterProject(); Object.values(tagged.assets)[0].parts[3].tag = 'keepout';
  const heat = starterProject(); Object.values(heat.assets)[0].power_W += 1;
  const named = starterProject(); named.name = 'Door sensor';
  for (const P of [designed, board, tagged, heat, named]) { assert.equal(hasWork(P), true); assert.equal(hasWork(reloaded(P)), true); assert.equal(isUntouchedStarter(P), false); }
});
test('no import decides from the undo list', () => {
  const src = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /starter\s*=\s*!S\.undo\.length/); assert.equal((src.match(/hasWork\(/g) || []).length >= 3, true, 'STEP, IDF and the project set aside all ask');
});
