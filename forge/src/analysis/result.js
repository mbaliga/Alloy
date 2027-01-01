// The analysis result model (docs/EXTENSIONS_SPEC.md section 3.3) and its validation.
//   { id, version, inputsHash, summary[{metric,value,unit,where?,capped?}], fields[{name,unit,kind,data,body?,grid?,range?}], warnings[], validity }
// `validity` is always shown with a result and never hidden. 'experimental' results cannot drive a pass/fail check.
// A package returns { summary, fields, warnings, validity }; the runner adds id, version and inputsHash and validates the whole.
import { sha256Hex } from '../../../packages/core/src/ext/loader.js';
import { validateFlag } from './risk.js';
import { UNUSED_NAME } from '../../../packages/core/src/analysis/setup.js';

export const VALIDITY = ['estimate', 'validated', 'experimental'];
export const FIELD_KINDS = ['surface', 'voxel', 'vector'];
export const LIMITS = { summary: 200, warnings: 50, fields: 16, fieldBytes: 96 * 1024 * 1024, flags: 200, series: 16, seriesPoints: 256, modes: 24, blocks: 16, pulses: 8, marks: 24, unused: 20 };

export const VALIDITY_TEXT = {
  validated: 'Validated: agrees with reference cases within the stated tolerance (analysis-validation/).',
  estimate: 'Estimate: a simplified model for comparing designs, not a sign-off.',
  experimental: 'Experimental: not validated. Shown for exploration; it never decides a pass or fail.',
};

/** Raised when a result gains something a saved one lacks (2: `unused`), so an older saved result is not read as if it had it. */
export const RESULT_FORMAT = 2;
const canon = (v) => (v instanceof Float32Array || v instanceof Float64Array || v instanceof Uint8Array || v instanceof Uint32Array ? { typed: v.constructor.name, n: v.length } : Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const hex = async (u8) => sha256Hex(u8);

/** sha256 over everything that can change an answer: the package version, the analysis, the setup, the package's own stored data (project.ext[id]: its settings, vents, ...), the measured vents for a package that reads them from Heat, and the geometry it saw. */
export async function inputsHash({ ext, version, analysis, setup, bodies, extData, vents }) {
  const parts = [JSON.stringify(canon({ format: RESULT_FORMAT, ext, version, analysis, setup, extData: extData === undefined ? null : extData, ...(vents === undefined ? {} : { vents }) }))];
  for (const b of bodies || []) parts.push(`${b.name}:${await hex(new Uint8Array(b.positions.buffer, b.positions.byteOffset, b.positions.byteLength))}:${await hex(new Uint8Array(b.indices.buffer, b.indices.byteOffset, b.indices.byteLength))}`);
  return 'sha256-' + await sha256Hex(new TextEncoder().encode(parts.join('\n')));
}

const isTyped = (d) => d instanceof Float32Array;

/** Throws an Error listing the first problem. `meshes` ({name: vertexCount or {vertices, triangles}}) lets surface fields be checked against their body. */
export function validateResult(r, meshes = {}) {
  const bad = (m) => { throw new Error('invalid analysis result: ' + m); };
  if (!r || typeof r !== 'object') bad('not an object');
  for (const k of ['id', 'version', 'inputsHash']) if (typeof r[k] !== 'string' || !r[k]) bad(`missing ${k}`);
  if (!VALIDITY.includes(r.validity)) bad(`validity must be one of ${VALIDITY.join(', ')}`);
  if (!Array.isArray(r.summary) || r.summary.length > LIMITS.summary) bad(`summary must be an array of at most ${LIMITS.summary} rows`);
  const metrics = new Set();
  for (const s of r.summary) {
    if (!s || typeof s.metric !== 'string' || !/^[\w.-]{1,60}$/.test(s.metric)) bad('every summary row needs a metric name');
    if (metrics.has(s.metric)) bad(`duplicate metric "${s.metric}"`);
    metrics.add(s.metric);
    if (typeof s.value !== 'number' || !Number.isFinite(s.value)) bad(`metric ${s.metric}: value must be a finite number`);
    if (typeof s.unit !== 'string') bad(`metric ${s.metric}: unit must be a string ("" for none)`);
    if (s.capped !== undefined && typeof s.capped !== 'boolean') bad(`metric ${s.metric}: capped must be true or false (true: the real value is above this one)`);
    if (s.where != null && !(Array.isArray(s.where) && s.where.length === 3 && s.where.every(Number.isFinite))) bad(`metric ${s.metric}: where must be [x,y,z] in mm`);
  }
  if (!Array.isArray(r.warnings) || r.warnings.length > LIMITS.warnings || r.warnings.some((w) => typeof w !== 'string')) bad('warnings must be an array of strings');
  if (!Array.isArray(r.fields) || r.fields.length > LIMITS.fields) bad(`fields must be an array of at most ${LIMITS.fields}`);
  if (r.invalid !== undefined && typeof r.invalid !== 'string') bad('invalid must be a string');
  if (r.fix !== undefined && !(r.fix && typeof r.fix === 'object' && typeof r.fix.label === 'string' && r.fix.label && r.fix.settings && typeof r.fix.settings === 'object' && !Array.isArray(r.fix.settings))) bad('fix must be { label, settings }: one tap that changes this analysis\'s settings');
  if (r.use !== undefined && !(r.use && typeof r.use === 'object' && !Array.isArray(r.use) && typeof r.use.text === 'string' && r.use.text.length <= 300)) bad('use must be { text, kind, assumed, settled, ... }: the usage profile the numbers are for');
  if (r.unused !== undefined && !(Array.isArray(r.unused) && r.unused.length <= LIMITS.unused && r.unused.every((u) => u && ['kind', 'id', 'why'].every((k) => typeof u[k] === 'string' && u[k])))) bad(`unused must be at most ${LIMITS.unused} of { kind, id, why }`);
  if (r.na !== undefined && !(Array.isArray(r.na) && r.na.every((x) => typeof x === 'string'))) bad('na must be a list of check ids');
  if (r.flags !== undefined) {
    if (!Array.isArray(r.flags) || r.flags.length > LIMITS.flags) bad(`flags must be an array of at most ${LIMITS.flags} risk flags`);
    const ids = new Set();
    for (const f of r.flags) { try { validateFlag(f); } catch (e) { bad(e.message.replace(/^invalid risk flag/, 'risk flag')); } if (ids.has(f.id)) bad(`duplicate risk flag id "${f.id}"`); ids.add(f.id); }
  }
  if (r.series !== undefined) {
    if (!Array.isArray(r.series) || r.series.length > LIMITS.series) bad(`series must be an array of at most ${LIMITS.series} curves`);
    for (const c of r.series) {
      if (!c || typeof c.name !== 'string' || typeof c.x !== 'string' || typeof c.y !== 'string') bad('a series needs name, x and y labels');
      // optional drawing hints: `scale` 'loglog' | 'logx' (default 'logx': the preload curve) and `marks` [{ x, label }] (the natural frequencies on a shock response spectrum)
      if (c.scale !== undefined && !['logx', 'loglog', 'linear'].includes(c.scale)) bad(`series "${c.name}": scale must be logx, loglog or linear`);
      if (c.marks !== undefined && !(Array.isArray(c.marks) && c.marks.length <= LIMITS.marks && c.marks.every((m) => m && Number.isFinite(m.x) && typeof m.label === 'string' && m.label.length <= 40))) bad(`series "${c.name}": marks must be at most ${LIMITS.marks} of { x, label }`);
      if (!(Array.isArray(c.xs) && Array.isArray(c.ys) && c.xs.length === c.ys.length && c.xs.length >= 2 && c.xs.length <= LIMITS.seriesPoints && [...c.xs, ...c.ys].every(Number.isFinite))) bad(`series "${c.name}": xs and ys must be equal-length arrays of 2 to ${LIMITS.seriesPoints} finite numbers`);
    }
  }
  // modes (A6c): [{ index, frequency_hz, eff_mass:{x,y,z}, part, peak_at, field }] for the mode list; blocks (A6c): [{ id, label, cycles, scale, field }] vibration load blocks
  // that name a surface field (`<field>:<body>`) of this result; the host hands them to the analyses that build on this one as amplitude arrays (see runner.js)
  if (r.modes !== undefined) {
    if (!Array.isArray(r.modes) || r.modes.length > LIMITS.modes) bad(`modes must be an array of at most ${LIMITS.modes} entries`);
    for (const m of r.modes) if (!m || !Number.isInteger(m.index) || !Number.isFinite(m.frequency_hz) || !m.eff_mass || ![m.eff_mass.x, m.eff_mass.y, m.eff_mass.z].every(Number.isFinite)) bad('a mode needs index, frequency_hz and eff_mass { x, y, z }');
  }
  // pulses (A6d): one row per shock pulse for the table of the pane: { id, label, shape, peak_g, pulse_ms, axis, stress_mpa, safety_factor, daf, ... }; free-form numbers and strings, capped
  if (r.pulses !== undefined) {
    if (!Array.isArray(r.pulses) || r.pulses.length > LIMITS.pulses) bad(`pulses must be an array of at most ${LIMITS.pulses} entries`);
    for (const p of r.pulses) if (!p || typeof p.id !== 'string' || !p.id || typeof p.label !== 'string' || !(p.peak_g >= 0) || !(p.pulse_ms > 0)) bad('a pulse needs id, label, peak_g and pulse_ms');
  }
  if (r.blocks !== undefined) {
    if (!Array.isArray(r.blocks) || r.blocks.length > LIMITS.blocks) bad(`blocks must be an array of at most ${LIMITS.blocks} load blocks`);
    for (const b of r.blocks) {
      if (!b || typeof b.id !== 'string' || !b.id || typeof b.field !== 'string' || !(b.cycles > 0) || !Number.isFinite(b.cycles) || !(b.scale > 0) || !Number.isFinite(b.scale)) bad('a load block needs id, field, cycles > 0 and scale > 0');
      if (!r.fields.some((f) => f.kind === 'surface' && f.name.startsWith(b.field + ':'))) bad(`load block ${b.id}: the result has no surface field "${b.field}:<body>"`);
    }
  }
  let bytes = 0;
  for (const f of r.fields) {
    if (f.label !== undefined && (typeof f.label !== 'string' || f.label.length > 200)) bad(`field ${f && f.name}: label must be a string of up to 200 characters`);
    if (f.group !== undefined && (typeof f.group !== 'string' || f.group.length > 80)) bad(`field ${f && f.name}: group must be a string of up to 80 characters`);
    if (f.note !== undefined && (typeof f.note !== 'string' || f.note.length > 400)) bad(`field ${f && f.name}: note must be a string of up to 400 characters`);
    if (f.brief !== undefined && (typeof f.brief !== 'string' || f.brief.length > 80)) bad(`field ${f && f.name}: brief must be a string of up to 80 characters`); // the note in one short line, for a legend with no room for the note
    if (f.range !== undefined && !(Array.isArray(f.range) && f.range.length === 2 && f.range.every(Number.isFinite) && f.range[0] < f.range[1])) bad(`field ${f && f.name}: range must be [low, high] with low < high`); // the colour scale, when the package caps what it draws
    if (!f || typeof f.name !== 'string' || !f.name) bad('every field needs a name');
    if (typeof f.unit !== 'string') bad(`field ${f.name}: unit must be a string`);
    if (!FIELD_KINDS.includes(f.kind)) bad(`field ${f.name}: kind must be one of ${FIELD_KINDS.join(', ')}`);
    if (!isTyped(f.data)) bad(`field ${f.name}: data must be a Float32Array`);
    bytes += f.data.byteLength;
    if (f.kind === 'surface') {
      if (typeof f.body !== 'string') bad(`field ${f.name}: a surface field needs the name of its body`);
      if (f.per !== undefined && f.per !== 'vertex' && f.per !== 'triangle') bad(`field ${f.name}: per must be "vertex" or "triangle"`);
      const size = meshes[f.body], tri = f.per === 'triangle', want = size && typeof size === 'object' ? (tri ? size.triangles : size.vertices) : tri ? undefined : size;
      if (want !== undefined && f.data.length !== want) bad(`field ${f.name}: ${f.data.length} values for ${want} ${tri ? 'triangles' : 'vertices'} of "${f.body}" (one value per ${tri ? 'triangle' : 'vertex'}, in the order of the body mesh)`);
    } else {
      const g = f.grid;
      if (!g || !(Array.isArray(g.origin) && g.origin.length === 3 && g.origin.every(Number.isFinite)) || !(g.h > 0) || !(Array.isArray(g.dims) && g.dims.length === 3 && g.dims.every((n) => Number.isInteger(n) && n > 0))) bad(`field ${f.name}: a ${f.kind} field needs grid { origin:[x,y,z] mm, h mm, dims:[nx,ny,nz] }`);
      const n = g.dims[0] * g.dims[1] * g.dims[2] * (f.kind === 'vector' ? 3 : 1);
      if (f.data.length !== n) bad(`field ${f.name}: ${f.data.length} values for a grid that needs ${n}`);
    }
    // NaN is allowed in a voxel field and means "no data here" (outside air): it is drawn transparent. Infinity never is.
    for (let i = 0; i < f.data.length; i += Math.max(1, f.data.length >> 12)) if (!Number.isFinite(f.data[i]) && !(f.kind === 'voxel' && Number.isNaN(f.data[i]))) bad(`field ${f.name}: contains ${f.kind === 'voxel' ? 'Infinity' : 'NaN or Infinity'}`);
  }
  if (bytes > LIMITS.fieldBytes) bad(`fields are ${Math.round(bytes / 1048576)} MB; the limit is ${LIMITS.fieldBytes >> 20} MB`);
  return r;
}

/** The "Body X has no material" notice appears once per body: when several are present, the longest (richest) one stays, in the place of the first. */
const MATERIAL_NOTE = /^Body "(.*?)" has no material\b/;
export function oneMaterialNote(list) {
  const best = new Map();
  for (const w of list) { const m = typeof w === 'string' && MATERIAL_NOTE.exec(w); if (m && (!best.has(m[1]) || w.length > best.get(m[1]).length)) best.set(m[1], w); }
  const done = new Set();
  return list.flatMap((w) => { const m = typeof w === 'string' && MATERIAL_NOTE.exec(w); if (!m) return [w]; if (done.has(m[1])) return []; done.add(m[1]); return [best.get(m[1])]; });
}

/** `unused` as stored: one entry per thing left out (the host and the package may both name it), at most LIMITS.unused; nothing when every condition took part. */
function unusedField(list) {
  const seen = new Set(), out = [];
  for (const u of list) { if (!u || !['kind', 'id', 'why'].every((k) => typeof u[k] === 'string' && u[k])) continue; const k = `${u.kind}:${u.id}`; if (!seen.has(k)) { seen.add(k); out.push({ kind: u.kind, id: u.id.slice(0, 80), why: u.why.slice(0, 160) }); } }
  return out.length ? { unused: out.slice(0, LIMITS.unused) } : {};
}
/** What was left out, in words: 'load "push" (there is no body "Lid" in the design)'. '' when nothing was. */
export function unusedText(r, max = 3) {
  const l = (r && r.unused) || []; if (!l.length) return '';
  const one = (u) => `${(UNUSED_NAME[u.kind] || u.kind).toLowerCase()} "${u.id}" (${u.why})`;
  return l.slice(0, max).map(one).join(', ') + (l.length > max ? ` and ${l.length - max} more` : '');
}

/** Fill in what the runner owns. A package that does not state a validity gets 'experimental', the most cautious reading. */
export function finalizeResult(raw, { id, version, inputsHash: hash, warnings = [], unused = [] }) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    id, version, inputsHash: hash,
    summary: Array.isArray(r.summary) ? r.summary : [], fields: Array.isArray(r.fields) ? r.fields : [],
    warnings: oneMaterialNote([...warnings, ...(Array.isArray(r.warnings) ? r.warnings : [])]),
    ...(Array.isArray(r.flags) ? { flags: r.flags } : {}), ...(Array.isArray(r.series) ? { series: r.series } : {}), ...(Array.isArray(r.modes) ? { modes: r.modes } : {}), ...(Array.isArray(r.blocks) ? { blocks: r.blocks } : {}), ...(Array.isArray(r.pulses) ? { pulses: r.pulses } : {}),
    ...(typeof r.invalid === 'string' && r.invalid ? { invalid: r.invalid.slice(0, 400) } : {}), // the numbers must not be read as an answer (no heat, a grid that cannot see the vents): shown first, checks do not pass on it
    ...(r.fix && typeof r.fix === 'object' && typeof r.fix.label === 'string' && r.fix.settings && typeof r.fix.settings === 'object' && !Array.isArray(r.fix.settings) ? { fix: { label: r.fix.label.slice(0, 60), settings: r.fix.settings, ...(Number.isFinite(r.fix.seconds) ? { seconds: r.fix.seconds } : {}) } } : {}), // one tap that makes an invalid result valid: settings to apply to this analysis, then run again
    ...(r.use && typeof r.use === 'object' && !Array.isArray(r.use) && typeof r.use.text === 'string' ? { use: JSON.parse(JSON.stringify({ ...r.use, text: r.use.text.slice(0, 300) })) } : {}), // the usage profile a heat result is for (peak, average and left-running rows follow it)
    ...(Array.isArray(r.na) ? { na: r.na.filter((x) => typeof x === 'string').slice(0, 20) } : {}), // ids of checks that do not apply to this run (a passive case has no forced-flow criteria)
    ...(Array.isArray(r.noStrength) ? { noStrength: r.noStrength.filter((x) => typeof x === 'string').slice(0, 20) } : {}), // bodies whose material has no strength: nothing can be said to hold
    ...unusedField([...unused, ...(Array.isArray(r.unused) ? r.unused : [])]), // set loads, mounts, heat sources or joints that did not take part: no verdict or check may say the design holds
    validity: VALIDITY.includes(r.validity) ? r.validity : 'experimental',
  };
}

/** What the critic and the scorecard get: rows only, no fields (spec 3.4). */
export const summaryOf = (r) => ({ id: r.id, validity: r.validity, summary: r.summary.map((s) => ({ metric: s.metric, value: s.value, unit: s.unit, ...(s.capped ? { capped: true } : {}) })), ...(r.unused ? { left_out: r.unused.map((u) => `${u.kind} ${u.id}: ${u.why}`) } : {}), warnings: r.warnings.slice(0, 5) });

/** Does a check threshold hold? */
/** A check's outcome in words, with the limit named: "max_outer_surface_temp 53.56 °C, limit 48 °C" (never "53.56 °C <= 48 °C" next to a fail). */
export function limitDetail(metric, value, unit, op, limit, limUnit) {
  const rule = { '<=': 'limit', '<': 'limit, under', '>=': 'at least', '>': 'over' }[op] || op;
  return `${metric} ${+value.toPrecision(4)} ${unit || ''}, ${rule} ${limit} ${limUnit || unit || ''}`.replace(/\s+/g, ' ').trim();
}
export function compare(value, op, limit) {
  switch (op) { case '<=': return value <= limit; case '<': return value < limit; case '>=': return value >= limit; case '>': return value > limit; default: throw new Error(`unknown comparison "${op}"`); }
}
/**
 * One check read on one result: { pass, severity, validity, detail }, for the scorecard. A limit that is met by a run which left out something that was set is
 * not a pass and not a fail: it says so, and does not decide the verdict. A limit that is missed even so stays a fail.
 */
export function checkOutcome(c, m, limit, res) {
  const met = compare(m.value, c.op, limit), out = met ? unusedText(res) : '', exp = res.validity === 'experimental';
  return { pass: met && !out, severity: exp || out ? 'advisory' : 'hard', validity: res.validity, ...(out ? { open: true } : {}),
    detail: `${out ? `cannot judge: left out ${out} · ` : ''}${limitDetail(c.metric, m.value, m.unit, c.op, limit, c.unit)} · ${res.validity}${exp ? ' (does not decide the verdict)' : ''}` };
}
