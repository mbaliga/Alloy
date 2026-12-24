// Versions, branches, clones and bringing branches together, on a toy design and a store in memory.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { open, tmp, git, out } from './toy.mjs'; import { memoryStore } from '../src/store.js';
const names = async (s, ...a) => (await s.versions(...a)).map((v) => v.name);

test('versions carry the steps made since the last one, undo takes a step out, and an unchanged design makes no version', async () => {
  const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1 }); h.put({ id: 'n2', at: 2 }); const two = h.doc; h.put({ id: 'n3', at: 3 }); h.doc = two; s.back(); await s.save('First idea');
  const [v] = await s.versions(); assert.equal(v.name, 'First idea'); assert.equal(v.kind, 'version'); assert.deepEqual(v.steps.map((x) => x.text), ['Put n1', 'Put n2']); assert.equal(await s.save(), null); assert.deepEqual(await names(s), ['First idea', 'Start']);
  h.put({ id: 'n3', at: 3 }); h.doc = two; s.back(); s.again(); assert.equal(s.steps.length, 1); s.back(); await s.save(); assert.equal((await s.versions()).length, 2);
  h.put({ id: 'n1', at: 5 }, 'ai'); await s.save(); assert.deepEqual((await s.versions())[0].steps, [{ text: 'Put n1', by: 'ai' }]); assert.equal((await s.versions())[0].kind, 'auto');
});
test('a name given to a design that has not changed since the last version names that version, and an old version can be named later', async () => {
  const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1 }); await s.save(); const sha = s.tip; await s.save('Sent to client'); assert.equal(s.tip, sha); assert.deepEqual((await s.versions())[0].names, ['Sent to client']); const first = (await s.versions()).at(-1).sha; await s.name(first, 'Sent to client'); assert.deepEqual((await s.versions()).at(-1).names, ['Sent to client']); assert.equal(Object.keys(s.rec.refs).filter((r) => r.startsWith('refs/tags/')).length, 2);
});
test('looking at an old version changes nothing; going back to it keeps what was there', async () => {
  const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1 }); const a = await s.save('A'); h.put({ id: 'n1', at: 2 }); await s.save('B'); h.put({ id: 'n1', at: 3 }); const now = h.doc; await s.look(a); assert.equal(h.shown.notes[0].at, 1); assert.equal(h.doc, now); await s.look(null); assert.equal(h.shown, null);
  await s.restore(a); assert.equal(h.doc.notes[0].at, 1); assert.deepEqual(await names(s), ['Back to A', 'Put n1', 'B', 'A', 'Start']); assert.equal((await s.compare(a)).length, 0);
});
test('branches go their own way, come together, and a thing added on both under one id stays two things', async () => {
  const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1, text: 'x' }); await s.save('Base'); await s.start('Courtyard scheme'); assert.equal(s.rec.head, 'refs/heads/courtyard-scheme'); assert.equal(s.branch, 'Courtyard scheme'); h.put({ id: 'n2', at: 7 }); h.put({ id: 'n1', at: 1, text: 'y' });
  await s.go('refs/heads/main'); assert.equal(h.doc.notes.length, 1); assert.equal(h.doc.notes[0].text, 'x'); h.put({ id: 'n2', at: 8 }); h.put({ id: 'n1', at: 4, text: 'x' });
  const p = await s.weigh('refs/heads/courtyard-scheme'); assert.deepEqual(p.clashes, []); await s.bring(p); assert.deepEqual(h.doc.notes, [{ at: 4, id: 'n1', text: 'y' }, { at: 8, id: 'n2' }, { at: 7, id: 'n3' }]); assert.equal((await s.versions())[0].parents.length, 2); assert.deepEqual((await s.weigh('refs/heads/courtyard-scheme')).nothing, true);
  await s.go('refs/heads/courtyard-scheme'); const f = await s.weigh('refs/heads/main'); assert.ok(f.follow); await s.bring(f); assert.equal(s.tip, s.rec.refs['refs/heads/main']); assert.equal(await s.safe('refs/heads/main'), true);
});
test('one thing changed two ways is asked about, either answer holds, and a result that cannot stand is refused', async () => {
  const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1 }); h.put({ id: 'n2', at: 1 }); await s.save('Base'); await s.start('b'); h.put({ id: 'n1', at: 2 }); h.drop('n2'); await s.go('refs/heads/main'); h.put({ id: 'n1', at: 3 }); h.put({ id: 'n2', at: 9 });
  let p = await s.weigh('refs/heads/b'); assert.deepEqual(p.clashes.map((c) => c.key), ['notes/n1/at', 'notes/n2']); assert.deepEqual(p.design.notes.map((n) => n.at), [3, 9]); p = await s.weigh('refs/heads/b', { 'notes/n1/at': 'theirs', 'notes/n2': 'theirs' }); assert.deepEqual(p.design.notes, [{ at: 2, id: 'n1' }]);
  h.put({ id: 'n4', at: 4 }); await assert.rejects(s.bring(p), /changed meanwhile/); await s.go('refs/heads/b'); h.put({ id: 'n5', at: 13 }); await s.go('refs/heads/main'); p = await s.weigh('refs/heads/b'); assert.match(p.wrong, /13/); await assert.rejects(s.bring(p), /13/);
});
test('a clone shares the past, takes almost no room and goes its own way; removing a design leaves the other whole', async () => {
  const store = memoryStore(), h = open(store), { s } = h; await s.open(); for (let i = 0; i < 30; i++) { h.put({ id: 'n' + i, at: i }); await s.save(); } const one = s.rec.id, before = await store.size(); await s.clone('Sketch for the other site'); assert.ok(await store.size() < before * 1.1); assert.equal(h.doc.title, 'Sketch for the other site'); assert.equal((await s.versions()).length, 32);
  h.put({ id: 'n1', at: 99 }); await s.visit(one); assert.equal(h.doc.notes.find((n) => n.id === 'n1').at, 1); assert.equal((await s.designs()).length, 2); const other = (await s.designs()).find((d) => !d.here).id; await assert.rejects(s.discard(one)); const n = await store.size(); await s.discard(other); assert.ok(await store.size() < n); assert.equal((await s.versions()).length, 31); assert.equal((await s.design(s.tip)).notes.length, 30);
});
test('two windows on one design never write over each other', async () => {
  const store = memoryStore(), a = open(store), id = await a.s.open(); a.put({ id: 'n1', at: 1 }); await a.s.save('A'); const b = open(store, structuredClone(a.doc)); await b.s.open(id); a.put({ id: 'n2', at: 2 }); await a.s.save('From A'); b.put({ id: 'n3', at: 3 }); await b.s.save('From B');
  const refs = (await store.repo(id)).refs; assert.equal(Object.keys(refs).length, 2); assert.equal(b.said.length, 1); assert.deepEqual(await names(a.s), ['From A', 'A', 'Start']); assert.deepEqual(await names(b.s), ['From B', 'A', 'Start']);
});
test('a version is kept by itself after a quiet while or many steps, and steps outlive a reload', async () => {
  const store = memoryStore(), h = open(store), id = await h.s.open(); h.put({ id: 'n1', at: 1 }); assert.equal(h.s.tick(), undefined); h.s.last -= 11 * 60e3; assert.equal(h.s.tick(), undefined); h.s.touched -= 60e3; await h.s.tick(); assert.equal((await h.s.versions())[0].kind, 'auto'); for (let i = 0; i < 80; i++) h.put({ id: 'n2', at: i }); assert.ok(await h.s.tick()); assert.match((await h.s.versions())[0].name, /and 79 more/);
  h.put({ id: 'n9', at: 9 }); await h.s.turn(() => h.s.keep()); const again = open(store, h.doc); await again.s.open(id); assert.equal(again.s.steps.length, 1); await again.s.save('After'); assert.equal((await again.s.versions())[0].steps[0].text, 'Put n9');
});
test('what a model did is a version of its own, with the request as its name', async () => { const h = open(), { s } = h; await s.open(); h.put({ id: 'n1', at: 1 }); await s.before(); h.put({ id: 'n2', at: 1 }, 'ai'); await s.asked('add a second note'); const [ai, mine] = await s.versions(); assert.equal(ai.name, 'add a second note'); assert.equal(ai.kind, 'ai'); assert.equal(ai.steps[0].by, 'ai'); assert.equal(mine.steps[0].text, 'Put n1'); });

test('the history is a real Git repository: git clones the file, checks it and shows one line for one change', async () => {
  const h = open(), { s } = h; h.who = { name: 'Asha <x>', email: 'a@b.c' }; await s.open(); h.put({ id: 'n1', at: 1, text: 'ü' }); h.put({ id: 'n2', at: 2 }); await s.save('First idea'); await s.name(s.tip, 'Issue A'); await s.start('Low roof'); h.put({ id: 'n1', at: 5, text: 'ü' }); const d = tmp(); fs.writeFileSync(d + '/x.bundle', await s.bundle());
  git(d, ['clone', '-q', 'x.bundle', 'r']); const r = d + '/r'; assert.equal(out(r, 'fsck', '--strict', '--full'), ''); assert.equal(out(r, 'rev-parse', '--abbrev-ref', 'HEAD'), 'low-roof'); assert.equal(out(r, 'log', '--format=%s|%an', 'origin/main'), 'First idea|Asha x\nStart|Asha x'); assert.equal(out(r, 'tag'), 'issue-a'); assert.equal(out(r, 'diff', '--numstat', 'HEAD~1'), '1\t1\tnotes.json'); assert.equal(JSON.parse(fs.readFileSync(r + '/notes.json'))[0].text, 'ü');
  // and back: work done with Git comes home, with a file of its own that Alloy keeps
  git(r, ['checkout', '-q', '-b', 'by-hand']); fs.writeFileSync(r + '/brief.md', '# Brief\n'); fs.writeFileSync(r + '/notes.json', fs.readFileSync(r + '/notes.json', 'utf8').replace('"at":2', '"at":20')); git(r, ['add', '.']); git(r, ['commit', '-q', '-m', 'Moved a note by hand']); git(r, ['bundle', 'create', '-q', 'back.bundle', '--branches']);
  await s.takeBundle(new Uint8Array(fs.readFileSync(r + '/back.bundle'))); assert.equal((await s.designs()).length, 2); await s.go('refs/heads/by-hand'); assert.equal(h.doc.notes[1].at, 20); h.put({ id: 'n7', at: 7 }); await s.save('More'); assert.ok((await s.g.listing(s.tip)).has('brief.md')); assert.equal((await s.versions())[1].who, 'T');
  await assert.rejects(s.takeBundle(new Uint8Array(20)), /not a Git bundle/); const e = tmp(); git(e, ['init', '-q']); fs.writeFileSync(e + '/a', 'a'); git(e, ['add', '.']); git(e, ['commit', '-q', '-m', 'x']); git(e, ['bundle', 'create', '-q', 'b', '--all']); const was = s.rec.id; await assert.rejects(s.takeBundle(new Uint8Array(fs.readFileSync(e + '/b'))), /does not hold an Alloy design/); assert.equal(s.rec.id, was); assert.equal((await s.designs()).length, 2);
});
