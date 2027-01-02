// Wishes said the other way round ("less wide", "no rounded corners", "no hdmi opening"), things x turns, over a plain box, a case round a board, a bare board and a spot that is pointed at. What is
// checked is the design that comes out, and not only the words: what is asked less of never grows, and what is asked away never takes something else with it.   node --test test_turned_words.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { turned, turns, unheard, leaveOut } from './src/turned-words.js';
import { starterProject } from './src/starter.js';
import { boxSizes, boxPlates } from './src/box-words.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { applyOps, wizardProject, emptyProject } from '../packages/core/src/model.js';

const user = { actor: 'user' }, apply = (P, ops) => applyOps(P, ops, user).project, copy = (P) => JSON.parse(JSON.stringify(P)), num = (v) => +(+v).toFixed(3);
const BOARD = starterProject(), asset = Object.keys(BOARD.assets)[0], EMPTY = emptyProject();
const make = (P, ...texts) => texts.reduce((Q, t) => { const r = localPlan(t, copy(Q), { bodies: [] }); assert.ok(r.ops.length || r.start, `${t}: ${r.say}`); return apply(r.start || Q, r.ops); }, P);
const CASE = make(BOARD, 'design a case with 2.4 mm walls, 1.5 mm clearance, 4 vents and 4 mm corner radius', 'make it 90 mm long, 55 mm wide and 30 mm high');
const BOX = make(EMPTY, 'box 120 x 80 x 40 mm with 3 mm walls');
const enclosure = (P) => P.features.find((f) => f.type === 'enclosure');
/** What a design is, in numbers: its outside size, walls, room, corners, vents, every opening in the wall and the parts of the board. */
function is(P) {
  const e = enclosure(P), ports = P.pcb ? Object.fromEntries((P.pcb.components || []).filter((c) => c.opening || ((P.pcb.portOverrides || {})[c.name] || {}).remove).map((c) => { const o = (P.pcb.portOverrides || {})[c.name] || {}; return [c.name, o.remove ? 0 : 1 + (o.pad ?? 0.3) + (o.padW || 0) + (o.padH || 0)]; })) : {};
  const parts = P.assets && P.assets[asset] ? P.assets[asset].parts.filter((p) => !p.deleted).length : 0, slots = P.features.filter((f) => f.type === 'slot' && !f.suppressed), one = slots[0] || {};
  const common = { ports, parts, vents: slots.reduce((n, f) => n + (Number(f.patN) || 1), 0), ventW: num(one.width || 0) };
  if (e) { const s = caseSize(P); return { ...common, long: num(s.length), wide: num(s.width), tall: num(s.height), thick: num(e.wall), room: num(e.clearance), round: roundOf(e), screws: /screw/.test(e.cap || '') }; }
  if (P.params.some((p) => p.name === 'innerH')) { const s = boxSizes(P), w = boxPlates(P); return { ...common, long: num(s.length), wide: num(s.width), tall: num(s.height), thick: num(w.wall), round: num((P.params.find((p) => p.name === 'cornerR') || {}).expr || 0) }; }
  return common;
}
const roundOf = (e) => num(Math.max(...e.spec.stations[e.style === 'bullet' ? 'bullet' : 'monolith'].flatMap((s) => [s[5], s[6]]).map(Number)));
/** A sentence, said of a design: what it was, what it is, and the reply. */
function said(t, P0) { const P = copy(P0), r = localPlan(t, P, { bodies: [] }), Q = r.ops.length ? apply(r.start || P, r.ops) : P; return { was: is(P0), now: is(Q), r, Q }; }

const SIZES = { long: ['long', 'longer', 'shorter', 'length', 'short'], wide: ['wide', 'wider', 'narrower', 'width', 'narrow'], tall: ['tall', 'taller', 'lower', 'height', 'low'] };
const rows = []; // [design, sentence, what it is about, which way it may go, 'must' | 'not' | the exact step in mm]
for (const D of ['BOX', 'CASE']) {
  const it = D === 'BOX' ? 'box' : 'case', add = (key, sign, how, ...list) => list.forEach((t) => rows.push([D, t, key, sign, how]));
  for (const [key, [w, more, less, noun, other]] of Object.entries(SIZES)) {
    add(key, -1, 'asked', `less ${w}`, `make it less ${w}`, `not so ${w}`, `make the ${it} not as ${w} as it is`, `a bit less ${w}`, `it should not be so ${w}`, `less ${noun}`);
    add(key, -1, 'not', `no ${more}`, `make it no ${more}`, `don't make it ${more}`, `never ${more}`, `do not make the ${it} ${more}`);
    add(key, -1, -2, `2 mm less ${w}`, `make it 2 mm less ${w}`, `make it less ${w} by 2 mm`, `2 mm ${less}`, `make the ${it} 2 mm less ${w}`); add(key, -1, 'any', `not 2 mm ${more} but 2 mm ${less}`);
    add(key, 1, 2, `2 mm ${more}`, `2 mm less ${other}`); add(key, 1, 'asked', `not so ${other}`, `less ${other}`); add(key, 1, 'not', `no ${less}`, `don't make it ${less}`);
  }
  add('thick', -1, 'must', 'less thick walls', 'walls not so thick', 'make the walls less thick', 'not such thick walls', 'no thick walls', 'without thick walls', 'less wall thickness', 'the walls should not be so thick', 'not thicker walls', 'less rugged', 'not so sturdy', 'less chunky walls', 'not as thick walls');
  add('thick', 1, 'must', 'less thin walls', 'walls not so thin', 'no thin walls', 'the walls should not be so flimsy', 'no thinner walls'); add('thick', -1, 'not', "don't make the walls thicker"); add('thick', 1, 'not', "don't make the walls thinner");
  add('round', -1, 'must', 'no rounded corners', 'without rounded corners', 'less rounded corners', 'corners not so round', 'do not round the corners', 'no corner radius', 'remove the rounded corners', 'less rounding', 'not rounded', 'without rounding', 'the corners should not be rounded', 'less corner radius', 'with no rounded edges', 'not so round');
  add('round', -1, 'not', 'no rounder corners'); add('round', 1, 'any', 'no sharp corners', 'without sharp edges', 'less sharp corners', 'corners not so sharp', 'no square corners', 'not so boxy');
}
const of = (key, sign, how, ...list) => list.forEach((t) => rows.push(['CASE', t, key, sign, how]));
of('room', -1, 'must', 'less room around the parts', 'not so much room around the parts', 'less clearance', 'less space inside', 'not so roomy', 'not so spacious', 'reduce the clearance', 'make it less roomy'); of('room', -1, 'not', 'without extra room', 'no more clearance', 'no extra space'); of('room', 1, 'must', 'less tight', 'not so tight', 'not so snug', 'less cramped');
of('vents', -1, 'must', 'less vents', 'fewer vents', 'no vents', 'without vents', 'not so many vents', 'no ventilation', 'without any vent slots', 'remove the vents'); of('vents', -1, 'not', "don't add vents"); of('ventW', -1, 'must', 'less wide vents', 'vents not so wide', 'make the vents less wide', 'narrower vents'); of('ventW', -1, 'not', 'no wider vents');
const GOES_WITH = { thick: ['long', 'wide', 'tall'], vents: ['ventW'], ventW: [], room: ['long', 'wide', 'tall'], round: [] }; // a wall moves the outside of a plain box; no vents have no width

test(`${rows.length} sentences over sizes, walls, corners, room and vents: what is asked less of never grows, and nothing else changes`, () => {
  assert.ok(rows.length >= 200, `${rows.length}`);
  for (const [D, t, key, sign, how] of rows) {
    const { was, now, r } = said(t, { BOX, CASE }[D]), by = num(now[key] - was[key]), at = `${D}: ${t} -> ${key} ${was[key]} > ${now[key]} (${r.say})`;
    assert.ok(by * sign >= 0, at); if (typeof how === 'number') assert.ok(Math.abs(by - how) < 0.011, at); if (how === 'must') assert.ok(by, at);
    if (how === 'not' || how === 'asked') { assert.deepEqual(r.ops, [], at); assert.match(r.say, how === 'asked' ? /How much \w+\? Say it with a number/ : /^Nothing changed|was not done/, at); }
    for (const k of Object.keys(was)) if (k !== key && !(GOES_WITH[key] || []).includes(k)) assert.deepEqual(now[k], was[k], `${at}: ${k} changed too`);
  }
});

const PORTS = { MINI_HDMI: ['hdmi', 'mini hdmi'], USB_DATA: ['usb data'], USB_POWER: ['usb power'], MICRO_SD_SOCKET: ['micro sd', 'sd card'], CAMERA_CONNECTOR: ['camera'] };
const CLOSED = (n) => [`no ${n} opening`, `no ${n} hole`, `without the ${n} opening`, `without an ${n} cutout`, `with no ${n} port opening`, `without a hole for the ${n}`, `no hole for ${n}`, `no opening for the ${n}`, `the ${n} needs no opening`, `the ${n} doesn't need a hole`, `close the ${n} opening`, `cover the ${n} opening`,
  `i don't want an opening for the ${n}`, `don't make an opening for the ${n}`, `remove the ${n} opening`, `no longer need the ${n} opening`, `we do not need the ${n} port`, `never cut a hole for the ${n}`];
const MADE = (n) => [`make a case with no ${n} opening`, `design a case without the ${n} opening`, `a red case, no ${n} opening`, `design a case with 2 mm walls and no hole for the ${n}`];
test('an opening that is not wanted is closed: the others stay open, and the part behind it stays on the board', () => {
  let n = 0; for (const [port, names] of Object.entries(PORTS)) for (const name of names) for (const [P, list] of [[CASE, [...CLOSED(name), ...MADE(name)]], [BOARD, MADE(name)]]) for (const t of list) {
    const { now, r } = said(t, P); n++; assert.equal(now.parts, 10, `${t}: a part went (${r.say})`); assert.deepEqual(Object.keys(now.ports).filter((k) => !now.ports[k]), [port], `${t}: ${r.say}`);
  }
  assert.ok(n > 150, `${n}`);
  const two = said('design a case without hdmi and camera openings', BOARD); assert.deepEqual(Object.keys(two.now.ports).filter((k) => !two.now.ports[k]).sort(), ['CAMERA_CONNECTOR', 'MINI_HDMI'], two.r.say);
});
test('no case yet: an opening has to wait for one, and the part is not deleted in its place', () => {
  for (const name of ['hdmi', 'usb data', 'camera']) for (const t of CLOSED(name).filter((x) => /opening|cutout/.test(x))) { const { now, r } = said(t, BOARD); assert.equal(now.parts, 10, `${t}: ${r.say}`); assert.deepEqual(r.ops, [], t); assert.match(r.say, /There is no case yet, so there are no openings\. Say "design a case"/, t); }
  for (const t of ['remove the hdmi and the camera opening', 'delete the openings for hdmi and camera', 'remove the hdmi, camera and usb data openings', 'remove the hdmi opening and make it red', 'remove the hdmi opening, 2 mm walls', 'remove all openings']) assert.equal(said(t, BOARD).now.parts, 10, t);
  const shut = (t) => Object.values(said(t, CASE).now.ports).filter((v) => !v).length; assert.equal(shut('remove the hdmi and the camera opening'), 2); assert.equal(shut('remove the hdmi, camera and usb data openings'), 3); for (const t of ['remove the hdmi, camera and sd openings', 'no hdmi, camera and sd openings', 'close the hdmi, the camera and the sd opening', 'delete the openings for hdmi, camera and sd']) { assert.equal(shut(t), 3, t); assert.equal(said(t, CASE).now.parts, 10, t); } assert.equal(shut('remove all openings'), 5); assert.equal(shut('remove the hdmi opening and make it red'), 1);
  assert.match(said('remove the hdmi opening', BOARD).r.say, /design a case with no hdmi opening/); assert.equal(said('remove the hdmi connector', BOARD).now.parts, 9, 'the part itself still goes when it is the part that is named');
});
test('the opening of a plain box is one of its steps', () => {
  const W = wizardProject({ name: 'Box' }), usb = W.features.find((f) => f.name === 'USB-C'); for (const t of ['remove the usb-c opening', 'no usb-c opening', 'close the usb-c hole', 'cover the usb c opening', 'remove the usb-c']) { const { r } = said(t, W); assert.deepEqual(r.ops.map((o) => [o.op, o.id]), [['remove_feature', usb.id]], `${t}: ${r.say}`); }
  assert.match(said('no hdmi opening', W).r.say, /There is nothing called "hdmi opening" here/);
});
test('a mini HDMI is a connector, and no word for a small case', () => {
  for (const t of ['make a case with no mini hdmi opening', 'design a case for the mini hdmi']) { const { now, r } = said(t, BOARD); assert.doesNotMatch(r.say, /compact/, t); assert.equal(now.thick, 1.6, t); } assert.match(said('a mini case', BOARD).r.say, /compact/);
});

test('a first case with something left out has it left out, and the rest as it was asked', () => {
  const made = (t, P = BOARD) => { const x = said(t, P); return { ...x.now, say: x.r.say }; };
  for (const t of ['design a case without vents', 'make a case but no vents', "design a case, don't add vents", 'a case with rounded corners but no vents']) assert.equal(made(t).vents, 0, t); assert.ok(made('design a case').vents > 0);
  for (const t of ['design a case with no rounded corners', 'a case without rounded corners', 'design a case, sharp corners']) assert.equal(made(t).round, 0.5, t); assert.ok(made('a case without sharp corners').round >= 2.6);
  for (const t of ['a case with no screws', 'make a case but no vents and no screws']) assert.equal(made(t).screws, false, t);
  const both = made('case with no hole for the camera and no vents', CASE); assert.equal(both.ports.CAMERA_CONNECTOR, 0); assert.equal(both.vents, 0); assert.equal(both.say.split('Designed a fitted enclosure').length, 2, both.say);
  assert.doesNotMatch(made('design a case with no rounded corners', CASE).say, /Kept:[^.]*corners/); assert.match(made('design a case with 3 mm top corner radius', CASE).say, /top corners rounded to 3 mm.*Kept:.*bottom corners rounded 4 mm/);
});
test('a turn that no rule can honour is said, and never read as its opposite', () => {
  for (const t of ['design a case, not compact', 'a red case, not blue', 'design a case, not snap-fit', 'design a case instead of a box']) { const { now, r } = said(t, BOARD); assert.equal(now.thick, 1.6, `${t}: ${r.say}`); assert.match(r.say, /Not used: "not |was not done/, t); assert.doesNotMatch(r.say, /Not done: .*was not done/, t); }
  const { no } = turned('make it less organic and less zesty'); assert.match(no, /less zesty/);
});

test('turned: the words that come out, and the sentences that are left alone', () => {
  for (const [t, want] of [['less wide', 'narrower'], ['make it less rugged', 'thinner walls'], ['a case with no rounded corners', 'a case sharp corners'], ['not so many vents', 'fewer vents'], ['less tall', 'make it lower'], ['2 mm less tall', '2 mm lower'], ['no hdmi opening', 'close the hdmi opening'], ['no wider', "don't make it wider"]]) assert.equal(turned(t).text, want, t);
  for (const t of ['engrave "no exit" on the lid', 'write NO SMOKING on it', 'why is it not wider?', 'is it less wide now?', 'less than 80 mm long', 'no more than 2 mm walls', 'no holes', 'without screws', 'add a hole without a thread', 'rename it to less wide', 'a case no larger than 90 mm']) assert.equal(turned(t).text, t);
  assert.equal(turned('less deep', { hole: true }).text, 'shallower'); assert.equal(turned('a less high opening').text, 'a shorter opening');
});
test('turns, unheard and leaveOut: a clause that does the same with its "not" as without it was not heard', () => {
  assert.deepEqual(turns('make it red, not shiny').map((c) => c.bare), ['shiny']); const plan = (t) => ({ ops: /red/.test(t) ? [{ op: 'paint' }] : [] });
  assert.deepEqual(unheard('make it wide and not red', plan).map((c) => c.t), ['not red']); assert.deepEqual(unheard('make it wide and not blue', plan), []); assert.equal(leaveOut('make it wide and not red', 'not red'), 'make it wide');
});

const V = CASE.features.find((f) => f.type === 'slot'), hdmi = CASE.assets[asset].parts.findIndex((p) => p.name === 'MINI_HDMI'), ctx = { bodies: [{ name: 'Shell', bbox: { min: [-45, -3.65, -27.5], max: [45, 26, 27.5] } }] };
const AT = { port: { kind: 'part', asset, i: hdmi, name: 'MINI_HDMI' }, vents: { kind: 'feature', id: V.id, name: V.name, body: 'Shell' }, body: { kind: 'body', name: 'Shell' } };
test('the same turns about the thing that is pointed at', () => {
  const go = (t, f) => { const r = planFocus(t, f, CASE, ctx), Q = (r.ops || []).length ? apply(CASE, r.ops) : CASE; return { r, now: is(Q), Q }; }, was = is(CASE);
  for (const t of ['no opening', 'without an opening', 'no opening here', 'it needs no opening']) { const { now, r } = go(t, AT.port); assert.equal(now.ports.MINI_HDMI, 0, `${t}: ${r.say}`); assert.equal(now.parts, 10, t); }
  for (const t of ['a less wide opening', 'make it less tall', 'less wide', 'not so tight', 'no wider', '2 mm less wide', 'not open']) { const { now } = go(t, AT.port); assert.ok(now.ports.MINI_HDMI <= was.ports.MINI_HDMI || /tight/.test(t), t); assert.equal(now.wide, was.wide, `${t}: not the whole case`); }
  for (const t of ['less wide', 'not so wide', '2 mm less wide', 'make them less wide']) { const { now, r } = go(t, AT.vents); assert.ok(now.ventW < was.ventW, `${t}: ${r.say}`); assert.equal(now.wide, was.wide, t); }
  for (const t of ['less vents', 'fewer', 'not so many', 'no vents', 'no vents here', 'without these', 'remove them']) { const { now, r } = go(t, AT.vents); assert.ok(now.vents < was.vents, `${t}: ${r.say}`); }
  for (const t of ['not so long', 'make them less long']) { const { Q } = go(t, AT.vents); assert.ok(Number(Q.features.find((f) => f.id === V.id).length) < Number(V.length), t); }
  for (const t of ['less thick', 'walls not so thick']) assert.ok(go(t, AT.body).now.thick < was.thick, t); for (const t of ['less room inside', 'not so much room inside']) assert.ok(go(t, AT.body).now.room < was.room, t);
});

test('the size of a screw is its own: M2.5 is not 5 screws, and a case that has none says so', () => {
  const cases = Object.fromEntries(['slide', 'snap', 'clamshell', 'sleeve'].map((architecture) => [architecture, apply(BOARD, [{ op: 'design_enclosure', architecture }])]));
  for (const t of ['with m2.5 screws', 'm2.5 screws', '4 m2.5 screws', 'use m2.5 screws']) {
    for (const k of ['slide', 'snap']) { const { r } = said(t, cases[k]); assert.deepEqual(r.ops, [], `${k}: ${t}`); assert.match(r.say, /No screws were added: (?:a sliding lid is held by its rails|the halves of a snap-fit clip together)/, t); }
    for (const k of ['clamshell', 'sleeve']) assert.equal(enclosure(said(t, cases[k]).Q).fastener, 'M2.5', `${k}: ${t}`);
  }
});
test('"reopen it" brings an opening back and never makes more room round the parts', () => {
  const one = make(CASE, 'close the hdmi opening'), two = make(one, 'close the camera opening'); for (const t of ['reopen it', 'open it again', 'restore it', 'open it']) {
    const a = said(t, one); assert.ok(Object.values(a.now.ports).every(Boolean), `${t}: ${a.r.say}`); assert.equal(a.now.room, 1.5, t); const b = said(t, two); assert.deepEqual(b.r.ops, [], t); assert.match(b.r.say, /Which opening\? Mini HDMI and camera connector are closed\./i, t); assert.match(said(t, CASE).r.say, /No opening is closed/, t);
  }
});
