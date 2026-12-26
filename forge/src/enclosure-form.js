// The "Design enclosure" form in Layers, without the page: what its fields show and what its button sends. With no enclosure yet the fields hold the starting
// values and all of them are sent. Once there is one, the fields show what it has now, and only a field the person changed is sent: a redesign never puts the
// form's own defaults in place of a style, a wall or a clearance that was asked for elsewhere.
import { fieldValue } from '../../packages/core/src/expr.js';

export const FORM_START = { style: 'monolith', clearance: '1', wall: '1.6', power: '' };
const shown = (v) => String(Math.round(v * 1000) / 1000);

/** What the fields stand at before anyone types: the enclosure's own values, or the starting ones. A value that cannot be read shows empty. */
export function formBase(P) {
  const f = ((P && P.features) || []).find((x) => x.type === 'enclosure'); if (!f) return { ...FORM_START };
  const at = (k) => { const v = fieldValue(P, f[k], NaN); return Number.isFinite(v) ? shown(v) : ''; };
  const heat = ((P.analysis && P.analysis.conditions && P.analysis.conditions.heat) || []).find((x) => x.id === 'board' && !x.assumed); // an assumed watt is not a number the person gave
  return { style: f.style || 'monolith', clearance: at('clearance'), wall: at('wall'), power: heat ? shown(heat.power_W) : '' };
}
/** The fields as shown: what was typed over what is there. */
export const formNow = (P, typed) => ({ ...formBase(P), ...typed });
/** The fields of the design_enclosure op the button sends. */
export function formOp(P, typed) {
  const base = formBase(P), has = ((P && P.features) || []).some((x) => x.type === 'enclosure'), v = formNow(P, typed), send = (k) => (has ? v[k] !== base[k] : true);
  return { ...(send('style') ? { style: v.style } : {}), ...(v.clearance !== '' && send('clearance') ? { clearance: +v.clearance } : {}), ...(v.wall !== '' && send('wall') ? { wall: +v.wall } : {}), ...(v.power !== '' && send('power') ? { power_W: +v.power } : {}) };
}
