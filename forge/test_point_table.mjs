// The sketch point table acts on the points as the document holds them now, not as the table last drew them
// (the inspector redraws when the build of a change lands, so a quick edit then Add or Remove must keep the edit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pointTable } from './src/modelling-ui.js';

const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat() });
const all = (n, out = []) => { if (n && typeof n === 'object') { out.push(n); (n.kids || []).forEach((k) => all(k, out)); } return out; };
const find = (root, key, val) => all(root).find((n) => n.attrs && n.attrs[key] === val);
const drawn = [['0', '0'], ['20', '0'], ['20', '20'], ['0', '20']];

test('Add point after an edit the table has not redrawn yet keeps the edit', () => {
  let doc = drawn.map((p) => [...p]), out = null;
  const t = pointTable(h, { pts: drawn }, false, (n) => { out = n; }, () => doc);
  doc = doc.map((p) => [...p]); doc[1][0] = '30'; // the edit is in the document; the table still shows 20
  find(t, 'data-pt-add', '1').attrs.onclick();
  assert.equal(out.length, 5);
  assert.equal(out[1][0], '30', 'the edit survives Add point');
  assert.deepEqual(out[4], ['10', '20'], 'the new point follows the last point');
});

test('Remove after a change the table has not redrawn yet acts on the current points', () => {
  let doc = [...drawn.map((p) => [...p]), ['5', '5']], out = null; // a fifth point was added; the table still shows four rows
  const t = pointTable(h, { pts: drawn }, false, (n) => { out = n; }, () => doc);
  find(t, 'data-pt-del', '3').attrs.onclick();
  assert.deepEqual(out, [['0', '0'], ['20', '0'], ['20', '20'], ['5', '5']]);
});

test('a cell edit starts from the current points; never fewer than two points', () => {
  let doc = drawn.map((p) => [...p]), out = null;
  doc[0][1] = '7';
  const t = pointTable(h, { pts: drawn }, false, (n) => { out = n; }, () => doc);
  find(t, 'data-pt', '2.0').attrs.onchange({ target: { value: '25' } });
  assert.equal(out[0][1], '7', 'an earlier edit is kept');
  assert.equal(out[2][0], '25');
  out = null; doc = [['0', '0'], ['1', '1']];
  find(t, 'data-pt-del', '0').attrs.onclick();
  assert.equal(out, null, 'a two-point sketch keeps both points');
});

test('without a current() the table falls back to the points it drew', () => {
  let out = null;
  const t = pointTable(h, { pts: drawn }, false, (n) => { out = n; });
  find(t, 'data-pt-del', '0').attrs.onclick();
  assert.equal(out.length, 3);
});
