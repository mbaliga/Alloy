// Every field of the Inspector has a name of its own for a screen reader (src/field-names.js), on a stand-in for the page: only what the module asks of an element.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fieldName, nameFields } from './src/field-names.js';
import { h as el, nameIn } from './tools/tiny-dom.mjs';
import { pointTable } from './src/modelling-ui.js';

const label = (word, unit) => el('label', {}, el('span', { class: 'lb' }, word), unit ? el('span', { class: 'un' }, unit) : null);
test('a number, a list, three axes and a table of points are each named, with the unit; a name that is there stays', () => {
  const box = el('div', {},
    el('div', { class: 'fld' }, label('wall', 'mm'), el('input', { value: '2' })), el('div', { class: 'fld' }, label('style'), el('select', {})),
    el('div', { class: 'fld v3' }, label('pos', 'mm'), el('div', { class: 'vec' }, [0, 1, 2].map(() => el('input', {})))),
    el('div', { class: 'fld' }, label('points'), pointTable(el, { pts: [['0', '0'], ['5', '1', '0.2']] }, false, () => {})),
    el('div', { class: 'fld' }, label('print'), el('select', { 'aria-label': 'How Shell is printed' })));
  assert.equal(nameFields(box), 2 + 3 + 6); assert.deepEqual(nameIn(box, 'input, select'), ['wall, mm', 'style', 'pos x, mm', 'pos y, mm', 'pos z, mm', 'point 1 u, mm', 'point 1 v, mm', 'point 1 bulge', 'point 2 u, mm', 'point 2 v, mm', 'point 2 bulge', 'How Shell is printed']);
  assert.equal(nameFields(box), 0); assert.equal(nameFields(null), 0); assert.equal(fieldName('depth', '', 'mm'), 'depth, mm');
});
test('the Inspector names its fields every time it is drawn', () => {
  assert.match(readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), /function renderInspector\(\) \{ drawInspector\(\); nameFields\(\$\('#insp'\)\); \}/);
});
