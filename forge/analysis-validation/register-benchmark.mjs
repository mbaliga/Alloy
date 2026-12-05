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
  const problems = [], got = snapshotOf(entries), tol = TOLERANCES.margin; // the code constant only: the copy in the JSON is informational and editing it loosens nothing
  for (const key of Object.keys(stored.analyses)) if (!got[key]) problems.push(`${key}: no result in the run (the analysis did not produce one)`);
  for (const key of Object.keys(got)) if (!stored.analyses[key]) problems.push(`${key}: the run has results the stored register does not know`);
  for (const key of Object.keys(stored.analyses)) {
    if (!got[key]) continue;
    // keyed by id and occurrence (#2, #3 ...) so a duplicated or missing duplicate id changes the set; the counts are compared first
    const keyed = (flags) => { const seen = new Map(); return new Map(flags.map((f) => { const n = (seen.get(f.id) || 0) + 1; seen.set(f.id, n); return [n === 1 ? f.id : `${f.id}#${n}`, f]; })); };
    if (stored.analyses[key].flags.length !== got[key].flags.length) problems.push(`${key}: ${got[key].flags.length} flags in the run, ${stored.analyses[key].flags.length} stored`);
    const want = keyed(stored.analyses[key].flags), have = keyed(got[key].flags);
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

/** The reference design (no build, no run): the demo template with a rail clamp cross-bolt, PETG, the placeholder duty, draft CPU settings. */
export function referenceProject(deps) {
  const { applyOps, pcbEnclosureProject, templateJoints, makeDuty } = deps;
  let P = pcbEnclosureProject(); const f = P.features[0], spec = JSON.parse(JSON.stringify(f.spec));
  spec.clamp = { crossBolt: { where: [-10, 0, 14], axis: '+z', size: 'M3', grade: '8.8', length_mm: 16, thickness_mm: 6, rail: { name: 'rail', material: 'steel-carbon', thickness_mm: 3 } } };
  P.joints = templateJoints(f, spec, P.pcb);
  const draft = { quality: 'draft', backend: 'cpu' };
  return applyOps(P, [{ op: 'set_body_material', body: 'Shell', material: 'petg' }, { op: 'set_body_material', body: 'Cap', material: 'petg' }, { op: 'set_duty', duty: makeDuty('handheld-light') },
    { op: 'set_condition', list: 'mounts', item: { id: 'rail', kind: 'fixed', body: 'Shell', face: '-y' } }, { op: 'set_condition', list: 'mounts', item: { id: 'railcap', kind: 'fixed', body: 'Cap', face: '-y' } },
    { op: 'ext_set', id: ID.str, key: 'settings', value: { ...draft, preset: 'recoil', preset_g: 500, preset_dir: '-x' } },
    { op: 'ext_set', id: ID.mod, key: 'settings', value: draft }, { op: 'ext_set', id: ID.shk, key: 'settings', value: draft }, { op: 'ext_set', id: ID.fat, key: 'settings', value: draft }], { actor: 'user' }).project;
}
const ID = { str: 'xyz.mdhv.structural', jc: 'xyz.mdhv.joint-creep', mod: 'xyz.mdhv.modal', shk: 'xyz.mdhv.shock', fat: 'xyz.mdhv.fatigue' };

/**
 * A runner with the A6 packages installed on a project (the real runner and package Workers). Returns { runner, build, box, run(project, key) , entries(project) }; `box.P` is the project the runner reads.
 * `deps` carries what the caller loaded (see register-benchmark-deps.mjs).
 */
export async function makeRig(deps, P, packages = ['structural', 'joint-creep', 'modal', 'shock', 'fatigue']) {
  const { createSession, makeOps, R, oc, nodeWorker, packDir, ExtRegistry, memoryStore, ExtHost, ExtApi, createAnalysisRunner, createResultCache, memResults, hosts = [] } = deps;
  const S = createSession(makeOps(R, oc)), B = await S.build(P);
  const registry = new ExtRegistry({ store: memoryStore() }), box = { P: null, build: B };
  const api = new ExtApi({ getProject: () => box.P, getBuild: () => box.build, isEnabled: () => true, userStore: { get() {}, set() {} }, commitOps: async () => ({}) });
  const host = new ExtHost({ createWorker: nodeWorker, api }); hosts.push(host);
  for (const d of packages) await registry.install(await packDir('examples/ext/' + d));
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  const ids = { structural: ID.str, 'joint-creep': ID.jc, modal: ID.mod, shock: ID.shk, fatigue: ID.fat };
  const setProject = (Q) => { box.P = { ...Q, extensions: packages.map((d) => ({ id: ids[d], enabled: true, name: ids[d], version: '0.1.0' })) }; };
  setProject(P);
  return { runner, build: B, box, setProject, run: (key, o = {}) => { const [ext, id] = key.split('/'); return runner.run(box.P, B, ext, id, { timeoutMs: 900000, ...o }); }, entries: async () => (await runner.flagEntries(box.P, B)).sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)) };
}

/** Build the reference design and run every A6 analysis on it headless through the real runner and package Workers. Returns { entries, project, seconds }. */
export async function runReference(deps) {
  const P = referenceProject(deps), rig = await makeRig(deps, P), t0 = Date.now();
  for (const key of ORDER) await rig.run(key);
  return { entries: await rig.entries(), project: rig.box.P, seconds: (Date.now() - t0) / 1000 };
}
