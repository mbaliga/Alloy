// Headless tests for A6e (docs/EXTENSIONS_SPEC.md 4A): the risk register (merge and ranking), its CSV and markdown export, the per-flag history
// (identity, status transitions, schema, bound, typed ops, undo), the design-loop critic and designer input (stubbed model, no network),
// and the test plan (selection rules, content). The benchmark of a stored register is in test_register_benchmark.mjs.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { wizardProject, applyOps, migrate, emptyProject } from '../packages/core/src/model.js';
import { validateFlag, flagRows, gates } from './src/analysis/risk.js';
import { makeDuty } from '../packages/core/src/analysis/durability.js';
import { buildRegister, registerLabels, registerToCsv, registerToMarkdown, registerTable, registerContext, registerDigest, riskFindingLines, parseCsv, csvCell, REGISTER_COLUMNS, FLAG_SHAPE_COLUMNS } from './src/analysis/register.js';
import { docHash, flagKey, slimFlags, recordRevision, validateRiskLog, historyOf, emptyRiskLog, MAX_REVISIONS, MAX_FLAGS_PER_REVISION, MAX_BYTES, statusText } from '../packages/core/src/analysis/risk-history.js';
import { buildTestPlan, jointCriterion, selectMethods, auditSchedule, METHODS, THRESHOLDS } from './src/analysis/testplan.js';
import { runDesignLoop } from './src/design-loop.js';

let wasm; before(async () => { wasm = await Module(); wasm.setup(); });
const clone = (v) => JSON.parse(JSON.stringify(v));
const JC = 'xyz.mdhv.joint-creep/joint-creep', FAT = 'xyz.mdhv.fatigue/fatigue', MOD = 'xyz.mdhv.modal/modal', SHK = 'xyz.mdhv.shock/shock';
let n = 0;
const flag = (o = {}) => validateFlag({ id: `f${++n}`, mechanism: 'fatigue', severity: 'medium', body: 'Shell', where: [1, 2, 3], metric: 'fatigue_life_years', value: 6, limit: 5, margin: 1.2, why: 'It could crack.', fix: { text: 'Thicken the wall.', proposals: [] }, confidence: 'low', ...o });
const gap = (o = {}) => flag({ mechanism: 'data_gap', severity: 'medium', metric: 'data', value: null, limit: null, margin: null, why: 'A value is missing.', ...o });
const entry = (key, flags, o = {}) => ({ ext: key.split('/')[0], analysis: key.split('/')[1], key, label: o.label || key.split('/')[1], validity: 'estimate', flags, warnings: o.warnings || [] });

// ───────── merge and ranking ─────────
test('register: the flags of every package are merged and ranked by severity then margin; data gaps are a separate, marked group', () => {
  const fl = [
    entry(JC, [flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', severity: 'high', margin: 0.4 }), flag({ id: 'joint:J1:creep', mechanism: 'creep', severity: 'low', margin: 6 }), gap({ id: 'gap:duty', severity: 'high' })]),
    entry(FAT, [flag({ id: 'fatigue:Shell', severity: 'high', margin: 0.2 }), flag({ id: 'fatigue:Cap', severity: 'medium', margin: 2.5 })]),
    entry(MOD, [flag({ id: 'resonance:mode1', mechanism: 'resonance', severity: 'medium', margin: 1.5 }), gap({ id: 'gap:density', severity: 'low' })]),
    entry(SHK, [flag({ id: 'shock:stress:recoil', mechanism: 'shock', severity: 'info', margin: 40 }), flag({ id: 'shock:accel', mechanism: 'shock', severity: 'high', margin: 0.9 })]),
  ];
  const reg = buildRegister(fl, null);
  const order = reg.items.map((x) => x.flag.id);
  assert.deepEqual(order.slice(0, 4), ['fatigue:Shell', 'joint:J1:preload', 'shock:accel', 'resonance:mode1'], 'high flags by margin 0.2, 0.4, 0.9, then the medium ones');
  const ranked = reg.items.filter((x) => x.group === 'ranked');
  const sev = { high: 0, medium: 1, low: 2, info: 3 };
  for (let i = 1; i < ranked.length; i++) { const a = ranked[i - 1].flag, b = ranked[i].flag; assert.ok(sev[a.severity] < sev[b.severity] || (sev[a.severity] === sev[b.severity] && a.margin <= b.margin), `${a.id} before ${b.id}`); }
  assert.deepEqual(ranked.slice(0, 3).map((x) => x.flag.id), ['fatigue:Shell', 'joint:J1:preload', 'shock:accel'], 'high flags: margin 0.2, 0.4, 0.9');
  const gaps = reg.items.filter((x) => x.group === 'data_gap'); assert.equal(gaps.length, 2); assert.equal(reg.items.slice(-2).every((x) => x.group === 'data_gap'), true, 'data gaps come after every ranked flag');
  assert.deepEqual(gaps.map((g) => g.flag.id), ['gap:duty', 'gap:density'], 'gaps by severity');
  assert.deepEqual(reg.counts, { high: 3, medium: 2, low: 1, info: 1 }); assert.equal(reg.gaps, 2); assert.deepEqual(reg.items.map((x) => x.rank), reg.items.map((_, i) => i + 1));
  assert.equal(reg.sources.length, 4); assert.equal(buildRegister([], null).items.length, 0);
});

// r17 Q3: the Fatigue card's register listed three pairs of data gaps that read alike (the joint and the gap kind were dropped) and its header
// counted only the ranked flags (0 medium, 0 low) while listing medium and low data gaps under it.
test('register: every row reads differently (body, joint or gap kind) and the header counts equal the rows listed', () => {
  const e = [entry(FAT, [
    gap({ id: 'gap:joint:CAP1', body: 'Cap', severity: 'medium' }), gap({ id: 'gap:joint:CAP2', body: 'Cap', severity: 'medium' }),
    gap({ id: 'gap:material:Cap', body: 'Cap', severity: 'low' }), gap({ id: 'gap:wet:Cap', body: 'Cap', severity: 'low' }),
    gap({ id: 'gap:material:Shell', body: 'Shell', severity: 'low' }), gap({ id: 'gap:wet:Shell', body: 'Shell', severity: 'low' }),
    flag({ id: 'fatigue:Shell', severity: 'info', margin: 1000 }), flag({ id: 'fatigue:Cap', body: 'Cap', severity: 'info', margin: 1000 })])];
  const reg = buildRegister(e, null), L = registerLabels(reg.items), texts = reg.items.map((x) => L.get(x));
  assert.equal(new Set(texts).size, texts.length, 'no two rows alike: ' + texts.join(' | '));
  assert.ok(texts.includes('DATA GAP · medium · Cap / joint CAP1') && texts.includes('DATA GAP · medium · Cap / joint CAP2'), texts.join(' | '));
  assert.ok(texts.includes('DATA GAP · low · Cap / material assumed') && texts.includes('DATA GAP · low · Shell / moisture data'), texts.join(' | '));
  const flags = e[0].flags, all = Object.fromEntries(['high', 'medium', 'low', 'info'].map((s) => [s, flags.filter((f) => f.severity === s).length]));
  assert.deepEqual(reg.listed, all, 'the header counts every listed row, the same as the card\'s RISK header'); assert.deepEqual(reg.listed, { high: 0, medium: 2, low: 4, info: 2 });
  assert.deepEqual(reg.counts, { high: 0, medium: 0, low: 0, info: 2 }, 'counts stays the ranked-only tally the exports use'); assert.equal(reg.gaps, 6);
  // a true repeat across two analyses gets the source
  const two = buildRegister([entry(FAT, [gap({ id: 'gap:duty', body: '' })]), entry(SHK, [gap({ id: 'gap:duty', body: '' })], { label: 'Shock' })], null), L2 = registerLabels(two.items);
  assert.equal(new Set(two.items.map((x) => L2.get(x))).size, 2, [...L2.values()].join(' | '));
});

// ───────── export ─────────
const demoProject = () => { const P = applyOps(emptyProject(), [{ op: 'add_feature', feature: { type: 'box', body: 'Shell', size: [10, 10, 10] } }, { op: 'set_duty', duty: makeDuty('handheld-light') }], { actor: 'user' }).project; return P; };
test('export: CSV carries every column of the flag shape, the duty profile, the material quality and the placeholders; escaping survives a round trip', () => {
  const nasty = flag({ id: 'fatigue:A', severity: 'high', margin: 0.5, body: 'Shell, "outer"', why: 'Line one,\nline two with "quotes" and a comma.', fix: { text: 'Thicken, then\r\nretest "again".', proposals: [{ id: 'p', label: 'x', ops: [{ op: 'set_param', name: 'a', expr: '1' }] }] }, where: [1.234, -2, 3] });
  const e = [entry(FAT, [nasty, flag({ id: 'fatigue:B' }), gap({ id: 'gap:x' })], { warnings: ['Duty is a placeholder: invented numbers.'] })];
  const P = demoProject(), ctx = registerContext(P, e), reg = buildRegister(e, null), csv = registerToCsv(reg, ctx);
  assert.ok(csv.startsWith(REGISTER_COLUMNS.join(',') + '\r\n'), 'first line is the header');
  for (const c of FLAG_SHAPE_COLUMNS) assert.ok(REGISTER_COLUMNS.includes(c), `column ${c}`);
  const rows = parseCsv(csv); assert.ok(rows.every((r) => r.length === REGISTER_COLUMNS.length), 'every row has every column');
  const col = (r, name) => r[REGISTER_COLUMNS.indexOf(name)], flags = rows.slice(1).filter((r) => col(r, 'row_type') === 'flag');
  assert.equal(flags.length, 3); const a = flags.find((r) => col(r, 'id') === 'fatigue:A');
  assert.equal(col(a, 'body'), 'Shell, "outer"'); assert.equal(col(a, 'why'), 'Line one,\nline two with "quotes" and a comma.'); assert.equal(col(a, 'fix'), 'Thicken, then\r\nretest "again".'); assert.equal(col(a, 'where'), '1.23 -2 3'); assert.equal(col(a, 'fix_proposals'), '1');
  assert.equal(col(flags[flags.length - 1], 'group'), 'DATA GAP', 'the data gap is marked'); assert.equal(col(flags.find((r) => col(r, 'id') === 'gap:x'), 'margin'), '', 'a gap has no margin');
  const types = new Set(rows.slice(1).map((r) => col(r, 'row_type'))); for (const t of ['flag', 'duty', 'material', 'assumption', 'meta']) assert.ok(types.has(t), `row type ${t}`);
  assert.match(rows.map((r) => r.join(' ')).join('\n'), /PLACEHOLDER/); assert.ok(rows.some((r) => col(r, 'row_type') === 'duty' && /duty\.shots/.test(col(r, 'id'))));
  assert.ok(rows.some((r) => col(r, 'row_type') === 'material' && /Shell/.test(col(r, 'id')) && /ASSUMED/.test(col(r, 'why'))), 'a body with no material is marked assumed, with the property quality');
  assert.ok(rows.some((r) => col(r, 'row_type') === 'assumption' && /placeholder/i.test(col(r, 'why'))), 'the placeholders in force are listed');
  assert.equal(csvCell('plain'), 'plain'); assert.equal(csvCell('a,b'), '"a,b"'); assert.equal(csvCell('a"b'), '"a""b"'); assert.equal(csvCell('a\nb'), '"a\nb"'); assert.equal(csvCell('a\rb'), '"a\rb"');
  const t = registerTable(reg, ctx); assert.deepEqual(parseCsv(registerToCsv(reg, ctx)).slice(1), t.rows, 'the parse of the CSV equals the table');
  const md = registerToMarkdown(reg, ctx, { project: 'Demo | board' });
  assert.match(md, /^# Risk register: Demo \\\| board/); assert.match(md, /DATA GAPS/); assert.match(md, /not a certification/); assert.match(md, /## Duty profile/); assert.match(md, /## Material data quality/); assert.match(md, /## Assumptions and placeholders in force/);
  for (const line of md.split('\n').filter((l) => l.startsWith('| fatigue:A') || /\| fatigue:A \|/.test(l))) assert.ok(!line.includes('\n') && /Shell, "outer"/.test(line));
  assert.ok(md.includes('Line one,'), 'newlines inside a cell are flattened, not dropped');
});

test('export: with no duty profile the register says it is a data gap; a result that is only an estimate is stated', () => {
  const ctx = registerContext(emptyProject(), [entry(FAT, [])]); assert.match(ctx.duty[0][1], /none set/); assert.ok(ctx.assumptions.some((a) => /No duty profile/.test(a)) && ctx.assumptions.some((a) => /validity is estimate/.test(a)));
});

// ───────── history ─────────
const rec = (log, hash, analysis, flags, o = {}) => recordRevision(log, { hash, t: o.t ?? 1000, after: o.after, analysis: { key: analysis, validity: 'estimate' }, flags });
const H = (c) => c.repeat(14);
test('history identity: the flag id names the thing; an ordinal in the id becomes a 5 mm location bucket; repeated keys get a suffix', () => {
  assert.equal(flagKey(FAT, flag({ id: 'fatigue:Shell', body: 'Shell' })), `${FAT}|fatigue|Shell|fatigue:Shell`);
  const a = flagKey(MOD, flag({ id: 'resonance:mode3:psd', mechanism: 'resonance', where: [10.2, 4.9, 0] })), b = flagKey(MOD, flag({ id: 'resonance:mode2:psd', mechanism: 'resonance', where: [9.8, 5.1, 0.3] })), c = flagKey(MOD, flag({ id: 'resonance:mode2:psd', mechanism: 'resonance', where: [40, 5, 0] }));
  assert.equal(a, b, 'the same resonance after the modes renumbered is one flag'); assert.notEqual(a, c, 'a resonance somewhere else is another one'); assert.match(a, /mode\*:psd@10,5,0$/);
  const s = slimFlags(FAT, [flag({ id: 'x' }), flag({ id: 'x' })]); assert.deepEqual(s.map((f) => f.k.endsWith('#2')), [false, true]);
  assert.notEqual(flagKey(FAT, flag({ id: 'fatigue:Shell', body: 'Shell' })), flagKey(SHK, flag({ id: 'fatigue:Shell', body: 'Shell' })), 'the analysis is part of the identity');
});

test('history: a revision is an analysis run on a document state; a second analysis joins it, a changed state opens the next one', () => {
  let L = emptyRiskLog();
  L = rec(L, H('a'), FAT, [flag({ id: 'fatigue:Shell', margin: 1 })]); L = rec(L, H('a'), JC, [flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', margin: 2 })]);
  assert.equal(L.revisions.length, 1); assert.deepEqual(L.revisions[0].analyses.map((a) => a.key), [FAT, JC]); assert.equal(L.revisions[0].flags.length, 2);
  L = rec(L, H('a'), FAT, [flag({ id: 'fatigue:Shell', margin: 1 }), flag({ id: 'fatigue:Cap', margin: 3 })]); assert.equal(L.revisions.length, 1, 'a re-run on the same state replaces that analysis in the revision'); assert.equal(L.revisions[0].flags.length, 3);
  L = rec(L, H('b'), FAT, []); assert.equal(L.revisions.length, 2); assert.equal(L.next, 3);
  validateRiskLog(L);
});

test('history status: new, open, worsened, improved, resolved (with the change that preceded it), reopened; a package that did not re-run never resolves its flags', () => {
  const f = (id, m, sev = 'medium', mech = 'fatigue') => flag({ id, margin: m, severity: sev, mechanism: mech, body: id });
  let L = emptyRiskLog();
  L = rec(L, H('1'), FAT, [f('keep', 2), f('worse', 2), f('better', 2), f('fixed', 0.5, 'high'), f('sev', 2, 'medium')]);
  L = rec(L, H('1'), JC, [flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', margin: 1.5 })]);
  let h = historyOf(L); assert.ok(h.items.every((i) => i.status === 'new'), 'the first run: everything is new');
  L = rec(L, H('2'), FAT, [f('keep', 2.05), f('worse', 1.2), f('better', 3.5), f('sev', 2, 'low'), f('added', 4)], { after: 'fix: thicker wall' });
  h = historyOf(L); const by = (id) => h.items.find((i) => i.id === id && i.analysis === FAT);
  assert.equal(by('keep').status, 'open', 'within 5 %'); assert.equal(by('worse').status, 'worsened'); assert.equal(by('better').status, 'improved'); assert.equal(by('added').status, 'new'); assert.equal(by('sev').status, 'improved', 'a better severity at the same margin');
  const fixed = by('fixed'); assert.equal(fixed.status, 'resolved'); assert.equal(fixed.resolved_n, 2); assert.equal(fixed.resolved_after, 'fix: thicker wall'); assert.match(statusText(fixed), /resolved at revision 2 after "fix: thicker wall"/);
  assert.equal(h.items.find((i) => i.analysis === JC).status, 'new', 'the joint analysis did not re-run: its flag is not resolved and not compared (still new, from revision 1)');
  assert.ok(!h.items.some((i) => i.analysis === JC && i.status === 'resolved'));
  assert.deepEqual(by('worse').trend.map((t) => t.margin), [2, 1.2]);
  L = rec(L, H('3'), FAT, [f('fixed', 0.7, 'high'), f('keep', 2.05)]); h = historyOf(L); const re = h.items.find((i) => i.id === 'fixed');
  assert.equal(re.status, 'new'); assert.equal(re.reopened, true); assert.match(statusText(re), /came back/);
  assert.equal(h.items.find((i) => i.id === 'better').status, 'resolved', 'a flag gone in the latest run is resolved');
  L = rec(L, H('4'), FAT, [f('fixed', 0.7, 'high'), f('keep', 2.05)]); assert.equal(historyOf(L).items.find((i) => i.id === 'fixed').status, 'open');
  // data gap flags: no margin, status open
  L = rec(L, H('5'), FAT, [gap({ id: 'gap:x' })]); L = rec(L, H('6'), FAT, [gap({ id: 'gap:x' })]); assert.equal(historyOf(L).items.find((i) => i.id === 'gap:x').status, 'open');
});

test('register + history: a resolved flag stays listed as resolved and a fixed flag shows its status next to the live one', () => {
  let L = rec(emptyRiskLog(), H('1'), FAT, [flag({ id: 'fatigue:Shell', severity: 'high', margin: 0.5 }), flag({ id: 'fatigue:Cap', margin: 2 })]);
  const live = [flag({ id: 'fatigue:Cap', margin: 4 })]; L = rec(L, H('2'), FAT, live, { after: 'joint J1' });
  const reg = buildRegister([entry(FAT, live)], L);
  assert.equal(reg.items[0].status, 'improved'); assert.equal(reg.resolved.length, 1); assert.equal(reg.resolved[0].slim.id, 'fatigue:Shell'); assert.equal(reg.resolved[0].group, 'resolved'); assert.deepEqual(reg.status, { new: 0, open: 0, worsened: 0, improved: 1, resolved: 1 });
  const csv = parseCsv(registerToCsv(reg, registerContext(emptyProject(), []))), rr = csv.filter((r) => r[REGISTER_COLUMNS.indexOf('group')] === 'resolved'); assert.equal(rr.length, 1); assert.match(rr[0][REGISTER_COLUMNS.indexOf('history')], /resolved at revision 2 after "joint J1"/);
  assert.equal(registerToCsv(reg, registerContext(emptyProject(), []), { includeResolved: false }).includes('Resolved: this flag'), false);
  assert.match(registerToMarkdown(reg, registerContext(emptyProject(), [])), /## Resolved[\s\S]*fatigue:Shell/);
  // an analysis with no result for this design: its history is "earlier", not resolved
  const reg2 = buildRegister([], L); assert.equal(reg2.items.length, 0); assert.equal(reg2.earlier.length, 1);
});

// ───────── schema, bound, ops, undo ─────────
test('history schema: validation refuses a malformed log; the log is bounded in revisions, flags and bytes', () => {
  const good = rec(emptyRiskLog(), H('a'), FAT, [flag({ id: 'a' })]); validateRiskLog(good);
  const bad = (fn, re) => { const l = clone(good); fn(l); assert.throws(() => validateRiskLog(l), re); };
  bad((l) => { l.v = 2; }, /v must be/); bad((l) => { l.revisions[0].hash = 'xyz'; }, /hash/); bad((l) => { l.revisions[0].flags[0].sev = 'huge'; }, /severity/); bad((l) => { l.revisions[0].flags[0].a = 'other/x'; }, /analysis that is not/);
  bad((l) => { l.revisions[0].flags.push(clone(l.revisions[0].flags[0])); }, /duplicate/); bad((l) => { l.revisions[0].n = 9; }, /numbers/); bad((l) => { l.revisions[0].flags[0].w = [1]; }, /where/); bad((l) => { l.revisions = 'no'; }, /revisions/);
  assert.throws(() => validateRiskLog(null), /not an object/);
  assert.throws(() => recordRevision(emptyRiskLog(), { hash: 'nothex', analysis: { key: FAT, validity: 'estimate' }, flags: [] }), /hash/); assert.throws(() => recordRevision(emptyRiskLog(), { hash: H('a'), analysis: { key: FAT, validity: 'great' }, flags: [] }), /analysis needs/);
  assert.throws(() => recordRevision(emptyRiskLog(), { hash: H('a'), analysis: { key: FAT, validity: 'estimate' }, flags: [{ id: 'x' }] }), /each flag needs/);
  let L = emptyRiskLog(); for (let i = 0; i < MAX_REVISIONS + 8; i++) L = rec(L, i.toString(16).padStart(14, '0'), FAT, [flag({ id: 'a', margin: 2 + i })]);
  assert.equal(L.revisions.length, MAX_REVISIONS); assert.equal(L.revisions[0].n, 9, 'the oldest revisions go first'); assert.equal(L.next, MAX_REVISIONS + 9); validateRiskLog(L);
  const many = Array.from({ length: MAX_FLAGS_PER_REVISION + 40 }, (_, i) => flag({ id: `g${i}`, severity: i < 5 ? 'high' : 'info', margin: i < 5 ? 0.5 : 50 }));
  const cut = rec(emptyRiskLog(), H('c'), FAT, many); assert.equal(cut.revisions[0].flags.length, MAX_FLAGS_PER_REVISION); assert.equal(cut.revisions[0].cut, true); assert.equal(cut.revisions[0].flags.filter((f) => f.sev === 'high').length, 5, 'the serious ones are kept');
  let big = emptyRiskLog(); const longBody = 'B'.repeat(60); for (let i = 0; i < 24; i++) big = rec(big, i.toString(16).padStart(14, '0'), FAT, Array.from({ length: 150 }, (_, j) => flag({ id: `${'i'.repeat(70)}${j}`, body: longBody })));
  assert.ok(JSON.stringify(big).length <= MAX_BYTES, `bounded: ${JSON.stringify(big).length}`); assert.ok(big.revisions.length >= 1);
});

test('history ops: record_risk_revision and clear_risk_history are typed ops for the user only, validated, pure (undo is the earlier snapshot), saved with the project', () => {
  const P0 = demoProject(), snap = JSON.stringify(P0);
  const op = { op: 'record_risk_revision', revision: { hash: docHash(P0), t: 5, after: 'x', analysis: { key: FAT, validity: 'estimate' }, flags: [flag({ id: 'fatigue:Shell' })] } };
  const r = applyOps(P0, [op], { actor: 'user' }); assert.equal(JSON.stringify(P0), snap, 'the input project is not mutated');
  assert.equal(r.project.risk.revisions.length, 1); assert.match(r.log[0], /risk history/); assert.equal(docHash(r.project), docHash(P0), 'the history is not part of the state hash');
  assert.throws(() => applyOps(P0, [op]), /only the user/); assert.throws(() => applyOps(P0, [op], { actor: 'ai' }), /only the user/); assert.throws(() => applyOps(P0, [op], { actor: 'ext', extId: 'a.b' }), /only the user/);
  assert.throws(() => applyOps(P0, [{ ...op, revision: { ...op.revision, hash: 'zz' } }], { actor: 'user' }), /hash/);
  const restored = JSON.parse(JSON.stringify(P0)); assert.equal(restored.risk, undefined, 'undo (a restored snapshot) returns the document without the record');
  const c = applyOps(r.project, [{ op: 'clear_risk_history' }], { actor: 'user' }); assert.equal(c.project.risk, undefined); assert.throws(() => applyOps(r.project, [{ op: 'clear_risk_history' }]), /only the user/);
  const saved = migrate(JSON.parse(JSON.stringify(r.project))); assert.equal(saved.risk.revisions.length, 1, 'saved and loaded with the project');
  const broken = JSON.parse(JSON.stringify(r.project)); broken.risk.revisions[0].hash = 'nope'; assert.equal(migrate(broken).risk, undefined, 'a corrupt history is dropped on load, never repaired');
  const r2 = applyOps(r.project, [{ ...op, revision: { ...op.revision, hash: 'b'.repeat(14) } }], { actor: 'user' }); assert.equal(r2.project.risk.revisions.length, 2);
});

test('state hash: a design change is a new revision; thresholds, the name, hidden bodies and the history are not', () => {
  const P = demoProject(), h0 = docHash(P), up = (ops) => applyOps(P, ops, { actor: 'user' }).project;
  assert.equal(docHash(clone(P)), h0, 'stable');
  assert.equal(docHash(up([{ op: 'set_limit', key: 'a:b:c', value: 3 }])), h0, 'a scorecard threshold is not a design change');
  assert.equal(docHash({ ...clone(P), name: 'Renamed' }), h0);
  assert.notEqual(docHash(up([{ op: 'set_duty', duty: makeDuty('vehicle') }])), h0); assert.notEqual(docHash(up([{ op: 'set_param', name: 'w', expr: '3' }])), h0);
  const hid = clone(P); hid.bodies = { Shell: { hidden: true } }; const vis = clone(P); vis.bodies = { Shell: {} }; assert.equal(docHash(hid), docHash(vis), 'display-only');
  assert.match(h0, /^[0-9a-f]{14}$/);
});

// ───────── scorecard gating as before ─────────
test('gating is unchanged: a high flag with non-low confidence fails the scorecard, low confidence is advisory, experimental never decides', () => {
  const hi = flag({ id: 'a', severity: 'high', margin: 0.5, confidence: 'medium' }), lo = flag({ id: 'b', severity: 'high', margin: 0.5, confidence: 'low' });
  assert.equal(gates(hi, 'estimate'), true); assert.equal(gates(lo, 'estimate'), false); assert.equal(gates(hi, 'experimental'), false);
  const rows = flagRows({ flags: [hi, lo], validity: 'estimate' }, { ext: 'x.y', analysis: 'z', label: 'Z' }); assert.deepEqual(rows.map((r) => r.severity), ['hard', 'advisory']);
});

// ───────── the design loop: critic and designer input ─────────
const loopFlags = () => [
  flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', severity: 'high', margin: 0.4, confidence: 'medium', body: 'Shell', where: [12.4, 3.2, 8.9], why: 'The bolt loses its clamp over the life.', fix: { text: 'Add a metal sleeve.', proposals: [{ id: 'sleeve', label: 'Metal sleeve at J1', ops: [{ op: 'set_param', name: 'wall', expr: '2.4' }] }] } }),
  flag({ id: 'fatigue:Shell', mechanism: 'fatigue', severity: 'medium', margin: 1.8, why: 'Cracks near the screw boss.', fix: { text: 'Thicken the boss.', proposals: [] } }),
  gap({ id: 'gap:duty', why: 'No duty profile.' }),
];
const KEY = 'sk-ant-TOPSECRET-123456';
function stubModel(replies) {
  const calls = []; let i = 0;
  const fn = async (cfg, messages, signal, system) => { const crit = /Score the design/.test(system); calls.push({ crit, cfg, content: messages[0].content, system }); return crit ? JSON.stringify({ score: 9, notes: ['fine'] }) : replies[Math.min(i++, replies.length - 1)]; };
  fn.calls = calls; return fn;
}
const stubExt = (entries) => ({ prepare: async () => null, mergeStatus: (b) => b, checkRows: async () => [], mergeChecks: (res) => res, analysisSummaries: async () => [], analysisFlags: async () => entries });
const loop = (o) => runDesignLoop({ project: wizardProject(), wasm, goal: 'a sturdy enclosure', cfg: { provider: 'x', key: KEY }, styleBrief: 'clean and plain', maxRounds: 3, ...o }).promise;

test('loop: the designer is told mechanism, why, fix and the typed-ops proposal; the critic gets a bounded digest; no key, no geometry; the network is never touched', async () => {
  const realFetch = globalThis.fetch; let fetched = 0; globalThis.fetch = async () => { fetched++; throw new Error('no network in tests'); };
  try {
    const entries = [entry(JC, loopFlags())], model = stubModel([JSON.stringify({ explanation: 'sleeve', ops: [{ op: 'set_param', name: 'wall', expr: '2.4' }] }), JSON.stringify({ explanation: 'done', ops: [] })]);
    const r = await loop({ callModel: model, ext: stubExt(entries), riskEntries: entries });
    assert.equal(fetched, 0); const des = model.calls.filter((c) => !c.crit), cri = model.calls.filter((c) => c.crit);
    assert.ok(des.length >= 1 && cri.length >= 1, 'designer and critic both ran');
    const d1 = des[0].content;
    assert.match(d1, /RISK FLAG joint:J1:preload \(mechanism preload loss, high, confidence medium, FAILS THE SCORECARD\)/); assert.match(d1, /The bolt loses its clamp over the life\./); assert.match(d1, /Suggested fix: Add a metal sleeve\./); assert.match(d1, /Typed-ops proposal "Metal sleeve at J1": \[\{"op":"set_param","name":"wall","expr":"2\.4"\}\]/);
    assert.match(d1, /RISK FLAG fatigue:Shell[\s\S]*There is no typed-ops proposal for it\./); assert.match(d1, /1 data gap\(s\)/);
    if (des[1]) assert.match(des[1].content, /RISK FLAG joint:J1:preload/, 'the flags of the built design reach the next round');
    const c1 = cri[0].content; assert.match(c1, /"risk_register"/); const reg = JSON.parse(c1.slice(c1.indexOf('{'), c1.lastIndexOf('}') + 1)).risk_register;
    assert.equal(reg.flags[0].id, 'joint:J1:preload'); assert.ok(reg.flags.every((f) => !('proposal' in f)), 'the critic does not get ops'); assert.equal(reg.data_gap_total, 1);
    for (const c of model.calls) {
      assert.ok(!c.content.includes(KEY) && !c.system.includes(KEY), 'the key never reaches the prompt'); assert.ok(!/"positions"|"tris"|Float32Array|"fields"|"voxel"/.test(c.content.split('RISK FLAG')[0].length ? c.content.slice(c.content.indexOf('RISK FLAG')) : ''), 'no geometry in the risk text');
    }
    assert.ok(JSON.stringify(registerDigest(entries)).length < 4000, 'the digest is small');
    assert.ok(r.rounds.length >= 1);
  } finally { globalThis.fetch = realFetch; }
});

test('loop: the digest is bounded however many flags there are, and carries no geometry or secret', () => {
  const many = Array.from({ length: 80 }, (_, i) => flag({ id: `fatigue:B${i}`, body: `B${i}`, severity: 'medium', margin: 1 + i / 100, why: 'w'.repeat(390), fix: { text: 'f'.repeat(300), proposals: [{ id: 'p', label: 'L'.repeat(200), ops: [{ op: 'set_param', name: 'a', expr: '1'.repeat(900) }] }] } }));
  const d = registerDigest([entry(FAT, many)]); assert.equal(d.flags.length, 10); assert.equal(d.omitted, 70); assert.ok(JSON.stringify(d).length < 8500, `digest ${JSON.stringify(d).length} bytes`);
  assert.equal(d.flags[0].proposal.ops, null, 'an over-long ops list is not cut into broken JSON'); assert.ok(d.flags[0].why.length <= 200 && d.flags[0].fix.length <= 200);
  assert.ok(riskFindingLines(d).length <= 8); assert.deepEqual(riskFindingLines(null), []);
  const info = registerDigest([entry(FAT, [flag({ id: 'i', severity: 'info', margin: 99 })])]); assert.equal(info.flags.length, 0, 'info flags are not sent');
});

test('loop: a proposal from the designer is only ever applied through applyOps: locks and validation hold, the base project is untouched, and export is the only write', async () => {
  const P = wizardProject(), locked = clone(P); locked.params = locked.params.map((p, i) => (i === 0 ? { ...p, locked: true } : p));
  const lp = locked.params[0], entries = [entry(JC, [flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', severity: 'high', margin: 0.4, confidence: 'medium', fix: { text: 'Change it.', proposals: [{ id: 'p', label: 'Change a locked parameter', ops: [{ op: 'set_param', name: lp.name, expr: '99' }] }] } })])];
  const model = stubModel([JSON.stringify({ explanation: 'apply the proposal', ops: [{ op: 'set_param', name: lp.name, expr: '99' }] }), JSON.stringify({ explanation: 'nothing', ops: [] })]);
  const exported = []; const snap = JSON.stringify(locked);
  const r = await runDesignLoop({ project: locked, wasm, goal: 'x', cfg: {}, callModel: model, ext: stubExt(entries), riskEntries: entries, maxRounds: 2, onExport: (p) => exported.push(p) }).promise;
  assert.equal(JSON.stringify(locked), snap, 'the base project is never mutated'); const r1 = r.rounds[0]; assert.match(r1.opsError || '', /locked/, 'the lock refused the proposal in the ops layer'); assert.ok(r1.checks.some((c) => c.id === 'ops_valid' && !c.pass));
  assert.ok(r.rounds.every((x) => !x.ops.some((o) => o.name === lp.name) || x.opsError), 'a refused op never reached the design');
  if (exported.length) assert.equal(exported[0].params.find((p) => p.name === lp.name).expr, lp.expr, 'what is exported still has the locked value');
});

// ───────── test plan ─────────
const planDuty = (o = {}) => { const d = makeDuty('handheld-light'); Object.assign(d, o); return d; };
const sel = (d, flags = []) => Object.fromEntries(selectMethods(d, flags).map((m) => [m.id, m.selected]));
test('test plan selection rules: methods from the duty profile and the flags, thresholds stated, nothing selected without data', () => {
  assert.deepEqual(METHODS.map((m) => m.id), ['514.8', '516.8', '501.7', '502.7', '503.7', '507.6']);
  const none = sel(null, []); assert.ok(Object.values(none).every((v) => !v), 'no duty and no flags: nothing');
  assert.match(selectMethods(null, [])[0].because[0], /no duty profile and no flags/);
  const d = planDuty(); d.vibration = { ...d.vibration, hours: 5 }; d.shots = { ...d.shots, peak_g: 400, total: 1000 }; delete d.drop; d.temperature = { min_C: 10, max_C: 30, cycles_per_day: 0 }; d.humidity = 'dry';
  assert.deepEqual(sel(d), { '514.8': true, '516.8': true, '501.7': false, '502.7': false, '503.7': false, '507.6': false });
  d.vibration.hours = 0; d.shots.peak_g = 0; assert.deepEqual(sel(d), { '514.8': false, '516.8': false, '501.7': false, '502.7': false, '503.7': false, '507.6': false });
  d.temperature = { min_C: THRESHOLDS.COLD_C - 10, max_C: THRESHOLDS.HOT_C + 1, cycles_per_day: 1 }; const t = sel(d); assert.equal(t['501.7'], true); assert.equal(t['502.7'], true); assert.equal(t['503.7'], true, 'a span of 40 K or more once a day');
  d.temperature = { min_C: THRESHOLDS.COLD_C, max_C: THRESHOLDS.HOT_C, cycles_per_day: 1 }; assert.deepEqual([sel(d)['501.7'], sel(d)['502.7'], sel(d)['503.7']], [false, false, false], 'the thresholds are strict');
  d.humidity = 'wet'; assert.equal(sel(d)['507.6'], true); d.humidity = 'dry';
  assert.equal(sel(d, [flag({ mechanism: 'resonance', id: 'r' })])['514.8'], true); assert.equal(sel(d, [flag({ mechanism: 'shock', id: 's' })])['516.8'], true); assert.equal(sel(d, [flag({ mechanism: 'moisture', id: 'm' })])['507.6'], true);
  assert.equal(sel(d, [flag({ mechanism: 'thermal_cycling', id: 't', severity: 'low' })])['503.7'], true); assert.equal(sel(d, [flag({ mechanism: 'thermal_cycling', id: 't', severity: 'info' })])['503.7'], false); assert.equal(sel(d, [flag({ mechanism: 'creep', id: 'c' })])['501.7'], true);
  const drop = planDuty(); drop.vibration = { ...drop.vibration, hours: 0 }; drop.shots = { ...drop.shots, peak_g: 0 }; assert.equal(sel(drop)['516.8'], true, 'a drop alone selects shock');
});

test('test plan: markdown content, suggestions for a qualified lab, placeholders labelled, torque audit from the shots and the joint data, acceptance tied to each flag', () => {
  assert.deepEqual(auditSchedule(0), []); assert.deepEqual(auditSchedule(10000), [0, 100, 500, 1000, 2500, 5000, 10000]); assert.deepEqual(auditSchedule(3), [0, 1, 2, 3], 'tiny totals do not duplicate'); assert.deepEqual(auditSchedule(182500), [0, 1800, 9100, 18000, 46000, 91000, 182500]);
  const P = applyOps(demoProject(), [{ op: 'set_joint', joint: { id: 'J1', name: 'Clamp bolt', where: [0, 0, 0], axis: '+z', bolt: { size: 'M3', grade: '8.8', length_mm: 16 }, tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.9, nut_factor: 0.2 }, mu_clamp: 0.2, thread_locker: false, clamps: [{ body: 'Shell', thickness_mm: 6 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }], insert: 'none' } }], { actor: 'user' }).project;
  const fl = [flag({ id: 'joint:J1:preload', mechanism: 'preload_loss', severity: 'high', margin: 0.5, metric: 'installed_preload_min_N', value: 500, limit: 1000, confidence: 'medium', where: [0, 0, 0] }), flag({ id: 'shock:accel:recoil:Battery', mechanism: 'shock', severity: 'medium', margin: 2, metric: 'part_acceleration_margin', value: 10, limit: 20 }), flag({ id: 'resonance:mode1', mechanism: 'resonance', severity: 'info', margin: 99 }), gap({ id: 'gap:rating', why: 'Part ratings are missing.' })];
  const { md, json } = buildTestPlan({ project: P, entries: [entry(JC, fl.slice(0, 1)), entry(SHK, fl.slice(1, 3)), entry(MOD, fl.slice(3))] });
  assert.match(md, /^# Test plan \(suggestions for a qualified lab\)/); assert.match(md, /suggestions to discuss with a qualified test laboratory/); assert.match(md, /not a certification/); assert.match(md, /not a pass or a fail/); assert.match(md, /placeholder/);
  for (const id of METHODS.map((m) => m.id)) assert.ok(md.includes(`MIL-STD-810H method ${id}`), id);
  assert.match(md, /## How the methods were selected/); assert.match(md, /Total shots from the duty profile: \*\*\d+\*\* \[placeholder duty\]/); assert.match(md, /Clamp bolt \(J1\)/); assert.match(md, /NO CRITERION YET/, 'a joint whose required clamp (1000 N) is above the installed minimum (500 N) gets no percentage'); assert.ok(!/at least 200 %/.test(md), 'never a criterion above 100 % of the installed value');
  assert.match(md, /flag joint:J1:preload/); assert.match(md, /joint:J1:preload \| /); assert.match(md, /shock:accel:recoil:Battery/); assert.ok(!md.includes('resonance:mode1 |'), 'info flags are not given criteria'); assert.match(md, /gap:rating[^\n]*DATA GAP/);
  assert.ok(!/MIL-STD-810H[^\n]*\b\d+(\.\d+)? ?(g rms|grms|dB)\b/i.test(md), 'no standard levels are quoted'); assert.match(md, /not reproduced/);
  assert.equal(json.methods.length, 6); assert.deepEqual(json.rounds_fired.audit_at, auditSchedule(P.analysis.conditions.duty.shots.total)); assert.equal(json.placeholder_duty, true); assert.ok(json.acceptance.some((a) => a.flag === 'joint:J1:preload'));
  const empty = buildTestPlan({ project: emptyProject(), entries: [] }).md; assert.match(empty, /no shot count in the duty profile/); assert.match(empty, /nothing to tie criteria to/); assert.match(empty, /no duty profile and no flags/);
  const own = demoProject(); own.analysis.conditions.duty.placeholder = false; assert.ok(!/\[placeholder duty\]/.test(buildTestPlan({ project: own, entries: [] }).md), 'the label is only for placeholder duty');
});

// ───────── review fixes ─────────
test('csv: formula injection is defused, numbers stay numbers, the parse undoes it exactly', () => {
  for (const t of ['=1+1', '+x', '-x', '@SUM(A1)', '\tx', "'=x", "''-x"]) { const c = csvCell(t); assert.ok(c.startsWith("'") || c.startsWith('"\'') , t); assert.deepEqual(parseCsv(c + '\r\n'), [[t]], `round trip of ${JSON.stringify(t)}`); }
  assert.equal(csvCell('-0.5'), '-0.5'); assert.equal(csvCell('1e-7'), '1e-7'); assert.equal(csvCell('0.827'), '0.827'); assert.equal(csvCell("it's"), "it's");
  const e = entry(JC, [flag({ id: 'joint:J1:creep', mechanism: 'creep', body: '@SUM(A1)', why: '+x', margin: -0.25, fix: { text: '=cmd', proposals: [] } })]), reg = buildRegister([e]), ctx = registerContext(emptyProject(), [e]);
  const rows = registerToCsv(reg, ctx).split('\r\n'); const row = rows.find((r) => r.includes('creep'));
  assert.ok(row.includes(",'=cmd,") && row.includes(",'@SUM(A1),") && row.includes(",'+x,") && row.includes(',-0.25,'), row);
  assert.deepEqual(parseCsv(registerToCsv(reg, ctx)).slice(1), registerTable(reg, ctx).rows);
});
test('markdown: raw HTML, code, emphasis, links and headings in user text are escaped', () => {
  const e = entry(FAT, [flag({ id: 'fatigue:x', body: '<img src=x onerror=alert(1)>', why: '<script>x</script> `c` *b* [l](u) & _x_ a_b' })]);
  const md = registerToMarkdown(buildRegister([e]), registerContext(emptyProject(), [e]), { project: '# x' });
  assert.ok(!md.includes('<img') && !md.includes('<script'), 'no raw html'); assert.match(md, /&lt;img src=x onerror=alert\(1\)&gt;/); assert.ok(md.includes('\\`c\\`') && md.includes('\\*b\\*') && md.includes('\\[l\\]') && md.includes('a_b'));
  assert.match(md.split('\n')[0], /^# Risk register: \\# x$/);
  const tp = buildTestPlan({ project: { ...emptyProject(), name: '<b>n</b>' }, entries: [e] }).md; assert.ok(!tp.includes('<b>'));
});
test('rank: deterministic, a NaN or missing margin sorts last, ids compare by code unit', () => {
  const fs = ['z', 'a', 'm', 'B'].map((id, i) => flag({ id, severity: 'medium', margin: [1.5, 0.3, 0.3, 0.3][i] }));
  const r = buildRegister([entry(FAT, [...fs, { ...flag({ id: 'n', severity: 'medium' }), margin: NaN }, { ...flag({ id: 'q', severity: 'medium' }), margin: null }])]);
  assert.deepEqual(r.items.map((x) => x.flag.id), ['B', 'a', 'm', 'z', 'n', 'q']);
});
test('history: a cut revision never calls a still-raised flag resolved nor an earlier cut flag new; trimmed logs say unknown', () => {
  const many = (demote) => Array.from({ length: 170 }, (_, i) => flag({ id: `f${i}`, severity: i === 5 && demote ? 'info' : i < 165 ? 'high' : 'info', body: 'S' }));
  let L = recordRevision(null, { hash: '0'.repeat(14), analysis: { key: FAT, validity: 'estimate' }, flags: many(false) });
  assert.equal(L.revisions[0].cut, true);
  L = recordRevision(L, { hash: '1'.repeat(14), analysis: { key: FAT, validity: 'estimate' }, flags: many(true) });
  const h = historyOf(L), st = (id) => h.items.find((i) => i.id === id).status;
  assert.notEqual(st('f5'), 'resolved'); assert.equal(st('f5'), 'unknown'); assert.equal(st('f160'), 'unknown', 'cut from revision 1, so it cannot be called new'); assert.ok(!h.items.some((i) => i.status === 'resolved'));
  assert.match(statusText(h.items.find((i) => i.id === 'f5')), /not recorded/);
  // size trimming: the first run left in a trimmed log is not "new"
  let T = emptyRiskLog(); for (let i = 0; i < MAX_REVISIONS + 2; i++) T = recordRevision(T, { hash: String(i).padStart(14, '0'), analysis: { key: FAT, validity: 'estimate' }, flags: [flag({ id: 'fatigue:A' })] });
  assert.equal(T.trimmed, true); validateRiskLog(T);
  let U = recordRevision(T, { hash: 'a'.repeat(14), analysis: { key: MOD, validity: 'estimate' }, flags: [flag({ id: 'gap:x', mechanism: 'data_gap', severity: 'low', metric: 'data', value: null, limit: null, margin: null })] });
  assert.equal(historyOf(U).items.find((i) => i.id === 'gap:x').status, 'new', 'a second analysis later than the oldest kept run is genuinely new');
});
test('history: a flag with no valid where is never given a default; it is left out and the revision says so', () => {
  const ok = flag({ id: 'good' }), bad1 = { ...flag({ id: 'b1' }), where: undefined }, bad2 = { ...flag({ id: 'b2' }), where: [1, 'a', NaN] };
  const L = recordRevision(null, { hash: 'b'.repeat(14), analysis: { key: FAT, validity: 'estimate' }, flags: [ok, bad1, bad2] });
  assert.deepEqual(L.revisions[0].flags.map((f) => f.id), ['good']); assert.equal(L.revisions[0].cut, true); validateRiskLog(L);
});
test('test plan: criteria are chosen by metric; a short clamp gets no percentage, an end-of-life flag is labelled as such', () => {
  const J = (m, v, l) => flag({ id: 'joint:J1:' + m, mechanism: 'preload_loss', severity: 'high', metric: m, value: v, limit: l, margin: v / l });
  assert.match(jointCriterion([J('installed_preload_min_N', 200, 277)], 'J1'), /NO CRITERION YET.*277 N.*200 N/);
  assert.match(jointCriterion([J('preload_end_of_life_min_N', 100, 277)], 'J1'), /NO CRITERION YET.*end-of-life clamp \(100 N\).*277/);
  assert.match(jointCriterion([J('installed_preload_min_N', 500, 200)], 'J1'), /at least 40 % of the installed value, at most 100 %/);
  assert.match(jointCriterion([J('preload_end_of_life_min_N', 500, 200)], 'J1'), /clamp kept after the life test.*at least the required 200 N.*no installed-value percentage/);
  const both = [J('preload_end_of_life_min_N', 100, 277), J('installed_preload_min_N', 500, 200)];
  assert.match(jointCriterion(both, 'J1'), /40 % of the installed value/, 'the installed flag is preferred whatever the order');
  assert.match(jointCriterion([], 'J1'), /no preload flag/);
});
test('digest gating follows risk.gates', () => {
  for (const [sev, c, v] of [['high', 'low', 'estimate'], ['high', 'medium', 'estimate'], ['high', 'medium', 'experimental'], ['medium', 'high', 'estimate']]) {
    const e = { ...entry(FAT, [flag({ severity: sev, confidence: c, margin: 0.5 })]), validity: v };
    assert.equal(registerDigest([e]).flags[0].gates, gates(e.flags[0], v));
  }
});
