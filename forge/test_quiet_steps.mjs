// Small faults of one kind: something done or said that was not asked for, or asked for and dropped without a word. The undo list, the lip of a tapered case, counts and sizes of vents in a
// sentence, small powers, temperatures of the air.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps } from '../packages/core/src/model.js';
import { autoRows } from '../packages/core/src/vent-rows.js';
import { fmtWatts, advises } from '../packages/core/src/labels.js';
import { lipSlack, CLAM } from '../packages/core/templates/pcb-enclosure/clamshell.js';
import { takeStep, MAX_STEPS } from './src/undo-steps.js';
import { inCelsius } from './src/word-degrees.js';
import { localPlan } from './src/local-prompt.js';
import { starterProject } from './src/starter.js';
import { projectFromParts, BOARDS, boardProject } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const K = standInSession(), apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }), design = (P, o = {}) => apply(P, { op: 'design_enclosure', ...o }).project;
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

test('a set-up step the app takes by itself adds nothing to Undo and leaves Redo; a change of the design ends Redo', () => {
  const S = { undo: [1, 2], undoL: ['a', 'b'], redo: [4, 5], redoL: ['c', 'd'] }, env = (o) => ({ snapshot: () => 3, label: () => 'x', trim() {}, ...o });
  takeStep(S, env({ quiet: true })); assert.deepEqual(S, { undo: [1, 2], undoL: ['a', 'b'], redo: [4, 5], redoL: ['c', 'd'] });
  takeStep(S, env()); assert.deepEqual(S, { undo: [1, 2, 3], undoL: ['a', 'b', 'x'], redo: [], redoL: [] });
  for (let i = 0; i < MAX_STEPS + 5; i++) takeStep(S, env()); assert.equal(S.undo.length, MAX_STEPS); assert.equal(S.undoL.length, MAX_STEPS);
  const main = read('./src/main.js'), pane = read('./src/analysis/ui.js');
  assert.doesNotMatch(main + pane + read('./src/reports-page.js') + read('./src/design-loop.js'), /undo\.length = |undo\.pop\(\)[^;]*;\s*S\.undoL\.pop\(\);\s*(?:\/\/|})|dropUndo/, 'no step is added and then taken back: by then Redo is gone');
  assert.match(main, /async function ensureBuiltin[\s\S]{0,900}quiet: true/, 'switching an analysis on is quiet'); assert.match(pane, /function materialize[\s\S]{0,900}quiet: true/, 'writing the assumed defaults down is quiet');
});

test('the lip of a two-part case keeps its gap to the lid square to the wall, on a steep nose too', async () => {
  const st = (hb) => [{ x: 0, hb: hb * 0.45, ht: hb * 0.45, yb: 0, yt: 10, zc: 0 }, { x: 4, hb: hb * 0.75, ht: hb * 0.75, yb: 0, yt: 10, zc: 0 }, { x: 12, hb, ht: hb, yb: 0, yt: 10, zc: 0 }, { x: 60, hb, ht: hb, yb: 0, yt: 10, zc: 0 }];
  assert.deepEqual(lipSlack([{ x: 0, hb: 17, ht: 17, yb: 1, yt: 9 }, { x: 1.5, hb: 18, ht: 18, yb: 0, yt: 10 }, { x: 60, hb: 18, ht: 18, yb: 0, yt: 10 }], 2, CLAM.lipGap), [0, 0, 0], 'a straight body is cut as before');
  for (const hb of [10, 18, 24, 33, 45]) { const s = st(hb), g = lipSlack(s, 2, CLAM.lipGap); assert.ok(g.every((v) => v >= 0 && v <= 0.5), 'a lip is left'); const k = Math.hypot(1, hb * 0.3 / 4); if (g[0] < 0.5) assert.ok((CLAM.lipGap + 2 * g[0]) / k >= CLAM.minClear, `half width ${hb}`); assert.equal(g[3], 0); }
  const wide = (w) => projectFromParts([['BOARD', [-40, 40, -w / 2, w / 2, 0, 1.6]], ['SOC', [-8, 8, -8, 8, 1.6, 3]], ['CAP', [20, 28, -4, 4, 1.6, 9]]], 'w');
  for (const architecture of ['clamshell', 'snap']) for (const P0 of [wide(30), wide(45), wide(60), wide(80), boardProject(Object.keys(BOARDS).find((n) => /tall capacitor/.test(n)))]) {
    const P = design(P0, { architecture, style: 'bullet' }), b = await K.build(P), row = K.check(b.id).checks.find((c) => /lip clearance/.test(c.label)); assert.ok(row && row.pass, `${architecture}, ${P0.name}: ${row && row.detail}`); assert.match(row.detail, /; 0 mm³ shared/); K.dispose(b.id);
  }
  // a connector that hangs over the front goes out through the nose of the longer case too
  const over = design(boardProject(Object.keys(BOARDS).find((n) => /hanging/.test(n))), { architecture: 'clamshell', style: 'bullet' }), b = await K.build(over); assert.deepEqual(K.check(b.id).checks.filter((c) => !c.pass && !advises(c)).map((c) => c.label + c.detail), []); K.dispose(b.id);
});

const rows = (P) => autoRows(P).map(({ f }) => [+f.patN, +f.width, +f.length]);
test('vents: "add 8" adds, "8 vents" sets, sizes are taken for the whole row or said as not used, one side is one side', () => {
  const P = design(starterProject()), was = rows(P), go = (t) => { const r = localPlan(t, P, {}); return { ...r, now: r.ops.length ? rows(apply(P, ...r.ops).project) : was }; }; assert.deepEqual(was.map((r) => r[0]), [6, 6]);
  const a = go('Add 8 vent slots 2 mm wide 20 mm long on the top'); assert.deepEqual(a.now, [[12, was[0][1], was[0][2]], was[1]], 'the top row alone, and no slot made narrower'); assert.match(a.say, /holds 12 at most here, so 6 of the 8 were added/); assert.match(a.say, /"2 mm wide" and "20 mm long" were not used/);
  assert.deepEqual(go('add 3 vents').now.map((r) => r[0]), [9, 9]); assert.deepEqual(go('add three more vents').now.map((r) => r[0]), [9, 9]); assert.deepEqual(go('add 2 more vents on the bottom').now.map((r) => r[0]), [6, 8]);
  for (const t of ['8 vents', 'set the vents to 8', 'make it 8 vents', 'give it 8 vents']) assert.deepEqual(go(t).now.map((r) => r[0]), [8, 8], t); assert.deepEqual(go('only 4 vents').now.map((r) => r[0]), [4, 4]);
  assert.deepEqual(go('10 vents 1.5 mm wide').now.map((r) => r.slice(0, 2)), [[10, 1.5], [10, 1.5]]); assert.deepEqual(go('make the vents 2 mm wide and 20 mm long').now, [[6, 2, 20], [6, 2, 20]]); assert.deepEqual(go('make the vents 20 mm long').now, [[6, 2.4, 20], [6, 2.4, 20]]);
  for (const [t, why] of [['add 8 vents on the left side', /another side where you point/], ['add 8 vents above the soc', /tap the part/], ['make the vents 300 mm long', /can be 3 to \d+ mm long/]]) { const r = go(t); assert.deepEqual(r.ops, [], t); assert.match(r.say, why); }
  assert.match(go('8 vent slots in 2 rows').say, /Not used: "rows"/); assert.deepEqual(go('run heat with 2 vents closed').ops, []);
  const f = localPlan('design a case with 8 vent slots 2 mm wide 20 mm long', starterProject(), {}); assert.equal(f.ops[0].vents, 8); assert.match(f.say, /"2 mm wide" and "20 mm long" were not used/); assert.doesNotMatch(f.say, /case stays/, 'a slot width is no width of the case');
  assert.match(localPlan('make the case 45 mm wide with 8 vents', P, {}).say, /8 slots.*the case is 45 mm wide/);
});

test('small powers are printed as they are', () => {
  assert.deepEqual([0.04, 0.35, 0.5, 1, 2, 2.5, 0.005, 12, 0].map(fmtWatts), ['0.04', '0.35', '0.5', '1.0', '2.0', '2.5', '0.005', '12.0', '0']);
  for (const f of ['./src/report-html.js', './src/analysis/verdict.js', './src/analysis/ui.js']) { const t = read(f); assert.match(t, /import \{[^}]*\bfmtWatts\b[^}]*\} from/, f); assert.doesNotMatch(t, /(?:watts|power_W)\)?\.toFixed\(1\)/, f); }
});

test('the temperature of the air is read in any unit and in none', () => {
  const P = design(starterProject()), K0 = (t) => { const o = localPlan(t, P, {}).ops.filter((x) => x.op === 'set_ambient'); return o.length ? Math.round(o[0].ambient.temperature_K - 273.15) : null; };
  for (const t of ['Set ambient to 40 degrees', 'ambient 40', 'ambient 40 C', 'ambient 104 F', 'ambient 40°', '40 degrees ambient', 'ambient temperature: 40', 'room temperature 40 degrees', 'it is 40 degrees outside', 'ambient of 313 K', 'ambient 40 and 2 m/s air']) assert.equal(K0(t), 40, t);
  assert.equal(K0('ambient minus 10'), -10); assert.equal(K0('ambient 2 W'), null); assert.equal(K0('keep the outside under 45 degrees'), null, 'a limit on the case is not the weather');
  const r = localPlan('room temperature 30 degrees', P, {}); assert.deepEqual(r.ops.map((o) => o.op), ['set_ambient'], 'the room is not the room around the parts'); assert.match(localPlan('set ambient to 200 degrees', P, {}).say, /-40 to 90 °C, not 200/);
  for (const t of ['rotate the case 40 degrees', 'drop it from 40 cm', 'more room, 2 mm', '40 mm wide']) assert.equal(inCelsius(t), t, t);
});
