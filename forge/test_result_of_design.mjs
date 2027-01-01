// One rule: a result is shown, exported, scored or used only for the design it was worked out on. Every package that ships is asked about a design, the design is then changed in every way a
// person can change it, and nothing of the old answer may be left: not in the report, not in its scorecard, not on the Analyze or Reports page (which go by designKey), not in the rows the loop
// reads. The packages' own numbers are not needed for that, so a stand-in answers with a fingerprint of the input it was given: a kept answer is right only when it equals a new run's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { applyOps, defaultFeature } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { seedOps } from '../packages/core/src/analysis/defaults.js';
import { syncVents } from '../packages/core/src/vents.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { fillNotRun } from './src/analysis/scorecard.js';
import { analysisSections } from './src/export-ui.js';
import { buildReportHtml } from './src/report-html.js';
import { buildKey, designKey } from './src/design-key.js';
import { packDir } from './tools/pack-ext.mjs';
import { boardProject, BOARDS } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { starterProject } from './src/starter.js';

const DIRS = fs.readdirSync('examples/ext').filter((d) => !/^sample-|^runner$/.test(d)).filter((d) => { try { return ((JSON.parse(fs.readFileSync(`examples/ext/${d}/alloy-extension.json`, 'utf8')).contributes || {}).analyses || []).length; } catch (_) { return false; } });
const registry = new ExtRegistry({ store: memoryStore() }); for (const d of DIRS) await registry.install(await packDir('examples/ext/' + d));
const EXTS = registry.contributions('analyses').map((c) => c.ext), S = standInSession(), HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const on = (P) => ({ ...P, extensions: [...new Set(EXTS)].map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) });
const byName = (P, n) => P.features.find((f) => f.name === n);

const drop = (o, ...ks) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !ks.includes(k)));
const fingerprint = (x) => { const h = crypto.createHash('sha256'); (function eat(v) { if (ArrayBuffer.isView(v)) h.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); else if (Array.isArray(v)) { h.update('['); v.forEach(eat); } else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) { if (v[k] !== undefined) { h.update(k + ':'); eat(v[k]); } } else h.update(String(v) + ','); })(x); return parseInt(h.digest('hex').slice(0, 10), 16); };
const cache = createResultCache({ store: memResults() });
const runner = createAnalysisRunner({ registry, cache, host: { async invoke(pkg, kind, id, input) {
  const item = pkg.manifest.contributes.analyses.find((a) => a.id === id), c = input.setup.conditions, setup = { ...drop(input.setup, 'warnings', ...(item.flags ? [] : ['joints'])), conditions: drop(c, 'limits', ...(item.flags ? [] : ['duty'])) };
  const n = fingerprint([setup, input.bodies.map((b) => [b.name, b.positions, b.indices]), ((input.project.ext || {})[pkg.manifest.id]) || null, input.upstream ? Object.values(input.upstream).map((u) => u.hash) : null]);
  return { summary: [...new Set((item.checks || []).map((k) => k.metric))].map((metric) => ({ metric, value: n, unit: '' })), fields: [], warnings: [], validity: 'estimate', ...(item.flags ? { flags: [] } : {}) };
} } });
const ALL = (P) => runner.declared(P).map(({ ext, item }) => [ext, item.id]);
// twice over: an analysis that builds on another one asks a new question once that one has an answer
const runAll = async (P, b) => { for (let k = 0; k < 3; k++) for (const [ext, id] of ALL(P)) await runner.run(P, b, ext, id); };
const made = async (P0) => { let P = on(P0); syncVents(P, null); const b = await S.build(P); assert.equal(b.fatal, null); syncVents(P, b, { final: true }); return { P, b }; };
const notRunCard = (P) => ({ checks: runner.declared(P).flatMap(({ ext, item }) => [...(item.checks || []).map((c) => ({ id: `${ext}:${item.id}:${c.id}`, label: c.label || c.id, pass: false, severity: 'advisory', detail: 'not run yet' }))]), passed: 0, failed: 0 });
/** Everything a person or the loop can see of the analyses of this design, as { place: [numbers] }. */
async function shown(P, b) {
  const now = await runner.currentAll(P, b), secs = await analysisSections({ project: P, result: b }, runner), card = fillNotRun(notRunCard(P), { declared: runner.declared(P), resultOf: (e, i) => now.get(`${e}/${i}`) || null });
  const nums = (rows) => rows.flatMap((r) => (r.summary || []).map((s) => s.value)), html = buildReportHtml({ name: 'x', kernel: 'occt', images: [], card, size: {}, heat: [], analyses: secs, warnings: [] });
  return { results: nums([...now.values()]), report: secs.map((s) => s.id), scorecard: card.checks.filter((c) => c.filled).map((c) => c.id), loop: nums(await runner.summaries(P, b)), rows: (await runner.rows(P, b)).filter((r) => !/not run yet/.test(r.detail || '') && !/risk/.test(r.id || '')).map((r) => r.id), html };
}

const start = apply(starterProject(), { op: 'design_enclosure', power_W: 2 }, { op: 'set_param', name: 'depth', expr: '2' },
  { op: 'add_feature', feature: { type: 'hole', name: 'Hole', body: 'Shell', d: '3', depth: '4', pos: ['-20', '5', '18.1'], dir: '-z', op: 'cut' } },
  { op: 'add_feature', feature: { type: 'box', name: 'Block', body: 'Block', op: 'add', size: ['12', '8', 'depth'], pos: ['0', '40', '0'], anchor: 'center' } },
  { op: 'set_condition', list: 'mounts', item: { id: 'm', kind: 'fixed', body: 'Shell', face: '-y' } }, { op: 'set_condition', list: 'loads', item: { id: 'l', kind: 'force', body: 'Shell', face: '+y', vector_N: [0, -20, 0] } });
const set = (n, s) => (P) => apply(P, { op: 'update_feature', id: byName(P, n).id, set: s });
const part = (P, re) => P.pcb.components.find((c) => re.test(c.name)).name;
/** The kinds of change. `all`: every analysis has to forget; else only those that read it (the others may keep a result that is still right). */
const CHANGES = {
  'a hole moved (the volume stays)': [set('Hole', { pos: ['-14', '5', '18.1'] }), 'all'],
  'a body moved': [set('Block', { pos: ['3', '40', '0'] }), 'all'],
  'a body turned': [set('Block', { rot: ['0', '0', '90'] }), 'all'],
  'a parameter': [(P) => apply(P, { op: 'set_param', name: 'depth', expr: '3' }), 'all'],
  'the walls': [(P) => apply(P, { op: 'design_enclosure', wall: 2 }), 'all'],
  'the vents': [set('Vents', { patN: '3' }), 'all'],
  'vents set by hand, the shape the same': [(P) => { const v = P.ext['xyz.mdhv.thermal-estimate'].vents; return apply(P, { op: 'ext_set', id: 'xyz.mdhv.thermal-estimate', key: 'vents', value: v.slice(0, 1) }, { op: 'ext_set', id: 'xyz.mdhv.thermal-estimate', key: 'vents_source', value: 'manual' }); }, /thermal|airflow/],
  'the material': [(P) => apply(P, { op: 'set_body_material', body: 'Shell', material: 'petg' }), 'all'],
  'the power': [(P) => apply(P, { op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: part(P, /BOARD/i) }, power_W: 6 } }), /thermal|airflow/],
  'the air': [(P) => apply(P, { op: 'set_ambient', ambient: { temperature_K: 313.15 } }), /thermal|airflow/],
  'the use over time': [(P) => apply(P, { op: 'set_use', use: { mode: 'cycle', on_s: 300, off_s: 3300 } }), /thermal/],
  'a load': [(P) => apply(P, { op: 'set_condition', list: 'loads', item: { id: 'l', kind: 'force', body: 'Shell', face: '+y', vector_N: [0, -60, 0] } }), /structural/],
  'a mount': [(P) => apply(P, { op: 'set_condition', list: 'mounts', item: { id: 'm', kind: 'fixed', body: 'Shell', face: '-z' } }), /structural|modal/],
  "a part's mass": [(P) => apply(P, { op: 'set_pcb_component', component: { ...P.pcb.components.find((c) => c.name === part(P, /SOC/i)), mass_g: 25 } }), /modal|shock/],
  'a drop height': [(P) => apply(P, { op: 'ext_set', id: 'xyz.mdhv.structural', key: 'settings', value: { preset: 'drop', drop_m: 2 } }), /structural/],
};

test('a change of any kind leaves nothing of the old answer anywhere, and what stays is what a new run gives; undo brings it back', async () => {
  const a = await made(start); await runAll(a.P, a.b); const before = await shown(a.P, a.b), keyA = designKey(a.P, a.b);
  assert.equal(before.report.length, ALL(a.P).length, 'every analysis is in the report after a run'); assert.ok(before.scorecard.length >= 8); assert.ok(before.loop.length >= 8); assert.doesNotMatch(before.html, /No analysis has been run/);
  for (const [name, [change, who]] of Object.entries(CHANGES)) {
    const n = await made(change(JSON.parse(JSON.stringify(a.P)))), now = await shown(n.P, n.b), must = ALL(n.P).filter(([ext]) => who === 'all' || who.test(ext)).map(([e, i]) => `${e}/${i}`);
    assert.ok(must.length, name); assert.notEqual(designKey(n.P, n.b), keyA, `${name}: the pages see that the design is another one`);
    for (const id of must) { assert.ok(!now.report.includes(id), `${name}: ${id} is still in the report`); assert.ok(!now.scorecard.some((x) => x.startsWith(id.replace('/', ':') + ':')), `${name}: ${id} still fills the scorecard`); assert.ok(!now.rows.some((x) => String(x).startsWith(id.replace('/', ':') + ':')), `${name}: ${id} is still a row of the checks`); }
    if (who === 'all') { assert.deepEqual([now.results, now.report, now.scorecard, now.loop], [[], [], [], []], name); assert.match(now.html, /No analysis has been run on this design as it is now/); }
    // what was kept is what a new run says of the changed design
    for (const [ext, id] of ALL(n.P)) { const kept = await runner.current(n.P, n.b, ext, id); if (!kept) continue; const again = await runner.run(n.P, n.b, ext, id, { force: true }); assert.deepEqual(kept.summary, again.summary, `${name}: ${ext} kept an answer that a new run does not give`); }
    assert.equal(designKey(a.P, a.b), keyA); assert.equal((await runner.currentAll(a.P, a.b)).size, before.report.length, `${name}: undone, the answers are there again`); S.dispose(n.b.id);
  }
}, { timeout: 200000 });

test('another project shows none of them, and a new session finds the stored ones of the design it opens', async () => {
  const a = await made(start); await runAll(a.P, a.b); const other = await made(apply(boardProject(Object.keys(BOARDS)[1]), { op: 'design_enclosure' })), now = await shown(other.P, other.b);
  assert.deepEqual([now.results, now.report, now.scorecard, now.loop], [[], [], [], []]);
  const later = createAnalysisRunner({ registry, cache, host: null }), secs = await analysisSections({ project: a.P, result: a.b }, later); assert.equal(secs.length, ALL(a.P).length, 'nothing was run in this session, and the report says what its scorecard says');
  assert.equal((await later.currentAll(other.P, other.b)).size, 0); assert.equal(await runner.current(a.P, null, ...ALL(a.P)[0]), null, 'no build, no result');
});

test('what has no part in an answer keeps it: names, colours, locks, units, the limits, and the defaults a run writes down', async () => {
  const a = await made(apply(starterProject(), { op: 'design_enclosure' })), key = designKey(a.P, a.b); await runAll(a.P, a.b); const n0 = (await runner.currentAll(a.P, a.b)).size;
  const same = { colour: [{ op: 'set_body_color', body: 'Shell', color: '#224466' }], name: [{ op: 'update_feature', id: a.P.features.find((f) => f.type === 'enclosure').id, set: { name: 'My case' } }],
    limit: [{ op: 'set_limit', key: `${ALL(a.P)[0].join(':')}:max-temp`, value: 70 }] };
  const locked = JSON.parse(JSON.stringify(a.P)); byName(locked, 'Vents').locked = true; locked.settings = { ...locked.settings, units: 'in' }; assert.equal(designKey(locked, a.b), key, 'a lock, the units');
  for (const [name, ops] of Object.entries(same)) { const P = apply(a.P, ...ops); assert.equal(designKey(P, a.b), key, name); assert.equal((await runner.currentAll(P, a.b)).size, n0, name); }
  const seeded = seedOps(a.P, a.b).ops || []; if (seeded.length) assert.equal(designKey(apply(a.P, ...seeded), a.b), key, 'an assumption written down is the same assumption');
  const b2 = await S.build(a.P); assert.equal(buildKey(b2), buildKey(a.b), 'the same design built again is the same design'); assert.equal(designKey(a.P, null) === key, false);
});

test('nothing asks for the latest result: there is no such thing', () => {
  const src = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? src(`${d}/${f.name}`) : /\.js$/.test(f.name) ? [`${d}/${f.name}`] : []));
  for (const f of src('src')) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /\blastResult\b/, f);
  assert.equal(runner.lastResult, undefined);
  const page = fs.readFileSync('src/reports-page.js', 'utf8'), pane = fs.readFileSync('src/analysis/ui.js', 'utf8'); for (const t of [page, pane]) assert.match(t, /\bdesignKey\(/, 'a page keeps the name of the design beside what it shows');
});
