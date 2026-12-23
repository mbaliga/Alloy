// The risk register (docs/EXTENSIONS_SPEC.md section 4A, A6e): the flags of every A6 package in one ranked list, with each flag's history status,
// and the register export (CSV and markdown). Pure functions: the Analyze pane, the report, the design loop and the tests all use them.
//
// ENTRIES. One entry per analysis that has a result for the CURRENT design (the host reads them from its cache and never runs anything for the
// register): { ext, analysis, key: '<ext>/<analysis>', label, validity, flags, warnings? }.
// RANK. Flags that are not data gaps first: severity (high, medium, low, info), then margin (smallest first), then id. Data-gap flags are a
// separate group after them, severity then id, marked as a data gap in every export: a gap is a missing input, not a measured margin.
// RESOLVED. Flags the history says an analysis no longer raises (see risk-history.js) come last as their own group, from the slim history record.
import { SEVERITIES, FLAG_COLUMNS, gates, flagKind } from './risk.js';
import { flagKey, slimFlags, historyOf, statusText } from '../../../packages/core/src/analysis/risk-history.js';
import { materialOf, LOW_QUALITIES } from '../../../packages/core/src/analysis/materials.js';
import { dropPulse, DUTY_NOTE, DROP_SURFACES } from '../../../packages/core/src/analysis/durability.js';

const sevRank = (s) => SEVERITIES.indexOf(s);
export const REGISTER_COLUMNS = ['row_type', 'rank', 'group', 'status', 'source', 'id', 'mechanism', 'severity', 'confidence', 'body', 'where', 'metric', 'value', 'limit', 'margin', 'why', 'fix', 'fix_proposals', 'history'];
export const FLAG_SHAPE_COLUMNS = ['id', 'mechanism', 'severity', 'body', 'where', 'metric', 'value', 'limit', 'margin', 'why', 'fix', 'confidence'];

/** One visible line per register row, never two alike: "DATA GAP · medium · Cap / joint CAP1", "DATA GAP · low · Cap / material assumed",
 *  "info · fatigue · Shell". A true repeat gets the source, then the id tail. Returns Map item -> text. */
export function registerLabels(items) {
  const out = new Map(), seen = new Map();
  for (const x of items) {
    const f = x.flag, gap = x.group === 'data_gap', what = [f.body, flagKind(f)].filter(Boolean).join(' / ');
    const t = gap ? `DATA GAP · ${f.severity} · ${what || 'data'}` : [f.severity, f.mechanism.replace('_', ' '), what].filter(Boolean).join(' · ');
    out.set(x, t); seen.set(t, (seen.get(t) || []).concat(x));
  }
  for (const [t, xs] of seen) if (xs.length > 1) {
    const srcs = new Set(xs.map((x) => x.source));
    xs.forEach((x) => out.set(x, srcs.size === xs.length ? `${t} · ${x.source}` : `${t} · ${String(x.flag.id).split(':').slice(1).join(' ')}${srcs.size > 1 ? ' · ' + x.source : ''}`));
  }
  return out;
}

/** Merge the flags of every entry into one ranked list, attach history status. `log` is the project's `risk` field (or null). */
export function buildRegister(entries, log = null) {
  const hist = historyOf(log), byKey = new Map(hist.items.map((i) => [i.key, i]));
  const live = [], keyOf = new Map();
  for (const e of entries || []) {
    const keys = slimFlags(e.key, e.flags || []).map((s) => s.k);
    (e.flags || []).forEach((f, i) => {
      const key = keys[i]; keyOf.set(f, key);
      const h = byKey.get(key) || null;
      live.push({ key, source: e.label || e.key, analysis: e.key, validity: e.validity, flag: f, group: f.mechanism === 'data_gap' ? 'data_gap' : 'ranked', status: h ? h.status : null, hist: h });
    });
  }
  // Deterministic in every environment: ids compare by code unit (never localeCompare, which follows the ICU locale); a missing or non-finite margin sorts last.
  const cu = (a, b) => (a < b ? -1 : a > b ? 1 : 0), mg = (f) => (Number.isFinite(f.margin) ? f.margin : Infinity);
  const cmp = (a, b) => sevRank(a.flag.severity) - sevRank(b.flag.severity) || cu(mg(a.flag), mg(b.flag)) || cu(a.flag.id, b.flag.id) || cu(a.analysis, b.analysis);
  const ranked = live.filter((x) => x.group === 'ranked').sort(cmp), gaps = live.filter((x) => x.group === 'data_gap').sort((a, b) => sevRank(a.flag.severity) - sevRank(b.flag.severity) || cu(a.flag.id, b.flag.id) || cu(a.analysis, b.analysis));
  const liveKeys = new Set(live.map((x) => x.key));
  const have = new Set((entries || []).map((e) => e.key));
  // resolved: flags the history says were fixed. Flags of an analysis with no result for this design are not claimed either way: they are "from an earlier design".
  const resolved = hist.items.filter((i) => i.status === 'resolved' && !liveKeys.has(i.key)).map((i) => ({ key: i.key, source: i.analysis, analysis: i.analysis, validity: null, flag: null, group: 'resolved', status: 'resolved', hist: i, slim: i.slim }))
    .sort((a, b) => (b.hist.resolved_n || 0) - (a.hist.resolved_n || 0) || cu(a.key, b.key));
  const earlier = hist.items.filter((i) => i.status !== 'resolved' && !liveKeys.has(i.key) && !have.has(i.analysis)).map((i) => ({ key: i.key, source: i.analysis, analysis: i.analysis, validity: null, flag: null, group: 'earlier', status: i.status, hist: i, slim: i.slim }));
  const items = [...ranked, ...gaps].map((x, i) => ({ ...x, rank: i + 1 }));
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, ranked.filter((x) => x.flag.severity === s).length]));
  const listed = Object.fromEntries(SEVERITIES.map((s) => [s, items.filter((x) => x.flag.severity === s).length])); // every listed flag, data gaps included: what the register's header counts (r17: the header must equal the rows)
  const stat = { new: 0, open: 0, worsened: 0, improved: 0, resolved: resolved.length };
  for (const x of live) if (x.status && x.status in stat) stat[x.status]++;
  return { items, resolved, earlier, counts, listed, gaps: gaps.length, status: stat, revisions: hist.revisions, latest: hist.latest, sources: (entries || []).map((e) => ({ key: e.key, label: e.label, validity: e.validity, flags: (e.flags || []).length })) };
}

const num = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '' : String(+Number(x).toPrecision(6)));
/** RFC 4180: a cell with a comma, a quote, a CR or an LF is quoted and its quotes doubled; rows end with CRLF. */
// Formula injection: a text cell that starts with = + - @ TAB or CR (after any leading quotes) gets a leading single quote so a spreadsheet reads it as text; a plain
// number (a negative margin) is left as it is. parseCsv removes exactly one such quote, so csv -> table round-trips.
const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i, GUARD = /^'*[=+\-@\t\r]/, GUARDED = /^'+[=+\-@\t\r]/;
export const csvCell = (s) => { let t = String(s == null ? '' : s); if (GUARD.test(t) && !NUMERIC.test(t)) t = `'${t}`; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const csvLine = (cells) => cells.map(csvCell).join(',');
/** The inverse (for tests and for reading an export back): a quoted-field parser. Returns rows of strings. */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false, i = 0; const s = String(text);
  while (i < s.length) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += c; i++; continue; }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(cell); cell = ''; i++; continue; }
    if (c === '\r' && s[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 2; continue; }
    if (c === '\n' || c === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += c; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => (GUARDED.test(c) ? c.slice(1) : c)));
}

const fmtT = (x) => (x === null || x === undefined ? 'n/a' : `${+Number(x).toPrecision(4)}`);
/**
 * What the register is read against: the duty profile, the material quality per body and the assumptions and placeholders in force.
 * Returns { duty: [[key, text]], materials: [[key, text]], assumptions: [string] }.
 */
export function registerContext(P, entries = []) {
  const d = P && P.analysis && P.analysis.conditions && P.analysis.conditions.duty, duty = [], assumptions = [];
  if (!d) { duty.push(['duty', 'none set: creep, slip, vibration and temperature swing are a data gap']); assumptions.push('No duty profile is set: every duty-driven flag is a data gap.'); }
  else {
    duty.push(['duty.preset', `${d.preset || 'custom'}${d.placeholder ? ' (PLACEHOLDER)' : ''}`]);
    duty.push(['duty.life', `${d.life.years} y, ${d.life.hours_per_day} h/day, target ${d.life.target_years} y, safety factor ${d.safety_factor}`]);
    duty.push(['duty.shots', `${d.shots.total} total (${d.shots.per_day}/day), peak ${d.shots.peak_g} g, ${d.shots.pulse_ms} ms ${d.shots.shape || 'half_sine'}`]);
    duty.push(['duty.vibration', `${d.vibration.preset}, ${d.vibration.hours} h, PSD ${d.vibration.psd.length} points${d.vibration.excitation_hz ? `, excitation ${d.vibration.excitation_hz.join(' ')} Hz` : ''}`]);
    duty.push(['duty.temperature', `${d.temperature.min_C} to ${d.temperature.max_C} C, ${d.temperature.cycles_per_day} cycles/day`]);
    duty.push(['duty.humidity', d.humidity]);
    if (d.drop) { const p = dropPulse(d.drop); duty.push(['duty.drop', `${d.drop.height_m} m onto ${(DROP_SURFACES[d.drop.surface] || {}).label || d.drop.surface}${p ? `, ${p.pulse_ms} ms, ${Math.round(p.peak_g)} g peak${p.placeholder ? ' (PLACEHOLDER pulse from an invented surface table)' : ''}` : ''}`]); if (p && p.placeholder) assumptions.push('The drop pulse (length and rebound) comes from an invented surface table: a placeholder.'); }
    if (d.placeholder) assumptions.push(DUTY_NOTE.replace(/\s+/g, ' ').trim());
  }
  const materials = [];
  const names = new Set([...Object.keys((P && P.bodies) || {}), ...((P && P.features) || []).flatMap((f) => [f.body, f.capBody]).filter((b) => b && b !== '*'), ...entries.flatMap((e) => (e.flags || []).map((f) => f.body)).filter(Boolean)]);
  for (const b of [...names].sort()) {
    let m; try { m = materialOf(P, b); } catch (_) { continue; }
    const quals = [...new Set(Object.values(m.material.properties || {}).map((p) => p && p.quality).filter((q) => q && q !== 'n/a'))].sort();
    materials.push([`material.${b}`, `${m.material.name}${m.assumed ? ' (ASSUMED: none assigned)' : ''}; property quality: ${quals.join(', ') || 'n/a'}${quals.some((q) => LOW_QUALITIES.includes(q)) ? ' (typical or estimated data cap the confidence at low)' : ''}`]);
    if (m.assumed) assumptions.push(`Body ${b} has no material assigned: ${m.material.name} is assumed.`);
  }
  for (const e of entries) for (const w of (e.warnings || []).slice(0, 40)) if (/placeholder|assum|invented|typical|data gap|not measured/i.test(w)) { const t = `${e.label || e.key}: ${String(w).slice(0, 240)}`; if (!assumptions.includes(t)) assumptions.push(t); }
  const parts = ((P && P.pcb && P.pcb.components) || []);
  if (parts.length && parts.some((c) => c.shock_limit_g != null || c.mass_g != null)) assumptions.push('Part masses and shock ratings on the board are the values entered in the document; the demo board carries invented ones.');
  for (const e of entries) if (e.validity !== 'validated') { assumptions.push(`${e.label || e.key}: result validity is ${e.validity}; every number is an estimate.`); }
  return { duty, materials, assumptions: [...new Set(assumptions)].slice(0, 60) };
}

const histText = (x) => (x.hist ? statusText(x.hist) : '');
/** The register as a table of strings: REGISTER_COLUMNS then rows (flag rows, resolved rows, then context rows). */
export function registerTable(reg, ctx, { includeResolved = true } = {}) {
  const rows = [];
  for (const x of reg.items) {
    const f = x.flag;
    rows.push(['flag', String(x.rank), x.group === 'data_gap' ? 'DATA GAP' : 'ranked', x.status || '', x.source, f.id, f.mechanism, f.severity, f.confidence, f.body, f.where.map((v) => +Number(v).toFixed(2)).join(' '), f.metric, num(f.value), num(f.limit), num(f.margin), f.why, f.fix.text, String((f.fix.proposals || []).length), histText(x)]);
  }
  if (includeResolved) for (const x of reg.resolved) { const s = x.slim; rows.push(['flag', '', 'resolved', 'resolved', x.source, s.id, s.mech, s.sev, s.c, s.body, s.w.join(' '), '', '', '', num(s.m), `Resolved: this flag was raised earlier and a later run of ${x.source} no longer raises it. The values are those of its last revision.`, '', '0', histText(x)]); }
  const blank = (type, k, v) => [type, '', '', '', '', k, '', '', '', '', '', '', '', '', '', v, '', '', ''];
  rows.push(blank('meta', 'register', `${reg.items.length} flags (${reg.gaps} data gaps) from ${reg.sources.map((s) => `${s.label} [${s.validity}]`).join('; ') || 'no analysis'}; history: ${reg.revisions} revision${reg.revisions === 1 ? '' : 's'}. Every result is an estimate; this is not a certification and not a pass or fail.`));
  for (const [k, v] of ctx.duty) rows.push(blank('duty', k, v));
  for (const [k, v] of ctx.materials) rows.push(blank('material', k, v));
  ctx.assumptions.forEach((a, i) => rows.push(blank('assumption', `assumption.${i + 1}`, a)));
  return { columns: REGISTER_COLUMNS, rows };
}
export function registerToCsv(reg, ctx, opts) { const t = registerTable(reg, ctx, opts); return [t.columns, ...t.rows].map(csvLine).join('\r\n') + '\r\n'; }

/** Markdown-safe text for a table cell, a list item or a heading: no raw HTML, no code spans, emphasis, links, headings or table breaks. */
export const mdEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/[|`*<>&[\]]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] || '\\' + c)).replace(/(^|\s)_|_(?=\s|$)/g, (m) => m.replace('_', '\\_')).replace(/^(\s*)#/, '$1\\#').replace(/\r?\n/g, ' ');
export function registerToMarkdown(reg, ctx, { title = 'Risk register', project = '', includeResolved = true } = {}) {
  const L = [`# ${title}${project ? `: ${mdEsc(project)}` : ''}`, '', `Every result is an **estimate** at most. This register ranks the flags of the durability analyses; it is not a certification and not a pass or fail. Confidence is capped by the quality of the material data used.`, ''];
  L.push(`**${reg.items.length - reg.gaps} ranked flags** (${SEVERITIES.map((s) => `${reg.counts[s]} ${s}`).join(', ')}), **${reg.gaps} data gaps**, ${reg.resolved.length} resolved. History: ${reg.revisions} revision${reg.revisions === 1 ? '' : 's'}.`, '');
  const cols = ['rank', 'status', 'source', ...FLAG_SHAPE_COLUMNS];
  const head = (g) => [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`];
  const line = (x) => { const f = x.flag; return `| ${[x.rank, x.status || '', x.source, f.id, f.mechanism, f.severity, f.body, f.where.map((v) => +Number(v).toFixed(2)).join(' '), f.metric, num(f.value), num(f.limit), num(f.margin), f.why, f.fix.text, f.confidence].map(mdEsc).join(' | ')} |`; };
  const ranked = reg.items.filter((x) => x.group === 'ranked'), gaps = reg.items.filter((x) => x.group === 'data_gap');
  L.push('## Ranked flags', '', ...(ranked.length ? [...head(), ...ranked.map(line)] : ['None.']), '');
  L.push('## DATA GAPS (missing inputs, not margins)', '', ...(gaps.length ? [...head(), ...gaps.map(line)] : ['None.']), '');
  if (includeResolved) { L.push('## Resolved', ''); if (reg.resolved.length) { L.push('| flag | source | last mechanism | last severity | last margin | resolved |', '| --- | --- | --- | --- | --- | --- |', ...reg.resolved.map((x) => `| ${[x.slim.id, x.source, x.slim.mech, x.slim.sev, num(x.slim.m), histText(x)].map(mdEsc).join(' | ')} |`)); } else L.push('None.'); L.push(''); }
  L.push('## Duty profile', '', ...ctx.duty.map(([k, v]) => `- ${mdEsc(k)}: ${mdEsc(v)}`), '', '## Material data quality', '', ...(ctx.materials.length ? ctx.materials.map(([k, v]) => `- ${mdEsc(k)}: ${mdEsc(v)}`) : ['- no bodies']), '', '## Assumptions and placeholders in force', '', ...(ctx.assumptions.length ? ctx.assumptions.map((a) => `- ${mdEsc(a)}`) : ['- none recorded']), '');
  return L.join('\n');
}

/**
 * A short, bounded digest of the register for the design loop (critic and designer): the most serious flags with mechanism, location, margin,
 * confidence, why and the suggested fix, the data gaps as one line each, never a field, a mesh, a key or the whole result.
 * `max` flags, text cut to a fixed length; the typed-ops proposal of a flag is included (cut) so the designer can send it back through applyOps.
 */
/**
 * The sentences the designer is given for a digest (see registerDigest): per flag the mechanism, where, margin, why, the suggested fix and the typed-ops
 * proposal when there is one. Whatever the designer sends back goes through applyOps (validation, locks) and stays undoable; the text says so.
 */
export function riskFindingLines(digest, { max = 6 } = {}) {
  if (!digest || !digest.flags) return [];
  const out = [];
  for (const f of digest.flags.slice(0, max)) {
    out.push(/* copy-audit:keep */ `RISK FLAG ${f.id} (mechanism ${f.mechanism.replace('_', ' ')}, ${f.severity}, confidence ${f.confidence}${f.gates ? ', FAILS THE SCORECARD' : f.severity === 'high' ? ', advisory only' : ''}) at ${f.body || 'the design'} near [${f.where_mm.join(', ')}] mm, margin ${f.margin === null ? 'n/a' : f.margin}: ${f.why} Suggested fix: ${f.fix}`
      + (f.proposal ? (f.proposal.ops ? /* copy-audit:keep */ ` Typed-ops proposal "${f.proposal.label}": ${JSON.stringify(f.proposal.ops)} (use it, adapted if needed, only through your own ops; locks and validation still apply).` : ` A typed-ops proposal "${f.proposal.label}" exists but is too long to list; ${f.proposal.note}.`) : ' There is no typed-ops proposal for it.'));
  }
  if (digest.omitted) out.push(`${digest.omitted} more risk flag(s) not listed.`);
  if (digest.data_gap_total) out.push(`${digest.data_gap_total} data gap(s) in the durability analyses (missing inputs, not margins), for example: ${digest.data_gaps.map((g) => `${g.id}: ${g.why}`).join(' | ')}`);
  return out;
}
export function registerDigest(entries, { max = 10, maxGaps = 5, opsChars = 700, withOps = true } = {}) {
  const reg = buildRegister(entries, null), cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
  const items = reg.items.filter((x) => x.group === 'ranked' && x.flag.severity !== 'info').slice(0, max).map((x) => {
    const f = x.flag, p = (f.fix.proposals || [])[0];
    return { id: f.id, source: cut(x.source, 40), mechanism: f.mechanism, severity: f.severity, confidence: f.confidence, body: cut(f.body, 40), where_mm: f.where.map((v) => Math.round(v)), margin: Number.isFinite(f.margin) ? +f.margin.toPrecision(3) : null, why: cut(f.why, 200), fix: cut(f.fix.text, 200),
      proposal: p && withOps ? { id: p.id, label: cut(p.label, 100), ...(JSON.stringify(p.ops).length <= opsChars ? { ops: p.ops } : { ops: null, note: /* copy-audit:keep */ 'the typed ops are too long to list; propose your own from the fix text' }) } : null, gates: gates(f, x.validity) };
  });
  const gaps = reg.items.filter((x) => x.group === 'data_gap').slice(0, maxGaps).map((x) => ({ id: x.flag.id, severity: x.flag.severity, why: cut(x.flag.why, 160) }));
  return { counts: reg.counts, flags: items, omitted: Math.max(0, reg.items.filter((x) => x.group === 'ranked' && x.flag.severity !== 'info').length - items.length), data_gaps: gaps, data_gap_total: reg.gaps, validity: 'estimate at most' };
}
void FLAG_COLUMNS; void flagKey;
