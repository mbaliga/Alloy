// What a report says about a design besides its scorecard: its size and mass, and the heat it holds. Pure, so the app, the command line and the MCP server
// all write the same report.
import { asUsed } from '../../packages/core/src/box-lid.js';
import { originalCase } from '../../packages/core/src/assembly-design.js';
import { frameOfProject, lengthWidthHeight } from '../../packages/core/src/sides.js';
import { densityText, massOf, weightOf } from '../../packages/core/src/weight.js';
import { useWords, useOfHeat, normUse } from '../../packages/core/src/analysis/conditions.js';

/** The material and plate facts of a build, against the original case when the board came in one. */
export function sizeFacts(S, card) {
  const used = S.result ? asUsed(S.project, S.result) : null, bs = (used ? used.bodies : []).filter((b) => !b.ghost), w = weightOf(S.project, bs); // the outside size is the one it has in use, lid on
  const asm = Object.values(S.project.assets || {}).find((a) => a && a.kind === 'assembly'), oc = asm ? originalCase(asm) : null;
  let env = card && card.res && card.res.metrics && card.res.metrics.envelope_mm;
  if (!env && bs.length) { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const b of bs) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.bbox.min[k]); mx[k] = Math.max(mx[k], b.bbox.max[k]); } env = mx.map((v, k) => v - mn[k]); }
  const frame = frameOfProject(S.project), lwh = (v) => lengthWidthHeight(v, frame);
  const plastic = bs.reduce((a, b) => a + (b.volume || 0), 0);
  return { envelope_mm: lwh(env), ...(used && used.shut ? { shut: used.shut } : {}), plastic_mm3: plastic, density: w.density, density_text: w.text, mass_g: w.grams, original: oc ? { envelope_mm: lwh(oc.envelope_mm), plastic_mm3: oc.plastic_mm3 } : null,
    bodies: bs.map((b) => ({ name: b.name, size_mm: lwh(b.bbox.max.map((v, k) => v - b.bbox.min[k])), volume_mm3: b.volume || 0, mass_g: massOf(S.project, b.name, b.volume), density_text: densityText(S.project, [b.name]) })) };
}

/** The heat sources that are set on the design, each marked assumed unless the person set its power. */
export function heatFacts(P) {
  const c = (P.analysis && P.analysis.conditions) || {};
  return (c.heat || []).map((x) => { const use = useOfHeat(c, x); return { target: x.target.pcb != null ? `board part ${x.target.pcb}` : `body ${x.target.body}`, power_W: x.power_W, assumed: !!x.assumed, ...(normUse(use) ? { use: useWords(use), useAssumed: !!(use || {}).assumed } : {}) }; });
}
