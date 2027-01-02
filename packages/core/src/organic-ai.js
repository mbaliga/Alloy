// The AI side of the organic toolkit: the recipe library, the typed ops (design_organic, set_section, set_path_point,
// set_blend_primitive, set_warp), the guidance text for the model and the no-model phrase reader. Nothing here makes geometry:
// every recipe expands into skin / ribbon / blend / warp features and the kernel builds those.
import { mulberry32, LIMITS } from './organic.js';
import { ORGANIC_TYPES, checkRing, checkPrim, defaultRings, WARP_MODES } from './organic-types.js';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ring = (t, rx, ry, exp = 2, o = {}) => ({ t, rx: r1(rx), ry: r1(ry), exp, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0, ...o });

/** The library. size is [x, y, z] in mm; every recipe lists the arguments it reads and its defaults. */
export const RECIPES = {
  twisting_tower: { label: 'Twisting tower', kind: 'tower', size: [46, 46, 160], floors: 10, twist: 120, taper: 0.5, undulation: 0.3, openness: 0.5, desc: 'Hollow tower. A rounded-square foot turns as it narrows to an ellipse. Floor plates inside.' },
  spiral_tower: { label: 'Spiral tower', kind: 'tower', size: [44, 44, 170], floors: 12, twist: 180, taper: 0.62, undulation: 0.7, openness: 0.4, desc: 'Ribbed tower. Five ribs spiral up an elliptical body.' },
  cantilever_tower: { label: 'Cantilever tower', kind: 'tower', size: [40, 34, 150], floors: 9, twist: 25, taper: 1.15, undulation: 0.2, openness: 0.5, desc: 'Slim foot, leaning out to a heavy cantilevered top.' },
  lobed_vessel: { label: 'Lobed vessel', kind: 'vessel', size: [72, 72, 110], floors: 0, twist: 35, taper: 0.8, undulation: 0.6, openness: 1, desc: 'Vase with a swelling belly, narrow neck and soft lobes.' },
  wave_canopy: { label: 'Wave canopy', kind: 'canopy', size: [170, 90, 38], floors: 0, twist: 28, taper: 1, undulation: 0.6, openness: 0.5, desc: 'Wide thin canopy rising and falling along a snaking path.' },
  ribbon_bridge: { label: 'Ribbon bridge', kind: 'bridge', size: [220, 22, 34], floors: 0, twist: 14, taper: 1, undulation: 0.4, openness: 0.5, desc: 'Deck arching over a span in one sweeping curve.' },
  wave_wall: { label: 'Wave wall', kind: 'wave_wall', size: [180, 40, 60], floors: 0, twist: 0, taper: 1, undulation: 0.7, openness: 0.5, desc: 'Thin standing wall on an S-curve, its height rising and falling.' },
  fluid_pavilion: { label: 'Fluid pavilion', kind: 'pavilion', size: [150, 90, 56], floors: 0, twist: 0, taper: 1, undulation: 0.5, openness: 0.6, desc: 'Fused spheres and capsules in one mass, with arched openings.' },
};
export const RECIPE_IDS = Object.keys(RECIPES);
export const KINDS = ['tower', 'canopy', 'pavilion', 'wave_wall', 'bridge', 'vessel'];
const KIND_DEFAULT = { tower: 'twisting_tower', canopy: 'wave_canopy', pavilion: 'fluid_pavilion', wave_wall: 'wave_wall', bridge: 'ribbon_bridge', vessel: 'lobed_vessel' };

// ───────────────────────── recipe expansion ─────────────────────────

function wallFor(w, d, openness) { return r1(Math.max(1.6, Math.min(w, d) * 0.05 * (1 - 0.4 * openness))); }
const num2 = (v) => String(r2(v));

function expandSkin(id, a, rnd) {
  const [w, d, h] = a.size, u = a.undulation, o = a.openness;
  const wall = wallFor(w, d, o);
  const j = () => (rnd() - 0.5) * 0.12 * (0.3 + u);
  let rings, extra = {};
  const tw = `${num2(a.twist)}*t`, tp = `1+(${num2(a.taper)}-1)*t`;
  if (id === 'spiral_tower') {
    rings = [ring(0, w / 2, d / 2 * 0.9, 2.6), ring(0.35, w / 2 * (1 + j()), d / 2 * 0.85, 2.2), ring(0.7, w / 2 * 0.9, d / 2 * 0.8, 2), ring(1, w / 2 * 0.62, d / 2 * 0.55, 2)];
    extra = { lobes: 5, lobeAmp: `${num2(0.05 + 0.1 * u)}*sin(180*t)^0.7`, lobePhase: `${num2(a.twist * 0.6)}*t`, bulge: `${num2(0.04 + 0.05 * u)}*sin(360*t)` };
  } else if (id === 'cantilever_tower') {
    rings = [ring(0, w / 2 * 0.62, d / 2 * 0.7, 3.2), ring(0.4, w / 2 * 0.78, d / 2 * 0.8, 3), ring(0.75, w / 2 * 1.0, d / 2 * 1.05, 3), ring(1, w / 2 * 1.12, d / 2 * 1.1, 2.6)];
    extra = { leanX: `${num2(w * 0.55)}*t^2.2`, leanY: `${num2(d * 0.1 * (rnd() - 0.5))}*t`, bulge: `${num2(0.05 + 0.05 * u)}*sin(180*t)`, lobes: 0 };
  } else {
    const P = { poly: 1, sides: 4, round: 0.7 };
    rings = [ring(0, w / 2 * 1.08, d / 2 * 1.08, 2, P), ring(0.3, w / 2 * (1 + j()), d / 2 * (0.98 + j()), 2, { ...P, poly: 0.85 }), ring(0.65, w / 2 * (0.92 + j()), d / 2 * (0.9 + j()), 2, { ...P, poly: 0.45 }), ring(1, w / 2 * 0.8, d / 2 * 0.72, 2)];
    extra = { lobes: Math.round(3 + 4 * u), lobeAmp: `${num2(0.015 + 0.05 * u)}*sin(180*t)`, lobePhase: `${num2(a.twist * 0.8)}*t`, bulge: `${num2(0.025 + 0.05 * u)}*sin(${360 * 3}*t)` };
  }
  return [{ type: 'skin', name: RECIPES[id].label, height: h, twist: tw, taper: tp, leanX: '0', leanY: '0', wall, open: o >= 0.5 ? 'top' : 'none', floors: a.floors, floorT: 1.6, sections: { rings }, ...extra }];
}

function expandVessel(id, a, rnd) {
  const [w, d, h] = a.size, u = a.undulation, wall = Math.max(2, wallFor(w, d, 0.2));
  const rings = [ring(0, w * 0.26, d * 0.26, 2), ring(0.22, w * 0.46, d * 0.46, 2), ring(0.5, w * 0.5, d * 0.5, 2), ring(0.78, w * 0.3, d * 0.3, 2), ring(0.9, w * 0.2, d * 0.2, 2), ring(1, w * 0.33, d * 0.33, 2)];
  return [{ type: 'skin', name: RECIPES[id].label, height: h, twist: `${num2(a.twist)}*t`, taper: `1+(${num2(a.taper)}-1)*t`, bulge: '0', leanX: '0', leanY: '0', lobes: Math.round(6 + 4 * rnd()), lobeAmp: `${num2(0.03 + 0.08 * u)}*sin(180*t)^0.6`, lobePhase: `${num2(a.twist)}*t`, wall, open: 'top', floors: 0, floorT: 1.6, sections: { rings } }];
}

function expandRibbon(id, a, rnd) {
  const [L, W, H] = a.size, u = a.undulation, o = a.openness;
  const ph = r1(rnd() * 360);
  let pts, extra;
  if (id === 'wave_canopy') {
    const n = 7, amp = W * 0.1 * (0.4 + u);
    pts = Array.from({ length: n }, (_, i) => { const s = i / (n - 1); return [r1(-L / 2 + L * s), r1(amp * Math.sin(2 * Math.PI * s * 0.9 + ph * Math.PI / 180)), r1(H * (0.55 + 0.4 * u * Math.sin(2 * Math.PI * (s * 1.3)) ) + 6)]; });
    extra = { width: `${num2(W * 0.62)}+${num2(W * 0.28 * u)}*sin(${r1(360 * 1.5)}*s+${ph})`, height: num2(2.4 + 2 * (1 - o)), twist: `${num2(a.twist * (0.4 + u))}*sin(${r1(360 * 1.3)}*s+${ph})`, offset: '0', exp: 3.2 };
  } else if (id === 'ribbon_bridge') {
    const n = 7;
    pts = Array.from({ length: n }, (_, i) => { const s = i / (n - 1); return [r1(-L / 2 + L * s), r1(W * 0.5 * u * Math.sin(2 * Math.PI * s) * (rnd() * 0.4 + 0.8)), r1(4 + (H - 4) * Math.sin(Math.PI * s)) ]; });
    extra = { width: `${num2(W)}*(${num2(0.78 + 0.1 * (1 - u))}+${num2(0.22 - 0.1 * (1 - u))}*cos(180*(s-0.5))^2)`, height: num2(3.4 + 2 * (1 - o)), twist: `${num2(a.twist)}*sin(360*s)`, offset: '0', exp: 4 };
  } else { // wave_wall: the profile is tall and thin; the path runs at half height
    const n = 8, amp = H * 0.55 * (0.4 + u);
    pts = Array.from({ length: n }, (_, i) => { const s = i / (n - 1); return [r1(-L / 2 + L * s), r1(amp * Math.sin(2 * Math.PI * s * 1.2 + ph * Math.PI / 180)), r1(H / 2)]; });
    extra = { width: num2(Math.max(2.4, W * 0.1)), height: `${num2(H)}*(${num2(1 - 0.35 * u)}+${num2(0.35 * u)}*sin(${r1(360 * 1.7)}*s+${ph}))`, twist: '0', offset: '0', exp: 4 };
  }
  return [{ type: 'ribbon', name: RECIPES[id].label, spline: 'catmull', path: { pts }, ...extra }];
}

function expandPavilion(id, a, rnd) {
  const [L, W, H] = a.size, u = a.undulation, o = a.openness;
  const n = 4 + Math.round(2 * u), list = [];
  const R0 = H * 0.5;
  let prev = null;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1), x = -L * 0.4 + L * 0.8 * s, y = W * 0.22 * Math.sin(s * Math.PI * 1.6 + rnd());
    const r = R0 * (0.7 + 0.5 * Math.sin(Math.PI * (0.15 + 0.7 * s)) + 0.25 * (rnd() - 0.5));
    const sp = { t: 'sphere', mode: 'add', c: [r1(x), r1(y), r1(r * 0.8)], r: r1(r) };
    list.push(sp);
    if (prev) list.push({ t: 'capsule', mode: 'add', a: prev.c.slice(), b: sp.c.slice(), r: r1(Math.min(prev.r, sp.r) * 0.7) });
    prev = sp;
  }
  list.push({ t: 'capsule', mode: 'add', a: [r1(-L * 0.42), 0, r1(H * 0.12)], b: [r1(L * 0.42), 0, r1(H * 0.12)], r: r1(H * 0.2) });
  const k = 1 + Math.round(2 * o);
  for (let i = 0; i < k; i++) {
    const s = (i + 1) / (k + 1), x = -L * 0.4 + L * 0.8 * s;
    list.push({ t: 'capsule', mode: 'sub', a: [r1(x), r1(-W), r1(R0 * 0.18)], b: [r1(x), r1(W), r1(R0 * 0.18)], r: r1(R0 * (0.5 + 0.15 * rnd())) });
  }
  const sm = H * 0.28, zmin = Math.min(...list.filter((p) => p.mode === 'add').map((p) => (p.t === 'sphere' ? p.c[2] - p.r : p.t === 'capsule' ? Math.min(p.a[2], p.b[2]) - p.r : p.c[2] - p.size[2] / 2)));
  const lift = r1(-zmin + sm * 0.06); // sit the mass on the bed (the smooth union fills a little below the primitives)
  for (const p of list) { if (p.c) p.c[2] = r1(p.c[2] + lift); if (p.a) { p.a[2] = r1(p.a[2] + lift); p.b[2] = r1(p.b[2] + lift); } }
  return [{ type: 'blend', name: RECIPES[id].label, smooth: r1(sm), res: 0, prims: { list } }];
}

/** Normalise the arguments of design_organic against the recipe defaults, clamped to safe ranges. Returns { args, assumed[] }. */
function normArgs(op) {
  let id = op.recipe;
  if (id !== undefined && !RECIPES[id]) throw new Error(`unknown recipe "${id}" (recipes: ${RECIPE_IDS.join(', ')})`);
  if (op.kind !== undefined && !KINDS.includes(op.kind)) throw new Error(`kind must be one of ${KINDS.join(', ')}`);
  if (!id) id = KIND_DEFAULT[op.kind || 'tower'];
  else if (op.kind && RECIPES[id].kind !== op.kind) throw new Error(`recipe "${id}" makes a ${RECIPES[id].kind}, not a ${op.kind}`);
  const R = RECIPES[id], assumed = [];
  const numArg = (k, lo, hi, def) => {
    if (op[k] === undefined || op[k] === null) return def;
    const v = Number(op[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) throw new Error(`${k} must be a number from ${lo} to ${hi}`);
    return v;
  };
  let size = R.size.slice();
  if (op.size !== undefined && op.size !== null) {
    if (typeof op.size === 'number') { const f = op.size / R.size[2]; if (!(op.size >= 5 && op.size <= LIMITS.height)) throw new Error(`size must be 5 to ${LIMITS.height} mm`); size = R.size.map((v) => v * f); }
    else if (Array.isArray(op.size) && op.size.length === 3 && op.size.every((v) => Number.isFinite(v) && v >= 5 && v <= LIMITS.height)) size = op.size.slice();
    else throw new Error(`size must be one number or [x, y, z], each 5 to ${LIMITS.height} mm`);
    if (typeof op.size === 'number' && R.kind !== 'tower' && R.kind !== 'vessel' && R.kind !== 'pavilion') { const f = op.size / R.size[0]; size = R.size.map((v) => v * f); }
  } else assumed.push(`size ${R.size.map(r1).join('×')} mm`);
  const args = {
    id, size, floors: Math.round(numArg('floors', 0, LIMITS.floors, R.floors)), twist: numArg('twist', -720, 720, R.twist), taper: numArg('taper', 0.1, 3, R.taper),
    undulation: numArg('undulation', 0, 1, R.undulation), openness: numArg('openness', 0, 1, R.openness), seed: Math.round(numArg('seed', 0, 1e6, 1)), ripple: numArg('ripple', 0, 20, 0),
  };
  if (op.size !== undefined && args.floors * 0 !== 0) throw new Error('bad floors');
  return { args, assumed };
}

/** Expand a design_organic op into feature specs (deterministic: the same op always gives the same features). */
export function expandRecipe(op) {
  const { args: a, assumed } = normArgs(op);
  const rnd = mulberry32(a.seed * 7919 + 13);
  const R = RECIPES[a.id];
  const feats = R.kind === 'tower' ? expandSkin(a.id, a, rnd) : R.kind === 'vessel' ? expandVessel(a.id, a, rnd)
    : R.kind === 'pavilion' ? expandPavilion(a.id, a, rnd) : expandRibbon(a.id, a, rnd);
  if (a.ripple > 0 && (R.kind === 'tower' || R.kind === 'vessel')) feats.push({ type: 'warp', name: 'Ripple', mode: 'wave', axis: 'z', amount: r1(a.ripple), wavelength: r1(a.size[2] / 9), lobes: 0, refine: 2 });
  return { feats, assumed, args: a };
}

// ───────────────────────── ops ─────────────────────────

const orgFeatures = (P) => P.features.filter((f) => ORGANIC_TYPES[f.type]);
function pickFeature(P, ref, types, H, verb) {
  let f;
  if (ref !== undefined && ref !== null) f = H.findFeature(P, ref);
  else f = [...P.features].reverse().find((x) => types.includes(x.type) && !x.suppressed);
  if (!f) throw new Error(ref ? `no feature "${ref}"` : `there is no ${types.join(' or ')} feature to ${verb}: add one first`);
  if (!types.includes(f.type)) throw new Error(`"${f.name}" is a ${f.type}; this op needs a ${types.join(' or ')}`);
  if (H.featureLocked(P, f)) throw new Error(`"${f.name}" is locked by the user (${f.locked ? 'feature' : 'body ' + f.body} lock): cannot ${verb} it. Tell the user it needs unlocking.`);
  return f;
}
function uniqueBody(P, base) {
  const used = new Set([...Object.keys(P.bodies || {}), ...P.features.map((f) => f.body)]);
  if (!used.has(base)) return base;
  for (let i = 2; i < 999; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
  return base + ' x';
}
const BASE_KEYS = ['name', 'body', 'op', 'pos', 'rot'];

/** Apply one organic op to the (cloned) project P. Returns log lines. H = helpers from model.js. */
export function organicOp(P, op, H) {
  const log = [];
  const commit = (f, spec) => { Object.assign(f, H.normalizeFeatureFields({ ...f, ...spec, type: f.type })); };
  switch (op.op) {
    case 'design_organic': {
      const { feats, assumed, args } = expandRecipe(op);
      const body = typeof op.body === 'string' && op.body ? op.body : uniqueBody(P, RECIPES[args.id].kind === 'pavilion' ? 'Pavilion' : RECIPES[args.id].label.split(' ').pop().replace(/^./, (c) => c.toUpperCase()));
      H.guardBody(P, body, 'add');
      const pos = Array.isArray(op.pos) && op.pos.length === 3 ? op.pos : [0, 0, 0];
      const made = [];
      for (const spec of feats) {
        const f = H.defaultFeature(spec.type);
        const fields = H.normalizeFeatureFields({ ...spec, body, ...(spec.type === 'warp' ? {} : { pos, rot: [0, 0, 0] }), type: spec.type });
        Object.assign(f, fields);
        if (typeof op.name === 'string' && op.name && spec.type !== 'warp') f.name = op.name;
        P.features.push(f); made.push(f);
        log.push(`+ ${f.type} "${f.name}"`);
      }
      log.push(`~ ${RECIPES[args.id].label}: ${args.size.map(r1).join('×')} mm, twist ${args.twist}°, taper ${args.taper}, undulation ${args.undulation}, openness ${args.openness}, seed ${args.seed}`);
      if (assumed.length) log.push(`(assumed ${assumed.join(', ')}: say a size to change it)`);
      return log;
    }
    case 'set_section': {
      const f = pickFeature(P, op.feature, ['skin'], H, 'edit');
      const rings = f.sections.rings.map((r) => ({ ...r }));
      const action = op.action || 'set';
      if (!['set', 'insert', 'remove'].includes(action)) throw new Error('action must be set, insert or remove');
      const i = Number(op.index);
      if (!Number.isInteger(i) || i < 0 || i >= rings.length) throw new Error(`index must be a ring number from 0 to ${rings.length - 1}`);
      if (action === 'remove') { if (rings.length <= 2) throw new Error('a skin needs at least 2 rings'); if (i === 0 || i === rings.length - 1) throw new Error('the first and last ring set the ends and cannot be removed'); rings.splice(i, 1); log.push(`− ring ${i} of "${f.name}"`); }
      else if (action === 'insert') {
        if (rings.length >= LIMITS.rings) throw new Error(`at most ${LIMITS.rings} rings`);
        if (i >= rings.length - 1) throw new Error('insert goes after ring index; the last ring has nothing after it');
        const a = rings[i], b = rings[i + 1], t = op.set && op.set.t !== undefined ? op.set.t : (a.t + b.t) / 2;
        const avg = (k) => (typeof a[k] === 'number' && typeof b[k] === 'number' ? r2((a[k] + b[k]) / 2) : a[k]);
        const nr = { ...a, ...Object.fromEntries(['rx', 'ry', 'exp', 'poly', 'round', 'cx', 'cy', 'scale', 'rot', 'amp', 'ph'].map((k) => [k, avg(k)])), ...(op.set || {}), t };
        rings.splice(i + 1, 0, nr); log.push(`+ ring after ${i} of "${f.name}"`);
      } else {
        if (!op.set || typeof op.set !== 'object') throw new Error('set_section needs set: {rx, ry, ...}');
        if ('t' in op.set && (i === 0 || i === rings.length - 1)) throw new Error('the first and last ring stay at t = 0 and t = 1');
        rings[i] = { ...rings[i], ...op.set }; log.push(`~ ring ${i} of "${f.name}": ${Object.keys(op.set).join(', ')}`);
      }
      rings.forEach((r, k) => checkRing(r, k));
      commit(f, { sections: { rings } });
      return log;
    }
    case 'set_path_point': {
      const f = pickFeature(P, op.feature, ['ribbon'], H, 'edit');
      const pts = f.path.pts.map((p) => p.slice());
      const action = op.action || 'set', i = Number(op.index);
      if (!['set', 'insert', 'remove'].includes(action)) throw new Error('action must be set, insert or remove');
      if (!Number.isInteger(i) || i < 0 || i >= pts.length) throw new Error(`index must be a point number from 0 to ${pts.length - 1}`);
      if (action === 'remove') { if (pts.length <= 2) throw new Error('a path needs at least 2 points'); pts.splice(i, 1); log.push(`− point ${i} of "${f.name}"`); }
      else {
        const pt = op.point;
        if (action === 'insert') {
          if (pts.length >= LIMITS.pathPts) throw new Error(`at most ${LIMITS.pathPts} path points`);
          if (i >= pts.length - 1) throw new Error('insert goes after point index; the last point has nothing after it');
          const mid = pts[i].map((v, k) => (typeof v === 'number' && typeof pts[i + 1][k] === 'number' ? r1((v + pts[i + 1][k]) / 2) : v));
          pts.splice(i + 1, 0, Array.isArray(pt) ? pt : mid); log.push(`+ point after ${i} of "${f.name}"`);
        } else {
          if (!Array.isArray(pt) || pt.length !== 3) throw new Error('set_path_point needs point: [x, y, z]');
          pts[i] = pt; log.push(`~ point ${i} of "${f.name}"`);
        }
      }
      commit(f, { path: { pts } });
      return log;
    }
    case 'set_blend_primitive': {
      const f = pickFeature(P, op.feature, ['blend'], H, 'edit');
      const list = f.prims.list.map((p) => ({ ...p }));
      const action = op.action || 'set', i = Number(op.index);
      if (!['set', 'insert', 'remove'].includes(action)) throw new Error('action must be set, insert (a new primitive at the end) or remove');
      if (action === 'insert') {
        if (list.length >= LIMITS.prims) throw new Error(`at most ${LIMITS.prims} primitives`);
        list.push(checkPrim(op.primitive, list.length)); log.push(`+ primitive ${list.length - 1} of "${f.name}"`);
      } else {
        if (!Number.isInteger(i) || i < 0 || i >= list.length) throw new Error(`index must be a primitive number from 0 to ${list.length - 1}`);
        if (action === 'remove') { if (list.length <= 1) throw new Error('a blend needs at least one primitive'); list.splice(i, 1); log.push(`− primitive ${i} of "${f.name}"`); }
        else { if (!op.primitive || typeof op.primitive !== 'object') throw new Error('set_blend_primitive needs primitive: {...}'); list[i] = checkPrim({ ...list[i], ...op.primitive }, i); log.push(`~ primitive ${i} of "${f.name}"`); }
      }
      commit(f, { prims: { list } });
      if (op.smooth !== undefined) commit(f, { smooth: op.smooth });
      return log;
    }
    case 'set_warp': {
      const KEYS = ['mode', 'axis', 'amount', 'wavelength', 'lobes', 'phase', 'scale', 'seed', 'bendAxis', 'refine'];
      const spec = Object.fromEntries(KEYS.filter((k) => op[k] !== undefined).map((k) => [k, op[k]]));
      if (spec.mode !== undefined && !WARP_MODES.includes(spec.mode)) throw new Error(`mode must be one of ${WARP_MODES.join(', ')}`);
      const bounds = { amount: [-500, 500], wavelength: [1, 2000], lobes: [0, 40], scale: [1, 1000], seed: [0, 1e6], refine: [0.3, 50], phase: [-3600, 3600] };
      for (const [k, [lo, hi]] of Object.entries(bounds)) if (k in spec && !(typeof spec[k] === 'number' ? spec[k] >= lo && spec[k] <= hi : true)) throw new Error(`${k} must be from ${lo} to ${hi}`);
      if (op.feature !== undefined && op.feature !== null) {
        if (op.remove) { const f = pickFeature(P, op.feature, ['warp'], H, 'remove'); P.features.splice(P.features.indexOf(f), 1); log.push(`− warp "${f.name}"`); return log; }
        const f = pickFeature(P, op.feature, ['warp'], H, 'edit');
        if (op.body) { H.guardBody(P, String(op.body), 'add'); spec.body = String(op.body); }
        commit(f, spec); log.push(`~ warp "${f.name}": ${Object.keys(spec).join(', ')}`);
        return log;
      }
      const body = typeof op.body === 'string' && op.body ? op.body : null;
      if (!body) throw new Error('set_warp needs body (the body to deform) or feature (an existing warp)');
      if (body !== '*' && !P.features.some((x) => x.body === body && x.op !== 'ref')) throw new Error(`no body "${body}" to warp`);
      H.guardBody(P, body, 'add');
      const f = H.defaultFeature('warp'); Object.assign(f, H.normalizeFeatureFields({ ...spec, body, type: 'warp' }));
      if (!spec.mode) f.name = 'Warp'; else f.name = 'Warp ' + spec.mode;
      P.features.push(f); log.push(`+ warp "${f.name}" on ${body}`);
      return log;
    }
  }
  throw new Error(`unknown organic op "${op.op}"`);
}
export const ORGANIC_OP_NAMES = ['design_organic', 'set_section', 'set_path_point', 'set_blend_primitive', 'set_warp'];
export const ORGANIC_OPS = ORGANIC_OP_NAMES;

// ───────────────────────── guidance for the model ─────────────────────────

/** Added to the AI system prompt (src/ai.js). Plain text; the op schema itself is in docs/EXTENSION_API.md (generated). */
export function organicPrompt() {
  const rec = RECIPE_IDS.map((id) => ` - ${id} (${RECIPES[id].kind}): ${RECIPES[id].desc} Default size ${RECIPES[id].size.join('×')} mm.`).join('\n');
  return /* copy-audit:keep model prompt */ `ORGANIC FORMS (flowing, curved architecture such as Zaha Hadid's): never write a mesh. Compose these typed building blocks; every change is an op, validated, built by the kernel and undoable.
 - skin: a stack of closed rings (sections.rings: t from 0 to 1, rx, ry, exp = 2 ellipse to 4 soft square, poly/sides/round = rounded polygon, cx, cy, scale, rot, and k/amp/ph = a rib) blended smoothly along height, plus twist, taper, bulge, leanX, leanY, lobes, lobeAmp, lobePhase as expressions of t (0 foot, 1 top). wall > 0 makes it hollow, floors adds plates.
 - ribbon: a profile swept along a spline (path.pts: 2 to ${LIMITS.pathPts} points, catmull or bspline) with width, height, twist, offset as expressions of s (0 start, 1 end). Canopies, bridges, bands, walls.
 - blend: spheres, capsules and rounded boxes fused with a smooth union (smooth = radius in mm); mode "sub" carves arches and openings.
 - warp: deform a body: twist, taper, bend, wave (sine ripple) or noise (seeded). It refuses a deformation that folds the body over.
Ops:
 {"op":"design_organic","recipe":"twisting_tower","size":[46,46,160],"floors":10,"twist":90,"taper":0.5,"undulation":0.3,"openness":0.5,"seed":1,"ripple":0}   (PREFERRED start: expands a recipe into features. kind is tower|canopy|pavilion|wave_wall|bridge|vessel; give recipe or kind. size is [x,y,z] mm or one number. twist is degrees, taper the size at the top as a factor, undulation and openness 0 to 1, ripple a wave warp depth in mm. Same arguments and seed always give the same form)
 {"op":"set_section","feature":"<id or name>","index":2,"set":{"rx":18,"ry":14,"rot":20}}   (edit one ring; action insert adds one after index, remove deletes one; at most ${LIMITS.rings} rings)
 {"op":"set_path_point","feature":"<id or name>","index":3,"point":[40,-12,30]}   (move one path point; action insert or remove; ${LIMITS.pathPts} points at most)
 {"op":"set_blend_primitive","feature":"<id or name>","index":1,"primitive":{"r":14}}   (edit one primitive; action insert with a full primitive adds one; remove deletes; at most ${LIMITS.prims})
 {"op":"set_warp","body":"Tower","mode":"wave","amount":2,"wavelength":18}   (adds a warp to a body; with feature it edits one; remove:true deletes it)
Recipes you can pick from:
${rec}
HOW TO DESIGN: start from the nearest recipe, then adjust with update_feature (twist, taper, lobeAmp, leanX), set_section, set_path_point. For a Hadid-like language use continuous curvature and no sharp corners (exp of 2 to 4, rounded polygons with round 0.5 or more), sweeping curves, rhythmic variation (sin of t or s with a period that does not divide the height evenly), cantilevers (leanX with t^2) and a twist that increases with height. Vary a few parameters with a seed instead of changing everything. Keep rings changing gently from one to the next: a ring that differs sharply from its neighbours makes a wobble, and large twists need more rings of similar shape. Size must be explicit: if the person gave no dimension, assume one, say it is assumed in the explanation, and keep it a parameter.
BUILDABLE: for a printed model keep wall at 1.6 mm or more (hollow skins), keep the foot flat on z = 0, and know that surfaces leaning out more than about 45 degrees from vertical need support (Forge reports an overhang estimate, labelled an estimate, in the checks). Organic forms build on the mesh kernel only: on the B-rep kernel they report that and ask to switch.`;
}

// ───────────────────────── the no-model phrase reader ─────────────────────────

/** Phrases the rules understand (shown in the docs and the help text). */
export const ORGANIC_PHRASES = [
  'design a twisting tower 120 mm tall', 'make a spiral tower', 'add a cantilever tower', 'make a wave canopy', 'add a fluid pavilion',
  'build a ribbon bridge 200 mm long', 'make a wave wall', 'make a lobed vase', 'design an organic building like Zaha Hadid',
  'with 8 floors', 'twisted 120 degrees', 'twist it 40 degrees more', 'twist it 90 degrees', 'make it more undulating', 'make it less wavy', 'taper it more', 'make it taller', 'make it shorter',
];
const NOUN = /\b(tower|skyscraper|spire|canopy|pavilion|bridge|wave wall|undulating wall|flowing wall|curved wall|vessel|vase)s?\b/;
const BUILD = /\b(design|make|build|create|add|generate|give me|draw|sketch|model)\b/;
const SWEEP = /\b(organic|hadid|zaha|flowing|fluid|parametric)\b/;

function mmOf(v, unit) { return unit === 'm' ? v * 1000 : unit === 'cm' ? v * 10 : v; }

/** organicPlan(text, project) -> { ops, run: null, say, understood } or null when the words are not about organic forms. */
export function organicPlan(text, project) {
  const t = String(text || '').toLowerCase();
  const hasOrg = !!project && (project.features || []).some((f) => ORGANIC_TYPES[f.type] && !f.suppressed);
  const noun = t.match(NOUN);
  const wantsNew = BUILD.test(t) && (noun || SWEEP.test(t)) && !/\b(enclosure|case|housing|pcb|board)\b/.test(t);
  const tail = ' (Read by rules: no AI model was used.)';
  if (wantsNew) {
    let id;
    const n = noun ? noun[1] : '';
    if (/\bwave wall|undulating wall|flowing wall|curved wall\b/.test(t)) id = 'wave_wall';
    else if (/vessel|vase/.test(n)) id = 'lobed_vessel';
    else if (/canopy/.test(n)) id = 'wave_canopy';
    else if (/bridge/.test(n)) id = 'ribbon_bridge';
    else if (/pavilion/.test(n) || !n) id = 'fluid_pavilion';
    else if (/\b(spiral|ribbed|helical|helix)\b/.test(t)) id = 'spiral_tower';
    else if (/\b(cantilever\w*|leaning|overhanging)\b/.test(t)) id = 'cantilever_tower';
    else id = 'twisting_tower';
    const op = { op: 'design_organic', recipe: id }, said = [];
    const dim = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm|m)\b(?:\s*(tall|high|long|wide|span|height|length))?/g)].find((m) => m[3]) || null;
    if (dim) {
      const v = mmOf(parseFloat(dim[1]), dim[2]), R = RECIPES[id];
      if (v >= 5 && v <= LIMITS.height) {
        const horizontal = /long|wide|span|length/.test(dim[3]);
        const s = R.size.slice();
        if (horizontal) { const f = v / s[0]; op.size = s.map((x) => r1(x * f)); } else { const f = v / s[2]; op.size = s.map((x) => r1(x * f)); }
        said.push(`${v} mm ${horizontal ? 'long' : 'tall'}`);
      }
    }
    const fl = t.match(/(\d+)\s*(?:floors?|storeys?|stories|levels?)/); if (fl) { op.floors = clamp(parseInt(fl[1], 10), 0, LIMITS.floors); said.push(`${op.floors} floors`); }
    const tw = t.match(/(?:twist(?:ed|ing)?|rotat\w+|turn\w*)\s*(?:by\s*)?(\d+(?:\.\d+)?)\s*(?:°|deg)/) || t.match(/(\d+(?:\.\d+)?)\s*(?:°|degrees?)\s*(?:of\s*)?twist/); if (tw) { op.twist = clamp(parseFloat(tw[1]), 0, 720); said.push(`twist ${op.twist}°`); }
    const sd = t.match(/seed\s*(\d+)/); if (sd) op.seed = parseInt(sd[1], 10);
    if (/\b(very|highly|more) (undulat\w+|wavy|rhythmic)\b|\bundulating\b|\bwavy\b/.test(t)) { op.undulation = 0.9; said.push('undulating'); }
    if (/\b(calm|smooth|plain|simple|quiet)\b/.test(t)) { op.undulation = 0.15; said.push('calm'); }
    if (/\bopen\b|\bairy\b|\bperforated\b/.test(t)) { op.openness = 0.9; said.push('open'); }
    const R = RECIPES[id], assumed = [];
    const tall = R.kind === 'tower' || R.kind === 'vessel';
    if (!op.size) assumed.push(tall ? r1(R.size[2]) + ' mm tall' : r1(R.size[0]) + ' mm long');
    const say = `Designed a ${R.label.toLowerCase()}${said.length ? ` (${said.join(', ')})` : ''}.${assumed.length ? ` Assumed ${assumed.join(', ')}: say a size such as "${tall ? '150 mm tall' : '200 mm long'}" to change it.` : ''}${tail}`;
    return { ops: [op], run: null, say, understood: true };
  }
  if (!hasOrg) return null;
  // edits of the organic form that is already there ("it" = the last one)
  const f = [...project.features].reverse().find((x) => ORGANIC_TYPES[x.type] && !x.suppressed);
  const ops = [], said = [], re = /(?:^|\s)(it|this|the (?:tower|canopy|pavilion|bridge|wall|vase|vessel|form|building))\b/;
  const twistM = t.match(/\btwist\w*\s*(?:it\s*)?(?:by\s*)?(\d+(?:\.\d+)?)\s*(?:°|deg\w*)\s*(more|less|extra|further|fewer|additional)?/) || t.match(/\btwist\s+(?:it\s+)?(?:a\s+)?(more|less)\b/);
  if (twistM && f && f.type === 'skin') {
    const amt = twistM[1] && /^\d/.test(twistM[1]) ? parseFloat(twistM[1]) : 30, mod = twistM[2] || (/^(more|less)$/.test(twistM[1] || '') ? twistM[1] : '');
    const dir = /less|fewer/.test(mod) ? -1 : /more|extra|further|additional/.test(mod) ? 1 : 0;
    const cur = String(f.twist);
    const expr = dir === 0 ? `${r1(amt)}*t` : `(${cur})${dir > 0 ? '+' : '-'}${r1(amt)}*t`;
    ops.push({ op: 'update_feature', id: f.id, set: { twist: expr } });
    said.push(dir === 0 ? `twist ${r1(amt)}°` : `${dir > 0 ? 'added' : 'removed'} ${r1(amt)}° of twist`);
  }
  if (/\b(more|extra|increase)\s+(undulat\w+|wav\w+|rhythm\w*|ripple\w*|flowing|curvy|curvier)\b|\b(wavier|curvier)\b/.test(t) && f) { amplify(f, 1.4, ops, said, 'more undulating'); }
  else if (/\b(less|reduce|calmer|smoother|flatter)\s*(undulat\w+|wav\w+|rhythm\w*|ripple\w*)?\b/.test(t) && /undulat|wav|ripple|rhythm|calm|flatter/.test(t) && f) amplify(f, 0.7, ops, said, 'less undulating');
  const tp = t.match(/\b(more|less)\s+taper\w*|\btaper\w*\s+(?:it\s+)?(more|less)\b/);
  if (tp && f && f.type === 'skin') {
    const more = /more/.test(tp[0]), cur = String(f.taper);
    ops.push({ op: 'update_feature', id: f.id, set: { taper: more ? `(${cur})*(1-0.25*t)` : `(${cur})*(1+0.25*t)` } }); said.push(more ? 'more taper' : 'less taper');
  }
  const round = project.features.some((x) => !x.suppressed && (x.type === 'enclosure' || x.type === 'shell_box')) && !/\bthe (?:tower|canopy|pavilion|bridge|vase|vessel|form|building)\b/.test(t); // in a box or a case, "taller" is the box
  const sz = round ? null : t.match(/\b(taller|higher|shorter|lower)\b/), mm = t.match(/(\d+(?:\.\d+)?)\s*mm\b/);
  if (sz && f && re.test(t) && (f.type === 'skin')) {
    const up = /taller|higher/.test(sz[1]), by = mm && (up ? 1 : -1) * Number(mm[1]); if (by && Number.isFinite(Number(f.height)) && Number(f.height) + by > 1) { ops.push({ op: 'update_feature', id: f.id, set: { height: String(r1(Number(f.height) + by)) } }); said.push(`${mm[1]} mm ${up ? 'taller' : 'shorter'}`); } else { ops.push({ op: 'update_feature', id: f.id, set: { height: Number.isFinite(Number(f.height)) ? String(r1(Number(f.height) * (up ? 1.25 : 0.8))) : `(${f.height})*${up ? 1.25 : 0.8}` } }); said.push(up ? '25% taller' : '20% shorter'); }
  }
  if (!ops.length) {
    const asked = twistM || tp || sz;
    if (asked && f && f.type !== 'skin') return { ops: [], run: null, understood: false, say: `"${f.name}" is a ${f.type}, and those words only fit a tower or vessel. Edit its ${f.type === 'ribbon' ? 'path points' : 'primitives'} instead.${tail}` };
    return null;
  }
  return { ops, run: null, say: `Changed: ${said.join(", ")} on "${f.name}".${tail}`, understood: true };
}

/** Scale the rhythm of an organic feature by k (skin: rib depth and bulge; ribbon: the rise and fall of the path; blend has no single rhythm). */
function amplify(f, k, ops, said, label) {
  if (f.type === 'skin') {
    const lobes = Number.isFinite(Number(f.lobes)) ? Number(f.lobes) : f.lobes; // an expression stays one
    ops.push({ op: 'update_feature', id: f.id, set: { lobes: lobes || 5, lobeAmp: `${r2(k)}*(${lobes ? f.lobeAmp : '0.06'})`, bulge: `${r2(k)}*(${f.bulge})` } }); said.push(label);
  } else if (f.type === 'ribbon') {
    const pts = f.path.pts.map((p) => p.map(Number)); if (pts.some((p) => p.some((v) => !Number.isFinite(v)))) return;
    const zc = pts.reduce((a, p) => a + p[2], 0) / pts.length, yc = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    pts.forEach((p, i) => ops.push({ op: 'set_path_point', feature: f.id, index: i, point: [p[0], r1(yc + (p[1] - yc) * k), r1(Math.max(1, zc + (p[2] - zc) * k))] }));
    said.push(label);
  }
}
