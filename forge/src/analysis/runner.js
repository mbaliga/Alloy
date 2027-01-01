// Runs analyses declared by packages (contributes.analyses) on the current design and turns their declared checks into scorecard
// rows. The solver code lives in the package's Worker; this file owns: the input, the cache, cancellation, validation of what comes
// back, and the rule that decides whether a check row can fail the design.
//
//   validity 'experimental'  -> the row is advisory: shown, never gating            (spec 3.3)
//   estimate / validated     -> the row is hard: it gates the verdict and the loop
//   not run / over budget    -> advisory, and it says so: a missing result is never a silent pass
import { enabledIn } from '../../../packages/core/src/ext/registry.js';
import { ExtError } from '../../../packages/core/src/ext/host.js';
import { prepareInput } from '../../../packages/core/src/analysis/setup.js';
import { inputsHash, finalizeResult, validateResult, summaryOf, checkOutcome } from './result.js';
import { flagRows } from './risk.js';
import { assumedFor } from '../../../packages/core/src/analysis/defaults.js';
import { TE_ID } from '../../../packages/core/src/vents.js';
import { sampleVoxel } from '../../../packages/core/src/ext/overlay.js';

/** Mean of the finite cells within one voxel of a point (a bolt hole is air in the grid, so the cell itself may hold no value). null when there is none. */
function probeVoxel(field, [x, y, z]) {
  const h = field.grid.h; let sum = 0, n = 0;
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) { const v = sampleVoxel(field, x + dx * h, y + dy * h, z + dz * h); if (Number.isFinite(v)) { sum += v; n++; } }
  return n ? sum / n : null;
}

/** The packages that read the list of vents stored with the heat estimate (packages/core/src/vents.js). */
const READS_VENTS = new Set(['xyz.mdhv.thermal-3d', 'xyz.mdhv.airflow']);

export function createAnalysisRunner({ registry, host, cache, defaultTimeoutMs = 10 * 60 * 1000 }) {
  const declared = (P) => registry.contributions('analyses').filter((c) => enabledIn(P, c.ext));
  const find = (P, ext, id) => declared(P).find((c) => c.ext === ext && c.item.id === id);

  // An analysis can name results it builds on (contributes.analyses[].upstream: ["<ext>/<analysis>"]). When one of those has been run
  // on this very design (its result is in the cache), the host hands over its summary rows and, for every joint of the project, the
  // value of its voxel fields at the joint. Nothing is run on the way: a missing result is simply absent, and the package says which
  // source it used. The probes enter the inputs hash, so a new upstream result means a new answer.
  async function upstreamOf(P, build, item) {
    const out = {};
    for (const id of item.upstream || []) {
      const [uext, uid] = id.split('/'), hit = find(P, uext, uid);
      if (!hit) continue;
      const { hash } = await prepare(P, build, uext, uid); // with its own upstream results, so the hash is the one the result was cached under (A6d: Shock builds on Structural, Fatigue on Shock)
      const res = await cache.get(hash);
      if (!res) continue;
      const probes = [];
      for (const j of P.joints || []) for (const f of res.fields) if (f.kind === 'voxel' && f.grid) { const v = probeVoxel({ data: f.data, grid: f.grid }, j.where); if (v !== null) probes.push({ joint: j.id, field: f.name, value: +v.toFixed(3), unit: f.unit }); }
      // with `upstreamFields: true` in the manifest the surface fields come too (one Float32Array per body vertex, the body's own order): the fatigue
      // analysis (A6b) reads the stress and temperature of the results it builds on. `hash` is the upstream result's inputs hash, so the answer changes with it.
      const fields = item.upstreamFields ? res.fields.filter((f) => f.kind === 'surface' && f.per !== 'triangle').map((f) => ({ name: f.name, unit: f.unit, body: f.body, data: f.data })) : undefined;
      // load blocks (A6c vibration): each names a surface field of the upstream result; the analysis gets { id, label, cycles, amplitude: { [body]: Float32Array } } with the field times the block's scale
      const blocks = item.upstreamFields && (res.blocks || []).length ? res.blocks.map((b) => ({ id: b.id, label: b.label, cycles: b.cycles, amplitude: Object.fromEntries(res.fields.filter((f) => f.kind === 'surface' && f.name === `${b.field}:${f.body}`).map((f) => [f.body, Float32Array.from(f.data, (v) => v * b.scale)])) })) : null;
      out[id] = { validity: res.validity, hash: res.inputsHash, ...(res.unused ? { unused: res.unused } : {}), summary: res.summary.map((r) => ({ metric: r.metric, value: r.value, unit: r.unit })), probes, ...(fields ? { fields } : {}), ...(blocks ? { blocks } : {}) };
    }
    return out;
  }

  async function prepare(P, build, ext, analysisId, { noUpstream = false } = {}) {
    const pkg = registry.get(ext);
    const input = prepareInput(P, build, { analysis: analysisId });
    const item = (((pkg.manifest.contributes || {}).analyses) || []).find((a) => a.id === analysisId) || {};
    if (!noUpstream && (item.upstream || []).length) input.upstream = await upstreamOf(P, build, item);
    // the duty profile and the joints belong to the durability analyses (item.flags): editing them must not throw away a Strength or Thermal result they build on
    const hash = await inputsHash({ ext, version: pkg.manifest.version, analysis: analysisId, setup: { ...input.setup, warnings: undefined, ...(item.flags ? {} : { joints: undefined }), conditions: { ...input.setup.conditions, limits: undefined, ...(item.flags ? {} : { duty: undefined }) }, upstream: input.upstream || null }, bodies: input.bodies, extData: (input.project.ext || {})[ext] || null, ...(READS_VENTS.has(ext) ? { vents: ((input.project.ext || {})[TE_ID] || {}).vents || null } : {}) }); // the list of vents can change with the shape left as it is (typed in by hand, or a step renamed into a vent)
    return { pkg, input, hash };
  }

  /**
   * Run one analysis. Rejects with E_CANCELLED when `signal` aborts (the package is told through its own signal) and with the
   * package's error otherwise. `onProgress(0..1)` is called as the package reports it.
   */
  async function run(P, build, ext, analysisId, { signal, onProgress, timeoutMs = defaultTimeoutMs, force = false, withUpstream = null, onStage = null } = {}) {
    const hit = find(P, ext, analysisId);
    if (!hit) throw new ExtError('E_UNAVAILABLE', `analysis "${analysisId}" from "${ext}" is not installed or is switched off in this project`);
    if (!build || !(build.bodies || []).length) throw new ExtError('E_UNAVAILABLE', 'there is no built body to analyse yet');
    // `withUpstream: ['<ext>/<analysis>', ...]` (or true for all): the results this one builds on are run first when they are not stored for this design, with the same setup and defaults
    if (withUpstream) {
      const want = (hit.item.upstream || []).filter((id) => withUpstream === true || withUpstream.includes(id)).filter((id) => find(P, ...id.split('/')));
      for (const [i, id] of want.entries()) {
        const [uext, uid] = id.split('/'), { hash } = await prepare(P, build, uext, uid, { noUpstream: true });
        if (await cache.get(hash)) continue;
        if (onStage) onStage(id);
        await run(P, build, uext, uid, { signal, timeoutMs, onProgress: onProgress ? (v) => onProgress(Math.min(0.9, (i + v) / (want.length + 0.1) * 0.9)) : null });
      }
    }
    const { pkg, input, hash } = await prepare(P, build, ext, analysisId);
    const key = `${ext}/${analysisId}`;
    if (!force) { const c = await cache.get(hash); if (c) return { ...c, cached: true, seconds: 0 }; }
    const t0 = Date.now();
    const raw = await host.invoke(pkg, 'analysis', analysisId, input, { signal, onProgress, timeoutMs });
    const res = finalizeResult(raw, { id: key, version: pkg.manifest.version, inputsHash: hash, unused: [...(input.setup.unused || []).filter((u) => analysisId !== 'airflow' || ((raw && raw.summary) || []).some((s) => s.metric === 'max_air_temperature_rise')), // forced air reads no heat
      ...Object.values(input.upstream || {}).flatMap((u) => u.unused || [])], warnings: [...assumedFor(analysisId, input.setup.assumed).map((a) => `ASSUMED: ${a.text}`), ...input.setup.warnings] });
    validateResult(res, Object.fromEntries(input.bodies.map((b) => [b.name, { vertices: b.positions.length / 3, triangles: b.indices.length / 3 }])));
    await cache.put(hash, res);
    return { ...res, cached: false, seconds: (Date.now() - t0) / 1000 };
  }

  /**
   * Check rows for every declared analysis check in the project. With `run: true` missing results are computed, spending
   * `budget.left` seconds (a shared { left } object; the design loop passes its analysisSeconds cap this way).
   */
  async function rows(P, build, { run: doRun = false, signal, budget } = {}) {
    const out = [];
    const limits = (P.analysis && P.analysis.conditions && P.analysis.conditions.limits) || {};
    for (const { ext, item } of declared(P)) {
      const checks = item.checks || [];
      if (!checks.length && !item.flags) continue;
      const row = (c, o) => ({ id: `${ext}:${item.id}:${c.id}`, label: c.label, ext, analysis: item.id, items: [], ...o });
      let res = null, problem = null, skipped = null;
      try {
        if (!build || !(build.bodies || []).length) throw new Error('no built body');
        const { hash } = await prepare(P, build, ext, item.id);
        res = await cache.get(hash);
        if (!res && doRun) {
          if (budget && budget.left <= 0) skipped = `skipped: the analysis time budget is used up`;
          else { const r = await run(P, build, ext, item.id, { signal, timeoutMs: budget ? Math.max(1000, budget.left * 1000) : undefined }); if (budget) budget.left -= r.seconds || 0; res = r; }
        }
      } catch (e) { problem = String(e.message || e); }
      if (item.flags) {
        // risk flags join the scorecard (spec 4A): high flags gate unless their confidence is low; experimental never gates; no result is an advisory "not run"
        const label = item.label;
        if (problem) out.push(row({ id: 'risk', label: `${label}: risk flags` }, { id: `${ext}:${item.id}:risk`, severity: (item.validity || 'estimate') === 'experimental' ? 'advisory' : 'hard', pass: false, detail: `analysis could not run: ${problem}`, validity: item.validity || 'estimate' }));
        else out.push(...flagRows(res, { ext, analysis: item.id, label }));
      }
      for (const c of checks) {
        const key = `${ext}:${item.id}:${c.id}`, limit = limits[key] ?? c.limit;
        if (problem) { out.push(row(c, { severity: (item.validity || 'estimate') === 'experimental' ? 'advisory' : 'hard', pass: false, detail: `analysis could not run: ${problem}`, validity: item.validity || 'estimate' })); continue; }
        if (!res) { out.push(row(c, { severity: 'advisory', pass: false, detail: skipped || 'not run yet (Analyze > Run)', validity: item.validity || 'estimate' })); continue; }
        if ((res.na || []).includes(c.id)) continue; // does not apply to this run (informational there): no row, so a passive case shows no failed forced-flow check
        if (res.invalid) { out.push(row(c, { severity: 'advisory', pass: false, detail: `not a valid result: ${res.invalid}`, validity: res.validity })); continue; }
        const m = res.summary.find((s) => s.metric === c.metric);
        if (!m) { out.push(row(c, { severity: 'hard', pass: false, detail: `the result has no metric "${c.metric}"`, validity: res.validity })); continue; }
        out.push(row(c, checkOutcome(c, m, limit, res)));
      }
    }
    return out;
  }

  /** Summary rows of the results that match the current design, for the critic and the scorecard. Never the fields. */
  async function summaries(P, build) {
    const out = [];
    for (const { ext, item } of declared(P)) {
      try { const { hash } = await prepare(P, build, ext, item.id); const r = await cache.get(hash); if (r) out.push(summaryOf(r)); } catch (_) { /* no build yet */ }
    }
    return out;
  }

  /**
   * The flag results that match the current design, for the risk register and the design loop: one entry per analysis that carries risk flags and has a cached
   * result for these very inputs. Nothing is run (the register never starts an analysis behind the user's back); no fields, only the flags and the warnings.
   */
  async function flagEntries(P, build) {
    const out = [];
    for (const { ext, item } of declared(P)) {
      if (!item.flags) continue;
      try {
        const { hash } = await prepare(P, build, ext, item.id); const res = await cache.get(hash);
        if (res && !res.invalid && Array.isArray(res.flags)) out.push({ ext, analysis: item.id, key: `${ext}/${item.id}`, label: item.label, validity: res.validity, flags: res.flags, warnings: res.warnings || [] });
      } catch (_) { /* no build yet */ }
    }
    return out;
  }

  /**
   * The stored result of one analysis for these very inputs, or null. This is the only way to ask what an analysis said about a design: there is no "latest
   * result", because the latest one may belong to an earlier version of the design or to another project.
   */
  async function current(P, build, ext, id) {
    if (!build || !(build.bodies || []).length || !find(P, ext, id)) return null;
    try { return (await cache.get((await prepare(P, build, ext, id)).hash)) || null; } catch (_) { return null; }
  }
  /** The same for every analysis of the project: Map `<ext>/<analysis>` -> result. */
  async function currentAll(P, build) {
    const out = new Map(); for (const { ext, item } of declared(P)) { const r = await current(P, build, ext, item.id); if (r) out.set(`${ext}/${item.id}`, r); }
    return out;
  }

  return { run, rows, summaries, flagEntries, declared, current, currentAll };
}
