// OpenFOAM (steady incompressible flow: blockMesh, snappyHexMesh, simpleFoam with k-omega SST or laminar), run as separate processes
// (GPL, never linked). Written in A5 against stub scripts; COMMISSIONED in CX-10 against a real OpenFOAM (ESI v1912, Ubuntu 24.04's
// `openfoam` package, pinned in CI by runner/ci/install-openfoam.sh). The flow through each plane is measured by the runner from the
// mesh and the face flux (lib/foamread.mjs), with the air going each way along the plane's normal kept apart. A mesh study solves a
// second, finer mesh and compares every plane's net flow (the runner's 2 % rule). `chtMultiRegionFoam` (conjugate heat transfer,
// natural convection) is NOT implemented.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../lib/gmsh.mjs';
import { foamFiles, metreStl, flowBox, SAMPLE_EVERY, SAMPLES } from '../lib/foamcase.mjs';
import { readCase, cutFlux, patchFluxes, phiAt, timeDirs } from '../lib/foamread.mjs';
import { findOnPath, STUDY_FACTOR } from './common.mjs';
import { compareStudy } from '../lib/post.mjs';

const PROGRAMS = ['blockMesh', 'snappyHexMesh', 'simpleFoam'];
export const FLOW_STUDY_TOL = { default: 0.02 }; // the runner's existing study rule (2 %), applied to every plane's net flow
const bin = (config, name) => { const dir = config.openfoamBin; return dir ? path.join(dir, name) : findOnPath(name); };
/** The OpenFOAM project folder (its etc/ holds controlDict and the defaults the programs read): the configured one, WM_PROJECT_DIR, or Ubuntu's. */
export function projectDir(config, env = process.env) {
  if (config.openfoamDir) return config.openfoamDir;
  if (env.WM_PROJECT_DIR) return env.WM_PROJECT_DIR;
  for (const d of ['/usr/share/openfoam', '/usr/lib/openfoam/openfoam']) if (fs.existsSync(path.join(d, 'etc', 'controlDict'))) return d;
  return '';
}

/** The plane of a job as a cut in metres. The box is open along the normal's axes: only cells next to the plane count anyway. */
export function planeCut(p) {
  const len = Math.hypot(...p.normal), u = p.normal.map((v) => v / len), b = p.bounds_mm.map((v) => v * 1e-3);
  for (let k = 0; k < 3; k++) if (Math.abs(u[k]) > 1e-9) { b[2 * k] = -Infinity; b[2 * k + 1] = Infinity; }
  return { point: p.point_mm.map((v) => v * 1e-3), normal: u, bounds: b };
}

/**
 * Rows of a solved case: for each plane the net flow and the air crossing it each way (L/s), and the continuity check. When simpleFoam
 * met its residual targets the last iteration is read. Otherwise the last SAMPLES samples (every SAMPLE_EVERY iterations) are read and
 * averaged, and the solve counts as SETTLED only if every plane's net flow stayed within SETTLE_SPREAD of its mean over them (a wake
 * that keeps the residuals up while the flows no longer change). `steady` is converged or settled; a reference needs it.
 */
export const SETTLE_SPREAD = 0.005;
export function flowSummary(dir, job, info) {
  const C = readCase(dir), summary = [], warnings = [], planes = job.flow.planes || [];
  const times = timeDirs(dir).filter((t) => parseFloat(t) > 0), use = info.converged ? [C.time] : times.slice(-SAMPLES);
  const samples = use.map((t) => (t === C.time ? C : phiAt(dir, C, t))), pf = patchFluxes(dir, C), qin = -(pf.inlet || 0), qout = pf.outlet || 0, qs = pf.sides || 0;
  let settled = !info.converged && use.length >= SAMPLES, worst = 0;
  for (const p of planes) {
    const cut = planeCut(p), rs = samples.map((S) => cutFlux(S, cut)), mean = (k) => rs.reduce((a, r) => a + r[k], 0) / rs.length;
    const net = mean('net'), nets = rs.map((r) => r.net), spread = (Math.max(...nets) - Math.min(...nets)) / Math.max(Math.abs(net), 1e-3 * Math.abs(qin), 1e-30);
    worst = Math.max(worst, spread); if (spread > SETTLE_SPREAD) settled = false;
    if (!rs[rs.length - 1].faces) warnings.push(`Plane "${p.id}": no cell face of the mesh crosses it inside its bounds (it lies in a solid, or outside the air); its flow is reported as 0.`);
    summary.push({ metric: `plane_${p.id}_flow`, value: net * 1000, unit: 'L/s' }, { metric: `plane_${p.id}_forward`, value: mean('forward') * 1000, unit: 'L/s' }, { metric: `plane_${p.id}_backward`, value: mean('backward') * 1000, unit: 'L/s' }, { metric: `plane_${p.id}_faces`, value: rs[rs.length - 1].faces, unit: '' }, { metric: `plane_${p.id}_spread`, value: spread, unit: '' });
  }
  const imbalance = Math.abs(qin - qout - qs) / Math.max(Math.abs(qin), 1e-30);
  summary.push({ metric: 'inlet_speed', value: job.flow.speed_ms, unit: 'm/s' }, { metric: 'inlet_flow', value: qin * 1000, unit: 'L/s' }, { metric: 'outlet_flow', value: qout * 1000, unit: 'L/s' }, { metric: 'sides_flow', value: qs * 1000, unit: 'L/s' }, { metric: 'continuity_error', value: imbalance, unit: '' });
  summary.push({ metric: 'mesh_cells', value: C.nCells, unit: '' }, { metric: 'mesh_size', value: info.cell_mm, unit: 'mm' }, { metric: 'iterations', value: +C.time, unit: '' }, { metric: 'converged', value: info.converged ? 1 : 0, unit: '' }, { metric: 'settled', value: settled ? 1 : 0, unit: '' }, { metric: 'steady', value: info.converged || settled ? 1 : 0, unit: '' }, { metric: 'samples', value: use.length, unit: '' });
  if (imbalance > 1e-3) warnings.push(`The air in and out of the box differ by ${(100 * imbalance).toFixed(2)} % (inlet ${(qin * 1000).toFixed(3)}, outlet ${(qout * 1000).toFixed(3)}, sides ${(qs * 1000).toFixed(3)} L/s).`);
  if (!info.converged) warnings.push(settled ? `simpleFoam did not reach its residual targets in ${C.time} iterations, but every plane's flow stayed within ${(100 * worst).toFixed(2)} % (limit ${100 * SETTLE_SPREAD} %) over the last ${use.length} samples, ${SAMPLE_EVERY} iterations apart; their mean is reported.` : `NOT STEADY: simpleFoam did not reach its residual targets in ${C.time} iterations and the planes' flows moved by up to ${(100 * worst).toFixed(2)} % over the last ${use.length} samples (limit ${100 * SETTLE_SPREAD} % over ${SAMPLES}); the mean is reported, but it is not a steady answer.`);
  return { summary, warnings };
}

export const openfoam = {
  id: 'openfoam', label: 'OpenFOAM (flow, simpleFoam)', kinds: ['flow'], real: true,
  async available(config) {
    const miss = PROGRAMS.filter((p) => { const b = bin(config, p); return !b || (config.openfoamBin && !fs.existsSync(b)); });
    if (miss.length) return { ok: false, reason: `not found: ${miss.join(', ')} (set ALLOY_RUNNER_OPENFOAM_BIN to the folder that holds them, or use an image that has OpenFOAM)`, programs: PROGRAMS.filter((p) => !miss.includes(p)) };
    const pd = projectDir(config);
    if (!pd) return { ok: false, reason: 'the OpenFOAM project folder (with etc/controlDict) was not found: set ALLOY_RUNNER_OPENFOAM_DIR or WM_PROJECT_DIR', programs: PROGRAMS };
    return { ok: true, programs: PROGRAMS, project_dir: pd, version: 'unknown (not queried; CI records the pinned package)' };
  },
  async run(job, ctx) {
    const cfg = ctx.config, env = { WM_PROJECT_DIR: projectDir(cfg) }, bodies = job.bodies;
    const solveAt = async (h, sub, lo, hi) => {
      const dir = path.join(ctx.dir, `case${sub ? '-' + sub : ''}`); fs.mkdirSync(dir, { recursive: true });
      ctx.stage(`writing the OpenFOAM case (${+h.toPrecision(3)} mm)`);
      const { files, info } = foamFiles(job, bodies, { h });
      for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); }
      fs.mkdirSync(path.join(dir, 'constant', 'triSurface'), { recursive: true }); bodies.forEach((b, i) => fs.writeFileSync(path.join(dir, 'constant', 'triSurface', `body_${i}.stl`), metreStl(b.bytes)));
      const p = (f) => ctx.progress(lo + (hi - lo) * f);
      const step = async (name, args, f0, f1, onLine) => {
        ctx.stage(name); const exe = bin(cfg, name); let r;
        try { r = await run(exe, args, { cwd: dir, signal: ctx.signal, onLine, env }); } catch (e) { if (e.code === 'ENOENT') throw Object.assign(new Error(`${name} was not found`), { code: 'NO_SOLVER' }); throw e; }
        fs.writeFileSync(path.join(dir, `log.${name}`), r.out);
        if (r.code !== 0 || /FOAM FATAL (IO )?ERROR/.test(r.out)) throw new Error(`${name} failed (exit ${r.code}): ${r.out.split('\n').filter((l) => /FATAL|ERROR|cannot|not found/i.test(l)).slice(-3).join(' | ') || r.out.trim().split('\n').slice(-3).join(' | ')}`);
        p(f1); return r;
      };
      await step('blockMesh', [], 0, 0.05); const sn = await step('snappyHexMesh', ['-overwrite'], 0.05, 0.2);
      if (!/Finished meshing without any errors/.test(sn.out)) ctx.log('snappyHexMesh did not report "Finished meshing without any errors"');
      let last = 0, converged = false;
      await step('simpleFoam', [], 0.2, 0.95, (l) => { const m = /^Time = (\d+)/.exec(l); if (m) { last = +m[1]; p(0.2 + 0.75 * Math.min(1, last / info.iterations)); } if (/SIMPLE solution converged in/.test(l)) converged = true; });
      ctx.stage('measuring the planes');
      const out = flowSummary(dir, job, { ...info, converged }), steady = out.summary.find((m) => m.metric === 'steady').value === 1;
      return { ...out, info: { ...info, converged, steady, case: path.basename(dir) }, h };
    };
    const h = job.options.mesh_size_mm > 0 ? job.options.mesh_size_mm : Math.max(flowBox(bodies, job.flow).size / 48, 0.25);
    const first = await solveAt(h, job.options.mesh_study ? 'a' : '', 0, job.options.mesh_study ? 0.4 : 1);
    const warnings = [...first.warnings];
    let study = null;
    if (job.options.mesh_study) {
      const hFine = +(h / STUDY_FACTOR).toPrecision(3); ctx.log(`mesh study: second solve at ${hFine} mm`);
      const second = await solveAt(hFine, 'b', 0.4, 1);
      study = compareStudy({ summary: first.summary, h }, { summary: second.summary, h: hFine }, (job.flow.planes || []).map((q) => `plane_${q.id}_flow`), FLOW_STUDY_TOL);
      study.converged_solvers = [first.info.steady, second.info.steady]; // steady: residual targets met, or the planes settled (flowSummary)
      study.second = second.summary.filter((s) => /^plane_|^mesh_cells$|^continuity_error$|^iterations$/.test(s.metric));
      warnings.push(...second.warnings.map((w) => `Mesh study (${hFine} mm): ${w}`));
    }
    return { summary: first.summary, vtu: null, warnings, info: { ...first.info, solver: 'openfoam simpleFoam' }, study };
  },
};
