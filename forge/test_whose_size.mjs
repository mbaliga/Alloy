// What a plain sentence does, one sentence to a line: whose its sizes are, what it denies, what it complains of and what it only asks. A size belongs to the last thing the sentence names, across
// commas and "and", until the design is meant again; what is not wanted or only asked changes nothing.   node --test test_whose_size.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { localPlan } from './src/local-prompt.js';
import { readSizes } from './src/size-subject.js';
import { readWish, inPickedUnit, sayInUnit, insideSizes } from './src/wish-words.js';
import { inMm } from './src/read-words.js';
import { starterProject } from './src/starter.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { boxSizes } from './src/box-words.js';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';

const PLAIN = emptyProject(); PLAIN.features.push(defaultFeature('box', { body: 'Body', size: ['60', '40', '20'] }));
const CASE = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, BOX = wizardProject({ name: 'Box' }), EMPTY = emptyProject(), BOARD = starterProject();
const r1 = (v) => Math.round(v * 10) / 10;
/** What a sentence does to a design, in a few words: its outside size when that changed, a colour, a run ... or '' when nothing changes. */
function does(t, P) {
  const r = localPlan(t, JSON.parse(JSON.stringify(P)), { bodies: [] }), base = r.start || P, Q = r.ops.length ? applyOps(base, r.ops, { actor: 'user' }).project : base, out = [];
  const size = (X) => { if (X.features.some((f) => f.type === 'enclosure')) { const s = caseSize(X); return [s.length, s.width, s.height].map(r1); } if (X.params.some((p) => p.name === 'innerH')) { const s = boxSizes(X); return [s.length, s.width, s.height].map(r1); } const b = X.features.find((f) => f.type === 'box' && f.body === 'Body'); return b ? b.size.map(Number) : null; };
  const a = size(base), b = size(Q), e = (X) => X.features.find((f) => f.type === 'enclosure') || {}; if (r.start) out.push(`start ${(b || []).join('x')}`); else if (b && String(a) !== String(b)) out.push(b.join('x'));
  const A = e(base), B = e(Q); for (const k of ['clearance', 'wall', 'architecture', 'compact']) if (B[k] !== undefined && String(A[k]) !== String(B[k]) && A.type) out.push(`${k} ${A[k]}>${B[k]}`);
  const colours = JSON.stringify(Q.bodies || {}) !== JSON.stringify(base.bodies || {}) ? Object.values(Q.bodies).map((x) => x.color || x.material).filter(Boolean)[0] : null; if (colours) out.push(colours); if (r.run) out.push(`run ${r.run}`);
  return { r, did: out.join(' '), ops: r.ops };
}
const table = (P, rows) => { for (const [t, want, say] of rows) { const { did, r, ops } = does(t, P); if (want instanceof RegExp) assert.match(did, want, `${t}: ${r.say}`); else assert.equal(did, want, `${t}: ${r.say}`); if (!want) assert.deepEqual(ops, [], `${t}: ${r.say}`); if (say) assert.match(r.say, say, t); } return rows.length; };

const SIZES_PLAIN = [ // a plain box of 60 x 40 x 20 mm
  ['make a hole, 5 mm deep', '', /tap the face, then say "add a 5 mm hole here, 5 mm deep"/], ['cut a slot 20 mm long, 5 mm wide, 3 mm deep', '', /"add a 20 by 5 mm slot here, 3 mm deep"/], ['make a pocket 30 x 20 mm, 5 mm deep', '', /"cut a 30 by 20 mm hole here, 5 mm deep"/],
  ['it needs a hole 10 mm wide and 5 mm deep', '', /"add a 10 mm hole here, 5 mm deep"/], ['4 holes, 3 mm deep', '', /"add 4 holes here, 3 mm deep"/], ['add a knob, 15 mm high', '', /nothing was changed for "knob"/], ['a slit, 2 mm wide', '', /"add a 10 by 2 mm slot here"/],
  ['make a pocket, 5 mm deep', '', /5 mm deep"/], ['make a window 20 x 10 mm, 3 mm high', ''], ['add a tab, 10 mm long', ''], ['make a notch 5 mm wide', ''], ['make a step 10 mm wide and 5 mm high', '', /"step"/], ['add a hole in the corner, 5 mm from the edge', ''],
  ['make a groove 2 mm wide and 1 mm deep', '', /1 mm deep"/], ['I want a hole 5 mm wide', ''], ['make a hole 10 mm deep and 5 mm wide', '', /"add a 5 mm hole here, 10 mm deep"/], ['add a shelf, 30 mm wide', '', /"shelf"/], ['a 5 mm hole, 10 mm deep', '', /"add a 5 mm hole here, 10 mm deep"/],
  ['add a label, 30 mm wide', ''], ['add a foot, 10 mm high', '', /"add a boss here, 10 mm tall"/], ['add a screw hole, 10 mm deep', ''], ['I need a mount, 100 mm long', '', /"mount"/], ['round hole, 10 mm deep', ''], ['the lid is separate, 5 mm high', '', /"lid"/], ['cut a channel, 10 mm wide', ''],
  ['add a 20 mm square, 5 mm high', '', /"square"/], ['add a handle and make it 80 mm long', '', /"handle"/], ['there is an antenna, 100 mm long', '', /"antenna"/], ['my battery is big, 80 mm long', '', /"battery"/], ['increase the height of the handle by 5 mm', '', /"handle"/], ['a 20 mm wide, 30 mm high foot', ''],
  ['leave a gap, 2 mm wide', ''], ['engrave HI, 5 mm high', '', /engrave "HI" here, 5 mm high/],
  ['make it 80 mm long', '80x40x20'], ['make it 80 mm long, 50 mm wide and 30 mm high', '80x50x30'], ['10 mm longer and 5 mm wider', '70x45x20'], ['add a handle, and make the box 80 mm long', '80x40x20', /"handle"/], ['make it red, 80 mm long', /^80x40x20 #c0392b$/], ['make it red and shiny, 80 mm long', /^80x40x20 #c0392b$/],
  ['increase the height by 5 mm', '60x40x25'], ['set the height to 15 mm and the length to 70 mm', '70x40x15'], ['I have a screen, set the width to 80 mm', '60x80x20'], ['make it 5 mm less tall', '60x40x15'], ['I want it 90 mm long and 50 mm wide', '90x50x20'], ['height 25 mm, width 45 mm', '60x45x25'],
  ['make the body 10 mm high, please', '60x40x10'], ['make it 10 mm shorter and add a hole', '50x40x20', /"add a 5 mm hole here"/], ['make a cut 5 mm deep', '', /"cut"/], ['cut it 5 mm deep', '', /"cut"/], ['two of them, 80 mm long', '', /"copies"/], ['with a pocket for a coin 23 mm wide and 2 mm deep', '', /"pocket"/], ['drill a 5 mm hole, 10 mm from the left edge, 8 mm deep', '', /"add a 5 mm hole here, 8 mm deep"/],
];
const SIZES_BOX = [ // the box and lid, 65.2 x 45.2 x 18 mm
  ['make the lid 3 mm thick and the box 90 mm long', '90x45.2x19'], ['rounded corners, 90 mm long', '90x45.2x18'], ['add a handle and make the box 90 mm long', '90x45.2x18'], ['vents, 5 mm wider', '65.2x50.2x18'], ['make it 5 mm bigger', '', /which way\?/],
  ['add a hole, 25 mm high', ''], ['add a foot, 20 mm high', ''], ['I have a screen, 80 mm long', '', /"screen"/], ['put a label on the lid, 100 mm long', '', /"label"/], ['add a battery, 90 mm long and 40 mm wide', '', /nothing was changed for "battery"/], ['add a partition, 70 mm long', '', /nothing was changed for "partition"/],
  ['the cable is thick, 70 mm wide', '', /"cable"/], ['add a speaker 40 mm wide, 25 mm high', ''], ['my battery is big, 80 mm long', ''], ['add a shelf, 100 mm wide', ''], ['the screen is 30 mm wide, 20 mm high', ''], ['make a hole, 20 mm high', ''], ['add a display window 30 mm wide and 25 mm high', ''],
  ['make the box 80 x 60 x 30 mm', '80x60x30'], ['make it 80 x 60 x 30 mm, black with a white lid', /^80x60x30 #/], ['make it 100 x 60 x 30 mm inside', '104x64x34', /100 × 60 × 30 mm inside, 104 × 64 × 34 mm outside/], ['make the inside 100 x 60 x 30 mm', '104x64x34'], ['the inside should be 80 mm long', '84x45.2x18'], ['5 mm taller', '65.2x45.2x23'],
  ['make a 100 by 60 by 30 box', '100x60x30'], ['make it bigger', '', /How much bigger\? Say a size/], ['make it smaller', '', /How much smaller\?/],
];
const SIZES_CASE = [ // a case round the Pi Zero, 68.8 x 36.2 x 16.9 mm
  ['put a 40 mm fan, 30 mm high on top', '', /"fan"/], ['add a battery, 50 mm long and 40 mm wide', '', /"battery"/], ['there is an antenna, 100 mm long', '', /"antenna"/], ['a stand, 50 mm high', '', /"stand"/], ['my desk is small, 90 mm long', '', /"desk"/], ['the battery goes underneath, 60 mm long, 40 mm wide', '', /"battery"/],
  ['add a speaker 40 mm wide, 25 mm high', ''], ['I have a screen, 80 mm long', ''], ['add a strap slot, 20 mm wide', '', /20 mm/], ['make a hole, 40 mm wide', ''], ['the cable is thick, 40 mm wide', ''], ['add a display window 30 mm wide and 20 mm high', ''], ['it sits in a slot, 45 mm wide', ''], ['add a foot, 20 mm high', ''],
  ['there are cables behind it, 100 mm long', '', /"cables"/], ['my hand is 80 mm wide, so make it fit', ''], ['add a 10 mm hole, 3 mm from the edge', '', /"add a 10 mm hole here"/], ['make a pocket 30 x 20 mm, 2 mm deep', '', /"cut a 30 by 20 mm hole here, 2 mm deep"/], ['make it 90 mm long inside', '', /outside of the case/],
  ['a handle for the case, 100 mm long', '', /"handle"/], ['add a screen, a speaker and a battery, 90 mm long', ''],
  ['make it 90 mm long', '90x36.2x16.9'], ['make it red, 90 mm long', /^90x36\.2x16\.9 #c0392b$/], ['make the case 10 mm taller for a battery', '68.8x36.2x26.9'], ['a case for my pi zero, 90 mm long', /^90x36\.2x16\.9/], ['make the case 40 mm wide and 25 mm high', '68.8x40x25'], ['snap fit case 50 mm wide with no vents', /50x.*architecture .*snap/],
  ['can you make it 95 mm long and 40 mm wide?', '95x40x16.9'], ["I'd like it to be 95 mm long, and red", /^95x36\.2x16\.9 #c0392b$/], ['the customer wants it 95 mm long', '95x36.2x16.9'], ['the box must be 95 mm long because of my shelf', '95x36.2x16.9'],
  ['case: 95 mm long, 40 mm wide, 25 mm high', '95x40x25'], ['give it rubber feet and make it 25 mm high', '68.8x36.2x25'], ['there should be a clip, 30 mm long, on the back', '', /"clip"/], ['mount a magnet 10 mm wide, 3 mm high', '', /"magnet"/], ['vents, 20 mm long', ''],
  ['the heatsink is 14 mm high, so make the case higher', '', /"heatsink"/],
  ['design a 100x60x30 case', '100x60x30'], ['add a little stand, about 40 mm tall', '', /"stand"/], ['I want it 90 mm long, 40 mm wide, with vents', '90x40x16.9'], ['bigger by 5 mm', '', /^Nothing changed\. 5 mm which way\?/], ['make the HDMI opening bigger, 5 mm wider', /^68\.8x41\.2x16\.9/],
  ['sliding lid 30 mm high', /x30.*architecture .*slide/], ['two halves with screws, 30 mm high', /x30.*architecture .*clamshell/], ['make it 5 mm less tall', '', /needs 4 mm more height than that/],
];
const DENIED = [
  ['make it not red', '', /Nothing was made red, as you asked/], ["I wouldn't paint it red", ''], ['please no red', ''], ['anything but red', ''], ['blue, not red', /^#2f6fd0$/], ['paint it blue instead of red', /^#2f6fd0$/], ['make it blue rather than red', /^#2f6fd0$/], ['I never want it longer than 100 mm', '', /within the 100 mm asked/],
  ['it should not be red', ''], ["I don't want it red", ''], ["I don't like the blue", ''], ["it can't be red", ''], ['not red', ''], ['I hate black', ''], ["don't make it red", ''], ['it must never be red', ''], ["I don't want it compact", ''], ["I'm not sure about 3 mm walls", ''], ["it shouldn't be rugged", ''],
  ["I don't want it bigger than 80 mm long", '', /within the 80 mm asked/], ['it must not be longer than 90 mm', ''], ["it's not too tight", '', /as you asked/], ['do not change the walls', ''], ['make it black, not white', /^#1d1f21$/],
];
const COMPLAINTS = [
  ['I think it is too heavy', /wall 1\.6>1\.2/], ['the walls feel flimsy', /wall 1\.6>2/], ['the snaps are too tight', '', /What should change about "snaps"/],
  ...['the board is too tight', 'it is too tight', 'the fit is too tight', 'I printed it and it is too tight', 'the case is too small', 'it came out too small', 'this is too tight for my board', 'the case is tight', "it isn't big enough", 'the print is a bit too tight', 'the parts are too tight', 'there is not enough room inside'].map((t) => [t, /clearance 0\.3>0\.8/, /0\.3 -> 0\.8 mm/]),
  ['the case is too big', /clearance 0\.3>0\.2/], ['the walls are too thin', /^(?:.* )?wall 1\.6>2/], ['the walls are too thick', /^(?:.* )?wall 1\.6>1\.2/], ['the case is too high', '', /How much lower\?/], ['it is too long', '', /How much shorter\?|parts set the length/], ['it is 5 mm too narrow', '68.8x41.2x16.9'],
  ['the lid is too tight', '', /How tight the lid sits/], ['the lid is too loose', '', /How tight the lid sits/], ["it's too hot", '', /more vents/], ['the case is small', '', /Do you want it bigger\?/],
];
const QUESTIONS = [
  ['how do I remove the vents?', '', /^Say "remove the vents"/], ['why are there vents?', ''], ['how big is it', '', /68\.8 mm long/], ['can it be smaller?', '', /Say "make it smaller"/], ['what board is this', '', /Raspberry Pi Zero 2 W/], ['how can I make it stronger?', '', /Say "make it stronger"/], ['is it red?', ''], ['should it be 90 mm long?', ''],
  ['how do I make it 90 mm long?', '', /^Say "make it 90 mm long"/], ['export it as stl', '', /^Export makes the file/], ['print it', '', /Choose Export/], ['save it', '', /saved on this device/], ['is it printable', '', /^Check says/], ['print it in PETG', /petg/],
];
// every thing with every way of saying its size: the design never takes it. And every way of asking for the design's own size: it always does
const THINGS = ['hook', 'stand', 'mount', 'label plate', 'battery', 'fan', 'clip', 'cable', 'window', 'phone holder', 'drawer', 'switch', 'coin', 'belt clip', 'foot', 'cut', 'drill guide', 'side panel', 'dial', 'rest'], ONE = ['a', 'a small', 'a big round', 'a nice little', 'another', 'some', 'one more', 'the'];
const FOR_THING = [(a, n, x) => `add ${a} ${n}, ${x}`, (a, n, x) => `I need ${a} ${n} that is ${x}`, (a, n, x) => `there is ${a} ${n}. It should be ${x}`, (a, n, x) => `put ${a} ${n} on the lid and ${x}`, (a, n, x) => `${a} ${n}, it is ${x}`, (a, n, x) => `make it red and add ${a} ${n}, ${x}`, (a, n, x) => `add ${a} ${n} please, about ${x}`, (a, n, x) => `the ${n} is ${x}`, (a, n, x) => `make room for ${a} ${n}, ${x}`];
const WHOLE = ['it', 'the case', 'the box', 'this', 'the whole thing'], FOR_DESIGN = [(w, x) => `make ${w} ${x}`, (w, x) => `${w} should be ${x}, please`, (w, x) => `can you make ${w} ${x}?`, (w, x) => `red, ${x}`, (w, x) => `add a handle and make the box ${x}`, (w, x) => `we need ${w} to be ${x}`, (w, x) => `please resize ${w} to ${x}`, (w, x) => `let's go with ${x}`, (w, x) => `${w} needs to be ${x} because of the shelf`, (w, x) => `I have a small desk, so make it ${x}`];
const STARTS = [ // an empty project
  ['box and lid 100 x 60 x 30 mm', 'start 100x60x30'], ['a box with a lid, 100 x 60 x 30 mm', 'start 100x60x30'],
  ...['sensor box 50 x 50 x 20 mm', 'box 50 x 50 x 20', 'box 50 50 20', 'box L50 W50 H20', 'big wooden box 50 x 50 x 20 mm', 'waterproof box 50 x 50 x 20 mm', 'outdoor enclosure 50 x 50 x 20 mm', 'box 50 x 50 x 20 mm 1.2 mm walls', 'box 50 x 50 x 20 mm without standoffs', 'box 50 x 50 x 20 mm with vents', 'tray 50 x 50 x 20 mm', 'a battery box 50 x 50 x 20 mm', 'box 5 x 5 x 2 cm'].map((t) => [t, 'start 50x50x20']),
  ['box with inside 50 x 50 x 20 mm', 'start 54x54x24', /50 × 50 × 20 mm inside and 54 × 54 × 24 mm outside/], ['box 50 x 50 x 20 mm inside', 'start 54x54x24'], ['box with inner dimensions 50 x 50 x 20 mm', 'start 54x54x24'], ['box, internal size 50 x 50 x 20 mm', 'start 54x54x24'], ['I need 50 x 50 x 20 mm of space inside a box', 'start 54x54x24'],
  ['black box 50 x 50 x 20 mm', /^start 50x50x20 #1d1f21$/], ['sensor box 50 x 50 x 20 mm', 'start 50x50x20', /Not used: "sensor"/], ['a case for a 50 x 30 x 8 mm battery', ''], ['box 30 x 20 x 10 mm', 'start 30x20x10'], ['box 30 x 20 x 6 mm', '', /A box with a lid has to be 6\.5 mm high or more\./], ['box for a 30 x 20 mm board, 10 mm high', '', /^Is 10 mm the height of the box, or of the board with its parts\?/], ['box 10 mm high for a 30 x 20 mm board', 'start 35.2x25.2x10'], ['box 8 mm high for a 30 x 20 mm board', '', /has to be 8\.1 mm high or more\./], ['ESP32 box 60 x 40 x 20 mm', 'start 60x40x20', /no file for that board/], ['box 0.1 m x 0.06 m x 0.03 m', 'start 100x60x30'], ['box 4 in x 2 in x 1 in', 'start 101.6x50.8x25.4'], ['make a 20 mm cube', '', /Draw menu/], ['make a cylinder 20 mm wide and 40 mm tall', '', /Draw menu/], ['what can you do', '', /^Say what to make/],
];

test('a size is never put on the design when it is said of something else, and the reply says what it was said of', () => { const n = table(PLAIN, SIZES_PLAIN) + table(BOX, SIZES_BOX) + table(CASE, SIZES_CASE); assert.ok(n > 90, `${n} sentences`); });
test('a thing in any words keeps its size to itself, and the design takes its own in any words', () => {
  const X = ['50 mm long', '50 mm wide and 30 mm high', '30 mm tall'], Y = ['90 mm long', '90 x 60 x 30 mm', '5 mm wider'], P = [PLAIN, BOX, CASE]; let k = 0, n = 0;
  for (const thing of THINGS) for (const say of FOR_THING) { const t = say(ONE[k % ONE.length], thing, X[k % 3]), Q = P[++k % 3], size = does(t, Q).did.split(' ').filter((w) => /^[\d.]+x[\d.]+x/.test(w)); assert.deepEqual(size, [], t); n++; }
  for (const say of FOR_DESIGN) for (const w of WHOLE) for (const y of Y) { const t = say(w, y), { did } = does(t, P[++k % 3]); assert.match(did, /(?:^| )[\d.]+x[\d.]+x[\d.]+/, t); n++; }
  assert.ok(n >= 300, `${n} sentences`);
});
test('what is not wanted is not done, and a complaint is answered with its opposite', () => { assert.ok(table(CASE, DENIED) + table(CASE, COMPLAINTS) > 35); });
test('a question changes nothing, and what the page does with a button is said with that button', () => { table(CASE, QUESTIONS); assert.deepEqual(['export it', 'print it', 'is it printable'].map((t) => localPlan(t, CASE).choices.map((c) => c.act)), [['export'], ['export'], ['check']]); });
test('an empty project: a full size makes the box whatever stands beside it, inside sizes are inside sizes, and a shape is sent to the Draw menu', () => {
  table(EMPTY, STARTS); assert.ok(SIZES_PLAIN.length + SIZES_BOX.length + SIZES_CASE.length + DENIED.length + COMPLAINTS.length + QUESTIONS.length + STARTS.length >= 150);
  assert.equal(localPlan('make a 20 mm cube', EMPTY).choices[0].act, 'draw'); assert.equal(localPlan('banana', EMPTY).understood, false); assert.match(localPlan('extrude it', EMPTY).say, /needs a sketch/);
  for (const t of ['make a stand for it', 'make a drone']) { const r = localPlan(t, BOARD); assert.deepEqual(r.ops, [], t); assert.match(r.say, /Forge makes a case round this board/, t); }
});
test('the sizes of a sentence and whose they are, read once', () => {
  const of = (t, P = PLAIN) => readSizes(inMm(t), P, { single: true }).sizes.map((s) => s.of);
  for (const [t, want] of [['a case with vents, 90 mm long', [null]], ['a case with a handle, 90 mm long', ['handle']], ['add vents and make it 80 mm long', [null]], ['a case for a battery, 90 mm long', ['battery']], ['20 mm wide, 30 mm high foot', ['foot', 'foot']], ['make the case 2 mm wider and the vents 20 mm long', [null, 'vents']], ['a screen, 50 mm long, and make it 90 mm long', ['screen', null]]]) assert.deepEqual(of(t), want, t);
});
test('the unit picked in the status bar counts for a number without one, and the reply is in it', () => {
  for (const [t, want] of [['make it 3 x 2 x 1', 'make it 76.2 x 50.8 x 25.4 mm'], ['make it 3 long', 'make it 76.2 mm long'], ['make it 30 mm long', 'make it 30 mm long'], ['add 4 holes', 'add 4 holes'], ['8 vents', '8 vents'], ['the board draws 2 W', 'the board draws 2 W'], ['walls 0.1', 'walls 2.54 mm'], ['make it 2 cm high', 'make it 2 cm high'], ['rotate it 90 degrees', 'rotate it 90 degrees']]) assert.equal(inPickedUnit(t, 'in'), want, t);
  assert.equal(inPickedUnit('make it 3 long', 'mm'), 'make it 3 long'); assert.equal(sayInUnit('Body 76.2 × 50.8 mm. Say "2 mm walls".', { len: 'in', dec: 2 }), 'Body 3.00 × 2.00 in. Say "2 mm walls".');
  const P = JSON.parse(JSON.stringify(PLAIN)); P.settings.units = { len: 'in', dec: 2 }; const r = localPlan('make it 3 x 2 x 1', P); assert.deepEqual(r.ops[0].set.size, ['76.2', '50.8', '25.4']); assert.match(r.say, /3\.00 in long/); const E = emptyProject(); E.settings.units = { len: 'in', dec: 2 }; assert.match(localPlan('box 4 x 3 x 2', E).say, /^Made a box and lid, 4\.00 × 3\.00 × 2\.00 in outside/);
});
test('words that only look like a complaint or an inside size are left alone', () => {
  for (const t of ['make it tight', 'make sure the fit is tight', 'compact case', 'the hdmi opening is too small', 'make it as small as possible', 'add a small handle']) assert.equal(readWish(t, CASE), null, t);
  for (const t of ['a 5 mm hole inside', 'clean the inside', 'make it 90 mm long']) assert.equal(insideSizes(t) && t === 'make it 90 mm long', null, t);
});
