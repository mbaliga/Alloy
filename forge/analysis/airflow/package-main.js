// Airflow (A5): lattice Boltzmann flow (D3Q19, Smagorinsky large-eddy closure) on the voxel grid of the design, on WebGPU with a CPU
// fallback. This file is concatenated after the core files (grid.js, lbm.js, gpu-lbm.js) by tools/bundle-ext.mjs into
// examples/ext/airflow/main.js, so the names of the core are in scope here.
//
// Phase 1 (forced flow, validity `estimate`): the domain is a box around the model (the enclosure interior plus a margin outside the
// vents). Walls are bounce-back; the upstream face (and the sides) carry the free-stream velocity, the downstream face is a pressure
// outlet; fans are a body force on a disc with a linear pressure/flow curve. Outputs: speed, velocity (arrows, streamlines), gauge
// pressure, the flow through each vent, dead zones.
// Phase 2 (mode `natural`, validity `experimental`, CPU only): a D3Q7 temperature lattice with Boussinesq buoyancy, coupled to the
// conduction of the solid bodies (the same lattice, with a per-cell diffusivity), heat sources from components and bodies.
// Units outside the solver: mm for geometry, SI for physics. Inside the solver: lattice units (lbm.js), mapped by `lbmScaling`.
const AF_ID = 'xyz.mdhv.airflow';
const FACE_LIST = ['+x', '-x', '+y', '-y', '+z', '-z'];
const FACE_VEC = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
const G_STD = 9.80665;
const L_PER_S_TO_CFM = 2.118880003;
const BOARD_PROPS = { name: 'PCB (assumed: FR-4)', k: 0.29 };
const PART_PROPS = { name: 'electronic part (assumed)', k: 5 };

const DEFAULT_SETTINGS = {
  quality: 'auto', detail: 'fast', backend: 'auto', mode: 'forced', flow_dir: '+x', speed_ms: 0, margin_mm: 0, flow_throughs: 6, max_seconds: 90,
  smagorinsky: 0.1, min_tau: 0.51, dead_frac: 0.05, streamlines: 150, h_mm: 0, rate_override: 0, voxelizer: 'conservative', fans: [], delta_T_guess_K: 0,
};

/** Validate the stored settings. Unknown or invalid entries fall back to defaults and say so. */
/** A flow in m3/s as litres per second, or millilitres per second below 0.01 L/s, so a note reads like the headline. */
const flowText = (m3s) => { const L = m3s * 1000; return Math.abs(L) < 0.01 ? `${+(L * 1000).toPrecision(2)} mL/s` : `${+L.toPrecision(2)} L/s`; };
function parseSettings(raw) {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), warnings = [], unused = [], r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const en = (k, opts) => { if (r[k] === undefined) return; if (opts.includes(r[k])) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not one of ${opts.join(', ')}; ${s[k]} is used.`); };
  const nu = (k, lo, hi) => { if (r[k] === undefined) return; if (typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} must be a number from ${lo} to ${hi}; ${s[k]} is used.`); };
  en('quality', ['auto', 'draft', 'normal', 'fine']); en('detail', ['fast', 'more']); en('backend', ['auto', 'gpu', 'cpu']); en('mode', ['forced', 'natural']); en('flow_dir', FACE_LIST); en('voxelizer', ['conservative', 'centre']);
  nu('speed_ms', 0, 100); nu('margin_mm', 0, 5000); nu('flow_throughs', 1, 200); nu('max_seconds', 5, 7200); nu('smagorinsky', 0, 0.3); nu('min_tau', 0.501, 1); nu('dead_frac', 0.005, 0.5); nu('streamlines', 0, 600); nu('h_mm', 0, 200); nu('rate_override', 0, 1e10); nu('delta_T_guess_K', 0, 300);
  if (r.fans !== undefined) {
    const out = [];
    for (const f of Array.isArray(r.fans) ? r.fans : []) {
      if (f && Array.isArray(f.center) && f.center.length === 3 && f.center.every(Number.isFinite) && FACE_LIST.includes(f.dir) && Number.isFinite(f.radius_mm) && f.radius_mm > 0 && Number.isFinite(f.dp_Pa) && f.dp_Pa > 0 && f.dp_Pa <= 5000 && (f.q_m3s == null || (Number.isFinite(f.q_m3s) && f.q_m3s > 0)))
        out.push({ center: f.center.slice(), dir: f.dir, radius_mm: f.radius_mm, thickness_mm: Number.isFinite(f.thickness_mm) && f.thickness_mm > 0 ? f.thickness_mm : 0, dp_Pa: f.dp_Pa, q_m3s: f.q_m3s == null ? 0 : f.q_m3s });
      else warnings.push(`A fan was ignored (needs center [x,y,z] mm, dir +x..-z, radius_mm > 0, dp_Pa in (0, 5000] and optionally thickness_mm and q_m3s): ${JSON.stringify(f).slice(0, 90)}.`), unused.push({ kind: 'fan', id: 'fan', why: 'its entry is not complete' });
    }
    s.fans = out;
  }
  return { settings: s, warnings, unused };
}

/** Air at ambient temperature T (K), 1 atm: density, kinematic viscosity (Sutherland), conductivity, cp, Prandtl, expansion coefficient (ideal gas). */
function airProps(T) {
  const rho = 101325 / (287.05 * T), mu = 1.458e-6 * T ** 1.5 / (T + 110.4), cp = 1007, k = 0.0262 * (T / 300) ** 0.82;
  return { rho, nu: mu / rho, mu, cp, k, Pr: mu * cp / k, beta: 1 / T };
}

// ───────────────────────── resolution from the geometry ─────────────────────────
/** The vents the design says it has (measured from its vent features by src/vents.js and stored with the thermal estimate): count and the narrowest opening. */
function ventInfo(input) {
  const d = input && input.project && input.project.ext && input.project.ext['xyz.mdhv.thermal-estimate'], vs = d && Array.isArray(d.vents) ? d.vents : [], w = vs.map((v) => v.width_mm).filter((x) => x > 0);
  return { count: vs.reduce((t, v) => t + (v.n || 1), 0), minWidth: w.length ? Math.min(...w) : null };
}
/** Total open area of the vents the design lists (the same list Heat reads). */
function listedVentArea(input) {
  const d = input && input.project && input.project.ext && input.project.ext['xyz.mdhv.thermal-estimate'];
  return ventAccount(d && d.vents).designed_mm2; // the one function Heat uses too (analysis/shared/vent-account.js)
}
/** Lattice updates per second per cell count: measured once on the CPU (natural convection carries the temperature lattice too); the GPU figure is an assumption, not measured here. */
const LBM_RATE = { cpuNatural: 3.9e6, cpuForced: 8e6, gpu: 2e8 };
// The lattice speed that stands for the reference speed. Forced flow in a free stream uses 0.08 (A5-fix): the lattice viscosity is held at its
// stability floor (tau 0.51), so the simulated viscosity is (tau - 1/2)/3 x h x U / uLat and doubling uLat halves it for the same voxel and halves
// the steps a flow-through takes; the free stream is then at lattice Mach 0.14 (the speed-up around a body at most about 0.3). On the OpenFOAM
// enclosure (docs/status/A5-fix.md) 0.04 left the air about 37 times too viscous at 3.44 mm and the through flow 13 % under OpenFOAM run at that
// same viscosity; 0.08 halves that. A lower floor (tau 0.505) was tried and rejected: the enclosure then rings as a Helmholtz resonator at the
// lattice's artificial sound speed (the through flow swings 0 to 2 L/s at 2 mm). Natural convection and fans without a free stream keep 0.04.
const FREE_ULAT = 0.08;
const uLatFor = (natural, free) => (!natural && free ? FREE_ULAT : 0.04);
const lbmSteps = (settings, nMax, natural, free) => Math.round(settings.flow_throughs * nMax / (uLatFor(natural, free) * (natural ? 0.5 : free ? 1 : 0.7)));
/**
 * Choose the voxel size from the geometry instead of a fixed cell budget: the domain is cropped to the enclosure plus a small margin
 * (natural convection), the voxel is at most half the narrowest vent so the vents exist in the lattice, and the whole run must fit the time
 * limit. When it cannot, the plan says so (`refuse`) and the run is not started: a lattice that closes the vents answers "no flow", which is wrong.
 */
function autoPlan(input, settings, { natural, gpu, device }) {
  const bb = bboxOfBodies(input.bodies), size = [0, 1, 2].map((k) => bb.hi[k] - bb.lo[k]), maxDim = Math.max(...size), vi = ventInfo(input), free = settings.freeSpeed > 0;
  const margin0 = settings.margin_mm > 0 ? settings.margin_mm : natural ? Math.max(6, 0.1 * maxDim) : Math.max(10, (free ? 0.35 : 0.2) * maxDim);
  const marginAt = (h) => (settings.margin_mm > 0 ? margin0 : Math.max(margin0, 3 * h)); // at least three voxels of air around the body, or the open faces touch the wall layer and the run is unstable
  const domAt = (h) => size.map((x) => x + 2 * marginAt(h)), rate = gpu ? LBM_RATE.gpu : natural ? LBM_RATE.cpuNatural : LBM_RATE.cpuForced;
  const secsAt = (h) => { const cells = domAt(h).map((x) => Math.ceil(x / h)), n = cells[0] * cells[1] * cells[2]; return n * lbmSteps(settings, Math.max(...cells), natural, free) / rate; };
  const dom0 = domAt(0), vol = dom0[0] * dom0[1] * dom0[2], base = lbmBudget({ quality: 'normal', device, backend: gpu ? 'gpu' : 'cpu' }).budget, hBudget = Math.cbrt(vol / base);
  if (!vi.minWidth) return { quality: 'normal', h: 0, margin: natural ? margin0 : 0, note: `Resolution: automatic (no vent widths are known, so the ${gpu ? 'normal' : 'normal CPU'} cell budget is used).` };
  const hNeed = vi.minWidth / 2, secsNeed = secsAt(hNeed), cap = Math.max(5, settings.max_seconds);
  if (secsNeed <= cap) return { quality: 'normal', h: +hNeed.toFixed(3), margin: marginAt(hNeed), hNeed, minWidth: vi.minWidth, secsNeed, note: `Resolution: automatic. The narrowest vent is ${vi.minWidth.toFixed(1)} mm, so the voxel is ${hNeed.toFixed(2)} mm (half of it) over the enclosure plus ${marginAt(hNeed).toFixed(0)} mm of margin; about ${Math.round(secsNeed)} s.` };
  // too slow at the size that shows the vents. A coarser grid is not offered: with the voxel above half the narrowest vent the conservative voxelizer fills the slot
  // with the wall layers and the interior reads as one dead zone with no flow (measured on the starter: 1.9 mm voxels on 2.4 mm slots gave 0.0001 L/s and 100 % dead air).
  let lo = hNeed, hi = Math.max(hBudget, hNeed * 4); for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (secsAt(mid) > cap) lo = mid; else hi = mid; }
  const hTime = hi, capNeed = Math.ceil(Math.min(secsNeed, 1e5) * 1.15 / 5) * 5; // the time limit at which the grid the vents need fits, with 15 % to spare
  const note = `The narrowest vent is ${vi.minWidth.toFixed(1)} mm, so the grid needs voxels of ${hNeed.toFixed(2)} mm (about ${Math.round(secsNeed)} s here); the ${cap.toFixed(0)} s limit allows ${hTime.toFixed(2)} mm.`;
  return { refuse: true, quality: 'normal', h: +hTime.toFixed(3), margin: marginAt(hTime), hNeed, hTime, minWidth: vi.minWidth, secsNeed, capNeed, note };
}


/**
 * The default plan ("fast", coarse): the voxel is chosen so the run is predicted to take about half the time limit, never finer than half the narrowest vent
 * (when the vents fit that, the grid resolves them and nothing is coarse). When the voxel is coarser than that, a slot narrower than two voxels would be
 * closed by the wall layers, so the vent openings are taken from a probe voxelisation at half the narrowest vent and opened in the coarse grid by AREA
 * (the same total opening area, to within a voxel). Fewer flow-throughs are run and the average starts earlier; the result says it is coarse and gives the voxel.
 */
const FAST_FLOW_THROUGHS = 6, FAST_SHARE = 0.6, FAST_MAX_COARSEN = 1.25;
function fastPlan(input, settings, { natural, gpu, device, rate: measured }) {
  const bb = bboxOfBodies(input.bodies), size = [0, 1, 2].map((k) => bb.hi[k] - bb.lo[k]), maxDim = Math.max(...size), vi = ventInfo(input), free = settings.freeSpeed > 0;
  const ft = Math.min(settings.flow_throughs, FAST_FLOW_THROUGHS), s2 = { ...settings, flow_throughs: ft };
  const margin0 = settings.margin_mm > 0 ? settings.margin_mm : natural ? Math.max(6, 0.1 * maxDim) : Math.max(10, (free ? 0.35 : 0.2) * maxDim);
  const marginAt = (h) => (settings.margin_mm > 0 ? margin0 : Math.max(margin0, 3 * h));
  const assumed = gpu ? LBM_RATE.gpu : natural ? LBM_RATE.cpuNatural : LBM_RATE.cpuForced, rate = measured > 0 ? Math.min(assumed, measured) : assumed; // a measured rate can only make the plan more careful, never bolder
  const secsAtRate = (h, rt) => { const cells = size.map((x) => Math.ceil((x + 2 * marginAt(h)) / h)), n = cells[0] * cells[1] * cells[2]; return n * lbmSteps(s2, Math.max(...cells), natural, free) / rt; }, secsAt = (h) => secsAtRate(h, rate);
  const target = Math.max(3, FAST_SHARE * Math.max(5, settings.max_seconds)), hNeed = vi.minWidth ? vi.minWidth / 2 : 0;
  const solve = (rt) => { let lo = Math.max(hNeed, maxDim / 400, 0.2), hi = maxDim; if (secsAtRate(lo, rt) > target) { for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (secsAtRate(mid, rt) > target) lo = mid; else hi = mid; } lo = hi; } return lo; };
  // a slow machine gets a coarser voxel, but never more than FAST_MAX_COARSEN times the one the assumed rate gives: beyond that the vents are no longer carried by the opened area and the answer is dead air; the run then keeps that voxel and says honestly that the time limit was reached
  const hAssumed = solve(assumed); let lo = Math.min(solve(rate), hAssumed * FAST_MAX_COARSEN);
  const h = +lo.toFixed(3), resolved = !!vi.minWidth && h <= hNeed * 1.0001, openVents = !resolved, hProbe = vi.minWidth ? hNeed : Math.max(0.8, h / 2.5);
  const note = `Resolution: ${resolved ? 'fast' : 'COARSE'} (voxel ${h.toFixed(2)} mm, ${ft} flow-throughs, about ${Math.round(Math.max(5, settings.max_seconds))} s: the time limit, counted in lattice updates). ${openVents && vi.minWidth ? `The narrowest vent is ${vi.minWidth.toFixed(1)} mm, which this voxel does not resolve; the flow through the vents is approximate. Choose "More detail (slower)" for a grid that resolves them.` : vi.minWidth ? 'The vents are resolved at this voxel size.' : 'No vent widths are known; the voxel is set by the time limit only.'}`;
  return { fast: true, quality: 'normal', h, margin: marginAt(h), rate, assumed, flow_throughs: ft, openVents, hNeed: hProbe, minWidth: vi.minWidth, resolved, note, secs: secsAt(h) };
}

/**
 * An explicit Normal or Fine forced-flow run (A5-fix): the cell budget alone gave 3.44 mm voxels on the OpenFOAM enclosure, under five across its
 * 16 mm vents, and the through flow came out 23 % low with the vents at their true area. The voxel is now also at most the narrowest opening in
 * the walls (measured from the geometry, probeOpenings) divided by VENT_VOXELS, never coarser than the budget gives, and only as fine as the time
 * limit allows: the predicted run (lattice updates at the assumed rate, as everywhere here) stays within FLOOR_SHARE of max_seconds. 8 across is
 * the evidence of that case: 4.7 across 18 % low, 6.3 across 9 % low, 8 across 5 % low (docs/status/A5-fix.md). Returns null when the budget voxel
 * already resolves every opening or there is none; otherwise { h, hBudget, hNeed, width, across, secs, capped, note }.
 */
const VENT_VOXELS = 8, FLOOR_SHARE = 0.6;
function ventFloorPlan(input, settings, { gpu, device }) {
  const bb = bboxOfBodies(input.bodies), size = [0, 1, 2].map((k) => bb.hi[k] - bb.lo[k]), maxDim = Math.max(...size), free = settings.freeSpeed > 0, ax = FACE_LIST.indexOf(settings.flow_dir) >> 1;
  const m = settings.margin_mm > 0 ? settings.margin_mm : Math.max(10, (free ? 0.35 : 0.2) * maxDim), ext = size.map((x) => x + 2 * m); if (free) ext[ax] += 1.5 * m;
  const vol = ext[0] * ext[1] * ext[2], { budget } = lbmBudget({ quality: settings.quality, device, backend: gpu ? 'gpu' : 'cpu' }), hBudget = Math.cbrt(vol / budget);
  const width = narrowestOpening(input, hBudget); if (!(width > 0)) return null;
  const hNeed = width / VENT_VOXELS; if (hNeed >= hBudget) return null;
  const rate = settings.rate_override > 0 ? settings.rate_override : gpu ? LBM_RATE.gpu : LBM_RATE.cpuForced, cap = FLOOR_SHARE * Math.max(5, settings.max_seconds);
  const cellsAt = (h) => ext.map((x) => Math.max(1, Math.ceil(x / h - 1e-6))), nAt = (h) => cellsAt(h).reduce((t, x) => t * x, 1), secsAt = (h) => nAt(h) * lbmSteps(settings, Math.max(...cellsAt(h)), false, free) / rate;
  const fits = (h) => secsAt(h) <= cap && nAt(h) <= LBM_HARD_LIMIT;
  let h = hNeed;
  if (!fits(h)) { let lo = hNeed, hi = hBudget; for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; } h = hi; } // never coarser than the budget voxel, even when that does not fit either
  h = +h.toFixed(3); const capped = h > hNeed * 1.0005, across = width / h, secs = secsAt(h), q = settings.quality === 'fine' ? 'Fine' : 'Normal';
  const note = capped
    ? `Resolution: ${q}, limited by the time limit. The narrowest opening in the walls is ${width.toFixed(1)} mm (measured from the model); ${VENT_VOXELS} voxels across it would need ${hNeed.toFixed(2)} mm voxels (about ${Math.round(secsAt(hNeed))} s here), and the ${Math.round(settings.max_seconds)} s limit allows ${h >= hBudget * 0.9995 ? `no finer grid than the ${hBudget.toFixed(2)} mm the cell budget gives` : `${h.toFixed(2)} mm (the cell budget alone gives ${hBudget.toFixed(2)} mm)`}, ${across.toFixed(1)} across it. The flow through the openings is approximate; allow more time for the finer grid.`
    : `Resolution: ${q}. The narrowest opening in the walls is ${width.toFixed(1)} mm (measured from the model), so the voxel is ${h.toFixed(2)} mm, ${across.toFixed(1)} across it, instead of the ${hBudget.toFixed(2)} mm the cell budget gives; about ${Math.round(secs)} s.`;
  return { h, hBudget, hNeed, width, across, secs, capped, note };
}

// ───────────────────────── the model ─────────────────────────
/** The box the vents and the air inside belong to: the case's own (setup.case) when a foot, a stand or another body is in the design too. The grid holds every body. */
const caseOf = (input) => { const c = input.setup && input.setup.case; return c ? { lo: c.lo.slice(), hi: c.hi.slice() } : bboxOfBodies(input.bodies); };
function bboxOfBodies(bodies) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.bbox.min[k]); hi[k] = Math.max(hi[k], b.bbox.max[k]); }
  return { lo, hi };
}

/**
 * Voxelize the design into a lattice box and mark the cells.
 * Returns { grid, mat, flags, h, bodyBox, owners, fluid(), counts, ... }. The cells outside the body box are open air; the box faces are
 * boundary cells: the upstream face and the sides carry the free stream, the downstream face is the pressure outlet (every face is an
 * outlet when there is no free stream).
 */
function buildDomain(input, settings, ctx) {
  const S = input.setup, bodies = input.bodies, warnings = [];
  if (!bodies.length) throw new Error('there is no built body to analyse');
  const all = bboxOfBodies(bodies), bb = caseOf(input), size = [0, 1, 2].map((k) => all.hi[k] - all.lo[k]), maxDim = Math.max(...size);
  const owners = [null], bodyOwner = new Map();
  for (const b of bodies) {
    const sb = S.bodies.find((x) => x.name === b.name), p = sb.material.props;
    owners.push({ id: owners.length, name: b.name, kind: 'body', k: p.k > 0 ? p.k : 0.2, material: sb.material.name, assumed: sb.assumed, props: p });
    bodyOwner.set(b.name, owners.length - 1);
    if (owners.length > MAX_OWNERS) throw new Error('too many bodies and parts for one grid');
  }
  const partOwners = [];
  for (const c of (S.pcb && S.pcb.components) || []) {
    const role = c.role || 'component'; if (role !== 'component' && role !== 'board') continue; if (!(c.box || c.cyl)) continue;
    if (owners.length > MAX_OWNERS) { warnings.push('Too many PCB parts for one grid; the rest are ignored.'); break; }
    const props = role === 'board' ? BOARD_PROPS : PART_PROPS;
    owners.push({ id: owners.length, name: c.name, kind: role, k: props.k, material: props.name, box: c.box || null, cyl: c.cyl || null, cylKind: c.kind === 'cylinder' });
    partOwners.push(owners.length - 1);
  }
  const free = settings.freeSpeed > 0, ax = FACE_LIST.indexOf(settings.flow_dir) >> 1, sgn = settings.flow_dir[0] === '+' ? 1 : -1;
  const m = settings.margin_mm > 0 ? settings.margin_mm : Math.max(10, (free ? 0.35 : 0.2) * maxDim);
  const lo = all.lo.map((v) => v - m), hi = all.hi.map((v) => v + m);
  if (free) { if (sgn > 0) hi[ax] += 1.5 * m; else lo[ax] -= 1.5 * m; }
  const box = { lo, hi }, vol = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
  const { budget, cls } = lbmBudget({ quality: settings.quality === 'auto' ? 'normal' : settings.quality, device: ctx.device, backend: ctx.backendKind });
  let h = settings.h_mm > 0 ? settings.h_mm : Math.cbrt(vol / budget);
  const meshes = bodies.map((b) => ({ positions: b.positions, indices: b.indices, id: bodyOwner.get(b.name) }));
  const painted = {}, paint = (grid, mat) => { for (const id of partOwners) { const o = owners[id]; painted[id] = o.cylKind && o.cyl ? paintCylinder(grid, mat, o.cyl, id) : paintBox(grid, mat, o.box, id);
    if (!painted[id] && o.box && settings.openVents) { // a coarse grid whose voxels near a thin part are all wall: the part takes the middle layer anyway, so its heat is not lost
      const b = o.box, lo2 = grid.origin, hh = grid.h, [gx, gy] = grid.dims, rng = (k) => { const a = (Math.min(b[2 * k], b[2 * k + 1]) - lo2[k]) / hh, z = (Math.max(b[2 * k], b[2 * k + 1]) - lo2[k]) / hh, m = Math.floor((a + z) / 2); return [Math.max(0, Math.min(grid.dims[k] - 1, Math.ceil(a - 0.5) <= Math.floor(z - 0.5) ? Math.ceil(a - 0.5) : m)), Math.max(0, Math.min(grid.dims[k] - 1, Math.ceil(a - 0.5) <= Math.floor(z - 0.5) ? Math.floor(z - 0.5) : m))]; };
      const [ri, rj, rk] = [rng(0), rng(1), rng(2)]; let n = 0;
      for (let k = rk[0]; k <= rk[1]; k++) for (let j = rj[0]; j <= rj[1]; j++) for (let i = ri[0]; i <= ri[1]; i++) { const v = i + gx * (j + gy * k); if (mat[v] === 0 || (mat[v] > 0 && mat[v] <= bodies.length)) { mat[v] = id; n++; } }
      painted[id] = n; if (n) warnings.push(`"${o.name}" is thinner than the ${hh.toFixed(2)} mm voxel and sits in wall voxels here: it takes the voxels of its middle layer (${n}).`);
    }
  } };
  let vm = null;
  for (let tries = 0; tries < 6; tries++) {
    const g = makeGrid(lo, hi, h);
    if (g.total > LBM_HARD_LIMIT) { if (settings.h_mm > 0) throw new Error(`${g.total.toLocaleString('en')} lattice cells exceed the limit of ${LBM_HARD_LIMIT.toLocaleString('en')}; use a voxel size of at least ${Math.cbrt(vol / LBM_HARD_LIMIT).toFixed(3)} mm`); h *= Math.cbrt(g.total / LBM_HARD_LIMIT) * 1.01; continue; }
    vm = buildVoxelModel({ meshes, bbox: box, paint, conservative: settings.voxelizer !== 'centre', h, budget, maxActive: Infinity, maxTotal: LBM_HARD_LIMIT }); break;
  }
  if (!vm) throw new Error('could not fit the model into the lattice limit');
  const { grid, mat } = vm, [nx, ny, nz] = grid.dims, N = grid.total, flags = new Uint8Array(N);
  // the openings in the walls get their true area back (the conservative voxelizer closes their edge voxels): every conservative grid, coarse (fast) or not (A5-fix)
  const opened = settings.voxelizer !== 'centre' ? openVentsFromProbe({ grid, mat, bb, meshes, nBodies: bodies.length, hProbe: Math.min(grid.h / 8, settings.openVents && settings.openVentsH > 0 ? settings.openVentsH / 2 : Infinity), coarse: !!settings.openVents }) : null;
  let solid = 0, fluid = 0;
  for (let c = 0; c < N; c++) { if (mat[c] !== 0 && mat[c] !== CAVITY) { flags[c] = LBM_SOLID; solid++; } else fluid++; }
  // body box in cell indices: the wall layer sits at floor(lo) .. ceil(hi) - 1
  const bi0 = [0, 1, 2].map((k) => Math.max(0, Math.floor((bb.lo[k] - grid.origin[k]) / grid.h + 1e-6))), bi1 = [0, 1, 2].map((k) => Math.min(grid.dims[k], Math.ceil((bb.hi[k] - grid.origin[k]) / grid.h - 1e-6)));
  // a body box that only just reaches into a grid layer (the template's top lies 0.002 voxel past a plane) leaves that layer outside air, and every fluid cell
  // of it would read as one big "opening" (1133 mm² on +z there, Q3). The wall is the layer the voxelizer filled: a layer under a quarter solid whose inner
  // neighbour is at least twice as solid is stepped over, once per side, and the Openings note says so.
  const shifted = [], solidShare = (a, l) => { const u = [0, 1, 2].filter((q) => q !== a); let n = 0, m = 0; for (let q = bi0[u[1]]; q < bi1[u[1]]; q++) for (let p = bi0[u[0]]; p < bi1[u[0]]; p++) { const c = [0, 0, 0]; c[a] = l; c[u[0]] = p; c[u[1]] = q; n++; if (flags[c[0] + nx * (c[1] + ny * c[2])] === LBM_SOLID) m++; } return n ? m / n : 0; };
  for (let a = 0; a < 3; a++) for (const side of [0, 1]) {
    if (bi1[a] - bi0[a] < 4) continue;
    const l = side === 0 ? bi0[a] : bi1[a] - 1, inner = side === 0 ? l + 1 : l - 1, f = solidShare(a, l), fi = solidShare(a, inner);
    if (f < 0.25 && fi >= 0.25 && fi >= 2 * f) { if (side === 0) bi0[a]++; else bi1[a]--; shifted.push(FACE_LIST[2 * a + (side === 0 ? 1 : 0)]); }
  }
  // A5-fix: air sealed inside the model (no opening joins it to the stream; D3Q19 links faces and edges, so 18-neighbours) cannot move in a forced
  // stream with no fan: it is held at rest as wall cells of the lattice and reported as still interior air (the uniform start would otherwise set it
  // sloshing, which a closed box then reads as moving air). Natural convection and fans keep it in the flow: there it can move.
  let sealed = null, nSealed = 0;
  if (free && !(settings.fans || []).length && settings.mode !== 'natural') {
    const seen = new Uint8Array(N), stack = [], nb = []; for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const m = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); if (m === 1 || m === 2) nb.push([dx, dy, dz]); }
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) { const c = x + nx * (y + ny * z); if (flags[c] !== LBM_SOLID && !seen[c]) { seen[c] = 1; stack.push(c); } }
    while (stack.length) { const c = stack.pop(), x = c % nx, y = ((c - x) / nx) % ny, z = (c - x - nx * y) / (nx * ny); for (const [dx, dy, dz] of nb) { const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const q = X + nx * (Y + ny * Z); if (!seen[q] && flags[q] !== LBM_SOLID) { seen[q] = 1; stack.push(q); } } }
    for (let c = 0; c < N; c++) if (!seen[c] && flags[c] !== LBM_SOLID) { if (!sealed) sealed = new Uint8Array(N); sealed[c] = 1; flags[c] = LBM_SOLID; nSealed++; }
    if (nSealed) warnings.push(`${nSealed.toLocaleString('en')} cells of air are sealed inside the model (no opening joins them to the stream): with no fan they cannot move, so they are held still and count as still interior air.`);
  }
  return { grid, mat, flags, h: grid.h, N, dims: grid.dims, bb, bi0, bi1, owners, sealed, nSealed, bodyOwner, partOwners, bodies, solid, fluid, budget, cls, opened, maxDim, free, ax, sgn, margin: m, warnings, nx, ny, nz, shifted };
}


/**
 * Give the openings in the walls of the body box their true area in the lattice (A5-fix). The conservative voxelizer makes solid every voxel a
 * triangle passes through, so it closes the voxels on the edges of an opening: an opening of L1 x L2 mm keeps only the voxels wholly inside it,
 * about (L1 - h) x (L2 - h), and how much is lost depends on where the grid happens to fall (the 30 x 16 mm vents of the OpenFOAM enclosure kept
 * 3 x 7 voxels of 3.44 mm, 248 of 480 mm² each, 52 %). Centre sampling does not lose them but can lose a wall thinner than a voxel. So the wall stays
 * conservative and the openings are put back by AREA: a probe voxelisation of a thin slab at each of the six faces of the body box (voxel `hProbe`,
 * at most an eighth of the lattice voxel) shows each opening (4-connected in its face, an opening that reaches the edge of the face is the rounding
 * of a corner and is skipped). Its area is the probe cells wholly inside it plus half of each probe cell on its edge and a quarter of each one only
 * on a corner (the probe is conservative too; with the edge anywhere in that cell, half is the mean). Each opening is mapped to the lattice columns
 * it covers (probe cell centres) and the best covered columns are opened, through the body material of the wall (never a PCB part), until the
 * opened area is the nearest whole number of columns to the opening's area (at least one; a column another opening took is not counted twice).
 * Returns { components, fineArea_mm2 (the openings' area), coarseArea_mm2 (columns x h²), columns, cells (wall cells removed), open (columns whose wall
 * cell is open), reopened (columns that were closed before), hProbe, coarse (true when the grid cannot resolve the narrowest vent: fast mode) }.
 */
function probeOpenings({ bb, meshes, hProbe, hGrid }) {
  const ext = [0, 1, 2].map((k) => bb.hi[k] - bb.lo[k]), MAX_PROBE = 2e6, out = []; let hpUsed = 0;
  for (let a = 0; a < 3; a++) for (const side of [0, 1]) {
    const u = [0, 1, 2].filter((q) => q !== a), T = Math.min(ext[a], 3 * hGrid);
    if (!(T > 0) || !(ext[u[0]] > 0) || !(ext[u[1]] > 0)) continue;
    const hf = Math.max(hProbe, Math.cbrt(ext[u[0]] * ext[u[1]] * T / MAX_PROBE)); hpUsed = Math.max(hpUsed, hf);
    const lo = bb.lo.slice(), hi = bb.hi.slice(); if (side === 0) hi[a] = lo[a] + T; else lo[a] = hi[a] - T;
    for (const k of u) lo[k] += hf / 2; // half a probe cell off the body box: an edge at a round number of mm then runs through the middle of a probe cell, where the half-cell rule is exact
    const pg = makeGrid(lo, hi, hf), pmat = new Uint8Array(pg.total); // interiors first, then the conservative pass (as buildVoxelModel, without the air and structure passes a probe does not need)
    for (const mm of meshes) paintMeshFill(pg, pmat, mm, mm.id); for (const mm of meshes) paintMeshTouch(pg, pmat, mm, mm.id);
    const [px, py] = pg.dims, pd = pg.dims, layer = side === 0 ? 0 : pd[a] - 1, step = side === 0 ? 1 : -1, W = pd[u[0]], seen = new Uint8Array(W * pd[u[1]]);
    const fluidP = (c) => pmat[c] === 0 || pmat[c] === CAVITY;
    const pidx = (p, q, l = layer) => { const c = [0, 0, 0]; c[a] = l; c[u[0]] = p; c[u[1]] = q; return c[0] + px * (c[1] + py * c[2]); };
    for (let q = 0; q < pd[u[1]]; q++) for (let p = 0; p < W; p++) {
      if (seen[p + W * q] || !fluidP(pidx(p, q))) continue;
      const stack = [[p, q]], comp = []; seen[p + W * q] = 1;
      while (stack.length) { const [pp, qq] = stack.pop(); comp.push([pp, qq]); for (const [dp, dq] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p2 = pp + dp, q2 = qq + dq; if (p2 < 0 || p2 >= W || q2 < 0 || q2 >= pd[u[1]]) continue; if (seen[p2 + W * q2] || !fluidP(pidx(p2, q2))) continue; seen[p2 + W * q2] = 1; stack.push([p2, q2]); } }
      // a vent is an opening in the middle of a wall: a gap that reaches the edge of the face is the rounding of a corner, not a vent
      if (comp.some(([pp, qq]) => pp === 0 || qq === 0 || pp === W - 1 || qq === pd[u[1]] - 1)) continue;
      // the probe cells on its edge (8-neighbours that are wall): half a cell each beside a side, a quarter on a corner only; how deep the wall is there
      const inComp = new Set(comp.map(([pp, qq]) => pp + W * qq)), ring = new Map(); let depth = 1, p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const [pp, qq] of comp) {
        p0 = Math.min(p0, pp); p1 = Math.max(p1, pp); q0 = Math.min(q0, qq); q1 = Math.max(q1, qq);
        for (let dq = -1; dq <= 1; dq++) for (let dp = -1; dp <= 1; dp++) {
          if (!dp && !dq) continue; const key = pp + dp + W * (qq + dq); if (inComp.has(key)) continue;
          const w = dp && dq ? 0.25 : 0.5; if ((ring.get(key) || 0) < w) ring.set(key, w);
        }
      }
      for (const key of ring.keys()) { const p2 = key % W, q2 = (key - p2) / W; let d = 0; for (let l = layer; l >= 0 && l < pd[a] && !fluidP(pidx(p2, q2, l)); l += step) d++; depth = Math.max(depth, d); }
      const area = (comp.length + [...ring.values()].reduce((t, w) => t + w, 0)) * hf * hf;
      // its width: the narrower side of its outline (cells wholly inside it plus the half cell on each edge)
      out.push({ a, side, u, area, width: Math.min(p1 - p0 + 2, q1 - q0 + 2) * hf, depth: depth * hf, hf, origin: pg.origin, comp, ring, W });
    }
  }
  return { openings: out, hProbe: hpUsed || hProbe };
}
/**
 * The narrowest opening in the walls of the body box (mm) that matters, measured from the geometry by probeOpenings: the openings are taken
 * largest first until they make up 90 % of the open area, so a seam or a pin hole does not set the grid of a case whose vents carry the air.
 * null when there is no opening.
 */
function narrowestOpening(input, hGrid) {
  const bb = caseOf(input), meshes = input.bodies.map((b, i) => ({ positions: b.positions, indices: b.indices, id: i + 1 }));
  const list = probeOpenings({ bb, meshes, hProbe: hGrid / 8, hGrid }).openings.sort((x, y) => y.area - x.area), total = list.reduce((t, o) => t + o.area, 0);
  let got = 0, w = Infinity; for (const o of list) { if (got >= 0.9 * total) break; w = Math.min(w, o.width); got += o.area; }
  return Number.isFinite(w) ? w : null;
}
function openVentsFromProbe({ grid, mat, bb, meshes, nBodies, hProbe, coarse = false }) {
  const [cx, cy] = grid.dims, cd = grid.dims, h = grid.h;
  let components = 0, fineArea = 0, coarseArea = 0, cells = 0, open = 0, columns = 0, reopened = 0, narrow = 0;
  const taken = new Set(), isBody = (v) => v > 0 && v <= nBodies, probe = probeOpenings({ bb, meshes, hProbe, hGrid: h });
  for (const o of probe.openings) {
    // a grid that is not the fast plan's COARSE grid gives back the area of the openings it resolves, at least two voxels wide, which the voxelizer
    // only erodes; a narrower one stays as the voxelizer leaves it (mostly closed: the result then says the grid is too coarse to see the vents)
    if (!coarse && o.width < 2 * h) { components++; fineArea += o.area; narrow++; continue; }
    const { a, side, u, hf, W } = o, face = side === 0 ? Math.floor((bb.lo[a] - grid.origin[a]) / h + 1e-6) : Math.ceil((bb.hi[a] - grid.origin[a]) / h - 1e-6) - 1;
    // the lattice columns it covers (probe cell centres), weighted as its area is
    const cover = new Map(), addCover = (pp, qq, w) => {
      const pos = [0, 0, 0]; pos[u[0]] = o.origin[u[0]] + (pp + 0.5) * hf; pos[u[1]] = o.origin[u[1]] + (qq + 0.5) * hf;
      const U = Math.min(cd[u[0]] - 1, Math.max(0, Math.floor((pos[u[0]] - grid.origin[u[0]]) / h))), V = Math.min(cd[u[1]] - 1, Math.max(0, Math.floor((pos[u[1]] - grid.origin[u[1]]) / h))), key = U + cd[u[0]] * V;
      cover.set(key, (cover.get(key) || 0) + w);
    };
    for (const [pp, qq] of o.comp) addCover(pp, qq, 1);
    for (const [key, w] of o.ring) addCover(key % W, (key - key % W) / W, w);
    // a coarse (fast) grid gives every opening at least one column; a grid that resolves them rounds to the nearest whole number of columns
    const want = Math.max(coarse ? 1 : 0, Math.round(o.area / (h * h))), maxD = Math.max(2, Math.ceil(o.depth / h) + 1);
    const ranked = [...cover.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]); let n = 0;
    for (const [key] of ranked) {
      if (n >= want) break;
      const gkey = a + 3 * (side + 2 * key); if (taken.has(gkey)) continue; taken.add(gkey);
      const U = key % cd[u[0]], V = (key - U) / cd[u[0]]; let any = false, wallOpen = false, wasOpen = false;
      for (let d = 0; d < maxD; d++) {
        const l = side === 0 ? face + d : face - d; if (l < 0 || l >= cd[a]) break;
        const c = [0, 0, 0]; c[a] = l; c[u[0]] = U; c[u[1]] = V; const ci = c[0] + cx * (c[1] + cy * c[2]), m = mat[ci];
        if (d === 0) wasOpen = m === 0 || m === CAVITY;
        if (isBody(m)) { mat[ci] = 0; any = true; } else if (m !== 0 && m !== CAVITY) { if (d === 0) wallOpen = false; break; } else if (d > 0) break; // air beyond the wall: done; a part: parts are never opened
        if (d === 0) wallOpen = true;
      }
      n++; if (any) cells++; if (wallOpen) open++; if (wallOpen && !wasOpen) reopened++;
    }
    components++; fineArea += o.area; coarseArea += n * h * h; columns += n;
  }
  // columns: grid cells given to the openings (coarseArea = columns x h²); cells: those where wall material was removed; open: those whose wall cell is open (no part in it)
  return { components, fineArea_mm2: fineArea, coarseArea_mm2: coarseArea, columns, cells, open, reopened, narrow, hProbe: probe.hProbe, coarse, minWidth_mm: probe.openings.length ? Math.min(...probe.openings.map((x) => x.width)) : null };
}

/**
 * Mark the faces of the box as boundary cells (outlet beats inlet beats side). With a free stream the upstream face and the four sides
 * are LBM_VEL cells carrying the free-stream vector (on the sides it is tangential), the downstream face is LBM_PRES; without one every
 * face is LBM_PRES (open, gauge pressure 0). A boundary cell's face index is the direction towards its fluid neighbour.
 */
function markBoundaries(D, uVel) {
  const { flags, dims: [nx, ny, nz], ax, sgn, free } = D, idx = [nx, ny, nz];
  const outletFace = 2 * ax + (sgn > 0 ? 1 : 0); // lbm face of an outlet cell: neighbour is -axis when the cell is at the max end
  let nIn = 0, nOut = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (x > 0 && x < nx - 1 && y > 0 && y < ny - 1 && z > 0 && z < nz - 1) continue;
    const c = x + nx * (y + ny * z); if ((flags[c] & 7) === LBM_SOLID) continue;
    const p = [x, y, z], faces = [];
    for (let a = 0; a < 3; a++) { if (p[a] === 0) faces.push(2 * a); if (p[a] === idx[a] - 1) faces.push(2 * a + 1); }
    if (!free) { flags[c] = boundaryFlag(LBM_PRES, faces[0]); nOut++; continue; }
    if (faces.includes(outletFace)) { flags[c] = boundaryFlag(LBM_PRES, outletFace); nOut++; continue; }
    const inletFace = 2 * ax + (sgn > 0 ? 0 : 1);
    flags[c] = boundaryFlag(LBM_VEL, faces.includes(inletFace) ? inletFace : faces[0]); nIn++;
  }
  return { inlet: nIn, outlet: nOut, uVel };
}

// ───────────────────────── fans ─────────────────────────
/** Fans as a body force on a disc. Returns [{ cells, mid, dir, dp0, qmax, area, thick_m, dp }] and fills `force` (3 floats per cell, lattice units). */
function buildFans(D, settings, sc, air, force) {
  const out = [], warnings = [], unused = [], { grid, flags, h } = D, [nx, ny] = grid.dims, hM = h * 1e-3;
  for (const f of settings.fans) {
    const a = FACE_LIST.indexOf(f.dir) >> 1, u = FACE_VEC[f.dir], o = [0, 1, 2].filter((q) => q !== a), t = Math.max(f.thickness_mm || 0, 2 * h), cells = [], mid = [];
    const lo = [0, 1, 2].map((q) => Math.max(0, Math.floor((f.center[q] - (q === a ? t / 2 : f.radius_mm) - grid.origin[q]) / h))), hi = [0, 1, 2].map((q) => Math.min(grid.dims[q] - 1, Math.ceil((f.center[q] + (q === a ? t / 2 : f.radius_mm) - grid.origin[q]) / h)));
    for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
      const c = i + nx * (j + ny * k); if ((flags[c] & 7) !== LBM_FLUID) continue;
      const p = [grid.origin[0] + (i + 0.5) * h, grid.origin[1] + (j + 0.5) * h, grid.origin[2] + (k + 0.5) * h];
      if (Math.hypot(p[o[0]] - f.center[o[0]], p[o[1]] - f.center[o[1]]) > f.radius_mm || Math.abs(p[a] - f.center[a]) > t / 2) continue;
      cells.push(c); if (Math.abs(p[a] - f.center[a]) <= h / 2 + 1e-9) mid.push(c);
    }
    if (!cells.length || !mid.length) { warnings.push(`A fan at ${f.center.join(', ')} mm has no free voxels at this resolution (${h.toFixed(2)} mm); it is ignored.`); unused.push({ kind: 'fan', id: 'fan', why: 'there is no free air where it sits' }); continue; }
    const thick_m = (cells.length / mid.length) * hM;
    out.push({ cells: Int32Array.from(cells), mid: Int32Array.from(mid), dir: u, dp0: f.dp_Pa, qmax: f.q_m3s, area: mid.length * hM * hM, thick_m, dp: f.dp_Pa, radius: f.radius_mm, center: f.center });
  }
  const setForce = () => {
    force.fill(0);
    for (const f of out) { const a = f.dp / (air.rho * f.thick_m) * sc.accelToLat; for (const c of f.cells) { force[3 * c] += a * f.dir[0]; force[3 * c + 1] += a * f.dir[1]; force[3 * c + 2] += a * f.dir[2]; } }
  };
  setForce();
  return { fans: out, setForce, warnings, unused };
}

/** Flow through each fan (m3/s) from the macroscopic velocity and the relaxed new pressure rise by the fan curve; returns true if a force changed. */
function updateFans(fans, M, sc, hM) {
  let changed = false;
  for (const f of fans) {
    let q = 0; for (const c of f.mid) q += (M.ux[c] * f.dir[0] + M.uy[c] * f.dir[1] + M.uz[c] * f.dir[2]) * sc.velToSI * hM * hM;
    f.q = q; const want = f.qmax > 0 ? f.dp0 * Math.max(0, 1 - q / f.qmax) : f.dp0, next = 0.5 * f.dp + 0.5 * want;
    if (Math.abs(next - f.dp) > 1e-4 * f.dp0) changed = true; f.dp = next;
  }
  return changed;
}

// ───────────────────────── vents and dead zones ─────────────────────────
/**
 * Vents: the connected openings in the wall layers of the body's bounding box. For each of the six faces of the box the cells of the layer
 * where the wall would be that are fluid, grouped by 4-connectivity in the plane; the flow through a cell is the velocity along the
 * outward normal times the cell face. Returns [{ face, cells, area_m2, in_m3s, out_m3s, centre }] (flow in SI; inflow into the box positive).
 */
function findVents(D, M, sc) {
  const { dims: [nx, ny, nz], flags, bi0, bi1, h, grid } = D, hM = h * 1e-3, vents = [], dims = [nx, ny, nz];
  const comp = [0, 1, 2], vel = [M.ux, M.uy, M.uz];
  for (let a = 0; a < 3; a++) for (const side of [0, 1]) {
    const layer = side === 0 ? bi0[a] : bi1[a] - 1, u = comp.filter((q) => q !== a), seen = new Set();
    if (layer < 0 || layer >= dims[a]) continue;
    const at = (p, q) => { const c = [0, 0, 0]; c[a] = layer; c[u[0]] = p; c[u[1]] = q; return c[0] + nx * (c[1] + ny * c[2]); };
    for (let q = bi0[u[1]]; q < bi1[u[1]]; q++) for (let p = bi0[u[0]]; p < bi1[u[0]]; p++) {
      const c0 = at(p, q); if (seen.has(c0) || (flags[c0] & 7) === LBM_SOLID) continue;
      const stack = [[p, q]], cells = []; seen.add(c0);
      while (stack.length) {
        const [pp, qq] = stack.pop(), c = at(pp, qq); cells.push(c);
        for (const [dp, dq] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const p2 = pp + dp, q2 = qq + dq; if (p2 < bi0[u[0]] || p2 >= bi1[u[0]] || q2 < bi0[u[1]] || q2 >= bi1[u[1]]) continue;
          const c2 = at(p2, q2); if (seen.has(c2) || (flags[c2] & 7) === LBM_SOLID) continue; seen.add(c2); stack.push([p2, q2]);
        }
      }
      let qin = 0, qout = 0, cx = 0, cy = 0, cz = 0;
      for (const c of cells) {
        const un = (side === 0 ? -1 : 1) * vel[a][c] * sc.velToSI * hM * hM; // outward normal flow, m3/s
        if (un < 0) qin += -un; else qout += un;
        const i = c % nx, j = ((c - i) / nx) % ny, k = (c - i - nx * j) / (nx * ny); cx += i; cy += j; cz += k;
      }
      const n = cells.length;
      vents.push({ face: FACE_LIST[2 * a + (side === 0 ? 1 : 0)], cells, area_m2: n * hM * hM, in_m3s: qin, out_m3s: qout, centre: [grid.origin[0] + (cx / n + 0.5) * h, grid.origin[1] + (cy / n + 0.5) * h, grid.origin[2] + (cz / n + 0.5) * h] });
    }
  }
  return vents.sort((x, y) => y.cells.length - x.cells.length);
}

// ───────────────────────── streamlines ─────────────────────────
/**
 * Streamlines of a velocity field (SI, on the lattice) as one `vectors` overlay: seeds are given as mm positions; each line is followed by a
 * midpoint rule with steps of half a voxel until it leaves the box, enters a wall, stalls (speed below `minSpeed`) or reaches `maxSteps`.
 * Returns { positions, vectors, lines } (Float32Array, Float32Array, Uint32Array of line starts) or null if nothing was drawn.
 */
function traceStreamlines({ grid, flags, U, seeds, minSpeed, maxSteps = 700, maxPoints = 300000 }) {
  const [nx, ny, nz] = grid.dims, h = grid.h, o = grid.origin;
  const sample = (x, y, z, out) => {
    const fx = (x - o[0]) / h - 0.5, fy = (y - o[1]) / h - 0.5, fz = (z - o[2]) / h - 0.5; if (fx < -0.5 || fy < -0.5 || fz < -0.5 || fx > nx - 0.5 || fy > ny - 0.5 || fz > nz - 0.5) return false;
    const i0 = Math.min(nx - 2, Math.max(0, Math.floor(fx))), j0 = Math.min(ny - 2, Math.max(0, Math.floor(fy))), k0 = Math.min(nz - 2, Math.max(0, Math.floor(fz))), tx = Math.min(1, Math.max(0, fx - i0)), ty = Math.min(1, Math.max(0, fy - j0)), tz = Math.min(1, Math.max(0, fz - k0));
    out[0] = out[1] = out[2] = 0;
    for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
      const c = (i0 + di) + nx * ((j0 + dj) + ny * (k0 + dk)), w = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty) * (dk ? tz : 1 - tz);
      out[0] += w * U[3 * c]; out[1] += w * U[3 * c + 1]; out[2] += w * U[3 * c + 2];
    }
    return true;
  };
  const isWall = (x, y, z) => { const i = Math.floor((x - o[0]) / h), j = Math.floor((y - o[1]) / h), k = Math.floor((z - o[2]) / h); return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz || (flags[i + nx * (j + ny * k)] & 7) === LBM_SOLID; };
  const P = [], V = [], L = [], v1 = [0, 0, 0], v2 = [0, 0, 0];
  for (const s of seeds) {
    if (P.length / 3 > maxPoints) break;
    let x = s[0], y = s[1], z = s[2]; const start = P.length / 3; let n = 0;
    if (isWall(x, y, z)) continue;
    for (; n < maxSteps; n++) {
      if (!sample(x, y, z, v1)) break; const sp = Math.hypot(v1[0], v1[1], v1[2]); if (sp < minSpeed) break;
      P.push(x, y, z); V.push(v1[0], v1[1], v1[2]);
      const ds = 0.5 * h; if (!sample(x + 0.5 * ds * v1[0] / sp, y + 0.5 * ds * v1[1] / sp, z + 0.5 * ds * v1[2] / sp, v2)) break; const s2 = Math.hypot(v2[0], v2[1], v2[2]); if (s2 < minSpeed) break;
      x += ds * v2[0] / s2; y += ds * v2[1] / s2; z += ds * v2[2] / s2; if (isWall(x, y, z)) break;
    }
    if (n >= 3) L.push(start); else { P.length = start * 3; V.length = start * 3; }
  }
  if (!L.length) return null;
  return { positions: Float32Array.from(P), vectors: Float32Array.from(V), lines: Uint32Array.from(L) };
}

/** Seeds for the streamlines: across the vents' inflow cells first, then spread through the fluid of the box and over the inlet plane. Deterministic. */
function pickSeeds(D, M, sc, vents, count) {
  const { grid, flags, h, dims: [nx, ny, nz], bi0, bi1, free, ax, sgn } = D, seeds = [], vel = [M.ux, M.uy, M.uz];
  let rng = 12345; const rnd = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
  const pos = (c) => { const i = c % nx, j = ((c - i) / nx) % ny, k = (c - i - nx * j) / (nx * ny); return [grid.origin[0] + (i + 0.5) * h, grid.origin[1] + (j + 0.5) * h, grid.origin[2] + (k + 0.5) * h]; };
  const inflowSeeds = [];
  for (const v of vents) for (const c of v.cells) { const a = FACE_LIST.indexOf(v.face) >> 1, outward = v.face[0] === '+' ? 1 : -1; if (vel[a][c] * outward < -1e-9) inflowSeeds.push(c); }
  const nIn = Math.min(Math.floor(count * 0.5), inflowSeeds.length);
  for (let s = 0; s < nIn; s++) seeds.push(pos(inflowSeeds[Math.floor((s + rnd() * 0.999) * inflowSeeds.length / nIn)]));
  if (free) { // a grid of seeds on the upstream plane
    const m = Math.ceil(Math.sqrt(count * 0.25)), u = [0, 1, 2].filter((q) => q !== ax), plane = sgn > 0 ? 2 : D.dims[ax] - 3;
    for (let q = 0; q < m; q++) for (let p = 0; p < m; p++) { const c3 = [0, 0, 0]; c3[ax] = plane; c3[u[0]] = Math.floor((p + 0.5) / m * D.dims[u[0]]); c3[u[1]] = Math.floor((q + 0.5) / m * D.dims[u[1]]); seeds.push(pos(c3[0] + nx * (c3[1] + ny * c3[2]))); }
  }
  let guard = 0;
  while (seeds.length < count && guard++ < count * 40) { // inside the body box, where the interesting flow is
    const c = [0, 1, 2].map((q) => Math.floor(bi0[q] + rnd() * (bi1[q] - bi0[q]))), id = c[0] + nx * (c[1] + ny * c[2]);
    if ((flags[id] & 7) === LBM_FLUID) seeds.push(pos(id));
  }
  return seeds;
}

// ───────────────────────── the simulation driver ─────────────────────────
const yieldNow = () => new Promise((r) => setTimeout(r, 0));

/** A CPU "device" with the same interface as the GPU one: step(k), macro(). */
function cpuDevice(S) { return { kind: 'cpu', S, async step(k) { lbmAdvance(S, k); }, macro: async () => ({ rho: S.rho, ux: S.ux, uy: S.uy, uz: S.uz }), setForce(a) { S.force = a; }, destroy() {} }; }

/**
 * Build the lattice, run it to a steady state (or the time cap) and average the last samples. Returns everything the result needs.
 * plan: { uRef (m/s), uLat, mode, ... } is computed by the caller; ctx: { progress(f), signal }.
 */
/** What goes in through the openings equals what comes out, within 10 %: one test, used to open the averaging window and again on the averaged flow, so "settled" means the same thing everywhere. */
const MASS_BALANCE_TOL = 0.1;
function ventsBalanced(D, M, sc) {
  const vs = findVents(D, { ux: M.ux, uy: M.uy, uz: M.uz }, sc), a = vs.reduce((t, v) => t + v.in_m3s, 0), b = vs.reduce((t, v) => t + v.out_m3s, 0);
  return !(a + b > 0) || Math.abs(a - b) / (0.5 * (a + b)) <= MASS_BALANCE_TOL;
}
// The run stops by a work budget, not by the clock: max_seconds is converted to lattice-cell updates at the ASSUMED rate of the backend (LBM_RATE, or rate_override), and the
// steps done are converted back at the same rate. The same input therefore stops on the same step with the same flags on any machine and any load. The wall clock only guards a
// machine that is slower than assumed: the WHOLE run (setup, every repeat after an unstable flow, the solve) may not take more than WALL_GUARD x the limit of wall time, so a run
// never goes much past a minute at the default limit, and a run that the guard stopped says NOT SETTLED with that reason. ctx.now (a clock in ms) can replace Date.now in tests.
const WALL_GUARD = 2.9; // well above the budget: a machine more than twice as slow as assumed still stops on the budget (the same step, the same numbers); the default 18 s limit is cut off at 52 s, so a run never reaches a minute
async function drive({ D, sim, dev, sc, air, fans, th, settings, ctx, plan, work, wall }) {
  const t0 = wall.now(), N = D.N, fluidIdx = [], workBase = work.done;
  for (let c = 0; c < N; c++) if ((D.flags[c] & 7) === LBM_FLUID) fluidIdx.push(c);
  const nf = fluidIdx.length, stride = Math.max(1, Math.floor(nf / 200000));
  const keOf = (M) => { let e = 0, n = 0, mx = 0; for (let q = 0; q < nf; q += stride) { const c = fluidIdx[q], m = M.ux[c] * M.ux[c] + M.uy[c] * M.uy[c] + M.uz[c] * M.uz[c]; e += m; n++; if (m > mx) mx = m; if (!(m < 1)) return { ke: NaN, umax: Math.sqrt(mx) }; } return { ke: e / n, umax: Math.sqrt(mx) }; };
  const checkEvery = Math.max(25, Math.round(plan.steps / 40)), chunk = dev.kind === 'gpu' ? Math.min(20, checkEvery) : Math.max(1, Math.min(checkEvery, Math.round(1.2e6 / N)));
  let wallHit = false, steps = 0, avgN = 0, steady = 0, lastKe = 0, converged = false, capped = false, timeAvg = false, umaxSeen = 0, sums = null, M = null, stopAfter = Infinity, keHist = [], tHist = [];
  let tRelW = 1; const tolKe = plan.windowed ? plan.windowTol || 3e-2 : 2e-3, tolT = plan.windowed ? 1e-2 : 1e-3, avgNeeded = plan.windowed ? 12 : th ? 6 : 5, hardMax = plan.steps * (th ? 3 : 1.6);
  while (steps < hardMax) {
    if (ctx.signal && ctx.signal.aborted) throw new Error('cancelled');
    let k = Math.min(chunk, checkEvery - (steps % checkEvery) || checkEvery); await dev.step(k); steps += k;
    if (dev.kind === 'cpu') await yieldNow();
    work.done = workBase + steps * N; const secs = work.done / work.rate, wallOut = (wall.now() - wall.t0) / 1000 > wall.limit; ctx.progress(Math.min(0.97, 0.12 + 0.82 * Math.max(Math.min(1, steps / plan.steps), secs / settings.max_seconds)));
    if (steps % checkEvery !== 0) continue;
    M = await dev.macro(); const { ke, umax } = keOf(M); umaxSeen = Math.max(umaxSeen, umax);
    if (!Number.isFinite(ke) || umax > 0.5) throw Object.assign(new Error(`the flow became unstable at step ${steps} (lattice speed ${Number.isFinite(umax) ? umax.toFixed(2) : 'NaN'}): use a finer resolution, a lower speed or a larger smagorinsky constant`), { unstable: true });
    if (fans.fans.length && updateFans(fans.fans, M, sc, D.h * 1e-3)) { fans.setForce(); dev.setForce(plan.force); }
    let rel = lastKe > 0 ? Math.abs(ke - lastKe) / lastKe : 1; lastKe = ke; keHist.push(ke);
    if (plan.windowed) { // the coarse lattice rocks between two states (an oscillating exchange through the vents): settled means the MEAN over twelve checks no longer moves, not the instant
      const W = 12, mean = (a0, a1) => { let t = 0; for (let q = a0; q < a1; q++) t += keHist[q]; return t / (a1 - a0); };
      rel = keHist.length >= 2 * W ? Math.abs(mean(keHist.length - W, keHist.length) - mean(keHist.length - 2 * W, keHist.length - W)) / mean(keHist.length - W, keHist.length) : 1;
    }
    let tmax = 0; if (th) { for (let c = 0; c < N; c++) if (th.T[c] > tmax) tmax = th.T[c]; tHist.push(tmax); }
    const tRel = th && tHist.length > 1 ? Math.abs(tHist[tHist.length - 1] - tHist[tHist.length - 2]) / Math.max(1e-9, Math.abs(tmax)) : 0;
    if (plan.windowed && th) { const W = 12, mean = (a0, a1) => { let t = 0; for (let q = a0; q < a1; q++) t += tHist[q]; return t / (a1 - a0); }; tRelW = tHist.length >= 2 * W ? Math.abs(mean(tHist.length - W, tHist.length) - mean(tHist.length - 2 * W, tHist.length - W)) / Math.max(1e-9, Math.abs(mean(tHist.length - W, tHist.length))) : 1; }
    if (steady < 3 && steps >= plan.earlyFrac * plan.steps && rel < tolKe && (!th || (plan.windowed ? tRelW : tRel) < tolT)) steady++; else if (rel >= tolKe || (th && (plan.windowed ? tRelW : tRel) >= tolT)) steady = 0;
    if (steps >= plan.earlyFrac * plan.steps && ((steady >= 2 && (avgN > 0 || ventsBalanced(D, M, sc))) || ((!plan.windowed || !settings.fast) && steps >= 0.7 * plan.steps) || secs > (plan.windowed ? 0.62 : 0.7) * settings.max_seconds)) { // averaging window
      if (steady < 2 && secs > (plan.windowed ? 0.62 : 0.7) * settings.max_seconds) timeAvg = true; // the time limit, not the flow, opened the window
      if (!sums) sums = { ux: new Float64Array(N), uy: new Float64Array(N), uz: new Float64Array(N), rho: new Float64Array(N), T: th ? new Float64Array(N) : null };
      for (let c = 0; c < N; c++) { sums.ux[c] += M.ux[c]; sums.uy[c] += M.uy[c]; sums.uz[c] += M.uz[c]; sums.rho[c] += M.rho[c]; if (th) sums.T[c] += th.T[c]; }
      avgN++;
      if (avgN >= avgNeeded) { // enough samples: the AVERAGED flow must also balance (in = out within 10 %) or the window keeps filling until the time limit
        const avg = { ux: new Float32Array(N), uy: new Float32Array(N), uz: new Float32Array(N) }; for (let c = 0; c < N; c++) { avg.ux[c] = sums.ux[c] / avgN; avg.uy[c] = sums.uy[c] / avgN; avg.uz[c] = sums.uz[c] / avgN; }
        const bal = ventsBalanced(D, avg, sc);
        // a forced stream (A5-fix) keeps averaging until its time mean settles too, up to the step limit
        if ((bal && (steady >= 2 || !plan.windowed || settings.fast)) || secs > settings.max_seconds || wallOut) { converged = steady >= 2 && bal; if (!converged && (timeAvg || !bal)) capped = true; if (wallOut && !bal && !(secs > settings.max_seconds)) wallHit = true; break; }
      }
    }
    if (secs > settings.max_seconds || wallOut) { capped = true; if (wallOut && !(secs > settings.max_seconds)) wallHit = true; break; }
  }
  if (!converged && !capped && work.done / work.rate > settings.max_seconds) capped = true; // out of budget whichever line ended the loop
  if (!sums) { M = M || await dev.macro(); sums = { ux: Float64Array.from(M.ux), uy: Float64Array.from(M.uy), uz: Float64Array.from(M.uz), rho: Float64Array.from(M.rho), T: th ? Float64Array.from(th.T) : null }; avgN = 1; }
  const mean = { ux: new Float32Array(N), uy: new Float32Array(N), uz: new Float32Array(N), rho: new Float32Array(N), T: th ? new Float32Array(N) : null };
  for (let c = 0; c < N; c++) { mean.ux[c] = sums.ux[c] / avgN; mean.uy[c] = sums.uy[c] / avgN; mean.uz[c] = sums.uz[c] / avgN; mean.rho[c] = sums.rho[c] / avgN; if (th) mean.T[c] = sums.T[c] / avgN; }
  return { mean, steps, converged, capped, wallHit, umaxSeen, avgN, seconds: (wall.now() - t0) / 1000, wallSeconds: (wall.now() - wall.t0) / 1000, keHist };
}

const AF_ASSUMPTIONS = [
  'Lattice Boltzmann, D3Q19, single relaxation time with a Smagorinsky large-eddy closure (constant 0.1 by default): the flow is incompressible to a few percent (lattice speeds at most about 0.1), turbulence is modelled, not resolved, and there is no wall function: near-wall speeds and wall shear are not reliable.',
  'The model is voxelised (conservative: a wall is never lost, a slot narrower than a voxel is closed). Walls are halfway bounce-back, so a wall sits within half a voxel of the surface and a curved surface is a staircase. Vents and gaps smaller than about 3 voxels are poorly resolved.',
  'The domain is a box around the model with a margin. Upstream and side faces carry the free-stream speed along the chosen direction, the downstream face is a pressure outlet at gauge 0; with no free stream every face is open at gauge 0. The box is finite, so a model that blocks much of it speeds the flow around it.',
  'A fan is a body force on a disc with a straight-line pressure/flow curve (pressure rise falls to zero at the maximum flow you give); it carries no swirl and no blade model.',
  'The reported flow is the average of the last samples; it is a steady-state estimate, not a transient. A flow that does not settle (vortex shedding) is averaged over the window and says so.',
  'Parts on a PCB are solid blocks that obstruct the air (no heat in forced mode). Bodies are solid and impermeable.',
];

/** The analysis run: forced airflow, or natural convection with conjugate conduction (experimental). */
async function runAirflow(input, ctx) {
  const t0 = Date.now(), clock = typeof ctx.now === 'function' ? ctx.now : Date.now, wall = { now: clock, t0: clock(), limit: 0 }, { settings: s0, warnings: sw, unused: su } = settingsOf(input), warnings = [...sw], settings = { ...s0 };
  const S = input.setup, cond = S.conditions; let natural = settings.mode === 'natural', assumedNatural = !!(((input.project && input.project.ext && input.project.ext[AF_ID]) || {}).settings || {}).assumed_mode; // natural convection that nobody asked for
  ctx.progress(0.01);
  const Tamb = cond.ambient.temperature_K, air = airProps(Tamb);
  settings.freeSpeed = natural ? 0 : settings.speed_ms > 0 ? settings.speed_ms : (cond.ambient.airspeed_ms || 0);
  if (!natural && !(settings.freeSpeed > 0) && !settings.fans.length) { // nothing drives the air: natural convection, said in the result (never a refusal)
    if (!((cond.heat || []).length)) throw new Error('nothing drives the air and nothing is hot: set the air speed (Analyze > Conditions > ambient, or the setting Air speed), add a fan (the set-airflow tool), or add a heat source (Analyze > Conditions > heat) for natural convection');
    natural = true; settings.mode = 'natural'; settings.freeSpeed = 0; assumedNatural = true;
    if (!(S.assumed || []).some((a) => a.kind === 'airflow')) warnings.unshift('ASSUMED: natural convection: no air speed or fan is set, so nothing blows on the model (set an air speed or a fan to run forced flow).');
  }
  settings.assumedNatural = assumedNatural;
  if (natural && !((cond.heat || []).length)) throw new Error('natural convection needs at least one heat source (Analyze > Conditions > heat)');
  const settingsAll = settings; let gpu = null;
  if (settings.backend !== 'cpu' && !natural) { gpu = await lbmGpuBackend(); if (!gpu) warnings.push(`WebGPU is not available${lbmGpuBackend.lastError ? ` (${lbmGpuBackend.lastError})` : ''}; the CPU solver is used with a smaller lattice.`); }
  if (natural && settings.backend === 'gpu') warnings.push('Natural convection runs on the CPU only (the thermal lattice is not on the GPU); the CPU solver is used.');
  const device = typeof navigator !== 'undefined' ? deviceClass(navigator) : 'laptop';
  if (settings.quality === 'auto' && settings.detail === 'fast') {
    const rate = settings.rate_override > 0 ? settings.rate_override : 0; // never measured: the plan and the stop must not depend on the machine's speed this second
    const pl = fastPlan(input, settings, { natural, gpu: !!gpu, device, rate });
    settings.quality = pl.quality; settings.flow_throughs = pl.flow_throughs; if (!(settings.h_mm > 0)) settings.h_mm = pl.h; if (!(settings.margin_mm > 0)) settings.margin_mm = +pl.margin.toFixed(2);
    settings.openVents = pl.openVents; settings.openVentsH = pl.hNeed; settings.fast = { rate: pl.rate, assumed: pl.assumed, coarse: !pl.resolved, predicted_s: pl.secs, hNeed: pl.hNeed, minWidth: pl.minWidth };
    warnings.push(pl.note);
  } else if (settings.quality === 'auto') {
    const pl = autoPlan(input, settings, { natural, gpu: !!gpu, device });
    if (pl.refuse) return refusedResult(pl, settings, natural, warnings);
    settings.quality = pl.quality; if (pl.h > 0 && !(settings.h_mm > 0)) settings.h_mm = pl.h; if (pl.margin > 0 && !(settings.margin_mm > 0)) settings.margin_mm = +pl.margin.toFixed(2);
    warnings.push(pl.note);
  } else if (natural && settings.quality === 'fine') { settings.max_seconds = Math.max(settings.max_seconds, 240); warnings.push('Fine resolution: the time limit is raised to at least 4 minutes so the run can settle.'); }
  if (!natural && (settings.quality === 'normal' || settings.quality === 'fine') && !settings.fast && !(settings.h_mm > 0) && settings.voxelizer !== 'centre') { // A5-fix: an explicit Normal or Fine forced run resolves its openings (ventFloorPlan)
    const pl = ventFloorPlan(input, settings, { gpu: !!gpu, device });
    if (pl) { settings.h_mm = pl.h; settings.ventFloor = pl; warnings.push(pl.note); }
  }
  wall.limit = WALL_GUARD * settings.max_seconds; // after the limit was last changed (Fine natural raises it)
  const work = { done: 0, get rate() { return settings.rate_override > 0 ? settings.rate_override : gpu ? LBM_RATE.gpu : natural ? LBM_RATE.cpuNatural : LBM_RATE.cpuForced; } }; // the work budget's clock (see drive)
  // everything that depends on the lattice, so it can be redone for the CPU when the GPU cannot take the grid
  const prepare = (backendKind, settings = settingsAll) => {
    const D = buildDomain(input, settings, { backendKind, device }), hM = D.h * 1e-3, g = G_STD, up = FACE_VEC[cond.ambient.gravity].map((v) => -v), w = [...D.warnings];
    const totalP = (cond.heat || []).reduce((a, x) => a + x.power_W, 0), bd = [0, 1, 2].map((k) => D.bb.hi[k] - D.bb.lo[k]), areaBox = 2 * (bd[0] * bd[1] + bd[1] * bd[2] + bd[0] * bd[2]) * 1e-6;
    const dT = natural ? (settings.delta_T_guess_K > 0 ? settings.delta_T_guess_K : Math.min(80, Math.max(5, totalP / (8 * areaBox)))) : 0;
    const fanSpeed = settings.fans.length ? Math.sqrt(2 * Math.max(...settings.fans.map((f) => f.dp_Pa)) / air.rho) : 0;
    const uRef = Math.max(0.05, natural ? Math.sqrt(g * air.beta * dT * D.maxDim * 1e-3) : settings.freeSpeed > 0 ? Math.max(settings.freeSpeed, fanSpeed * 0.5) : fanSpeed);
    const uLat = uLatFor(natural, settings.freeSpeed > 0), sc = lbmScaling({ h_m: hM, uRef, uLat, nu: air.nu, tauFloor: settings.min_tau });
    const force = new Float32Array(3 * D.N), fans = buildFans(D, settings, sc, air, force); w.push(...fans.warnings); const un = [...fans.unused];
    const uIn = FACE_VEC[settings.flow_dir].map((v) => v * (settings.freeSpeed > 0 ? settings.freeSpeed * sc.velFromSI : 0)), bnd = markBoundaries(D, uIn);
    const spec = { dims: D.dims, flags: D.flags, nu: sc.nuLat, cs: settings.smagorinsky, periodic: [false, false, false], uVel: bnd.uVel, uWall: [0, 0, 0], force: fans.fans.length ? force : null, hasForce: fans.fans.length > 0, u0: bnd.uVel };
    let thSpec = null, qInfo = null;
    if (natural) {
      const alphaAir = sc.nuLat / air.Pr, alpha = new Float32Array(D.N).fill(alphaAir), q = new Float32Array(D.N), capped = new Set(), cap = 10;
      for (let c = 0; c < D.N; c++) { const id = D.mat[c]; if (id > 0 && id < 251) { const a = alphaAir * D.owners[id].k / air.k; alpha[c] = Math.min(a, cap); if (a > cap) capped.add(D.owners[id].name); } }
      const cellsOf = (id) => { const l = []; for (let c = 0; c < D.N; c++) if (D.mat[c] === id) l.push(c); return l; };
      let Qin = 0;
      for (const hs of cond.heat || []) {
        let ids = []; if (hs.target.pcb != null) ids = D.partOwners.filter((id) => D.owners[id].name === hs.target.pcb); else if (D.bodyOwner.has(hs.target.body)) ids = [D.bodyOwner.get(hs.target.body)];
        const cells = ids.flatMap(cellsOf);
        if (!cells.length) { w.push(`Heat source "${hs.id}" (${hs.power_W} W) has no voxels to go into at this resolution; it is ignored.`); un.push({ kind: 'heat', id: hs.id, why: 'it has no material to go into' }); continue; }
        const per = hs.power_W * sc.dt / (air.rho * air.cp * hM ** 3) / cells.length; for (const c of cells) q[c] += per; Qin += hs.power_W;
      }
      qInfo = { Qin, capped: [...capped], alphaAir };
      thSpec = { alpha, q, T0: 0, Tref: 0, Tamb: 0, gbeta: g * air.beta * sc.accelToLat, up };
      if (capped.size) w.push(`Conduction in ${[...capped].join(', ')} is capped at a lattice diffusivity of ${cap} (conductivity about ${(cap / alphaAir * air.k).toFixed(0)} W/(m K)); that body is a little less conductive than its material says, so its peak is overstated.`);
    }
    const plan = { uRef, uLat, force, earlyFrac: settings.fast ? 0.25 : 0.4, windowed: !!settings.fast || (!natural && settings.freeSpeed > 0), windowTol: settings.fast ? 3e-2 : 1e-2, steps: Math.round(settings.flow_throughs * Math.max(...D.dims) / (uLat * (natural ? 0.5 : settings.freeSpeed > 0 ? 1 : 0.7))) };
    return { D, sc, fans, bnd, spec, thSpec, qInfo, plan, dT, uRef, w, un };
  };
  // BGK at a relaxation time near 1/2 is unstable around sharp features: on blow-up the run is repeated with a higher viscosity floor and says so
  const taus = [settings.min_tau, ...[0.53, 0.56, 0.62].filter((t) => t > settings.min_tau)]; let P, run, attempt = 0;
  for (const tau of taus) {
    attempt++; settings.min_tau_used = tau; const s1 = { ...settings, min_tau: tau };
    P = prepare(gpu ? 'gpu' : 'cpu', s1);
    if (attempt === 1 && gpu && settings.backend === 'auto' && P.D.N < 30000) { gpu = null; P = prepare('cpu', s1); }
    if (gpu && P.D.N > gpu.maxCells) { warnings.push(`This lattice has ${P.D.N.toLocaleString('en')} cells, more than this GPU's buffers hold (${gpu.maxCells.toLocaleString('en')}); the CPU solver is used with a smaller lattice.`); gpu = null; P = prepare('cpu', s1); }
    if (ctx.signal && ctx.signal.aborted) throw new Error('cancelled');
    ctx.progress(0.05);
    let sim = null, dev = null, th = null;
    if (gpu) {
      try { const g1 = await gpu.create(P.spec); dev = { kind: 'gpu', step: (k) => g1.step(k), macro: () => g1.macro(), setForce: (a) => g1.setForce(a), destroy: () => g1.destroy() }; }
      catch (e) { warnings.push(`WebGPU could not allocate this lattice (${String((e && e.message) || e).slice(0, 120)}); the CPU solver is used with a smaller lattice.`); gpu = null; P = prepare('cpu', s1); }
    }
    if (!gpu) { sim = createLbm({ ...P.spec, thermal: P.thSpec ? { ...P.thSpec } : undefined }); th = sim.thermal; dev = cpuDevice(sim); }
    ctx.progress(0.12);
    try { run = await drive({ D: P.D, sim, dev, sc: P.sc, air, fans: P.fans, th, settings: { ...settings }, ctx, plan: P.plan, work, wall }); dev.destroy(); break; }
    catch (e) { dev.destroy(); if (e.unstable && attempt >= taus.length) return unstableResult(settings, natural, warnings); if (!e.unstable) throw e; warnings.push(`The flow became unstable with a relaxation time floor of ${tau}; the run was repeated with ${taus[attempt]} (a higher viscosity: the simulated Reynolds number is lower). The repeat shares the time limit, so the total stays within it.`); }
  }
  warnings.push(...P.w);
  return { ...await postprocess({ input, D: P.D, run, sc: P.sc, air, settings, fans: P.fans, bnd: P.bnd, uRef: P.uRef, natural, qInfo: P.qInfo, gpu: !!gpu, warnings, ctx, t0, dT: P.dT, cond, Tamb, device }), unused: [...su, ...P.un] };
}

/** Everything after the run: fields, vents, dead zones, streamlines, summary rows, honest statements. */
async function postprocess({ input, D, run, sc, air, settings, fans, bnd, uRef, natural, qInfo, gpu, warnings, ctx, t0, dT, cond, Tamb, device }) {
  const { N, h, grid } = D, hM = h * 1e-3, M = run.mean, k = sc.velToSI;
  const speed = new Float32Array(N), vel = new Float32Array(3 * N), pres = new Float32Array(N), dead = new Float32Array(N);
  let maxSp = 0, maxAt = 0;
  for (let c = 0; c < N; c++) {
    if (D.sealed && D.sealed[c]) { speed[c] = 0; pres[c] = 0; continue; } // sealed air: still (vel stays 0)
    if ((D.flags[c] & 7) === LBM_SOLID) { speed[c] = NaN; pres[c] = NaN; dead[c] = NaN; continue; }
    const ux = M.ux[c] * k, uy = M.uy[c] * k, uz = M.uz[c] * k, sp = Math.hypot(ux, uy, uz); vel[3 * c] = ux; vel[3 * c + 1] = uy; vel[3 * c + 2] = uz; speed[c] = sp;
    pres[c] = (M.rho[c] - 1) / 3 * air.rho * k * k; if (sp > maxSp) { maxSp = sp; maxAt = c; }
  }
  const Mv = { ux: M.ux, uy: M.uy, uz: M.uz }, vents = findVents(D, Mv, sc);
  const posOf = (c) => { const [nx, ny] = D.dims, i = c % nx, j = ((c - i) / nx) % ny, kk = (c - i - nx * j) / (nx * ny); return [grid.origin[0] + (i + 0.5) * h, grid.origin[1] + (j + 0.5) * h, grid.origin[2] + (kk + 0.5) * h]; };
  // interior of the body box: where "dead" means something
  const [nx, ny] = D.dims; let nIn = 0, sumSp = 0; const interior = [];
  for (let kk = D.bi0[2] + 1; kk < D.bi1[2] - 1; kk++) for (let j = D.bi0[1] + 1; j < D.bi1[1] - 1; j++) for (let i = D.bi0[0] + 1; i < D.bi1[0] - 1; i++) { const c = i + nx * (j + ny * kk); if ((D.flags[c] & 7) === LBM_FLUID || (D.sealed && D.sealed[c])) { interior.push(c); sumSp += speed[c]; } }
  nIn = interior.length;
  const inflow = vents.reduce((a, v) => a + v.in_m3s, 0), outflow = vents.reduce((a, v) => a + v.out_m3s, 0), through = Math.min(inflow, outflow);
  // "settled" is ONE fact: the kinetic energy stopped changing AND what comes in equals what goes out (within 10 %). Every row, sentence and badge reads this.
  const massErr = inflow + outflow > 0 ? Math.abs(inflow - outflow) / (0.5 * (inflow + outflow)) : 0, unbalanced = massErr > MASS_BALANCE_TOL, settled = !!run.converged && !unbalanced;
  let ref = settings.freeSpeed > 0 ? settings.freeSpeed : 0, refNote = settings.freeSpeed > 0 ? 'the free-stream speed' : '';
  if (!(ref > 0)) { let s = 0, n = 0; for (const v of vents) for (const c of v.cells) { const a = FACE_LIST.indexOf(v.face) >> 1, o = v.face[0] === '+' ? 1 : -1; if ([M.ux, M.uy, M.uz][a][c] * o < 0) { s += speed[c]; n++; } } if (n) { ref = s / n; refNote = 'the mean speed through the inflow vents'; } }
  if (!(ref > 0) && fans.fans.length) { ref = Math.sqrt(2 * Math.max(...fans.fans.map((f) => f.dp0)) / air.rho) * 0.5; refNote = 'half the speed a fan pressure rise would give'; }
  if (!(ref > 0)) { ref = maxSp; refNote = 'the largest speed in the domain'; }
  let nDead = 0; for (const c of interior) { const d = speed[c] < settings.dead_frac * ref ? 1 : 0; dead[c] = d; nDead += d; }
  for (let c = 0; c < N; c++) if (!Number.isNaN(dead[c]) && dead[c] !== 1) dead[c] = 0;
  const rows = [];
  const add = (metric, value, unit, where) => { if (Number.isFinite(value)) rows.push({ metric, value, unit, ...(where ? { where } : {}) }); };
  add('max_speed', maxSp, 'm/s', posOf(maxAt)); add('reference_speed', ref, 'm/s');
  add('mean_speed_interior', nIn ? sumSp / nIn : 0, 'm/s');
  add('through_flow', through * 1000, 'L/s'); add('through_flow_cfm', through * 1000 * L_PER_S_TO_CFM, 'cfm');
  add('mass_balance_error', massErr, '');
  add('dead_zone_fraction', nIn ? nDead / nIn : 0, ''); add('dead_zone_volume', nDead * hM ** 3 * 1e6, 'cm3');
  add('interior_volume', nIn * hM ** 3 * 1e6, 'cm3');
  add('vents', vents.length, '');
  const listed = { area_mm2: listedVentArea(input) }; add('vent_area_listed', listed.area_mm2, 'mm²'); add('vent_area_found', vents.reduce((t, v) => t + v.area_m2 * 1e6, 0), 'mm²');
  vents.slice(0, 8).forEach((v, i) => { add(`vent_${i + 1}_in`, v.in_m3s * 1000, 'L/s', v.centre); add(`vent_${i + 1}_out`, v.out_m3s * 1000, 'L/s', v.centre); });
  fans.fans.forEach((f, i) => { add(`fan_${i + 1}_flow`, (f.q || 0) * 1000, 'L/s', f.center); add(`fan_${i + 1}_pressure_rise`, f.dp, 'Pa', f.center); });
  const Lc = D.maxDim * 1e-3; add('reynolds', ref * Lc / air.nu, '');
  add('cell_reynolds', maxSp * hM / air.nu, ''); add('lattice_mach', run.umaxSeen * Math.sqrt(3), '');
  add('voxel_size', h, 'mm'); add('lattice_cells', N, ''); add('lattice_budget', D.budget, ''); add('steps', run.steps, ''); add('converged', settled ? 1 : 0, '');
  add('solve_seconds', +run.seconds.toFixed(2), 's');
  const fastInfo = settings.fast || null, coarse = !!(fastInfo && fastInfo.coarse);
  if (fastInfo) { add('coarse', coarse ? 1 : 0, ''); if (D.opened && D.opened.components) { add('vent_count_design', D.opened.components, ''); add('vent_area_design', D.opened.fineArea_mm2, 'mm²'); add('vent_area_grid', D.opened.coarseArea_mm2, 'mm²'); } }
  const fields = [];
  const gridInfo = { origin: grid.origin, h, dims: D.dims, active: N, budget: D.budget };
  fields.push({ name: 'speed', unit: 'm/s', kind: 'voxel', data: speed, grid: gridInfo }, { name: 'velocity', unit: 'm/s', kind: 'vector', data: vel, grid: gridInfo },
    { name: 'pressure', unit: 'Pa', kind: 'voxel', data: pres, grid: gridInfo }, { name: 'dead_zone', unit: '', kind: 'voxel', data: dead, grid: gridInfo });
  if (natural && M.T) {
    const Tf = new Float32Array(N); let tmax = -Infinity, tAt = 0, tSolid = -Infinity, sAt = 0;
    for (let c = 0; c < N; c++) { if ((D.flags[c] & 7) === LBM_SOLID && !(D.mat[c] > 0 && D.mat[c] < 251)) { Tf[c] = NaN; continue; } Tf[c] = M.T[c] + Tamb - 273.15; if (D.mat[c] > 0 && D.mat[c] < 251 && M.T[c] > tSolid) { tSolid = M.T[c]; sAt = c; } if (M.T[c] > tmax) { tmax = M.T[c]; tAt = c; } }
    fields.push({ name: 'temperature', unit: 'C', kind: 'voxel', data: Tf, grid: gridInfo });
    add('max_temperature', tSolid + Tamb - 273.15, '°C', posOf(sAt)); add('max_temperature_rise', tSolid, 'K'); add('max_air_temperature_rise', tmax, 'K', posOf(tAt)); add('heat_in', qInfo.Qin, 'W'); add('delta_T_guess', dT, 'K');
  }
  // streamlines: an overlay of the package
  let streamNote = '';
  if (settings.streamlines > 0 && typeof forge !== 'undefined' && forge.scene && forge.scene.overlay) {
    try {
      const U = new Float32Array(3 * N); for (let c = 0; c < 3 * N; c++) U[c] = vel[c];
      const seeds = pickSeeds(D, Mv, sc, vents, settings.streamlines), sl = traceStreamlines({ grid, flags: D.flags, U, seeds, minSpeed: Math.max(1e-4, 0.01 * ref) });
      if (sl) { await forge.scene.overlay('streamlines', { kind: 'vectors', positions: sl.positions, vectors: sl.vectors, lines: sl.lines, unit: 'm/s', label: 'Airflow streamlines', validity: natural ? 'experimental' : 'estimate' }); streamNote = `${sl.lines.length} streamlines drawn (layer ${AF_ID}:streamlines).`; }
    } catch (e) { streamNote = 'Streamlines could not be drawn: ' + String((e && e.message) || e).slice(0, 100); }
  }
  // honest statements
  warnings.push(`Lattice: ${D.dims.join('×')} = ${N.toLocaleString('en')} cells of ${h.toFixed(3)} mm (${settings.fast ? `voxel set by the fast plan${settings.fast.coarse ? ', a coarse grid' : ''}, not by a cell budget;` : settings.ventFloor ? `voxel set by the narrowest opening, ${settings.ventFloor.across.toFixed(1)} voxels across it, not by the ${settings.quality} budget of ${D.budget.toLocaleString('en')};` : `budget ${D.budget.toLocaleString('en')} for ${settings.quality}`} on ${gpu ? (device === 'phone' ? 'a phone GPU' : 'a laptop GPU') : settings.backend === 'cpu' ? 'the CPU' : 'the CPU fallback'}; hard limit ${LBM_HARD_LIMIT.toLocaleString('en')}). Margin ${D.margin.toFixed(1)} mm around the model; ${D.solid.toLocaleString('en')} solid cells.`);
  if (device === 'phone' && gpu) warnings.push('Phone: the lattice is limited to about 64³ cells, so vents and walls are coarse; treat the result as a first look.');
  warnings.push(`Solver: ${gpu ? 'WebGPU' : 'CPU'}, ${run.steps.toLocaleString('en')} steps (${run.avgN} averaged samples) in ${run.seconds.toFixed(1)} s; ${settled ? (settings.fast || natural || !(settings.freeSpeed > 0) ? 'the kinetic energy settled (relative change under 0.2 % per interval) and the mass balance closed' : 'the mean kinetic energy over twelve checks settled (it moved under 1 % from the twelve before: a body in a stream sheds a wake, so the instant keeps moving and the time mean is the answer) and the mass balance closed') : run.converged && unbalanced ? `the kinetic energy settled but the mass balance did not close (${(massErr * 100).toFixed(0)} % apart): NOT converged, treat the numbers as a snapshot` : run.wallHit ? `stopped by the wall-clock guard (${(WALL_GUARD * settings.max_seconds).toFixed(0)} s): NOT settled, treat the numbers as a snapshot` : run.capped ? `stopped at the time limit (${settings.max_seconds} s): NOT converged, treat the numbers as a snapshot` : 'did not fully settle in the planned number of steps: treat the numbers as approximate'}.`);
  warnings.push(`Scaling: lattice speed ${sc.uLat} stands for ${uRef.toFixed(2)} m/s; time step ${(sc.dt * 1e6).toFixed(2)} µs; lattice viscosity ${sc.nuLat.toFixed(5)} (tau ${(3 * sc.nuLat + 0.5).toFixed(3)})${sc.raised ? `; the real viscosity would give ${sc.nuPhysLat.toFixed(5)}, below the stable limit, so the viscosity is RAISED to the limit and the simulated Reynolds number is lower than the real one (the Smagorinsky term models the missing turbulence only in part)` : ''}. Largest lattice Mach number ${(run.umaxSeen * Math.sqrt(3)).toFixed(2)}.`);
  warnings.push(`Dead zone: interior air slower than ${(settings.dead_frac * 100).toFixed(1)} % of ${refNote} (${ref.toFixed(3)} m/s) = ${(settings.dead_frac * ref).toFixed(3)} m/s; ${settled ? `${nIn} interior cells, ${nDead} dead.` : 'n/a (not settled): the flow is a snapshot, so no dead-air share is given.'}`);
  if (!vents.length) warnings.push('No vents were found: the body box has no opening in its wall layers at this voxel size (vents narrower than a voxel are closed by the conservative voxelizer). The air inside moves only when a fan or a heat source drives it.');
  { // ONE account of the openings (said nowhere else on the card: the rows carry the numbers, this note explains them): designed vents (the clause Heat states), the
    // openings the model has, the grid cells opened for them in a coarse grid, what the grid resolves (= the Vent rows), and a grid layer that is outside air read past
    const A = (x) => `${Math.round(x)} mm²`, fa = vents.reduce((t, v) => t + v.area_m2 * 1e6, 0), o = D.opened && D.opened.fineArea_mm2 > 0 ? D.opened : null, pl = (n) => `${n} opening${n === 1 ? '' : 's'}`, cell = (n) => `${n} cell${n === 1 ? '' : 's'}`;
    const va = ventAccount(((input.project && input.project.ext && input.project.ext['xyz.mdhv.thermal-estimate']) || {}).vents), shown = Math.min(8, vents.length);
    const bits = [va.designed_mm2 > 0 ? `designed vents ${A(va.designed_mm2)}` : 'designed vents 0 mm² (ports, holes and seams are openings, not vents)'];
    if (o) {
      bits.push(`the model has ${pl(o.components)}, ${A(o.fineArea_mm2)} (measured at ${o.hProbe.toFixed(2)} mm${va.designed_mm2 > o.fineArea_mm2 + 0.5 ? ', which closes part of the narrow slots' : ''})`);
      const shut = o.columns - o.open;
      bits.push(o.coarse ? `the ${h.toFixed(2)} mm grid cannot resolve them, so ${cell(o.columns)} of wall, ${A(o.coarseArea_mm2)}, were given to them${shut > 0 ? `; a part sits in ${shut} of those, so ${o.open} ${o.open === 1 ? 'is' : 'are'} open` : ''}`
        : [o.columns > 0 ? `the voxelizer keeps only the ${h.toFixed(2)} mm voxels wholly inside an opening, so the openings at least two voxels wide were given their area back: ${cell(o.columns)} of wall, ${A(o.coarseArea_mm2)} (${o.reopened} of them reopened)${shut > 0 ? `; a part sits in ${shut} of those, so ${o.open} ${o.open === 1 ? 'is' : 'are'} open` : ''}` : '',
          o.narrow > 0 ? `${o.narrow === o.components ? (o.narrow === 1 ? 'it is' : 'all are') : `${o.narrow} ${o.narrow === 1 ? 'is' : 'are'}`} narrower than two voxels and ${o.narrow === 1 ? 'stays' : 'stay'} as the voxelizer leaves ${o.narrow === 1 ? 'it' : 'them'} (a finer grid resolves ${o.narrow === 1 ? 'it' : 'them'})` : ''].filter(Boolean).join('; '));
    }
    const same = o && Math.round(fa) === Math.round(o.coarseArea_mm2); // the cells given are exactly what the grid resolves: the area is said once
    bits.push(`the grid resolves ${same ? `those cells as ${pl(vents.length)}` : `${pl(vents.length)}, ${A(fa)}`}${vents.length ? (vents.length > shown ? ` (the Vent rows show the ${shown} largest of ${vents.length})` : ` (the Vent rows)`) : ''}`);
    if (D.shifted.length) bits.push(`the case only just reaches into the outer grid layer on ${D.shifted.join(', ')}, so the wall is read one layer in (that layer is outside air, not an opening)`);
    warnings.push(`Openings: ${bits.filter(Boolean).join('; ')}.${vents.length ? ' Each Vent row gives the air in and out through it.' : ''}`);
  }
  if (interior.length < 8) warnings.push('The model has almost no air inside its bounding box, so the dead-zone numbers mean little.');
  if (streamNote) warnings.push(streamNote);
  if (unbalanced) warnings.push(`Mass balance: vents bring in ${flowText(inflow)} and take out ${flowText(outflow)} (${(massErr * 100).toFixed(0)} % apart): the flow has not settled, or leaks through cells that are not in a wall layer.`);
  // a body with no material is announced once, by the setup ("Body ... has no material; PLA is assumed.")
  if (natural) {
    warnings.push(`Natural convection is EXPERIMENTAL: the temperature lattice (D3Q7, Boussinesq buoyancy, conducting solids in the same lattice) reproduces the de Vahl Davis cavity within 2 %, but the enclosure case against OpenFOAM has not been run (skipped), so this result never drives a pass or fail. Conduction in the solids is solved with a pseudo heat capacity (the steady state is right, the time it takes is not physical). Radiation is not modelled: surface temperatures are overstated where radiation matters. The temperature at the open faces is ambient where air comes in and zero gradient where it leaves. Estimated temperature rise used to set the time step: ${dT.toFixed(0)} K.`);
    if (qInfo && qInfo.Qin > 0) warnings.push(`Heat in ${qInfo.Qin.toFixed(2)} W. No heat balance is checked in this phase.`);
  } else warnings.push(validityFor(input, settingsOf(input).settings).why);
  if (run.mean && !natural && D.dims.some((d) => d < 24)) warnings.push('A side of the lattice is under 24 cells: the flow there is coarse.');
  warnings.push(...AF_ASSUMPTIONS.map((a) => 'Assumption: ' + a));
  // a result that cannot be read as an answer is marked so, instead of showing a normal-looking zero
  const vi = ventInfo(input), dropped = warnings.find((w) => /has no voxels to go into/.test(w));
  let invalid;
  if (vi.count > 0 && vents.length === 0) invalid = `The grid is too coarse to see the vents: the design has ${vi.count} vent opening${vi.count === 1 ? '' : 's'} (narrowest ${vi.minWidth ? vi.minWidth.toFixed(1) + ' mm' : 'unknown'}) but the ${h.toFixed(2)} mm voxels closed all of them, so the flow through them reads zero. Try Fine.`;
  else if (natural && vi.count === 0 && D.opened && D.opened.components === 0) invalid = 'This enclosure has no openings: no vent or port was found in its walls, so no air can move through it and there is no through-flow to report (the heat can only leave through the walls, which Heat shows). Add vents (Next steps > add vents, or say "add vents") and run Airflow again.';
  else if (natural && dropped) invalid = `A heat source is smaller than the grid can hold (${dropped.replace(/ \(.*$/, '')}), so its heat was left out and the temperatures are too low. Try Fine.`;
  let fix = null;
  const riseRow = rows.find((x) => x.metric === 'max_air_temperature_rise'), snap = `${riseRow ? `The air inside had warmed by ${riseRow.value.toFixed(0)} K` : 'The run'} and ${+(through * 1e6).toPrecision(2)} mL/s was moving through the vents at that moment`;
  // The out-of-the-box run (natural convection nobody asked for, grid sized to the time limit) keeps its numbers when time runs out: they are labelled NOT CONVERGED and the one tap that allows more time is offered.
  // A run the person set up (their mode, resolution or grid) keeps the stricter rule: numbers that change with the time limit are not an answer.
  const quick = !!fastInfo && !!settings.assumedNatural;
  if (quick && natural && !invalid && !settled) {
    const more = Math.min(900, Math.max(30, Math.ceil(settings.max_seconds * 2.5 / 5) * 5));
    fix = { label: `Allow ${more >= 90 ? Math.round(more / 60) + ' min' : more + ' s'} and run`, settings: { max_seconds: more }, seconds: more };
  } else if (!invalid && natural && !settled) { // a snapshot of a flow that was still developing (or an impulsive start): numbers that change with the time limit are not an answer
    const more = Math.min(900, Math.max(30, Math.ceil(settings.max_seconds * 2.5 / 5) * 5));
    invalid = `The flow had not settled when the run ended (${run.converged ? `the mass balance is ${(massErr * 100).toFixed(0)} % apart` : run.wallHit ? 'the wall-clock guard stopped it: this machine is slower than assumed' : run.capped ? `the ${Math.round(settings.max_seconds)} s time limit was used up (counted in lattice updates, not by the clock)` : 'its step limit'}), so these numbers are a snapshot, not an answer. ${snap}. Allow ${more >= 90 ? Math.round(more / 60) + ' min' : more + ' s'} and run it again.`;
    fix = { label: `Allow ${more >= 90 ? Math.round(more / 60) + ' min' : more + ' s'} and run`, settings: { max_seconds: more }, seconds: more };
  } else if (!invalid && natural && !quick && ((nIn > 0 && nDead / nIn > 0.98) || through < 1e-9)) {
    invalid = `The air inside settled without moving: every part of the inside reads as dead air and the flow through the vents is ${through < 1e-9 ? 'zero' : +(through * 1e6).toPrecision(2) + ' mL/s'}. That is what a grid that closes the slots gives, not what the design does, so it is not shown as an answer. ${snap}. Use a finer resolution, or Heat for the vent flow.`;
  }
  if (invalid && fastInfo && !fix) { // the quick run could not give an answer: the one tap is the finer grid that shows the vents
    let ap = null; try { ap = autoPlan(input, { ...settings, quality: 'auto', margin_mm: 0, max_seconds: 30 }, { natural, gpu: !!gpu, device }); } catch (_) { ap = null; }
    const need = ap && ap.refuse && ap.capNeed > 0 && ap.capNeed <= 900 ? ap.capNeed : null;
    if (need) { fix = { label: `More detail (slower): ${need >= 90 ? Math.round(need / 60) + ' min' : need + ' s'}`, settings: { detail: 'more', max_seconds: need }, seconds: need }; invalid += ` The quick run is coarse (${h.toFixed(2)} mm voxels); More detail (slower) uses ${ap.hNeed.toFixed(2)} mm voxels and takes about ${need >= 90 ? Math.round(need / 60) + ' min' : need + ' s'} here.`; }
  }
  if (coarse) warnings.unshift(`COARSE RESULT, lower confidence: ${h.toFixed(2)} mm voxels (fast mode). ${settled ? 'The averaged kinetic energy and temperature settled (the mean over twelve checks moved under 3 % and 1 %; the coarse lattice rocks between states, so an instant is not compared)' : 'It did not settle'}. Use it to see where air goes and how large the flow is, not as a number to design to; "More detail (slower)" runs the fine grid.`);
  if (quick && natural && !invalid && ((nIn > 0 && nDead / nIn > 0.98) || through < 1e-9)) warnings.unshift(`Almost all of the inside reads as slow air at this ${h.toFixed(2)} mm voxel (${+(through * 1e6).toPrecision(2)} mL/s through the vents): at a coarse grid that is as likely to be the slots closing as the design, so read it as "little air movement", not a measured zero. More detail (slower) uses a finer grid.`);
  if (run.wallHit) warnings.unshift(`NOT SETTLED: the run was stopped by the wall-clock guard after ${run.wallSeconds.toFixed(0)} s (${WALL_GUARD}x the ${Math.round(settings.max_seconds)} s limit), before the flow settled: this machine is slower than the time limit assumes. The numbers are a snapshot. Allow more time, or use a coarser grid.`);
  else if (natural && !settled) warnings.unshift(`NOT CONVERGED: ${run.converged ? `the kinetic energy settled but the mass balance is ${(massErr * 100).toFixed(0)} % apart, so the flow has not settled` : `the run stopped at ${run.capped ? 'the time limit' : 'its step limit'} before the flow settled`}; the numbers are a snapshot. Run again with a longer time limit or the Fine resolution.`);
  if (invalid) warnings.unshift(invalid);
  ctx.progress(1);
  return { summary: rows, fields, warnings, validity: natural ? 'experimental' : invalid ? 'estimate' : validityFor(input, settingsOf(input).settings).validity, ...(invalid ? { invalid } : {}), ...(fix ? { fix } : {}), ...(natural ? { na: ['dead-zone-fraction', 'through-flow'] } : {}) };
}

// ───────────────────────── validity: when may a forced-flow run be called "validated" (X-7, CX-10, A5-fix) ─────────────────────────
// Spec 4 (A5 phase 1): "estimate -> validated for velocities once the cases pass", and an analysis returning validated must pass every one
// of the cases that gate it (the harness fails the run otherwise). As for Thermal 3D (A2, RN-2), a result is validated only for inputs a reference
// answers: this run's inputs must be exactly those of the enclosure compared with OpenFOAM (same geometry, materials, PCB parts,
// conditions and every Airflow setting, resolution and backend included), AND every case of analysis-validation/cases/airflow.json that gates
// forced flow must pass. The signature is a 2 x 53-bit hash of the canonical JSON of those inputs (an identity check, not a security measure);
// test_airflow.mjs recomputes it from the case so it cannot go stale. suite_passes is the state of those cases as last run by the harness.
// The OpenFOAM reference made in CX-10 (docs/status/CX-10.md) gives 0.966 L/s through the vents; CX-10's package gave 0.321 L/s (66.7 % low).
// Since A5-fix (docs/status/A5-fix.md: openings at their true area, 8 voxels across the narrowest one at Normal, lattice speed 0.08) the package
// gives 0.940 L/s at the case's settings, 2.6 % low against 10 %, and every forced-flow and reference-problem case passes.
// Owner's decision (20 Dec 2026): "airflow reads validated for its forced-flow reference case only. The natural-convection case has no reference
// yet, so it stays out of that label". So suite_passes is TRUE for forced flow: the reference inputs read `validated`, every other input stays
// `estimate`. enclosure-natural-vs-chtmultiregionfoam is SKIPPED (no chtMultiRegionFoam reference exists) and is scoped `validates: "natural"`
// in the case file, so it gates natural convection only; natural convection stays `experimental` and is never validated here.
// Set suite_passes back to false, with a blocked_by, if a forced-flow case stops passing.
const VALIDATION = {
  case: 'airflow/enclosure-forced-vs-openfoam', reference: 'analysis-validation/reference/airflow-enclosure-openfoam.json',
  signature: '0672258b06b54214ee6e2b1112a1',
  scope: 'forced',
  suite_passes: true,
};
const afCanonical = (v) => Array.isArray(v) ? `[${v.map(afCanonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${afCanonical(v[k])}`).join(',')}}` : JSON.stringify(v === undefined ? null : v);
function afHash53(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
/** The identity of a run's inputs: geometry (vertices to 1 µm), materials, PCB parts, conditions, listed vents and the parsed settings. */
function inputsSignature(input, settings) {
  const setup = input.setup || {}, cond = setup.conditions || {}, te = input.project && input.project.ext && input.project.ext['xyz.mdhv.thermal-estimate'];
  const doc = {
    bodies: input.bodies.map((b) => ({ name: b.name, positions: Array.from(b.positions, (x) => Math.round(x * 1000)), indices: Array.from(b.indices) })),
    materials: (setup.bodies || []).map((b) => ({ name: b.name, props: b.material && b.material.props })),
    conditions: { ambient: cond.ambient, heat: cond.heat, mounts: cond.mounts },
    pcb: setup.pcb ? (setup.pcb.components || []).map((c) => ({ name: c.name, kind: c.kind, role: c.role, box: c.box, material: c.material })) : [],
    vents: (te && Array.isArray(te.vents)) ? te.vents : [], settings,
  };
  const t = afCanonical(doc);
  return afHash53(t, 1) + afHash53(t, 2);
}
/** { validity, why } of a forced-flow run under the rule above; `record` is injectable for tests. */
function validityFor(input, settings, record = VALIDATION) {
  const sig = inputsSignature(input, settings);
  if (!record || !record.signature || sig !== record.signature) return { validity: 'estimate', signature: sig, why: 'Validity "estimate": the lid-driven cavity (Ghia), flow past a cylinder (Strouhal number) and a channel flow (Poiseuille) cases pass in analysis-validation/cases/airflow.json, and only a run whose inputs are exactly those of the vented enclosure compared with OpenFOAM could be validated; this run\'s inputs differ, so the velocities are not claimed as validated.' };
  if (!record.suite_passes) return { validity: 'estimate', signature: sig, why: `Validity "estimate": this run's inputs are those of the enclosure compared with OpenFOAM through the Alloy Runner (${record.case}), but Airflow forced flow is validated only once every case of analysis-validation/cases/airflow.json that gates it passes, and ${record.blocked_by}.` };
  return { validity: 'validated', signature: sig, why: `Validity "validated": this run's inputs are exactly those of ${record.case}, which agrees with the OpenFOAM reference ${record.reference} (0.940 against 0.966 L/s through the vents, 2.6 % low, tolerance 10 %), and every case of analysis-validation/cases/airflow.json that gates forced flow passes. The claim covers forced flow at exactly these inputs; any other input is an estimate, and natural convection has no reference yet and stays experimental.` };
}

/** The run that was not started: the grid the time allows cannot see the vents. Rows say what is needed; nothing is drawn. */
function refusedResult(pl, settings, natural, warnings) {
  const mins = (x) => (x >= 90 ? Math.round(x / 60) + ' min' : Math.round(x) + ' s'), canFix = pl.capNeed > 0 && pl.capNeed <= 900;
  const msg = `The grid is too coarse to see the vents, so airflow was not run in ${settings.max_seconds} s. The narrowest vent is ${pl.minWidth.toFixed(1)} mm, which needs voxels of ${pl.hNeed.toFixed(2)} mm (about ${mins(pl.secsNeed)} on this device); the time limit allows only ${pl.hTime.toFixed(2)} mm, and a grid that coarse closes the slots and reports no flow. ${canFix ? `Allow ${mins(pl.capNeed)} to run it properly` : 'This device cannot do that in a reasonable time'}; Heat and Heat 3D give the temperatures and the vent flow meanwhile.`;
  const rows = [{ metric: 'narrowest_vent', value: pl.minWidth, unit: 'mm' }, { metric: 'voxel_needed', value: +pl.hNeed.toFixed(3), unit: 'mm' }, { metric: 'voxel_allowed', value: +pl.hTime.toFixed(3), unit: 'mm' }, { metric: 'seconds_needed', value: Math.round(pl.secsNeed), unit: 's' }];
  return { summary: rows, fields: [], warnings: [msg, ...warnings, 'Nothing was solved: a grid that closes the vents would report no flow, which is not what the design does.'], validity: natural ? 'experimental' : 'estimate', invalid: msg, ...(canFix ? { fix: { label: `Allow ${mins(pl.capNeed)} and run`, settings: { max_seconds: pl.capNeed }, seconds: pl.capNeed } } : {}), ...(natural ? { na: ['dead-zone-fraction', 'through-flow'] } : {}) };
}

/** Every retry blew up: a plain message (not the solver's words) and, when the time limit is the short one, a one-tap fix with the default limit. */
const UNSTABLE_FIX_S = 18; // the seeded natural-convection limit (src/analysis/defaults.js AIRFLOW_SECONDS)
function unstableResult(settings, natural, warnings) {
  const short = settings.max_seconds < UNSTABLE_FIX_S;
  const msg = `Airflow did not finish: the air flow went unstable on the grid ${settings.max_seconds} s allows, so there are no numbers. ${short ? `Allow ${UNSTABLE_FIX_S} s and run again (a finer grid stays stable).` : 'Use a finer resolution or a lower air speed and run again.'}`;
  return { summary: [{ metric: 'time_limit', value: settings.max_seconds, unit: 's' }], fields: [], warnings: [msg, ...warnings], validity: natural ? 'experimental' : 'estimate', invalid: msg,
    ...(short ? { fix: { label: `Allow ${UNSTABLE_FIX_S} s and run`, settings: { max_seconds: UNSTABLE_FIX_S }, seconds: UNSTABLE_FIX_S } } : {}), ...(natural ? { na: ['dead-zone-fraction', 'through-flow'] } : {}) };
}

async function loadSettings() { try { const v = await forge.storage.project.get('settings'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }

/** Settings of this package stored in the project (ext[<id>].settings), merged under `override`. */
function settingsOf(input, override) {
  const stored = input && input.project && input.project.ext && input.project.ext[AF_ID] && input.project.ext[AF_ID].settings;
  return parseSettings({ ...(stored || {}), ...(override || {}) });
}

// ───────────────────────── reference problems (used by analysis-validation/cases/airflow.json) ─────────────────────────
// Each builds a small lattice problem with a published answer and runs the same collision-streaming core. They are in the package so the
// harness can call them through __core; they are not used by the analysis itself.

/** Ghia, Ghia and Shin (1982), J. Comput. Phys. 48, tables I and II: u along the vertical and v along the horizontal centreline of the lid-driven cavity. Transcribed from memory of the tables, not re-checked against the paper. */
const GHIA = {
  y: [1.0, 0.9766, 0.9688, 0.9609, 0.9531, 0.8516, 0.7344, 0.6172, 0.5, 0.4531, 0.2813, 0.1719, 0.1016, 0.0703, 0.0625, 0.0547, 0],
  x: [1.0, 0.9688, 0.9609, 0.9531, 0.9453, 0.9063, 0.8594, 0.8047, 0.5, 0.2344, 0.2266, 0.1563, 0.0938, 0.0781, 0.0703, 0.0625, 0],
  u: { 100: [1, 0.84123, 0.78871, 0.73722, 0.68717, 0.23151, 0.00332, -0.13641, -0.20581, -0.2109, -0.15662, -0.1015, -0.06434, -0.04775, -0.04192, -0.03717, 0], 1000: [1, 0.65928, 0.57492, 0.51117, 0.46604, 0.33304, 0.18719, 0.05702, -0.0608, -0.10648, -0.27805, -0.38289, -0.2973, -0.2222, -0.20196, -0.18109, 0] },
  v: { 100: [0, -0.05906, -0.07391, -0.08864, -0.10313, -0.16914, -0.22445, -0.24533, 0.05454, 0.17527, 0.17507, 0.16077, 0.12317, 0.1089, 0.10091, 0.09233, 0], 1000: [0, -0.21388, -0.27669, -0.33714, -0.39188, -0.5155, -0.42665, -0.31966, 0.02526, 0.32235, 0.33075, 0.37095, 0.32627, 0.30353, 0.29012, 0.27485, 0] },
};
function lagrange4(xs, ys, x) { // cubic through the four nearest of an increasing xs
  let k = 0; while (k < xs.length - 2 && xs[k + 1] < x) k++; const a = Math.max(0, Math.min(xs.length - 4, k - 1)); let r = 0;
  for (let i = a; i < a + 4; i++) { let t = ys[i]; for (let j = a; j < a + 4; j++) if (j !== i) t *= (x - xs[j]) / (xs[i] - xs[j]); r += t; }
  return r;
}

/**
 * Lid-driven cavity (quasi-2D: two layers, periodic in z), N fluid cells a side, lid speed 0.1, Smagorinsky off. Runs until the kinetic
 * energy changes by less than `tol` over 2000 steps (or maxSteps). Returns { eu, ev, steps }: the largest difference to Ghia et al. over the 17 points of each
 * centreline, in units of the lid speed.
 */
const REF_MEMO = new Map();
const memo = (name, fn) => (a) => { const key = name + JSON.stringify(a); if (!REF_MEMO.has(key)) REF_MEMO.set(key, fn(a)); return REF_MEMO.get(key); };
function refCavityRaw({ Re, N, maxSteps = 200000, tol = 1e-4 }) {
  const nx = N + 2, ny = N + 2, nz = 2, flags = new Uint8Array(nx * ny * nz), U = 0.1;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const c = x + nx * (y + ny * z); if (y === ny - 1) flags[c] = LBM_MOVING; else if (x === 0 || x === nx - 1 || y === 0) flags[c] = LBM_SOLID; }
  const S = createLbm({ dims: [nx, ny, nz], flags, nu: U * N / Re, cs: 0, periodic: [false, false, true], uWall: [U, 0, 0] });
  let last = 0, steps = 0;
  while (steps < maxSteps) { lbmAdvance(S, 2000); steps += 2000; const e = lbmKinetic(S); if (Math.abs(e - last) / e < tol) break; last = e; }
  const at = (x, y) => x + nx * y, us = [0], ys = [0], vs = [0], xs = [0];
  for (let j = 0; j < N; j++) { ys.push((j + 0.5) / N); us.push((S.ux[at(N / 2, j + 1)] + S.ux[at(N / 2 + 1, j + 1)]) / 2 / U); } ys.push(1); us.push(1);
  for (let i = 0; i < N; i++) { xs.push((i + 0.5) / N); vs.push((S.uy[at(i + 1, N / 2)] + S.uy[at(i + 1, N / 2 + 1)]) / 2 / U); } xs.push(1); vs.push(0);
  let eu = 0, ev = 0;
  for (let k = 0; k < GHIA.y.length; k++) { eu = Math.max(eu, Math.abs(lagrange4(ys, us, GHIA.y[k]) - GHIA.u[Re][k])); ev = Math.max(ev, Math.abs(lagrange4(xs, vs, GHIA.x[k]) - GHIA.v[Re][k])); }
  return { eu, ev, steps };
}

/**
 * Schaefer and Turek (1996) benchmark 2D-2, Re 100: a cylinder in a channel (H = 0.41, D = 0.1, length 2.2, centre 0.2 from the inlet and
 * from the lower wall) with a parabolic inflow, mean speed 2/3 of the peak. H fluid cells across. Returns the Strouhal number f D / U_mean
 * from the zero crossings of the transverse velocity 0.6 downstream of the inlet (reference range 0.2950 to 0.3050).
 */
function refCylinderRaw({ H, steps }) {
  const Lc = Math.round(2.2 * H / 0.41), nx = Lc + 2, ny = H + 2, nz = 2, Dl = 0.1 * H / 0.41, R = Dl / 2, xc = 0.2 * H / 0.41, yc = 0.2 * H / 0.41, Umax = 0.1, Um = 2 / 3 * Umax;
  const flags = new Uint8Array(nx * ny * nz), ubc = new Float32Array(3 * nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = x + nx * (y + ny * z);
    if (y === 0 || y === ny - 1) { flags[c] = LBM_SOLID; continue; }
    if (x === 0) { flags[c] = boundaryFlag(LBM_VEL, 0); const yy = y - 0.5; ubc[3 * c] = 4 * Umax * yy * (H - yy) / (H * H); continue; }
    if (x === nx - 1) { flags[c] = boundaryFlag(LBM_PRES, 1); continue; }
    if (Math.hypot(x - 0.5 - xc, y - 0.5 - yc) <= R) flags[c] = LBM_SOLID;
  }
  const S = createLbm({ dims: [nx, ny, nz], flags, nu: Um * Dl / 100, cs: 0, periodic: [false, false, true], ubc, u0: [Um, 0, 0] });
  const probe = 1 + Math.round(0.6 * H / 0.41) + nx * (1 + Math.round(0.2 * H / 0.41)), sig = [];
  for (let s = 0; s < steps; s += 10) { lbmAdvance(S, 10); sig.push([S.step, S.uy[probe]]); }
  const s2 = sig.slice(Math.floor(sig.length * 0.45)), mean = s2.reduce((a, b) => a + b[1], 0) / s2.length, cr = [];
  for (let i = 1; i < s2.length; i++) { const a = s2[i - 1][1] - mean, b = s2[i][1] - mean; if (a < 0 && b >= 0) cr.push(s2[i - 1][0] + 10 * (-a) / (b - a)); }
  if (cr.length < 4) return { St: NaN, crossings: cr.length };
  const per = []; for (let i = 1; i < cr.length; i++) per.push(cr[i] - cr[i - 1]); const T = per.slice(-6).reduce((a, b) => a + b, 0) / Math.min(6, per.length);
  return { St: Dl / (T * Um), crossings: cr.length, period: T };
}

/** Plane Poiseuille flow between no-slip walls driven by a body force: the profile against u(y) = F y (H - y) / (2 nu), as the largest relative error. Wall at half a cell, tau chosen so the bounce-back error cancels (3/16 rule). */
function refPoiseuilleRaw({ H = 24, steps = 12000 }) {
  const nx = 3, ny = H + 2, nz = 3, flags = new Uint8Array(nx * ny * nz), tau = 0.5 + Math.sqrt(3 / 16), nu = (tau - 0.5) / 3, F = 1e-5;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (y === 0 || y === ny - 1) flags[x + nx * (y + ny * z)] = LBM_SOLID;
  const S = createLbm({ dims: [nx, ny, nz], flags, nu, cs: 0, periodic: [true, false, true], bodyForce: [F, 0, 0] });
  lbmAdvance(S, steps);
  let err = 0, ref = 0; for (let y = 1; y <= H; y++) { const yy = y - 0.5, ua = F * yy * (H - yy) / (2 * nu), u = S.ux[1 + nx * (y + ny)]; err = Math.max(err, Math.abs(u - ua)); ref = Math.max(ref, ua); }
  return { relErr: err / ref };
}

/**
 * Differentially heated square cavity (de Vahl Davis 1983), Pr 0.71: hot left wall, cold right wall, adiabatic top and bottom, N cells a side.
 * Ra from 1e3 to 1e6. Returns the average Nusselt number from the heat flux through the vertical mid-plane (convective plus conductive).
 */
function refDeVahlRaw({ Ra, N, uRef = 0.3, maxSteps = 600000, tol = 2e-6 }) {
  const Pr = 0.71, nx = N + 2, ny = N + 2, nz = 2, tot = nx * ny * nz, flags = new Uint8Array(tot), tflag = new Uint8Array(tot), tval = new Float32Array(tot);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = x + nx * (y + ny * z);
    if (x === 0 || x === nx - 1 || y === 0 || y === ny - 1) { flags[c] = LBM_SOLID; if (x === 0) { tflag[c] = 1; tval[c] = 1; } else if (x === nx - 1) tflag[c] = 1; else tflag[c] = 2; }
  }
  const nu = uRef * N * Math.sqrt(Pr / Ra), alpha = nu / Pr, T0 = new Float32Array(tot); for (let c = 0; c < tot; c++) T0[c] = Math.min(1, Math.max(0, 1 - ((c % nx) - 0.5) / N));
  const S = createLbm({ dims: [nx, ny, nz], flags, nu, cs: 0, periodic: [false, false, true], thermal: { alpha, tflag, tval, T0, Tref: 0.5, gbeta: uRef * uRef / N, up: [0, 1, 0] } }), th = S.thermal;
  const nuMid = () => { const xi = Math.floor(nx / 2) - 1; let q = 0; for (let y = 1; y <= N; y++) { const a = xi + nx * y, b = xi + 1 + nx * y; q += 0.5 * (S.ux[a] + S.ux[b]) * 0.5 * (th.T[a] + th.T[b]) - alpha * (th.T[b] - th.T[a]); } return q / N / (alpha / N); };
  let last = 0, steps = 0;
  while (steps < maxSteps) { lbmAdvance(S, 2000); steps += 2000; const n = nuMid(); if (steps > 6000 && Math.abs(n - last) / Math.abs(n) < tol) { last = n; break; } last = n; }
  return { Nu: last, steps };
}

const refCavity = memo('cavity', refCavityRaw), refCylinder = memo('cylinder', refCylinderRaw), refPoiseuille = memo('poiseuille', refPoiseuilleRaw), refDeVahl = memo('devahl', refDeVahlRaw);

if (typeof forge !== 'undefined') {
  forge.analysis.register('airflow', { run: async (input, ctx) => { try { if (forge.scene && forge.scene.clearOverlay) await forge.scene.clearOverlay('streamlines'); } catch (_) { /* no overlay surface in this host */ } const out = await runAirflow(input, ctx); const cc = (input.setup && input.setup.conditions) || {}; if ((cc.heat || []).some((x) => (x.use || cc.use) && (x.use || cc.use).mode && (x.use || cc.use).mode !== 'continuous')) out.warnings = [...(out.warnings || []), 'A use profile is set (Heat and Heat 3D apply it); Airflow runs at the power while on, continuously: its air temperatures are the left-running case.']; return out; } });
  forge.agent.tool('set-airflow', async (args) => {
    const cur = await loadSettings(), next = { ...cur, ...(args && typeof args === 'object' ? args : {}) };
    const { settings, warnings } = parseSettings(next);
    if (warnings.length) throw new Error(warnings.join(' '));
    await forge.storage.project.set('settings', next);
    return { saved: next, effective: settings };
  });
}
if (typeof __core !== 'undefined') Object.assign(__core, { VALIDATION, inputsSignature, validityFor, WALL_GUARD, ventAccount, autoPlan, fastPlan, openVentsFromProbe, probeOpenings, narrowestOpening, ventFloorPlan, uLatFor, FREE_ULAT, VENT_VOXELS, ventInfo, refusedResult, unstableResult, parseSettings, airProps, buildDomain, markBoundaries, buildFans, findVents, traceStreamlines, pickSeeds, runAirflow, settingsOf, drive, cpuDevice, refCavity, refCylinder, refPoiseuille, refDeVahl, GHIA, createLbm, lbmAdvance, lbmScaling, lbmStep, lbmKinetic, LBM_BUDGETS, lbmBudget });
