// The stored risk register of a GENERIC reference enclosure (docs/EXTENSIONS_SPEC.md 4A, A6e "Benchmark").
//
// THE REFERENCE. There is no rail-mount template in forge/templates (only `pcb-enclosure` and the board data of `pi-zero-2w`), so the benchmark is
// built on the existing PCB-enclosure DEMO template (an invented board, invented part masses and shock ratings) with the template's own rail
// clamp: a clamp cross-bolt through the shell onto a 3 mm steel rail (the `spec.clamp.crossBolt` the template already supports), PETG for the Shell
// and the Cap, the shell held on its rail face (-y), the placeholder duty "handheld, light use". Nothing here is client geometry or an owner's
// model; every number is invented or a typical value, and every result is an estimate.
//
// WHAT IS STORED. `benchmark/register-benchmark.json`: per analysis, the flags it raised (id, mechanism, severity, confidence, body, margin) with the
// tolerance each is compared with. `test_register_benchmark.mjs` runs the A6 analyses headless (the real runner and package Workers, the CPU path) and fails
// when a flag appears, disappears, changes mechanism, severity or confidence, or moves outside its tolerance. It is a regression net for the maths and
// the data behind the flags, NOT a validation against measurements (the validation cases in cases/durability-*.json are the reference checks).
//
// TOLERANCES (written before the first run of the generator and never adjusted to make a run pass):
//   * the flag SET is exact: a flag in the run that is not stored, or stored and not in the run, fails
//   * mechanism, severity and confidence are exact (severity is a step function of the margin, so a margin that crosses 1, the life safety factor or 10 fails by itself)
//   * a margin must agree within a relative tolerance of the stored value, with an absolute floor for margins near zero:
//       closed-form packages (joint and creep, A6a):                         rel 0.02, abs floor 0.005
//       packages on the voxel solvers (Fatigue, Modes, Shock; CPU, draft):   rel 0.10, abs floor 0.02
//     the engines are deterministic, so a healthy run reproduces the stored margins to far better than this; the tolerance is the room a change of
//     floating-point order or of a library may use, not a licence to change the model
//   * margins are capped at 1000 by the packages; two capped values are equal
//   * a data_gap flag has no margin: only its presence, severity and confidence are compared
export const SCHEMA = 1;
export const TOLERANCES = {
  set: 'exact', mechanism: 'exact', severity: 'exact', confidence: 'exact',
  margin: {
    'xyz.mdhv.joint-creep/joint-creep': { rel: 0.02, abs: 0.005 },
    'xyz.mdhv.fatigue/fatigue': { rel: 0.10, abs: 0.02 },
    'xyz.mdhv.modal/modal': { rel: 0.10, abs: 0.02 },
    'xyz.mdhv.shock/shock': { rel: 0.10, abs: 0.02 },
    'xyz.mdhv.structural/structural': { rel: 0.10, abs: 0.02 },
  },
};
export const ORDER = ['xyz.mdhv.structural/structural', 'xyz.mdhv.joint-creep/joint-creep', 'xyz.mdhv.modal/modal', 'xyz.mdhv.shock/shock', 'xyz.mdhv.fatigue/fatigue'];

/** The slim form stored in the file: what a regression must keep. */
export function snapshotOf(entries) {
  const analyses = {};
  for (const e of entries) {
    analyses[e.key] = { validity: e.validity, flags: e.flags.map((f) => ({ id: f.id, mechanism: f.mechanism, severity: f.severity, confidence: f.confidence, body: f.body, margin: f.margin === null ? null : +Number(f.margin).toPrecision(6) })).sort((a, b) => a.id.localeCompare(b.id)) };
  }
  return analyses;
}

/** Compare a run (entries from the register) with the stored file. Returns { ok, problems: [string] }. */
export function compareRegister(stored, entries) {
  const problems = [], got = snapshotOf(entries), tol = (stored.tolerances && stored.tolerances.margin) || TOLERANCES.margin;
  for (const key of Object.keys(stored.analyses)) if (!got[key]) problems.push(`${key}: no result in the run (the analysis did not produce one)`);
  for (const key of Object.keys(got)) if (!stored.analyses[key]) problems.push(`${key}: the run has results the stored register does not know`);
  for (const key of Object.keys(stored.analyses)) {
    if (!got[key]) continue;
    const want = new Map(stored.analyses[key].flags.map((f) => [f.id, f])), have = new Map(got[key].flags.map((f) => [f.id, f]));
    for (const id of have.keys()) if (!want.has(id)) problems.push(`${key}: flag "${id}" APPEARED (${have.get(id).severity}, margin ${have.get(id).margin})`);
    for (const id of want.keys()) if (!have.has(id)) problems.push(`${key}: flag "${id}" DISAPPEARED (was ${want.get(id).severity}, margin ${want.get(id).margin})`);
    for (const [id, w] of want) {
      const g = have.get(id); if (!g) continue;
      for (const k of ['mechanism', 'severity', 'confidence', 'body']) if (g[k] !== w[k]) problems.push(`${key}: flag "${id}" ${k} ${w[k]} -> ${g[k]}`);
      if (w.margin === null || g.margin === null) { if (w.margin !== g.margin) problems.push(`${key}: flag "${id}" margin ${w.margin} -> ${g.margin}`); continue; }
      const t = tol[key] || { rel: 0, abs: 0 }, d = Math.abs(g.margin - w.margin), allow = Math.max(t.abs, t.rel * Math.abs(w.margin));
      if (d > allow && !(w.margin >= 1000 && g.margin >= 1000)) problems.push(`${key}: flag "${id}" margin ${w.margin} -> ${g.margin} (difference ${+d.toPrecision(3)} > tolerance ${+allow.toPrecision(3)})`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Build the reference design and run the A6 analyses on it headless through the real runner and package Workers. Returns { entries, project, seconds }.
 * `deps` carries what the caller already loaded (Manifold is not needed: the demo template builds on OCCT): { R, oc, makeOps, createSession, nodeWorker, packDir, classes... }.
 */
export async function runReference(deps) {
  const { createSession, makeOps, R, oc, nodeWorker, packDir, applyOps, pcbEnclosureProject, templateJoints, makeDuty, ExtRegistry, memoryStore, ExtHost, ExtApi, createAnalysisRunner, createResultCache, memResults, hosts = [] } = deps;
  const ID = { str: 'xyz.mdhv.structural', jc: 'xyz.mdhv.joint-creep', mod: 'xyz.mdhv.modal', shk: 'xyz.mdhv.shock', fat: 'xyz.mdhv.fatigue' };
  let P = pcbEnclosureProject(); const f = P.features[0], spec = JSON.parse(JSON.stringify(f.spec));
  spec.clamp = { crossBolt: { where: [-10, 0, 14], axis: '+z', size: 'M3', grade: '8.8', length_mm: 16, thickness_mm: 6, rail: { name: 'rail', material: 'steel-carbon', thickness_mm: 3 } } };
  P.joints = templateJoints(f, spec, P.pcb);
  const draft = { quality: 'draft', backend: 'cpu' };
  P = applyOps(P, [{ op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_body_material', body: 'Cap', material: 'petg' }, { op: 'set_duty', duty: makeDuty('handheld-light') },
    { op: 'set_condition', list: 'mounts', item: { id: 'rail', kind: 'fixed', body: 'Shell', face: '-y' } }, { op: 'set_condition', list: 'mounts', item: { id: 'railcap', kind: 'fixed', body: 'Cap', face: '-y' } },
    { op: 'ext_set', id: ID.str, key: 'settings', value: { ...draft, preset: 'recoil', preset_g: 500, preset_dir: '-x' } },
    { op: 'ext_set', id: ID.mod, key: 'settings', value: draft }, { op: 'ext_set', id: ID.shk, key: 'settings', value: draft }, { op: 'ext_set', id: ID.fat, key: 'settings', value: draft }], { actor: 'user' }).project;
  const S = createSession(makeOps(R, oc)), B = await S.build(P);
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P: null, build: B };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async () => ({}) });
  const host = new ExtHost({ createWorker: nodeWorker, api }); hosts.push(host);
  for (const d of ['structural', 'joint-creep', 'modal', 'shock', 'fatigue']) await registry.install(await packDir('examples/ext/' + d));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  box.P = { ...P, extensions: Object.values(ID).map((id) => ({ id, enabled: true, name: id, version: '0.1.0' })) };
  const t0 = Date.now();
  for (const key of ORDER) { const [ext, id] = key.split('/'); await runner.run(box.P, B, ext, id, { timeoutMs: 900000 }); }
  const entries = (await runner.flagEntries(box.P, B)).sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  return { entries, project: box.P, seconds: (Date.now() - t0) / 1000 };
}
