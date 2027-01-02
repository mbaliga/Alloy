// The solve: components, damped Gauss-Newton with a weighted least-change step, ordered
// Cholesky for rank and blame, and the report.

import { compile, sketchScale, POS_REL } from './compile.js';
import { cosSin } from './equations.js';
import { factorInOrder, solveFactored, backCoefficients, forward } from './linalg.js';

const MAX_ITER_SOLVE = 50;
const MAX_ITER_DRAG = 8;
const DRAG_WEIGHT = 1e4;
const STEP_CAP = 0.25; // of the sketch size
const HALVINGS = 12;
const AGAINST_REL = 1e-6; // coefficient size, relative to the largest, that counts as leaning
const FREE_TOL = 1e-8; // null-space projection size that counts as free

// ---- evaluation ---------------------------------------------------------------------

function gather(e, st, W) {
  const { grp } = st;
  for (let i = 0; i < e.pts.length; i++) { const g = grp[e.pts[i]]; e.xs[i] = W.GX[g]; e.ys[i] = W.GY[g]; }
  for (let j = 0; j < e.circs.length; j++) e.rs[j] = W.GR[e.circs[j]];
}

function evalEq(e, st, W, ctx) {
  gather(e, st, W);
  e.gp.fill(0); e.gc.fill(0);
  return e.fn(e, ctx);
}

function getUnknown(st, W, u) {
  const k = st.unkKind[u]; const i = st.unkIdx[u];
  return k === 0 ? W.GX[i] : k === 1 ? W.GY[i] : W.GR[i];
}
function setUnknown(st, W, u, v) {
  const k = st.unkKind[u]; const i = st.unkIdx[u];
  if (k === 0) W.GX[i] = v; else if (k === 1) W.GY[i] = v; else W.GR[i] = v;
}

// First degenerate reason of an equation at the current pose, or null.
function degenerateOf(e, st, W, minLen) {
  gather(e, st, W);
  for (const [id, a, b] of e.lines) {
    if (Math.hypot(e.xs[b] - e.xs[a], e.ys[b] - e.ys[a]) <= minLen) return id;
  }
  for (const [id, R] of e.rounds) {
    const r = R.circle ? e.rs[R.slot] : Math.hypot(e.xs[R.ps] - e.xs[R.cs], e.ys[R.ps] - e.ys[R.cs]);
    if (!(r > minLen)) return id;
  }
  if (e.zeroValue !== null && e.value === 0) return e.zeroValue;
  return null;
}

// ---- one component --------------------------------------------------------------------

// A row set over a component: local columns per equation.
function buildRows(st, eqIdx, loc) {
  return eqIdx.map((ei) => {
    const e = st.eqs[ei];
    const cols = [];
    const pos = new Int32Array(e.gcol.length);
    for (let t = 0; t < e.gcol.length; t++) {
      const u = e.gcol[t];
      if (u < 0) { pos[t] = -1; continue; }
      const l = loc[u];
      let at = cols.indexOf(l);
      if (at < 0) { at = cols.length; cols.push(l); }
      pos[t] = at;
    }
    return { ei, cols: Int32Array.from(cols), vals: new Float64Array(cols.length), pos };
  });
}

function evalRows(st, W, ctx, rows, r) {
  let max = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const e = st.eqs[row.ei];
    r[i] = evalEq(e, st, W, ctx);
    row.vals.fill(0);
    const np = 2 * e.pts.length;
    for (let t = 0; t < row.pos.length; t++) {
      const p = row.pos[t];
      if (p >= 0) row.vals[p] += t < np ? e.gp[t] : e.gc[t - np];
    }
    max = Math.max(max, Math.abs(r[i]));
  }
  return max;
}

// Damped Gauss-Newton over rows, from the pose in W. Leaves W at the final pose.
function gaussNewton(st, W, ctx, unk, rows, winv, maxIter) {
  const n = unk.length;
  const r = new Float64Array(rows.length);
  const base = new Float64Array(n);
  const dx = new Float64Array(n);
  let iterations = 0;
  let F;
  let accMax;
  let maxAll;
  for (;;) {
    maxAll = evalRows(st, W, ctx, rows, r);
    F = factorInOrder(rows, n, winv);
    accMax = 0;
    for (const i of F.acc) accMax = Math.max(accMax, Math.abs(r[i]));
    if (accMax <= ctx.tol || iterations >= maxIter) break;
    // Least-change step: dx = -W^-1 J_acc^T y with (J W^-1 J^T) y = r.
    const y = solveFactored(F, Float64Array.from(F.acc, (i) => r[i]));
    dx.fill(0);
    F.acc.forEach((i, p) => {
      const row = rows[i];
      for (let t = 0; t < row.cols.length; t++) dx[row.cols[t]] -= row.vals[t] * y[p];
    });
    let big = 0;
    for (let u = 0; u < n; u++) { dx[u] *= winv[u]; big = Math.max(big, Math.abs(dx[u])); }
    const cap = STEP_CAP * ctx.S;
    const scale = big > cap ? cap / big : 1;
    let merit0 = 0;
    for (const i of F.acc) merit0 += r[i] * r[i];
    for (let u = 0; u < n; u++) base[u] = getUnknown(st, W, unk[u]);
    let alpha = scale;
    let accepted = false;
    for (let h = 0; h < HALVINGS; h++) {
      for (let u = 0; u < n; u++) setUnknown(st, W, unk[u], base[u] + alpha * dx[u]);
      let merit1 = 0;
      for (const i of F.acc) {
        const v = evalEq(st.eqs[rows[i].ei], st, W, ctx);
        merit1 += v * v;
      }
      if (merit1 < merit0) { accepted = true; break; }
      alpha /= 2;
    }
    if (!accepted) {
      for (let u = 0; u < n; u++) setUnknown(st, W, unk[u], base[u]);
      maxAll = evalRows(st, W, ctx, rows, r);
      F = factorInOrder(rows, n, winv);
      break;
    }
    iterations++;
  }
  return { r, F, iterations, maxAll, converged: accMax <= ctx.tol };
}

// Which constraints a dependent equation leans on. l = L^-1 a over the accepted rows before it.
function blame(st, W, ctx, rows, F, ei, l, rel) {
  const c = backCoefficients(F, l);
  let cmax = 0;
  for (let p = 0; p < c.length; p++) cmax = Math.max(cmax, Math.abs(c[p]));
  const lean = [];
  for (let p = 0; p < c.length; p++) {
    if (cmax > 0 && Math.abs(c[p]) > rel * cmax) lean.push([rows[F.acc[p]].ei, c[p]]);
  }
  // Residual of the combination in the full space (every original point and circle on its own):
  // where it is not zero, a fixed value or a merge of coincident points is also leaned on.
  const ex = new Map(); // point index -> [ex, ey]
  const er = new Map(); // circle index -> e
  const add = (e, k) => {
    evalEq(e, st, W, ctx);
    e.pts.forEach((p, i) => {
      const v = ex.get(p) || [0, 0];
      v[0] += k * e.gp[2 * i]; v[1] += k * e.gp[2 * i + 1];
      ex.set(p, v);
    });
    e.circs.forEach((j, t) => er.set(j, (er.get(j) || 0) + k * e.gc[t]));
  };
  add(st.eqs[ei], 1);
  for (const [lj, cj] of lean) add(st.eqs[lj], -cj);
  let gmax = 0;
  for (const v of ex.values()) gmax = Math.max(gmax, Math.abs(v[0]), Math.abs(v[1]));
  for (const v of er.values()) gmax = Math.max(gmax, Math.abs(v));
  // Compare each entry with the equation's own gradient, so rounding is not read as leaning.
  const own = st.eqs[ei];
  evalEq(own, st, W, ctx);
  let ownMax = gmax;
  for (const v of own.gp) ownMax = Math.max(ownMax, Math.abs(v));
  for (const v of own.gc) ownMax = Math.max(ownMax, Math.abs(v));
  const cut = Math.max(ownMax * 1e-6, 1e-12);
  const used = new Set();
  for (const [p, v] of ex) if (Math.abs(v[0]) > cut || Math.abs(v[1]) > cut) used.add(p);
  const extra = new Set();
  for (const p of used) {
    const g = st.groups[st.grp[p]];
    if (g.fixed) for (const b of g.fixed.by) extra.add(b);
    for (const m of g.merges) {
      const refs = st.constraints[m].refs.map((id) => st.pIndex.get(id));
      if (refs.some((q) => used.has(q))) extra.add(m);
    }
  }
  for (const [j, v] of er) if (Math.abs(v) > cut && st.cFixed[j]) for (const b of st.cFixed[j].by) extra.add(b);
  const against = new Set();
  const arcs = [];
  for (const [lj] of lean) {
    const e = st.eqs[lj];
    if (e.cIndex >= 0) against.add(e.cIndex); else arcs.push(e.refs[0]);
  }
  for (const b of extra) against.add(b);
  return { against: [...against].sort((a, b) => a - b), arcs };
}

// Drag predictor, linearised at the previous frame: the least-change move t - W^-1 J^T y with
// (J W^-1 J^T) y = r + J t, where t carries the dragged point to the cursor. It moves the point
// as far toward the cursor as the constraints allow to first order; the weighted Gauss-Newton
// that follows corrects the curvature.
function predict(st, W, ctx, unk, rows, winv, drag, loc) {
  const n = unk.length;
  const r = new Float64Array(rows.length);
  evalRows(st, W, ctx, rows, r);
  const F = factorInOrder(rows, n, winv);
  const t = new Float64Array(n);
  if (drag.ux >= 0) t[loc[drag.ux]] = drag.dx;
  if (drag.uy >= 0) t[loc[drag.uy]] = drag.dy;
  const b = Float64Array.from(F.acc, (i) => {
    const row = rows[i];
    let s = r[i];
    for (let k = 0; k < row.cols.length; k++) s += row.vals[k] * t[row.cols[k]];
    return s;
  });
  const y = solveFactored(F, b);
  const dx = new Float64Array(n);
  F.acc.forEach((i, p) => {
    const row = rows[i];
    for (let k = 0; k < row.cols.length; k++) dx[row.cols[k]] -= row.vals[k] * y[p];
  });
  for (let u = 0; u < n; u++) setUnknown(st, W, unk[u], getUnknown(st, W, unk[u]) + t[u] + winv[u] * dx[u]);
}

function solveComponent(st, W, ctx, comp, winvGlobal, maxIter, drag) {
  const { unk, eqIdx } = comp;
  const loc = ctx.loc;
  unk.forEach((u, i) => { loc[u] = i; });
  const rows = buildRows(st, eqIdx, loc);
  const winv = Float64Array.from(unk, (u) => winvGlobal[u]);
  const start = Float64Array.from(unk, (u) => getUnknown(st, W, u));
  const restore = () => unk.forEach((u, i) => setUnknown(st, W, u, start[i]));
  let main;
  if (!drag) main = gaussNewton(st, W, ctx, unk, rows, winv, maxIter);
  else {
    // Each attempt starts from the previous frame and takes at most maxIter iterations:
    // 1. hold the point exactly at the cursor (predictor, then Gauss-Newton with it held);
    // 2. the weighted step: the point at the cursor, made expensive to move;
    // 3. predictor, then the weighted step from where it lands.
    const held = Float64Array.from(winv);
    if (drag.ux >= 0) held[loc[drag.ux]] = 0;
    if (drag.uy >= 0) held[loc[drag.uy]] = 0;
    const toCursor = () => {
      if (drag.ux >= 0) setUnknown(st, W, drag.ux, getUnknown(st, W, drag.ux) + drag.dx);
      if (drag.uy >= 0) setUnknown(st, W, drag.uy, getUnknown(st, W, drag.uy) + drag.dy);
    };
    const attempts = [
      () => { predict(st, W, ctx, unk, rows, held, drag, loc); return held; },
      () => { toCursor(); return winv; },
      () => { predict(st, W, ctx, unk, rows, winv, drag, loc); return winv; },
    ];
    for (const attempt of attempts) {
      restore();
      const w = attempt();
      main = gaussNewton(st, W, ctx, unk, rows, w, maxIter);
      if (main.maxAll <= ctx.tol) break;
    }
  }
  const weighted = drag !== null || winv.some((w) => w !== 1);
  const F0 = weighted ? factorInOrder(rows, unk.length, new Float64Array(unk.length).fill(1)) : main.F;

  // Free unknowns: |P e_u| with P the projector onto the null space of the accepted rows.
  const accPos = new Int32Array(rows.length).fill(-1);
  F0.acc.forEach((i, p) => { accPos[i] = p; });
  const zOf = new Map();
  const colVec = new Map();
  if (ctx.free) rows.forEach((row, i) => {
    if (accPos[i] < 0) return;
    for (let t = 0; t < row.cols.length; t++) {
      const u = row.cols[t];
      if (!colVec.has(u)) colVec.set(u, new Float64Array(F0.acc.length));
      colVec.get(u)[accPos[i]] += row.vals[t];
    }
  });
  if (ctx.free) unk.forEach((u, i) => {
    const v = colVec.get(i);
    zOf.set(u, { comp: comp.id, z: v ? forward(F0, v) : new Float64Array(0) });
  });

  const redundant = [];
  const conflicts = [];
  const arcProblems = [];
  const residual = main.maxAll;
  let ok = main.maxAll <= ctx.tol;
  if (main.converged) {
    for (const d of F0.dependents) {
      const e = st.eqs[rows[d.row].ei];
      if (Math.abs(main.r[d.row]) <= ctx.tol) { if (e.cIndex >= 0) redundant.push(e.cIndex); continue; }
      ok = false;
      const b = blame(st, W, ctx, rows, F0, rows[d.row].ei, d.l, AGAINST_REL);
      if (e.cIndex >= 0) conflicts.push({ cIndex: e.cIndex, against: b.against, arcs: b.arcs });
      else arcProblems.push(e.refs[0]);
    }
  } else if (drag) {
    // A drag frame that cannot follow the cursor: the caller keeps the previous frame.
    ok = false;
  } else {
    ok = false;
    // Not converged: the first prefix of equations, in document order, that cannot be met.
    const reached = Float64Array.from(unk, (u) => getUnknown(st, W, u));
    let lo = 0; let hi = rows.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      restore();
      const res = gaussNewton(st, W, ctx, unk, rows.slice(0, mid), winv, MAX_ITER_SOLVE);
      if (res.maxAll <= ctx.tol) lo = mid; else hi = mid;
    }
    restore();
    const sub = rows.slice(0, hi);
    const last = gaussNewton(st, W, ctx, unk, sub, winv, MAX_ITER_SOLVE);
    const k = hi - 1;
    const dep = last.F.dependents.find((d) => d.row === k);
    let l;
    if (dep) l = dep.l;
    else {
      const p = last.F.acc.length - 1; // the culprit is the last accepted row
      l = last.F.L.slice(p * last.F.m, p * last.F.m + p);
    }
    const e = st.eqs[sub[k].ei];
    const b = blame(st, W, ctx, sub, last.F, sub[k].ei, l, 1e-3);
    if (e.cIndex >= 0) conflicts.push({ cIndex: e.cIndex, against: b.against, arcs: b.arcs });
    else arcProblems.push(e.refs[0]);
    // Leave W at the pose the main attempt reached, for the report's degeneracy check.
    unk.forEach((u, i) => setUnknown(st, W, u, reached[i]));
  }
  unk.forEach((u) => { loc[u] = -1; });
  return { ok, rank: F0.acc.length, iterations: main.iterations, residual, redundant, conflicts, arcProblems, zOf };
}

// ---- the whole sketch ------------------------------------------------------------------

export function run(st, opts = {}) {
  const W = { GX: st.GX.slice(), GY: st.GY.slice(), GR: st.GR.slice() };
  const nU = st.unkKind.length;
  const winv = new Float64Array(nU).fill(1);
  let drag = null;
  if (opts.drag) {
    const { g, x, y } = opts.drag;
    drag = { ux: st.ux[g], uy: st.uy[g], dx: x - W.GX[g], dy: y - W.GY[g] };
    winv[drag.ux] = 1 / DRAG_WEIGHT; winv[drag.uy] = 1 / DRAG_WEIGHT;
  }
  const values = [];
  for (const e of st.eqs) if (e.cIndex >= 0 && e.kind !== 'angle') values.push(e.value);
  const S = sketchScale(W.GX, W.GY, W.GR, values);
  const ctx = { S, tol: POS_REL * S, minLen: POS_REL * S, free: opts.free !== false, loc: new Int32Array(nU).fill(-1) };

  // Degenerate input is reported and left out, never divided by.
  const degenerate = [];
  const active = [];
  st.eqs.forEach((e, ei) => {
    const ent = degenerateOf(e, st, W, ctx.minLen);
    if (ent === null) active.push(ei); else degenerate.push({ cIndex: e.cIndex, entity: ent });
  });

  // Components over the unknowns.
  const parent = Int32Array.from({ length: nU }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const loose = [];
  for (const ei of active) {
    let first = -1;
    for (const u of st.eqs[ei].gcol) {
      if (u < 0) continue;
      if (first < 0) first = find(u);
      else { const r = find(u); if (r !== first) { const [a, b] = r < first ? [r, first] : [first, r]; parent[b] = a; first = a; } }
    }
    if (first < 0) loose.push(ei);
  }
  const compOf = new Map();
  const comps = [];
  for (const ei of active) {
    const u0 = st.eqs[ei].gcol.find((u) => u >= 0);
    if (u0 === undefined) continue;
    const r = find(u0);
    if (!compOf.has(r)) { compOf.set(r, comps.length); comps.push({ id: comps.length, unkSet: new Set(), eqIdx: [] }); }
    const c = comps[compOf.get(r)];
    c.eqIdx.push(ei);
    for (const u of st.eqs[ei].gcol) if (u >= 0) c.unkSet.add(u);
  }
  for (const c of comps) c.unk = [...c.unkSet].sort((a, b) => a - b);
  comps.sort((a, b) => a.unk[0] - b.unk[0]);
  // A dragged point that no equation touches simply goes to the cursor.
  if (drag && !comps.some((c) => c.unkSet.has(drag.ux) && c.unkSet.has(drag.uy))) {
    const g = opts.drag.g;
    const inX = comps.find((c) => c.unkSet.has(drag.ux));
    const inY = comps.find((c) => c.unkSet.has(drag.uy));
    if (!inX) W.GX[g] = opts.drag.x;
    if (!inY) W.GY[g] = opts.drag.y;
  }

  let ok = st.conflicts.length === 0;
  let rank = 0;
  let iterations = 0;
  let residual = 0;
  const redundant = [...st.redundant];
  const conflicts = st.conflicts.map((c) => ({ ...c, arcs: [] }));
  const zOf = new Map();
  const maxIter = opts.drag ? MAX_ITER_DRAG : MAX_ITER_SOLVE;
  for (const comp of comps) {
    let dragHere = null;
    if (drag && (comp.unkSet.has(drag.ux) || comp.unkSet.has(drag.uy))) {
      // x and y of the dragged point may sit in different components; each takes its own axis.
      dragHere = {
        ux: comp.unkSet.has(drag.ux) ? drag.ux : -1, uy: comp.unkSet.has(drag.uy) ? drag.uy : -1,
        dx: comp.unkSet.has(drag.ux) ? drag.dx : 0, dy: comp.unkSet.has(drag.uy) ? drag.dy : 0,
      };
    }
    const res = solveComponent(st, W, ctx, comp, winv, maxIter, dragHere);
    ok = ok && res.ok;
    rank += res.rank;
    iterations = Math.max(iterations, res.iterations);
    residual = Math.max(residual, res.residual);
    redundant.push(...res.redundant);
    conflicts.push(...res.conflicts);
    for (const a of res.arcProblems) degenerate.push({ cIndex: -1, entity: a });
    for (const [u, z] of res.zOf) zOf.set(u, z);
  }
  // Equations with no unknowns at all: everything they touch is fixed.
  for (const ei of loose) {
    const e = st.eqs[ei];
    const r = evalEq(e, st, W, ctx);
    residual = Math.max(residual, Math.abs(r));
    if (Math.abs(r) <= ctx.tol) { if (e.cIndex >= 0) redundant.push(e.cIndex); continue; }
    ok = false;
    const b = blame(st, W, ctx, [], { acc: [], L: new Float64Array(0), m: 0 }, ei, new Float64Array(0), AGAINST_REL);
    if (e.cIndex >= 0) conflicts.push({ cIndex: e.cIndex, against: b.against, arcs: b.arcs });
    else degenerate.push({ cIndex: -1, entity: e.refs[0] });
  }
  // A pose the solve reached can itself be degenerate (a line shrunk to nothing).
  for (const ei of active) {
    const ent = degenerateOf(st.eqs[ei], st, W, ctx.minLen);
    if (ent !== null) degenerate.push({ cIndex: st.eqs[ei].cIndex, entity: ent });
  }
  if (degenerate.length) ok = false;

  // Free points and radii.
  const pointDof = (g) => {
    const zx = zOf.get(st.ux[g]); const zy = zOf.get(st.uy[g]);
    const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
    const pxx = 1 - (zx ? dot(zx.z, zx.z) : 0);
    const pyy = 1 - (zy ? dot(zy.z, zy.z) : 0);
    const pxy = zx && zy && zx.comp === zy.comp ? -dot(zx.z, zy.z) : 0;
    const tr = pxx + pyy; const det = pxx * pyy - pxy * pxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    return (tr / 2 + disc > FREE_TOL ? 1 : 0) + (tr / 2 - disc > FREE_TOL ? 1 : 0);
  };
  const free = [];
  const dofOfGroup = new Map();
  if (ctx.free) st.pointIds.forEach((id, p) => {
    const g = st.grp[p];
    if (st.groups[g].fixed) return;
    if (!dofOfGroup.has(g)) dofOfGroup.set(g, pointDof(g));
    const d = dofOfGroup.get(g);
    if (d > 0) free.push({ point: id, dof: d });
  });
  if (ctx.free) st.circleIds.forEach((id, j) => {
    const u = st.ur[j];
    if (u < 0) return;
    const z = zOf.get(u);
    let s = 0;
    if (z) for (const v of z.z) s += v * v;
    if (1 - s > FREE_TOL) free.push({ entity: id, param: 'r' });
  });

  const idOf = (ci) => (ci >= 0 ? st.constraints[ci].id : null);
  const touch = (ci) => (ci >= 0 ? st.constraints[ci].refs : []);
  const uniq = (xs) => [...new Set(xs)];
  const dedupe = (list, key) => { const s = new Set(); return list.filter((x) => { const k = key(x); if (s.has(k)) return false; s.add(k); return true; }); };
  const report = {
    ok,
    dof: nU - rank,
    free,
    redundant: uniq(redundant).sort((a, b) => a - b).map(idOf),
    conflicts: dedupe(conflicts, (c) => c.cIndex).sort((a, b) => a.cIndex - b.cIndex).map((c) => ({
      constraint: idOf(c.cIndex),
      against: c.against.map(idOf),
      entities: uniq([...touch(c.cIndex), ...c.against.flatMap(touch), ...c.arcs]),
    })),
    degenerate: dedupe(degenerate, (d) => `${d.cIndex}|${d.entity}`)
      .sort((a, b) => a.cIndex - b.cIndex)
      .map((d) => ({ constraint: idOf(d.cIndex), entity: d.entity })),
    iterations,
    residual,
  };
  return { report, W };
}

// ---- the public solver -----------------------------------------------------------------

export function createSolver(sketch) {
  const st = compile(sketch);
  let dragGroup = -1;
  const byId = new Map(st.constraints.map((c, i) => [c.id, i]));
  const commit = (W) => { st.GX = W.GX; st.GY = W.GY; st.GR = W.GR; };

  const solver = {
    solve({ free = true } = {}) {
      const { report, W } = run(st, { free });
      if (report.ok) commit(W);
      return report;
    },
    analyse() {
      return run(st).report;
    },
    setValue(id, value) {
      if (!byId.has(id)) throw new Error(`no constraint ${id}`);
      const c = st.constraints[byId.get(id)];
      if (!['distance', 'angle', 'radius'].includes(c.type)) throw new Error(`${id}: a ${c.type} constraint has no value`);
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${id}: value must be a finite number`);
      if (c.type !== 'angle' && value < 0) throw new Error(`${id}: value must be 0 or more`);
      const e = st.eqs.find((q) => q.cIndex === byId.get(id));
      e.value = value;
      if (c.type === 'angle') e.cs = cosSin(value);
      st.values.set(id, value);
    },
    dragStart(id) {
      if (!st.pIndex.has(id)) throw new Error(`${id}: only a point can be dragged`);
      const g = st.grp[st.pIndex.get(id)];
      if (st.groups[g].fixed) {
        const e = new Error(`${id}: a fixed point cannot be dragged`);
        e.code = 'fixed';
        throw e;
      }
      dragGroup = g;
    },
    drag(xy) {
      if (dragGroup < 0) throw new Error('drag() before dragStart()');
      if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) throw new Error('drag() needs [x, y]');
      const { report, W } = run(st, { drag: { g: dragGroup, x: xy[0], y: xy[1] } });
      if (report.ok) commit(W);
      return report;
    },
    dragEnd() {
      dragGroup = -1;
    },
    positions() {
      const points = {};
      st.pointIds.forEach((id, p) => { const g = st.grp[p]; points[id] = [st.GX[g], st.GY[g]]; });
      const radii = {};
      for (const id of st.entIds) {
        const e = st.entities[id];
        if (e.type === 'circle') radii[id] = st.GR[st.cIndex.get(id)];
        else if (e.type === 'arc') {
          const c = points[e.c]; const p = points[e.p1];
          radii[id] = Math.hypot(p[0] - c[0], p[1] - c[1]);
        }
      }
      return { points, radii };
    },
    apply(sketchIn) {
      const out = structuredClone(sketchIn);
      const { points, radii } = solver.positions();
      for (const [id, [x, y]] of Object.entries(points)) {
        if (out.points && out.points[id]) { out.points[id].x = x; out.points[id].y = y; }
      }
      for (const id of st.circleIds) {
        if (out.entities && out.entities[id] && out.entities[id].type === 'circle') out.entities[id].r = radii[id];
      }
      for (const c of out.constraints || []) {
        if (st.signs.has(c.id)) c.sign = st.signs.get(c.id);
        if (st.values.has(c.id)) c.value = st.values.get(c.id);
      }
      return out;
    },
  };
  return solver;
}
