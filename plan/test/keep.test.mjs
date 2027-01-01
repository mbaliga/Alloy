// A plan with work in it is never replaced without a question, and a saved plan that cannot be opened is set aside, not saved over.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { hasWork, firstPlan, setAside, dropAside } from '../src/keep.js'; import { newProject, applyOps } from '../src/doc.js'; import { readOsm, parseOsmText } from '../src/osm.js';
const file = fs.readdirSync(new URL('../samples/', import.meta.url)).find((f) => f.endsWith('.json')), osm = () => parseOsmText(fs.readFileSync(new URL('../samples/' + file, import.meta.url), 'utf8')), sample = () => newProject(readOsm(osm(), { name: 'Sample', sample: true })), own = () => newProject(readOsm(osm(), { name: 'My town' }));
const memory = (room = true) => { const m = new Map(); return { m, async put(v, k = 'last') { if (!room) return false; m.set(k, v); return true; }, async get(k = 'last') { return m.get(k) ?? null; }, async drop(k) { m.delete(k); } }; };

test('an untouched sample has nothing to lose, before and after a reload; anything else does', () => {
  const s = sample(); assert.equal(hasWork(null), false); assert.equal(hasWork(s), false); assert.equal(hasWork(JSON.parse(JSON.stringify(s))), false); assert.equal(hasWork(own()), true);
  const id = s.base.roads[0].id; for (const op of [{ op: 'set_street', ids: [id], set: { speed: 25 } }, { op: 'add_option' }, { op: 'set_traffic', level: 1.2 }, { op: 'lock', id }]) { const r = applyOps(s, [op]); assert.deepEqual(r.errors, []); assert.equal(hasWork(r.project), true, op.op); assert.equal(hasWork(JSON.parse(JSON.stringify(r.project))), true); }
});
test('a saved plan opens; one that is damaged or from a newer version is set aside whole, with the reason', async () => {
  const good = JSON.stringify(own()), a = memory(); a.m.set('last', good); const r = await firstPlan(a); assert.equal(r.plan.name, 'My town'); assert.deepEqual(r.aside, []);
  for (const [text, why] of [[good.slice(0, 900), /damaged/], [JSON.stringify({ ...own(), version: 999 }), /newer version/]]) { const s = memory(); s.m.set('last', text); const q = await firstPlan(s); assert.equal(q.plan, null); assert.match(q.why, why); assert.deepEqual(q.aside, [text]); assert.equal(q.hold, ''); s.m.set('last', good); const next = await firstPlan(s); assert.equal(next.plan.name, 'My town'); assert.deepEqual(next.aside, [text], 'still there the next time'); }
});
test('two set aside are both kept, letting one go keeps the other, and a store with no room holds back saving', async () => {
  const s = memory(); await setAside(s, 'a'); await setAside(s, 'b'); await setAside(s, 'a'); assert.deepEqual(await s.get('aside'), ['a', 'b']); await dropAside(s, 'a'); assert.deepEqual(await s.get('aside'), ['b']); await dropAside(s, 'b'); assert.equal(await s.get('aside'), null);
  const full = memory(false); full.m.set('last', 'not a plan'); const q = await firstPlan(full); assert.equal(q.hold, 'aside'); assert.deepEqual(q.aside, ['not a plan']);
});
test('a link that starts fresh does not cost the saved plan', async () => { const s = memory(), t = JSON.stringify(own()); s.m.set('last', t); const q = await firstPlan(s, { fresh: true }); assert.equal(q.plan, null); assert.deepEqual(q.aside, [t]); });
test('every way to open something asks first', () => { const src = fs.readFileSync(new URL('../src/ui/main.js', import.meta.url), 'utf8'), n = (re) => (src.match(re) || []).length; assert.equal(n(/\{ fresh: true \}\)/g), n(/if \(!\(await mayReplace\(\)\)(?: \|\| c\.signal\.aborted)?\) (?:return;|\{ start1\.say\(''\); return; \})/g)); assert.equal(n(/\{ fresh: true \}\)/g), 4); });
