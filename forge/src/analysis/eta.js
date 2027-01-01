// How long an analysis will take on this device, said before it starts ("about 30 s"). The first guess comes from timings measured on a
// CPU-only browser (a headless Chrome, the starter enclosure); after a run here the time it really took is remembered in this browser
// (localStorage, a per-viewer convenience) and used instead. Nothing leaves the browser. Pure apart from the optional store.

/** Seconds on a CPU-only browser for the starter-sized enclosure, by analysis id and resolution. `gpu` divides the heavy ones: that factor is a guess, not a measurement. */
const BASE = {
  'thermal-estimate': { any: 4 },
  'thermal-3d': { draft: 12, normal: 24, fine: 90 },
  airflow: { auto: 40, draft: 30, normal: 45, fine: 240 },
  structural: { draft: 12, normal: 460, fine: 1500 },
  'print-cost': { any: 3 },
};
const GPU_FACTOR = { 'thermal-3d': 0.3, airflow: 1, structural: 0.1 };

/** The resolution that "auto" turns into: the small grid without WebGPU, the normal one with it. */
export const autoQuality = (gpu) => (gpu ? 'normal' : 'draft');

export function etaSeconds({ id, quality = 'auto', gpu = false, history = null }) {
  const q = quality === 'auto' && id !== 'airflow' ? autoQuality(gpu) : quality;
  const key = `${id}|${q}|${gpu ? 'gpu' : 'cpu'}`;
  if (history && Number.isFinite(history[key]) && history[key] > 0) return { seconds: history[key], measured: true, key };
  const t = BASE[id]; if (!t) return { seconds: null, measured: false, key };
  const base = t.any ?? t[q] ?? t.normal;
  return { seconds: Math.max(1, base * (gpu ? GPU_FACTOR[id] ?? 1 : 1)), measured: false, key };
}

export function etaText(seconds, measured) {
  if (!Number.isFinite(seconds)) return '';
  const s = seconds < 10 ? Math.max(2, Math.round(seconds)) : seconds < 90 ? Math.round(seconds / 5) * 5 : null;
  const t = s !== null ? `${s} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`;
  return measured ? `~${t}` : `~${t} est.`; // measured on this device last time, or a guess from CPU timings
}

const STORE = 'alloy.eta';
export function loadHistory(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { return JSON.parse((storage && storage.getItem(STORE)) || '{}') || {}; } catch (_) { return {}; }
}
export function remember(key, seconds, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage || !key || !(seconds > 0)) return;
  try { const h = loadHistory(storage); h[key] = +seconds.toFixed(1); storage.setItem(STORE, JSON.stringify(h)); } catch (_) { /* private window: no memory, the guess is used */ }
}

/** "about 12 s left", from the fraction done and the time spent; the guess before the run until there is enough to go on. */
export function remainingText({ progress = 0, elapsed = 0, guess = null }) {
  let left = null;
  if (progress >= 0.12 && elapsed > 1.5) left = elapsed * (1 - progress) / progress;
  else if (Number.isFinite(guess)) left = Math.max(0, guess - elapsed);
  if (left === null || !Number.isFinite(left)) return 'working…';
  if (left < 3) return 'almost done';
  const t = left < 90 ? `${Math.round(left / 5) * 5 || 5} s` : left < 5400 ? `${Math.round(left / 60)} min` : `${(left / 3600).toFixed(1)} h`;
  return `~${t} left`;
}
