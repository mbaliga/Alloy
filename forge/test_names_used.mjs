// A name that a file calls and nobody gave it only shows when that line runs: a button that does nothing. Every function the modules of Forge export is looked for in the
// other modules: where it is called by its bare name, that file has to import it or declare it itself.
//   node --test test_names_used.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs';
const files = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}${e.name}/`) : e.name.endsWith('.js') ? [`${dir}${e.name}`] : []));
const code = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[\s;{}(,])\/\/[^\n]*/g, '$1 ');
const exported = (t) => [...t.matchAll(/\bexport\s+(?:async\s+)?(?:const|let|function\*?|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
/** The names of `names` that `t` calls and never brings in. */
const missing = (t, names) => names.filter((n) => new RegExp(`(?<![\\w$.'"\`-])${n.replace(/\$/g, '\\$')}\\((?!s\\))`).test(t) && !new RegExp(`\\b(?:import|const|let|var|function\\*?|class)\\b[^;=]*?\\b${n}\\b|[{,(]\\s*(?:async\\s+)?${n}\\s*(?:[,}=:)]|\\([^)]*\\)\\s*\\{)|\\b${n}\\s*=`).test(t));
test('no module calls a function of another module that it does not import', () => {
  const list = [...files('./src/'), ...files('../packages/core/src/')], own = new Map(list.map((f) => [f, code(f)])), names = [...new Set([...own.values()].flatMap(exported))].filter((n) => n.length > 3);
  assert.ok(list.length > 100 && names.length > 400, `${list.length} files, ${names.length} names`);
  const bad = [...own].flatMap(([f, t]) => missing(t, names).map((n) => `${f}: ${n}`)); assert.deepEqual(bad, []);
});
test('the check sees a name that is missing, and not one that is there', () => {
  assert.deepEqual(missing("import { a } from './a.js'; wizard({ name: newName(P) });", ['newName']), ['newName']);
  for (const t of ["import { forget, newName } from './n.js'; newName(P);", 'const newName = (P) => P; newName(1);', 'function go({ newName }) { newName(1); }', 'api.newName(P)', "say('newName(')"]) assert.deepEqual(missing(t, ['newName']), [], t);
});
