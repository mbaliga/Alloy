// Per-flag history across design revisions (docs/EXTENSIONS_SPEC.md section 4A, A6e).
//
// WHAT A REVISION IS. A revision is an analysis run on one document state. The state is named by `docHash(P)`: a hash of the design
// (params, features, bodies, pcb, settings, joints, analysis setup minus the scorecard thresholds, extension data), never of the history
// itself, the project name, or display-only toggles (a hidden body). When an analysis that carries risk flags finishes a run THE USER
// STARTED (the Analyze pane's Run, which the host passes to `record_risk_revision`), its flags are recorded under the hash of the state it ran
// on: a second analysis on the same state joins the same revision, a run on a changed state opens the next revision. Nothing is ever run to
// fill the history: a revision holds exactly the analyses someone ran, and says which (`analyses`). A flag is only called resolved by an
// analysis that RAN on a later revision and no longer raised it, so a package that was not re-run never "fixes" its flags by silence.
//
// FLAG IDENTITY. `flagKey(analysis, flag)` = analysis key | mechanism | body | id stem. The ids the A6 packages emit already name the
// thing (a joint id, a body, a part, a pulse: `fatigue:Shell`, `shock:stress:recoil`, `preload` at joint J1 ...), so the id is the identity.
// Limits: (1) an id that carries an ordinal (`resonance:mode3:psd`) is not stable when a fix moves the modes, so the ordinal is replaced
// by a 5 mm location bucket of `where` (the same resonance stays one flag unless it moves to another bucket: then it reads as one
// resolved and one new); (2) renaming a body or joint makes every flag of it new; (3) two flags with the same key in one run get #2, #3 in
// order of appearance. The key is never shown as a claim that two flags are physically the same crack: it is a bookkeeping rule.
//
// STORAGE. `P.risk = { v: 1, next, revisions: [...] }`, written only through the typed ops `record_risk_revision` and `clear_risk_history`
// (model.js), validated here, bounded (MAX_REVISIONS, MAX_FLAGS_PER_REVISION, MAX_BYTES; the oldest revisions go first), saved with the
// project, restored by undo. Only a slim copy of each flag is kept (key, ids, severity, margin, confidence, where), never the fix or the text.

export const RISK_LOG_VERSION = 1;
export const MAX_REVISIONS = 24;
export const MAX_FLAGS_PER_REVISION = 160;
export const MAX_ANALYSES_PER_REVISION = 16;
export const MAX_BYTES = 200000;
export const STATUSES = ['new', 'open', 'worsened', 'improved', 'resolved', 'unknown']; // unknown: a revision was cut or older runs were dropped, so the history cannot say
export const TREND_TOLERANCE = 0.05; // a margin that moves by more than 5 % (relative) is improved or worsened; inside it the flag is open
const SEV = ['high', 'medium', 'low', 'info'];
const MECH = ['preload_loss', 'self_loosening', 'creep', 'fatigue', 'resonance', 'shock', 'thermal_cycling', 'moisture', 'data_gap'];
const BUCKET_MM = 5;

export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
/** A 53-bit string hash (cyrb53), as 14 hex digits. A name for a state, not a security measure. */
export function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** The state a run belongs to. Excludes the history, the name, the scorecard thresholds and display toggles; assets by name, size and box only (never bytes). */
export function docHash(P) {
  P = P || {};
  const an = P.analysis || {}, cond = { ...(an.conditions || {}) }; delete cond.limits;
  const bodies = Object.fromEntries(Object.entries(P.bodies || {}).map(([k, b]) => { const c = { ...(b || {}) }; delete c.hidden; return [k, c]; }));
  const assets = Object.fromEntries(Object.entries(P.assets || {}).map(([k, a]) => [k, a && { name: a.name, kind: a.kind, tris: a.tris, bbox: a.bbox, parts: Array.isArray(a.parts) ? a.parts.map((p) => [p.name, p.tag, p.deleted, p.offset, p.rot]) : undefined }]));
  return hash53(stableStringify({ params: P.params, features: P.features, bodies, assets, pcb: P.pcb, settings: P.settings, joints: P.joints, analysis: { materials: an.materials, conditions: cond }, ext: P.ext, extensions: (P.extensions || []).map((e) => [e.id, e.enabled, e.version]) }));
}

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
/** The identity of a flag within the project (see the header for the rule and its limits). */
export function flagKey(analysis, f) {
  const stem = String(f.id).replace(/mode\d+/g, 'mode*'), ordinal = stem !== f.id;
  const where = ordinal && Array.isArray(f.where) ? '@' + f.where.map((v) => Math.round(v / BUCKET_MM) * BUCKET_MM).join(',') : '';
  return `${analysis}|${f.mechanism}|${f.body || ''}|${stem}${where}`.slice(0, 220);
}
/** The part of a flag the history keeps. */
export function slimFlag(analysis, f, key = flagKey(analysis, f)) {
  const m = Number.isFinite(f.margin) ? +Number(f.margin).toPrecision(5) : null;
  return { k: key, a: analysis, id: clean(f.id, 80), mech: f.mechanism, sev: f.severity, body: clean(f.body, 60), m, c: f.confidence, w: Array.isArray(f.where) ? f.where.map((v) => +Number(v).toFixed(2)) : null };
}
export function slimFlags(analysis, flags) {
  const seen = new Map();
  return flags.map((f) => { const base = flagKey(analysis, f), n = (seen.get(base) || 0) + 1; seen.set(base, n); return slimFlag(analysis, f, n === 1 ? base : `${base}#${n}`); });
}

export const emptyRiskLog = () => ({ v: RISK_LOG_VERSION, next: 1, revisions: [] });

export function validateRiskLog(log) {
  const bad = (m) => { throw new Error(`invalid risk history: ${m}`); };
  if (!log || typeof log !== 'object' || Array.isArray(log)) bad('not an object');
  if (log.v !== RISK_LOG_VERSION) bad(`v must be ${RISK_LOG_VERSION}`);
  if (!Number.isInteger(log.next) || log.next < 1) bad('next');
  if (log.trimmed !== undefined && log.trimmed !== true) bad('trimmed');
  if (!Array.isArray(log.revisions) || log.revisions.length > MAX_REVISIONS) bad(`revisions must be a list of at most ${MAX_REVISIONS}`);
  let last = 0;
  for (const r of log.revisions) {
    if (!r || typeof r !== 'object') bad('revision');
    if (!Number.isInteger(r.n) || r.n <= last || r.n >= log.next) bad('revision numbers must increase and stay below next');
    last = r.n;
    if (typeof r.hash !== 'string' || !/^[0-9a-f]{14}$/.test(r.hash)) bad('revision hash');
    if (r.t != null && (!Number.isFinite(r.t) || r.t < 0)) bad('revision time');
    if (r.after != null && typeof r.after !== 'string') bad('after');
    if (!Array.isArray(r.analyses) || r.analyses.length > MAX_ANALYSES_PER_REVISION) bad('analyses');
    for (const a of r.analyses) if (!a || typeof a.key !== 'string' || !/^[\w.:/-]{1,120}$/.test(a.key) || !['validated', 'estimate', 'experimental'].includes(a.validity)) bad('analysis entry {key, validity}');
    if (!Array.isArray(r.flags) || r.flags.length > MAX_FLAGS_PER_REVISION) bad(`flags must be a list of at most ${MAX_FLAGS_PER_REVISION}`);
    const keys = new Set(r.analyses.map((a) => a.key)), seen = new Set();
    for (const f of r.flags) {
      if (!f || typeof f.k !== 'string' || !f.k || f.k.length > 240) bad('flag key');
      if (seen.has(f.k)) bad(`duplicate flag key "${f.k}" in revision ${r.n}`); seen.add(f.k);
      if (!keys.has(f.a)) bad(`flag "${f.k}" names an analysis that is not in revision ${r.n}`);
      if (!MECH.includes(f.mech)) bad('flag mechanism'); if (!SEV.includes(f.sev)) bad('flag severity'); if (!['low', 'medium', 'high'].includes(f.c)) bad('flag confidence');
      if (!(f.m === null || Number.isFinite(f.m))) bad('flag margin'); if (typeof f.id !== 'string' || typeof f.body !== 'string') bad('flag id/body');
      if (!(Array.isArray(f.w) && f.w.length === 3 && f.w.every(Number.isFinite))) bad('flag where');
    }
  }
  if (JSON.stringify(log).length > MAX_BYTES * 1.05) bad(`larger than ${MAX_BYTES} bytes`);
  return log;
}

/**
 * Record one analysis run. `rec` = { hash, t?, after?, analysis: { key, label?, validity }, flags: full risk flags }. Returns a NEW log (never mutates).
 * Same hash as the latest revision: the analysis joins it (its earlier flags in that revision are replaced). Otherwise a new revision opens.
 */
export function recordRevision(log, rec) {
  const L = JSON.parse(JSON.stringify(log && log.v ? log : emptyRiskLog()));
  const bad = (m) => { throw new Error(`cannot record the risk revision: ${m}`); };
  if (!rec || typeof rec.hash !== 'string' || !/^[0-9a-f]{14}$/.test(rec.hash)) bad('hash must be the state hash of the document');
  const a = rec.analysis; if (!a || typeof a.key !== 'string' || !/^[\w.:/-]{1,120}$/.test(a.key) || !['validated', 'estimate', 'experimental'].includes(a.validity)) bad('analysis needs { key, validity }');
  if (!Array.isArray(rec.flags)) bad('flags must be a list');
  for (const f of rec.flags) if (!f || typeof f.id !== 'string' || !MECH.includes(f.mechanism) || !SEV.includes(f.severity) || !['low', 'medium', 'high'].includes(f.confidence)) bad('each flag needs id, mechanism, severity and confidence');
  // A flag with no valid location is never given a default one: it is left out of the record and the revision is marked cut, so its absence is "not recorded", never "resolved".
  const slimAll = slimFlags(a.key, rec.flags), slim = slimAll.filter((s) => Array.isArray(s.w) && s.w.length === 3 && s.w.every(Number.isFinite)), skipped = slimAll.length - slim.length;
  let rev = L.revisions[L.revisions.length - 1];
  if (rev && rev.hash === rec.hash) {
    rev.analyses = rev.analyses.filter((x) => x.key !== a.key); rev.flags = rev.flags.filter((f) => f.a !== a.key);
    if (rec.t != null) rev.t = rec.t;
  } else {
    rev = { n: L.next++, hash: rec.hash, t: rec.t != null ? rec.t : null, after: rec.after ? clean(rec.after, 120) : null, analyses: [], flags: [] };
    L.revisions.push(rev);
  }
  rev.analyses.push({ key: a.key, validity: a.validity }); rev.flags.push(...slim); if (skipped) rev.cut = true;
  if (rev.analyses.length > MAX_ANALYSES_PER_REVISION) bad('too many analyses in one revision');
  if (rev.flags.length > MAX_FLAGS_PER_REVISION) { // keep the most serious; the revision says it was cut
    const rank = (f) => SEV.indexOf(f.sev); rev.flags = rev.flags.map((f, i) => ({ f, i })).sort((x, y) => rank(x.f) - rank(y.f) || x.i - y.i).slice(0, MAX_FLAGS_PER_REVISION).sort((x, y) => x.i - y.i).map((x) => x.f); rev.cut = true;
  }
  while (L.revisions.length > MAX_REVISIONS) { L.revisions.shift(); L.trimmed = true; }
  while (L.revisions.length > 1 && JSON.stringify(L).length > MAX_BYTES) { L.revisions.shift(); L.trimmed = true; } // older runs were dropped: a flag first seen now may not be new
  return validateRiskLog(L);
}

/**
 * Status of every flag identity across the recorded revisions. For each analysis that ran in the log, its LATEST run decides: a flag it raised is
 * new (not raised by the run before it), open, worsened or improved (margin moved by more than TREND_TOLERANCE, or severity changed) against that run
 * before it; a flag an earlier run raised and the latest run did not is resolved (`resolved_n`, and `resolved_after`: the change recorded just
 * before the run that no longer raised it, when known). `reopened` marks a flag that came back after being resolved.
 * Returns { revisions, latest, items: [{ key, analysis, id, mechanism, body, status, trend: [{ n, margin, severity }], first_n, last_n, resolved_n, resolved_after, reopened, slim }] }.
 */
export function historyOf(log) {
  const revs = (log && log.revisions) || [], runs = new Map(), table = new Map();
  for (const r of revs) {
    for (const an of r.analyses) (runs.get(an.key) || runs.set(an.key, []).get(an.key)).push(r);
    for (const f of r.flags) (table.get(f.k) || table.set(f.k, []).get(f.k)).push({ n: r.n, f });
  }
  const items = [];
  for (const [key, seen] of table) {
    const a = seen[0].f.a, ar = runs.get(a) || [], latest = ar[ar.length - 1], present = new Set(seen.map((s) => s.n));
    const lastSeen = seen[seen.length - 1], flagged = present.has(latest.n);
    const trend = seen.slice(-6).map((s) => ({ n: s.n, margin: s.f.m, severity: s.f.sev }));
    let status, resolved_n = null, resolved_after = null;
    const idx = ar.findIndex((r) => r.n === latest.n), prevRun = idx > 0 ? ar[idx - 1] : null;
    const before = ar.filter((r) => r.n < latest.n && present.has(r.n)), gapBefore = flagged && before.length && prevRun && !present.has(prevRun.n);
    const reopened = flagged && !!gapBefore;
    const earliestKept = !prevRun && log.trimmed && ar[0].n === revs[0].n; // older runs of this analysis may have been dropped for size
    if (!flagged && latest.cut) status = 'unknown'; // the latest run's record was cut: its silence on this flag proves nothing
    else if (flagged && prevRun && !present.has(prevRun.n) && prevRun.cut) status = 'unknown'; // the earlier run's record was cut: this flag may have been in it
    else if (flagged && earliestKept) status = 'unknown';
    else if (!flagged) {
      status = 'resolved'; const after = ar.find((r) => r.n > lastSeen.n); resolved_n = after ? after.n : null; resolved_after = after && after.after ? after.after : null;
    } else if (!prevRun || !present.has(prevRun.n)) status = 'new';
    else {
      const prev = seen.find((s) => s.n === prevRun.n).f, cur = lastSeen.f;
      const sr = (s) => SEV.indexOf(s);
      if (sr(cur.sev) < sr(prev.sev)) status = 'worsened';
      else if (sr(cur.sev) > sr(prev.sev)) status = 'improved';
      else if (prev.m != null && cur.m != null) { const rel = (cur.m - prev.m) / Math.max(Math.abs(prev.m), 1e-9); status = rel < -TREND_TOLERANCE ? 'worsened' : rel > TREND_TOLERANCE ? 'improved' : 'open'; }
      else status = 'open';
    }
    items.push({ key, analysis: a, id: lastSeen.f.id, mechanism: lastSeen.f.mech, body: lastSeen.f.body, status, trend, first_n: seen[0].n, last_n: lastSeen.n, resolved_n, resolved_after, reopened, slim: lastSeen.f });
  }
  return { revisions: revs.length, latest: revs.length ? revs[revs.length - 1].n : 0, items };
}

/** One word and a short text for a status, for tables and the pane. */
export function statusText(it) {
  const t = (it.trend || []).filter((x) => x.margin != null).map((x) => x.margin);
  const tr = t.length > 1 ? ` (margin ${t.map((v) => +v.toPrecision(3)).join(' → ')})` : '';
  if (it.status === 'unknown') return 'not recorded (a revision was cut or older runs were dropped, so the history cannot say whether this flag is new or resolved)';
  if (it.status === 'resolved') return `resolved${it.resolved_n ? ` at revision ${it.resolved_n}` : ''}${it.resolved_after ? ` after "${it.resolved_after}"` : ''}${String(it.key).includes('@') ? ' (a mode flag is identified by its location: it may have moved to another location rather than been fixed)' : ''}`;
  const sv = (it.trend || []).slice(-2), sevChange = sv.length === 2 && sv[0].severity !== sv[1].severity ? `, severity ${sv[0].severity} → ${sv[1].severity}` : '';
  return `${it.status}${it.reopened ? ' (came back)' : ''}${tr}${sevChange}`;
}
