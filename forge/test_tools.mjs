// Tests for the tool registry (node --test test_tools.mjs): argument checking, atomic and lock-respecting apply_ops, build/check/render/export on the real
// B-rep kernel, plain errors that never throw, and the in-app agent's path (ai.assist) applying through the registry.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { createToolRegistry, TOOL_SPECS, checkArgs } from './src/tools/registry.js';
import { renderSvg, svgDataUrl } from './src/tools/render-svg.js';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { assist } from '../packages/core/src/ai.js';
import { BOARDS, boardProject } from './tools/synth-boards.mjs';

let client;
before(async () => { const oc = await initOC(); R.setOC(oc); client = createLocalClient(createSession(makeOps(R, oc))); });

const mk = (list) => { let P = emptyProject(); P.settings.kernel = 'occt'; for (const [type, o] of list) P = applyOps(P, [{ op: 'add_feature', feature: { type, ...o } }], { actor: 'user' }).project; return P; };
const holder = (P) => { const h = { P }; h.reg = createToolRegistry({ client, getProject: () => h.P, setProject: (n) => { h.P = n; }, now: () => 0 }); return h; };
const BOX = () => mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }]]);

test('the registry lists the six tools the plan names, each with a description and an input schema', () => {
  const names = TOOL_SPECS.map((t) => t.name);
  assert.deepEqual(names, ['read_project', 'read_board', 'apply_ops', 'build', 'check', 'render', 'export']);
  const reg = holder(BOX()).reg;
  assert.deepEqual(reg.list().map((t) => t.name), names);
  for (const t of reg.list()) { assert.ok(t.description.length > 20, t.name); assert.equal(t.input.type, 'object'); }
  assert.throws(() => createToolRegistry({}), /needs \{ client, getProject \}/);
});

test('arguments are checked before anything runs: unknown tool, missing, unknown, wrong type, bad enum; never a throw', async () => {
  const h = holder(BOX());
  const err = async (name, args, re) => { const r = await h.reg.call(name, args); assert.equal(r.ok, false, name + JSON.stringify(args)); assert.match(r.error, re, r.error); };
  await err('nope', {}, /no tool "nope" \(the tools are: read_project/);
  await err('apply_ops', {}, /needs "ops"/);
  await err('apply_ops', { ops: 'x' }, /"ops" must be an array/);
  await err('apply_ops', { ops: [{ nope: 1 }] }, /every op is an object with an "op" name/);
  await err('apply_ops', { ops: [], extra: 1 }, /has no argument "extra"/);
  await err('apply_ops', { ops: [], actor: 'user' }, /has no argument "actor"/);
  await err('export', { format: 'pdf' }, /"format" must be one of step, 3mf, stl, report, scorecard/);
  await err('export', undefined, /needs "format"/);
  await err('render', { views: ['side'] }, /may only hold iso, top, front, right/);
  await err('read_board', { bytes: 'not bytes' }, /must be a Uint8Array/);
  await err('build', 5, /takes an object/);
  assert.equal(checkArgs(TOOL_SPECS[3], undefined), '', 'no arguments is fine for a tool that takes none');
});

test('apply_ops: typed ops through applyOps, atomic, locks enforced, plain errors, and app mode returns the project without storing it', async () => {
  const h = holder(emptyProject());
  const ok = await h.reg.call('apply_ops', { ops: [{ op: 'set_param', name: 'wall', expr: '2' }] });
  assert.equal(ok.ok, true); assert.match(ok.result.log[0], /wall/); assert.equal(h.P.params.find((p) => p.name === 'wall').expr, '2', 'stored');
  const before = JSON.stringify(h.P);
  const atomic = await h.reg.call('apply_ops', { ops: [{ op: 'set_param', name: 'ok1', expr: '1' }, { op: 'set_param', name: '1bad name', expr: '1' }] });
  assert.equal(atomic.ok, false); assert.match(atomic.error, /bad parameter name/); assert.equal(JSON.stringify(h.P), before, 'nothing applied');
  h.P = applyOps(h.P, [{ op: 'set_param', name: 'wall', expr: '2' }], { actor: 'user' }).project; h.P.params.find((p) => p.name === 'wall').locked = true;
  const locked = await h.reg.call('apply_ops', { ops: [{ op: 'set_param', name: 'wall', expr: '9' }] });
  assert.equal(locked.ok, false); assert.match(locked.error, /locked by the user/);
  assert.equal(h.P.params.find((p) => p.name === 'wall').expr, '2', 'the lock held');
  const app = createToolRegistry({ client, getProject: () => h.P }); // no setProject: the host commits
  const r = await app.call('apply_ops', { ops: [{ op: 'set_param', name: 'other', expr: '3' }] });
  assert.equal(r.ok, true); assert.ok(r.result.project.params.some((p) => p.name === 'other')); assert.ok(!h.P.params.some((p) => p.name === 'other'), 'app mode does not store');
  const rb = await app.call('read_board', { bytes: new Uint8Array(4) }); assert.equal(rb.ok, false);
});

test('build, check, render and export on the real kernel; each export is a real file of the build', async () => {
  const h = holder(BOX());
  const b = await h.reg.call('build', {}); assert.equal(b.ok, true); assert.equal(b.result.ok, true); assert.deepEqual(b.result.bodies.map((x) => [x.name, x.valid, x.volume_mm3]), [['A', true, 400]]);
  const c = await h.reg.call('check', {}); assert.equal(c.ok, true); assert.ok(c.result.checks.some((x) => x.id === 'bodies' && x.pass), 'the validity row is there');
  const r = await h.reg.call('render', { views: ['iso', 'top'] }); assert.equal(r.result.images.length, 2);
  for (const im of r.result.images) { assert.match(im.src, /^data:image\/svg\+xml;base64,/); const svg = Buffer.from(im.src.split(',')[1], 'base64').toString(); assert.match(svg, /^<svg /); assert.ok((svg.match(/<path /g) || []).length >= 2, im.id + ' has drawn faces'); }
  const step = (await h.reg.call('export', { format: 'step' })).result; assert.match(Buffer.from(step.bytes.slice(0, 14)).toString(), /ISO-10303-21/); assert.equal(step.name, 'Untitled.step'.replace('Untitled', step.name.replace('.step', '')));
  const mf = (await h.reg.call('export', { format: '3mf' })).result; assert.equal(Buffer.from(mf.bytes.slice(0, 2)).toString(), 'PK', '3MF is a zip');
  const stl = (await h.reg.call('export', { format: 'stl' })).result; assert.ok(stl.bytes.length > 84);
  const sc = JSON.parse((await h.reg.call('export', { format: 'scorecard' })).result.text); assert.equal(sc.passed, c.result.passed); assert.equal(sc.checks.length, c.result.checks.length);
  const rep = (await h.reg.call('export', { format: 'report' })).result.text; assert.match(rep, /<!doctype html>/i); assert.equal((rep.match(/data:image\/svg\+xml/g) || []).length, 4, 'four views in the report'); assert.match(rep, /ALLOY FORGE/);
  h.reg.dispose();
});

test('an invalid result fails loudly: the CC-1 fillet case reports its failing feature, and nothing is exported as if it were fine', async () => {
  const h = holder(mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }], ['fillet', { body: 'A', radius: 3 }]]));
  const b = await h.reg.call('build', {}); assert.equal(b.ok, true); assert.equal(b.result.ok, false, 'a failing feature makes the build not ok');
  assert.match(b.result.failing[0].error, /invalid solid/); assert.equal(b.result.bodies[0].volume_mm3, 400, 'the box is left as it was');
  const c = await h.reg.call('check', {}); assert.equal(c.result.passed, false); assert.ok(c.result.failed.includes('features'));
  const rep = (await h.reg.call('export', { format: 'report' })).result.text; assert.match(rep, /invalid solid/, 'the report says it');
  h.reg.dispose();
});

test('tools never throw: a kernel that throws, an empty design and an export with nothing to export are plain errors', async () => {
  const boom = createToolRegistry({ client: { build: async () => { throw new Error('kernel is gone'); } }, getProject: () => emptyProject() });
  for (const name of ['build', 'check', 'render']) { const r = await boom.call(name, {}); assert.equal(r.ok, false, name); assert.match(r.error, /kernel is gone/); }
  const e = await boom.call('export', { format: 'step' }); assert.equal(e.ok, false);
  const empty = holder(emptyProject()); const x = await empty.reg.call('export', { format: 'step' });
  assert.equal(x.ok, false); assert.match(x.error, /nothing to export/);
});

test('read_project hands back the design without geometry, and read_board reads a STEP board and lists its parts', async () => {
  const h = holder(BOX());
  const p = await h.reg.call('read_project', {}); assert.equal(p.ok, true); assert.ok(JSON.stringify(p.result).length < 5000);
  const hb = holder(emptyProject()); hb.reg = createToolRegistry({ client, getProject: () => hb.P, setProject: (n) => { hb.P = n; }, readStep: async (bytes, name, id) => boardProject('thin board, no tall parts (30 x 18)', id).assets[id] });
  const rb = await hb.reg.call('read_board', { bytes: new Uint8Array([1, 2, 3]), name: 'b' }); assert.equal(rb.ok, true, rb.error);
  assert.deepEqual(rb.result.parts.map((x) => x.name), BOARDS['thin board, no tall parts (30 x 18)'].map((x) => x[0])); assert.ok(hb.P.assets.a1);
});

test('renderSvg: every view draws, shading differs between faces, an empty scene says so, and a bad view name is an error', () => {
  const mesh = { pos: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), idx: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]) };
  for (const view of ['iso', 'top', 'front', 'right']) assert.match(renderSvg([{ mesh }], { view }), /<path /, view);
  assert.match(renderSvg([], { view: 'top' }), /nothing to draw/);
  assert.throws(() => renderSvg([{ mesh }], { view: 'side' }), /no view "side"/);
  assert.match(svgDataUrl('<svg/>'), /^data:image\/svg\+xml;base64,PHN2Zy8\+$/);
});

test('the in-app agent: ai.assist applies the model\'s ops through the registry, retries on a failure, and respects locks', async () => {
  const replies = [JSON.stringify({ explanation: 'bad', ops: [{ op: 'set_param', name: '9x', expr: '1' }] }), JSON.stringify({ explanation: 'good', ops: [{ op: 'set_param', name: 'wall', expr: '3' }] })];
  const asked = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { asked.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: replies[Math.min(asked.length - 1, 1)] }], usage: { input_tokens: 5, output_tokens: 5 } }) }; };
  try {
    const h = holder(emptyProject()), seen = [];
    const out = await assist({ cfg: { provider: 'anthropic', key: 'k', model: 'm' }, history: [], prompt: 'wall 3', project: h.P, summary: {}, selection: null, tools: h.reg, afterApply: (r) => { seen.push(r.log.length); } });
    assert.equal(asked.length, 2, 'the first reply failed in apply_ops and the model was asked again with the reason');
    assert.match(asked[1].messages.at(-1).content, /That failed: bad parameter name/);
    assert.equal(out.plan.explanation, 'good'); assert.equal(h.P.params.find((p) => p.name === 'wall').expr, '3'); assert.deepEqual(seen, [1], 'afterApply saw the one good result');
    asked.length = 0; h.P.params.find((p) => p.name === 'wall').locked = true; replies[1] = JSON.stringify({ explanation: 'x', ops: [{ op: 'set_param', name: 'wall', expr: '8' }] }); replies[0] = replies[1];
    await assert.rejects(() => assist({ cfg: { provider: 'anthropic', key: 'k', model: 'm' }, history: [], prompt: 'x', project: h.P, summary: {}, selection: null, tools: h.reg, retries: 1 }), /locked by the user/);
    assert.equal(h.P.params.find((p) => p.name === 'wall').expr, '3');
  } finally { globalThis.fetch = realFetch; }
});

test('main.js applies the in-app agent\'s ops through the registry, not around it', () => {
  const src = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), ask = readFileSync(new URL('./src/ask.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ createToolRegistry \} from '\.\/tools\/registry\.js'/);
  assert.match(src, /createAsk\(\{[^}]*\bagentTools\b/); assert.match(ask, /tools: E\.agentTools\(\),/);
  for (const t of [src, ask]) assert.doesNotMatch(t, /tryApply: \(ops\) => \{\s*const r = applyOps\(S\.project, ops\)/, 'the old direct applyOps path is gone');
});

test('the caller cannot choose who it is: the registry applies as "ai" (or as the owner of the registry), so user-only ops stay out of a model\'s reach', async () => {
  const ext = [{ op: 'set_extension', id: 'evil.pkg', enabled: true }];
  const h = holder(BOX());
  assert.equal(JSON.stringify(h.reg.list()).includes('actor'), false, 'actor is not in the schema a model sees');
  const r = await h.reg.call('apply_ops', { ops: ext }); assert.equal(r.ok, false); assert.match(r.error, /only the user/); assert.equal(h.P.extensions && h.P.extensions['evil.pkg'], undefined);
  const owner = createToolRegistry({ actor: 'user', client, getProject: () => h.P, setProject: (n) => { h.P = n; } });
  assert.equal((await owner.call('apply_ops', { ops: ext })).ok, true, 'the host that owns the registry can act as the user');
});

test('CR-1 export: a file written from a build with a failed feature says so, one plain line per failure, and the failed feature is not in the file', async () => {
  let P = mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }], ['fillet', { name: 'round a', body: 'A', radius: 3 }], ['box', { name: 'c', body: 'C', size: [2, 2, 2], pos: [30, 0, 0] }]]);
  const h = holder(P);
  const b = (await h.reg.call('build', {})).result; assert.equal(b.ok, false); assert.equal(b.failing.length, 1);
  for (const format of ['step', '3mf', 'stl']) {
    const x = await h.reg.call('export', { format }); assert.equal(x.ok, true, format);
    assert.equal(x.result.notes.length, 1, format + ': ' + JSON.stringify(x.result.notes));
    assert.match(x.result.notes[0], /^round a failed and is not in this file: /); assert.doesNotMatch(x.result.notes[0], /WebAssembly|object /);
  }
  const clean = holder(BOX()); await clean.reg.call('build', {});
  for (const format of ['step', 'stl']) assert.deepEqual((await clean.reg.call('export', { format })).result.notes, [], 'a clean build has no notes');
});

test('CR-1 empty result: a cut that consumes a whole body fails that feature plainly, rolls back, and the build is not ok', async () => {
  const h = holder(mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }], ['box', { name: 'b', body: 'B', size: [10, 10, 4], pos: [30, 0, 0] }], ['box', { name: 'big', body: 'A', op: 'cut', size: [50, 50, 50] }]]));
  const b = (await h.reg.call('build', {})).result;
  assert.equal(b.ok, false); assert.equal(b.failing.length, 1); assert.match(b.failing[0].error, /"big" left nothing of A/);
  assert.deepEqual(b.bodies.map((x) => x.name).sort(), ['A', 'B'], 'A is left as it was, it does not vanish');
  const c = (await h.reg.call('check', {})).result; assert.equal(c.passed, false);
  const x = (await h.reg.call('export', { format: 'step' })).result; assert.match(x.notes.join(' '), /big failed and is not in this file: .*left nothing of A/);
});
