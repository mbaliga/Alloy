// A6e benchmark (docs/EXTENSIONS_SPEC.md 4A): the stored risk register of the generic reference enclosure. The A6 analyses run headless on it through the real runner and
// package Workers (CPU, draft quality); the test fails when a flag appears, disappears, or moves outside its stated tolerance. The tolerances are in
// analysis-validation/register-benchmark.mjs (written before the first run, never loosened); to change the stored register on purpose:
//   node analysis-validation/gen-register-benchmark.mjs --write      (never run by the tests or CI; the diff of the JSON is the review)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runReference, referenceProject, makeRig, compareRegister, snapshotOf, TOLERANCES, SCHEMA } from './analysis-validation/register-benchmark.mjs';
import { loadDeps } from './analysis-validation/register-benchmark-deps.mjs';
import { buildRegister, registerContext, registerToMarkdown } from './src/analysis/register.js';
import { buildTestPlan } from './src/analysis/testplan.js';
import { docHash, recordRevision, emptyRiskLog, historyOf, statusText } from '../packages/core/src/analysis/risk-history.js';
import { applyOps } from '../packages/core/src/model.js';

const stored = JSON.parse(fs.readFileSync('analysis-validation/benchmark/register-benchmark.json', 'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));
/** The stored register as register entries (what the run's flagEntries gives), for testing the comparison itself. */
const asEntries = (snap) => Object.entries(snap).map(([key, a]) => ({ key, validity: a.validity, flags: a.flags.map((f) => ({ ...f })) }));
const deps = await loadDeps();
after(() => deps.hosts.forEach((h) => h.stopAll()));

test('the stored register: schema, a generic reference, the tolerances equal the code (never loosened in the file), every flag has the stored fields', () => {
  assert.equal(stored.schema, SCHEMA); assert.match(stored.reference, /generic/); assert.match(stored.reference, /No rail-mount template exists/); assert.match(stored.reference, /estimate/);
  assert.deepEqual(stored.tolerances, TOLERANCES, 'the tolerances in the file are the ones written in the module');
  const keys = Object.keys(stored.analyses); assert.deepEqual(keys.sort(), ['xyz.mdhv.fatigue/fatigue', 'xyz.mdhv.joint-creep/joint-creep', 'xyz.mdhv.modal/modal', 'xyz.mdhv.shock/shock'], 'every A6 package with flags is in it');
  for (const a of Object.values(stored.analyses)) { assert.equal(a.validity, 'estimate'); for (const f of a.flags) { assert.ok(f.id && f.mechanism && f.severity && f.confidence, f.id); assert.ok(f.margin === null ? f.mechanism === 'data_gap' : Number.isFinite(f.margin)); } }
  const reg = buildRegister(asEntries(stored.analyses), null); assert.ok(reg.items.length > 50 && reg.gaps > 10 && reg.counts.high >= 3, 'a register with high flags and data gaps');
  assert.ok(stored.analyses['xyz.mdhv.shock/shock'].flags.some((f) => f.id === 'shock:accel:drop:battery' && f.severity === 'high'), 'the invented battery rating is exceeded in the drop');
});

test('the comparison: the stored register matches itself; a flag that appears, disappears, changes severity or leaves its tolerance fails', () => {
  const same = compareRegister(stored, asEntries(stored.analyses)); assert.equal(same.ok, true, same.problems.join('\n'));
  const mut = (fn) => { const snap = clone(stored.analyses); fn(snap); return compareRegister(stored, asEntries(snap)); };
  const SH = 'xyz.mdhv.shock/shock', JC = 'xyz.mdhv.joint-creep/joint-creep', FAT = 'xyz.mdhv.fatigue/fatigue';
  let r = mut((s) => { s[SH].flags = s[SH].flags.filter((f) => f.id !== 'shock:accel:drop:battery'); }); assert.equal(r.ok, false); assert.match(r.problems.join('\n'), /flag "shock:accel:drop:battery" DISAPPEARED/);
  r = mut((s) => { s[SH].flags.push({ ...s[SH].flags[0], id: 'shock:stress:recoil', margin: 0.5, severity: 'high' }); }); assert.match(r.problems.join('\n'), /"shock:stress:recoil" APPEARED/);
  r = mut((s) => { s[SH].flags.find((f) => f.id === 'shock:accel:drop:battery').margin *= 1.25; }); assert.match(r.problems.join('\n'), /margin 0\.8807 -> 1\.1/, 'a 25 % move is outside the 10 % tolerance');
  r = mut((s) => { s[SH].flags.find((f) => f.id === 'shock:accel:drop:battery').margin *= 1.05; }); assert.equal(r.ok, true, '5 % is inside 10 %');
  r = mut((s) => { s[JC].flags.find((f) => f.id === 'joint:CAP1:preload').margin *= 1.03; }); assert.equal(r.ok, false, 'the closed-form package has 2 %'); assert.match(r.problems.join('\n'), /joint:CAP1:preload" margin/);
  r = mut((s) => { s[JC].flags.find((f) => f.id === 'joint:CAP1:preload').margin *= 1.015; }); assert.equal(r.ok, true);
  r = mut((s) => { s[SH].flags.find((f) => f.id === 'shock:accel:drop:battery').severity = 'medium'; }); assert.match(r.problems.join('\n'), /severity high -> medium/);
  r = mut((s) => { s[SH].flags.find((f) => f.id === 'shock:accel:drop:battery').confidence = 'medium'; }); assert.match(r.problems.join('\n'), /confidence low -> medium/);
  r = mut((s) => { s[FAT].flags.find((f) => f.id === 'fatigue:Cap').margin = 999; }); assert.equal(r.ok, true, 'two capped margins are equal');
  r = mut((s) => { s[FAT].flags.find((f) => f.id === 'gap:wet:Cap').mechanism = 'fatigue'; }); assert.match(r.problems.join('\n'), /mechanism data_gap -> fatigue/);
  r = mut((s) => { delete s[FAT]; }); assert.match(r.problems.join('\n'), /no result in the run/);
  r = mut((s) => { s['x.y/z'] = { validity: 'estimate', flags: [] }; }); assert.match(r.problems.join('\n'), /does not know/);
  r = mut((s) => { s[SH].flags.push({ ...s[SH].flags[0] }); }); assert.equal(r.ok, false, 'a duplicated id is a different set'); assert.match(r.problems.join('\n'), /flags in the run|APPEARED/);
  r = mut((s) => { s[SH].flags[1] = { ...s[SH].flags[0] }; }); assert.equal(r.ok, false, 'a duplicate that replaces another flag fails');
  { const loose = { ...stored, tolerances: { ...stored.tolerances, margin: Object.fromEntries(Object.keys(stored.tolerances.margin).map((k) => [k, { rel: 9, abs: 9 }])) } }, snap = clone(stored.analyses); snap[SH].flags.find((f) => f.id === 'shock:accel:drop:battery').margin *= 1.25;
    assert.equal(compareRegister(loose, asEntries(snap)).ok, false, 'editing the tolerances in the JSON loosens nothing: the code constant decides'); }
  assert.deepEqual(snapshotOf(asEntries(stored.analyses)), stored.analyses, 'snapshot of the stored form is the stored form');
});

test('benchmark: the A6 analyses on the generic reference enclosure (real runner, Workers, CPU draft) give the stored register within the stated tolerances', async () => {
  const run = await runReference(deps);
  const c = compareRegister(stored, run.entries);
  assert.equal(c.ok, true, `the register drifted from analysis-validation/benchmark/register-benchmark.json:\n  ${c.problems.join('\n  ')}\nIf the change is intended, regenerate on purpose: node analysis-validation/gen-register-benchmark.mjs --write`);
  const reg = buildRegister(run.entries, null); assert.ok(reg.items.length === Object.values(stored.analyses).reduce((a, x) => a + x.flags.length, 0));
  console.log(`# register benchmark: ${reg.items.length} flags (${reg.counts.high} high, ${reg.counts.medium} medium, ${reg.counts.low} low, ${reg.counts.info} info, ${reg.gaps} data gaps) in ${run.seconds.toFixed(0)} s`);
}, { timeout: 900000 });

test('worked example on the demo board: Joint and creep on two revisions (a metal sleeve on the cap screws between them): the history says what improved or was resolved, and the test plan follows from the flags', async () => {
  const JCK = 'xyz.mdhv.joint-creep/joint-creep', P1 = referenceProject(deps), rig = await makeRig(deps, P1, ['joint-creep']);
  await rig.run(JCK); const e1 = await rig.entries(); let log = recordRevision(emptyRiskLog(), { hash: docHash(P1), t: 1, after: null, analysis: { key: JCK, validity: 'estimate' }, flags: e1[0].flags });
  // the fix the register offers: the "sleeve" proposal of the creep flag of each cap screw, applied through applyOps (one undo step each in the app)
  const ops = ['CAP1', 'CAP2'].flatMap((id) => e1[0].flags.find((f) => f.id === `joint:${id}:creep`).fix.proposals.find((p) => p.id === 'sleeve').ops);
  const P2 = applyOps(P1, ops, { actor: 'user' }).project; assert.notEqual(docHash(P2), docHash(P1));
  rig.setProject(P2); await rig.run(JCK); const e2 = await rig.entries();
  log = recordRevision(log, { hash: docHash(P2), t: 2, after: 'fix: Metal sleeve at CAP1, CAP2', analysis: { key: JCK, validity: 'estimate' }, flags: e2[0].flags });
  const h = historyOf(log), by = (id) => h.items.find((i) => i.id === id), reg = buildRegister(e2, log);
  assert.equal(log.revisions.length, 2); assert.ok(h.items.every((i) => ['new', 'open', 'worsened', 'improved', 'resolved'].includes(i.status)));
  const moved = h.items.filter((i) => i.status === 'improved' || i.status === 'resolved'); assert.ok(moved.length >= 2, 'the sleeve improves or resolves the creep flags of the cap screws: ' + moved.map((i) => i.id + ':' + i.status).join(' '));
  assert.ok(['improved', 'resolved'].includes(by('joint:CAP1:creep').status)); assert.ok(e2[0].flags.every((f) => f.confidence !== 'high'), 'no flag claims more than medium');
  const gapsBefore = e1[0].flags.filter((f) => f.mechanism === 'data_gap').length; assert.equal(reg.gaps, e2[0].flags.filter((f) => f.mechanism === 'data_gap').length); assert.ok(gapsBefore > 0);
  const plan = buildTestPlan({ project: P2, entries: e2, reg }); assert.match(plan.md, /method 516\.8/); assert.match(plan.md, /Cap screw 1 \(CAP1\)/);
  if (process.env.A6E_PRINT) {
    console.log('REVISIONS', log.revisions.map((r) => `${r.n}: ${r.hash} after=${r.after} flags=${r.flags.length}`).join(' | '));
    for (const i of h.items.filter((x) => /CAP1|CLAMP1/.test(x.id) && !/gap/.test(x.id))) console.log(`HIST ${i.id.padEnd(28)} ${i.slim.sev.padEnd(7)} ${statusText(i)}`);
    console.log('COUNTS', JSON.stringify(reg.counts), 'gaps', reg.gaps, 'status', JSON.stringify(reg.status));
    console.log('PLAN\n' + plan.md.split('\n').slice(0, 40).join('\n'));
  }
}, { timeout: 300000 });
