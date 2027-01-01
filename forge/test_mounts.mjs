// E8 (roadmap F6): mounts and templates as extensions. Headless: the four sample packages (DIN rail clip, wall mount ears, desk feet and
// the Workshop style pack) are installed into a real registry, run in the real Worker host (worker_threads stands in for browser Workers),
// expanded by the resolver and built by the B-rep kernel. The Done list: a template and a style pack install, change the loop's output
// measurably, and uninstall without breaking a saved project. Run with `npm test`, or alone with `node --test test_mounts.mjs`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { makeKernel, judge, CLAMSHELL_REQUIRED, SNAP_REQUIRED, SLIDE_REQUIRED } from './tools/benchmark/run.mjs';
import { syntheticBoards } from './tools/benchmark/boards.mjs';
import { applyOps, migrate, emptyProject, projectForAI, typeDef, defaultFeature } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { buildPackage } from '../packages/core/src/ext/loader.js';
import { enclosureFrame, templateList, stylePackList, templatesPrompt, planTemplates, findTemplate } from '../packages/core/src/ext/templates.js';
import { localPlan } from './src/local-prompt.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { runDesignLoop } from './src/design-loop.js';
import { packDir } from './tools/pack-ext.mjs';

const DIN = 'xyz.mdhv.din-rail', WALL = 'xyz.mdhv.wall-mount', DESK = 'xyz.mdhv.desk-stand', STYLE = 'xyz.mdhv.style-workshop';
const PKGS = { [DIN]: 'din-rail', [WALL]: 'wall-mount', [DESK]: 'desk-stand', [STYLE]: 'style-workshop' };
const ARCHS = ['sleeve', 'clamshell', 'snap', 'slide'];
const LAST = 'solid bodies are valid';
const ARCH_ROWS = { sleeve: [], clamshell: CLAMSHELL_REQUIRED, snap: SNAP_REQUIRED, slide: SLIDE_REQUIRED };
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };

let client, reg, host, res, boards;
const install = async (id) => (await reg.install(await packDir(`examples/ext/${PKGS[id]}`))).pkg;
before(async () => {
  ({ client } = await makeKernel());
  reg = new ExtRegistry({ store: memoryStore() });
  const kv = new Map();
  host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get: (k) => kv.get(k), set: (k, v) => kv.set(k, v) } }) });
  res = createResolver({ registry: reg, host });
  boards = syntheticBoards();
});
after(() => host && host.stopAll());

const designed = (arch, i = 0) => applyOps(boards[i].build(), [{ op: 'design_enclosure', asset: 'a1', architecture: arch }], { actor: 'user' }).project;
/** The same path as the design loop's build and check steps: prepare (expand package features), build, scorecard, package rows. */
async function run(P) {
  const prep = await res.prepare(P);
  const b = await client.build(prep.project); res.mergeStatus(b, prep, P);
  try {
    const sc = res.mergeChecks(await b.check({}), await res.checkRows(P, { build: b }));
    const shell = b.bodies.find((x) => x.name === 'Shell');
    return { prep, sc, status: b.status, shell: shell && { volume: shell.volume, bbox: shell.bbox, solids: shell.solids, valid: shell.valid, color: shell.color }, bodies: b.bodies.map((x) => x.name) };
  } finally { b.dispose(); }
}
const rowsOf = (sc, ext) => sc.checks.filter((c) => c.ext === ext);
const failing = (sc) => sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`);

// ─────────────────────────── install and validation

test('install: the four sample packages install, register their template or style pack, and the tiers are what their permissions say', async () => {
  for (const id of Object.keys(PKGS)) await install(id);
  assert.deepEqual(templateList().map((t) => `${t.ext}/${t.id}`).sort(), [`${DESK}/desk-stand`, `${DIN}/din-rail`, `${WALL}/wall-mount`]);
  assert.deepEqual(stylePackList().map((p) => `${p.ext}/${p.id}`), [`${STYLE}/workshop`]);
  for (const id of [DIN, WALL, DESK]) { assert.ok(typeDef(`${id}/${reg.get(id).manifest.contributes.featureTypes[0].id}`).frame === 'enclosure'); assert.equal(reg.get(id).tier, 'plugin', 'doc.ops and checks: no network, no geometry access'); assert.deepEqual(reg.get(id).manifest.permissions, ['doc.ops', 'checks']); }
  assert.equal(reg.get(STYLE).tier, 'plugin'); assert.deepEqual(reg.get(STYLE).manifest.permissions, [], 'a style pack is data only: no permission');
  assert.equal(findTemplate('din-rail').quality, 'typical');
  assert.match(findTemplate('din-rail').source, /EN 60715/);
});

test('install: a bad template or style pack refuses the whole install, with the field that is wrong', async () => {
  const base = JSON.parse((await import('node:fs')).readFileSync('examples/ext/din-rail/alloy-extension.json', 'utf8'));
  const tryWith = async (patch, re) => {
    const m = JSON.parse(JSON.stringify(base)); m.id = 'xyz.t.bad-mount'; delete m.integrity; patch(m);
    await assert.rejects(async () => reg.install(await buildPackage(m, { 'main.js': '' })), re);
    assert.equal(reg.get('xyz.t.bad-mount'), null);
  };
  await tryWith((m) => { m.contributes.templates[0].kind = 'bracket'; }, /kind must be "mount"|kind: must be one of mount/);
  await tryWith((m) => { delete m.contributes.featureTypes[0].frame; }, /must declare "frame": "enclosure"/);
  await tryWith((m) => { m.contributes.templates[0].featureType = 'nope'; }, /not declared in contributes.featureTypes/);
  await tryWith((m) => { m.contributes.templates[0].checks = ['nope']; }, /check "nope" is not declared/);
  await tryWith((m) => { m.contributes.templates[0].source = 'see https://example.com/rail'; }, /no link/);
  await tryWith((m) => { m.contributes.templates[0].options[0].set = { latch: 'glue' }; }, /not one of auto, snap, slide/);
  await tryWith((m) => { m.contributes.templates[0].architectures = ['tent']; }, /architectures/);
  await tryWith((m) => { m.contributes.templates[0].quality = 'guess'; }, /quality/);
  const sp = JSON.parse((await import('node:fs')).readFileSync('examples/ext/style-workshop/alloy-extension.json', 'utf8'));
  const tryPack = async (patch, re) => {
    const m = JSON.parse(JSON.stringify(sp)); m.id = 'xyz.t.bad-pack'; delete m.integrity; patch(m.contributes.stylePacks[0]);
    await assert.rejects(async () => reg.install(await buildPackage(m, { 'main.js': '' })), re);
  };
  await tryPack((p) => { p.set.textureDepth = 5; }, /textureDepth must be a number from 0.2 to 1.2/);
  await tryPack((p) => { p.set.wall = 0.4; }, /not a style field/);
  await tryPack((p) => { p.radiusScale = 9; }, /radiusScale/);
  await tryPack((p) => { p.words = ['Workshop!']; }, /lower-case|does not match/);
});

// ─────────────────────────── the frame a mount is placed in

test('frame: the outer box from the document alone matches the built Shell on all four architectures', async () => {
  for (const arch of ARCHS) {
    const P = designed(arch), F = enclosureFrame(P), r = await run(P);
    for (const k of [0, 2]) { assert.ok(Math.abs(F.outer.min[k] - r.shell.bbox.min[k]) < 0.05, `${arch} min ${k}`); assert.ok(Math.abs(F.outer.max[k] - r.shell.bbox.max[k]) < 0.05, `${arch} max ${k}`); }
    assert.ok(Math.abs(F.bottom.y - r.shell.bbox.min[1]) < 0.05, `${arch}: the bottom face`);
    assert.equal(F.architecture, arch); assert.equal(F.body, 'Shell');
    assert.ok(F.open.some((o) => o.kind === 'port'), `${arch}: the connector openings are in the frame`);
    if (arch === 'clamshell') assert.ok(F.open.some((o) => o.kind === 'screw'), 'the clamshell case screws keep their screwdriver room');
    assert.ok(F.baseTop <= r.shell.bbox.max[1] + 0.05);
    assert.equal(r.sc.passed, true, failing(r.sc).join('; '));
  }
  assert.equal(enclosureFrame(emptyProject()), null);
});

// ─────────────────────────── each mount on each architecture: builds valid, its rows pass, and the output changes

for (const [ext, tpl] of [[DIN, 'din-rail'], [WALL, 'wall-mount'], [DESK, 'desk-stand']]) {
  test(`${tpl}: on every architecture it fuses to the base as one valid solid, its rows pass and "${LAST}" stays last; the output changes measurably`, async () => {
    for (const arch of ARCHS) {
      const P0 = designed(arch), r0 = await run(P0);
      const r = applyOps(P0, [{ op: 'apply_template', template: tpl }]);
      const P = r.project, m = P.features.find((f) => f.template === `${ext}/${tpl}`);
      assert.ok(m && m.type.startsWith(ext + '/') && m.body === 'Shell' && m.op === 'add', `${arch}: one mount feature on the base`);
      assert.ok(P.extensions.some((e) => e.id === ext && e.enabled !== false && e.checks.length), 'the project records the package it needs');
      const a = await run(P);
      assert.deepEqual(a.prep.warnings, [], arch);
      assert.equal(a.status[m.id].ok, true, `${arch}: ${JSON.stringify(a.status[m.id])}`);
      assert.equal(a.shell.valid, true); assert.equal(a.shell.solids, 1, `${arch}: one solid`);
      assert.equal(a.sc.checks[a.sc.checks.length - 1].label, LAST, `${arch}: the last row`);
      const rows = rowsOf(a.sc, ext);
      assert.equal(rows.length, findTemplate(tpl).checks.length, arch);
      assert.ok(rows.every((c) => c.pass && c.validity === 'estimate' && c.severity === 'hard'), `${arch}: ${failing(a.sc).join('; ')}`);
      assert.equal(a.sc.passed, true, `${arch}: ${failing(a.sc).join('; ')}`);
      // the benchmark's own judge, with the architecture's required rows, still passes with the mount on
      assert.deepEqual(judge({ ...boards[0], expect: { ...boards[0].expect, requiredChecks: [...(boards[0].expect.requiredChecks || []), ...ARCH_ROWS[arch]] } }, a.sc), [], arch);
      // measurably: more material, a bigger outer box, more features, more scorecard rows
      assert.ok(a.shell.volume > r0.shell.volume + 50, `${arch}: volume ${r0.shell.volume} -> ${a.shell.volume}`);
      const grew = [0, 1, 2].some((k) => a.shell.bbox.min[k] < r0.shell.bbox.min[k] - 1 || a.shell.bbox.max[k] > r0.shell.bbox.max[k] + 1);
      assert.ok(grew, `${arch}: the outer box grew`);
      assert.equal(P.features.length, P0.features.length + 1);
      assert.equal(a.sc.checks.length, r0.sc.checks.length + rows.length);
      assert.equal(rowsOf(r0.sc, ext).length, 0);
    }
  });
}

test('din-rail: the clip spans the rail across the long side, hooks 35.6 mm apart, the latch strain against the material, windows over the bottom vents', async () => {
  const P = applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'din-rail' }]).project, a = await run(P);
  const [fit, latch, fused] = rowsOf(a.sc, DIN);
  assert.match(fit.detail, /35\.6 mm between the hooks for a 35 mm rail/); assert.match(fit.detail, /EN 60715 typical/);
  assert.match(latch.detail, /strain on a 20 mm arm \(PLA allows 1\.5%\)/);
  assert.match(fused.detail, /one solid with the Shell; [1-9]\d* window\(s\) over bottom openings/);
  // the slide-on variant: two fixed hooks, nothing to flex
  const S2 = applyOps(P, [{ op: 'apply_template', template: 'din-rail', set: { latch: 'slide' } }]).project;
  assert.equal(S2.features.filter((f) => f.template).length, 1, 'applying again changes the mount there, it does not add a second');
  const b = await run(S2); assert.equal(b.sc.passed, true, failing(b.sc).join('; '));
  assert.match(rowsOf(b.sc, DIN)[1].detail, /slide-on, no latch to flex/);
});

test('wall-mount: keyholes hang on screw heads, the ears dodge the side ports, and a tall ear never crosses a clamshell\'s parting face', async () => {
  const K = applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'wall-mount', set: { hole: 'keyhole', screw: 'M3' } }]).project;
  const k = await run(K); assert.equal(k.sc.passed, true, failing(k.sc).join('; '));
  assert.match(rowsOf(k.sc, WALL)[0].detail, /M3 keyholes: 6\.2 mm entry passes the 5\.6 mm head, 3\.4 mm slot holds it/);
  assert.match(rowsOf(k.sc, WALL)[1].detail, /4 ears \(\d with a strip of extra wall above\)/);
  // break found while building: a keyhole ear taller than the base half reached into the lid's wall ("lip clearance between the halves"
  // failed). Its root in the wall now stops under the parting face. On this board the +z side has no room for M5 keyholes (three ports):
  // the fused row says so, and nothing else fails.
  const T = applyOps(designed('clamshell'), [{ op: 'apply_template', template: 'wall-mount', set: { hole: 'keyhole', screw: 'M5' } }]).project;
  const t = await run(T), F = enclosureFrame(T);
  assert.ok(F.bottom.y + 5.9 > F.baseTop, 'this ear is taller than the base half');
  assert.equal(t.sc.checks.find((c) => c.label === 'lip clearance between the halves').pass, true, failing(t.sc).join('; '));
  assert.deepEqual(t.sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => c.id), [`${WALL}:wall-fused`]);
  assert.match(rowsOf(t.sc, WALL)[1].detail, /no room for 2 ear\(s\) on the \+z side/);
  assert.ok(t.shell.bbox.min[2] < F.outer.min[2] - 9, 'the -z ears are built');
});

test('desk-stand: tilt raises the rear feet; on a clamshell the feet keep clear of the case screws\' counterbores', async () => {
  const P = applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'desk-stand', set: { stand: 'tilt', tilt: 20 } }]).project;
  const a = await run(P); assert.equal(a.sc.passed, true, failing(a.sc).join('; '));
  assert.match(rowsOf(a.sc, DESK)[0].detail, /tilted 20°/);
  const level = await run(applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'desk-stand' }]).project);
  assert.ok(a.shell.bbox.min[1] < level.shell.bbox.min[1] - 5, 'the tilted stand reaches lower at the rear');
  // break found while building: feet at the corners sat under the clamshell's screw heads ("screw engagement: the counterbore is blocked")
  const C = applyOps(designed('clamshell'), [{ op: 'apply_template', template: 'desk-stand' }]).project, c = await run(C);
  assert.equal(c.sc.checks.find((x) => x.label === 'screw engagement').pass, true, failing(c.sc).join('; '));
  assert.doesNotMatch(rowsOf(c.sc, DESK)[1].detail, /case screw/, 'screw access is not an air vent');
});

// ─────────────────────────── break: each check fails when it should

test('break: each mount check fails on a design that breaks it, and says why', async () => {
  const rows = async (P, b = null) => res.checkRows(P, { build: b });
  const with1 = (tpl, set, arch = 'sleeve') => applyOps(designed(arch), [{ op: 'apply_template', template: tpl, set }]).project;
  const row = (rs, id) => rs.find((r) => r.id === id);
  let rs = await rows(with1('din-rail', { clearance: 1.5 })); assert.equal(row(rs, `${DIN}:din-fit`).pass, false); assert.match(row(rs, `${DIN}:din-fit`).detail, /rattle/);
  rs = await rows(with1('din-rail', { lip: 4 })); assert.match(row(rs, `${DIN}:din-fit`).detail, /runs into the rail's hat/);
  rs = await rows(with1('din-rail', { latchLength: 8 })); assert.equal(row(rs, `${DIN}:din-latch`).pass, false); assert.match(row(rs, `${DIN}:din-latch`).detail, /more than 1\.5% for PLA: make it longer/);
  rs = await rows(with1('wall-mount', { earLength: 6 })); assert.equal(row(rs, `${WALL}:wall-screw`).pass, false); assert.match(row(rs, `${WALL}:wall-screw`).detail, /shorter than the 8 mm M4 head/);
  rs = await rows(with1('wall-mount', { hole: 'keyhole', screw: 'M5' })); assert.equal(row(rs, `${WALL}:wall-fused`).pass, false); assert.match(row(rs, `${WALL}:wall-fused`).detail, /no room for 2 ear\(s\) on the \+z side: every place along it is in front of an opening/);
  rs = await rows(with1('desk-stand', { stand: 'tilt', tilt: 45 })); assert.equal(row(rs, `${DESK}:desk-stable`).pass, false); assert.match(row(rs, `${DESK}:desk-stable`).detail, /can tip forward/);
  rs = await rows(with1('desk-stand', { height: 1 })); assert.equal(row(rs, `${DESK}:desk-vents`).pass, false); assert.match(row(rs, `${DESK}:desk-vents`).detail, /only 1 mm of air/);
  // fused: judged from the built body (one solid, and the mount is in it)
  const P = with1('din-rail', {}), F = enclosureFrame(P);
  const fake = (solids, minY) => ({ bodies: [{ name: 'Shell', solids, bbox: { min: [F.outer.min[0], minY, F.outer.min[2]], max: F.outer.max } }], refs: [] });
  assert.match(row(await rows(P, fake(2, -20)), `${DIN}:din-fused`).detail, /2 separate solids/);
  assert.match(row(await rows(P, fake(1, F.bottom.y)), `${DIN}:din-fused`).detail, /the clip is not in the built Shell/);
  assert.match(row(await rows(P, null), `${DIN}:din-fused`).detail, /was not built/);
  // a package check never runs on a design without that package recorded
  assert.deepEqual(await rows(designed('sleeve')), []);
});

test('break (sweep of the nine boards): on a small clamshell whose screws and vents fill the bottom, the rows say what to change, and that change passes', async () => {
  // found by sweeping every synthetic board: on S02 (40 x 24 sensor board) the case screws, driven from below, sit where the snap latch
  // and the corner feet go. The clip gets a hole through it for each screw; the latch is never cut (it would come off its root), so a
  // latch in a screw's way fails "fused and clear" and names the fix. The feet move inward until clear, and say so when nothing is.
  // CC-9a: the default latch (auto) now picks slide-on there by itself (see the next tests); a snap latch the person asked for is kept,
  // and still fails "fused and clear" with the fix named.
  const P = designed('clamshell', 1);
  const snap = await run(applyOps(P, [{ op: 'apply_template', template: 'din-rail', set: { latch: 'snap' } }]).project);
  assert.equal(snap.shell.solids, 1);
  // the latch root sits where the screw's hole through the clip would go: the plate is left whole there, so the latch stays joined (CC-9a)
  assert.match(rowsOf(snap.sc, DIN)[2].detail, /latch root in front of case screw H2 \(the clip is left whole over it, so the latch stays joined; no side or end of the clip keeps the latch clear of it: use latch slide or auto/);
  assert.equal(rowsOf(snap.sc, DIN)[2].pass, false);
  const slide = await run(applyOps(P, [{ op: 'apply_template', template: 'din-rail', set: { latch: 'slide' } }]).project);
  assert.equal(slide.sc.passed, true, failing(slide.sc).join('; '));
  assert.equal(slide.sc.checks.find((c) => c.label === 'screw engagement').pass, true, 'the counterbores stay open');
  // CC-9b: the default foot size is now auto (see below), so the 8 mm foot this sweep found is asked for explicitly here
  const big = await res.checkRows(applyOps(P, [{ op: 'apply_template', template: 'desk-stand', set: { diameter: 8 } }]).project, { build: null });
  assert.match(big.find((r) => r.id === `${DESK}:desk-stable`).detail, /no room for an 8 mm foot there; try a smaller diameter/);
  const small = await run(applyOps(P, [{ op: 'apply_template', template: 'desk-stand', set: { diameter: 5 } }]).project);
  assert.equal(small.sc.passed, true, failing(small.sc).join('; '));
});

// ─────────────────────────── CC-9a: the latch picks itself, and the clip never leaves a loose piece

const judged = (i, arch, sc) => judge({ ...boards[i], expect: { ...boards[i].expect, requiredChecks: [...(boards[i].expect.requiredChecks || []), ...ARCH_ROWS[arch]] } }, sc);

test('din-rail latch auto (the default): a snap latch where one is clear; slide-on, said and why, where a case screw blocks every snap position', async () => {
  const S = applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'din-rail' }]).project;
  assert.equal(S.features.find((f) => f.template).latch, 'auto', 'the default is auto');
  const s = await run(S);
  assert.equal(s.sc.passed, true, failing(s.sc).join('; '));
  assert.match(rowsOf(s.sc, DIN)[1].detail, /strain on a 20 mm arm \(PLA allows 1\.5%\); latch auto chose a snap latch \(clear of every opening\)/);
  for (const [i, screw] of [[1, 'H2'], [5, 'H4']]) { // S02 and S06, the two CC-8 recorded
    const P = applyOps(designed('clamshell', i), [{ op: 'apply_template', template: 'din-rail' }]).project;
    const r = await run(P), id = boards[i].id;
    assert.deepEqual(r.prep.warnings, [], id);
    assert.equal(r.shell.valid, true, id); assert.equal(r.shell.solids, 1, id);
    assert.equal(r.sc.passed, true, `${id}: ${failing(r.sc).join('; ')}`);
    assert.deepEqual(judged(i, 'clamshell', r.sc), [], id);
    const latch = rowsOf(r.sc, DIN)[1].detail;
    assert.match(latch, new RegExp(`latch auto chose slide-on \\(two hooks, slid on from the rail's end\\): a snap latch would be in front of an opening on every side and end \\(first try: latch (root|arm|lip) in front of case screw ${screw}\\)`), `${id}: ${latch}`);
    assert.equal(r.sc.checks.find((c) => c.label === 'screw engagement').pass, true, `${id}: the counterbores stay open`);
  }
});

test('S09 + DIN rail clip on a clamshell builds one valid base solid; a snap latch asked for in a screw\'s way stays joined and is reported; the stray rows still catch a loose piece', async () => {
  const P0 = designed('clamshell', 8);
  // the default
  const A = applyOps(P0, [{ op: 'apply_template', template: 'din-rail' }]).project, a = await run(A);
  assert.equal(a.shell.valid, true); assert.equal(a.shell.solids, 1, 'one base solid');
  for (const l of ['two halves, one solid each', 'every body is one solid (no stray pieces)']) assert.equal(a.sc.checks.find((c) => c.label === l).pass, true, l);
  assert.equal(a.sc.passed, true, failing(a.sc).join('; '));
  assert.deepEqual(judged(8, 'clamshell', a.sc), []);
  // root cause: the snap latch's root sat inside the hole cut through the plate for the rear case screw, so nothing held it to the base.
  // A snap latch the person asked for stays: the plate is left whole over that screw, the latch is joined, and the rows say what blocks what.
  const N = await run(applyOps(P0, [{ op: 'apply_template', template: 'din-rail', set: { latch: 'snap' } }]).project);
  assert.equal(N.shell.valid, true); assert.equal(N.shell.solids, 1, 'the latch is joined to the base, never a loose piece');
  for (const l of ['two halves, one solid each', 'every body is one solid (no stray pieces)']) assert.equal(N.sc.checks.find((c) => c.label === l).pass, true, l);
  const fused = rowsOf(N.sc, DIN)[2];
  assert.equal(fused.pass, false);
  assert.match(fused.detail, /latch root in front of case screw rear 1 \(the clip is left whole over it, so the latch stays joined; no side or end of the clip keeps the latch clear of it: use latch slide or auto/);
  // the stray-solid row and the two-halves row still catch a loose piece on this design
  const F = enclosureFrame(A);
  const L = applyOps(A, [{ op: 'add_feature', feature: defaultFeature('box', { name: 'loose', body: 'Shell', op: 'add', size: ['2', '1', '2'], anchor: 'min', pos: [String(F.outer.min[0] + 3), String(F.bottom.y - 20), String(F.zc)] }) }], { actor: 'user' }).project;
  const l = await run(L);
  assert.equal(l.shell.solids, 2, 'the fixture: the base really is two solids');
  assert.equal(l.sc.checks.find((c) => c.label === 'every body is one solid (no stray pieces)').pass, false);
  assert.match(l.sc.checks.find((c) => c.label === 'two halves, one solid each').detail, /base: 2 solids/);
  assert.equal(l.sc.checks.find((c) => c.label === 'two halves, one solid each').pass, false);
  assert.match(rowsOf(l.sc, DIN)[2].detail, /2 separate solids/);
});

// ─────────────────────────── CC-9b: the desk feet pick their own size

test('desk feet auto (the default): the largest foot from 8 mm down to 4 mm that has a clear place, said in the placement row and why', async () => {
  const S = applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'desk-stand' }]).project;
  assert.equal(S.features.find((f) => f.template).diameter, '', 'the default is blank = auto');
  const s = await run(S);
  assert.equal(s.sc.passed, true, failing(s.sc).join('; '));
  assert.match(rowsOf(s.sc, DESK)[2].detail, /^feet auto: 8 mm \(fits\); 4 feet, one solid with the Shell/);
  // S02 as a clamshell (the CC-8 sweep's miss): an 8 mm foot sits over the vents or a case screw's room; auto takes the largest that fits
  const P = applyOps(designed('clamshell', 1), [{ op: 'apply_template', template: 'desk-stand' }]).project, r = await run(P);
  assert.deepEqual(r.prep.warnings, []);
  assert.equal(r.shell.valid, true); assert.equal(r.shell.solids, 1);
  assert.equal(r.sc.passed, true, failing(r.sc).join('; '));
  assert.deepEqual(judged(1, 'clamshell', r.sc), []);
  const m = rowsOf(r.sc, DESK)[2].detail.match(/^feet auto: (\d+(?:\.5)?) mm, an 8 mm foot would sit over (.+?) \((front|rear) (left|right) foot\); 4 feet, one solid/);
  assert.ok(m, rowsOf(r.sc, DESK)[2].detail);
  assert.ok(+m[1] >= 4 && +m[1] < 8, `the chosen size ${m[1]} mm is within 4 to 8 mm`);
  assert.equal(r.sc.checks.find((c) => c.label === 'screw engagement').pass, true, 'the counterbores stay open');
  // the chosen size is what is built: four feet of that diameter
  assert.deepEqual([...new Set(r.prep.project.features.filter((f) => f.fromExt).map((f) => f.d))], [m[1]]);
});

test('desk feet auto on S09 (sleeve, clamshell, slide): the vents leave room for 4.5 mm feet only, and auto takes them (its floor is the stability row\'s 4 mm)', async () => {
  // S09 is a 30 x 18 board: the bottom vents leave 4.5 mm or less at each end and side. Auto's floor is the package's own minimum (4 mm),
  // so it picks 4.5 mm, says so, and every row passes, exactly as an explicit 4.5 does.
  for (const arch of ['sleeve', 'clamshell', 'slide']) {
    const r = await run(applyOps(designed(arch, 8), [{ op: 'apply_template', template: 'desk-stand' }]).project);
    assert.equal(r.shell.valid, true, arch); assert.equal(r.shell.solids, 1, arch);
    assert.equal(r.sc.passed, true, `${arch}: ${failing(r.sc).join('; ')}`);
    assert.deepEqual(judged(8, arch, r.sc), [], arch);
    assert.match(rowsOf(r.sc, DESK)[2].detail, /^feet auto: 4\.5 mm, an 8 mm foot would sit over .+? \((front|rear) (left|right) foot\); 4 feet, one solid/, arch);
    assert.deepEqual([...new Set(r.prep.project.features.filter((f) => f.fromExt).map((f) => f.d))], ['4.5'], arch);
    const small = await run(applyOps(designed(arch, 8), [{ op: 'apply_template', template: 'desk-stand', set: { diameter: 4.5 } }]).project);
    assert.equal(small.shell.volume, r.shell.volume, `${arch}: auto builds what an explicit 4.5 builds`);
  }
});

test('desk feet: a diameter the person set (or a project saved before auto, which wrote 8) is kept as given and fails as before', async () => {
  for (const [i, arch] of [[8, 'sleeve'], [8, 'clamshell'], [8, 'slide'], [1, 'clamshell']]) {
    const P = applyOps(designed(arch, i), [{ op: 'apply_template', template: 'desk-stand', set: { diameter: 8 } }]).project;
    assert.equal(P.features.find((f) => f.template).diameter, '8');
    const r = await run(P), id = `${boards[i].id} ${arch}`;
    assert.equal(rowsOf(r.sc, DESK)[0].pass, false, id);
    assert.ok(rowsOf(r.sc, DESK)[0].detail.startsWith('Desk feet: no clear place for the front feet (the bottom openings leave no room for an 8 mm foot there; try a smaller diameter)'), `${id}: ${rowsOf(r.sc, DESK)[0].detail}`);
    for (const k of [0, 2]) assert.doesNotMatch(rowsOf(r.sc, DESK)[k].detail, /feet auto/, id);
    assert.equal(r.prep.project.features.filter((f) => f.fromExt).length, 0, `${id}: no feet built`);
  }
  // where an 8 mm foot fits, a saved 8 builds exactly what auto builds
  const saved = await run(applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'desk-stand', set: { diameter: 8 } }]).project);
  const auto = await run(applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'desk-stand' }]).project);
  assert.equal(saved.shell.volume, auto.shell.volume);
  assert.equal(rowsOf(saved.sc, DESK)[2].detail, '4 feet, one solid with the Shell, none in front of an opening');
  // a parameter is a value the person set, too
  const Q = applyOps(designed('clamshell', 1), [{ op: 'apply_template', template: 'desk-stand' }]).project;
  Q.params = [...(Q.params || []), { name: 'footD', expr: '8' }]; Q.features.find((f) => f.template).diameter = 'footD';
  assert.match((await res.checkRows(Q, { build: null })).find((x) => x.id === `${DESK}:desk-stable`).detail, /no room for an 8 mm foot there; try a smaller diameter/);
});

// ─────────────────────────── the ops: typed, validated, lock-checked

test('ops: apply_template is refused without an enclosure, for an unknown template or field, on a locked body or mount, and when switched off', () => {
  assert.throws(() => applyOps(emptyProject(), [{ op: 'apply_template', template: 'din-rail' }]), /no enclosure yet/);
  const P = designed('sleeve');
  assert.throws(() => applyOps(P, [{ op: 'apply_template', template: 'shelf' }]), /no template "shelf" is installed \(installed: /);
  assert.throws(() => applyOps(P, [{ op: 'apply_template', template: 'din-rail', set: { colour: 'red' } }]), /has no field\(s\) colour/);
  assert.throws(() => applyOps(P, [{ op: 'apply_style', pack: 'gothic' }]), /no style pack "gothic"/);
  const locked = { ...P, bodies: { ...(P.bodies || {}), Shell: { ...((P.bodies || {}).Shell || {}), locked: true } } };
  assert.throws(() => applyOps(locked, [{ op: 'apply_template', template: 'din-rail' }]), /locked/);
  const M = applyOps(P, [{ op: 'apply_template', template: 'din-rail' }]).project;
  const ML = { ...M, features: M.features.map((f) => (f.template ? { ...f, locked: true } : f)) };
  assert.throws(() => applyOps(ML, [{ op: 'apply_template', template: 'din-rail', set: { latch: 'slide' } }]), /locked by the user/);
  assert.throws(() => applyOps(ML, [{ op: 'remove_template', template: 'din-rail' }]), /locked by the user/);
  const off = { ...M, extensions: M.extensions.map((e) => ({ ...e, enabled: false })) };
  assert.throws(() => applyOps(off, [{ op: 'apply_template', template: 'din-rail', set: { lip: 2 } }]), /switched off in this project/);
  const E = { ...P, features: P.features.map((f) => (f.type === 'enclosure' ? { ...f, locked: true } : f)) };
  assert.throws(() => applyOps(E, [{ op: 'apply_style', pack: 'workshop' }]), /locked by the user/);
  // removal, and the op is pure: the input project is never changed (undo is the previous project)
  const before = JSON.stringify(M);
  const R = applyOps(M, [{ op: 'remove_template', template: 'din-rail' }]);
  assert.equal(R.project.features.some((f) => f.template), false); assert.match(R.log.join(' '), /− /);
  assert.equal(JSON.stringify(M), before);
  assert.throws(() => applyOps(R.project, [{ op: 'remove_template', template: 'din-rail' }]), /there is no "DIN rail clip"/);
});

// ─────────────────────────── the style pack

test('style pack: Workshop changes the built shell, survives a redesign, and remove_style puts back exactly what was there', async () => {
  const P0 = designed('sleeve'), r0 = await run(P0);
  const A = applyOps(P0, [{ op: 'apply_style', pack: 'workshop' }]), P = A.project, f = P.features.find((x) => x.type === 'enclosure');
  assert.match(A.log[0], /style pack "Workshop" on "PCB enclosure": cell body, texture density 1\.4, 0\.6 mm deep, 1\.4 mm land, corner radii x0\.6, colour #e8731c/);
  assert.equal(f.style, 'cell'); assert.equal(P.bodies.Shell.color, '#e8731c'); assert.equal(P.bodies.Cap.color, '#e8731c', 'the lid is part of the case');
  assert.equal(f.stylePack.ext, STYLE); assert.equal(f.stylePack.values.radiusScale, 0.6); assert.match(f.stylePack.rubric, /tool, not a toy/);
  const r0rb = P0.features.find((x) => x.type === 'enclosure').spec.stations.monolith.map((s) => s[5]);
  assert.ok(f.spec.stations.monolith.every((s, i) => s[5] <= r0rb[i] + 1e-9) && f.spec.stations.monolith.some((s, i) => s[5] < r0rb[i] - 0.3), 'tighter corners');
  const a = await run(P);
  assert.equal(a.sc.passed, true, failing(a.sc).join('; '));
  // measurably: the cell recesses and the tighter corners change the shell's volume (the two partly cancel), and the colour is the pack's
  assert.ok(Math.abs(a.shell.volume - r0.shell.volume) > 20, `the shell changed: ${r0.shell.volume} -> ${a.shell.volume}`);
  assert.equal(a.shell.color, '#e8731c'); assert.notEqual(r0.shell.color, '#e8731c');
  // the critic and the AI see the pack and its rubric
  assert.equal(projectForAI(P).templates.style_pack.label, 'Workshop'); assert.match(projectForAI(P).templates.style_pack.rubric, /tool, not a toy/);
  // a redesign keeps the pack's corners on the new station table
  const D = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', wall: 2 }], { actor: 'user' });
  assert.match(D.log.join(' '), /style pack "Workshop": corner radii x0\.6 kept on the new body/);
  assert.equal(D.project.features.find((x) => x.type === 'enclosure').style, 'cell');
  // remove: exactly what was there before the pack
  const B = applyOps(P, [{ op: 'remove_style' }]).project;
  assert.equal(JSON.stringify(B.features), JSON.stringify(P0.features)); assert.equal(B.bodies.Shell?.color, P0.bodies?.Shell?.color); assert.equal(B.bodies.Cap?.color, P0.bodies?.Cap?.color);
  assert.throws(() => applyOps(B, [{ op: 'remove_style' }]), /has no style pack/);
});

test('style packs Lichen and Kiln: every check passes on all four architectures; fuller corners leave the snap hooks and the lid rails their room', async () => {
  for (const d of ['style-lichen', 'style-kiln']) await reg.install(await packDir(`examples/ext/${d}`));
  try {
    for (const [pack, color] of [['lichen', '#A6D0AF'], ['kiln', '#A0361A']]) for (const arch of ARCHS) {
      const P0 = designed(arch, 1), A = applyOps(P0, [{ op: 'apply_style', pack }]), a = await run(A.project), enc = (P) => P.features.find((x) => x.type === 'enclosure').spec.stations.monolith;
      assert.equal(a.sc.passed, true, `${pack} ${arch}: ${failing(a.sc).join('; ')}`); assert.equal(a.shell.color, color);
      const grew = (k) => enc(A.project).some((s, i) => s[k] > enc(P0)[i][k] + 0.2);
      assert.deepEqual([grew(5), grew(6)], arch === 'snap' ? [false, false] : arch === 'slide' ? [true, false] : [true, true], `${pack} ${arch}: which corners are fuller`);
      if (arch === 'snap') assert.match(A.log.join(' '), /would touch the snap hooks/); if (arch === 'slide') assert.match(A.log.join(' '), /the rails of the lid need them/);
    }
  } finally { for (const d of ['style-lichen', 'style-kiln']) await reg.remove(`xyz.mdhv.${d}`); }
});

// ─────────────────────────── the rules reader and the AI

test('rules: the packages\' words apply the templates and the pack with their options; "slide rails" and plain requests are untouched', () => {
  const P = designed('sleeve');
  const ops = (t, p = P) => localPlan(t, p).ops;
  assert.deepEqual(ops('add a DIN rail clip'), [{ op: 'apply_template', template: `${DIN}/din-rail` }]);
  assert.deepEqual(ops('din rail mount, slide on'), [{ op: 'apply_template', template: `${DIN}/din-rail`, set: { latch: 'slide' } }]);
  assert.deepEqual(ops('wall mount it with keyholes for m3 screws'), [{ op: 'apply_template', template: `${WALL}/wall-mount`, set: { hole: 'keyhole', screw: 'M3' } }]);
  assert.deepEqual(ops('desk stand tilted 20 degrees'), [{ op: 'apply_template', template: `${DESK}/desk-stand`, set: { stand: 'tilt', tilt: 20 } }]);
  assert.deepEqual(ops('give it the workshop style'), [{ op: 'apply_style', pack: `${STYLE}/workshop` }]);
  const M = applyOps(P, [{ op: 'apply_template', template: 'din-rail' }, { op: 'apply_style', pack: 'workshop' }]).project;
  assert.deepEqual(ops('remove the DIN rail', M), [{ op: 'remove_template', template: `${DIN}/din-rail` }]);
  assert.deepEqual(ops('remove the style pack', M), [{ op: 'remove_style' }]);
  assert.match(localPlan('add a DIN rail clip', P).say, /Added DIN rail clip\. \(Read by rules: no AI model was used\.\)/);
  // with an existing enclosure, "add it to the case" does not redesign it
  assert.equal(ops('put a din rail clip on the case').some((o) => o.op === 'design_enclosure'), false);
  // no enclosure yet: design one first (and its own words still count), then the mount
  const fresh = boards[0].build();
  assert.deepEqual(ops('a clamshell enclosure with a DIN rail clip', fresh).map((o) => o.op), ['design_enclosure', 'apply_template']);
  assert.equal(ops('a clamshell enclosure with a DIN rail clip', fresh)[0].architecture, 'clamshell');
  assert.deepEqual(ops('add desk feet', fresh).map((o) => o.op), ['design_enclosure', 'apply_template']);
  // words that are not a template's
  assert.equal(planTemplates('a sliding lid with slide rails', P), null);
  assert.equal(ops('a sliding lid with slide rails', fresh).some((o) => /template|style/.test(o.op)), false);
  assert.equal(planTemplates('make the walls 2 mm', P), null);
  assert.equal(planTemplates('a stylish case', P), null);
});

test('AI: the prompt and the project lists say what is installed; the AI\'s ops go through the same validation', () => {
  const sys = systemPrompt();
  assert.match(sys, /TEMPLATES AND STYLE PACKS/); assert.match(sys, /template "din-rail" \(DIN rail clip\)/); assert.match(sys, /style pack "workshop" \(Workshop\)/);
  assert.match(sys, /Never build a mount from boxes yourself: use apply_template/);
  assert.equal(sys.split('TEMPLATES AND STYLE PACKS').length, 2);
  assert.ok(templatesPrompt().length < 4000, 'the prompt stays short');
  const T = projectForAI(designed('sleeve')).templates;
  assert.deepEqual(T.templates.map((t) => t.id).sort(), ['desk-stand', 'din-rail', 'wall-mount']); assert.deepEqual(T.style_packs.map((p) => p.id), ['workshop']);
  // the model's op is the user's op: an op from the AI (actor 'ai', the default) is validated the same way
  assert.throws(() => applyOps(designed('sleeve'), [{ op: 'apply_template', template: 'din-rail', set: { lip: 'x', depth: 3 } }]), /no field\(s\) depth/);
});

// ─────────────────────────── the loop's output changes measurably

test('loop: the design loop with a scripted model that applies the clip and the pack ends with a different, still passing design', async () => {
  const goal = 'mount it on a DIN rail, workshop style';
  const loop = async (ops) => {
    const replies = [JSON.stringify({ explanation: 'clip and style', ops }), JSON.stringify({ score: 8, notes: ['fine'] })];
    const seen = []; let n = 0;
    const callModel = async (cfg, msgs, sig, system) => { seen.push({ system, user: msgs[0].content }); return replies[Math.min(n++, replies.length - 1)]; };
    const r = await runDesignLoop({ project: designed('clamshell'), occt: client, ext: res, goal, styleBrief: 'a tool for a workshop', cfg: {}, callModel, maxRounds: 1, approve: () => ({ decision: 'approved' }) }).promise;
    return { r, seen };
  };
  const plain = await loop([]);
  const mounted = await loop([{ op: 'apply_template', template: 'din-rail' }, { op: 'apply_style', pack: 'workshop' }]);
  for (const x of [plain, mounted]) assert.equal(x.r.rounds[0].hardPassed, true, JSON.stringify(x.r.rounds[0].checks.filter((c) => !c.pass)));
  const labels = (x) => x.r.rounds[0].checks.map((c) => c.label);
  const added = labels(mounted).filter((l) => !labels(plain).includes(l));
  assert.deepEqual(added, ['the cell pattern is in the walls', /* the pack's own style */ 'Clip fits a 35 mm DIN rail (typical)', 'Latch flexes within the material\'s strain (estimate)', 'Clip is fused to the base and leaves the openings clear']);
  assert.equal(labels(mounted).at(-1), LAST);
  assert.ok(mounted.r.rounds[0].metrics.plastic_cm3 > plain.r.rounds[0].metrics.plastic_cm3 + 1, `plastic ${plain.r.rounds[0].metrics.plastic_cm3} -> ${mounted.r.rounds[0].metrics.plastic_cm3} cm³`);
  const out = mounted.r.project || mounted.r.bestEffort;
  assert.ok(out.features.some((f) => f.template === `${DIN}/din-rail`)); assert.equal(out.features.find((f) => f.type === 'enclosure').stylePack.id, 'workshop');
  // the designer was told the templates and the pack exist; the critic was given the pack's rubric
  assert.match(mounted.seen[0].system, /TEMPLATES AND STYLE PACKS/);
  const critic = mounted.seen.find((s) => /DESIGN \(JSON\)/.test(String(s.user)));
  assert.ok(critic && /tool, not a toy/.test(String(critic.user)), 'the critic sees the rubric');
});

// ─────────────────────────── uninstall without breaking a saved project; reinstall restores it

test('REMOVAL: save, uninstall, reopen: it loads and builds valid, says what is missing, keeps every field; reinstall restores the clip', async () => {
  const P = applyOps(designed('clamshell'), [{ op: 'apply_template', template: 'din-rail', set: { latch: 'slide' } }, { op: 'apply_style', pack: 'workshop' }]).project;
  const withAll = await run(P);
  assert.equal(withAll.sc.passed, true, failing(withAll.sc).join('; '));
  const saved = JSON.stringify(P);
  await reg.remove(DIN); await reg.remove(STYLE);
  assert.equal(templateList().some((t) => t.ext === DIN), false); assert.equal(stylePackList().length, 0);
  const reopened = migrate(JSON.parse(saved));
  const gone = await run(reopened);
  // it loads and builds valid: the clip is skipped with a warning that names the package; the style stays (its values are in the document)
  assert.equal(gone.prep.warnings.length, 1); assert.equal(gone.prep.warnings[0].kind, 'missing'); assert.match(gone.prep.warnings[0].message, /needs the extension "DIN rail mount", which is not installed/);
  assert.equal(gone.shell.valid, true); assert.equal(gone.shell.solids, 1);
  assert.ok(gone.shell.volume < withAll.shell.volume - 50, 'built without the clip');
  const needs = gone.sc.checks.find((c) => c.label === 'Needs "DIN rail mount"');
  assert.ok(needs && needs.severity === 'advisory' && !needs.pass && /3 check\(s\) .* cannot run: the extension is not installed/.test(needs.detail));
  assert.equal(gone.sc.checks.at(-1).label, LAST);
  assert.equal(gone.sc.passed, true, 'a missing package does not fail the built-in rows: ' + failing(gone.sc).join('; '));
  // the user's data is kept exactly
  const clip = reopened.features.find((f) => f.template === `${DIN}/din-rail`), enc = reopened.features.find((f) => f.type === 'enclosure');
  assert.equal(clip.latch, 'slide'); assert.equal(enc.style, 'cell'); assert.equal(enc.stylePack.label, 'Workshop'); assert.equal(reopened.bodies.Shell.color, '#e8731c');
  assert.equal(JSON.stringify(reopened.features), JSON.stringify(JSON.parse(saved).features));
  assert.deepEqual(projectForAI(reopened).templates.mounts.map((m) => m.installed), [false]); assert.equal(projectForAI(reopened).templates.style_pack.installed, false);
  // other edits still work; the style can still be taken off (the document holds what it replaced); the orphan clip cannot be changed
  const W = applyOps(reopened, [{ op: 'design_enclosure', asset: 'a1', architecture: 'clamshell', wall: 2 }], { actor: 'user' }).project;
  assert.equal(W.features.find((f) => f.template).latch, 'slide');
  assert.equal(applyOps(reopened, [{ op: 'remove_style' }]).project.features.find((f) => f.type === 'enclosure').style, P.features.find((f) => f.type === 'enclosure').stylePack.before.fields.style ?? undefined);
  assert.throws(() => applyOps(reopened, [{ op: 'apply_template', template: 'din-rail' }]), /no template "din-rail" is installed/);
  assert.equal(localPlan('add a din rail clip', reopened).ops.some((o) => o.op === 'apply_template'), false, 'the rules no longer read the words of a package that is gone');
  assert.equal(JSON.stringify(reopened), JSON.stringify(migrate(JSON.parse(saved))), 'nothing above changed the reopened project');
  // reinstall: the clip and its rows are back
  await install(DIN); await install(STYLE);
  const back = await run(reopened);
  assert.deepEqual(back.prep.warnings, []); assert.equal(back.sc.passed, true, failing(back.sc).join('; '));
  assert.ok(Math.abs(back.shell.volume - withAll.shell.volume) < 1, 'the same design as before the uninstall');
  assert.equal(rowsOf(back.sc, DIN).length, 3); assert.equal(back.sc.checks.some((c) => /^Needs /.test(c.label)), false);
});

// ─────────────────────────── nothing installed: nothing changes

test('nothing installed: no template words, no prompt lines, no project lists, and a design builds exactly as before', async () => {
  const P = designed('sleeve');
  const withPk = await run(P);
  for (const id of Object.keys(PKGS)) if (reg.get(id)) await reg.remove(id);
  assert.equal(templateList().length + stylePackList().length, 0);
  assert.equal(templatesPrompt(), ''); assert.doesNotMatch(systemPrompt(), /TEMPLATES AND STYLE PACKS|apply_template/);
  assert.equal(projectForAI(P).templates, undefined);
  assert.equal(planTemplates('add a din rail clip and the workshop style', P), null);
  assert.equal(localPlan('add a din rail clip', P).ops.some((o) => /template|style/.test(o.op)), false);
  const without = await run(P);
  assert.deepEqual(without.sc.checks.map((c) => [c.label, c.pass, c.detail]), withPk.sc.checks.map((c) => [c.label, c.pass, c.detail]), 'a project that does not use a package scores the same with or without it installed');
  assert.equal(without.shell.volume, withPk.shell.volume);
});
