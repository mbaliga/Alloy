// What the page takes and says back: two sizes with one unit, slopes, refused values, the words of the history, the pages by key.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, guessUse } from '../src/doc.js'; import { readPair, readAs, readSlope } from '../src/size.js'; import { sizesIn } from '../src/typed.js'; import { plainStep } from '../src/history.js'; import { applyOps } from '../src/doc.js'; import { sample } from '../src/samples.js';
import { openPage, Ev } from './page.mjs';
const quiet = { cfg: { sound: false } }, note = (t) => (t.$('#note').hidden ? '' : t.$('#note').querySelector('span').textContent), box = { op: 'add_walls', closed: true, pts: [[0, 0], [6000, 0], [6000, 5000], [0, 5000]] }, fieldOf = (at, n) => at.querySelectorAll('.f').find((f) => f.querySelector('label')?.textContent.startsWith(n))?.querySelector('input');

test('one unit after two sizes is the unit of both, and that is said', () => {
  const F = 304.8, T = [['30x40 ft', 30 * F, 40 * F, `30' × 40'`], [`30x40'`, 30 * F, 40 * F, `30' × 40'`], ['12 x 10 ft', 12 * F, 10 * F, `12' × 10'`], ['12 by 10 feet', 12 * F, 10 * F, `12' × 10'`], [`12 x 10'6"`, 12 * F, 10.5 * F, `12' × 10' 6"`], ['12 ft x 10', 12 * F, 10 * F, `12' × 10'`], [`36" x 80`, 914.4, 2032, '36 in × 80 in'], ['400x300 cm', 4000, 3000, '400 cm × 300 cm'], ['6 x 4 m', 6000, 4000, '6 m × 4 m'], ['6000x4000 mm', 6000, 4000, '6000 mm × 4000 mm']];
  for (const units of ['m', 'mm', 'ft']) for (const [s, a, b, how] of T) { const d = { ...emptyDoc(), units }, p = readPair(s, d, 1e6), said = readAs(s, d, units, 1e6), own = { m: /^6 x 4 m$/, mm: / mm$/, ft: /ft|'|feet/ }[units].test(s); assert.ok(p && Math.abs(p[0] - a) < 1e-6 && Math.abs(p[1] - b) < 1e-6, `${s} in ${units}: ${p}`); assert.equal(said, own ? '' : `Read as ${how}`, `${s} in ${units}`); }
  const m = emptyDoc(); assert.deepEqual(readPair('4m x 3000', m, 2e5), [4000, 3000], 'not where it would be absurd'); assert.deepEqual(readPair('12ft x 3m', m), [3657.6, 3000].map((v, i) => (i ? v : 12 * F)));
  assert.deepEqual([readPair('6 by 4', m), readPair('6*4', m), readPair('6*4', m, 0, true), readPair('bay*3', { ...m, params: [{ name: 'bay', expr: '3600' }] }, 0, true)], [[6000, 4000], null, [6000, 4000], [3600, 3000]]);
  assert.deepEqual([sizesIn('a 12x10 ft bedroom'), sizesIn(`plot is 30x40'`), sizesIn('a room 10 by 12 feet')], [[['12 ft', 3657.6], ['10 ft', 3048]], [[`30'`, 9144], [`40'`, 12192]], [['10 ft', 3048], ['12 ft', 3657.6]]]);
});
test('a plot in feet in a building in metres, a room, a window, and a refusal with an example', async () => {
  const t = await openPage({ saved: quiet }), { B } = t; t.button('File', '#top').click(); t.$$('.menu button').find((b) => /Site and plot/.test(b.textContent)).click(); t.button('Draw the plot', '#dlg').click(); t.win.document.activeElement.blur(); assert.match(note(t), /type its size, 12 x 18$/); t.type('30x40 ft'); t.key('Enter');
  assert.deepEqual(B.S.doc.land.plot.outline[2], [9.144, 12.192]); assert.equal(t.$('#dlg .dnote').textContent, `Read as 30' × 40'`); t.$('#dlg').close(); t.key('r'); t.type('20x15 ft'); t.key('Enter'); assert.equal((B.S.model.levels[0].rooms[0].area * 10.7639).toFixed(0), '300'); assert.equal(note(t), `Read as 20' × 15'`);
  for (const s of ['6*4', '6 by 4']) { t.key('r'); t.type(s); t.key('Enter'); } assert.deepEqual(B.S.model.levels[0].rooms.map((r) => r.area.toFixed(1)), ['27.9', '24.0', '24.0']); t.key('r'); t.type('6q4'); t.key('Enter'); assert.match(note(t), /is not a size.*\. Type it like 4 x 3$/); t.key('Escape'); t.key('Escape');
  t.key('n'); t.type('1.5x1.3'); t.key('Enter'); assert.deepEqual([B.tools.mode.size.window.w, B.tools.mode.size.window.h], [1500, 1300]); assert.deepEqual(t.errors, []);
});
test('examples and the prompt are in the unit of the building', async () => {
  for (const [units, room, study] of [['m', '4 x 3', '3 × 3 m'], ['mm', '4000 x 3000', '3 × 3 m'], ['ft', '12 x 10', '10 × 10 ft']]) { const t = await openPage({ saved: quiet }); t.B.commit([{ op: 'set_project', units }]); t.key('r'); assert.ok(note(t).endsWith(`type its size, ${room}`), note(t)); assert.ok(t.$('#q').placeholder.includes(study)); }
});
test('a roof pitch is read as it is given: 6/12, 6:12, 6 in 12, or degrees', async () => {
  assert.deepEqual(['6/12', '6:12', '6 in 12', '12/12', '4.5/12', '1:2', '30', '50/2'].map(readSlope), [26.57, 26.57, 26.57, 45, 20.56, 26.57, null, null]); const t = await openPage({ saved: quiet }), { B } = t, roof = () => B.S.doc.elements.find((e) => e.type === 'roof'); B.load(sample('house'));
  for (const v of ['6/12', '6 in 12']) { B.select([roof().id]); t.fill(fieldOf(t.$('#side'), 'Pitch'), v); assert.equal(roof().pitch, 26.57); assert.equal(note(t), 'Read as 26.6°'); assert.equal(fieldOf(t.$('#side'), 'Pitch').value, '26.57'); t.fill(fieldOf(t.$('#side'), 'Pitch'), '30'); assert.equal(roof().pitch, 30); } assert.deepEqual(t.errors, []);
});
test('what is refused goes back to what is there, in plain words', async () => {
  const t = await openPage({ saved: quiet }), { B } = t; B.commit([box]); B.page('list'); const name = () => t.$$('#p-list input').find((i) => i.getAttribute('aria-label') === 'Room name'), target = (k) => t.$$('#p-list .targets input')[k];
  t.fill(name(), ''); assert.equal(note(t), 'A room needs a name'); assert.equal(name().value, 'Room 1'); for (const [k, v, why, is] of [[0, '-5', 'The smallest habitable room must be 0 or more', '9.5'], [1, '-1', 'The smallest kitchen must be 0 or more', '5'], [2, '500', 'The least window area must be 0 to 100 % of the floor', '10']]) { t.fill(target(k), v); assert.equal(note(t), why); assert.equal(target(k).value, is); } assert.deepEqual(B.S.doc.targets, emptyDoc().targets);
});
test('while an older version is shown, undo, names and choices say so and change nothing', async () => {
  const t = await openPage({ saved: quiet }), { B } = t, again = 'You are looking at another version. Go back to now first'; B.commit([box]); await t.rest(50); t.button('History', '#top').click(); await t.rest(100); t.$('#ah-name').value = 'Scheme 1'; t.$$('.ah button').find((b) => b.textContent.trim() === 'Keep').click(); await t.rest(120); B.commit([{ op: 'remove', ids: ['w1'] }]); await t.rest(50);
  t.button('History', '#top').click(); await t.rest(100); if (!t.$('.ah-g')) { t.button('History', '#top').click(); await t.rest(100); } assert.match(t.$('.ah').textContent, /Removed wall 1/); assert.match(t.$('.ah').textContent, /Scheme 1/); t.$$('.ah-g button').find((b) => /Scheme 1/.test(b.textContent)).click(); await t.rest(150); assert.ok(B.H.looking); const says = (f) => { t.$('#note').hidden = true; f(); assert.equal(note(t), again); };
  says(() => t.key('z', { ctrlKey: true })); says(() => t.fill(t.$('#pname'), 'zzz')); assert.equal(t.$('#pname').value, 'Untitled'); B.page('list'); says(() => t.fill(t.$('#p-list input'), 'Foo')); assert.equal(t.$('#p-list input').value, 'Room 1'); const use = t.$('#p-list select'); says(() => { use.value = 'kitchen'; use.dispatchEvent(new Ev('change')); }); assert.equal(use.value, 'other'); assert.deepEqual(t.errors, []);
});
test('the history names what went and counts what came', () => {
  const r = applyOps(emptyDoc(), [box], { actor: 'user' }), one = applyOps(r.doc, [{ op: 'add_walls', pts: [[3000, 0], [3000, 5000]], t: 115 }], { actor: 'user' }), gone = applyOps(one.doc, [{ op: 'remove', ids: ['w1', 'w5'] }], { actor: 'user' }); assert.deepEqual([plainStep(r.log[0], r.doc, emptyDoc()), plainStep(one.log[0], one.doc, r.doc), plainStep(gone.log[0], gone.doc, one.doc)], ['Added 4 walls', 'Added wall 5', 'Removed wall 1, wall 5']);
});
test('common names of rooms have a use', () => {
  for (const [use, names] of Object.entries({ habitable: ['Master', 'Nursery', 'Kids', 'Drawing room', "Children's room"], wet: ['Loo', 'Restroom', 'Cloakroom', 'Master bath'], other: ['Loop', 'Floor store', 'Entrance'] })) for (const n of names) assert.equal(guessUse(n), use, n);
});
test('DXF is drawn a drawing at a time, says so, and stops when the building changes', async () => {
  const t = await openPage({ saved: quiet }), { B } = t; B.load(sample('house')); const seen = [], through = async (p) => { let done = false; p.then(() => { done = true; }); while (!done) { const n = note(t); if (seen.at(-1) !== n) seen.push(n); await t.rest(2); } }; await through(B.EXPORT.dxf()); assert.ok(seen.some((n) => /^Drawing \d of 8$/.test(n)), seen.join('|')); assert.match(await t.files.at(-1).text(), /EOF\s*$/);
  const n = t.files.length, other = B.EXPORT.dxf(); B.commit([{ op: 'set', id: 'w1', set: { t: 300 } }]); await through(other); assert.equal(t.files.length, n); assert.match(note(t), /building changed/); assert.deepEqual(t.errors, []);
});
test('the pages are buttons that say which one is open', async () => {
  const t = await openPage({ saved: quiet }), now = () => t.$$('#pages .tabs button').filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.getAttribute('aria-label')); assert.equal(t.$('[role=tab]'), null); assert.deepEqual(now(), ['Model']); t.$('[data-p=list]').click(); assert.deepEqual(now(), ['Lists']);
});
test('the answers to a survey stand in one row with the way back', async () => {
  const t = await openPage({ saved: quiet }); t.B.surveyBox('s.csv', '0,0,1\n10,0,2\n0,10,3\n10,10,4'); assert.deepEqual(t.$$('#dlg .foot button').map((b) => b.textContent), ['Leave it', 'Swap east and north', 'Use this survey']);
});
