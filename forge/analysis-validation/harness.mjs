// Validation harness for analyses (docs/EXTENSIONS_SPEC.md section 3.5).
//   node analysis-validation/harness.mjs [--json out.json] [--md out.md] [--only <part of a case file name>] [--slow] [--reference-dir <dir>]
//   npm run test:analysis
// A case file names an analysis (and the package folder that provides it), then lists cases: a design (features and materials, built
// through typed ops and the real kernel), and the expected values with an explicit tolerance and the reference they come from.
// Every case runs through the real runner and a real package Worker. A case that misses its tolerance FAILS the run (exit 1); the
// tolerance is never adjusted here. An analysis that returns validity "validated" must pass every one of its cases, or the run fails.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import Module from 'manifold-3d';
import { build } from '../../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, migrate } from '../../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../../packages/core/src/ext/registry.js';
import { ExtHost } from '../../packages/core/src/ext/host.js';
import { ExtApi } from '../../packages/core/src/ext/api.js';
import { createAnalysisRunner } from '../src/analysis/runner.js';
import { prepareInput } from '../../packages/core/src/analysis/setup.js';
import { createResultCache, memoryStore as memResults } from '../src/analysis/cache.js';
import { packDir } from '../tools/pack-ext.mjs';
import { referenceRequest, inputsHash } from './reference-inputs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };

/** Compare one computed value with its expectation. Exactly one of tol.rel / tol.abs. */
export function compareValue(got, want, tol) {
  const keys = Object.keys(tol || {});
  if (keys.length !== 1 || !['rel', 'abs'].includes(keys[0]) || !(tol[keys[0]] >= 0)) throw new Error('a tolerance must be exactly one of { rel } or { abs }, a non-negative number');
  const err = Math.abs(got - want);
  if (tol.rel != null) return { error: want === 0 ? err : err / Math.abs(want), limit: tol.rel, pass: err <= tol.rel * Math.abs(want), mode: 'rel' };
  return { error: err, limit: tol.abs, pass: err <= tol.abs, mode: 'abs' };
}

export function lintCaseFile(file) {
  const problems = [];
  if (!file.analysis || !file.package) problems.push('needs "analysis" and "package"');
  const ids = new Set();
  for (const c of file.cases || []) {
    if (ids.has(c.id)) problems.push(`duplicate case id ${c.id}`); ids.add(c.id);
    if (!c.reference) problems.push(`${c.id}: every case states its reference (analytic derivation or source)`);
    if (c.validates !== undefined && !(typeof c.validates === 'string' && /^[a-z][a-z0-9-]*$/.test(c.validates))) problems.push(`${c.id}: validates names the one mode of the analysis this case gates (a lower-case word such as "forced" or "natural")`);
    if (c.kind === 'function' || c.kind === 'core') {
      if (c.kind === 'core' && !(c.setup && (c.setup.features || []).length)) problems.push(`${c.id}: a core case needs a setup with features`);
      if (c.expectedDivergence !== undefined && !(typeof c.expectedDivergence === 'string' && c.expectedDivergence.length > 20)) problems.push(`${c.id}: expectedDivergence is a sentence that says why (the tolerance stays; the case still does not count as a pass)`);
      if (!(c.calls || []).length) problems.push(`${c.id}: no calls`);
      for (const k of c.calls || []) { if (!k.fn) problems.push(`${c.id}: a call needs "fn"`); try { compareValue(0, 0, k.tol); } catch (er) { problems.push(`${c.id}/${k.fn}: ${er.message}`); } }
      continue;
    }
    if (c.kind === 'compare') {
      if (!(c.a && c.a.metric && c.b && c.b.analysis && c.b.package && c.b.metric)) problems.push(`${c.id}: a compare case needs a.metric and b.{analysis,package,metric}`);
      try { compareValue(0, 0, c.tol); } catch (er) { problems.push(`${c.id}: ${er.message}`); }
      if (c.expectedDivergence !== undefined && !(typeof c.expectedDivergence === 'string' && c.expectedDivergence.length > 20)) problems.push(`${c.id}: expectedDivergence is a sentence that says why (the tolerance stays; the case still does not count as a pass)`);
      continue;
    }
    if (c.expectedDivergence !== undefined && !(typeof c.expectedDivergence === 'string' && c.expectedDivergence.length > 20)) problems.push(`${c.id}: expectedDivergence is a sentence that says why (the tolerance stays; the case still does not count as a pass)`);
    if (c.kind === 'reference') {
      if (!c.referenceFile) problems.push(`${c.id}: a reference case names its referenceFile`);
      for (const e of c.expect || []) { if (!e.refKey) problems.push(`${c.id}/${e.metric}: a reference expectation names its refKey`); try { compareValue(0, 0, e.tol); } catch (er) { problems.push(`${c.id}/${e.metric}: ${er.message}`); } }
      continue;
    }
    if (!(c.expect || []).length) problems.push(`${c.id}: no expectations`);
    for (const e of c.expect || []) { try { compareValue(0, 0, e.tol); } catch (er) { problems.push(`${c.id}/${e.metric}: ${er.message}`); } }
  }
  return problems;
}

export function projectFor(c) {
  const ops = (c.setup.features || []).map((f) => ({ op: 'add_feature', feature: f }));
  let P = applyOps(migrate(emptyProject()), ops).project;
  const mats = Object.entries(c.setup.materials || {}).map(([body, material]) => ({ op: 'set_body_material', body, material }));
  if (mats.length) P = applyOps(P, mats).project;
  if (c.setup.pcb) { P.pcb = { ...P.pcb, ...c.setup.pcb }; }
  const cops = [];
  for (const m of c.setup.customMaterials || []) cops.push({ op: 'set_material', material: m });
  for (const [body, material] of Object.entries(c.setup.customAssign || {})) cops.push({ op: 'set_body_material', body, material });
  const cn = c.setup.conditions || {};
  if (cn.ambient) cops.push({ op: 'set_ambient', ambient: cn.ambient });
  if (cn.duty) cops.push({ op: 'set_duty', duty: cn.duty });
  for (const joint of c.setup.joints || []) cops.push({ op: 'set_joint', joint });
  for (const list of ['heat', 'mounts', 'loads']) for (const item of cn[list] || []) cops.push({ op: 'set_condition', list, item });
  if (cops.length) P = applyOps(P, cops).project;
  if (c.setup.ext) P.ext = { ...(P.ext || {}), ...c.setup.ext };
  return P;
}

// `referenceDir` (CLI --reference-dir): read the data files of `reference` cases from this folder (by file name) instead of
// analysis-validation/reference/. The CI job with a real Elmer uses it for a reference it has just produced and does not commit.
export async function runValidation({ caseFiles, wasm, log = () => {}, referenceDir = null }) {
  wasm = wasm || await Module(); if (!wasm.__ready) { wasm.setup(); wasm.__ready = true; }
  const rows = [], summary = [];
  const registry = new ExtRegistry({ store: memoryStore() });
  let current = { P: null, build: null };
  const api = new ExtApi({ getProject: () => current.P, getBuild: () => current.build, isEnabled: () => true, onOverlay: () => {} });
  const host = new ExtHost({ createWorker: nodeWorker, api });
  const runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) });
  const scopeOf = new Map(); // file name -> { cases, passed: ids of the cases that passed, claims: the `validates` scope (null when none) of each case whose run returned "validated" }
  try {
    for (const file of caseFiles) {
      const problems = lintCaseFile(file.data);
      if (problems.length) { rows.push({ file: file.name, case: '(file)', metric: '-', reference: '', computed: '-', error: '-', tolerance: '-', pass: false, note: problems.join('; ') }); continue; }
      const [ext, analysisId] = file.data.analysis.split('/');
      const pkgPath = path.resolve(ROOT, file.data.package);
      if (!registry.get(ext)) await registry.install(await packDir(pkgPath));
      const stats = { file: file.name, analysis: file.data.analysis, cases: 0, passed: 0, validity: new Set() };
      const scope = { cases: file.data.cases, passed: new Set(), claims: new Set() }; scopeOf.set(file.name, scope);
      for (let c of file.data.cases) {
        stats.cases++; let casePass = true;
        const noteValidity = (v) => { stats.validity.add(v); if (v === 'validated') scope.claims.add(typeof c.validates === 'string' ? c.validates : null); };
        const fail = (metric, note, extra = {}) => { casePass = false; rows.push({ file: file.name, case: c.id, metric, reference: c.reference, computed: '-', error: '-', tolerance: '-', pass: false, note, ...extra }); };
        if (c.kind === 'function' || c.kind === 'core') {
          let built = null;
          try {
            const core = {}; const src = fs.readFileSync(path.join(pkgPath, 'main.js'), 'utf8').replace(/^export /gm, '');
            new Function('__core', src)(core);
            let input = null;
            if (c.kind === 'core') { const P = projectFor(c); P.extensions = [{ id: ext, name: registry.get(ext).manifest.name, version: registry.get(ext).manifest.version, enabled: true }]; built = build(P, wasm); input = prepareInput(P, built); }
            for (const k of c.calls) {
              const args = (k.args || []).map((a) => (a === '$input' ? input : a));
              const [fnName, ...sel] = k.fn.split('.'); let got = core[fnName](...args); if (got && typeof got.validity === 'string') noteValidity(got.validity); for (const key of sel) got = got[key]; got *= k.mul ?? 1; const r = compareValue(got, k.value, k.tol), pass = r.pass && Number.isFinite(got);
              if (!pass) casePass = false;
              rows.push({ file: file.name, case: c.id, metric: k.metric || k.fn, reference: c.reference, unit: k.unit || '', expected: k.value, computed: got, error: r.error, tolerance: r.mode === 'rel' ? `${(r.limit * 100).toPrecision(3)} %` : `${r.limit} ${k.unit || ''}`, errorText: r.mode === 'rel' ? `${(r.error * 100).toPrecision(3)} %` : `${r.error.toPrecision(3)} ${k.unit || ''}`, pass });
            }
          } catch (e) { fail('(run)', String(e.message || e)); } finally { if (built) built.dispose(); }
          if (casePass) { stats.passed++; scope.passed.add(c.id); }
          continue;
        }
        if (c.kind === 'compare') {
          try {
            const [extB, idB] = c.b.analysis.split('/');
            if (!registry.get(extB)) await registry.install(await packDir(path.resolve(ROOT, c.b.package)));
            const P = projectFor(c), entry = (id) => ({ id, name: registry.get(id).manifest.name, version: registry.get(id).manifest.version, enabled: true });
            P.extensions = [entry(ext), entry(extB)];
            const built = build(P, wasm); current = { P, build: built };
            let ra, rb;
            try { ra = await runner.run(P, built, ext, analysisId, { force: true, timeoutMs: 300000 }); rb = await runner.run(P, built, extB, idB, { force: true, timeoutMs: 300000 }); } finally { built.dispose(); }
            noteValidity(ra.validity);
            const amb = P.analysis.conditions.ambient.temperature_K - 273.15, get = (r, m) => (r.summary.find((x) => x.metric === m) || {}).value;
            const va = get(ra, c.a.metric), vb = get(rb, c.b.metric);
            if (!Number.isFinite(va) || !Number.isFinite(vb)) fail(c.a.metric, `a metric is missing (A: ${va}, B: ${vb})`);
            else {
              const want = vb - amb, got = va - amb, r = compareValue(got, want, c.tol), pass = r.pass;
              if (!pass) casePass = false;
              rows.push({ file: file.name, case: c.id, metric: `${c.a.metric} rise above ambient`, reference: c.reference, unit: 'K', expected: want, computed: got, error: r.error, tolerance: `${(r.limit * 100).toPrecision(3)} %`, errorText: `${(r.error * 100).toPrecision(3)} %`, pass, diverges: !pass && !!c.expectedDivergence, note: `${ext.split('.').pop()} ${va.toFixed(2)} C vs ${extB.split('.').pop()} ${vb.toFixed(2)} C, ambient ${amb.toFixed(1)} C` });
            }
            for (const m of c.info || []) { const ia = get(ra, m), ib = get(rb, m); if (Number.isFinite(ia) && Number.isFinite(ib)) rows.push({ file: file.name, case: c.id, metric: `${m} (info, not asserted)`, reference: c.reference, unit: 'C', expected: ib, computed: ia, error: '-', tolerance: '-', errorText: `${(100 * Math.abs((ia - amb) - (ib - amb)) / Math.max(Math.abs(ib - amb), 1e-9)).toPrecision(3)} % of rise`, pass: true, info: true }); }
          } catch (e) { fail('(run)', String(e.message || e)); }
          if (casePass) { stats.passed++; scope.passed.add(c.id); }
          continue;
        }
        let expect = c.expect, refInputs = null;
        if (c.kind === 'reference') {
          const refPath = referenceDir ? path.resolve(referenceDir, path.basename(c.referenceFile)) : path.resolve(ROOT, c.referenceFile);
          if (!fs.existsSync(refPath)) {
            rows.push({ file: file.name, case: c.id, metric: '(all)', reference: c.reference, computed: '-', error: '-', tolerance: '-', pass: false, skipped: true, note: `skipped: needs runner (reference file ${referenceDir ? refPath : c.referenceFile} not found)` });
            continue;
          }
          let ref; try { ref = JSON.parse(fs.readFileSync(refPath, 'utf8')); } catch (e) { fail('(reference)', `cannot read ${c.referenceFile}: ${e.message}`); continue; }
          if (!ref || typeof ref !== 'object' || !ref.values || !ref.source) { fail('(reference)', `${c.referenceFile} needs "source" and "values"`); continue; }
          expect = c.expect.map((e) => ({ ...e, value: ref.values[e.refKey] }));
          if (expect.some((e) => !Number.isFinite(e.value))) { fail('(reference)', `${c.referenceFile} has no number for ${expect.filter((e) => !Number.isFinite(e.value)).map((e) => e.refKey).join(', ')}`); continue; }
          if (ref.setup) c = { ...c, setup: { ...c.setup, ...ref.setup } };
          if (ref.source.inputs_hash) refInputs = { hash: ref.source.inputs_hash, kind: ref.source.request_kind || 'thermal' };
        }
        try {
          const P = projectFor(c);
          P.extensions = [{ id: ext, name: registry.get(ext).manifest.name, version: registry.get(ext).manifest.version, enabled: true }];
          const built = build(P, wasm); current = { P, build: built };
          // a reference that names its inputs (RN-2) must have been made for exactly this case's inputs: otherwise it is stale
          if (refInputs) { let got; try { got = inputsHash(referenceRequest(refInputs.kind, P, built, {}, c).req); } catch (e) { got = `(could not be computed: ${e.message})`; } if (got !== refInputs.hash) { built.dispose(); throw new Error(`stale reference: ${c.referenceFile} answers inputs ${refInputs.hash.slice(0, 16)}, this case now builds inputs ${String(got).slice(0, 16)}; make the reference again (tools/make-reference.mjs)`); } }
          let res;
          try { res = await runner.run(P, built, ext, analysisId, { force: true, timeoutMs: 300000 }); } finally { built.dispose(); }
          noteValidity(res.validity);
          if (c.expectValidity && res.validity !== c.expectValidity) fail('validity', `expected validity "${c.expectValidity}", got "${res.validity}"`);
          for (const e of expect) {
            const m = res.summary.find((s) => s.metric === e.metric);
            if (!m) { fail(e.metric, 'the result has no such metric'); continue; }
            const pairs = e.where ? e.where.map((w, i) => [`${e.metric}.${'xyz'[i]}`, m.where ? m.where[i] : NaN, w]) : [[e.metric, m.value, e.value]];
            for (const [name, got, want] of pairs) {
              const r = compareValue(got, want, e.tol), pass = r.pass && Number.isFinite(got);
              if (!pass) casePass = false;
              rows.push({ file: file.name, case: c.id, metric: name, reference: c.reference, unit: e.unit || m.unit, expected: want, computed: got, error: r.error, tolerance: r.mode === 'rel' ? `${(r.limit * 100).toPrecision(3)} %` : `${r.limit} ${e.unit || m.unit}`, errorText: r.mode === 'rel' ? `${(r.error * 100).toPrecision(3)} %` : `${r.error.toPrecision(3)} ${e.unit || m.unit}`, pass });
            }
          }
          for (const re of c.expectWarnings || []) if (!res.warnings.some((w) => new RegExp(re).test(w))) fail('warning', `expected a warning matching /${re}/; got ${JSON.stringify(res.warnings)}`);
        } catch (e) { fail('(run)', String(e.message || e)); }
        if (casePass) { stats.passed++; scope.passed.add(c.id); }
      }
      stats.validity = [...stats.validity];
      summary.push(stats);
    }
  } finally { host.stopAll(); }
  // a case that declares expectedDivergence (any kind): its missed rows are reported as DIVERGES (not a pass, does not fail the run, blocks "validated").
  // Only number rows: a run that crashed, a broken or STALE reference file (metric "(run)", "(reference)") still FAILS (CX-9).
  for (const file of caseFiles) for (const c of file.data.cases || []) {
    if (!c.expectedDivergence || c.kind === 'compare') continue;
    for (const r of rows) if (r.file === file.name && r.case === c.id && !r.pass && !r.skipped && !r.info && !String(r.metric).startsWith('(')) { r.diverges = true; r.note = c.expectedDivergence; }
  }
  // an analysis may only claim "validated" if every one of its cases passes (a skipped, failing or diverging case blocks it), with one exception:
  // a case that declares `validates: "<mode>"` gates only that mode of the analysis, so it does not block a claim made only by cases scoped to
  // other modes (A5, owner's decision 20 Dec 2026: forced flow is validated for its OpenFOAM case, natural convection has no reference yet).
  // A claim made by any unscoped case is a claim for the whole analysis: then every case gates it, scoped or not, as before.
  for (const s of summary) {
    if (!s.validity.includes('validated')) continue;
    const sc = scopeOf.get(s.file), modes = [...sc.claims], scoped = modes.length > 0 && modes.every((m) => typeof m === 'string');
    const exempt = sc.cases.filter((c) => scoped && typeof c.validates === 'string' && !modes.includes(c.validates));
    const blocking = sc.cases.filter((c) => !sc.passed.has(c.id) && !exempt.includes(c)), gating = sc.cases.length - exempt.length;
    if (blocking.length) rows.push({ file: s.file, case: '(rule)', metric: 'validity', reference: 'docs/EXTENSIONS_SPEC.md 3.3', computed: '-', error: '-', tolerance: '-', pass: false, note: scoped ? `${s.analysis} returns "validated" for ${modes.join(', ')} but ${blocking.length} of the ${gating} cases that gate it do not pass (${blocking.map((c) => c.id).join(', ')})` : `${s.analysis} returns "validated" but ${blocking.length} of ${s.cases} cases do not pass` });
    else if (exempt.some((c) => !sc.passed.has(c.id))) rows.push({ file: s.file, case: '(rule)', metric: 'validity scope (info, not asserted)', reference: 'docs/EXTENSIONS_SPEC.md 3.3', computed: '-', error: '-', tolerance: '-', pass: true, info: true, note: `${s.analysis} returns "validated" for ${modes.join(', ')} only; every one of the ${gating} cases that gate it passes, and ${exempt.filter((c) => !sc.passed.has(c.id)).map((c) => `${c.id} (scoped to ${c.validates})`).join(', ')} does not gate it` });
  }
  return { rows, summary, pass: rows.every((r) => r.pass || r.skipped || r.diverges) };
}

const f = (v) => (typeof v === 'number' ? +v.toPrecision(6) : v);
export function renderTable({ rows, summary }) {
  const lines = ['| Case | Metric | Reference | Expected | Computed | Error | Tolerance | Result |', '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.case} | ${r.metric} | ${(r.reference || '').replace(/\|/g, '/').slice(0, 70)} | ${r.expected == null ? '' : `${f(r.expected)} ${r.unit || ''}`} | ${r.computed === '-' ? '-' : `${f(r.computed)} ${r.unit || ''}`} | ${r.errorText || r.error} | ${r.tolerance} | ${r.skipped ? 'SKIPPED (not a pass): ' + r.note : r.info ? 'INFO' + (r.note ? ': ' + r.note : '') : r.pass ? 'PASS' + (r.note ? ' (' + r.note + ')' : '') : r.diverges ? 'DIVERGES (documented expected divergence, NOT a pass): ' + r.note : 'FAIL' + (r.note ? ': ' + r.note : '')} |`);
  lines.push('', ...summary.map((s) => `- ${s.analysis}: ${s.passed} of ${s.cases} cases pass; result validity ${s.validity.join(', ')}`));
  const asserted = rows.filter((r) => !r.skipped && !r.info), div = asserted.filter((r) => !r.pass && r.diverges).length, bad = asserted.filter((r) => !r.pass && !r.diverges).length, skipped = rows.filter((r) => r.skipped).length;
  lines.push('', `**${asserted.length - bad - div} of ${asserted.length} checks pass${bad ? `, ${bad} FAIL` : ''}${div ? `, ${div} DIVERGE (documented, tolerance unchanged, not passes)` : ''}${skipped ? `; ${skipped} case(s) SKIPPED (needs runner), not counted as passes` : ''}.**`);
  return lines.join('\n');
}

/** The default cases (`cases/`), or with `slow` the cases in `slow/` that take minutes (run on demand: npm run test:analysis:slow). */
export function loadCaseFiles(only, slow = false) {
  const dir = path.join(HERE, slow ? 'slow' : 'cases');
  return fs.readdirSync(dir).filter((n) => n.endsWith('.json') && (!only || n.includes(only))).sort().map((n) => ({ name: n, data: JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const caseFiles = loadCaseFiles(arg('--only'), process.argv.includes('--slow'));
  if (!caseFiles.length) { console.error('no case files found'); process.exit(2); }
  const out = await runValidation({ caseFiles, referenceDir: arg('--reference-dir') });
  const md = renderTable(out);
  console.log(md);
  if (arg('--md')) fs.writeFileSync(arg('--md'), md + '\n');
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(out, null, 1));
  process.exit(out.pass ? 0 : 1);
}
