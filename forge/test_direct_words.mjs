// The no-model prompt on a board that has its enclosure (src/local-prompt.js, src/direct-words.js): a table of sentences and what each may do. An enclosure that is there is
// designed again only on design words; a named change does that change; a question or a "do not" changes nothing; what was not used is named in the reply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject, defaultFeature } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { caseSize, readSentence } from './src/direct-words.js';

const apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
const P = apply(starterProject(), [{ op: 'design_enclosure' }]);
const bodies = [{ name: 'Shell', volume: 9000, bbox: { min: [-34.4, -3.9, -18.1], max: [33, 13, 18.1] } }, { name: 'Cap', volume: 2000, bbox: { min: [33, -3.9, -18.1], max: [36, 13, 18.1] } }];
const say = (t, Q = P) => localPlan(t, Q, { bodies });
const kinds = (r) => [...new Set(r.ops.map((o) => o.op))].join('+');
const ST = 'xyz.mdhv.structural';

// sentence | ops (distinct kinds, in order) | run | the reply must match
const TABLE = [
  // one thing changed
  ['make it red', 'set_body_color', null, /Shell and Cap red/], ['paint the lid dark blue and the case white', 'set_body_color', null, /Cap dark blue, Shell white/], ['can you make it green please?', 'set_body_color', null, /green/], ['make the cap #1a2b3c', 'set_body_color', null, /Cap #1a2b3c/],
  ['print it in petg', 'set_body_material', null, /in PETG/], ['make the lid out of nylon', 'set_body_material', null, /Cap in PA12/],
  ['make it 100 mm long', 'set_enclosure_stations', null, /100 mm long \(was 68\.8 mm\)/], ['make the case 2 mm wider', 'set_enclosure_stations', null, /38\.2 mm wide \(was 36\.2 mm\)/], ['make it 4 cm wide', 'set_enclosure_stations', null, /40 mm wide/], ['30 mm high', 'set_enclosure_stations', null, /30 mm high/], ['width 50 mm', 'set_enclosure_stations', null, /50 mm wide/], ['wider by 3 mm', 'set_enclosure_stations', null, /39\.2 mm wide/], ['make it 80 mm long and 40 mm wide', 'set_enclosure_stations', null, /80 mm long.*40 mm wide/],
  ['make it 10 mm wide', '', null, /stays 36\.2 mm wide: the board needs 23\.8 mm more width than that\./], ['make it shorter by 5 mm', '', null, /parts set the length/], ['make it wider', '', null, /How much wider\?/],
  ['delete the enclosure', 'remove_feature', null, /deleted the case \(3 steps\)/], ['remove the case', 'remove_feature', null, /deleted/], ['get rid of the box', 'remove_feature', null, /deleted/], ['delete the lid', 'update_feature', null, /Cap left out/], ['remove the vents', 'remove_feature', null, /removed the vents/],
  ['make the hdmi port 1 mm bigger', 'set_port', null, /1\.3 mm larger than the part/], ['close the hdmi port', 'set_port', null, /Closed the opening/], ['make the usb port bigger', '', null, /Which opening\? "usb" fits USB data, USB power/], ['make the usb data port bigger', 'set_port', null, /larger than the part/], ['make the ports bigger', 'set_port', null, /openings for Mini HDMI \([\d.]+ × [\d.]+ mm\), USB data \(/], ['make the vga port bigger', '', null, /None is called "vga"/],
  ['make the vents bigger', 'update_feature', null, /Resized the vents/], ['vents 3 mm wide', 'update_feature', null, /vents 3 mm wide/], ['more vents', 'update_feature', null, /6 -> 8 slots/], ['add vents', '', null, /already has vents/], ['vents 9 mm wide', '', null, /0\.4 to 3\.8 mm/],
  ['rename Cap to Cover', 'rename_body', null, /Renamed Cap to Cover/], ['rename the lid to Cover', 'rename_body', null, /Renamed Cap/],
  // conditions and analyses
  ['power 3 W, how hot does it get', 'set_condition', 'thermal', /3 W of heat in BOARD/], ['the board uses 500 mW', 'set_condition', null, /0\.5 W/], ['how hot does it get at 2.5 watts?', 'set_condition', 'thermal', /2\.5 W/], ['drop test from 2 m', 'ext_set', 'structural', /a drop from 2 m/], ['will it survive a 1.5 m drop?', 'ext_set', 'structural', /1\.5 m/], ['dropped from 50 cm', 'ext_set', 'structural', /0\.5 m/], ['run the heat analysis', '', 'thermal', /heat analysis/], ['is it strong enough?', '', 'structural', /structural/], ['how hot does it get', '', 'thermal', /heat/],
  // questions and negations
  ['what is the weight of the case', '', null, /about 14 g printed solid \(1\.26 g\/cm³, assumed: no material is set\)/], ['how heavy is it?', '', null, /14 g/], ['how much does the lid weigh', '', null, /^Cap: about 2\.5 g/], ['how big is it', '', null, /70\.4 mm long, 36\.2 mm wide/], ['how thick are the walls?', '', null, /1\.6 mm thick/], ['why is the case so rugged', '', null, null], ['what is a honeycomb pattern', '', null, null], ['should I make it compact?', '', null, null],
  ['do not change the case', '', null, /Nothing changed, as you asked/], ["don't make it bigger", '', null, /Nothing changed/], ['don’t redesign the enclosure', '', null, /Nothing changed/], ['never add screws', '', null, /Nothing changed/], ['leave the case as it is', '', null, /Nothing changed/],
  // not understood: nothing changes, and it says what it could not read
  ['make it waterproof', '', null, /found nothing to do with "waterproof"/], ['make the case look nice', '', null, /"nice"/], ['fit a battery in the case', '', null, /"battery"/], ['make it cheaper', '', null, /"cheaper"/], ['add a logo to the box', '', null, /"logo"/], ['build me a robot', '', null, /"robot"/], ['make the design better', '', null, /"better"/], ['banana case', '', null, /"banana"/], ['make the screws bigger', '', null, /"screws"/], ['add a fan', '', null, /"fan"/], ['make the box look like a cat', '', null, /"cat"/], ['make the case waterproof and run the heat analysis', '', 'thermal', /Not used: "waterproof"/], ['use M3 screws', 'design_enclosure', null, /M3 screws/],
  // design words still design, and name what they did not use
  ['design an enclosure', 'design_enclosure', null, /Designed/], ['make a new case for the board', 'design_enclosure', null, /Designed/], ['redesign it', 'design_enclosure', null, /Designed/], ['make it rugged', 'design_enclosure', null, /rugged, wall 3 mm/], ['make it rugged and waterproof', 'design_enclosure', null, /Not used: "waterproof"/], ['smaller', 'design_enclosure', null, /tighter/], ['thicker walls', 'design_enclosure', null, /wall 2 mm/], ['make the case 3 mm thick', 'design_enclosure', null, /wall 3 mm/], ['0.5 mm clearance', 'design_enclosure', null, /0\.5 mm around/], ['honeycomb pattern', 'design_enclosure', null, /cell pattern/], ['a snap-fit case', 'design_enclosure', null, /snap-fit/],
  ['make it smaller but do not move the ports', 'design_enclosure', null, /Not used: "do not move the ports"/], ['make it red and rugged', 'design_enclosure+set_body_color', null, /red.*rugged/], ['compact, the board is 4 W', 'design_enclosure+set_condition', null, /4 W/], ['make it rugged and 100 mm long', null, null, null],
];

test(`${TABLE.length} sentences: only the change that was asked for, nothing on a question or a "do not", and the reply says so`, () => {
  assert.ok(TABLE.length >= 60);
  for (const [t, ops, run, re] of TABLE) {
    const r = say(t); if (ops !== null) { assert.equal(kinds(r), ops, `${t}: ${r.say}`); assert.equal(r.run, run, t); }
    if (re) assert.match(r.say, re, t);
    if (!r.ops.length && !r.run) assert.doesNotMatch(r.say, /Designed|^Done/, t);
    if (!r.understood) assert.match(r.say, /Nothing changed|^The simple rules (?:found nothing to do with|cannot answer)/, t);
    if (r.ops.length) apply(P, r.ops); // every op it makes is one the document takes
  }
});

test('the ops do what the words say', () => {
  const size = (t) => caseSize(apply(P, say(t).ops)); const s0 = caseSize(P);
  assert.equal(size('make it 100 mm long').length, 100); assert.ok(Math.abs(size('make the case 2 mm wider').width - s0.width - 2) < 0.011); assert.ok(Math.abs(size('2 mm taller').height - s0.height - 2) < 0.011); assert.equal(size('make it 100 mm long').width, s0.width);
  const wide = apply(P, say('make it 60 mm wide').ops), hdmi = wide.pcb.cutouts.find((c) => /HDMI/.test(c.name)).box; assert.ok(hdmi[5] > 30, 'the opening still reaches through the wall that moved out');
  const tall = apply(P, say('make it 10 mm taller').ops), top = (Q) => +Q.features.find((f) => f.row === 'top').pos[1]; assert.ok(Math.abs(top(tall) - top(P) - 10) < 0.02, 'the vents go with the wall they are in');
  assert.ok(!apply(P, say('delete the enclosure').ops).features.some((f) => f.type === 'enclosure' || /Vents/.test(f.name)));
  const red = apply(P, say('make it red').ops); assert.equal(red.bodies.Shell.color, '#c0392b'); assert.deepEqual(red.features, P.features, 'a colour touches no step');
  const pw = apply(P, say('power 3 W').ops).analysis.conditions.heat; assert.deepEqual(pw.map((h) => [h.power_W, h.assumed]), [[3, undefined]], 'the assumed watt is replaced, not added to');
  assert.equal(apply(P, say('drop test from 2 m').ops).ext[ST].settings.drop_m, 2);
});

test('hand edits: a widened vent, a deleted row and a chosen wall survive the sentences that used to undo them', () => {
  const v = P.features.find((f) => f.row === 'top'), low = P.features.find((f) => f.row === 'low'), e = P.features.find((f) => f.type === 'enclosure');
  const H = apply(P, [{ op: 'update_feature', id: v.id, set: { width: '3.5' } }, { op: 'remove_feature', id: low.id }, { op: 'update_feature', id: e.id, set: { wall: '2' } }]);
  for (const t of ['make it waterproof', 'make it red', 'what is the weight of the case', 'do not change the case', 'make the case 2 mm wider', 'power 2 W']) {
    const Q = apply(H, say(t, H).ops); assert.equal(Q.features.find((f) => f.id === v.id).width, '3.5', t); assert.ok(!Q.features.some((f) => f.id === low.id || f.name === 'Vents low'), t); assert.equal(Q.features.find((f) => f.type === 'enclosure').wall, '2', t);
  }
  let r = say('honeycomb pattern', H), Q = apply(H, r.ops); assert.equal(Q.features.find((f) => f.row === 'top').width, '3.5'); assert.ok(!Q.features.some((f) => f.row === 'low')); assert.equal(Q.features.find((f) => f.type === 'enclosure').wall, '2'); assert.match(r.say, /Kept: "Vents" keeps width 3\.5 mm; the low row of vents stays out/);
  r = say('make it compact', H); assert.match(r.say, /Replaced: the wall goes from your 2 mm to 1\.2 mm/);
});

test('a plain box (no board): sizes and colours work, and a size that follows a parameter is left to the parameter', () => {
  let B = apply(emptyProject(), [{ op: 'add_feature', feature: { type: 'box', body: 'Block', size: [20, 10, 5] } }]);
  assert.deepEqual(apply(B, say('make it 30 mm long', B).ops).features[0].size, ['30', '10', '5']); assert.deepEqual(apply(B, say('2 mm taller', B).ops).features[0].size, ['20', '10', '7']); assert.equal(kinds(say('make the block blue', B)), 'set_body_color');
  B = apply(B, [{ op: 'set_param', name: 'L', expr: '20' }, { op: 'update_feature', id: B.features[0].id, set: { size: ['L', '10', '5'] } }]); const r = say('make it 30 mm long', B); assert.equal(r.ops.length, 0); assert.match(r.say, /follows "L"/);
  const S = emptyProject(); S.features = [defaultFeature('box', { body: 'A' }), defaultFeature('box', { body: 'B' })]; assert.match(say('make it red', S).say, /Which body should be red\?/);
});

test('reading a sentence: politeness goes, "but do not" is set apart, a question is one', () => {
  assert.deepEqual(readSentence('Could you please make it smaller, but do not move the ports.'), { text: 'make it smaller', dropped: ['do not move the ports'], question: false });
  assert.ok(readSentence('What does it weigh?').question && !readSentence('can you make it red').question); assert.equal(readSentence('make it 1.5 mm wider').text, 'make it 1.5 mm wider');
});
