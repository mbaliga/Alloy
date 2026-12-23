// Checks for organic forms, added to the scorecard by runChecks (src/checks.js) when the project has a skin, ribbon, blend or warp.
// The wall-thickness and print-volume rows already exist for every body; these add the watertight and overhang rows.
// All of them are labelled estimates and advisory: they show in the list but never decide the pass or fail verdict.
import { ORGANIC_TYPES } from './organic-types.js';
import { isWatertight, overhangEstimate } from './organic.js';

const r1 = (v) => Math.round(v * 10) / 10;

/** Rows for the bodies built by organic features. `opts.overhangDeg` (default 45) is the limit of a printable lean. */
export function organicRows(project, result, opts = {}) {
  const feats = (project.features || []).filter((f) => ORGANIC_TYPES[f.type] && !f.suppressed);
  if (!feats.length) return [];
  const names = new Set(feats.map((f) => f.body));
  const bodies = (result.bodies || []).filter((b) => names.has(b.name) || names.has('*'));
  if (!bodies.length) return [];
  const lim = opts.overhangDeg || 45;
  const rows = [];
  const open = bodies.filter((b) => { const m = b.mesh || b.view; return !(b.manifold ? b.manifold.status() === 'NoError' : true) || !isWatertight(m.idx); });
  rows.push({ id: 'organic_watertight', label: 'Organic form is a closed, watertight solid', severity: 'advisory', pass: open.length === 0,
    detail: open.length ? `${open.map((b) => b.name).join(', ')} is not watertight` : `${bodies.length} ${bodies.length === 1 ? 'body' : 'bodies'} closed`, items: open.map((b) => ({ body: b.name })) });
  let worst = { share: 0, deg: 0, body: '' };
  for (const b of bodies) {
    const m = b.mesh || b.view, o = overhangEstimate(m.pos, m.idx, lim);
    if (o.share > worst.share || !worst.body) worst = { share: o.share, deg: o.worst_deg, body: b.name };
  }
  rows.push({ id: 'organic_overhang', label: `Overhang over ${lim}° from vertical (estimate)`, severity: 'advisory', pass: worst.share <= 0.25,
    detail: `${Math.round(worst.share * 100)}% of the surface of ${worst.body} leans out more than ${lim}°, steepest ≈ ${r1(worst.deg)}° (estimate, printed upright with no supports; more than 25% will need support)`,
    estimate: Math.round(worst.share * 100) });
  return rows;
}
