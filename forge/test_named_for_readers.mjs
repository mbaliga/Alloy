/* What a screen reader is told: every tab says whether it is selected, every dialog has a name, and a button that lights up says so. Headless: reads the page and the code. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { markOn, spokenName } from './src/spoken.js';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const page = fs.readFileSync(path.join(HERE, 'index.src.html'), 'utf8');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const code = walk(path.join(HERE, 'src')).map((f) => ({ f: path.relative(HERE, f), s: fs.readFileSync(f, 'utf8') }));
const at = (s, i) => s.slice(0, i).split('\n').length;
/** The attributes of each h(tag, {...}) call, as written. */
function* made(tag) {
  for (const { f, s } of code) for (const m of s.matchAll(new RegExp(`\\bh\\('${tag}', (?=\\{)`, 'g'))) {
    let d = 0, q = null, k = m.index + m[0].length; const from = k;
    for (; k < s.length; k++) { const c = s[k]; if (q) { if (c === '\\') k++; else if (c === q) q = null; continue; } if (c === "'" || c === '"') q = c; else if (c === '{') d++; else if (c === '}' && --d === 0) break; }
    yield { where: `${f}:${at(s, m.index)}`, attrs: s.slice(from, k + 1), after: s.slice(k + 1, k + 260) };
  }
}
const fake = (role) => { const a = role ? { role } : {}, c = new Set(); return { a, c, getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = v; }, classList: { toggle: (n, on) => (on ? c.add(n) : c.delete(n)) } }; };

test('every tab says whether it is selected, from the first moment and after each change', () => {
  const tabs = page.match(/<[a-z]+[^>]*role="tab"[^>]*>/g);
  assert.ok(tabs.length >= 14, `${tabs.length} tabs`);
  for (const t of tabs) assert.match(t, /aria-selected="(true|false)"/, t);
  for (const strip of page.match(/<(\w+)[^>]*role="tablist"[\s\S]*?<\/\1>/g)) { assert.match(strip, /^<[^>]*aria-label/); assert.equal((strip.match(/aria-selected="true"/g) || []).length, 1, strip.slice(0, 120)); }
  const t = fake('tab'); markOn(t, true); assert.deepEqual([t.a['aria-selected'], t.c.has('on')], ['true', true]); markOn(t, false); assert.deepEqual([t.a['aria-selected'], t.c.has('on')], ['false', false]);
  const b = fake(); markOn(b, true); assert.equal(b.a['aria-pressed'], 'true'); assert.equal(b.a['aria-selected'], undefined);
  for (const { f, s } of code) for (const m of s.matchAll(/\('(button[^']*|\[data-[^']*|\.ptabs[^']*)'\)[^\n]*classList\.toggle\('on'[^\n]*/g)) assert.ok(/'aria-(pressed|selected)'/.test(m[0]), `${f}:${at(s, m.index)} lights a button without saying so: use markOn`);
  for (const m of made('button')) if (/role: 'tab'/.test(m.attrs)) assert.match(m.attrs, /aria-selected/, m.where);
});

test('the tools that switch say whether they are on', () => {
  const tools = page.match(/<button[^>]*data-(?:mode|gz)="[^>]*>/g);
  assert.equal(tools.length, 4);
  for (const t of tools) assert.equal(/class="ib on"/.test(t) ? 'true' : 'false', /aria-pressed="(\w+)"/.exec(t)[1], t);
});

test('every dialog has a name', () => {
  const ids = new Set([...page.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const boxes = page.match(/<[a-z]+[^>]*(?:role="(?:alert)?dialog")[^>]*>|<dialog[^>]*>/g);
  assert.ok(boxes.length >= 12, `${boxes.length} dialogs`);
  for (const d of boxes) { const by = /aria-labelledby="([^"]+)"/.exec(d); assert.ok(by ? ids.has(by[1]) : /aria-label="[^"]+"/.test(d), d); }
  for (const tag of ['dialog', 'section', 'div']) for (const m of made(tag)) if (tag === 'dialog' || /role: '(alert)?dialog'/.test(m.attrs)) assert.match(m.attrs, /aria-label/, m.where);
  for (const { f, s } of code) for (const m of s.matchAll(/createElement\('dialog'\)/g)) assert.match(s.slice(m.index, m.index + 500), /aria-label/, `${f}:${at(s, m.index)}`);
  for (const { f, s } of code) for (const m of s.matchAll(/<dialog[^>]*>|<[a-z]+[^>]*role="dialog"[^>]*>/g)) assert.match(m[0], /aria-label/, `${f}:${at(s, m.index)}`);
});

test('a button that lights up says it is on, or its name changes with it', () => {
  let n = 0;
  for (const m of made('button')) {
    if (!/class:[^,]*\?\s*'[^']*\bon\b[^']*'/.test(m.attrs)) continue; n++;
    const renamed = /title: [^,]*\?\s*'/.test(m.attrs) || /^, [^)]*\? *'[^']*' *: *'/.test(m.after);
    assert.ok(/aria-(?:pressed|selected|checked|expanded|current)/.test(m.attrs) || renamed || /\.\.\.extra\.attrs/.test(m.attrs), `${m.where} ${m.attrs.slice(0, 120)}`);
  }
  assert.ok(n >= 12, `${n} buttons`);
});

test('a button that shows only a sign is named by its tip', () => {
  assert.equal(spokenName('button', { title: 'Remove this layer' }, ['×']), 'Remove this layer');
  assert.equal(spokenName('button', { title: 'Lock' }, ['□']), 'Lock');
  assert.equal(spokenName('button', { title: 'Move', 'aria-label': 'Move the lid' }, ['✥']), null);
  assert.equal(spokenName('button', { title: 'Press G' }, ['Move']), null);
  assert.equal(spokenName('span', { title: 'x' }, ['●']), null);
  for (const m of made('button')) { const sign = /^, '([^'\p{L}\p{N}]+)'\)/u.exec(m.after); if (sign) assert.match(m.attrs, /title:|title,|aria-label/, `${m.where} shows only ${sign[1]}`); }
});
