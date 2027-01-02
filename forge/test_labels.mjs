// Plain words, the build gate and the reply summary (headless, no browser): `node --test test_labels.mjs`.
// The browser side of the same behaviour is test_ui_ux.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { humanize, metricLabel, ruleLabel, checkLabel, fieldLabel, detailLabel, analysisTitle, resultTiming, tagLabel, pcbPartsTitle, insertLabel, flagLabel, kernelBlurb, promptLabel, fmtValue, TERMS } from '../packages/core/src/labels.js';
import { ASM_WORDS, roleLabel } from '../packages/core/src/labels.js';
import { createBuildGate, createActionQueue } from './src/build-gate.js';
import { splitReply } from './src/reply-card.js';
import { fitText } from './src/ux.js';

test('metric ids become plain names, unknown ids are humanised, never raw', () => {
  assert.equal(metricLabel('max_component_temp'), 'Hottest part');
  assert.equal(metricLabel('max_outer_surface_temp'), 'Outer surface (touch)');
  assert.equal(metricLabel('max_exposed_part_temp'), 'Hottest part sticking out of the case'); // was humanised to "Max exposed part temp"
  assert.equal(metricLabel('some_new_metric_id'), 'Some new metric id');
  assert.equal(humanize('SURFACE_TEMPERATURE'), 'Surface temperature');
  assert.ok(!/_/.test(metricLabel('vent_area_needed')));
  assert.equal(metricLabel('component_temp_USB_DATA'), 'Part temperature (USB DATA)');
  assert.equal(metricLabel('component_temp_RP3A0_SoC__assumed_size_and_place_'), 'Part temperature (RP3A0 SoC assumed size and place)');
});

test('check rules read as sentences', () => {
  assert.equal(ruleLabel('max_component_temp', '<='), 'Hottest part within limit');
  assert.equal(ruleLabel('min_safety_factor', '>='), 'Lowest safety factor at least the limit');
  assert.equal(checkLabel('Hottest part ≤ limit'), 'Hottest part within limit');
  assert.equal(checkLabel('Outer surface ≤ limit (touch)'), 'Outer surface within limit (touch)');
});

test('check outcome lines carry no ids', () => {
  assert.equal(detailLabel('max_component_temp 60.1 °C <= 85 °C · estimate'), 'Hottest part 60.1 °C ≤ 85 °C · estimate');
  assert.equal(detailLabel('not run yet (Analyze > Run)'), 'not run yet (Analyze > Run)');
  assert.equal(detailLabel('closed: MINI_HDMI (+z, 9.06 mm³ of body between its tip and the outside)'), 'closed: MINI_HDMI (9.06 mm³ of plastic in front of it)');
  assert.equal(detailLabel('the result has no metric "foo_bar"'), 'the result has no metric "Foo bar"');
});

test('field and overlay names', () => {
  assert.equal(fieldLabel('SURFACE_TEMPERATURE:SHELL'), 'Surface temperature (Shell)');
  assert.equal(fieldLabel('surface_temperature:Shell'), 'Surface temperature (Shell)');
  assert.equal(fieldLabel('Inlet zone'), 'Inlet zone', 'a name a person typed is left alone');
  assert.equal(fieldLabel('air_speed'), 'Air speed');
});

test('one title, not the same words twice', () => {
  assert.equal(analysisTitle('Thermal estimate', 'Thermal estimate'), 'Heat', 'one name everywhere: Heat, Heat 3D, Airflow, Strength');
  assert.equal(analysisTitle('Thermal estimate', 'thermal estimate'), 'Heat'); assert.equal(analysisTitle('Thermal 3D', ''), 'Heat 3D'); assert.equal(analysisTitle('Structural', ''), 'Strength');
  assert.equal(analysisTitle('Heat 3D', 'Thermal 3D package'), 'Heat 3D package');
  assert.equal(analysisTitle('Strength', ''), 'Strength');
});

test('result timing: cached says what it means', () => {
  assert.equal(resultTiming({ cached: true }).text, 'same as last run');
  assert.match(resultTiming({ cached: true }).tip, /saved result/);
  assert.equal(resultTiming({ seconds: 3.14159 }).text, '3.1 s');
});

test('layer tags, board parts, insert direction', () => {
  assert.equal(tagLabel('ref').long, 'Not printed'); assert.match(tagLabel('ref').tip, /^Reference \(not printed\)/); // short on the row, the long words behind the tip
  assert.match(tagLabel('ref').tip, /a ghost for checking fit/);
  assert.equal(pcbPartsTitle(6).title, 'Board parts (room around each)');
  assert.equal(pcbPartsTitle(6).count, '6 parts'); assert.equal(pcbPartsTitle(1).count, '1 part');
  assert.equal(insertLabel('IN:REAR'), 'fits in from the rear');
  assert.equal(insertLabel('rear'), 'fits in from the rear');
  assert.equal(insertLabel('in:top'), 'fits in from the top');
  assert.equal(flagLabel('in:rear'), 'fits in from the rear');
  assert.equal(flagLabel('emitter'), 'gives off heat');
  assert.equal(flagLabel('component'), 'part');
});

test('kernel cards get one plain sentence', () => {
  assert.equal(kernelBlurb('occt').blurb, 'Exact curves (slower to start)');
  assert.equal(kernelBlurb('manifold').blurb, 'Fast, faceted');
  assert.equal(kernelBlurb('b-rep').blurb, 'Exact curves (slower to start)');
});

test('example prompts get short names', () => {
  assert.equal(promptLabel('Design a fitted enclosure around this board: compact, with a honeycomb pattern and vents over the chip.'), 'Compact, honeycomb');
  assert.equal(promptLabel('Make a rugged enclosure with thick walls and a cell pattern.'), 'Rugged, cell pattern');
  assert.equal(promptLabel('A thin enclosure, as small as it can be, with ports open.'), 'Thin, ports open');
  assert.ok(promptLabel('Something completely different that is rather long to read in a chip').length <= 27);
});

test('numbers are rounded the way a person reads them', () => {
  assert.equal(fmtValue('max_component_temp', 60.144, '°C'), '60.1 °C');
  assert.equal(fmtValue('total_heat', 0.29598, 'W'), '0.3 W');
  assert.equal(fmtValue('energy_balance_error', 4.4226e-7, 'W'), 'about 0 W');
  assert.equal(fmtValue('vent_area_installed', 312.7, 'mm²'), '313 mm²');
  assert.equal(fmtValue('x', 0.004, 'W'), '0.004 W');
  assert.equal(fmtValue('x', 12345.678, ''), '12300');
  assert.ok(TERMS.estimate && TERMS.energy_balance_error && TERMS.cached);
});

test('reply summary: first sentence, settings and the no-AI note move to the details', () => {
  const r = splitReply('Designing a fitted enclosure (cell pattern, compact, wall 1.2 mm, 0.2 mm around the parts). Running the heat analysis. (Read by rules: no AI model was used.)');
  assert.ok(r.summary.length <= 100, r.summary);
  assert.match(r.summary, /^Designing a fitted enclosure\.?$/);
  assert.match(r.rest, /cell pattern, compact, wall 1\.2 mm/i);
  assert.match(r.rest, /Running the heat analysis/);
  assert.match(r.note, /no AI model was used/);
  assert.equal(r.problem, false);
  assert.equal(splitReply('Undone.').summary, 'Undone.');
  assert.equal(splitReply('Describe the enclosure you want, or tap one').summary, 'Describe the enclosure you want, or tap one');
  assert.equal(splitReply('Wall 1.2 mm is the minimum. More text.').summary, 'Wall 1.2 mm is the minimum.', 'a decimal does not end the sentence');
});

test('reply summary: problems are recognised so they do not collapse by themselves', () => {
  assert.equal(splitReply('✕ The build failed').problem, true);
  assert.equal(splitReply('This design fails the exact check: wall').problem, true);
  assert.equal(splitReply('⚠ a warning').problem, true);
  assert.equal(splitReply('No AI model is set up, so I read your words with simple rules and found nothing to do.').problem, true);
  assert.equal(splitReply('Enclosure designed.').problem, false);
});

test('reply summary: a failure said after a lead-in leads the headline (Q10: it never hides behind DETAILS)', () => {
  const r = splitReply('Read gadget-model as an assembly of 29 solids to design around it. ✕ The new body does not contain the device: 24 of 504 sampled points of MAIN_PCB are outside (it reaches 4 mm past -x, 4 mm past +x). Undo, or ask for a body around the whole device.');
  assert.match(r.summary, /^✕ The new body does not contain the device: 24 of 504 sampled points of MAIN_PCB are outside/);
  assert.equal(r.problem, true);
  assert.match(r.rest, /Read gadget-model as an assembly of 29 solids/, 'the lead-in is kept, behind DETAILS');
  assert.match(r.rest, /it reaches 4 mm past -x/i);
  assert.equal(splitReply('Wall 1.2 mm. Fine.').summary, 'Wall 1.2 mm.', 'no failure: the first sentence leads as before');
});

test('placeholder is cut at a word boundary to fit, with an ellipsis', () => {
  const m = (s) => s.length * 8;
  assert.equal(fitText('Describe your enclosure…', 400, m), 'Describe your enclosure…');
  assert.equal(fitText('Design an enclosure around this board: style, space, heat…', 200, m), 'Design an enclosure…');
  assert.ok(m(fitText('Design an enclosure around this board: style, space, heat…', 120, m)) <= 120);
  assert.equal(fitText('Supercalifragilistic', 60, m).slice(-1), '…');
});

test('build gate: waiting actions run when the build lands, never lost', async () => {
  const g = createBuildGate();
  assert.equal(g.isBuilding(), false); assert.equal(await g.whenReady(), true, 'nothing building: ready at once');
  g.start(); assert.equal(g.isBuilding(), true);
  let ran = 0; const p = g.whenReady().then(() => ran++);
  g.start(); // a newer edit supersedes: still one landing
  await Promise.resolve(); assert.equal(ran, 0);
  g.done(); await p; assert.equal(ran, 1); assert.equal(g.isBuilding(), false);
  const seen = []; const un = g.subscribe((s) => seen.push(s.building)); g.start(); g.done(); un(); g.start(); g.done();
  assert.deepEqual(seen, [true, false]);
});

test('action queue: a tap during a build runs once when it lands; a later tap replaces it and says so', async () => {
  const g = createBuildGate(); const changes = []; const q = createActionQueue(g, { onChange: (k) => changes.push(k) });
  g.start();
  const log = [];
  const a = q.queue('heat', async () => { log.push('heat'); return 'a'; });
  assert.equal(q.key, 'heat');
  const b = q.queue('airflow', async () => { log.push('airflow'); return 'b'; });
  assert.equal(q.key, 'airflow');
  g.done();
  assert.equal(await a, false, 'the replaced action did not run'); assert.equal(await b, 'b');
  assert.deepEqual(log, ['airflow']); assert.equal(q.key, null);
  assert.deepEqual(changes, ['heat', 'airflow', null]);
  // nothing building: runs at once
  assert.equal(await q.queue('x', async () => 'now'), 'now');
  // cancel
  g.start(); const c = q.queue('y', async () => { log.push('y'); }); q.cancel(); g.done(); assert.equal(await c, false); assert.ok(!log.includes('y'));
});

test('assembly controls: plain words, no jargon on the surface, the long words behind tips', () => {
  for (const k of ['onlyUntagged', 'space', 'wall', 'heat', 'turn']) assert.ok(ASM_WORDS[k][0].length > 0 && ASM_WORDS[k][1].length > ASM_WORDS[k][0].length, k);
  const surface = [ASM_WORDS.onlyUntagged[0], ASM_WORDS.space[0], ASM_WORDS.heat[0], ASM_WORDS.turn[0], tagLabel('keepout').text, tagLabel('keep').text, tagLabel('ref').long, flagLabel('keepout'), flagLabel('keep'), ...Object.values(ASM_WORDS.roles)].join(' | ');
  assert.doesNotMatch(surface, /untagged|kept clear|keep original|orient|keep-?out|reference/i, surface);
  assert.equal(roleLabel('keepout'), 'Room left free'); assert.equal(roleLabel('keep'), 'Left as it is'); assert.equal(roleLabel('weird_role'), 'Weird role');
  assert.deepEqual(ASM_WORDS.axes, { x: 'length', y: 'height', z: 'width' });
});

test('checkLabel: the double negative reads as a positive row, red only when something failed', async () => {
  const { checkLabel } = await import('../packages/core/src/labels.js');
  assert.equal(checkLabel('No failing features', true), 'All features built');
  assert.equal(checkLabel('No failing features', false), 'Some features did not build');
});

// r17 Q3: a capped life row reads "over … (capped)", years and shots alike; an uncapped row is the plain number
test('fmtRow: a capped row says over and capped, in grouped digits or a short power of ten', async () => {
  const { fmtRow } = await import('../packages/core/src/labels.js');
  assert.equal(fmtRow({ metric: 'life_years_min', value: 1e5, unit: 'years', capped: true }), 'over 100 000 years (capped)');
  assert.equal(fmtRow({ metric: 'life_shots_min', value: 3.65e9, unit: 'shots', capped: true }), 'over 3.65e9 shots (capped)');
  assert.equal(fmtRow({ metric: 'life_shots_min', value: 1e12, unit: 'shots', capped: true }), 'over 1e12 shots (capped)');
  assert.ok(!/capped|over/.test(fmtRow({ metric: 'life_years_min', value: 12.5, unit: 'years' })));
});

// r17: the New project and Import confirmations said 'Project "board-in-case": 0 steps, 0 bodies, 0 parameters' over a 6-solid assembly
test('projectSummaryLine: an assembly counts its solids; zero counts are left out; an empty project says so', async () => {
  const { projectSummaryLine } = await import('../packages/core/src/labels.js');
  const asm = { kind: 'assembly', parts: Array.from({ length: 6 }, (_, i) => ({ name: 'P' + i })) };
  assert.equal(projectSummaryLine({ name: 'board-in-case', features: [], params: [], assets: { a: asm } }, 0), 'Project "board-in-case": 6 solids in 1 assembly');
  assert.equal(projectSummaryLine({ name: 'p', features: [{}, {}, {}], params: [{}], assets: { a: asm, b: { kind: 'assembly', parts: [{}] }, c: { kind: 'image' } } }, 2), 'Project "p": 7 solids in 2 assemblies, 3 steps, 2 bodies, 1 parameter');
  assert.equal(projectSummaryLine({ name: 'e', features: [], params: [], assets: {} }, 0), 'Project "e": nothing modelled yet');
  assert.equal(projectSummaryLine({ name: 'one', features: [{}], params: [], assets: { a: { kind: 'assembly', parts: [{}] } } }, 1), 'Project "one": 1 solid in 1 assembly, 1 step, 1 body');
});
