// Where the project is kept on this device (src/work.js), headless. node --test test_work.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWork } from './src/work.js';

const mk = ({ room = 5e6, disk = true } = {}) => {
  const ls = new Map(), idb = { text: null, log: [] };
  const store = { get: (k) => ls.get(k) ?? null, set: (k, v) => { let n = v.length; for (const [a, b] of ls) if (a !== k) n += b.length; if (n > room) return false; ls.set(k, v); return true; } };
  const keep = { save: async (t) => { idb.log.push(t.length); if (!disk) return false; idb.text = t; return true; }, load: async () => (idb.text == null ? null : { text: idb.text, at: 1 }), exported: async () => {} };
  const make = () => createWork({ store, keep, reduce: (p) => JSON.stringify({ ...p, assets: {} }) });
  return { ls, idb, store, make, work: make() };
};
const project = (name, n = 0) => ({ name, features: [], assets: n ? { a: { stepB64: 'x'.repeat(n) } } : {} });

test('a small project is in localStorage the moment save returns, so a page closed right after loses nothing', async () => {
  const m = mk(); m.work.save(project('a')); assert.equal(JSON.parse(m.ls.get('project')).name, 'a'); assert.equal((await m.make().load()).name, 'a');
});
test('a project with a large board comes back whole (before, its board was dropped on reload)', async () => {
  const m = mk(); m.work.save(project('small')); assert.equal(await m.work.save(project('big', 6e6)), true);
  const p = await m.make().load(); assert.equal(p.name, 'big'); assert.equal(p.assets.a.stepB64.length, 6e6); assert.equal(m.ls.get('project'), '', 'localStorage is free for the settings and the licence');
  m.work.save(project('small again')); assert.equal((await m.make().load()).name, 'small again');
});
test('localStorage full of other things: the project goes to IndexedDB instead of being lost', async () => {
  const m = mk({ room: 1000 }); m.store.set('other', 'y'.repeat(900)); await m.work.save(project('n', 500)); assert.equal((await m.make().load()).assets.a.stepB64.length, 500);
});
test('IndexedDB blocked: a reduced project is kept, and flush says it is not whole (an update then does not reload)', async () => {
  const m = mk({ disk: false }); assert.equal(await m.work.save(project('big', 6e6)), false); assert.equal(await m.work.flush(), false); assert.deepEqual((await m.make().load()).assets, {}); assert.equal(m.work.whole, false);
  m.work.save(project('a')); assert.equal(await m.work.flush(), true); assert.equal(m.work.whole, true, 'a small one is safe in localStorage');
});
test('a small save made while a large one is being written is not undone by it', async () => {
  const m = mk(), first = m.work.save(project('big', 6e6)); m.work.save(project('newer')); await first; assert.equal((await m.make().load()).name, 'newer');
});
test('an empty project is empty next time, a first visit has nothing, and a damaged save is not a project', async () => {
  const m = mk(); assert.equal(await m.work.load(), null); m.work.save(project('a')); m.work.save(project('Untitled'), true); assert.equal(await m.make().load(), null); m.ls.set('project', '{"broken'); assert.equal(await m.make().load(), null);
});
test('hiding an unchanged page does not write its project over newer work from another tab; an unsaved change is still kept', async () => {
  const m = mk(), old = project('old tab'), other = m.make();
  m.work.save(old); other.save(project('newer tab')); m.work.saveChanged(old); assert.equal((await m.make().load()).name, 'newer tab');
  m.work.saveChanged(project('edited')); assert.equal((await m.make().load()).name, 'edited', 'a project not saved yet is written');
});
test('a save that did not fit is tried again when the page is hidden', async () => {
  const m = mk({ disk: false }), p = project('big', 6e6); await m.work.save(p); const n = m.idb.log.length; await m.work.saveChanged(p); assert.equal(m.idb.log.length, n + 1);
});

// two tabs share the disk; each has its own guard
const { createTabs } = await import('../packages/pwa/src/tabs.js');
const pair = () => { const m = mk(), told = []; const tab = (n) => createWork({ store: m.store, keep: m.work && { ...keepOf(m) }, reduce: (p) => JSON.stringify(p), tabs: createTabs(m.store), onBehind: () => told.push(n) }); return { m, told, tab }; };
const keepOf = (m) => ({ save: async (t) => { m.idb.text = t; return true; }, load: async () => (m.idb.text == null ? null : { text: m.idb.text, at: 1 }), exported: async () => {} });
test('two tabs: the older one asks instead of saving over the newer one, and either copy can be kept', async () => {
  const { m, told, tab } = pair(), a = tab('a'); await a.load(); a.save(project('start'));
  const b = tab('b'); const same = await b.load(); b.save(same); assert.deepEqual(told, []); a.save(project('start 2')); assert.deepEqual(told, [], 'opening a second tab changes nothing for the first');
  assert.equal(await b.save(project('old tab')), false); assert.deepEqual(told, ['b']); assert.equal((await mkLoad(m)).name, 'start 2', 'the newer work is still there');
  let kept = null; assert.equal(await b.takeOver(async (p) => { kept = p.name; return true; }), true); assert.equal(kept, 'start 2'); b.save(project('old tab')); assert.equal((await mkLoad(m)).name, 'old tab');
  assert.equal(await a.save(project('x')), false); assert.deepEqual(told, ['b', 'a']);
  assert.equal(await a.takeOver(async () => false), false, 'no room for both: nothing is replaced'); 
});
const mkLoad = (m) => m.make().load();
test('a large project the browser cannot read just now is not saved over', async () => {
  const m = mk(); await m.work.save(project('big', 6e6)); const text = m.idb.text, keep = { ...keepOf(m), state: { unread: true }, load: async () => null };
  const w = createWork({ store: m.store, keep, reduce: (p) => JSON.stringify(p) }); assert.equal(await w.load(), null); assert.equal(w.unread, true);
  assert.equal(await w.save(project('Untitled'), true), false); assert.equal(m.idb.text, text); assert.equal(m.ls.get('projectIn'), 'idb'); assert.equal((await m.make().load()).name, 'big');
});
test('a project opened from Recent projects leaves that list only when it is saved as the open one: refused saves, a lost question and a closed tab lose nothing', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), from = src.indexOf('async function openShelved'), body = src.slice(from, src.indexOf('\n}\n', from) + 2); assert.ok(from > 0);
  const page = (work, S) => { const save = () => work.save(S.project), env = { S, work, readProject: (t) => JSON.parse(t), hasWork: () => false, putAway: async () => true, confirmDialog: async () => true, projectSummary: () => [], forget() {}, askFocus: null, openUnits: (p) => p, say() {}, commit: (p) => { S.project = p; }, rebuildDone: async () => { await save(); }, saveChanged: () => work.saveChanged(S.project) }; return new Function(...Object.keys(env), `${body}; return openShelved;`)(...Object.values(env)); };
  const { m, told, tab } = pair(), a = tab('a'); await a.load(); const S = { project: project('Lamp') }; a.save(S.project); const open = page(a, S); assert.equal(await open(JSON.stringify(project('Clock'))), true, 'saved here: it may leave the list'); assert.equal((await mkLoad(m)).name, 'Clock');
  const b = tab('b'); await b.load(); b.save(project('Radio')); assert.equal(await open(JSON.stringify(project('Bridge'))), false, 'another tab is ahead, so this one may not save'); assert.ok(told.includes('a')); assert.equal(S.project.name, 'Bridge', 'it is open all the same'); assert.equal((await mkLoad(m)).name, 'Radio');
  const gone = mk({ room: 10, disk: false }), P = project('n'); await gone.work.save(P); assert.equal(await gone.work.holds(P), false, 'no room on this device'); const big = mk(), B = project('big', 6e6); big.work.save(B); assert.equal(await big.work.holds(B), true, 'waits for the large store'); assert.equal(await big.work.holds(project('other')), false);
  const unread = createWork({ store: m.store, keep: { ...keepOf(m), state: { unread: true }, load: async () => null }, reduce: (p) => JSON.stringify(p) }); m.store.set('projectIn', 'idb'); await unread.load(); assert.equal(await page(unread, { project: project('Untitled') })(JSON.stringify(project('Clock'))), false, 'after a project that could not be read');
});
