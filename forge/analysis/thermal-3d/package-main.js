// Thermal 3D (A2): steady and transient heat conduction on a voxel grid, finite volume, implicit time steps, matrix-free PCG on the
// GPU (WebGPU) or the CPU. Built on the shared voxel core (analysis/voxel-core): this file is concatenated after the core files by
// tools/bundle-ext.mjs into examples/ext/thermal-3d/main.js, so the names of the core are in scope here.
//
// Model. Every voxel of every body is a solid cell with the conductivity, density and specific heat of its body's material;
// PCB parts (components, board) are painted into the grid too; air enclosed by the walls is a cell with an EFFECTIVE conductivity
// (conduction times a natural-convection Nusselt number, plus a linearised-radiation conductivity); outside air is not a cell.
// A face between a solid cell and outside air has a boundary conductance: half a cell of conduction in series with the surface
// film  A (h_conv + h_rad)  where h_conv comes from A1's correlations (copied into the voxel core), h_rad is the linearised grey-body
// coefficient, and both are iterated with the face temperature. Contact mounts replace the film by a conductance to a sink at
// ambient; fixed-temperature faces are Dirichlet. Heat sources are volumetric: a PCB part's watts spread over its voxels, a body's
// watts over its volume. Solved as temperature RISES above ambient so single-precision GPU arithmetic keeps its digits.
const T3D_ID = 'xyz.mdhv.thermal-3d';
const KELVIN = 273.15;
const FACE_LIST = ['+x', '-x', '+y', '-y', '+z', '-z'];
// Assumed properties of PCB parts that the document does not give a material for (said in every result).
const BOARD_PROPS = { k: 0.29, rho: 1850, cp: 1100, eps: 0.9, name: 'PCB (assumed: FR-4 through the thickness, copper planes in the plane)' };
const PART_PROPS = { k: 5, rho: 2300, cp: 800, eps: 0.9, name: 'electronic part (assumed: mould compound and silicon, lumped)' };
const AIR_CP_RHO = 1.16 * 1007;

const DEFAULT_SETTINGS = {
  quality: 'auto', mode: 'steady', t_end_s: 600, dt_s: 0, limit_C: 85, backend: 'auto', voxelizer: 'conservative', h_mm: 0,
  board_k_inplane: 20, convection: 'correlation', h_W_m2K: 10, radiation: true, cavity: 'effective', initial_C: null, fixed: [], maxOuter: 60, outerTol_K: 1e-4,
};

/** Validate the stored settings. Unknown or invalid entries fall back to defaults and say so. */
function parseSettings(raw) {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), warnings = [], unused = [], r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const en = (k, opts) => { if (r[k] === undefined) return; if (opts.includes(r[k])) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not one of ${opts.join(', ')}; ${s[k]} is used.`); };
  const nu = (k, lo, hi) => { if (r[k] === undefined) return; if (typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} must be a number from ${lo} to ${hi}; ${s[k]} is used.`); };
  en('quality', ['auto', ...QUALITIES_3D]); en('mode', ['steady', 'transient']); en('backend', ['auto', 'gpu', 'cpu']); en('convection', ['correlation', 'fixed']); en('voxelizer', ['conservative', 'centre']); en('cavity', ['effective', 'conduction']);
  nu('t_end_s', 0.001, 1e7); nu('dt_s', 0, 1e6); nu('limit_C', -50, 1500); nu('h_mm', 0, 200); nu('h_W_m2K', 0, 1e5); nu('board_k_inplane', 0.29, 400); nu('maxOuter', 1, 500); nu('outerTol_K', 1e-9, 1);
  if (r.initial_C !== undefined && r.initial_C !== null) { if (typeof r.initial_C === 'number' && r.initial_C > -100 && r.initial_C < 1500) s.initial_C = r.initial_C; else warnings.push('Setting initial_C must be a temperature in °C; the ambient temperature is used.'); }
  if (typeof r.radiation === 'boolean') s.radiation = r.radiation;
  if (r.fixed !== undefined) {
    const out = [];
    for (const f of Array.isArray(r.fixed) ? r.fixed : []) {
      const T = f && (typeof f.T_C === 'number' ? f.T_C + KELVIN : typeof f.T_K === 'number' ? f.T_K : NaN);
      if (f && FACE_LIST.includes(f.face) && Number.isFinite(T) && T > 100 && T < 2000 && (f.box == null || (Array.isArray(f.box) && f.box.length === 6 && f.box.every(Number.isFinite)))) out.push({ face: f.face, body: f.body || null, box: f.box || null, T });
      else warnings.push(`A fixed-temperature entry was ignored (needs face, T_C and optionally body and box): ${JSON.stringify(f).slice(0, 80)}.`), unused.push({ kind: 'fixed', id: 'fixed temperature', why: 'its entry is not complete' });
    }
    s.fixed = out;
  }
  return { settings: s, warnings, unused };
}

// ───────────────────────── the model: owners, grid, boundary faces ─────────────────────────
function bboxOfBodies(bodies) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.bbox.min[k]); hi[k] = Math.max(hi[k], b.bbox.max[k]); }
  return { lo, hi };
}

// ───────────────────────── vents: the inside air of a vented case is its own air, not the room ─────────────────────────
// The voxelizer calls every empty voxel that touches the grid boundary "outside air" at ambient. Through open vent slots that reaches
// the whole inside of the case, so every inner surface would be washed by room-temperature air: the case runs cooler inside and warmer
// outside than a case whose air only changes through its vents. A1 models that exchange (stack flow through the vent areas); here the
// inside air of a box-shaped case (empty voxels deeper than one wall from every face of the model's box) is turned back into enclosed
// air, and the heat the vents carry out is a sink on it: the same stack-flow formula and the same vent list as A1.
/** A body beside the case that touches nothing of it, nor a part of the board in it, and has no heat of its own: it stays at the room temperature, so it is left out of the grid (which would only get coarser for it). */
function standsApart(input, name) {
  const c = input.setup.case, cond = input.setup.conditions; if (!c || !c.left.includes(name)) return false;
  const joined = new Set(c.bodies), NEAR = 1, by = new Map(input.bodies.map((b) => [b.name, b.bbox]));
  for (const x of (input.setup.pcb && input.setup.pcb.components) || []) { const q = x.box; if (q && q.every(Number.isFinite)) by.set(`part ${x.name}`, { min: [0, 1, 2].map((k) => Math.min(q[2 * k], q[2 * k + 1])), max: [0, 1, 2].map((k) => Math.max(q[2 * k], q[2 * k + 1])) }); } // a cooling block on the board is joined to the case by the board
  for (const h of cond.heat || []) if (h.target && h.target.body) joined.add(h.target.body);
  for (let grew = true; grew;) { grew = false; for (const [n, x] of by) if (!joined.has(n) && [...joined].some((m) => by.has(m) && [0, 1, 2].every((k) => x.min[k] - by.get(m).max[k] < NEAR && by.get(m).min[k] - x.max[k] < NEAR))) { joined.add(n); grew = true; } }
  return !joined.has(name);
}
/** The voxel the case alone would get, so that a stand or a foot does not make its walls and its air coarser; null (choose from the whole) when the whole then needs too many voxels. */
function voxelForCase({ meshes, cb, bb, paint, settings, budget }) {
  try {
    const h = buildVoxelModel({ meshes, bbox: cb, paint, conservative: settings.voxelizer !== 'centre', budget }).grid.h, cells = [0, 1, 2].reduce((n, k) => n * Math.ceil((bb.hi[k] - bb.lo[k]) / h), 1);
    return cells <= GRID_HARD_LIMIT.total / 2 && cells <= 40 * budget ? h : null;
  } catch (_) { return null; }
}
const wallThicknessMm = (bodies) => {
  let V = 0, A = 0;
  for (const b of bodies) {
    V += b.volume_mm3; const p = b.positions, t = b.indices;
    for (let i = 0; i < t.length; i += 3) { const o = t[i] * 3, q = t[i + 1] * 3, r = t[i + 2] * 3, ux = p[q] - p[o], uy = p[q + 1] - p[o + 1], uz = p[q + 2] - p[o + 2], vx = p[r] - p[o], vy = p[r + 1] - p[o + 1], vz = p[r + 2] - p[o + 2]; A += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); }
  }
  return A > 0 ? 2 * V / A : 0;
};
/** The vents A1 measured from the design's features (project.ext[A1].vents): [{ area_mm2, z_mm }]. */
function ventListOf(input) {
  const d = input && input.project && input.project.ext && input.project.ext['xyz.mdhv.thermal-estimate'];
  return d && Array.isArray(d.vents) ? d.vents.filter((v) => v && v.area_mm2 > 0 && Number.isFinite(v.z_mm)) : [];
}
/**
 * Turn the empty voxels inside the case into enclosed air (CAVITY). Returns how many. Mutates mat. The wall is counted on the grid itself, side by side: `depth` mm (the mean
 * wall and a voxel to spare) alone left out the row of air next to a wall whenever the voxels fell well on it, and a row of room air there cuts the air off from the wall, so the
 * parts came out 13 to 20 °C too hot at one voxel size and not at the next. The slots through a wall lie within its own rows and stay open to the room. A voxel beside a tapered
 * nose is in the box and not in the case: it has the case on one side or on two that meet, where one inside lies between two walls. nBody: ids 1 to nBody are bodies, not parts.
 */
function sealInside(grid, mat, box, depth, nBody) {
  const dims = grid.dims, h = grid.h, step = [1, dims[0], dims[0] * dims[1]], d = depth + 0.5 * h, solid = (c) => mat[c] > 0 && mat[c] <= nBody;
  const at = (a, i) => grid.origin[a] + (i + 0.5) * h, first = [0, 1, 2].map((a) => Math.max(0, Math.ceil((box.lo[a] - grid.origin[a]) / h - 0.5))), last = [0, 1, 2].map((a) => Math.min(dims[a] - 1, Math.floor((box.hi[a] - grid.origin[a]) / h - 0.5)));
  const from = first.slice(), to = last.slice(); for (let a = 0; a < 3; a++) { while (from[a] <= to[a] && at(a, from[a]) - box.lo[a] < d) from[a]++; while (to[a] >= from[a] && box.hi[a] - at(a, to[a]) < d) to[a]--; }
  if ([0, 1, 2].some((a) => from[a] > to[a])) return 0;
  const seen = new Uint8Array(grid.total), lo = from.slice(), hi = to.slice();
  for (let a = 0; a < 3; a++) for (const dir of [1, -1]) {
    const u = (a + 1) % 3, v = (a + 2) % 3, begin = dir > 0 ? first[a] : last[a], end = dir > 0 ? last[a] : first[a], ends = []; let lines = 0;
    for (let q = first[v]; q <= last[v]; q++) for (let p = first[u]; p <= last[u]; p++) {
      const base = p * step[u] + q * step[v], mid = p >= from[u] && p <= to[u] && q >= from[v] && q <= to[v]; let wall = false, inner = null;
      for (let i = begin; dir > 0 ? i <= end : i >= end; i += dir) { const c = base + i * step[a]; if (solid(c)) wall = true; else if (wall) { if (inner === null) inner = i; if (mat[c] === 0) seen[c] |= 1 << (2 * a + (dir > 0 ? 0 : 1)); } }
      if (mid) { lines++; if (inner !== null) ends.push(inner); }
    }
    if (ends.length < 0.3 * lines) continue; // an open side
    ends.sort((x, y) => x - y); const inner = ends[ends.length >> 1];
    if (dir > 0) lo[a] = Math.min(lo[a], Math.max(first[a], inner)); else hi[a] = Math.max(hi[a], Math.min(last[a], inner));
  }
  let n = 0; const between = (m) => (m & 3) === 3 || (m & 12) === 12 || (m & 48) === 48;
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) { const c = i + step[1] * j + step[2] * k; if (mat[c] === 0 && between(seen[c])) { mat[c] = CAVITY; n++; } }
  return n;
}
/** Stack-flow geometry of the vents (as A1): the low and high openings and the height between them, along gravity. */
function ventGeometry(vents, bb, gravity) {
  const ax = 'xyz'.indexOf(gravity[1]), sgn = gravity[0] === '-' ? 1 : -1, size = bb.hi[ax] - bb.lo[ax], mm = 1e-3;
  const hgt = (z) => Math.min(Math.max(sgn > 0 ? z - bb.lo[ax] : bb.hi[ax] - z, 0), size);
  const lo = vents.filter((v) => hgt(v.z_mm) < size / 2), hi = vents.filter((v) => hgt(v.z_mm) >= size / 2), sum = (l) => l.reduce((a, v) => a + v.area_mm2, 0);
  const mean = (l) => l.reduce((a, v) => a + hgt(v.z_mm) * v.area_mm2, 0) / Math.max(sum(l), 1e-12) * mm;
  const Alow = sum(lo) * 1e-6, Ahigh = sum(hi) * 1e-6;
  return { Alow, Ahigh, H: Alow > 0 && Ahigh > 0 ? Math.max(mean(hi) - mean(lo), 0) : 0 };
}

// ───────────────────────── thin boards: sub-layers through the thickness ─────────────────────────
// A PCB board conducts far better in its plane (copper planes, board_k_inplane) than through it (FR-4, 0.29 W/(m K)). Heat that a part
// puts into the board's face therefore spreads sideways in a skin much thinner than the board: in the board's own scaled coordinates
// (thickness times sqrt(k_in/k_through), about 8 for the defaults) a voxel is eight times taller than it is wide. With one or two
// voxels through a 1.6 mm board the heat has to cross half a voxel of FR-4 before it can spread, which made the part far too hot
// (CX-9: 111.5 °C at 0.62 mm against about 105 °C converged; refining only the board's thickness removes most of the error). So every
// board voxel column is split into BOARD_SUBLAYERS layers along the board's thin axis. The extra layers are extra unknowns of the same
// 6-neighbour operator: each layer connects to the same layer of the neighbouring board columns, to the layers above and below, and the
// outermost layers to the voxels on either face. At the board's edges only the layer that keeps the original voxel connects to the
// voxel beside it (the edges carry little heat). Cells keep `ext`: their size along each axis in voxels (n_layers / S along the thin
// axis), which the face conductances, the half-cell resistance of an exposed face and the heat capacity use.
const BOARD_SUBLAYERS = 8;
/** Split board columns (see above). Returns { struct, ext, nSub } (struct and ext extended) or null when nothing was split. */
function subdivideBoards(grid, mat, struct, owners, partOwners, maxExtra) {
  const [nx, ny] = grid.dims, nxy = nx * ny, n0 = struct.n;
  const plans = [];
  for (const id of partOwners) {
    const o = owners[id]; if (o.kind !== 'board' || !o.box || !o.kAxis) continue;
    const ta = o.kAxis.indexOf(Math.min(...o.kAxis)); if (!(Math.max(...o.kAxis) >= 4 * o.kAxis[ta])) continue; // only a strongly anisotropic board
    const cols = new Map(); let ok = true;
    for (let a = 0; a < n0; a++) {
      const v = struct.cells[a]; if (mat[v] !== id) continue;
      const i = v % nx, j = ((v - i) / nx) % ny, kk = (v - i - nx * j) / nxy, ix = [i, j, kk], key = ta === 0 ? j + ny * kk : ta === 1 ? i + nx * kk : i + nx * j;
      let c = cols.get(key); if (!c) { c = { ix, lo: ix[ta], hi: ix[ta], cells: new Map() }; cols.set(key, c); }
      c.lo = Math.min(c.lo, ix[ta]); c.hi = Math.max(c.hi, ix[ta]); c.cells.set(ix[ta], a);
    }
    let lo = null, hi = null;
    for (const c of cols.values()) { if (c.cells.size !== c.hi - c.lo + 1 || (lo !== null && (c.lo !== lo || c.hi !== hi))) { ok = false; break; } lo = c.lo; hi = c.hi; }
    if (!ok || lo === null) continue; // not one uniform slab of voxels (cut by a body): left as it is
    const nl = hi - lo + 1, S = Math.max(nl, BOARD_SUBLAYERS);
    if (S === nl) continue;
    plans.push({ id, ta, cols, lo, hi, nl, S });
  }
  if (!plans.length) return null;
  // the added cells are extra unknowns: keep them within maxExtra (a quarter of the voxels, and the hard limit) by using fewer layers
  const extraOf = () => plans.reduce((t, p) => t + p.cols.size * (p.S - p.nl), 0);
  while (extraOf() > maxExtra) { const p = plans.reduce((a, b) => (b.S - b.nl) * b.cols.size > (a.S - a.nl) * a.cols.size ? b : a); p.S = Math.max(p.nl, p.S - 1); if (plans.every((q) => q.S === q.nl)) break; }
  for (let i = plans.length - 1; i >= 0; i--) if (plans[i].S === plans[i].nl) plans.splice(i, 1);
  if (!plans.length) return null;
  const extra = extraOf();
  const n = n0 + extra, cells = new Int32Array(n), nbr = new Int32Array(6 * n).fill(-1), ext = new Float64Array(3 * n).fill(1);
  cells.set(struct.cells); nbr.set(struct.nbr);
  let next = n0;
  for (const p of plans) {
    const { ta, nl, S, lo } = p, up = 2 * ta, dn = 2 * ta + 1;
    // sub-cell ids of every column: the original voxel of layer l keeps its cell id as layer floor((l + 0.5) S / nl)
    for (const c of p.cols.values()) {
      const sc = new Int32Array(S).fill(-1);
      for (const [l, a] of c.cells) sc[Math.floor((l - lo + 0.5) * S / nl)] = a;
      for (let s = 0; s < S; s++) if (sc[s] < 0) { sc[s] = next++; const l = lo + Math.floor(s * nl / S), ix = c.ix.slice(); ix[ta] = l; cells[sc[s]] = ix[0] + nx * (ix[1] + ny * ix[2]); }
      c.sc = sc;
    }
    for (const c of p.cols.values()) {
      const { sc } = c, bottom = c.cells.get(lo), top = c.cells.get(p.hi);
      const below = struct.nbr[6 * bottom + dn], above = struct.nbr[6 * top + up];
      for (let s = 0; s < S; s++) { const a = sc[s]; ext[3 * a + ta] = nl / S; nbr[6 * a + up] = s + 1 < S ? sc[s + 1] : above; nbr[6 * a + dn] = s > 0 ? sc[s - 1] : below; }
      if (above >= 0) nbr[6 * above + dn] = sc[S - 1]; if (below >= 0) nbr[6 * below + up] = sc[0];
      // in the plane: layer s to layer s of a neighbouring board column; at the edge only the original voxels keep their neighbours
      for (let f = 0; f < 6; f++) {
        if ((f >> 1) === ta) continue;
        const ax = f >> 1, ix = c.ix.slice(); ix[ax] += (f & 1) ? -1 : 1;
        const key = ta === 0 ? ix[1] + ny * ix[2] : ta === 1 ? ix[0] + nx * ix[2] : ix[0] + nx * ix[1], other = (ix[ax] >= 0 && ix[ax] < grid.dims[ax]) ? p.cols.get(key) : null;
        for (let s = 0; s < S; s++) {
          const a = sc[s], orig = a < n0;
          if (other) nbr[6 * a + f] = other.sc[s];
          else if (!orig) nbr[6 * a + f] = -2; // an added layer at the board's edge: adiabatic there (and never an exposed face)
          else { const j = struct.nbr[6 * a + f], m = j >= 0 ? mat[struct.cells[j]] : 0; if (m > 0 && m !== CAVITY && m !== p.id) c.tie = true; }
        }
      }
    }
  }
  // the operator must stay symmetric (every link has its way back); two boards stacked face to face could break that: then no split
  for (let a = 0; a < n; a++) for (let f = 0; f < 6; f++) { const j = nbr[6 * a + f]; if (j >= 0 && nbr[6 * j + (f ^ 1)] !== a) return null; }
  // an edge column that touches a solid beside it (a board clamped in a wall or a rail) takes heat through its edge over the whole
  // thickness, but only its original layers have that neighbour: its layers are tied by the in-plane conductivity (tie = thin axis + 1),
  // so the heat reaches every layer at once, as it does in the board
  const tie = new Int8Array(n);
  for (const p of plans) for (const c of p.cols.values()) if (c.tie) for (const a of c.sc) tie[a] = p.ta + 1;
  const cellOf = struct.cellOf; // a voxel still maps to the cell that kept its id
  return { struct: { n, cells, cellOf, nbr, n0 }, ext, tie, nSub: plans.map((p) => ({ name: owners[p.id].name, layers: p.S, voxels: p.nl, columns: p.cols.size })) };
}
/** Face conductances (W/K) of the operator with per-cell sizes `ext` (in voxels per axis): area = the larger of the two cells' cross-sections, distance = half of each cell's size, in series. */
function faceConductancesExt(struct, k, hM, g, kAxis, ext, tie) {
  if (!ext) return faceConductances(struct, k, hM, g, kAxis);
  const { n, nbr } = struct;
  for (let i = 0; i < n; i++) for (let f = 0; f < 6; f++) {
    const j = nbr[6 * i + f]; if (j < 0) { g[6 * i + f] = 0; continue; }
    const ax = f >> 1, b = (ax + 1) % 3, c = (ax + 2) % 3, tied = tie && tie[i] === ax + 1 && tie[j] === ax + 1;
    const ki = kAxis ? kAxis[3 * i + (tied ? b : ax)] : k[i], kj = kAxis ? kAxis[3 * j + (tied ? b : ax)] : k[j];
    const A = Math.max(ext[3 * i + b] * ext[3 * i + c], ext[3 * j + b] * ext[3 * j + c]);
    g[6 * i + f] = hM * A / (ext[3 * i + ax] / (2 * ki) + ext[3 * j + ax] / (2 * kj));
  }
  return g;
}

/**
 * Voxelize the design and set up every per-cell and per-face array a solve needs.
 * input: the analysis input; settings: parsed settings; ctx: { backendKind: 'cpu'|'gpu', device: 'laptop'|'phone' }.
 */
function buildModel(input, settings, ctx) {
  const S = input.setup, cond = S.conditions, warnings = [], unused = [], bodies = input.bodies.filter((b) => !standsApart(input, b.name));
  if (!bodies.length) throw new Error('there is no built body to analyse');
  const owners = [null]; // index = material id; owners[0] unused
  const bodyOwner = new Map();
  for (const b of bodies) {
    const sb = S.bodies.find((x) => x.name === b.name), p = sb.material.props;
    if (!(p.k > 0 && p.rho > 0 && p.cp > 0)) throw new Error(`Body "${b.name}": material ${sb.material.name} has no conductivity, density or specific heat`);
    owners.push({ id: owners.length, name: b.name, kind: 'body', k: p.k, rho: p.rho, cp: p.cp, eps: p.emissivity == null ? 0.9 : p.emissivity, material: sb.material.name });
    bodyOwner.set(b.name, owners.length - 1);
    if (owners.length > MAX_OWNERS) throw new Error('too many bodies and parts for one grid');
  }
  const pcb = (S.pcb && S.pcb.components) || [], partOwners = [];
  for (const c of pcb) {
    const role = c.role || 'component';
    if (role !== 'component' && role !== 'board') continue;
    if (!(c.box || c.cyl)) continue;
    if (owners.length > MAX_OWNERS) { warnings.push('Too many PCB parts for one grid; the rest are ignored.'); break; }
    const props = role === 'board' ? BOARD_PROPS : PART_PROPS;
    const o = { id: owners.length, name: c.name, kind: role, k: props.k, rho: props.rho, cp: props.cp, eps: props.eps, material: props.name, box: c.box || null, cyl: c.cyl || null, cylKind: c.kind === 'cylinder' };
    if (role === 'board' && c.box) { const d = [0, 1, 2].map((q) => Math.abs(c.box[2 * q + 1] - c.box[2 * q])), thin = d.indexOf(Math.min(...d)); o.kAxis = [0, 1, 2].map((q) => (q === thin ? props.k : Math.max(props.k, settings.board_k_inplane))); o.material += `, in-plane k ${o.kAxis[(thin + 1) % 3]} W/(m K)`; }
    owners.push(o);
    partOwners.push(owners.length - 1);
  }
  const bb = bboxOfBodies(bodies), cb = S.case ? { lo: S.case.lo, hi: S.case.hi } : bb, size = [0, 1, 2].map((k) => cb.hi[k] - cb.lo[k]); // the grid holds every body; the air inside, the vents and the film lengths are the case's own (setup.case)
  const { budget, cls } = gridBudget({ quality: settings.quality === 'auto' ? 'normal' : settings.quality, device: ctx.device, backend: ctx.backendKind });
  const meshes = bodies.map((b) => ({ positions: b.positions, indices: b.indices, id: bodyOwner.get(b.name) }));
  const painted = {};
  const paint = (grid, mat) => { for (const id of partOwners) { const o = owners[id]; painted[id] = o.cylKind && o.cyl ? paintCylinder(grid, mat, o.cyl, id) : paintBox(grid, mat, o.box, id); } };
  const hFix = settings.h_mm > 0 ? settings.h_mm : S.case ? voxelForCase({ meshes, cb, bb, paint, settings, budget }) : null;
  const vm = buildVoxelModel({ meshes, bbox: bb, paint, conservative: settings.voxelizer !== 'centre', h: hFix, budget, maxActive: ctx.backendKind === 'gpu' ? GRID_HARD_LIMIT.active : Math.max(GRID_HARD_LIMIT.active, 2500000) });
  // vented case: the air inside is enclosed air with the vents as a heat sink (see ventListOf), not the room
  const ventList = ventListOf(input), gravity0 = (cond.ambient.gravity || '-z');
  let ventModel = null;
  if (ventList.length) {
    const tw = S.case && S.case.wall_mm > 0 ? S.case.wall_mm : wallThicknessMm(bodies), sealed = tw > 0 && tw < 0.25 * Math.min(...size) ? sealInside(vm.grid, vm.mat, cb, tw + 0.5 * vm.grid.h, bodies.length) : 0, vg = ventGeometry(ventList, cb, gravity0);
    if (sealed > 0) { vm.struct = buildStructure(vm.grid, vm.mat); ventModel = { ...vg, count: ventList.length, area_mm2: ventList.reduce((a, v) => a + v.area_mm2, 0), sealed }; }
  }
  const { grid, mat } = vm, struct0 = vm.struct, hM = grid.h * 1e-3;
  for (const id of partOwners) { const o = owners[id]; let cnt = 0; for (let v = 0; v < grid.total; v++) if (mat[v] === id) cnt++; o.cells = cnt; }

  // Staircase correction of the conduction path. When h does not divide a body dimension the conservative pass keeps the partly
  // touched last voxel, so a bar's voxel length and cross-section are both too big. Per body and axis a (a rectilinear body that touches no
  // enclosed air): the true conductance is A/L with L the true extent and A = V/L, the voxel one is A_v/L_v, so the face
  // conductances along a are scaled by (V / V_v) (E_v / E)^2 with E the extent along a (mesh bounding box against the voxel cells of the body).
  // The same factor scales the half-cell resistance of an exposed face along that axis. Equal to 1 when h divides the body; hollow
  // (cavity) bodies are left alone (their wall thickness is the thin-wall warning's business).
  const cF = new Float64Array(owners.length * 3).fill(1);
  {
    const cnt = new Float64Array(owners.length), imin = new Int32Array(owners.length * 3).fill(1 << 30), imax = new Int32Array(owners.length * 3).fill(-1), adj = new Uint8Array(owners.length), nx0 = grid.dims[0], ny0 = grid.dims[1];
    for (let a = 0; a < struct0.n; a++) {
      const m = mat[struct0.cells[a]]; if (m === CAVITY) continue;
      const v = struct0.cells[a], ii = v % nx0, jj = ((v - ii) / nx0) % ny0, kk = (v - ii - nx0 * jj) / (nx0 * ny0), ix = [ii, jj, kk];
      cnt[m]++; for (let q = 0; q < 3; q++) { if (ix[q] < imin[m * 3 + q]) imin[m * 3 + q] = ix[q]; if (ix[q] > imax[m * 3 + q]) imax[m * 3 + q] = ix[q]; }
      for (let f = 0; f < 6; f++) { const j = struct0.nbr[6 * a + f]; if (j >= 0 && mat[struct0.cells[j]] === CAVITY) adj[m] = 1; }
    }
    // PCB box parts are painted by voxel centres, so a 1.6 mm board on a 0.62 mm grid is 2 voxels (1.24 mm) thick: the same correction
    // as for a rectilinear body, from the box (clipped to the grid) against the part's voxels, keeps its conductance along every axis
    // (for a board: the sheet conductance in its plane and the resistance through it). The heat capacity is scaled to the box volume.
    for (const id of partOwners) {
      const o = owners[id]; if (!o.box || o.cylKind || !cnt[id]) continue;
      const Et = [0, 1, 2].map((q) => Math.max(0, Math.min(Math.max(o.box[2 * q], o.box[2 * q + 1]), grid.origin[q] + grid.dims[q] * grid.h) - Math.max(Math.min(o.box[2 * q], o.box[2 * q + 1]), grid.origin[q])));
      if (!Et.every((e) => e > 0)) continue;
      const Vt = Et[0] * Et[1] * Et[2], Vv = cnt[id] * grid.h ** 3;
      o.volF = Math.min(4, Math.max(0.25, Vt / Vv));
      for (let q = 0; q < 3; q++) {
        const Ev = (imax[id * 3 + q] - imin[id * 3 + q] + 1) * grid.h, c = Math.min(4, Math.max(0.25, (Vt / Vv) * (Ev / Et[q]) ** 2));
        if (Math.abs(c - 1) > 5e-3) cF[id * 3 + q] = c;
      }
    }
    for (const b of bodies) {
      const id = bodyOwner.get(b.name); if (!cnt[id] || adj[id] || !(b.volume_mm3 > 0)) continue;
      // only a rectilinear body (every triangle normal along an axis): for a curved or tilted body the prism argument does not hold
      // (its surface is handled by the film-area scaling alone)
      let rect = true; const p = b.positions, t = b.indices;
      for (let q = 0; q < t.length && rect; q += 3) {
        const A = t[q] * 3, B = t[q + 1] * 3, C = t[q + 2] * 3, ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
        const X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx, len = Math.hypot(X, Y, Z);
        if (len > 1e-12 && Math.max(Math.abs(X), Math.abs(Y), Math.abs(Z)) < 0.9999 * len) rect = false;
      }
      if (!rect) continue;
      const Vv = cnt[id] * grid.h ** 3;
      for (let q = 0; q < 3; q++) {
        const Ev = (imax[id * 3 + q] - imin[id * 3 + q] + 1) * grid.h, Et = b.bbox.max[q] - b.bbox.min[q];
        if (!(Et > 0)) continue;
        const c = Math.min(4, Math.max(0.25, (b.volume_mm3 / Vv) * (Ev / Et) ** 2));
        if (Math.abs(c - 1) > 5e-3) cF[id * 3 + q] = c;
      }
    }
  }
  // thin boards: sub-layers through the thickness (see subdivideBoards)
  const subd = subdivideBoards(grid, mat, struct0, owners, partOwners, Math.min(Math.floor(struct0.n / 4), GRID_HARD_LIMIT.active - struct0.n)), struct = subd ? subd.struct : struct0, n = struct.n, ext = subd ? subd.ext : null, tie = subd ? subd.tie : null;
  // per-cell properties
  const k = new Float64Array(n), cap = new Float64Array(n), eps = new Float32Array(n), own = new Uint8Array(n);
  const kAir = airProps(300).k, aniso = owners.some((o) => o && o.kAxis) || cF.some((c) => c !== 1), kAxis = aniso ? new Float64Array(3 * n) : null;
  let nCav = 0;
  for (let a = 0; a < n; a++) {
    const m = mat[struct.cells[a]]; own[a] = m;
    if (m === CAVITY) { k[a] = kAir; cap[a] = AIR_CP_RHO * hM * hM * hM; eps[a] = 0.9; nCav++; if (kAxis) kAxis.fill(kAir, 3 * a, 3 * a + 3); }
    else { const o = owners[m]; k[a] = o.k; cap[a] = o.rho * o.cp * hM * hM * hM * (o.volF || 1) * (ext ? ext[3 * a] * ext[3 * a + 1] * ext[3 * a + 2] : 1); eps[a] = o.eps; if (kAxis) { const ka = o.kAxis || [o.k, o.k, o.k]; for (let q = 0; q < 3; q++) kAxis[3 * a + q] = ka[q] * cF[m * 3 + q]; } }
  }
  // heat sources: watts per cell
  const qCell = new Float64Array(n);
  const cellsOf = (id) => { const l = []; for (let a = 0; a < n; a++) if (own[a] === id) l.push(a); return l; };
  let Qin = 0;
  for (const hs of cond.heat || []) {
    let ids = [];
    if (hs.target.pcb != null) ids = partOwners.filter((id) => owners[id].name === hs.target.pcb);
    else if (bodyOwner.has(hs.target.body)) ids = [bodyOwner.get(hs.target.body)];
    const cells = ids.flatMap(cellsOf);
    if (!cells.length) { warnings.push(`Heat source "${hs.id}" (${hs.power_W} W) has no voxels to go into (${hs.target.pcb != null ? `PCB part "${hs.target.pcb}" is not a component or board in the document, or lies outside the model` : `body "${hs.target.body}" has no voxels at this resolution`}); it is ignored.`); unused.push({ kind: 'heat', id: hs.id, why: 'it has no material to go into' }); continue; }
    for (const a of cells) qCell[a] += hs.power_W / cells.length;
    Qin += hs.power_W;
    if (hs.target.pcb != null && owners[ids[0]].cells < 4) warnings.push(`PCB part "${hs.target.pcb}" is only ${owners[ids[0]].cells} voxel(s) at ${grid.h.toFixed(2)} mm; its temperature is a lumped value for that block.`);
  }
  if (!(Qin > 0)) warnings.push('No heat sources are set (Analyze > Conditions); every temperature equals ambient (or the initial temperature in a transient run).');

  // exposed faces: every face between a solid cell and outside air
  const Tamb = cond.ambient.temperature_K, gravity = cond.ambient.gravity || '-z', wind = cond.ambient.airspeed_ms || 0, gAx = 'xyz'.indexOf(gravity[1]);
  const [nx, ny] = grid.dims, nxy = nx * ny, lo = grid.origin, hMm = grid.h;
  const bodyBox = new Map(bodies.map((b) => [bodyOwner.get(b.name), b.bbox]));
  const mounts = (cond.mounts || []).filter((m) => m.kind === 'contact');
  for (const m of cond.mounts || []) if (m.kind === 'fixed') warnings.push(`Mount "${m.id}" is a fixed (structural) mount; it has no thermal effect here. Use the fixed-temperature setting for a thermal Dirichlet face.`);
  const exCell = [], exFace = [], exKind = [], exParam = [], mtHit = new Set(), fxHit = new Set();
  const nearBox = (box, c, tol) => !box || [0, 1, 2].every((q) => c[q] >= Math.min(box[2 * q], box[2 * q + 1]) - tol && c[q] <= Math.max(box[2 * q], box[2 * q + 1]) + tol);
  for (let a = 0; a < n; a++) {
    if (own[a] === CAVITY) continue;
    const v = struct.cells[a];
    for (let f = 0; f < 6; f++) {
      if (struct.nbr[6 * a + f] >= 0 || struct.nbr[6 * a + f] === -2) continue; // -2: an added board layer's edge (adiabatic)
      const i = v % nx, j = ((v - i) / nx) % ny, kk = (v - i - nx * j) / nxy, ax = f >> 1, plus = (f & 1) === 0, idx3 = [i, j, kk];
      const centre = [lo[0] + (i + 0.5) * hMm, lo[1] + (j + 0.5) * hMm, lo[2] + (kk + 0.5) * hMm];
      const facePos = lo[ax] + (idx3[ax] + (plus ? 1 : 0)) * hMm, fc = centre.slice(); fc[ax] = facePos;
      const owner = owners[own[a]], bx = bodyBox.get(own[a]);
      let kind = 0, param = 0;
      // a mount with a box attaches to ANY exposed face of that body with the mount's normal inside the box (a rail channel between clamp jaws is not at the bounding-box extreme); without a box only the extreme face counts
      const onBodyFace = (name, box) => owner.name === name && owner.kind === 'body' && (box || (plus ? facePos >= bx.max[ax] - 0.51 * hMm : facePos <= bx.min[ax] + 0.51 * hMm));
      const fxs = settings.fixed.filter((q) => q.face === FACE_LIST[f] && (!q.body || q.body === owner.name) && nearBox(q.box, fc, 0.51 * hMm));
      const mts = mounts.filter((q) => q.face === FACE_LIST[f] && onBodyFace(q.body, q.box) && nearBox(q.box, fc, 0.51 * hMm));
      for (const q of fxs) fxHit.add(q); for (const q of mts) mtHit.add(q);
      if (fxs.length) { kind = 2; param = fxs[0].T; }
      else if (mts.length) { kind = 1; param = mts[0].conductance_W_m2K; }
      exCell.push(a); exFace.push(f); exKind.push(kind); exParam.push(param);
    }
  }
  for (const q of mounts) if (!mtHit.has(q)) unused.push({ kind: 'contact', id: q.id, why: `it touches no outer face of ${q.body}` }), warnings.push(`Mount "${q.id}" (contact, ${q.body} ${q.face}${q.box ? ' inside its box' : ''}) matches no exposed face at ${hMm.toFixed(2)} mm; it carries no heat. ${q.box ? 'Check the box encloses a face of that body with this normal, or use a finer resolution.' : 'Without a box a mount attaches only to the body\'s outermost face in that direction; give it a box to attach it to an inner face.'}`);
  for (const q of settings.fixed) if (!fxHit.has(q)) unused.push({ kind: 'fixed', id: `fixed temperature on ${q.face}`, why: 'it touches no outer face' }), warnings.push(`Fixed-temperature face (${q.face}${q.body ? ', ' + q.body : ''}, ${(q.T - KELVIN).toFixed(0)} °C${q.box ? ', box' : ''}) matches no exposed face at ${hMm.toFixed(2)} mm; it holds nothing.`);
  const m = exCell.length;
  // area correction: the voxel surface of a curved or tilted body is larger (staircase) than the mesh surface. The film conductance
  // of each body's exposed faces is scaled, per axis, so the voxel faces normal to an axis carry exactly the share of the true mesh
  // area that belongs to that axis (each outward-facing triangle gives A n_axis^2 to its axis; the shares sum to the true area).
  const vox = new Float64Array(owners.length * 3), meshA = new Float64Array(owners.length * 3);
  for (let q = 0; q < m; q++) vox[own[exCell[q]] * 3 + (exFace[q] >> 1)] += hM * hM * 1e6; // mm^2
  for (const b of bodies) {
    const id = bodyOwner.get(b.name), p = b.positions, t = b.indices;
    for (let q = 0; q < t.length; q += 3) {
      const A = t[q] * 3, B = t[q + 1] * 3, C = t[q + 2] * 3;
      const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
      const nxv = uy * vz - uz * vy, nyv = uz * vx - ux * vz, nzv = ux * vy - uy * vx, len = Math.hypot(nxv, nyv, nzv); if (len < 1e-12) continue;
      // which air does this triangle face? walk outward until the first cell that is not solid: outside air (0) or enclosed air (CAVITY)
      let outside = false;
      for (const step of [0.55, 1.05, 1.55, 2.05]) {
        const ci = Math.floor(((p[A] + p[B] + p[C]) / 3 + nxv / len * step * hMm - lo[0]) / hMm), cj = Math.floor(((p[A + 1] + p[B + 1] + p[C + 1]) / 3 + nyv / len * step * hMm - lo[1]) / hMm), ck = Math.floor(((p[A + 2] + p[B + 2] + p[C + 2]) / 3 + nzv / len * step * hMm - lo[2]) / hMm);
        if (ci < 0 || cj < 0 || ck < 0 || ci >= grid.dims[0] || cj >= grid.dims[1] || ck >= grid.dims[2]) { outside = true; break; }
        const v = mat[ci + nx * (cj + ny * ck)];
        if (v === 0) { outside = true; break; } if (v === CAVITY) break;
      }
      if (outside) { const area = len / 2, nn = [nxv / len, nyv / len, nzv / len]; for (let ax = 0; ax < 3; ax++) meshA[id * 3 + ax] += area * nn[ax] * nn[ax]; }
    }
  }
  const areaF = new Float64Array(owners.length * 3).fill(1);
  for (let i = 0; i < areaF.length; i++) if (vox[i] > 0 && meshA[i] > 0) areaF[i] = Math.min(1.5, Math.max(0.3, meshA[i] / vox[i]));
  // characteristic lengths of the whole model (as in A1): the height along gravity for side faces, A/P of the plan for horizontal faces
  const oAx = [0, 1, 2].filter((q) => q !== gAx), Lside = Math.max(size[gAx], hMm) * 1e-3, Lhoriz = Math.max((size[oAx[0]] * size[oAx[1]]) / (2 * (size[oAx[0]] + size[oAx[1]])), hMm) * 1e-3;
  const exOrient = new Uint8Array(m); // 0 side, 1 up, 2 down
  for (let q = 0; q < m; q++) { const o = orientOf(FACE_LIST[exFace[q]], gravity); exOrient[q] = o === 'side' ? 0 : o === 'up' ? 1 : 2; }
  // cavity bookkeeping
  const cav = { cells: nCav, V: nCav * hM ** 3, A: 0, Ai: 0, Aw: 0, internal: [], wall: [] };
  if (nCav) {
    const seenI = new Uint8Array(n);
    for (let a = 0; a < n; a++) {
      if (own[a] !== CAVITY) continue;
      for (let f = 0; f < 6; f++) { const j = struct.nbr[6 * a + f]; if (j >= 0 && own[j] !== CAVITY) { cav.A += hM * hM; if (owners[own[j]].kind === 'body') cav.Aw += hM * hM; else cav.Ai += hM * hM; if (!seenI[j]) { seenI[j] = 1; (owners[own[j]].kind === 'body' ? cav.wall : cav.internal).push(j); } } }
    }
  }
  let volVox = 0; for (let a = 0; a < n; a++) if (own[a] && own[a] <= bodies.length) volVox++;
  volVox *= grid.h ** 3; const volMesh = bodies.reduce((x, b) => x + b.volume_mm3, 0);
  const cavCells = Int32Array.from({ length: nCav }, (_, i) => 0); { let q = 0; for (let a = 0; a < n; a++) if (own[a] === CAVITY) cavCells[q++] = a; }
  if (ventModel) {
    if (ventModel.H > 0) warnings.push(`Vents: ${ventModel.count} opening${ventModel.count === 1 ? '' : 's'} (${ventModel.area_mm2.toFixed(0)} mm2 in all) let the air inside change by stack flow, as in Heat. The air inside the case is modelled as enclosed air (${ventModel.sealed.toLocaleString('en')} voxels) and the vents carry heat out of it; the voxels in the slots themselves stay open to the room.`);
    else warnings.push('Vents: the vents are all at one height, so there is no stack flow; the case is treated as closed air (the same as Heat).');
  }
  return { owners, bodyOwner, partOwners, grid, mat, struct, n, ext, tie, boardLayers: subd ? subd.nSub : [], hM, vent: ventModel, cavCells, k, kAxis, cap, eps, own, qCell, Qin, Tamb, gravity, wind, exCell: Int32Array.from(exCell), exFace: Uint8Array.from(exFace), exKind: Uint8Array.from(exKind), exParam: Float64Array.from(exParam), exOrient, m, areaF, cF, Lside, Lhoriz, cav, nCav, budget, budgetClass: cls, bb, size, volVox, volMesh, warnings, unused, stats: vm.stats, bodies };
}

// ───────────────────────── physics assembly ─────────────────────────
/** Convection coefficient tables for the three orientations over a range of face temperatures (K), so a million faces need no pow(). */
function hTables(model, settings) {
  const { Tamb, wind, Lside, Lhoriz } = model, lo = Tamb - 80, step = 0.5, N = 800, tabs = [];
  if (settings.convection === 'fixed') return { fixed: settings.h_W_m2K };
  let outside = false;
  for (const orient of ['side', 'up', 'down']) {
    const t = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) { const Ts = lo + i * step, r = hFace({ orient, hotter: Ts > Tamb, L: orient === 'side' ? Lside : Lhoriz, Ts, Tf: Tamb, airspeed: wind }); t[i] = r.h; if (r.outside && Math.abs(Ts - Tamb) > 2) outside = true; }
    tabs.push(t);
  }
  return { tabs, lo, step, N, outside };
}
const lookupH = (T, Ts, orient) => { if (T.fixed !== undefined) return T.fixed; const x = (Ts - T.lo) / T.step, i = Math.max(0, Math.min(T.N - 1, Math.floor(x))), f = Math.min(1, Math.max(0, x - i)), t = T.tabs[orient]; return t[i] * (1 - f) + t[i + 1] * f; };

/**
 * Boundary conductances of every exposed face at the cell temperatures T (K), and the cavity conductivity. Fills bdiag[a] (W/K),
 * brhs[a] (W K, relative to `Tref`) and returns the bookkeeping the energy accounting and the surface temperatures need.
 */
function assembleBoundary(model, settings, T, Tref, tabs, bd) {
  const { m, exCell, exFace, exKind, exParam, exOrient, own, k, eps, Tamb, hM, areaF } = model;
  bd.diag.fill(0); bd.rhs.fill(0);
  const A0 = hM * hM;
  for (let q = 0; q < m; q++) {
    const a = exCell[q], Tc = T[a], Rs = (model.ext ? model.ext[3 * a + (exFace[q] >> 1)] : 1) / (2 * (model.kAxis ? model.kAxis[3 * a + (exFace[q] >> 1)] : k[a]) * hM), f = areaF[own[a] * 3 + (exFace[q] >> 1)];
    let G = 0, hc = 0, hr = 0, Tb = Tamb;
    if (exKind[q] === 2) { G = 1 / Rs; Tb = exParam[q]; }
    else if (exKind[q] === 1) { hc = exParam[q]; G = hc > 0 ? 1 / (Rs + 1 / (f * A0 * hc)) : 0; }
    else {
      // film coefficient at the face temperature, found from the cell temperature by one fixed-point step of the series circuit
      let Ts = Tc;
      for (let it = 0; it < 2; it++) {
        hc = lookupH(tabs, Ts, exOrient[q]); hr = settings.radiation ? hRadiation(eps[a], Ts, Tamb) : 0;
        const Gt = 1 / (Rs + 1 / (f * A0 * (hc + hr))); Ts = Tamb + Gt * (Tc - Tamb) / (f * A0 * (hc + hr));
      }
      G = 1 / (Rs + 1 / (f * A0 * (hc + hr)));
    }
    bd.G[q] = G; bd.hc[q] = hc; bd.hr[q] = hr; bd.Tb[q] = Tb;
    bd.diag[a] += G; bd.rhs[a] += G * (Tb - Tref);
  }
  // the vents: stack flow of the case's air, a conductance to the room spread over the enclosed air (same formula as Heat)
  bd.ventG = 0;
  if (model.vent && model.vent.H > 0 && model.cavCells.length) {
    const cc = model.cavCells; let Ta = 0; for (let i = 0; i < cc.length; i++) Ta += T[cc[i]]; Ta /= cc.length;
    const Vd = stackFlow(model.vent.Alow, model.vent.Ahigh, model.vent.H, Ta, Tamb), Gv = 101325 / (287.05 * Math.max(Ta, Tamb)) * 1007 * Vd;
    bd.ventG = Gv; bd.ventVdot = Vd; bd.ventTa = Ta;
    const per = Gv / cc.length; for (let i = 0; i < cc.length; i++) bd.diag[cc[i]] += per;
  }
}

/**
 * Effective conductivity of the enclosed air (see the header). Returns { k, Nu, Ra, dT, L, eps, kRad, kAir }.
 * The conductivity acts between cavity cells and walls over the real voxel distance, so k_eff = h_eff L with L the true gap. L is
 * 2V/A (equal to the gap of a plane-parallel slab; V/A of a slab is only L/2), never below 2 cells. The Rayleigh temperature
 * difference is the difference across the gap: the mean temperature of the cavity-facing cells of the internal parts (the wall's
 * when there are none) against the mean temperature of the cavity-facing wall cells. The grey radiation exchange uses the
 * enclosure formula 1/eps_eff = 1/eps_i + (A_i/A_w)(1/eps_w - 1) (a small part in a big box radiates with its own emissivity;
 * plates facing each other with A_i = A_w).
 */
function cavityState(model, settings, T) {
  const { cav, own, owners, nCav } = model;
  if (!nCav) return null;
  const Lc = Math.max(2 * cav.V / Math.max(cav.A, 1e-12), 2 * model.hM);
  let Th = 0, nh = 0, Tw = 0, nw = 0, ew = 0, ei = 0, ni = 0;
  const hotList = cav.internal.length ? cav.internal : cav.wall;
  for (const j of hotList) { Th += T[j]; nh++; }
  for (const j of cav.wall) { Tw += T[j]; nw++; ew += owners[own[j]].eps; }
  for (const j of cav.internal) { ei += owners[own[j]].eps; ni++; }
  Th = nh ? Th / nh : model.Tamb; Tw = nw ? Tw / nw : model.Tamb; const epsW = nw ? ew / nw : 0.9, epsI = ni ? ei / ni : epsW;
  const dT = Math.max(Math.abs(Th - Tw), 0.01), Tm = (Th + Tw) / 2, p = airProps(Tm), Ra = rayleigh(dT, Lc, p);
  const Nu = settings.cavity === 'effective' ? Math.max(1, 0.2 * Math.pow(Ra, 0.25)) : 1;
  const ratio = ni && cav.Aw > 0 ? Math.min(1, cav.Ai / cav.Aw) : 1;
  const epsEff = 1 / (1 / epsI + ratio * (1 / epsW - 1));
  const kRad = settings.cavity === 'effective' ? 4 * SIGMA * Tm ** 3 * epsEff * Lc : 0;
  return { k: p.k * Nu + kRad, Nu, Ra, dT, L: Lc, eps: epsEff, kRad, kAir: p.k };
}

// ───────────────────────── the solve (a generator: sync for tests and the harness, async in the Worker) ─────────────────────────
function* simulateGen(model, settings, op, tol) {
  const { n, struct, hM, k, cap, qCell, Tamb, own, m } = model;
  const Tref = Tamb, tabs = hTables(model, settings);
  const bd = { diag: new Float64Array(n), rhs: new Float64Array(n), G: new Float64Array(m), hc: new Float64Array(m), hr: new Float64Array(m), Tb: new Float64Array(m) };
  const T = new Float64Array(n), th = new Float64Array(n), b = new Float64Array(n), diag = new Float64Array(n), g = new Float64Array(6 * n);
  const T0 = settings.mode === 'transient' && settings.initial_C != null ? settings.initial_C + KELVIN : Tamb;
  for (let a = 0; a < n; a++) { th[a] = T0 - Tref; T[a] = T0; }
  let cav = null, iters = 0, solves = 0, kCavLast = 0;
  const setConductance = () => {
    if (model.nCav) { cav = cavityState(model, settings, T); if (cav && Math.abs(cav.k - kCavLast) > 1e-9) { for (let a = 0; a < n; a++) if (own[a] === CAVITY) { k[a] = cav.k; if (model.kAxis) model.kAxis.fill(cav.k, 3 * a, 3 * a + 3); } kCavLast = cav.k; faceConductancesExt(struct, k, hM, g, model.kAxis, model.ext, model.tie); op.setConductance(g); return; } }
    if (!solves) { faceConductancesExt(struct, k, hM, g, model.kAxis, model.ext, model.tie); op.setConductance(g); }
  };
  const gsum = () => { for (let a = 0; a < n; a++) { let s = 0; for (let f = 0; f < 6; f++) s += g[6 * a + f]; diag[a] = s; } };
  const toT = () => { for (let a = 0; a < n; a++) T[a] = th[a] + Tref; };
  let stepsDone = 0, converged = true, outerUsed = 0, maxStep = 0;
  const hist = { peakK: -Infinity, timeToLimit: null, t: 0 };
  const limitK = settings.limit_C + KELVIN;
  const track = (t) => {
    let mx = -Infinity; for (let a = 0; a < n; a++) if (own[a] !== CAVITY && T[a] > mx) mx = T[a];
    if (mx > hist.peakK) hist.peakK = mx;
    return mx;
  };
  const accounting = (dtInv) => {
    // heat leaving through every exposed face with the coefficients in `bd`, and the heat stored per second
    const q = { conv: 0, rad: 0, contact: 0, fixed: 0, vent: 0 };
    if (bd.ventG > 0) { const cc = model.cavCells, per = bd.ventG / cc.length; for (let i = 0; i < cc.length; i++) q.vent += per * (T[cc[i]] - Tamb); }
    for (let e = 0; e < m; e++) {
      const a = model.exCell[e], Q = bd.G[e] * (T[a] - bd.Tb[e]);
      if (model.exKind[e] === 2) q.fixed += Q; else if (model.exKind[e] === 1) q.contact += Q;
      else { const tot = bd.hc[e] + bd.hr[e]; q.conv += tot > 0 ? Q * bd.hc[e] / tot : 0; q.rad += tot > 0 ? Q * bd.hr[e] / tot : 0; }
    }
    return q;
  };
  if (settings.mode === 'steady') {
    const linear = settings.convection === 'fixed' && !settings.radiation && !model.nCav, omega = linear ? 1 : 0.8, D = new Float64Array(n); let floor = settings.outerTol_K;
    for (let outer = 1; outer <= settings.maxOuter; outer++) {
      toT(); setConductance(); gsum();
      assembleBoundary(model, settings, T, Tref, tabs, bd);
      if (outer === 1) { let gs = 0; for (let e = 0; e < m; e++) gs += bd.G[e]; if (!(gs > 0)) throw new Error('there is no heat path to ambient: every outer face is insulated (zero-conductance mounts or zero convection and radiation)'); }
      for (let a = 0; a < n; a++) { b[a] = qCell[a] + bd.rhs[a]; D[a] = diag[a] + bd.diag[a]; }
      op.setDiag(D);
      const sol = yield { t: 'solve', b, x0: th, tol, maxIter: 20000 };
      iters += sol.iters; solves++; if (!sol.converged) converged = false;
      let d = 0, big = 0; for (let a = 0; a < n; a++) { const nw = th[a] + omega * (sol.x[a] - th[a]); d = Math.max(d, Math.abs(nw - th[a])); th[a] = nw; big = Math.max(big, Math.abs(nw)); }
      outerUsed = outer; maxStep = d; floor = Math.max(settings.outerTol_K, 5 * tol * big);
      yield { t: 'progress', v: 0.12 + 0.8 * (1 - Math.exp(-outer / 6)) };
      if (d < floor) break;
      if (outer === settings.maxOuter) converged = false;
    }
    toT(); setConductance(); gsum(); assembleBoundary(model, settings, T, Tref, tabs, bd);
    track(0);
    const q = accounting(0);
    return { T, th, q, iters, solves, outer: outerUsed, converged: converged && maxStep < floor * 5, lastChange_K: maxStep, cav, steps: 0, dt: 0, hist, bd, stored: 0, balance: Math.abs(model.Qin - (q.conv + q.rad + q.contact + q.fixed + q.vent)), tabs };
  }
  // transient: implicit Euler with coefficients lagged one step
  const dt = settings.dt_s > 0 ? settings.dt_s : settings.t_end_s / 150, steps = Math.min(20000, Math.max(1, Math.ceil(settings.t_end_s / dt - 1e-9))), dtU = settings.t_end_s / steps;
  let t = 0, energyIn = 0, energyOut = 0, lastBalance = 0;
  toT(); track(0);
  if (T0 >= limitK && settings.initial_C != null) hist.timeToLimit = 0;
  for (let s = 1; s <= steps; s++) {
    const Told = Float64Array.from(T), thOld = Float64Array.from(th);
    setConductance(); gsum();
    assembleBoundary(model, settings, T, Tref, tabs, bd);
    const D = new Float64Array(n);
    for (let a = 0; a < n; a++) { const c = cap[a] / dtU; D[a] = diag[a] + bd.diag[a] + c; b[a] = qCell[a] + bd.rhs[a] + c * thOld[a]; }
    op.setDiag(D);
    const sol = yield { t: 'solve', b, x0: th, tol, maxIter: 20000 };
    iters += sol.iters; solves++; if (!sol.converged) converged = false;
    for (let a = 0; a < n; a++) th[a] = sol.x[a];
    toT(); t += dtU; stepsDone = s;
    // accounting with the coefficients this step used, at the new cell temperatures (implicit Euler: exact balance)
    const q = accounting(0), Qout = q.conv + q.rad + q.contact + q.fixed + q.vent;
    let stored = 0; for (let a = 0; a < n; a++) stored += cap[a] * (T[a] - Told[a]) / dtU;
    energyIn += model.Qin * dtU; energyOut += Qout * dtU; lastBalance = Math.abs(model.Qin - Qout - stored);
    const mxNew = track(t), mxOld = (() => { let mx = -Infinity; for (let a = 0; a < n; a++) if (own[a] !== CAVITY && Told[a] > mx) mx = Told[a]; return mx; })();
    if (hist.timeToLimit === null && mxNew >= limitK) hist.timeToLimit = (t - dtU) + dtU * (limitK - mxOld) / Math.max(mxNew - mxOld, 1e-12);
    hist.t = t; hist.last = { q, stored, Qout };
    if (s % 5 === 0 || s === steps) yield { t: 'progress', v: 0.12 + 0.85 * s / steps };
  }
  const q = hist.last.q;
  return { T, th, q, iters, solves, outer: 0, converged, lastChange_K: 0, cav, steps: stepsDone, dt: dtU, hist, bd, stored: hist.last.stored, balance: lastBalance, tabs, energy: { in: energyIn, out: energyOut } };
}

function driveSync(gen, op) {
  let s = gen.next();
  while (!s.done) { const c = s.value; s = gen.next(c.t === 'solve' ? op.solveSync(c.b, c.x0, { tol: c.tol, maxIter: c.maxIter }) : undefined); }
  return s.value;
}
async function driveAsync(gen, op, { signal, progress, onStep } = {}) {
  let s = gen.next();
  while (!s.done) {
    if (signal && signal.aborted) throw new Error('cancelled');
    const c = s.value; let back;
    if (c.t === 'solve') back = await op.solve(c.b, c.x0, { tol: c.tol, maxIter: c.maxIter, signal, onStep });
    else { if (progress) progress(c.v); await new Promise((r) => setTimeout(r, 0)); }
    s = gen.next(back);
  }
  return s.value;
}

// ───────────────────────── results ─────────────────────────
function cellAt(model, x, y, z) {
  const { grid, struct } = model, i = Math.floor((x - grid.origin[0]) / grid.h), j = Math.floor((y - grid.origin[1]) / grid.h), kk = Math.floor((z - grid.origin[2]) / grid.h);
  if (i < 0 || j < 0 || kk < 0 || i >= grid.dims[0] || j >= grid.dims[1] || kk >= grid.dims[2]) return -1;
  return struct.cellOf[i + grid.dims[0] * (j + grid.dims[1] * kk)];
}

/**
 * Mean and peak temperature of every PCB part (board and components) from the cell temperatures inside its keep-out box, as summary rows
 * part_mean.<slug> and part_peak.<slug> (°C). The mean row also carries `part`: { name, kind, power_W, assumed, limit_C? } so the Analyze pane can
 * show a table. power_W is the sum of the heat sources aimed at the part; `assumed` is true when any of them was a guess. limit_C is the
 * component's own limit_C when the document gives one (the document has no default junction limits, so none is invented).
 */
function partTemperatureRows(model, sim, input) {
  const { owners, partOwners, own, n, grid, struct } = model, C = (x) => x - KELVIN, rows = [], used = new Set();
  const heat = (input.setup.conditions && input.setup.conditions.heat) || [], comps = (input.setup.pcb && input.setup.pcb.components) || [];
  for (const id of partOwners.slice(0, 60)) {
    let sum = 0, cnt = 0, peak = -Infinity, pa = -1;
    for (let a = 0; a < n; a++) if (own[a] === id) { sum += sim.T[a]; cnt++; if (sim.T[a] > peak) { peak = sim.T[a]; pa = a; } }
    if (!cnt) continue;
    const o = owners[id], hs = heat.filter((x) => x.target && x.target.pcb === o.name), comp = comps.find((c) => c.name === o.name);
    let slug = String(o.name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'part'; for (let i = 2; used.has(slug); i++) slug = slug.slice(0, 32) + '_' + i; used.add(slug);
    const part = { name: o.name, kind: o.kind, power_W: hs.reduce((q, x) => q + x.power_W, 0), assumed: hs.some((x) => x.assumed), voxels: cnt, ...(comp && Number.isFinite(comp.limit_C) ? { limit_C: comp.limit_C } : {}) };
    rows.push({ metric: `part_mean.${slug}`, value: C(sum / cnt), unit: '°C', part }, { metric: `part_peak.${slug}`, value: C(peak), unit: '°C', where: cellCentre(grid, struct.cells[pa]) });
  }
  return rows;
}

/** Surface and per-face summary quantities from a finished simulation. */
function summarise(model, sim, settings) {
  const { n, own, owners, m, exCell, exKind, exParam, hM, k, areaF, Tamb, struct, grid } = model, T = sim.T;
  let maxT = -Infinity, maxA = -1, maxC = -Infinity, maxCa = -1, minT = Infinity, maxS = -Infinity, maxSa = -1, maxPart = -Infinity, maxPartA = -1;
  const compCells = model.partOwners.some((id) => owners[id].kind === 'component');
  for (let a = 0; a < n; a++) {
    if (own[a] === CAVITY) continue;
    if (T[a] > maxT) { maxT = T[a]; maxA = a; } if (T[a] < minT) minT = T[a];
    const ok = compCells ? owners[own[a]].kind === 'component' : true;
    if (ok && T[a] > maxC) { maxC = T[a]; maxCa = a; }
  }
  for (let e = 0; e < m; e++) {
    const a = exCell[e], Rs = (model.ext ? model.ext[3 * a + (model.exFace[e] >> 1)] : 1) / (2 * (model.kAxis ? model.kAxis[3 * a + (model.exFace[e] >> 1)] : k[a]) * hM); let Ts;
    if (exKind[e] === 2) Ts = exParam[e]; else Ts = T[a] - sim.bd.G[e] * (T[a] - sim.bd.Tb[e]) * Rs;
    // the outside of the case is what a hand touches: faces of the case bodies. A connector or part seen through a port opening is reported on its own.
    if (owners[own[a]].kind === 'body') { if (Ts > maxS) { maxS = Ts; maxSa = a; } } else if (Ts > maxPart) { maxPart = Ts; maxPartA = a; }
  }
  if (maxSa < 0 && maxPartA >= 0) { maxS = maxPart; maxSa = maxPartA; }
  const where = (a) => cellCentre(grid, struct.cells[a]);
  return { maxT, maxA, maxC, maxCa, minT, maxS, maxSa, maxPart, maxPartA, where, areaF, compCells };
}

/** Trilinear sample (over active cells) of the cell temperatures at a point (mm); falls back to the nearest active cell, then to `fallback`. */
function sampleCells(model, T, x, y, z, fallback) {
  const { grid, struct } = model, h = grid.h, [nx, ny, nz] = grid.dims;
  const fx = (x - grid.origin[0]) / h - 0.5, fy = (y - grid.origin[1]) / h - 0.5, fz = (z - grid.origin[2]) / h - 0.5;
  const i0 = Math.floor(fx), j0 = Math.floor(fy), k0 = Math.floor(fz), tx = fx - i0, ty = fy - j0, tz = fz - k0;
  let acc = 0, wsum = 0;
  for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
    const i = i0 + di, j = j0 + dj, kk = k0 + dk; if (i < 0 || j < 0 || kk < 0 || i >= nx || j >= ny || kk >= nz) continue;
    const a = struct.cellOf[i + nx * (j + ny * kk)]; if (a < 0) continue;
    const w = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty) * (dk ? tz : 1 - tz); acc += w * T[a]; wsum += w;
  }
  if (wsum > 1e-9) return acc / wsum;
  const ci = Math.min(nx - 1, Math.max(0, Math.round(fx))), cj = Math.min(ny - 1, Math.max(0, Math.round(fy))), ck = Math.min(nz - 1, Math.max(0, Math.round(fz)));
  for (let r = 1; r <= 2; r++) for (let dk = -r; dk <= r; dk++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const i = ci + di, j = cj + dj, kk = ck + dk; if (i < 0 || j < 0 || kk < 0 || i >= nx || j >= ny || kk >= nz) continue;
    const a = struct.cellOf[i + nx * (j + ny * kk)]; if (a >= 0) return T[a];
  }
  return fallback;
}

// ───────────────────────── entry points ─────────────────────────
const memo = new WeakMap();
/** Settings of this package stored in the project (ext[<id>].settings), merged under `override`. */
function settingsOf(input, override) {
  const stored = input && input.project && input.project.ext && input.project.ext[T3D_ID] && input.project.ext[T3D_ID].settings;
  return parseSettings({ ...(stored || {}), ...(override || {}) });
}

/** Synchronous CPU run for tests and the validation harness. Returns the simulation with probes: { q, tAt(x,y,z) K, maxTK, ... }. */
function simulateSync(input, override) {
  const key = JSON.stringify(override || {});
  let cache = memo.get(input); if (!cache) { cache = new Map(); memo.set(input, cache); }
  if (cache.has(key)) return cache.get(key);
  const { settings, warnings } = settingsOf(input, override);
  const model = buildModel(input, settings, { backendKind: 'cpu', device: 'laptop' });
  const op = cpuOperatorSync(model);
  const sim = driveSync(simulateGen(model, settings, op, 1e-10), op);
  const sm = summarise(model, sim, settings);
  const out = { parts: partTemperatureRows(model, sim, input), model, sim, settings, warnings, q: sim.q, qIn: model.Qin, maxTK: sm.maxT, minTK: sm.minT, maxCK: sm.maxC, maxSK: sm.maxS, iters: sim.iters, outer: sim.outer, converged: sim.converged, balance: sim.balance, h: model.grid.h, active: model.n,
    timeToLimit: sim.hist.timeToLimit, peakTK: sim.hist.peakK,
    tAt: (x, y, z) => { const a = cellAt(model, x, y, z); return a < 0 ? NaN : sim.T[a]; },
    meanTK: (() => { let s = 0, c = 0; for (let a = 0; a < model.n; a++) if (model.own[a] !== CAVITY) { s += sim.T[a]; c++; } return s / c; })() };
  cache.set(key, out);
  return out;
}
function cpuOperatorSync(model) {
  // a synchronous CPU operator (cpuBackend.createOperator is async because the GPU one is)
  const { n, struct } = model, op = { n, nbr: struct.nbr, g: new Float64Array(6 * n), diag: new Float64Array(n) };
  return { setDiag(d) { op.diag.set(d); }, setConductance(gg) { op.g.set(gg); }, solveSync(b, x0, o) { const x = Float64Array.from(x0); const r = runSync(pcgSteps(op, b, x, o)); return { x, ...r }; } };
}

/** Single numbers for the validation harness (a case calls a function and compares what it returns). */
const probeT = (input, override, x, y, z) => simulateSync(input, override).tAt(x, y, z);
const probeOf = (input, override, key) => { const v = simulateSync(input, override)[key]; return v === null || v === undefined ? NaN : v; };

const ASSUMPTIONS = [
  'Heat conduction on a voxel grid of cubic cells (finite volume, cell-centred, harmonic-mean face conductivity). Steady runs iterate the nonlinear boundary conditions; transient runs use implicit Euler, which is first order in time.',
  'The voxelizer is conservative: every voxel a surface passes through is solid, so walls thinner than a voxel are kept but thicken by up to one voxel; the volume ratio to the mesh is reported. For a rectilinear body and for every PCB box part, the face conductances along each axis and the heat capacity are scaled so the voxel block conducts and stores heat as the true box does.',
  'A strongly anisotropic board (in-plane conductivity at least 4 times the through-thickness one) that is one uniform slab of voxels is solved in 8 layers through its thickness (or as many as it covers, within a quarter of the voxel count): heat spreads in the plane of a thin skin near the face a part sits on, which one or two voxels through the board cannot resolve. At the board\'s edges only one layer connects to the voxel beside it.',
  'Outside air is not modelled. Each exposed face has half a cell of conduction in series with a film: natural (and, with an air speed, mixed) convection from the plate correlations of A1 (Churchill and Chu; horizontal plates), using the model height or plan length as characteristic length, plus linearised grey-body radiation to ambient. Self-radiation between outer surfaces is ignored. The film area is scaled per axis so a curved body keeps its true surface area.',
  'Air enclosed by the walls is one conducting medium with an effective conductivity: conduction times a Nusselt number of 0.2 Ra^(1/4) (not below 1) plus a linearised radiation conductivity for the gap length 2V/A (the true gap of a slab-shaped cavity), with the Rayleigh temperature difference taken between the cavity-facing surfaces of the internal parts and of the walls. This is a coarse stand-in for internal convection and radiation, not a flow solution.',
  'PCB parts are painted into the grid: the board is anisotropic (FR-4, 0.29 W/(m K), through its thickness; in the plane the setting board_k_inplane, default 20 W/(m K), as for a multilayer board with copper planes; no individual traces or vias), components are a lumped block with k = 5 W/(m K). Use the heat-source power as the junction power; junction-to-case resistances are not modelled. The hottest component temperature depends strongly on the board model (an FR-4-only board runs far hotter).',
  'Heat sources are volumetric and uniform over the part or body they target.',
  'A contact mount with a box attaches to every exposed voxel face of its body with the mount\'s normal inside the box (including a channel between clamp jaws); with no box it attaches to the body\'s outermost face in that direction. Every mount, fixed-temperature face or heat source that matches nothing is listed as a warning.',
  'Part temperatures (mean and peak per PCB part) are read from the cells inside the part\'s keep-out box. A part is one lumped block, so its peak is a block temperature, not a junction temperature. Heat powers marked assumed are guesses, not data sheet values.',
];

// ───────────────────────── validity: when may a run be called "validated" (RN-2, CX-9) ─────────────────────────
// Spec 3.3 and 4 (A2): "validated once the cases pass; otherwise estimate", and an analysis returning validated must pass every one of
// its cases (the harness fails the run otherwise). A result is validated only for inputs a reference answers: this run's inputs must be
// exactly those of the case compared with the Elmer reference (same geometry, materials, PCB parts, heat, conditions and every A2
// setting, resolution and solver included), AND the whole case file analysis-validation/cases/thermal-3d.json must pass. The signature
// is a 2 x 53-bit hash of the canonical JSON of those inputs (an identity check, not a security measure); test_thermal3d.mjs recomputes
// it from the case so it cannot go stale. suite_passes is the state of the case file as last run by the harness. It was false while
// enclosure-vs-elmer-fine diverged from an under-resolved reference (A2-fix); since A2-ref (Elmer with second-order elements and 4
// elements across each PCB part, 104.65 °C) every case passes, A2 106.09 °C is 1.38 % high, and the owner approved "validated" (19 Dec 2026).
const VALIDATION = {
  case: 'thermal-3d/enclosure-vs-elmer-fine', reference: 'analysis-validation/reference/enclosure-elmer.json',
  signature: '147d481f3c8a5a162b511e2339cf',
  suite_passes: true,
};
const canonicalJson = (v) => Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}` : JSON.stringify(v === undefined ? null : v);
function hash53(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
/** The identity of a run's inputs: geometry (vertices to 1 µm), materials, PCB parts, conditions, vents and the parsed settings. */
function inputsSignature(input, settings) {
  const setup = input.setup || {}, cond = setup.conditions || {};
  const doc = {
    bodies: input.bodies.map((b) => ({ name: b.name, positions: Array.from(b.positions, (x) => Math.round(x * 1000)), indices: Array.from(b.indices) })),
    materials: (setup.bodies || []).map((b) => ({ name: b.name, props: b.material && b.material.props })),
    conditions: { ambient: cond.ambient, heat: cond.heat, mounts: cond.mounts },
    pcb: setup.pcb ? (setup.pcb.components || []).map((c) => ({ name: c.name, kind: c.kind, role: c.role, box: c.box, material: c.material })) : [],
    vents: ventListOf(input), settings,
  };
  const t = canonicalJson(doc);
  return hash53(t, 1) + hash53(t, 2);
}
/** { validity, why } of a run under the rule above; `record` is injectable for tests. */
function validityFor(input, settings, record = VALIDATION) {
  const sig = inputsSignature(input, settings);
  if (!record || !record.signature || sig !== record.signature) return { validity: 'estimate', signature: sig, why: 'Validity "estimate": the analytic cases pass (analysis-validation/cases/thermal-3d.json), and only a run whose inputs are exactly those of the 3D enclosure compared with the Elmer reference could be validated; this run\'s inputs differ, so the result is not claimed as validated.' };
  if (!record.suite_passes) return { validity: 'estimate', signature: sig, why: `Validity "estimate": this run's inputs are those of the case compared with the Elmer reference (${record.case}), but A2 is validated only once every case of analysis-validation/cases/thermal-3d.json passes, and ${record.blocked_by}.` };
  return { validity: 'validated', signature: sig, why: `Validity "validated": this run's inputs are exactly those of ${record.case}, which agrees with the Elmer reference ${record.reference}, and every case of analysis-validation/cases/thermal-3d.json passes.` };
}

/** The analysis run (in the Worker). */
/**
 * A use profile for the steady run: the power each heat source is solved at. A cycle runs at its time average (power x on / (on + off)), a single burst and a
 * continuous source at the power while on (the field of a burst is then the bound; the peak of the burst comes from the lumped model). null for all-continuous.
 */
function useSolveInput(input) {
  const cond = (input.setup && input.setup.conditions) || {}, heat = cond.heat || [];
  const srcs = heat.map((h) => ({ id: h.id, p_W: h.power_W, use: useOfHeat(cond, h) }));
  if (!srcs.some((x) => normUse(x.use) !== null) || !(srcs.reduce((a, x) => a + x.p_W, 0) > 0)) return null;
  const scaled = heat.map((h, i) => ({ ...h, power_W: h.power_W * dutyOf(srcs[i].use) }));
  return { srcs, input: { ...input, setup: { ...input.setup, conditions: { ...cond, heat: scaled } } } };
}

/**
 * Calibrate the lumped chain from a finished steady solve and run the profile. Hottest first: the cells that carry the heat (a part's watts or a body's), the rest of the
 * board and parts, the rest of the bodies (the shell). A node's temperature is the capacity-weighted mean of its cells, its capacity the sum of rho cp V of them.
 */
function useFromSim(model, sim, srcs) {
  const { n, own, owners, cap, qCell } = model, acc = [0, 1, 2].map(() => ({ C: 0, CT: 0, q: 0 }));
  for (let a = 0; a < n; a++) {
    if (own[a] === CAVITY) continue;
    const k = qCell[a] > 0 ? 0 : owners[own[a]].kind !== 'body' ? 1 : 2;
    acc[k].C += cap[a]; acc[k].CT += cap[a] * sim.T[a]; acc[k].q += qCell[a];
  }
  const names = ['hot', 'mid', 'shell'], list = acc.map((x, k) => (x.C > 0 ? { name: names[k], T: x.CT / x.C, C: x.C, q: x.q } : null)).filter(Boolean);
  if (!list.length || list[0].name !== 'hot') return null; // no heated cell: nothing to run the profile on
  const iMid = list.findIndex((x) => x.name === 'mid'), iShell = list.findIndex((x) => x.name === 'shell');
  const par = calibrateChain(list, model.Tamb), sources = srcs.map((s) => ({ ...s, node: 0 })), resp = useResponse(par, sources), f = useFactors(par, resp, sources);
  return { resp, f, Ta: model.Tamb, nodes: list.length, idx: { hot: 0, mid: iMid >= 0 ? iMid : 0, shell: iShell >= 0 ? iShell : list.length - 1 } };
}

async function runThermal3D(input, ctx) {
  const t0 = Date.now(), { settings, warnings: sw, unused: su } = settingsOf(input);
  const warnings = [...sw];
  const useRun = settings.mode === 'steady' ? useSolveInput(input) : null; // a transient run is the power while on, started cold: the profile applies to the steady field only
  if (settings.mode !== 'steady' && useSolveInput(input)) warnings.push('A use profile is set; a transient run applies the power while on from the start and ignores it.');
  const solveInput = useRun ? useRun.input : input;
  ctx.progress(0.02);
  // backend: WebGPU first (when allowed and the grid is big enough to be worth it), otherwise the CPU
  let backend = cpuBackend, gpuNote = null;
  const wantGpu = settings.backend !== 'cpu';
  let gpu = null;
  if (wantGpu) { gpu = await gpuBackend(); if (!gpu) gpuNote = `WebGPU is not available${gpuBackend.lastError ? ` (${gpuBackend.lastError})` : ''}; the CPU solver is used with a smaller grid.`; }
  const device = typeof navigator !== 'undefined' ? deviceClass(navigator) : 'laptop';
  if (settings.quality === 'auto') { settings.quality = gpu ? 'normal' : 'draft'; warnings.push(`Resolution is automatic: ${settings.quality} (${gpu ? 'this browser has WebGPU' : 'no WebGPU here, so the grid is kept small to answer in about half a minute'}). Set Resolution to Fine for a closer look; it takes longer.`); }
  let model = buildModel(solveInput, settings, { backendKind: gpu ? 'gpu' : 'cpu', device });
  if (gpu && settings.backend === 'auto' && model.n < 20000) { gpu = null; model = buildModel(solveInput, settings, { backendKind: 'cpu', device }); }
  if (gpu) backend = gpu;
  if (gpuNote) warnings.push(gpuNote);
  if (ctx.signal.aborted) throw new Error('cancelled');
  ctx.progress(0.1);
  const tVox = (Date.now() - t0) / 1000;
  const mkOp = () => backend.createOperator({ n: model.n, nbr: model.struct.nbr, g: new Float64Array(6 * model.n), diag: new Float64Array(model.n).fill(1) });
  let op;
  try { op = await mkOp(); } catch (e) {
    if (!gpu) throw e;
    // the device refused the buffers (too large for this GPU): fall back to the CPU with the smaller CPU grid and say so
    warnings.push(`WebGPU could not allocate this grid (${String((e && e.message) || e).slice(0, 120)}); the CPU solver is used with a smaller grid.`);
    gpu = null; backend = cpuBackend; model = buildModel(solveInput, settings, { backendKind: 'cpu', device }); op = await mkOp();
  }
  const t1 = Date.now();
  let sim;
  try { sim = await driveAsync(simulateGen(model, settings, op, backend.kind === 'gpu' ? 1e-5 : 1e-8), op, { signal: ctx.signal, progress: ctx.progress }); } finally { op.destroy(); }
  const tSolve = (Date.now() - t1) / 1000;
  const sm = summarise(model, sim, settings), { grid, owners } = model, C = (x) => x - KELVIN;
  const q = sim.q, Qout = q.conv + q.rad + q.contact + q.fixed + q.vent;
  let rows = [
    { metric: 'max_temp', value: C(settings.mode === 'transient' ? sim.hist.peakK : sm.maxT), unit: '°C', where: sm.where(sm.maxA) },
    { metric: 'max_component_temp', value: C(sm.maxC), unit: '°C', where: sm.where(sm.maxCa) },
    { metric: 'max_outer_surface_temp', value: C(sm.maxS), unit: '°C', where: sm.maxSa >= 0 ? sm.where(sm.maxSa) : undefined },
  ];
  if (sm.maxPartA >= 0 && sm.maxPart > -Infinity && sm.maxSa >= 0 && model.owners[model.own[sm.maxSa]].kind === 'body') rows.push({ metric: 'max_exposed_part_temp', value: C(sm.maxPart), unit: '°C', where: sm.where(sm.maxPartA) });
  if (settings.mode === 'transient') {
    rows.push({ metric: 'end_max_temp', value: C(sm.maxT), unit: '°C', where: sm.where(sm.maxA) });
    rows.push({ metric: 'limit_reached', value: sim.hist.timeToLimit === null ? 0 : 1, unit: '' });
    if (sim.hist.timeToLimit !== null) rows.push({ metric: 'time_to_limit', value: sim.hist.timeToLimit, unit: 's' });
    rows.push({ metric: 'run_time', value: settings.t_end_s, unit: 's' });
  }
  rows.push(
    { metric: 'total_heat', value: model.Qin, unit: 'W' },
    { metric: 'heat_out_convection', value: q.conv, unit: 'W' }, { metric: 'heat_out_radiation', value: q.rad, unit: 'W' },
    { metric: 'heat_out_contact', value: q.contact, unit: 'W' }, { metric: 'heat_out_fixed_temp', value: q.fixed, unit: 'W' },
    ...(model.vent && model.vent.H > 0 ? [{ metric: 'heat_through_vents', value: q.vent, unit: 'W' }] : []),
    { metric: 'energy_balance_error', value: sim.balance, unit: 'W' },
    { metric: 'voxel_size', value: grid.h, unit: 'mm' }, { metric: 'active_voxels', value: model.struct.n0 || model.n, unit: '' }, { metric: 'voxel_budget', value: model.budget, unit: '' },
    ...(model.ext ? [{ metric: 'board_layer_cells', value: model.n - model.struct.n0, unit: '' }] : []),
    { metric: 'solver_iterations', value: sim.iters, unit: '' }, { metric: 'solve_seconds', value: +(tSolve).toFixed(3), unit: 's' });
  void Qout;
  rows.push(...partTemperatureRows(model, sim, input));
  // a use profile: the field above is the steady state at the time-averaged power; the peak during use is that field scaled by the lumped peak-to-mean ratio of the same design
  let useInfo = null, fieldNote = null, fieldBrief = null; const uu = useRun ? useFromSim(model, sim, useRun.srcs) : null;
  if (uu) {
    const { resp, f, Ta, idx } = uu, TaC = Ta - KELVIN, at = (v, k, a) => TaC + a[k] * (v - TaC), node = { max_temp: idx.hot, max_component_temp: idx.hot, max_outer_surface_temp: idx.shell, max_exposed_part_temp: idx.shell }, extra = [];
    const partNode = (m) => { const part = (rows.find((r) => r.metric === 'part_mean.' + m) || {}).part; return part && part.power_W > 0 ? idx.hot : idx.mid; }; // a part that carries heat follows the hot node, the others the board
    rows = rows.map((row) => {
      const m = row.metric;
      if (m in node) {
        if (m !== 'max_exposed_part_temp') extra.push({ metric: `continuous_${m}`, value: at(row.value, node[m], f.cont), unit: '°C' }, { metric: `avg_${m}`, value: at(row.value, node[m], f.mean), unit: '°C' });
        return { ...row, value: at(row.value, node[m], f.peak) };
      }
      let mm = /^part_peak\.(.+)$/.exec(m); if (mm) return { ...row, value: at(row.value, partNode(mm[1]), f.peak) };
      mm = /^part_mean\.(.+)$/.exec(m); if (mm) return { ...row, value: at(row.value, partNode(mm[1]), f.mean) };
      if (m === 'total_heat') return { ...row, value: resp.Q };
      return row;
    });
    if (resp.kind === 'periodic') extra.push({ metric: 'average_heat', value: useRun.srcs.reduce((a, x) => a + x.p_W * (normUse(x.use) && normUse(x.use).mode === 'once' ? 0 : dutyOf(x.use)), 0), unit: 'W' });
    if (resp.kind === 'periodic' && !resp.mixed) extra.push({ metric: 'use_period', value: resp.window_s, unit: 's' });
    if (resp.settled && resp.kind === 'periodic') extra.push({ metric: 'use_settle_time', value: resp.settle_s, unit: 's' });
    if (resp.kind === 'once' && resp.cool_s !== null) extra.push({ metric: 'use_cool_time', value: resp.cool_s, unit: 's' });
    extra.push({ metric: 'use_settled', value: resp.settled ? 1 : 0, unit: '' });
    rows.push(...extra);
    const text = useSummaryText(useRun.srcs), assumed = useRun.srcs.some((x) => x.use && x.use.assumed) || !!(input.setup.conditions.use && input.setup.conditions.use.assumed);
    useInfo = { text, kind: resp.kind, assumed, settled: resp.settled, mixed: !!resp.mixed, ...(resp.kind === 'once' && resp.cool_s !== null ? { cool_s: resp.cool_s } : {}), ...(resp.settle_s ? { settle_s: resp.settle_s } : {}), peakFactor: { hot: f.peak[idx.hot], shell: f.peak[idx.shell] }, nodes: uu.nodes };
    const pk = rows.find((r) => r.metric === 'max_temp').value, cn = rows.find((r) => r.metric === 'continuous_max_temp').value;
    fieldNote = resp.kind === 'periodic'
      ? `Steady state at the average power (${+model.Qin.toPrecision(3)} W of ${+resp.Q.toPrecision(3)} W while on): the middle of the swing. Peak during use about ${pk.toFixed(0)} °C (estimate); left running ${cn.toFixed(0)} °C.`
      : `Steady state at the power while on: the bound for ${text}. The burst itself peaks lower, about ${pk.toFixed(0)} °C (estimate).`;
    fieldBrief = resp.kind === 'periodic' ? `Average power field · peak ~${pk.toFixed(0)} °C (estimate)` : `Power-on field · burst peak ~${pk.toFixed(0)} °C (estimate)`; // the phone legend has room for one line
    warnings.push(`Use profile: ${text}. The field is the steady state at ${resp.kind === 'periodic' ? 'the time-averaged power' : 'the power while on'}; the peak rows are that field scaled by the peak-to-mean ratio of a lumped chain of nodes calibrated on this run (the parts that carry heat; the board and parts; the enclosure), with heat capacity from the voxel materials. The left-running rows scale the same field linearly (a little high: convection improves with temperature). Heat flow rows are at ${resp.kind === 'periodic' ? 'the average' : 'the on'} power. Estimate.`);
    if (resp.kind === 'periodic' && !resp.settled) warnings.push(`The profile had not settled after ${fmtDur(resp.simulated_s)} of simulated use; the peak shown may still rise.`);
    if (resp.mixed) warnings.push('Heat sources with different profiles: the peak is the highest in the last window of the longest period (the worst overlap may not be in it).');
  } else if (useRun) warnings.push('A use profile is set but the model has no board or part to heat; it was ignored.');
  // fields: voxel temperature (outside air has no value) and a per-vertex surface temperature on each body
  const total = grid.total, vox = new Float32Array(total).fill(NaN);
  for (let a = 0; a < (model.struct.n0 || model.n); a++) vox[model.struct.cells[a]] = C(sim.T[a]); // added board layers share their voxel with the cell that kept its id
  const gridInfo = { origin: grid.origin, h: grid.h, dims: grid.dims, active: model.struct.n0 || model.n, budget: model.budget };
  const fields = [{ name: 'temperature', unit: '°C', kind: 'voxel', data: vox, grid: gridInfo, ...(fieldNote ? { note: fieldNote, brief: fieldBrief } : {}) }];
  for (const b of input.bodies) {
    const pos = b.positions, nv = pos.length / 3, d = new Float32Array(nv);
    if (standsApart(input, b.name)) { fields.push({ name: `surface_temperature:${b.name}`, unit: '°C', kind: 'surface', body: b.name, data: d.fill(C(model.Tamb)), note: 'Not part of the case and not touching it: at the room temperature.' }); continue; }
    for (let i = 0; i < nv; i++) d[i] = C(sampleCells(model, sim.T, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], model.Tamb));
    fields.push({ name: `surface_temperature:${b.name}`, unit: '°C', kind: 'surface', body: b.name, data: d, ...(fieldNote ? { note: fieldNote, brief: fieldBrief } : {}) });
  }
  // honest statements
  const gridLine = `Grid: ${grid.dims.join('×')} voxels of ${grid.h.toFixed(3)} mm, ${(model.struct.n0 || model.n).toLocaleString('en')} active (budget ${model.budget.toLocaleString('en')} for ${settings.quality} on ${gpu ? (device === 'phone' ? 'a phone GPU' : 'a laptop GPU') : settings.backend === 'cpu' ? 'the CPU' : 'the CPU fallback'}; hard limit ${GRID_HARD_LIMIT.active.toLocaleString('en')} active, ${GRID_HARD_LIMIT.total.toLocaleString('en')} cells).`;
  warnings.push(gridLine);
  for (const b of model.boardLayers) warnings.push(`Board "${b.name}" is solved in ${b.layers} layers through its thickness (it covers ${b.voxels} voxel${b.voxels === 1 ? '' : 's'}): ${(model.n - model.struct.n0).toLocaleString('en')} extra cells in all, so heat a part puts into the board can spread in the board's plane before it crosses the FR-4.`);
  warnings.push(`Solver: ${backend.label}, ${sim.iters.toLocaleString('en')} CG iterations in ${sim.solves} solve(s); voxelising ${tVox.toFixed(1)} s, solving ${tSolve.toFixed(1)} s.`);
  const ratio = model.volVox / Math.max(model.volMesh, 1e-9);
  warnings.push(`Voxelised solid volume is ${(100 * ratio).toFixed(0)} % of the mesh volume${ratio > 1.15 ? ' (thin walls are thickened by the conservative voxelizer; heat paths and thermal mass are overstated, use fine or a smaller voxel size)' : ratio < 0.85 ? ' (the mesh is not closed or parts are thinner than a voxel)' : ''}.`);
  warnings.push(...model.warnings);
  if (model.nCav && sim.cav) warnings.push(`Enclosed air: ${model.nCav.toLocaleString('en')} voxels with effective conductivity ${sim.cav.k.toFixed(3)} W/(m K) (Ra ${sim.cav.Ra.toExponential(1)}, Nu ${sim.cav.Nu.toFixed(2)}, radiation ${sim.cav.kRad.toFixed(3)}, gap ${(sim.cav.L * 1e3).toFixed(1)} mm).`);
  if (!sim.converged) warnings.push(`The solve did not fully converge (last outer change ${sim.lastChange_K.toExponential(1)} K); treat the numbers as approximate.`);
  if (sim.tabs && sim.tabs.outside) warnings.push('A correlation ran outside its Rayleigh-number range; its coefficient is extrapolated.');
  const hot = C(settings.mode === 'transient' ? sim.hist.peakK : sm.maxT);
  if (hot > 150) warnings.push(`The hottest point is ${hot.toFixed(0)} °C, above what the plastics and parts of a hand-held device tolerate.`);
  if (settings.mode === 'transient') {
    warnings.push(`Transient: ${sim.steps} implicit-Euler steps of ${sim.dt.toFixed(3)} s to ${settings.t_end_s} s${settings.initial_C != null ? `, starting at ${settings.initial_C} °C` : ', starting at ambient'}; limit ${settings.limit_C} °C ${sim.hist.timeToLimit === null ? 'not reached' : `reached at ${sim.hist.timeToLimit.toFixed(1)} s`}.`);
    warnings.push('Transient boundary coefficients are lagged one step; the max temperature rows report the peak over the run, end_max_temp the final state.');
  }
  for (const o of owners.slice(1)) if (o.kind !== 'body') warnings.push(`Part "${o.name}" (${o.kind}): ${o.material}.`);
  const grade = validityFor(input, settings);
  warnings.push(grade.why);
  warnings.push(...ASSUMPTIONS.map((a) => 'Assumption: ' + a));
  return { summary: rows, fields, warnings, validity: grade.validity, unused: [...su, ...model.unused], ...(useInfo ? { use: useInfo } : {}) };
}

async function loadSettings() { try { const v = await forge.storage.project.get('settings'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }

if (typeof forge !== 'undefined') {
  forge.analysis.register('thermal-3d', { run: (input, ctx) => runThermal3D(input, ctx) });
  forge.agent.tool('set-thermal-3d', async (args) => {
    const cur = await loadSettings(), next = { ...cur, ...(args && typeof args === 'object' ? args : {}) };
    const { settings, warnings } = parseSettings(next);
    if (warnings.length) throw new Error(warnings.join(' '));
    await forge.storage.project.set('settings', next);
    return { saved: next, effective: settings };
  });
}
if (typeof __core !== 'undefined') Object.assign(__core, { faceConductancesExt, probeT, probeOf, parseSettings, buildModel, simulateGen, simulateSync, summarise, cellAt, sampleCells, cavityState, hTables, lookupH, settingsOf, runThermal3D, driveSync, driveAsync, cpuOperatorSync, airProps, hFace, hRadiation, orientOf, rayleigh, nuVertical, nuHorizontalEnhanced, nuHorizontalRestricted, nuForcedPlate, gridBudget, buildVoxelModel, pcgSteps, runSync, stencilApply, wgslSource, KERNELS, GRID_BUDGETS , BOARD_PROPS, PART_PROPS, VALIDATION, inputsSignature, validityFor });
