// What the page does when something is missing: no build yet, no 3D graphics, no room to save, no wish to spend mobile data. Headless. node --test test_ready_or_not.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { builtOr, exportList } from './src/export-list.js';
import { graphicsHelp, noGraphicsCard } from './src/no-graphics.js';
import { holdReason, heldWords } from './src/offline.js';
import { createWork, partWords } from './src/work.js';
import { confirmLook } from './src/confirm.js';

const src = (f) => fs.readFileSync(new URL('./src/' + f, import.meta.url), 'utf8');
const h = (tag, a = {}, ...kids) => ({ tag, ...a, kids: kids.flat().filter((k) => k != null && k !== false), textContent: '' });
const all = (n, out = []) => { if (n && n.kids) { out.push(n); n.kids.forEach((k) => all(k, out)); } return out; };
const text = (n) => (typeof n === 'string' ? n : (n.kids || []).map(text).join(' ') || n.textContent || '');

test('before the first build: Export has its list with the project file in it, and nothing reads a build that is not there', () => {
  assert.deepEqual(exportList(null).map((x) => x.kind), ['step', 'stl', 'obj', '3mf', 'report', 'json']); assert.deepEqual(builtOr(null).bodies, []);
  const list = exportList({ bodies: [{ name: 'Shell' }, { name: 'Cap' }, { name: 'Board', ghost: true }] }); assert.deepEqual(list.filter((x) => x.body).map((x) => x.label), ['STL: Shell', 'STL: Cap']);
  assert.match(src('view.js'), /const res = builtOr\(built\)/); assert.match(src('main.js'), /buildGate\.start\(\); rebuild\(\)\.catch/);
  assert.match(src('main.js'), /if \(kind === 'json'\) return saveProjectFile\(\)/);
});
test('no 3D graphics: the saved project is read before the view is made, and the card hands it over as a file', async () => {
  const boot = src('main.js').slice(src('main.js').indexOf('async function boot()')); assert.ok(boot.indexOf('await work.load()') > 0 && boot.indexOf('await work.load()') < boot.indexOf('createView('), 'loaded first');
  const project = { name: 'My case', features: [{ id: 'a' }] }; let saved = null, tried = 0;
  const card = noGraphicsCard({ h, project, platform: { browser: 'chrome', apple: false, os: 'windows' }, save: async (b, n) => { saved = [n, JSON.parse(await b.text())]; return 'saved'; }, reload: () => { tried++; } });
  const [keep, again] = all(card).filter((n) => n.tag === 'button'); assert.equal(text(keep), 'Save my project as a file'); await keep.onclick(); assert.deepEqual(saved, ['My_case.alloy.json', project]); again.onclick(); assert.equal(tried, 1);
  assert.equal(all(noGraphicsCard({ h, platform: {}, reload() {}, save() {} })).filter((n) => n.tag === 'button').length, 1, 'nothing saved here: nothing to hand over');
  const ways = [{ apple: true }, { browser: 'firefox' }, { os: 'android' }, {}].map(graphicsHelp); assert.equal(new Set(ways).size, 4); ways.forEach((w) => assert.doesNotMatch(w + text(card), /WebGL|undefined|null/));
});
test('graphics taken away while it runs: said once in plain words, and a frame is drawn when they return', () => {
  const v = src('view.js'); assert.match(v, /webglcontextlost', \(e\) => \{ e\.preventDefault\(\)/); assert.match(v, /webglcontextrestored', \(\) => \{[^}]*kick\(\)/);
});
test('saving for offline use waits to be asked on mobile data or with the data saver on, and never twice', () => {
  assert.equal(holdReason({ connection: { saveData: true } }), 'saver'); assert.equal(holdReason({ connection: { type: 'cellular' }, touch: true }), 'mobile');
  assert.equal(holdReason({ connection: { type: 'wifi' }, touch: true }), ''); assert.equal(holdReason({ connection: { type: 'cellular' } }), '', 'a computer on a modem'); assert.equal(holdReason({}), '', 'a browser that does not say');
  assert.equal(holdReason({ connection: { saveData: true }, saved: true }), '', 'saved already: an update fetches only what changed');
  assert.match(heldWords('mobile').detail, /32 MB, and you are on mobile data/); assert.match(heldWords('saver').detail, /save data/);
});
test('a save that did not fit says what is lost: all of it, or only the imported board', async () => {
  const keep = { save: async () => false, load: async () => null, exported: async () => {} }, project = { name: 'a', features: [], assets: { b: { stepB64: 'x'.repeat(9000) } } }, reduce = (p) => JSON.stringify({ ...p, assets: {} });
  const mk = (room) => { const m = new Map(); return createWork({ keep, reduce, store: { get: (k) => m.get(k) ?? null, set: (k, v) => (v.length > room ? false : (m.set(k, v), true)) } }); };
  const none = mk(-1); assert.equal(await none.save(project), false); assert.equal(none.kept, 'none'); assert.match(partWords(none.kept), /^Nothing can be saved/); assert.doesNotMatch(partWords(none.kept), /board/);
  const part = mk(5000); assert.equal(await part.save(project), false); assert.equal(part.kept, 'part'); assert.match(partWords(part.kept), /imported board/); assert.equal(part.whole, false);
  const fits = mk(1e6); assert.equal(await fits.save(project), true); assert.equal(fits.kept, 'whole');
});
test('a question looks like what it does: a red bin only where something is deleted', () => {
  assert.deepEqual(confirmLook(), { head: 'triangle-alert', button: 'trash-2', danger: true });
  for (const k of ['replace', 'reset', 'leave', 'save']) { const l = confirmLook(k); assert.equal(l.danger, false, k); assert.notEqual(l.button, 'trash-2', k); }
  assert.equal(confirmLook('lose').danger, true); assert.notEqual(confirmLook('lose').button, 'trash-2');
  const icons = src('icons.js'); for (const k of ['delete', 'replace', 'lose', 'reset', 'leave', 'save']) for (const i of [confirmLook(k).head, confirmLook(k).button]) assert.ok(icons.includes(`"${i}"`), i);
});
