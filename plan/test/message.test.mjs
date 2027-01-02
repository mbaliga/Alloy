// A message stays as long as it takes to read, and while it is being read.
import test from 'node:test'; import assert from 'node:assert/strict'; import { openPage } from './standin.mjs';
const W = await openPage(), { P, $, press, say, doc } = W, S = P.S;
/** What the page set its clocks to while f ran. */
const clocks = async (f) => { const real = setTimeout, seen = []; globalThis.setTimeout = (g, ms, ...a) => { if (ms >= 1000) { seen.push([g, ms]); return 0; } return real(g, ms, ...a); }; try { await f(); } finally { globalThis.setTimeout = real; } return seen; };

test('a long reply stays longer than a short one, and none goes while the keyboard is in it', async () => {
  const [, short] = (await clocks(() => P.ask('close Canal Road'))).at(-1); press('undo'); const all = await clocks(() => P.ask('widen Stadium Road to 24 m, 2 m cycle tracks and 30 km/h')), [go, long] = all.at(-1); assert.ok(short >= 4500); assert.ok(long > short && long > 300 * say().split(' ').length, `${say()} ${long}`);
  const n = $('#note'), was = n.contains; n.contains = (e) => e === doc.activeElement; const again = await clocks(go); assert.equal(n.hidden, false); assert.equal(again.length, 1); n.contains = was; again[0][0](); assert.equal(n.hidden, true); while (S.undo.length) press('undo');
});
test('all pieces of a street get wider footpaths each from its own, and what is on is told to a screen reader', () => {
  const name = P.D.view.source.find((r, i, l) => r.name && l.filter((q) => q.name === r.name).length > 1)?.name; if (name) { const l = P.D.view.source.filter((r) => r.name === name); P.act([{ op: 'set_street', ids: [l[0].id], set: { foot: 3 } }]); P.map.on.select({ kind: 'street', ids: [l[0].id], name }); S.scope = 'all'; press('inc', { k: 'foot', by: '0.5' }); const now = P.D.view.source.filter((r) => r.name === name).map((r) => r.foot); assert.equal(now[0], 3.5); assert.ok(now.slice(1).every((v) => v === 2), now.join()); S.scope = 'one'; }
  P.map.on.select({ kind: 'street', ids: [P.D.view.source[0].id] }); assert.match($('#sb').innerHTML, /data-act="oneway" aria-pressed="(true|false)"/); press('tool', { id: 'place' }); assert.equal(($('#drawbar').innerHTML.match(/data-act="placekind"[^>]*aria-pressed="true"/g) || []).length, 1); assert.equal(($('#drawbar').innerHTML.match(/aria-pressed="false"/g) || []).length, 3); press('tool', { id: 'select' });
});
test('a count half typed in one busy hour is not on the sheet of the other', () => {
  const j = P.D.net.junctions.find((q) => q.control === 'signal' && q.ways === 4); P.map.on.select({ kind: 'junction', at: j.key }); press('count'); assert.match($('#dlg').textContent, /In the evening peak/); $('#cw').value = 'Tuesday 6 pm'; press('closedlg'); assert.match($('#sb').textContent, /Go on with the count/); press('peak', { id: 'am' }); assert.match($('#sb').textContent, /Put in a count/); press('count'); assert.match($('#dlg').textContent, /In the morning peak/); assert.equal($('#cw').value, ''); press('closedlg'); press('peak', { id: 'pm' }); press('count'); assert.equal($('#cw').value, 'Tuesday 6 pm'); press('cclear'); press('closedlg');
});
test('a table of counts or a note dropped on the page is no list of heights, and says where counts go', async () => {
  for (const [name, text] of [['counts.csv', 'junction,time,cars\nA,18:00,300\nB,18:00,200'], ['notes.txt', 'hello there']]) { await W.drop(name, text); assert.equal($('#dlg').open, false); assert.match(say(), new RegExp(`^${name} is not a list of heights\\. Counts are typed in at a junction`)); }
});
test('close a main road and the page says how much traffic now goes round outside the map', async () => {
  const ids = P.D.view.source.filter((r) => r.name === 'Stadium Road').map((r) => r.id); P.act([{ op: 'set_street', ids, set: { closed: true } }]); S.runs = 3; S.minutes = 1; P.go('compare'); press('runcmp'); await W.until(() => S.table && !S.running); assert.match($('#cmp').textContent, /minutes each\. [\d,]+ vehicles an hour now come or go by other streets in Option A\. The way there is not counted/); P.go('map');
});
test.after(() => setTimeout(() => process.exit(), 50).unref());
