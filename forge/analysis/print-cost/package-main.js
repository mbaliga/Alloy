// Print cost: filament, time and money for the current design, from its own meshes. An estimate, not a slicer.
// Concatenated after analysis/shared/print-orient.js by tools/bundle-ext.mjs into examples/ext/print-cost/main.js.
//
// Every body is turned the way the 3MF print plate turns it, then measured layer by layer:
//   outline   the exact area and perimeter of each layer, from the triangles the layer plane cuts
//   regions   a grid of columns through the body (one line width wide where the size allows) says which part of a layer is wall (within
//             `walls` lines of the outline), solid skin (within the top or bottom layers of a surface), infill, or support under an overhang
//   time      each region's length of line at the profile's speed, held back by the acceleration (a trapezoid per line), by the hot end's
//             volume flow and by the shortest layer time; then a travel share, one constant per profile
//   money     filament by weight, machine hours, electricity, and a share for failed prints
// The constants in PROFILES were set on the cases of boards S01 to S05 against PrusaSlicer 2.7.2 and then checked, unchanged, on S06 to S09:
// see analysis-validation/print-cost/README.md for the numbers.
const PRINT_COST_ID = 'xyz.mdhv.print-cost';
const LINE_W = 0.45; // mm, the usual line width of a 0.4 mm nozzle
const TOP_LAYERS = 5, BOTTOM_LAYERS = 4;
const FILAMENT_AREA = Math.PI * 1.75 * 1.75 / 4; // mm², 1.75 mm filament
const SOLID_EXTRA = 1.04; // solid skin overlaps the walls a little
const ANCHOR = 0.165; // mm of line per mm of an infill region's edge: where the infill is tied into the walls
const SUPPORT_SHARE = 0.14, SUPPORT_OPEN = 4.4, SUPPORT_WALL = 0.56; // line in the supports of a layer: a share of their area, plus this many mm per mm of their edge in the open and against the part
const SMALL_FILL = 70; // mm², an island of infill smaller than this is printed solid
const MIN_LAYER_S = 8; // s, the shortest layer time slicers keep so the layer can cool
const MIN_SPEED_SHARE = 0.13; // the slowdown for cooling stops at this share of the speed
// speeds in mm/s, acceleration in mm/s², flow in mm³/s. seg = typical straight piece of a wall (mm), across = share of a region's width drawn in one go,
// layerS and supportS = seconds of travel per layer of a body and of its supports
const PROFILES = {
  standard: { label: 'standard printer (30 to 80 mm/s)', outer: 30, inner: 45, solid: 70, infill: 80, support: 50, first: 20, accel: 1000, flow: 11, seg: 4.7, across: 0.81, layerS: 0.8, supportS: 5.7 },
  fast: { label: 'fast printer (180 to 250 mm/s)', outer: 180, inner: 250, solid: 220, infill: 250, support: 150, first: 50, accel: 8000, flow: 18, seg: 6, across: 0.54, layerS: 2.7, supportS: 3.3 },
};
const CELL_BUDGET = 24e6; // columns x layers looked at; above it the grid and the layer step get coarser, and the result says so

const pcFinite = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const pcClamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Seconds to draw `len` mm of line in pieces `seg` mm long at `v` mm/s with acceleration `a`: a trapezoid per piece, a triangle when the piece is too short to reach v. */
function drawTime(len, v, a, seg) {
  if (!(len > 0)) return 0;
  const s = Math.max(0.5, seg), t = s >= v * v / a ? s / v + v / a : 2 * Math.sqrt(s / a);
  return len / s * t;
}

/** Exact area and perimeter of each layer: sums over the segments in which the layer's plane cuts the triangles. */
function layerOutlines(pos, idx, h, n) {
  const area = new Float64Array(n), per = new Float64Array(n), z0 = h / 2;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const za = pos[a + 2], zb = pos[b + 2], zc = pos[c + 2], lo = Math.min(za, zb, zc), hi = Math.max(za, zb, zc);
    const i0 = Math.max(0, Math.ceil((lo - z0) / h)), i1 = Math.min(n - 1, Math.floor((hi - z0) / h));
    if (i1 < i0) continue;
    // the direction of travel that keeps the solid on the left: horizontal and at right angles to the outward normal
    const nx = (pos[b + 1] - pos[a + 1]) * (zc - za) - (zb - za) * (pos[c + 1] - pos[a + 1]), ny = (zb - za) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (zc - za);
    for (let i = i0; i <= i1; i++) {
      const z = z0 + i * h; let k = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0;
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const zp = pos[p + 2], zq = pos[q + 2]; if ((zp < z) === (zq < z)) continue;
        const f = (z - zp) / (zq - zp), x = pos[p] + f * (pos[q] - pos[p]), y = pos[p + 1] + f * (pos[q + 1] - pos[p + 1]);
        if (k++ === 0) { x0 = x; y0 = y; } else { x1 = x; y1 = y; }
      }
      if (k !== 2) continue;
      const dx = x1 - x0, dy = y1 - y0; per[i] += Math.hypot(dx, dy);
      const cross = (x0 * y1 - x1 * y0) / 2; area[i] += dx * -ny + dy * nx >= 0 ? cross : -cross;
    }
  }
  for (let i = 0; i < n; i++) area[i] = Math.max(0, area[i]);
  return { area, per };
}

/** Where a grid of vertical columns enters and leaves the body: { nx, ny, start, z, flat } with the crossings of column k at z[start[k] .. start[k+1]], sorted, and whether the face there is nearer to level than 45 degrees. */
function columns(pos, idx, size, g) {
  const nx = Math.max(1, Math.ceil(size[0] / g)), ny = Math.max(1, Math.ceil(size[1] / g)), count = new Uint32Array(nx * ny + 1);
  const each = (f) => {
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ax = pos[a], ay = pos[a + 1], bx = pos[b], by = pos[b + 1], cx = pos[c], cy = pos[c + 1], det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(det) < 1e-12) continue; // a vertical face is never crossed by a column
      const ex = (by - ay) * (pos[c + 2] - pos[a + 2]) - (pos[b + 2] - pos[a + 2]) * (cy - ay), ey = (pos[b + 2] - pos[a + 2]) * (cx - ax) - (bx - ax) * (pos[c + 2] - pos[a + 2]);
      const flat = Math.abs(det) > Math.hypot(ex, ey) ? 1 : 0; // nearer to level than 45 degrees
      const u0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / g - 0.5)), u1 = Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx) / g - 0.5));
      const v0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) / g - 0.5)), v1 = Math.min(ny - 1, Math.floor(Math.max(ay, by, cy) / g - 0.5));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        const x = (u + 0.5) * g + 1.3e-5, y = (v + 0.5) * g + 0.7e-5; // a hair off the grid, so a column never runs along an edge shared by two triangles
        const l1 = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / det, l2 = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / det, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        f(v * nx + u, l1 * pos[a + 2] + l2 * pos[b + 2] + l3 * pos[c + 2], flat);
      }
    }
  };
  each((k) => { count[k + 1]++; });
  for (let k = 0; k < nx * ny; k++) count[k + 1] += count[k];
  const at = count.slice(), z = new Float32Array(count[nx * ny]), flat = new Uint8Array(z.length);
  each((k, v, fl) => { // kept sorted as they arrive: a column has a handful of crossings
    let i = at[k]++; while (i > count[k] && z[i - 1] > v) { z[i] = z[i - 1]; flat[i] = flat[i - 1]; i--; }
    z[i] = v; flat[i] = fl;
  });
  let open = 0;
  for (let k = 0; k < nx * ny; k++) if ((count[k + 1] - count[k]) % 2) open++;
  return { nx, ny, start: count, z, flat, open };
}

/**
 * Lengths of line per layer for one body already standing on z = 0. s = { layer, walls, infill (0..1), supports }.
 * Returns { layers: [{ outer, inner, solid, infill, support, solidSeg }] in mm, step, volume_mm3, support_mm3, coarse }.
 */
async function measureBody(m, s, ctx) {
  const pos = m.pos, idx = m.idx, h = s.layer, n = Math.max(1, Math.round(m.size[2] / h)), wallW = s.walls * LINE_W;
  const { area, per } = layerOutlines(pos, idx, h, n);
  let g = LINE_W, step = 1; const cells = () => Math.ceil(m.size[0] / g) * Math.ceil(m.size[1] / g) * Math.ceil(n / step);
  while (cells() > CELL_BUDGET && g < 0.9) g *= 1.15;
  while (cells() > CELL_BUDGET && step < 8) step++;
  while (cells() > CELL_BUDGET) g *= 1.25;
  const { nx, ny, start, z, flat, open } = columns(pos, idx, m.size, g);
  const N = nx * ny, dist = new Float32Array(N), kind = new Uint8Array(N), topT = TOP_LAYERS * h, botT = BOTTOM_LAYERS * h, layers = [];
  let volume = 0, support = 0;
  for (let i = 0; i < n; i++) volume += area[i] * h;
  const seen = new Uint8Array(N), stack = new Int32Array(N); // for the islands of infill
  const at = new Uint32Array(N); // the next crossing of each column, moved up with the layers
  for (let i = 0; i < n; i += step) {
    if ((i / step) % 24 === 0 && ctx) { if (ctx.signal.aborted) throw new Error('cancelled'); ctx.progress(i / n); await new Promise((r) => setTimeout(r, 0)); }
    const zc = (i + 0.5) * h; let solidN = 0, supN = 0, supEdge = 0, supWall = 0;
    for (let k = 0; k < N; k++) {
      const s0 = start[k], e0 = start[k + 1]; let j = at[k];
      while (s0 + j < e0 && z[s0 + j] <= zc) j++;
      at[k] = j;
      if (j & 1) { // inside: solid skin when a surface is near above or below in this column
        kind[k] = (s0 + j < e0 && z[s0 + j] - zc < topT) || zc - z[s0 + j - 1] < botT ? 2 : 1; solidN++; dist[k] = 1e6;
      } else { kind[k] = 0; dist[k] = 0; if (s0 + j < e0 && flat[s0 + j]) { kind[k] = 3; supN++; } } // open, under an overhang
    }
    if (supN) for (let y = 0, k = 0; y < ny; y++) for (let x = 0; x < nx; x++, k++) if (kind[k] === 3) { // the outline of the supports, in cell sides
for (const q of [x ? k - 1 : -1, x < nx - 1 ? k + 1 : -1, k - nx, k + nx]) if (q < 0 || q >= N || !kind[q]) supEdge++; else if (kind[q] !== 3) supWall++;
    }
    // distance to the outline in cells (two passes); the outside of the grid counts as open
    for (let y = 0, k = 0; y < ny; y++) for (let x = 0; x < nx; x++, k++) if (dist[k]) {
      const l = x ? dist[k - 1] : 0, u = y ? dist[k - nx] : 0, ul = x && y ? dist[k - nx - 1] : 0, ur = y && x < nx - 1 ? dist[k - nx + 1] : 0;
      dist[k] = Math.min(l + 1, u + 1, ul + 1.4142, ur + 1.4142);
    }
    for (let y = ny - 1, k = N - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--, k--) if (dist[k]) {
      const r = x < nx - 1 ? dist[k + 1] : 0, d = y < ny - 1 ? dist[k + nx] : 0, dl = d !== 0 && x ? dist[k + nx - 1] : 0, dr = d !== 0 && x < nx - 1 ? dist[k + nx + 1] : 0;
      dist[k] = Math.min(dist[k], r + 1, d + 1, dl + 1.4142, dr + 1.4142);
    }
    let wallN = 0, skinN = 0, fillN = 0, edgeN = 0; const lim = wallW / g + 0.5;
    for (let k = 0; k < N; k++) if (kind[k] === 1 || kind[k] === 2) {
      if (dist[k] <= lim) wallN++; else { if (kind[k] === 2) skinN++; else fillN++; if (dist[k] <= lim + 1) edgeN++; }
    }
    if (fillN && s.infill < 1) { // an island of infill too small to be worth it is printed solid, as slicers do
      const most = SMALL_FILL / (g * g); seen.fill(0);
      for (let k0 = 0; k0 < N; k0++) if (kind[k0] === 1 && !seen[k0] && dist[k0] > lim) {
        let top = 0, size = 0; stack[top++] = k0; seen[k0] = 1;
        while (top) {
          const k = stack[--top], x = k % nx; size++;
          for (const q of [x ? k - 1 : -1, x < nx - 1 ? k + 1 : -1, k - nx, k + nx]) if (q >= 0 && q < N && kind[q] === 1 && !seen[q] && dist[q] > lim) { seen[q] = 1; stack[top++] = q; }
        }
        if (size < most) { fillN -= size; skinN += size; }
      }
    }
    const A = area[i], share = solidN ? A / solidN : 0; // the grid says how a layer divides; the exact area says how big it is
    const wallL = share * wallN / LINE_W, outer = Math.min(per[i], wallL), skin = share * skinN, fill = share * fillN, inside = skin + fill;
    const sup = s.supports ? supN * g * g : 0;
    support += sup * h * step;
    layers.push({ outer, inner: wallL - outer, solid: skin * SOLID_EXTRA / LINE_W, infill: fill && s.infill ? fill * s.infill / LINE_W + ANCHOR * edgeN * g : 0,
      support: s.supports ? SUPPORT_SHARE * sup / LINE_W + (SUPPORT_OPEN * supEdge + SUPPORT_WALL * supWall) * g : 0, seg: edgeN ? 2 * inside / (edgeN * g) : 2 });
  }
  return { layers, step, n, h, volume_mm3: volume, support_mm3: support, coarse: step > 1 || g > 0.9, open };
}


/** Seconds for one plate: the bodies' layers printed together, layer by layer. list = [{ layers, step, n }]. */
function plateSeconds(list, P, h) {
  const line = LINE_W * h, cap = (v) => Math.min(v, P.flow / line); // mm/s the hot end can feed at this layer height
  const N = Math.max(0, ...list.map((b) => b.n)); let sec = 0, cooled = 0;
  for (let i = 0; i < N; i++) {
    let t = 0, travel = 0;
    for (const b of list) {
      if (i >= b.n) continue;
      const l = b.layers[Math.min(b.layers.length - 1, Math.floor(i / b.step))], v = (x) => cap(i === 0 ? Math.min(x, P.first) : x);
      t += drawTime(l.outer, v(P.outer), P.accel, P.seg) + drawTime(l.inner, v(P.inner), P.accel, P.seg) + drawTime(l.solid, v(P.solid), P.accel, l.seg * P.across) + drawTime(l.infill, v(P.infill), P.accel, l.seg * P.across) + drawTime(l.support, v(P.support), P.accel, 20);
      travel += P.layerS + (l.support ? P.supportS : 0);
    }
    const slow = Math.min(MIN_LAYER_S, t / MIN_SPEED_SHARE); if (slow > t) { cooled++; t = slow; }
    sec += t + travel;
  }
  return { sec, cooled, layers: N };
}
const lineMm = (b) => b.layers.reduce((a, l) => a + l.outer + l.inner + l.solid + l.infill, 0) * b.step;
const supportMm = (b) => b.layers.reduce((a, l) => a + l.support, 0) * b.step;

// ───────────────────────── settings, money, words ─────────────────────────
const NOT_PRINTED = /metal|laminate|fluid|gas|foam/; // material classes a filament printer does not lay down
const CURRENCIES = ['EUR', 'USD', 'GBP', 'INR'];
const PC_DEFAULTS = { profile: 'standard', layer: 0.2, walls: 2, infill: 15, supports: true, currency: 'EUR', price_kg: 20, machine_hour: 0, watts: 100, price_kwh: 0.3, failed: 5 };
const PC_RANGE = { layer: [0.08, 0.6], walls: [1, 8], infill: [0, 100], price_kg: [0, 10000], machine_hour: [0, 1000], watts: [0, 5000], price_kwh: [0, 100], failed: [0, 90] };

function parsePrintSettings(raw) {
  const s = { ...PC_DEFAULTS }, warnings = [], r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pick = (k, opts) => { if (r[k] === undefined) return; if (opts.includes(r[k])) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not one of ${opts.join(', ')}; ${s[k]} is used.`); };
  pick('profile', Object.keys(PROFILES)); pick('currency', CURRENCIES); pick('supports', [true, false]);
  for (const [k, [lo, hi]] of Object.entries(PC_RANGE)) {
    if (r[k] === undefined) continue;
    if (Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi) s[k] = k === 'walls' ? Math.round(r[k]) : r[k];
    else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not a number from ${lo} to ${hi}; ${s[k]} is used.`);
  }
  return { settings: s, warnings };
}

/** Filament, time and money for the bodies of an analysis input. */
async function printCost(input, override, ctx) {
  const stored = input.project && input.project.ext && input.project.ext[PRINT_COST_ID] && input.project.ext[PRINT_COST_ID].settings;
  const { settings: s, warnings } = parsePrintSettings({ ...(stored || {}), ...(override || {}) });
  const P = PROFILES[s.profile], bodies = [], notes = [];
  for (let i = 0; i < input.bodies.length; i++) {
    const b = input.bodies[i], mat = (input.setup.bodies.find((x) => x.name === b.name) || {}).material;
    if (!b.indices.length) continue;
    if (mat && NOT_PRINTED.test(mat.cls || '')) { notes.push(`${b.name} is ${mat.name}, which this does not price: it is left out.`); continue; }
    const mesh = { pos: b.positions, idx: b.indices }, o = resolveOrient(input.project, { name: b.name }, mesh), m = orientMesh(mesh, o.down);
    for (let k = 0; k < m.pos.length; k++) m.pos[k] -= m.min[k % 3];
    const sub = ctx && { signal: ctx.signal, progress: (f) => ctx.progress((i + f) / input.bodies.length) };
    const meas = await measureBody(m, { layer: s.layer, walls: s.walls, infill: s.infill / 100, supports: s.supports }, sub);
    const rho = mat && mat.props && mat.props.rho > 0 ? mat.props.rho : 1240; // kg/m³
    const mm3 = lineMm(meas) * LINE_W * s.layer, sup = supportMm(meas) * LINE_W * s.layer;
    bodies.push({ name: b.name, material: mat ? mat.name : 'PLA', rho, orient: o.label, size: m.size, meas, part_g: mm3 * rho * 1e-6, support_g: sup * rho * 1e-6, metres: (mm3 + sup) / FILAMENT_AREA / 1000 });
    if (meas.coarse) notes.push(`${b.name} is large, so it was measured on a coarser grid.`);
    if (meas.open > meas.layers.length) notes.push(`The surface of ${b.name} is not closed everywhere, so its numbers are less certain.`);
  }
  const plate = plateSeconds(bodies.map((b) => b.meas), P, s.layer);
  const grams = bodies.reduce((a, b) => a + b.part_g + b.support_g, 0), support = bodies.reduce((a, b) => a + b.support_g, 0), hours = plate.sec / 3600;
  const again = 1 / (1 - s.failed / 100); // the share of prints that fail is paid for by the ones that work
  const filament = grams / 1000 * s.price_kg, power = hours * s.watts / 1000 * s.price_kwh, machine = hours * s.machine_hour;
  const total = (filament + power + machine) * again;
  return { settings: s, warnings: [...warnings, ...notes], bodies, grams, support, metres: bodies.reduce((a, b) => a + b.metres, 0), hours, cooled: plate.layers ? plate.cooled / plate.layers : 0, filament, power, machine, failed: total - filament - power - machine, total };
}

/** Angle past upright of each face that hangs over open air, per vertex, in degrees (0 = upright or facing up, 90 = a level ceiling); faces on the bed are 0. */
function overhangField(body, project) {
  const p = body.positions, idx = body.indices, o = resolveOrient(project, { name: body.name }, { pos: p, idx }), d = o.down, out = new Float32Array(p.length / 3);
  let bed = -Infinity; const along = (i) => p[i] * d[0] + p[i + 1] * d[1] + p[i + 2] * d[2];
  for (let i = 0; i < p.length; i += 3) bed = Math.max(bed, along(i));
  let flip = 1; if (signedVolume(p, idx) < 0) flip = -1;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    if (Math.min(along(a), along(b), along(c)) > bed - 0.05) continue;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (l < 1e-12) continue;
    const ang = Math.asin(pcClamp(flip * (nx * d[0] + ny * d[1] + nz * d[2]) / l, -1, 1)) * 180 / Math.PI;
    if (ang > 0) for (const i of [idx[t], idx[t + 1], idx[t + 2]]) out[i] = Math.max(out[i], ang);
  }
  return out;
}

const pcId = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 40);

// @@REGISTER
forge.analysis.register('print-cost', {
  async run(input, ctx) {
    const r = await printCost(input, null, ctx), s = r.settings;
    if (!r.bodies.length) return { summary: [{ metric: 'print_cost', value: 0, unit: s.currency }], fields: [], warnings: ['Nothing to print: the design has no plastic body.', ...r.warnings], validity: 'estimate', invalid: 'Nothing to print: the design has no plastic body.' };
    const rows = [
      { metric: 'print_cost', value: r.total, unit: s.currency }, { metric: 'print_time', value: r.hours, unit: 'h' }, { metric: 'filament_g', value: r.grams, unit: 'g' }, { metric: 'filament_m', value: r.metres, unit: 'm' },
      { metric: 'support_g', value: r.support, unit: 'g' }, { metric: 'cost_filament', value: r.filament, unit: s.currency }, { metric: 'cost_power', value: r.power, unit: s.currency }, { metric: 'cost_machine', value: r.machine, unit: s.currency }, { metric: 'cost_failed', value: r.failed, unit: s.currency },
      ...r.bodies.map((b) => ({ metric: `filament_${pcId(b.name)}`, value: b.part_g + b.support_g, unit: 'g' })),
    ];
    const say = [
      `Printed on a ${PROFILES[s.profile].label}: ${s.layer} mm layers, ${s.walls} walls, ${s.infill} % infill, supports ${s.supports ? 'where a face hangs past 45°' : 'off'}.`,
      `Prices are ${s.currency === 'EUR' && s.price_kg === PC_DEFAULTS.price_kg ? 'typical, not yours' : 'the ones in Settings'}: ${s.price_kg} ${s.currency} a kilogram, ${s.price_kwh} ${s.currency} a kWh at ${s.watts} W, ${s.machine_hour} ${s.currency} an hour for the printer, ${s.failed} % of prints fail.`,
      ...r.bodies.map((b) => `${b.name}: ${b.material}, ${b.orient}, ${b.size.map((v) => v.toFixed(0)).join(' × ')} mm on the bed.`),
      ...(r.cooled > 0.3 ? [`${Math.round(r.cooled * 100)} % of the layers are so small that the printer waits for them to cool. Printing several at once costs little extra time.`] : []),
      'Your slicer has the last word: it knows your printer. Heating up, purging and colour changes are not counted.',
    ];
    const fields = s.supports || r.support ? input.bodies.filter((b) => r.bodies.some((x) => x.name === b.name)).slice(0, 16).map((b) => ({ name: `overhang:${b.name}`, unit: '°', kind: 'surface', body: b.name, group: 'overhang', data: overhangField(b, input.project), range: [0, 90], brief: 'Past 45° prints on supports', note: 'How far each face leans out over open air as it is printed. Past 45° it needs supports.' })) : [];
    ctx.progress(1);
    return { summary: rows, fields, warnings: [...r.warnings, ...say], validity: 'estimate' };
  },
});

forge.agent.tool('print-cost', async (args) => {
  const a = args || {}, input = await forge.analysis.input(), r = await printCost(input, a, null), s = r.settings;
  return { cost: +r.total.toFixed(2), currency: s.currency, hours: +r.hours.toFixed(2), filament_g: +r.grams.toFixed(1), filament_m: +r.metres.toFixed(2), support_g: +r.support.toFixed(1),
    bodies: r.bodies.map((b) => ({ name: b.name, material: b.material, grams: +(b.part_g + b.support_g).toFixed(1), support_g: +b.support_g.toFixed(1), orientation: b.orient })),
    settings: s, notes: r.warnings, validity: 'estimate' };
});
if (typeof __core !== 'undefined') Object.assign(__core, { PROFILES, drawTime, layerOutlines, columns, measureBody, plateSeconds, lineMm, supportMm, parsePrintSettings, printCost, overhangField });
