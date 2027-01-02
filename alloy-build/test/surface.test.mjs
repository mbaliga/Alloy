// What a person can read on the page, in every state it can be put in: no word that belongs to the code, and the same few ways to do a thing.
import test from 'node:test'; import assert from 'node:assert/strict'; import { openPage } from './page.mjs';
const ROOM = [{ op: 'add_walls', closed: true, level: 'L0', t: 230, pts: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]] }], CODE = /\b(false|true|undefined|null|NaN|Infinity)\b|\[object/;
/** Every piece of text that is on the page now, and what its controls are called. */
const texts = (t) => { const out = [], walk = (n) => { if (n.nodeType === 3) { out.push(n.data); return; } if (n.hidden) return; for (const k of ['aria-label', 'title', 'placeholder']) if (n.attrs[k]) out.push(n.attrs[k]); if (n.localName === 'input') out.push(n.value); n.childNodes.forEach(walk); }; walk(t.$('body')); return out; }, clean = (t, where) => { for (const s of texts(t)) assert.doesNotMatch(String(s), CODE, `${where}: "${s}"`); };
const quiet = { cfg: { sound: false } }, phone = { size: [390, 844], touch: true, saved: quiet }, choose = (e, v) => { e.value = v; const change = { type: 'change', bubbles: true, preventDefault() { /* nothing */ }, stopPropagation() { /* goes on */ } }; e.dispatchEvent(change); };

for (const [name, o] of [['a desktop', { saved: quiet }], ['a phone', phone]]) test(`no "false", "undefined" or "NaN" is ever on the page: ${name}`, async () => {
  const t = await openPage(o), B = t.B; clean(t, 'the first screen');
  for (const k of ['room', 'wall', 'door', 'window', 'stair', 'railing', 'dormer', 'column']) { B.tools.set(k); clean(t, `the tool ${k}`); } B.tools.set('select'); B.commit([...ROOM, { op: 'add_level' }]); clean(t, 'an empty level');
  for (const s of ['house', 'studio', 'slope']) {
    B.load(B.sample(s)); clean(t, s); for (const v of [true, false]) { B.togglePlan(v); clean(t, `${s}, plan ${v}`); }
    B.S.details = true; const seen = new Set(); for (const x of B.S.doc.elements) { if (seen.has(x.type)) continue; seen.add(x.type); B.select([x.id]); assert.equal(t.$('#side').hidden, false); clean(t, `${s}, ${x.type}`); }
    B.select(B.S.doc.elements.slice(0, 3).map((x) => x.id)); clean(t, `${s}, three parts`); B.select([], B.S.model.levels[0].rooms[0]); clean(t, `${s}, a room`); B.select([]);
    for (const p of ['draw', 'sun', 'list', 'model']) { B.page(p); await t.rest(60); clean(t, `${s}, ${p}`); } B.page('draw'); t.button('Sheets', '#dnames').click(); clean(t, `${s}, sheets`); B.page('model');
  }
  B.page('sun'); B.commit([{ op: 'set_sky', haze: 0.2, mag: 20 }]); clean(t, 'a sky that was set'); B.S.sun.hour = 23; B.page('model'); B.page('sun'); await t.rest(100); clean(t, 'the night'); B.commit([{ op: 'set_sky', people: 1e6, km: 30, dir: 0 }]); clean(t, 'a city nearby'); B.page('model');
  t.key('l'); clean(t, 'the list of parts'); t.key('Escape'); B.on.bar.find(); clean(t, 'the finder'); B.on.bar.close(); B.on.bar.view(); clean(t, 'what is shown'); B.on.bar.close();
  for (const show of [() => B.on.bar.keys(), () => B.on.learned(), () => t.button('Settings', '#top').click(), () => t.$('#levels .lv .on').click()]) { show(); clean(t, t.$('#dlg h2').textContent); t.$('#dlg').close(); }
  for (const m of ['File', 'Export']) { t.button(m, '#top').click(); clean(t, m); t.$('.menu button').dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true, preventDefault() { /* nothing */ }, stopPropagation() { /* nothing */ } }); } const q = t.at(5500, 0); B.on.menuAt({ clientX: q[0], clientY: q[1] }); clean(t, 'the menu at the cursor'); assert.deepEqual(t.errors, []);
});

test('a flat site has no ground controls in the way: they are under What is shown, and come out when one is on or there is a survey', async () => {
  const t = await openPage({ saved: quiet }); t.B.load(t.B.sample('house')); assert.equal(t.$('#gnd').hidden, true); t.B.on.bar.view(); assert.ok(t.$('.views [data-view=contours]') && t.$('.views [data-view=heights]')); t.B.on.bar.close();
  t.B.load(t.B.sample('slope')); assert.equal(t.$('#gnd').hidden, false); assert.ok(t.$('#gpill [data-g=lines]').classList.contains('on')); assert.ok(t.$('#gcard'), 'room for the card on a desktop'); assert.equal(t.$('#gmore'), null);
  const u = await openPage(phone); u.B.load(u.B.sample('slope')); assert.equal(u.$('#gcard'), null, 'on a phone it is folded'); u.$('#gmore').click(); assert.ok(u.$('#gcard')); assert.equal(u.$('#gmore').getAttribute('aria-expanded'), 'true'); u.$('#gmore').click(); assert.equal(u.$('#gcard'), null); assert.deepEqual([...t.errors, ...u.errors], []);
});

test('a screen without keys has gestures to read about, not shortcuts, until a key is pressed', async () => {
  const u = await openPage(phone); u.button('Settings', '#top').click(); assert.equal(u.button('Shortcuts', '#dlg'), undefined); u.button('Gestures', '#dlg').click(); assert.match(u.$('#dlg').textContent, /Tap with two fingers/); assert.doesNotMatch(u.$('#dlg').textContent, /Right-click|Ctrl|Shift/); u.$('#dlg').close();
  u.win.document.activeElement = u.$('body'); u.key('x'); u.button('Settings', '#top').click(); assert.ok(u.button('Shortcuts', '#dlg')); const t = await openPage(); t.button('Settings', '#top').click(); t.button('Shortcuts', '#dlg').click(); assert.match(t.$('#dlg').textContent, /Right-click/); assert.deepEqual([...t.errors, ...u.errors], []);
});

test('the menus say what differs first, and a group has its name once', async () => {
  const t = await openPage({ saved: quiet }); t.B.load(t.B.sample('house')); t.button('Export', '#top').click(); const rows = t.$$('.menu button').map((b) => b.childNodes[0].textContent); assert.equal(new Set(rows).size, rows.length, rows.join()); assert.ok(rows.includes('A2 sheets')); assert.deepEqual(t.$$('.menu .mono').map((e) => e.textContent), ['Drawings', 'Model', 'More']);
  t.button('File', '#top').click(); assert.equal((t.$('.menu').textContent.match(/sample/gi) || []).length, 1); assert.deepEqual(t.errors, []);
});

test('the sheets of a set are chosen beside the paper size, not among the drawings', async () => {
  const t = await openPage({ saved: quiet }); t.B.load(t.B.sample('house')); t.B.page('draw'); assert.equal(t.$('#dnames .which'), null); t.button('Sheets', '#dnames').click(); assert.equal(t.$$('#dnames .tabs .on').length, 1); const all = () => t.$$('#dnames .which option').length; for (let i = 0; i < 300 && all() < 5; i++) { if (t.$('#sheet').getAttribute('aria-busy') === 'true') assert.match(t.$('#sheet').textContent, /Drawing the sheets/); await t.rest(10); } const pick = t.$('#dnames .which'); assert.equal(pick.getAttribute('aria-label'), 'Sheet'); assert.deepEqual(pick.options.map((o) => o.textContent), ['Ground floor plan', 'First floor plan', 'Elevations 1', 'Elevations 2', 'Sections']);
  choose(pick, '2'); assert.match(t.$('#sheet').getAttribute('aria-label'), /^Elevations 1, A2 sheet/); assert.deepEqual(t.errors, []);
});

test('the lists: each level once over its rooms, one row for each target, and what is short right under its room', async () => {
  const t = await openPage({ saved: quiet }); t.B.load(t.B.sample('house')); t.B.commit([{ op: 'set_targets', habitable: 30 }]); t.B.page('list'); assert.deepEqual(t.$$('#p-list .lev').map((e) => e.textContent), ['Ground', 'First']); assert.equal(t.$$('#p-list .targets .f').length, 3);
  const warn = t.$('#p-list tr.warn'), rows = warn.parentNode.children; assert.match(warn.textContent, /Under the 30 m² target/); assert.equal(rows[rows.indexOf(warn) - 1].querySelector('input').value, 'Bedroom'); assert.deepEqual(t.errors, []);
});

test('the run of a night is never shown for another night', async () => {
  const t = await openPage({ saved: quiet }), said = () => t.$('#skynight').textContent, done = async () => { for (let i = 0; i < 200 && !said(); i++) await t.rest(20); return said(); }; t.B.load(t.B.sample('house')); t.B.S.sun.date = '2026-12-10'; t.B.S.sun.hour = 12; t.B.page('sun'); assert.match(await done(), /^At its brightest 0\.0/);
  t.button('Next full moon', '#side').click(); assert.equal(t.B.S.sun.date, '2026-12-23'); assert.equal(said(), '', 'nothing is said until it is worked out'); assert.match(await done(), /^At its brightest 0\.3\d lx, at 00:/); const full = said();
  t.B.S.sun.date = '2026-12-24'; t.B.S.sun.hour = 1; t.B.commit([{ op: 'set_project', name: 'Same night' }]); assert.equal(said(), full, 'after midnight it is the same night'); assert.deepEqual(t.errors, []);
});
