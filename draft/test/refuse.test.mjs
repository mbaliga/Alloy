// What a drawing file may hold: nothing in it may run, and what Draft could not draw is refused in words or left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, act, tryAct, toFile, fromFile, usable, exprUnits } from '../src/doc.js';
import { toSVG } from '../src/svg.js';
import { readColour } from '../src/colours.js';

const grey = { color: '#888888', opacity: 1 }, evil = '"><img src=x onerror=alert(1)>';
const draw = () => { let d = newDoc(); const page = d.pages[0].id; d = act(d, [{ op: 'add_frame', page, x: 0, y: 0, w: 100, h: 100, name: 'A' }, { op: 'add_shape', page, kind: 'rect', x: 10, y: 10, w: 20, h: 20, fill: grey }]).doc; return { d, page }; };
const file = (change) => { const o = JSON.parse(toFile(draw().d)); change(o, o.pages[0]); return JSON.stringify(o); };

test('a tag, a colour, an id or a name from a file cannot carry a script', () => {
  const d = fromFile(file((o, p) => { p.nodes[0].tag = evil; p.nodes[0].id = evil; p.nodes[0].name = evil; p.nodes[1].font = evil; })), n = d.pages[0].nodes[0]; assert.equal(n.tag, undefined); assert.match(n.id, /^[\w.-]+$/); assert.equal(n.name, evil, 'a name is only ever shown as text'); assert.doesNotMatch(toSVG(d.pages[0].nodes), /<img/);
  for (const f of [(p) => { p.nodes[0].fill = { color: `#fff${evil}`, opacity: 1 }; }, (p) => { p.nodes[1].stroke = { color: 'url(javascript:alert(1))', width: 1, opacity: 1, cap: 'round', join: 'round' }; }]) assert.throws(() => fromFile(file((o, p) => f(p))), /This drawing is damaged: [^.]*colour is written #rrggbb\.$/);
});
test('sizes, points, grids and units that are no numbers are refused or put right', () => {
  for (const f of [(p) => { p.nodes[1].w = '40'; }, (p) => { p.nodes[1].x = null; }, (p) => { p.nodes[1].type = 'script'; }, (p) => { p.nodes = { length: 1 }; }]) assert.throws(() => fromFile(file((o, p) => f(p))), /damaged|not/); assert.ok(fromFile(file((o) => { o.grid = { size: 'x', every: -1, show: evil }; })).grid.size > 0); assert.throws(() => fromFile(file((o, p) => { p.nodes[0].grids = [{ kind: evil }]; })), /layout grid is columns/);
});
test('two layers with one id get one each, and a constraint on nothing is left out', () => {
  const d = fromFile(file((o, p) => { p.nodes[1].id = p.nodes[0].id; p.constraints = [{ id: 'c1', type: 'distance', refs: ['gone:nw', 'gone:ne'], value: 5 }]; })); assert.notEqual(d.pages[0].nodes[0].id, d.pages[0].nodes[1].id); assert.equal((d.pages[0].constraints || []).length, 0);
});
test('one layer that cannot be drawn does not refuse a whole import', () => {
  const r = usable([{ kind: 'rect', x: 0, y: 0, w: 0, h: 5, fill: grey }, { kind: 'rect', x: 0, y: 0, w: 5, h: 5, fill: grey }]); assert.equal(r.nodes.length, 1); assert.equal(r.left, 1);
});

test('changing the unit leaves every size alone, and expressions keep the unit they were written in', () => {
  let { d, page } = draw(); const id = d.pages[0].nodes[1]?.id ?? d.pages[0].nodes[0].children[0].id, w = () => { const all = []; const go = (l) => l.forEach((n) => { all.push(n); go(n.children || []); }); go(d.pages[0].nodes); return all.find((n) => n.id === id).w; };
  d = act(d, [{ op: 'set_param', name: 'width', expr: '150' }, { op: 'add_constraint', page, type: 'distance', refs: [`${id}:nw`, `${id}:ne`], axis: 'x', expr: 'width' }]).doc; assert.ok(Math.abs(w() - 150) < 1e-6); d = act(d, [{ op: 'set_units', units: 'in' }]).doc; assert.ok(Math.abs(w() - 150) < 1e-6, 'nothing is 25.4 times larger'); assert.equal(exprUnits(d), 'mm');
  d = act(d, [{ op: 'set_param', name: 'width', expr: '100' }]).doc; assert.ok(Math.abs(w() - 100) < 1e-6); d = fromFile(toFile(d)); assert.equal(exprUnits(d), 'mm'); d = act(d, [{ op: 'set_units', units: 'mm' }]).doc; assert.equal(d.exprUnits, undefined); assert.ok(Math.abs(w() - 100) < 1e-6);
});
test('colours are read in every way a file writes them', () => {
  const hex = (c) => { const r = readColour(c); return r && (r.color || r); }; assert.equal(JSON.stringify(hex('rebeccapurple')).includes('663399'), true); for (const c of ['#f00', '#ff0000', 'rgb(255,0,0)', 'rgb(100% 0% 0%)', 'hsl(0,100%,50%)', 'RED']) assert.ok(JSON.stringify(hex(c)).includes('ff0000'), c); assert.ok(!tryAct(draw().d, [{ op: 'add_shape', kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill: { color: 'red', opacity: 1 } }]).ok);
});
