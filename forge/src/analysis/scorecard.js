// The report's scorecard must never say NOT RUN for an analysis that has a stored result. A check row says "not run yet" when no result is stored
// for the design as it is now; this fills those rows from the latest stored result of the same analysis (marked when the design changed since)
// or, for the two heat analyses, from the other one, labelled by name (a Heat 3D result fills the Heat rows). "Not run yet" stays only when
// neither exists. Pure; the report gathers `declared`, `lastResult` and `fresh` from the analysis runner.
import { compare, limitDetail } from './result.js';
import { flagRows } from './risk.js';

const NOT_RUN = /not run yet/i;
const SIBLING = { 'thermal-estimate': 'thermal-3d', 'thermal-3d': 'thermal-estimate' };
const CHECK_OF = { 'thermal-estimate': { 'max-component-temp': 'max-temp', 'max-outer-temp': 'max-outer-temp' }, 'thermal-3d': { 'max-temp': 'max-component-temp', 'max-outer-temp': 'max-outer-temp' } };
const NAME = { 'thermal-estimate': 'Heat (estimate)', 'thermal-3d': 'Heat 3D' };

/**
 * card: { checks, passed, failed } as the scorecard builds it. declared: [{ ext, item }]. lastResult(ext, id) -> result | null.
 * fresh: Set of result ids (`<ext>/<analysis>`) that match the current design (undefined: every result counts as fresh). limits: user limits by check key.
 */
export function fillNotRun(card, { declared, lastResult, fresh, limits = {} }) {
  if (!card || !Array.isArray(card.checks)) return card;
  const find = (ext, id) => declared.find((d) => d.ext === ext && d.item.id === id);
  const isFresh = (ext, id) => !fresh || fresh.has(`${ext}/${id}`);
  const rowFrom = (row, d, c, res, how) => {
    const m = (res.summary || []).find((s) => s.metric === c.metric);
    if (!m || typeof m.value !== 'number' || res.invalid || (res.na || []).includes(c.id)) return null;
    const key = `${d.ext}:${d.item.id}:${c.id}`, limit = limits[key] ?? c.limit, pass = compare(m.value, c.op, limit), stale = !isFresh(d.ext, d.item.id);
    const detail = `${limitDetail(c.metric, m.value, m.unit, c.op, limit, c.unit)} · ${res.validity}${how ? ` · from ${how}` : ''}${stale ? ' · an earlier run: the design changed since, run it again' : ''}`.replace(/\s+/g, ' ');
    return { ...row, pass, severity: res.validity === 'experimental' || stale ? 'advisory' : 'hard', validity: res.validity, detail, ...(how ? { label: `${row.label} (${how})` } : {}), filled: how || 'last run' };
  };
  const checks = card.checks.flatMap((row) => {
    if (row.pass || !NOT_RUN.test(row.detail || '')) return row;
    const [ext, aid, cid] = String(row.id || '').split(':'); if (!ext || !aid || !cid) return row;
    const d = find(ext, aid);
    if (d && cid === 'risk' && d.item.flags) { // a risk-flag row (Fatigue): the stored result's flags, as the runner would list them now
      const res = lastResult(ext, aid); if (!res) return row;
      if (res.invalid) return { ...row, detail: `not a valid result: ${res.invalid}`, validity: res.validity || row.validity, filled: 'last run' };
      const stale = !isFresh(ext, aid);
      return flagRows(res, { ext, analysis: aid, label: d.item.label || row.label.replace(/: risk flags$/, '') }).map((x) => ({ ...x, filled: 'last run', ...(stale ? { severity: 'advisory', detail: `${x.detail} · an earlier run: the design changed since, run it again` } : {}) }));
    }
    const c = d && (d.item.checks || []).find((x) => x.id === cid); if (!d || !c) return row;
    const own = lastResult(ext, aid), a = own && rowFrom(row, d, c, own, null); if (a) return a;
    const sib = SIBLING[aid], sd = sib && declared.find((x) => x.item.id === sib);
    if (sd) { const sres = lastResult(sd.ext, sd.item.id), sc = sres && (sd.item.checks || []).find((x) => x.id === (CHECK_OF[aid] || {})[cid]); const b = sc && rowFrom(row, sd, sc, sres, NAME[sib]); if (b) return b; }
    if (own) { // it ran, but this check has no number from it: never "not run" next to its result
      if ((own.na || []).includes(c.id)) return [];
      return { ...row, detail: own.invalid ? `not a valid result: ${own.invalid}` : `the result has no metric "${c.metric}"`, validity: own.validity || row.validity, filled: 'last run' };
    }
    return row;
  });
  const filled = checks.filter((c) => c.filled), ids = new Set(filled.map((c) => c.id)), failed = [...(card.failed || []).filter((f) => !ids.has(f)), ...filled.filter((c) => c.severity === 'hard' && !c.pass).map((c) => c.id)];
  return { ...card, checks, failed, passed: failed.length === 0 };
}

