// T1 (no silent invalid solids) for the B-rep features the round 13-20 snapshot added, in the style of the CC-1 tests in test_modelling.mjs:
// force the kernel to give an invalid (or null, or throwing) result and assert the feature fails, every body it touched is rolled back, the
// message is plain, the project check fails loudly and nothing invalid is exported as fine.   node --test test_t1_snapshot.mjs
// Real replicad + Open CASCADE. Invalidity is forced on a wrapper of the kernel (the same object the session uses), never by editing a
// result or a tolerance: an unforced build of the same document is the control in every test.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from './src/occt/ops.js';
import { createSession } from './src/occt/session.js';
import { plainMsg, RAW } from './src/occt/plain.js';
import { emptyProject, applyOps } from './src/model.js';
import { readAssembly, orientOf, orientBox } from './src/assembly.js';
import { throughBox } from './templates/pcb-enclosure/generate.js';
import { syntheticCaseWithHookStep, KEEP_BOX_STEP } from './tools/synth-case.mjs';

const RAWKERNEL = /not type|is null|Standard_|BRep|StdFail|OCC|wasm/i;
let k, asset;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc);
  asset = readAssembly(await occtimportjs(), await syntheticCaseWithHookStep(R), 'synthetic case').asset;
});

/** A session on a wrapper of the kernel. `forceInvalid(shape)` makes the kernel's validity check say no for the shapes it picks; `hooks` replace kernel calls. */
function forced({ forceInvalid = () => false, hooks = {} } = {}) {
  const fk = { ...k, ...hooks, isValid: (s) => (forceInvalid(s) ? false : k.isValid(s)) };
  return { S: createSession(fk), fk };
}
const plainS = () => createSession(k);
const designed = ({ vents = false, ...o } = {}) => { const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asset)); const Q = applyOps(P, [{ op: 'design_enclosure', clearance: 0.5, wall: 1.6, ...o }]).project; if (!vents) Q.features = Q.features.filter((f) => f.type !== 'slot'); return Q; }; // the vents are cut after the enclosure, so its own shell is what the volumes below identify
const encOf = (P) => P.features.find((f) => f.type === 'enclosure');
const bad = (r) => Object.values(r.status).filter((s) => !s.ok);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);
const volOf = (r, n) => { const b = r.bodies.find((x) => x.name === n); return b ? b.volume : null; };
const keepBox = (P) => { const o = orientBox({ min: [KEEP_BOX_STEP[0], KEEP_BOX_STEP[2], KEEP_BOX_STEP[4]], max: [KEEP_BOX_STEP[1], KEEP_BOX_STEP[3], KEEP_BOX_STEP[5]] }, orientOf(P.assets.asm1)); return [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]]; };
/** The shapes of an unforced build whose volume is v, to be called invalid: the same document builds the same solid to well inside 1e-6 mm3. */
const byVolume = (v) => (s) => { try { return s && s.solids && s.solids.length > 0 && Math.abs(k.volume(s) - v) < 1e-6; } catch (_) { return false; } };

// ── the enclosure feature (shell, cap, cap pocket and seat, organic style): it was the one feature left out of guardValid
for (const style of ['monolith', 'bullet', 'cell', 'organic']) for (const which of style === 'monolith' || style === 'organic' ? ['Shell', 'Cap'] : ['Shell']) {
  test(`T1 enclosure ${style}: an invalid ${which} fails the feature, rolls back, reads plain, and the project check fails`, async () => {
    const P = designed({ style }), f = encOf(P), S0 = plainS();
    const ok = await S0.build(P);
    try {
      assert.equal(bad(ok).length, 0, 'control: the unforced document builds'); assert.ok(ok.bodies.every((b) => b.valid));
      assert.ok(ok.bodies.some((b) => b.name === 'Cap'));
    } finally { S0.dispose(ok.id); }
    const v = volOf(ok, which), { S } = forced({ forceInvalid: byVolume(v) });
    const r = await S.build(P);
    try {
      assert.equal(r.status[f.id].ok, false, 'the enclosure feature fails'); assert.equal(bad(r).length, 1);
      assert.match(r.status[f.id].error, new RegExp(`invalid solid in body "${which}"`)); assert.doesNotMatch(r.status[f.id].error, RAWKERNEL);
      assert.match(r.status[f.id].error, /thicker wall|style/, 'it says what to try');
      assert.equal(r.bodies.length, 0, 'neither the shell nor the cap is left behind: the feature is all or nothing'); assert.equal(r.refs.length, 0, 'no keep-out refs of the failed enclosure either');
      const c = S.check(r.id), fr = c.checks.find((x) => x.id === 'features');
      assert.equal(fr.pass, false); assert.match(fr.detail, /invalid solid/); assert.equal(c.passed, false); assert.equal(c.scorecard, null, 'no scorecard is shown for an enclosure that did not build');
      assert.equal(c.checks.find((x) => x.id === 'bodies').pass, false, 'and there is no solid body to call valid');
      assert.throws(() => S.stepBytes(r.id), /nothing to export/, 'nothing exports');
    } finally { S.dispose(r.id); }
  });
}

test('T1 enclosure: a raw kernel exception in the cap pocket or seat is plain text, the feature fails and rolls back', async () => {
  const P = designed();
  let n = 0;
  const { S } = forced({ hooks: { loft: (...a) => { if (++n === 1) throw new Error('BRep_API: command not done (StdFail_NotDone) in the cap seat'); return k.loft(...a); } } });
  const r = await S.build(P);
  try {
    assert.equal(r.status[encOf(P).id].ok, false); const e = r.status[encOf(P).id].error;
    assert.doesNotMatch(e, RAWKERNEL); assert.match(e, /could not be built/); assert.equal(r.bodies.length, 0);
    assert.equal(S.check(r.id).passed, false);
  } finally { S.dispose(r.id); }
});

test('T1 null result: a split that leaves no shape fails the feature plainly instead of crashing the build, and a null enclosure body is refused', async () => {
  const S2 = plainS();
  let Q = emptyProject(); Q.settings.kernel = 'occt';
  Q = applyOps(Q, [{ op: 'add_feature', feature: { type: 'box', name: 'a', body: 'A', size: [10, 10, 4] } }, { op: 'add_feature', feature: { type: 'split', body: 'A', axis: 'x', offset: '100', keep: 'above' } }], { actor: 'user' }).project;
  const r = await S2.build(Q);
  try {
    assert.equal(bad(r).length, 1, 'the split that leaves nothing fails'); assert.doesNotMatch(Object.values(r.status).find((s) => !s.ok).error, RAWKERNEL);
    assert.deepEqual(r.bodies.map((b) => b.name), ['A'], 'the body is as it was'); assert.equal(r.bodies[0].valid, true);
    assert.equal(S2.check(r.id).passed, false);
  } finally { S2.dispose(r.id); }
  // the enclosure's final cut returns null (the last cutMany of the build is the cap's)
  const P = designed(); let total = 0;
  const { S: Sc } = forced({ hooks: { cutMany: (a, t) => { total++; return k.cutMany(a, t); } } }); const rc = await Sc.build(P); Sc.dispose(rc.id);
  let n = 0; const { S } = forced({ hooks: { cutMany: (a, t) => { const out = k.cutMany(a, t); return ++n === total ? null : out; } } });
  const r3 = await S.build(P);
  try { assert.equal(bad(r3).length, 1); assert.doesNotMatch(r3.status[encOf(P).id].error, RAWKERNEL); assert.equal(r3.bodies.length, 0); assert.equal(S.check(r3.id).passed, false); } finally { S.dispose(r3.id); }
});

test('T1 enclosure: a built enclosure whose shell or cap goes invalid after the build fails the solid-body row and the scorecard row', async () => {
  const P = designed(), S0 = plainS(), r0 = await S0.build(P), rec0 = S0.builds.get(r0.id);
  const vs = { Shell: S0.k.volume(rec0.bodies.get('Shell')), Cap: S0.k.volume(rec0.bodies.get('Cap')) };
  S0.dispose(r0.id);
  for (const which of ['Shell', 'Cap']) {
    const { S } = forced({ forceInvalid: () => false }), r = await S.build(P), rec = S.builds.get(r.id);
    try {
      assert.equal(S.check(r.id).passed, true, 'control: the enclosure passes its whole check');
      const fk2 = S.k; const target = rec.bodies.get(which); const real = fk2.isValid;
      fk2.isValid = (s) => (s === target ? false : real(s)); // the kernel now says this body is invalid
      const c = S.check(r.id);
      assert.equal(c.checks.find((x) => x.id === 'bodies').pass, false); assert.match(c.checks.find((x) => x.id === 'bodies').detail, new RegExp(`invalid solid: ${which}`));
      assert.equal(c.scorecard.checks.find((x) => x.check === 'solid bodies are valid').pass, false); assert.equal(c.passed, false);
      fk2.isValid = real;
    } finally { S.dispose(r.id); }
  }
  assert.ok(vs.Shell > 0 && vs.Cap > 0);
});

// ── the rear cap's edge rounding: the radius steps down until the kernel accepts it, and an unroundable cap stays a valid flat plate
test('T1 cap: an invalid edge fillet steps the radius down; if none is accepted the plate stays flat and valid, never an invalid cap', async () => {
  const P = designed({ style: 'monolith' }), badSet = new WeakSet();
  for (const [name, limit, expectWarn] of [['first radius invalid', 0.7, /edge rounding does not fit this section, so it is 0\.6\d? mm|so it is 0\.60 mm/], ['every radius invalid', 0, /does not fit|^$/]]) {
    const { S } = forced({ forceInvalid: (s) => badSet.has(s), hooks: { edgeTreat: (sh, r, fl, w) => { const out = k.edgeTreat(sh, r, fl, w); if (r > limit) badSet.add(out); return out; } } });
    const r = await S.build(P);
    try {
      assert.equal(bad(r).length, 0, `${name}: the cap still builds`); assert.ok(r.bodies.every((b) => b.valid), `${name}: every body is valid`);
      if (limit > 0) assert.ok(r.warnings.some((w) => expectWarn.test(w)), `${name}: warns about the smaller rounding: ${JSON.stringify(r.warnings)}`);
      assert.ok(r.bodies.find((b) => b.name === 'Cap').volume > 0);
    } finally { S.dispose(r.id); }
  }
});

test('T1 edgeTreat: a failed fillet and chamfer is skipped with a plain warning, not the kernel\'s text', () => {
  const msgs = [], boom = { fillet() { throw new Error('Standard_ConstructionError: BRep_API: command not done'); }, chamfer() { throw new Error('StdFail_NotDone in BRepFilletAPI_MakeChamfer'); } };
  const out = k.edgeTreat(boom, 1, () => true, (m) => msgs.push(m));
  assert.equal(out, boom, 'the shape is returned untouched'); assert.equal(msgs.length, 1); assert.doesNotMatch(msgs[0], RAWKERNEL); assert.match(msgs[0], /skipped/);
});

// ── throughBox openings and keep_from
test('T1 throughBox: an opening runs out past the body on its side, other cut-outs are returned as they are', () => {
  const pcb = { components: [{ name: 'USB', opening: '+x' }, { name: 'LED' }] };
  const bound = [0, 50, 0, 20, -10, 10];
  assert.deepEqual(throughBox({ name: 'port: USB' }, pcb, bound, [18, 29, 1, 5, -4, 4]), [18, 51, 1, 5, -4, 4]);
  assert.deepEqual(throughBox({ name: 'port: LED' }, pcb, bound, [18, 29, 1, 5, -4, 4]), [18, 29, 1, 5, -4, 4]);
  assert.deepEqual(throughBox({ name: 'port: USB' }, pcb, null, [18, 29, 1, 5, -4, 4]), [18, 29, 1, 5, -4, 4]);
});

const withKeep = (P, box) => applyOps(P, [{ op: 'keep_from', part: 'CASE_TOP', box }]).project;
const frameBox = (P, b) => { const o = orientBox({ min: [b[0], b[2], b[4]], max: [b[1], b[3], b[5]] }, orientOf(P.assets.asm1)); return [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]]; };
const keepP = () => { const P0 = designed({ style: 'monolith' }); return { P0, P1: withKeep(P0, keepBox(P0)), P2: withKeep(P0, frameBox(P0, [10, 20, -3, 3, 3, 7])) }; };

test('T1 keep_from: an invalid merged shell fails the feature, the shell is as the enclosure built it, the check fails and only valid bodies export', async () => {
  const { P0, P1 } = keepP(), S0 = plainS();
  const plain = await S0.build(P0), kept = await S0.build(P1);
  const vPlain = volOf(plain, 'Shell'), vKept = volOf(kept, 'Shell');
  try { assert.ok(vKept > vPlain + 50, 'control: the kept region adds material'); assert.equal(bad(kept).length, 0); } finally { S0.dispose(plain.id); S0.dispose(kept.id); }
  const { S } = forced({ forceInvalid: byVolume(vKept) }), r = await S.build(P1), f = P1.features.find((x) => x.type === 'keep_from');
  try {
    assert.equal(r.status[f.id].ok, false); assert.match(r.status[f.id].error, /invalid solid in body "Shell"/); assert.doesNotMatch(r.status[f.id].error, RAWKERNEL);
    near(volOf(r, 'Shell'), vPlain, 1e-6, 'the shell is the enclosure alone, as before the feature'); assert.ok(r.bodies.every((b) => b.valid));
    const c = S.check(r.id); assert.equal(c.passed, false); assert.equal(c.checks.find((x) => x.id === 'features').pass, false);
    assert.equal(c.scorecard, null, 'no scorecard claims the failed build is fine');
    const bytes = await S.stepBytes(r.id); assert.ok(bytes.length > 100, 'what exports is the valid rolled-back shell');
  } finally { S.dispose(r.id); }
});

test('T1 keep_from: a kernel exception in the box intersection or the opening cut fails the feature plainly; it is no longer skipped as "disjoint"', async () => {
  const { P0, P1, P2 } = keepP(), S0 = plainS();
  const plain = await S0.build(P0); const vPlain = volOf(plain, 'Shell'); S0.dispose(plain.id);
  for (const [label, P] of [['keep box', P1], ['opening cut', P2]]) {
    // count the k.box calls of an unforced build, then make the one at the end of the keep phase throw kernel text
    let n = 0; const log = [];
    const { S: Sc } = forced({ hooks: { box: (...a) => { n++; log.push(a); return k.box(...a); } } });
    const rc = await Sc.build(P); Sc.dispose(rc.id); const total = n;
    // the keep phase is last: its box calls are the final ones (keep box per part, then the opening channels)
    const f = P.features.find((x) => x.type === 'keep_from');
    let hit = false;
    for (let target = total; target > total - 3 && !hit; target--) {
      let m = 0; const { S } = forced({ hooks: { box: (...a) => { if (++m === target) throw new Error('Standard_NullObject: BRep_API: command not done'); return k.box(...a); } } });
      const r = await S.build(P);
      try {
        if (r.status[f.id].ok) continue; // that call was not in the keep phase (or it only fed an optional skip)
        hit = true;
        assert.doesNotMatch(r.status[f.id].error, RAWKERNEL); assert.match(r.status[f.id].error, /could not be built/);
        near(volOf(r, 'Shell'), vPlain, 1e-6, `${label}: the shell is the enclosure alone`); assert.equal(S.check(r.id).passed, false);
      } finally { S.dispose(r.id); }
    }
    assert.ok(hit, `${label}: a kernel failure in the keep phase fails the feature`);
  }
});

test('T1 keep_from: when the enclosure it joins failed, it does not build a lone region and call it the shell', async () => {
  const { P0, P1 } = keepP(), S1 = plainS(), r0 = await S1.build(P0); S1.dispose(r0.id);
  const { S } = forced({ forceInvalid: byVolume(volOf(r0, 'Shell')) });
  const r = await S.build(P1), f = P1.features.find((x) => x.type === 'keep_from'), e = encOf(P1);
  try {
    assert.equal(r.status[e.id].ok, false); assert.equal(r.status[f.id].ok, false); assert.match(r.status[f.id].error, /enclosure it is kept into did not build/);
    assert.equal(r.bodies.length, 0, 'no body at all'); assert.equal(S.check(r.id).passed, false);
  } finally { S.dispose(r.id); }
});

// ── the organic style: its station loft goes through the same enclosure path; the mesh organic features (skin, ribbon, blend, warp) are not B-rep
test('T1 organic: the organic-style body builds valid, and the mesh organic features never reach the B-rep kernel as a solid', async () => {
  const S = plainS(), P = designed({ style: 'organic' }), r = await S.build(P);
  try { assert.equal(bad(r).length, 0); assert.ok(r.bodies.every((b) => b.valid)); assert.equal(S.check(r.id).checks.find((x) => x.id === 'bodies').pass, true); } finally { S.dispose(r.id); }
  let Q = emptyProject(); Q.settings.kernel = 'occt';
  Q = applyOps(Q, [{ op: 'design_organic', kind: 'tower' }], { actor: 'user' }).project;
  const r2 = await S.build(Q);
  try {
    assert.ok(r2.bodies.every((b) => b.valid), 'no invalid solid comes out of an organic feature on the B-rep kernel');
    for (const e of bad(r2)) assert.doesNotMatch(e.error, RAW, e.error);
    if (r2.bodies.length === 0) assert.equal(S.check(r2.id).passed, false, 'an empty result does not pass the check');
  } finally { S.dispose(r2.id); }
});

// ── the exact space report measures, it makes no solid; its messages are plain too
test('T1 plain text: kernel wording never reaches a warning (asset read, space report, texture cells, kept regions)', () => {
  assert.equal(plainMsg(new Error('Standard_NullObject: BRep_API')), 'the kernel could not do this operation on this shape');
  assert.equal(plainMsg(new Error('the box is empty')), 'the box is empty');
  assert.equal(plainMsg('RuntimeError: unreachable'), 'the kernel could not do this operation on this shape'); assert.ok(RAW.test('memory access out of bounds'));
});
