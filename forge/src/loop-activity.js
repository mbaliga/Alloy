// Loop activity: the chronological record behind the Loops page List view. Pure functions plus a tiny store-backed log.
// A row is one run (or one saved loop). Runs recorded before this log existed come from the shared library's history (src/loop/library.js),
// which has only an end time; rows with no time at all show as "earlier" and keep their stored order. Only summaries are kept, never a project.
export const ACT_KEY = 'loopact';
export const ACT_MAX = 100;

/** state (design-loop.js) -> the five words the list uses */
export function statusOf(state, { applied = false, running = false, ok = false } = {}) {
  if (running || state === 'RUNNING') return 'running';
  if (applied) return 'applied';
  if (state === 'FAILED_SAFE') return 'failed';
  if (state === 'CANCELLED' || (state && state.startsWith('STOPPED'))) return 'stopped';
  if (state === 'SUCCEEDED_VERIFIED' || state === 'SUCCEEDED_UNVERIFIED' || ok) return 'done';
  return state ? 'stopped' : 'done';
}

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const timeOf = (r) => num(r.startedAt) ?? num(r.endedAt) ?? num(r.at);

/** Rows from the activity log plus library history entries the log does not already cover. Returned oldest first, `seq` = stored order. */
export function buildRows(act = [], hist = [], nameOf = (id) => id) {
  const rows = [];
  for (const a of act) {
    const running = a.status === 'running';
    rows.push({ id: a.id, kind: a.kind || 'run', loopId: a.loopId, name: a.name || nameOf(a.loopId), goal: a.goal || '', startedAt: num(a.startedAt), endedAt: num(a.endedAt),
      status: a.kind === 'saved' ? 'saved' : statusOf(a.state, { applied: !!a.applied, running, ok: a.status === 'done' }), state: a.state || null, rounds: a.rounds ?? null, outcomes: a.outcomes ?? null,
      tokens: a.tokens ?? null, cost: num(a.cost), score: a.score ?? null, summary: a.summary || '', legacy: false });
  }
  // library history is newest first; an entry the log already has (same loop, ended within 3 s) is not listed twice
  const covered = (e) => act.some((a) => a.kind !== 'saved' && a.loopId === e.loopId && num(a.endedAt) != null && num(e.at) != null && Math.abs(a.endedAt - e.at) < 3000);
  const old = hist.filter((e) => !covered(e)).reverse();
  const legacy = old.map((e) => ({ id: 'h' + (num(e.at) ?? 'x') + '-' + e.loopId, kind: 'run', loopId: e.loopId, name: nameOf(e.loopId), goal: e.goal || '', startedAt: null, endedAt: num(e.at), status: statusOf(e.state, { ok: !!e.ok }), state: e.state || null,
    rounds: e.rounds ?? null, outcomes: null, tokens: e.tokens ?? null, cost: num(e.cost), score: e.score ?? null, summary: e.reason || '', legacy: true }));
  // legacy entries were recorded before the log, so they come first in stored order unless their own time says otherwise
  const all = [...legacy, ...rows];
  all.forEach((r, i) => { r.seq = i; r.t = timeOf(r); r.hasTime = r.t != null; });
  return all;
}

/** Chronological order. 'newest' (default) or 'oldest'. Rows with no time are "earlier": before every timed row, in their stored order. */
export function sortRows(rows, dir = 'newest') {
  const asc = rows.slice().sort((a, b) => (a.hasTime === b.hasTime ? (a.hasTime && a.t !== b.t ? a.t - b.t : a.seq - b.seq) : a.hasTime ? 1 : -1));
  return dir === 'oldest' ? asc : asc.reverse();
}

const pad = (n) => String(n).padStart(2, '0');
/** "Dec 4 14:05" in local time, or "earlier" when the run has no timestamp. */
export function whenLabel(t, locale) {
  if (t == null) return 'earlier';
  const d = new Date(t);
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' }) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
/** The exact local timestamp for the tooltip. */
export const whenExact = (t) => (t == null ? 'No time recorded: this run is from before runs were timestamped.' : new Date(t).toString());

/** Cost is shown only when a price was given (it is an estimate: tokens counted, not billed). */
export const costLabel = (c) => (c == null ? '' : '~$' + c.toFixed(3));

/** The one-line result for a row. */
export function resultLine(r) {
  if (r.summary) return r.summary;
  if (r.kind === 'saved') return 'Saved to the library';
  const bits = [];
  if (r.status === 'running') return 'Running…';
  if (r.rounds != null) bits.push(`${r.rounds} round${r.rounds === 1 ? '' : 's'}`);
  if (r.outcomes) bits.push(`${r.outcomes} outcome${r.outcomes === 1 ? '' : 's'}`);
  if (r.score != null) bits.push(`score ${r.score}`);
  return bits.join(', ');
}

/** Bloom setting: on unless stored as '0' (default on). */
export const bloomOn = (v) => v !== '0';

/** The log over a store ({get,set} of strings). Old 'running' rows are from a visit that ended: they read as stopped. */
export function createActivity(store, now = () => Date.now()) {
  let log = [];
  try { log = JSON.parse(store.get(ACT_KEY) || '[]'); if (!Array.isArray(log)) log = []; } catch (_) { log = []; }
  for (const a of log) if (a.status === 'running') { a.status = 'stopped'; a.state = a.state || 'CANCELLED'; a.summary = a.summary || 'Interrupted'; }
  const subs = new Set(); let n = 0;
  const save = () => { log = log.slice(-ACT_MAX); try { store.set(ACT_KEY, JSON.stringify(log)); } catch (_) { /* storage blocked: the list works for this visit */ } for (const f of subs) f(); };
  const find = (id) => log.find((a) => a.id === id);
  return {
    list: () => log.map((a) => ({ ...a })),
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    start(info) { const id = 'r' + now().toString(36) + '-' + (n++); log.push({ id, kind: 'run', status: 'running', startedAt: now(), loopId: info.loopId, name: info.name, goal: String(info.goal || '').slice(0, 200) }); save(); return id; },
    finish(id, patch) { const a = find(id); if (!a) return; Object.assign(a, patch, { endedAt: now() }); if (patch.status == null) a.status = a.applied ? 'applied' : 'done'; save(); },
    patch(id, patch) { const a = find(id); if (a) { Object.assign(a, patch); save(); } },
    saved(def) { log.push({ id: 's' + now().toString(36) + '-' + (n++), kind: 'saved', status: 'saved', startedAt: now(), endedAt: now(), loopId: def.loopId, name: def.name || def.loopId, goal: '' }); save(); },
    clear() { log = []; save(); },
  };
}
