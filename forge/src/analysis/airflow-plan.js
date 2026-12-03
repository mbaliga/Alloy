// What Airflow will do with the time limit, said BEFORE a run so a person is never handed a normal-looking "0 L/s". A mirror of the
// resolution planner in analysis/airflow/package-main.js (autoPlan); test_airflow_plan.mjs fails if the two drift apart. Pure.
//
//   airflowPreflight({ bodies:[{bbox:{min,max}}], project, settings, gpu }) -> null | { cap, needSeconds, capNeed, hNeed, minWidth, text }
// null: nothing to say (always so in the default fast mode, which sizes the grid to the time limit and never refuses; only 'More detail (slower)' can need more time) (the vents are seen within the time limit, or the vents or the mode are not known). Otherwise the settings to
// apply with one tap are { max_seconds: capNeed }.

const LBM_RATE = { cpuNatural: 3.9e6, cpuForced: 8e6, gpu: 2e8 };
const STEP_DIV = (natural, free) => 0.04 * (natural ? 0.5 : free ? 1 : 0.7);

export function ventWidths(project, ventsId = 'xyz.mdhv.thermal-estimate') {
  const d = project && project.ext && project.ext[ventsId], vs = d && Array.isArray(d.vents) ? d.vents : [], w = vs.map((v) => v.width_mm).filter((x) => x > 0);
  return { count: vs.reduce((t, v) => t + (v.n || 1), 0), minWidth: w.length ? Math.min(...w) : null };
}

/** The time the planner needs for the voxel `h` (mm) around a model of `size` (mm). */
export function secondsAt(h, { size, natural, free, gpu, margin_mm = 0, flow_throughs = 6 }) {
  const maxDim = Math.max(...size), margin0 = margin_mm > 0 ? margin_mm : natural ? Math.max(6, 0.1 * maxDim) : Math.max(10, (free ? 0.35 : 0.2) * maxDim);
  const m = margin_mm > 0 ? margin0 : Math.max(margin0, 3 * h), cells = size.map((x) => Math.ceil((x + 2 * m) / h)), n = cells[0] * cells[1] * cells[2];
  const rate = gpu ? LBM_RATE.gpu : natural ? LBM_RATE.cpuNatural : LBM_RATE.cpuForced;
  return n * Math.round(flow_throughs * Math.max(...cells) / STEP_DIV(natural, free)) / rate;
}

export function airflowPreflight({ bodies, project, settings = {}, gpu = false }) {
  const s = { quality: 'auto', detail: 'fast', mode: 'forced', max_seconds: 90, flow_throughs: 6, margin_mm: 0, speed_ms: 0, ...settings };
  if (s.quality !== 'auto' || s.detail !== 'more' || !bodies || !bodies.length) return null;
  const natural = s.mode === 'natural', useGpu = gpu && !natural, vi = ventWidths(project);
  if (!vi.minWidth) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.bbox.min[k]); hi[k] = Math.max(hi[k], b.bbox.max[k]); }
  const size = [0, 1, 2].map((k) => hi[k] - lo[k]), free = s.speed_ms > 0, base = { size, natural, free, gpu: useGpu, margin_mm: s.margin_mm, flow_throughs: s.flow_throughs };
  const hNeed = vi.minWidth / 2, cap = Math.max(5, s.max_seconds), need = secondsAt(hNeed, base);
  if (need <= cap) return null;
  const capNeed = Math.ceil(Math.min(need, 1e5) * 1.15 / 5) * 5, mins = (x) => (x >= 90 ? Math.round(x / 60) + ' min' : Math.round(x) + ' s');
  const text = capNeed <= 900
    ? `Airflow would not run: the ${vi.minWidth.toFixed(1)} mm vents need voxels of ${hNeed.toFixed(2)} mm, about ${mins(need)} on this device, and the limit is ${Math.round(cap)} s (a coarser grid closes the slots and reports no flow). Allow ${mins(capNeed)} to run it properly.`
    : `Airflow would not run: the ${vi.minWidth.toFixed(1)} mm vents need voxels of ${hNeed.toFixed(2)} mm, about ${mins(need)} on this device. Heat and Heat 3D give the temperatures and the vent flow.`;
  return { cap, needSeconds: need, capNeed: capNeed <= 900 ? capNeed : null, hNeed, minWidth: vi.minWidth, text };
}
