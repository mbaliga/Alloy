// The project settings typed into the Settings dialog: read, or refused with the reason (shown under the field; the dialog stays open).
import { CONNECTOR_DEPTH } from '../../packages/core/src/connector-depth.js';
import { DEFAULT_DENSITY } from '../../packages/core/src/tokens.js';

const clean = (s) => String(s == null ? '' : s).trim();
/** "220,220,250", "220 220 250", "220x220x250" or "220 × 220 × 250 mm" -> { value: [x, y, z] }, or { why }. */
export function readPrintVolume(text) {
  const parts = clean(text).replace(/\s*(?:mm|millimet(?:er|re)s?)\b/gi, ' ').split(/[\s,;x×*]+/i).filter(Boolean), v = parts.map(Number);
  if (parts.length !== 3 || !v.every(Number.isFinite)) return { why: 'Type three sizes in mm, like 220 220 250.' };
  if (!v.every((n) => n >= 10 && n <= 5000)) return { why: 'Each size must be 10 to 5000 mm.' };
  return { value: v };
}
const readNumber = (text, lo, hi, def, why) => { const t = clean(text), v = Number(t); return !t ? { value: def } : v >= lo && v <= hi ? { value: v } : { why }; };
export const readDensity = (text) => readNumber(clean(text).replace(',', '.'), 0.01, 25, DEFAULT_DENSITY, 'Type a density from 0.01 to 25 g/cm³.');
export const readDetail = (text) => { const r = readNumber(text, 8, 160, 48, 'Type 8 to 160 segments.'); return r.why ? r : { value: Math.round(r.value) }; };

export const readDepth = (text) => readNumber(clean(text).replace(',', '.'), 1, 60, CONNECTOR_DEPTH, 'Type a depth from 1 to 60 mm.');

/** { detail, density, connectorDepth, printVolume } as typed -> { settings, problems: { [key]: reason } }; `settings` holds only what could be read. */
export function readProjectSettings(typed) {
  const settings = {}, problems = {};
  for (const [k, read] of [['detail', readDetail], ['density', readDensity], ['connectorDepth', readDepth], ['printVolume', readPrintVolume]]) { if (k === 'connectorDepth' && !(k in typed)) continue; const r = read(typed[k]); if (r.why) problems[k] = r.why; else settings[k] = r.value; }
  return { settings, problems };
}
