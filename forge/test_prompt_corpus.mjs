// The prompt that works without an AI model, as a table: each sentence with the changes it must make, or the words it must give back.
// The table is test_prompt_corpus.json, one line a sentence: [where it is said, sentence, ops, analysis run, words the reply must hold].
// Where: "board" (the example board, no case yet), "case" (with its case), "names board" and "names" (the same with parts called J1, J10, J11, U1, SW1, R1, R10), "clamshell", "snap", "slide" (the board in a case that closes that way),
// or a tapped thing: "top", "side" (a point on the case), "hdmi", "soc" (a part), "shell" (the case). An empty list of ops means that nothing may change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';

const apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, ASM = 'asm-starter';
const board = starterProject(), named = starterProject(), NAMES = { MINI_HDMI: 'J1', USB_DATA: 'J10', USB_POWER: 'J11', CAMERA_CONNECTOR: 'SW1', RUN_PADS: 'R1', TV_PADS: 'R10' };
for (const p of named.assets[ASM].parts) p.name = NAMES[p.name] || (/^RP3A0/.test(p.name) ? 'U1' : p.name);
const PROJECTS = { board, 'names board': named, case: apply(board, [{ op: 'design_enclosure' }]), names: apply(named, [{ op: 'design_enclosure' }]), ...Object.fromEntries(['clamshell', 'snap', 'slide'].map((architecture) => [architecture, apply(board, [{ op: 'design_enclosure', architecture }])])) };
const part = (re) => { const i = board.assets[ASM].parts.findIndex((p) => re.test(p.name)); return { kind: 'part', asset: ASM, i, name: board.assets[ASM].parts[i].name, tag: 'component' }; };
const TAPPED = { top: { kind: 'point', body: 'Shell', point: [0, 13, 0], face: '+y', normal: [0, 1, 0] }, side: { kind: 'point', body: 'Shell', point: [0, 5, 18.1], face: '+z', normal: [0, 0, 1] }, hdmi: part(/^MINI_HDMI/), soc: part(/^RP3A0/), shell: { kind: 'body', name: 'Shell' } };
const bodies = [{ name: 'Shell', volume: 9000, bbox: { min: [-34.4, -3.9, -18.1], max: [33, 13, 18.1] } }, { name: 'Cap', volume: 2000, bbox: { min: [33, -3.9, -18.1], max: [36, 13, 18.1] } }];
const say = (where, text) => (PROJECTS[where] ? localPlan(text, PROJECTS[where], { bodies }) : planFocus(text, TAPPED[where], PROJECTS.case, { bodies }));
// a step is written by its name: its id is another one in every project
const plain = (where, ops) => { const P = PROJECTS[where] || PROJECTS.case; return JSON.parse(JSON.stringify(ops || []), (k, v) => (typeof v === 'string' && /id$/i.test(k) ? (P.features.find((f) => f.id === v) || { name: v }).name : v)); };
const ROWS = JSON.parse(fs.readFileSync(new URL('./test_prompt_corpus.json', import.meta.url), 'utf8'));

test('the table is large and varied', () => {
  assert.ok(ROWS.length >= 250, `${ROWS.length} sentences`); assert.equal(new Set(ROWS.map((r) => r[0] + '|' + r[1])).size, ROWS.length, 'no sentence twice');
  assert.ok(ROWS.filter((r) => !r[2].length && !r[3]).length >= 60, 'refusals'); assert.ok(ROWS.filter((r) => r[2].length > 1).length >= 30, 'more than one change');
  assert.ok(ROWS.filter((r) => /\d ?(?:inch|in\b|cm|feet|ft|")/.test(r[1])).length >= 10, 'other units');
});

test('each sentence makes the changes it names and no other', () => {
  const bad = [];
  for (const [where, text, ops, run, words] of ROWS) {
    const r = say(where, text), got = plain(where, r.ops);
    try { assert.deepEqual(got, ops); assert.equal(r.run || '', run); assert.ok(!words || String(r.say).includes(words), `the reply holds "${words}": ${r.say}`); if (got.length) apply(PROJECTS[where] || PROJECTS.case, r.ops); } catch (e) { bad.push(`${where}: "${text}"\n    now ${JSON.stringify(got).slice(0, 300)} ${r.run || ''}\n    ${String(e.message).slice(0, 200)}`); }
  }
  assert.equal(bad.length, 0, `${bad.length} of ${ROWS.length}:\n` + bad.join('\n'));
});

test('a refusal never claims that something was done', () => {
  for (const [where, text, ops, run] of ROWS) if (!ops.length && !run) { const r = say(where, text); assert.doesNotMatch(String(r.say || ''), /^Done\b|^Set |^Designed /, `${where}: "${text}"`); assert.ok(r.handled === false || String(r.say).length > 10, text); }
});

// One rule for every reader of the prompt: a word that nothing used is given back in the reply, or nothing changes. Shown with a word no rule can know, put into every sentence of the table that changes something.
for (const [what, twist, take] of [['after', (t) => `${t} with a flurble`, () => true], ['before', (t) => `flurble ${t}`, (i) => i % 2], ['as a second request', (t) => `${t} and flurble the widget`, (i) => !(i % 2)]])
  test(`a word nobody knows is never passed over: ${what}`, () => {
    const bad = [];
    for (const [i, [where, text, ops]] of ROWS.entries()) if (ops.length && take(i)) {
      const r = say(where, twist(text.replace(/[.!?]+\s*$/, ''))); if (r.handled === false) continue;
      if ((r.ops || []).length && !/flurble|Nothing changed|Not done/i.test(r.say || '')) bad.push(`${where}: "${text}": ${String(r.say).slice(0, 160)}`);
    }
    assert.equal(bad.length, 0, bad.join('\n'));
  });
