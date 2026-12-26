// An edit made while a request is being checked stays: what a request changes is put onto the design as it is when the wait ends, never onto the one from before it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { runFocusPrompt, landed, failingRows } from './src/focus-run.js';

const run = (P, ops, actor = 'user') => applyOps(P, ops, { actor }).project, mk = () => run(starterProject(), [{ op: 'design_enclosure' }]);
const partFocus = (P, name) => { const [asset, a] = Object.entries(P.assets)[0], i = a.parts.findIndex((p) => p.name === name); return { kind: 'part', asset, i, name, tag: a.parts[i].tag }; };
const wall = (P) => P.features.find((f) => f.type === 'enclosure').wall;
/** A session whose exact check takes a moment, with `during` run in the middle of the first one. */
const session = (P, during) => { const S = { project: P, focus: null, busy: false, undo: [] }, said = []; let n = 0; S.result = { kernel: 'occt', bodies: [], check: async () => { await new Promise((r) => setTimeout(r, 5)); if (!n++) during(S); return { checks: [] }; } };
  return { S, said, commit: (np) => { S.undo.push(S.project); S.project = np; }, rebuildDone: async () => {}, say: (t) => said.push(t), undo: () => { S.project = S.undo.pop(); }, blip() {}, h: () => ({}) }; };

test('a request about one part keeps an edit made during its check, and one undo takes back only the request', async () => {
  const e = session(mk(), (S) => { S.project = run(S.project, [{ op: 'set_body_color', body: 'Shell', color: '#112233' }, { op: 'design_enclosure', wall: 2.4 }]); }); e.S.focus = partFocus(e.S.project, 'USB_DATA');
  assert.equal(await runFocusPrompt(e, 'make this opening bigger'), 'applied'); assert.deepEqual(e.S.project.pcb.portOverrides, { USB_DATA: { pad: 0.8 } }); assert.equal(e.S.project.bodies.Shell.color, '#112233'); assert.equal(+wall(e.S.project), 2.4);
  e.undo(); assert.equal(e.S.project.pcb.portOverrides, undefined); assert.equal(+wall(e.S.project), 2.4);
});
test('when the edit already did it, or took the part away, that is said and nothing is changed', async () => {
  const e = session(mk(), (S) => { S.project = starterProject(); }); e.S.focus = partFocus(e.S.project, 'USB_DATA');
  const P0 = e.S.project; assert.equal(await runFocusPrompt(e, 'make this opening bigger'), 'said'); assert.notEqual(e.S.project, P0); assert.equal(e.S.undo.length, 0); assert.equal(e.S.busy, false);
});
test('a model\'s ops go onto the design as it is now; the same project is not worked out twice; what no longer fits is refused in words', () => {
  const base = mk(), ops = [{ op: 'design_enclosure', wall: 2.4 }], made = applyOps(base, ops, { actor: 'ai' }); assert.equal(landed(base, base, made, ops, 'ai'), made);
  const now = run(base, [{ op: 'set_body_color', body: 'Shell', color: '#112233' }]), out = landed(now, base, made, ops, 'ai').project; assert.equal(out.bodies.Shell.color, '#112233'); assert.equal(+wall(out), 2.4); assert.equal(made.project.bodies.Shell?.color === '#112233', false);
  const gone = [{ op: 'update_feature', id: base.features[0].id, set: { wall: '2' } }]; assert.throws(() => landed(starterProject(), base, applyOps(base, gone, { actor: 'ai' }), gone, 'ai'), /changed while this was being checked/);
});
test('no commit in the app writes a project worked out before a wait', async () => {
  const src = await readFile('src/main.js', 'utf8'); assert.match(src, /landed\(S\.project, base, out\.res, out\.plan\.ops, 'ai'\); commit\(out\.res\.project\)/); assert.equal(typeof failingRows, 'function');
  const local = src.slice(src.indexOf('async function runLocalPlan')); assert.ok(local.indexOf('await failingRows(env)') < local.indexOf('applyOps(S.project, lp.ops'), 'the ops are applied after the wait');
});
