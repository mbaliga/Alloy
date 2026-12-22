// The one lever the compact reply can pull on its own: the tallest part, when its size is an assumption (the starter's GPIO header footprint,
// 8.5 mm of the 10.1 mm part height). Pure functions, no DOM: the reply says so plainly, measures what dropping it would save (from the parts, no
// build) and offers the typed ops (delete_part, then the same design again) behind a one-tap chip. Undo takes both back in one step.
import { applyOps } from '../../packages/core/src/model.js';
import { compactState } from '../../packages/core/src/compact.js';
import { limitingParts } from '../../packages/core/templates/pcb-enclosure/compact.js';
import { partLabel } from '../../packages/core/src/labels.js';

const r1 = (v) => Math.round(v * 10) / 10;
const ASSUMED = /assumed|footprint/i;

/** The tallest part of the enclosure's board and whether its size is assumed: { asset, part, name, label, height_mm, total_mm, assumed } | null. */
export function tallestPart(P) {
  const st = compactState(P); if (!st || !P.pcb) return null;
  let L; try { L = limitingParts(P.pcb); } catch (_) { return null; }
  if (!L || !L.tall) return null;
  const comp = (P.pcb.components || []).find((c) => c.name === L.tall.name); if (!comp || comp.source == null || comp.part == null) return null;
  const a = P.assets && P.assets[comp.source], part = a && a.parts && a.parts[comp.part]; if (!part || part.deleted) return null;
  const box = comp.box || []; const own = Number.isFinite(box[3] - box[2]) ? box[3] - box[2] : null;
  const total = L.low ? L.tall.v - L.low.v : null;
  const pl = partLabel(part.name);
  return { asset: comp.source, part: comp.part, name: part.name, label: pl.text, title: pl.title, height_mm: own == null ? null : r1(own), total_mm: total == null ? null : r1(total), assumed: ASSUMED.test(part.name) };
}

/**
 * What dropping the tallest assumed part gives, predicted from the parts: { ...tallestPart, ops, now_cm3, then_cm3, saving_cm3, now_mm, then_mm } or null
 * when the tallest part is not assumed, there is no compact level to compare, or the design cannot be redone without it.
 */
export function withoutTallest(P) {
  const t = tallestPart(P), st = compactState(P);
  if (!t || !t.assumed || !st || !st.meta || !st.meta.predicted_cm3 || st.level < 1) return null;
  const ops = [{ op: 'delete_part', asset: t.asset, part: t.part }, { op: 'design_enclosure', asset: t.asset }];
  try {
    const r = applyOps(P, ops, { actor: 'user' }), m = compactState(r.project).meta;
    const now = st.meta.predicted_cm3, then = m.predicted_cm3;
    if (!(then < now)) return null;
    return { ...t, ops, now_cm3: now, then_cm3: then, saving_cm3: r1(now - then), now_mm: st.meta.predicted_mm, then_mm: m.predicted_mm };
  } catch (_) { return null; }
}

/** "GPIO_HEADER" -> "GPIO header": short all-caps words (GPIO, USB) stay, the rest is lower-case. */
export const nice = (name) => String(name || '').replace(/\s*\(.*$/, '').replace(/_+/g, ' ').trim().split(' ').map((w) => (w.length <= 4 && w === w.toUpperCase() ? w : w.toLowerCase())).join(' ');
const short = (t) => (/header/i.test(t.name) ? 'the header' : nice(t.name));
/** The plain sentence for the reply: which part is tallest, that its size is assumed, and the saving as a number. */
export function assumedTallText(w) {
  return `Tallest part: ${/header/i.test(w.name) ? 'the ' + nice(w.name) : nice(w.name)} (${w.height_mm} mm of ${w.total_mm} mm). Its size is assumed, not measured. Without it the case is about ${w.saving_cm3.toFixed(1)} cm3 smaller (${w.now_cm3.toFixed(1)} to ${w.then_cm3.toFixed(1)} cm3, ${w.then_mm.join(' x ')} mm). Tap "Without ${short(w)}" to try it; Undo brings it back.`;
}
export const chipLabel = (w) => `Without ${short(w)}`;
