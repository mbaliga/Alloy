// Organic ops: typed, validated, lock-aware, undoable (applyOps works on a clone), recipes, the no-model phrases and the AI prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emptyProject, applyOps, migrate, TYPES, fieldsFor, projectForAI } from '../packages/core/src/model.js';
import { RECIPES, RECIPE_IDS, KINDS, organicPrompt, ORGANIC_PHRASES } from '../packages/core/src/organic-ai.js';
import { localPlan } from './src/local-prompt.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { renderApiDoc } from './tools/gen-extension-api.mjs';
import { LIMITS } from '../packages/core/src/organic.js';

const ops = (P, o, opts) => applyOps(P, Array.isArray(o) ? o : [o], opts);
const tower = () => ops(emptyProject(), { op: 'design_organic', recipe: 'twisting_tower' }).project;
const find = (P, type) => P.features.find((f) => f.type === type);

test('design_organic: every kind and recipe expands to features; unknown or out-of-range input is refused in plain words', () => {
  for (const k of KINDS) { const { project, log } = ops(emptyProject(), { op: 'design_organic', kind: k }); assert.ok(project.features.length >= 1 && log.some((l) => /assumed size/.test(l)), k + ': assumed size is labelled'); }
  for (const id of RECIPE_IDS) assert.ok(ops(emptyProject(), { op: 'design_organic', recipe: id, size: RECIPES[id].size.map((v) => v * 0.8) }).project.features.length >= 1);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', recipe: 'nope' }), /unknown recipe/);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', kind: 'castle' }), /kind must be/);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', recipe: 'twisting_tower', twist: 9000 }), /twist must be/);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', recipe: 'twisting_tower', taper: 0 }), /taper must be/);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', recipe: 'twisting_tower', size: [1, 2] }), /size must be/);
  assert.throws(() => ops(emptyProject(), { op: 'design_organic', recipe: 'wave_canopy', kind: 'tower' }), /makes a canopy/);
  const r = ops(emptyProject(), { op: 'design_organic', recipe: 'twisting_tower', ripple: 2 }).project; assert.ok(find(r, 'warp'), 'ripple adds a warp');
});

test('second design gets its own body; the input project is never changed (undo = keep the old project)', () => {
  const P = tower(), before = JSON.stringify(P);
  const Q = ops(P, { op: 'design_organic', recipe: 'wave_canopy' }).project;
  assert.equal(JSON.stringify(P), before);
  assert.notEqual(Q.features[0].body, Q.features[Q.features.length - 1].body);
});

test('set_section: edit, insert, remove, bounds, ring validation', () => {
  const P = tower(), f = find(P, 'skin');
  let Q = ops(P, { op: 'set_section', feature: f.id, index: 1, set: { rx: 31, rot: 20 } }).project;
  assert.equal(find(Q, 'skin').sections.rings[1].rx, 31);
  Q = ops(Q, { op: 'set_section', index: 0, action: 'insert' }).project; assert.equal(find(Q, 'skin').sections.rings.length, f.sections.rings.length + 1);
  Q = ops(Q, { op: 'set_section', index: 1, action: 'remove' }).project; assert.equal(find(Q, 'skin').sections.rings.length, f.sections.rings.length);
  assert.throws(() => ops(P, { op: 'set_section', index: 99, set: { rx: 1 } }), /ring number/);
  assert.throws(() => ops(P, { op: 'set_section', index: 1, set: { exp: 50 } }), /exp must be/);
  assert.throws(() => ops(P, { op: 'set_section', index: 1, set: { bogus: 1 } }), /no field/);
  assert.throws(() => ops(P, { op: 'set_section', index: 0, action: 'remove' }), /cannot be removed/);
  let R = P; for (let i = 0; i < LIMITS.rings; i++) { try { R = ops(R, { op: 'set_section', index: i % 3, action: 'insert' }).project; } catch (e) { assert.match(e.message, /at most 24 rings/); return; } }
  assert.fail('ring limit not enforced');
});

test('set_path_point and set_blend_primitive and set_warp', () => {
  let P = ops(emptyProject(), [{ op: 'design_organic', recipe: 'wave_canopy' }, { op: 'design_organic', recipe: 'fluid_pavilion' }, { op: 'design_organic', recipe: 'twisting_tower' }]).project;
  const rb = find(P, 'ribbon');
  P = ops(P, { op: 'set_path_point', feature: rb.name, index: 2, point: [10, 5, 30] }).project; assert.deepEqual(find(P, 'ribbon').path.pts[2], [10, 5, 30]);
  assert.throws(() => ops(P, { op: 'set_path_point', index: 2, point: [1, 2] }), /point: \[x, y, z\]/);
  P = ops(P, { op: 'set_path_point', index: 0, action: 'insert' }).project; assert.equal(find(P, 'ribbon').path.pts.length, rb.path.pts.length + 1);
  const bl = find(P, 'blend');
  P = ops(P, { op: 'set_blend_primitive', feature: bl.id, index: 0, primitive: { r: 33 } }).project; assert.equal(find(P, 'blend').prims.list[0].r, 33);
  P = ops(P, { op: 'set_blend_primitive', feature: bl.id, action: 'insert', primitive: { t: 'sphere', c: [0, 0, 0], r: 5 } }).project;
  assert.throws(() => ops(P, { op: 'set_blend_primitive', feature: bl.id, index: 0, primitive: { t: 'torus' } }), /one of/);
  const body = find(P, 'skin').body;
  P = ops(P, { op: 'set_warp', body, mode: 'wave', amount: 2, wavelength: 20 }).project; const w = find(P, 'warp'); assert.equal(w.mode, 'wave');
  P = ops(P, { op: 'set_warp', feature: w.id, amount: 3 }).project; assert.equal(find(P, 'warp').amount, '3');
  assert.throws(() => ops(P, { op: 'set_warp', body, mode: 'melt' }), /mode must be/);
  assert.throws(() => ops(P, { op: 'set_warp', body: 'Nope', mode: 'wave' }), /no body/);
  assert.throws(() => ops(P, { op: 'set_warp', body, amount: 99999 }), /amount must be/);
  P = ops(P, { op: 'set_warp', feature: w.id, remove: true }).project; assert.ok(!find(P, 'warp'));
});

test('locks: a locked feature or body refuses every organic edit, with a message the AI can relay', () => {
  const P = tower(), f = find(P, 'skin');
  const L = JSON.parse(JSON.stringify(P)); L.features.find((x) => x.id === f.id).locked = true;
  assert.throws(() => ops(L, { op: 'set_section', feature: f.id, index: 1, set: { rx: 5 } }), /locked by the user/);
  assert.throws(() => ops(L, { op: 'update_feature', id: f.id, set: { twist: '10*t' } }), /locked/);
  const B = JSON.parse(JSON.stringify(P)); B.bodies = { [f.body]: { locked: true } };
  assert.throws(() => ops(B, { op: 'set_section', feature: f.id, index: 1, set: { rx: 5 } }), /locked/);
  assert.throws(() => ops(B, { op: 'design_organic', recipe: 'twisting_tower', body: f.body }), /locked/);
  assert.throws(() => ops(B, { op: 'set_warp', body: f.body, mode: 'wave' }), /locked/);
  assert.ok(ops(B, { op: 'design_organic', recipe: 'wave_canopy' }).project, 'a new body is not locked');
});

test('validation of generic edits: bad expressions, wrong types, empty fields', () => {
  const P = tower(), f = find(P, 'skin');
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { twist: '90*(' } }), /twist/);
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { twist: '' } }), /twist/);
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { open: 'sideways' } }), /must be one of/);
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { sections: { rings: [] } } }), /2 to 24 rings/);
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { sections: { rings: [{ t: 0.2, rx: 5, ry: 5 }, { t: 1, rx: 5, ry: 5 }] } } }), /first ring/);
  assert.throws(() => ops(P, { op: 'update_feature', id: f.id, set: { sections: { rings: [{ t: 0, rx: 5, ry: 5 }, { t: 0, rx: 5, ry: 5 }, { t: 1, rx: 5, ry: 5 }] } } }), /increase/);
  assert.ok(ops(P, { op: 'update_feature', id: f.id, set: { twist: 'my*t' } }), 'an unknown name is checked at build time, like every expression');
});

test('documents: save and reload round trip, and old projects load unchanged', () => {
  const P = ops(tower(), { op: 'design_organic', recipe: 'fluid_pavilion' }).project;
  const back = migrate(JSON.parse(JSON.stringify(P))); assert.deepEqual(back.features, P.features);
  const old = migrate({ v: 3, features: [{ id: 'a', type: 'box', name: 'B', body: 'Body', op: 'add', size: ['1', '1', '1'], radius: '0', edges: 'vertical', anchor: 'center', pos: ['0', '0', '0'], rot: ['0', '0', '0'], mirror: '', pat: 'none', patN: '2', patD: ['10', '0', '0'], patAxis: 'z', patAngle: '360', patCenter: ['0', '0', '0'] }] });
  assert.equal(old.features.length, 1); assert.equal(old.v, 3);
});

test('types: fields, tips, and an AI context that lists them', () => {
  for (const t of ['skin', 'ribbon', 'blend', 'warp']) { assert.ok(TYPES[t].desc.length > 40); for (const fd of fieldsFor(t)) assert.ok(fd.k); assert.ok(fieldsFor(t).filter((f) => f.tip).length >= 3, t + ' has i-tips'); }
  const ctx = projectForAI(tower()); assert.ok(ctx.features.some((f) => f.type === 'skin' && f.sections.rings.length >= 3));
});

test('AI prompt: guidance on composing, Hadid language, buildability and labelled assumptions', () => {
  const p = systemPrompt();
  for (const s of ['design_organic', 'set_section', 'set_path_point', 'set_blend_primitive', 'set_warp', 'Hadid', 'cantilever', 'continuous curvature', 'wall at 1.6 mm', 'estimate', 'assume one, say it is assumed']) assert.ok(p.includes(s), s);
  for (const id of RECIPE_IDS) assert.ok(organicPrompt().includes(id));
});

test('no-model planner: build phrases, edits, and what it refuses', () => {
  const plan = (s, P = emptyProject()) => localPlan(s, P);
  let r = plan('design a twisting tower 120 mm tall'); assert.equal(r.ops[0].recipe, 'twisting_tower'); assert.equal(r.ops[0].size[2], 120); assert.ok(r.understood);
  assert.equal(plan('make a wave canopy').ops[0].recipe, 'wave_canopy'); assert.match(plan('make a wave canopy').say, /Assumed/);
  assert.equal(plan('add a fluid pavilion').ops[0].recipe, 'fluid_pavilion');
  assert.equal(plan('build a ribbon bridge 200 mm long').ops[0].size[0], 200);
  assert.equal(plan('make a spiral tower with 8 floors').ops[0].floors, 8);
  assert.equal(plan('make a lobed vase').ops[0].recipe, 'lobed_vessel');
  assert.equal(plan('make a wave wall').ops[0].recipe, 'wave_wall');
  assert.equal(plan('design an organic building like Zaha Hadid').ops[0].op, 'design_organic');
  assert.equal(plan('make a twisted tower, twist 200 degrees').ops[0].twist, 200);
  let P = tower();
  r = plan('twist it 40 degrees more', P); assert.match(r.ops[0].set.twist, /\+40\*t/); P = applyOps(P, r.ops).project;
  r = plan('twist it 90 degrees', P); assert.equal(r.ops[0].set.twist, '90*t');
  r = plan('make it more undulating', P); assert.ok(r.ops[0].set.lobes > 0); assert.ok(applyOps(P, r.ops).project);
  r = plan('taper it more', P); assert.match(r.ops[0].set.taper, /\*\(1-0\.25\*t\)/);
  assert.ok(plan('make it taller', P).ops[0].set.height > 160);
  const C = ops(emptyProject(), { op: 'design_organic', recipe: 'wave_canopy' }).project;
  r = plan('make it more undulating', C); assert.ok(r.ops.every((o) => o.op === 'set_path_point')); assert.ok(applyOps(C, r.ops).project);
  assert.equal(plan('twist it 20 degrees', C).understood, false);
  assert.equal(plan('compact enclosure').ops.length, 0, 'enclosure words are left to the enclosure rules');
  for (const s of ORGANIC_PHRASES.slice(0, 9)) assert.ok(plan(s).understood, s);
});

test('docs/EXTENSION_API.md carries the organic ops and is up to date', () => {
  const on = fs.readFileSync('../docs/EXTENSION_API.md', 'utf8'); assert.equal(on, renderApiDoc());
  for (const s of ['design_organic', 'set_section', 'set_path_point', 'set_blend_primitive', 'set_warp', ...RECIPE_IDS]) assert.ok(on.includes(s), s);
});
