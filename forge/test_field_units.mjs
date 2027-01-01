// Units of feature fields (packages/core/src/field-units.js, src/fields.js): every numeric field of every type says whether it is a length, an angle or a plain number, and
// what is shown and typed follows that, never the words of a tip.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TYPES, fieldsFor, defaultFeature, emptyProject, registerExtTypes, unregisterExtTypes, typeDef } from '../packages/core/src/model.js';
import { unitOf, isTerm, paramUnitIn, FIELD_UNITS } from '../packages/core/src/field-units.js';
import { showValue, readValue, showResult, unitWord, paramUnit, showMm, readMm } from './src/fields.js';
import { setUnits, resetUnits } from './src/units.js';
import { pointTable } from './src/modelling-ui.js';
import { distanceRows, xyzText } from './src/measure-hover.js';

const inches = () => setUnits({ len: 'in' }, { persist: false }); afterEach(() => resetUnits());
const EXPR_TEXT = { skin: ['twist', 'taper', 'bulge', 'leanX', 'leanY', 'lobeAmp', 'lobePhase'], ribbon: ['width', 'height', 'twist', 'offset'] };

test('every numeric field of every feature type is marked, and nothing marked is missing from the schema', () => {
  for (const t of Object.keys(TYPES)) for (const fd of fieldsFor(t)) {
    const num = ['num', 'vec3', 'pts'].includes(fd.kind) || (EXPR_TEXT[t] || []).includes(fd.k);
    if (num) assert.ok(typeof fd.unit === 'function' || ['mm', 'deg', ''].includes(fd.unit), `${t}.${fd.k} has no unit: add it to field-units.js`);
    else assert.equal(fd.unit, undefined, `${t}.${fd.k}`);
  }
  for (const [t, u] of Object.entries(FIELD_UNITS)) for (const k of Object.keys(u)) assert.ok(TYPES[t].fields.some((f) => f.k === k), `${t}.${k}`);
});

test('every field of every type: a length typed in inches is stored in mm and comes back; an angle, a count or a factor is never converted', () => {
  let n = 0; inches();
  for (const t of Object.keys(TYPES)) { const T = TYPES[t].fields.find((f) => f.k === 'mode'); for (const mode of T ? T.opts : ['']) { const f = defaultFeature(t, T ? { mode } : {});
    for (const fd of fieldsFor(t)) { if (fd.unit === undefined) continue; const u = unitOf(fd, f); n++;
      if (u === 'mm') { assert.equal(readValue('2', u), '50.8', `${t}.${fd.k}`); assert.equal(showValue('50.8', u), '2'); } else { assert.equal(readValue('45', u), '45', `${t}.${fd.k}`); assert.equal(showValue('45', u), '45'); }
      assert.equal(readValue('wall * 2', u), 'wall * 2'); assert.equal(showValue('wall * 2', u), 'wall * 2');
    } } }
  assert.ok(n > 150, String(n));
  const am = (type, mode) => { const f = defaultFeature(type, { mode }); return unitOf(fieldsFor(type).find((x) => x.k === 'amount'), f); };
  assert.deepEqual(['shear', 'twist', 'taper', 'bend'].map((m) => am('transform', m)), ['', 'deg', '', 'deg']); assert.deepEqual(['twist', 'taper', 'bend', 'wave', 'noise'].map((m) => am('warp', m)), ['deg', '', 'deg', 'mm', 'mm']);
  assert.equal(readValue('45', am('transform', 'twist')), '45');
});

test('a tip that says a length says it for a field that is one', () => {
  for (const t of Object.keys(TYPES)) for (const fd of fieldsFor(t)) if (fd.unit !== undefined && /^[^.]*\(mm\)/.test(fd.tip || '')) assert.notEqual(typeof fd.unit === 'function' ? 'mm' : fd.unit, 'deg', `${t}.${fd.k}`);
});

test('suffixes, results and labels', () => {
  assert.equal(readValue('1in', 'mm'), '25.4'); assert.equal(readValue('1in', ''), '1in', 'a count has no inches'); assert.equal(readValue('1.57079632679 rad', 'deg'), '90'); assert.equal(readValue('2cm', undefined), '20'); assert.equal(readValue('2', undefined), '2');
  assert.equal(unitWord('mm'), 'mm'); assert.equal(showResult(25.4, 'mm'), '= 25.4');
  inches(); assert.deepEqual([unitWord('mm'), unitWord('deg'), unitWord('')], ['in', 'deg', '']); assert.equal(showResult(25.4, 'mm'), '= 1.000 in'); assert.equal(showResult(45, 'deg'), '= 45'); assert.equal(showMm(25.4), 1); assert.equal(readMm('1'), 25.4); assert.ok(Number.isNaN(readMm('')));
  assert.equal(distanceRows([0, 0, 0], [25.4, 0, 0])[0][1], '1.00 in'); assert.equal(xyzText([25.4, 0, 50.8]), 'X 1.00, Y 0.00, Z 2.00 in');
});

test('a sketch table: the points are lengths, the bulge is not; Add goes 10 mm on from an expression too', () => {
  const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat() }), all = (n, out = []) => { if (n && typeof n === 'object') { out.push(n); (n.kids || []).forEach((k) => all(k, out)); } return out; };
  inches(); let out; const t = pointTable(h, { pts: [['0', '0'], ['25.4', '50.8', '0.5']] }, false, (n) => { out = n; }), box = (k) => all(t).find((n) => n.attrs && n.attrs['data-pt'] === k).attrs;
  assert.deepEqual([box('1.0').value, box('1.1').value, box('1.2').value], ['1', '2', '0.5']);
  box('1.0').onchange({ target: { value: '2' } }); assert.equal(out[1][0], '50.8'); box('1.2').onchange({ target: { value: '1' } }); assert.equal(out[1][2], '1');
  const e = pointTable(h, { pts: [['0', '0'], ['L/2', 'W']] }, false, (n) => { out = n; }); all(e).find((n) => n.attrs && n.attrs['data-pt-add']).attrs.onclick(); assert.deepEqual(out[2], ['(L/2) + 10', 'W']);
});

test('a parameter is a length when it is used as one', () => {
  for (const [e, y] of [['wall', true], ['2*wall + 1', true], ['L - wall/2', true], ['max(wall, 1)', true], ['n*wall', false], ['sin(wall)', false], ['wallet', false], ['(wall + 1) * n', false], ['wall^2', false], ['2*(wall + 1)', true], ['n + max(1, (wall))', true]]) assert.equal(isTerm(e, 'wall'), y, e);
  const P = emptyProject(); P.params = [{ name: 'skin', expr: '2' }, { name: 'outer', expr: 'inner + 2*skin' }, { name: 'inner', expr: '30' }, { name: 'turn', expr: '45' }, { name: 'count', expr: '3' }, { name: 'loose', expr: '1' }, { name: 'both', expr: '1' }];
  P.features = [defaultFeature('box', { size: ['outer', 'both', '5'] }), defaultFeature('transform', { mode: 'twist', amount: 'turn' }), defaultFeature('pattern_body', { count: 'count' }), defaultFeature('import', { scale: 'both' })];
  assert.deepEqual(P.params.map((p) => paramUnit(P, p.name)), ['mm', 'mm', 'mm', 'deg', '', '', '']); assert.equal(paramUnit(P, 'pcbL'), 'mm'); assert.equal(paramUnitIn(P, 'gone', fieldsFor), '');
});

test('fields of a package\'s own type: the tip says the unit; every bundled one that is a length or an angle says so', () => {
  let n = 0;
  for (const d of fs.readdirSync('examples/ext', { withFileTypes: true })) if (d.isDirectory()) {
    const m = JSON.parse(fs.readFileSync(`examples/ext/${d.name}/alloy-extension.json`, 'utf8')), defs = (m.contributes || {}).featureTypes || []; if (!defs.length) continue;
    registerExtTypes(m.id, defs); for (const x of defs) for (const fd of typeDef(`${m.id}/${x.id}`).fields) if (['num', 'vec3'].includes(fd.kind)) { n++; assert.equal(fd.unit, fd.k === 'tilt' ? 'deg' : fd.k === 'count' ? '' : 'mm', `${m.id} ${fd.k}`); } unregisterExtTypes(m.id);
  }
  assert.ok(n >= 12);
});

test('the inspector, the parameters and the dialogs go through src/fields.js', () => {
  const src = (f) => fs.readFileSync(`src/${f}`, 'utf8'); assert.doesNotMatch(src('main.js'), /isLenField|tip: 'mm'/);
  for (const f of ['main.js', 'modelling-ui.js', 'organic-ui.js', 'pcb-ui.js', 'parts-panel.js', 'keep-region-ui.js']) assert.match(src(f), /from '\.\/fields\.js'/, f);
});
