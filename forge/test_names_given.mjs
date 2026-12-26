// Names people give, in any script: they come out whole in a file name, two of them never share one id, and a new design is not called after the one it takes the place of.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileName, idFor } from '../packages/core/src/file-name.js';
import { newName } from './src/new-document.js';
import { emptyProject, wizardProject } from '../packages/core/src/model.js';

test('a file is called what the project is called, in every script', () => {
  for (const [name, file] of [['Gehäuse für Zoë', 'Gehäuse_für_Zoë'], ['电池盒 v2', '电池盒_v2'], ['صندوق', 'صندوق'], ['बैटरी बॉक्स', 'बैटरी_बॉक्स'], ['Ge\u0308ha\u0308use', 'Gëhäuse'], ['a/b\\c:d*?"<>|', 'a_b_c_d_'], ['Pi Zero case', 'Pi_Zero_case'], ['../../etc', '_etc'], ['★★', 'part'], ['', 'part'], [undefined, 'part'], ['con', 'con_'], ['x'.repeat(300), 'x'.repeat(80)]]) assert.equal(fileName(name), file, String(name));
  assert.equal(fileName('', 'design'), 'design'); assert.doesNotMatch(fileName('a\u0000b\n.exe'), /[\u0000-\u001f.]/);
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));
  for (const f of files('src')) assert.doesNotMatch(readFileSync(f, 'utf8'), /name(?: \|\| '\w+')?\)+\.replace\(\/\[\^\\w[^\]]*\]\+\/g, '_'\)/, `${f}: a file name is made with fileName()`);
});
test('an id is made of plain letters, and two names never share one', () => {
  const mk = (names) => { const got = []; for (const n of names) got.push(idFor(n, (id) => got.includes(id), 'item', 12)); return got; };
  assert.deepEqual(mk(['电池', '屏幕', 'U1', 'U 1', 'U-1']), ['item', 'item-2', 'U1', 'U-1', 'U-1-2']); const many = mk(Array.from({ length: 30 }, () => 'a very long name')); assert.equal(new Set(many).size, 30); assert.ok(many.every((x) => /^[\w-]{1,12}$/.test(x)));
  assert.match(readFileSync('src/direct-words.js', 'utf8'), /idFor\(`part-\$\{c\.name\}`/); assert.match(readFileSync('src/analysis/ui.js', 'utf8'), /idFor\(called/);
});
test('a new enclosure from the wizard has a name of its own', () => {
  const old = wizardProject({ name: 'Weather station' }); assert.equal(newName(old), 'Enclosure'); assert.equal(newName({ ...emptyProject(), name: 'Untitled' }), 'Enclosure'); assert.equal(newName({ ...emptyProject(), name: 'My box' }), 'My box', 'a name typed first is kept');
  assert.equal(newName({ ...emptyProject(), name: 'Board', assets: { a: {} } }), 'Enclosure'); assert.match(readFileSync('src/main.js', 'utf8'), /wizardProject\(\{ \.\.\.w, name: newName\(S\.project\) \}\)/);
});
