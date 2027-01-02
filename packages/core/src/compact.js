// Compaction of the fitted enclosure, as the document and the prompt see it: levels, the numbers behind a level, what to say about them,
// and the ladder that steps down when the exact check fails. Pure functions (Node-testable); the geometry itself is in
// templates/pcb-enclosure/compact.js.
//
//   level 0 normal     today's enclosure (stock reserves, 1.6 mm wall, 0.3 mm clearance unless asked otherwise)
//   level 1 compact    1.2 mm walls, 0.2 mm clearance, margins from the parts: every wall that hugs a part keeps its full thickness
//   level 2 tightest   the smallest this board allows: walls that hug a part are 1.05 mm (the exact check accepts 1.0), corners and
//                      chamfers shrink as far as the geometry needs
import { envelopeOf, limitingParts, LEVEL_NAMES, CHECK_WALL, EPS } from '../templates/pcb-enclosure/compact.js';
import { CLAM } from '../templates/pcb-enclosure/clamshell.js';
import { SLIDE } from '../templates/pcb-enclosure/slide.js';
import { fieldValue } from './expr.js';
import { lengthWidthHeight as lwh } from './sides.js';

export { LEVEL_NAMES };
export const LEVEL_DEFAULTS = [{ wall: 1.6, clearance: 0.3 }, { wall: 1.2, clearance: 0.2 }, { wall: 1.2, clearance: 0.2 }];
/** The ways of closing a case that need walls of their own: no level of compaction fits them, so all that makes one smaller is a tighter fit round the parts (and a wall that was made thicker). */
export const TWO_PART_WALL = { clamshell: CLAM.minWall, snap: CLAM.minWall, slide: SLIDE.minWall }, TIGHT_FIT = LEVEL_DEFAULTS[1].clearance;
const NAMES = { 0: 'normal', 1: 'compact', 2: 'super compact' };
export const levelLabel = (l) => NAMES[l] || String(l);

/** A level from a number or a word: 0 | 1 | 2, or null when it is not one. */
export function levelOf(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+$/.test(String(v))) { const n = Number(v); return n === 0 || n === 1 || n === 2 ? n : null; }
  const t = String(v).toLowerCase();
  if (/^(normal|default|standard|roomy)$/.test(t)) return 0;
  if (/^(compact|small|tight)$/.test(t)) return 1;
  if (/^(tightest|super|super[- ]compact|ultra|smallest|minimal|minimum)$/.test(t)) return 2;
  return null;
}

const enclosureOf = (P) => (P && P.features || []).find((f) => f.type === 'enclosure');
/** What the enclosure in a document says about its compaction: { level, limit, ... } or null when there is no enclosure. */
export function compactState(P) {
  const f = enclosureOf(P); if (!f) return null;
  const c = f.spec && f.spec.compact, arch = f.architecture || 'sleeve', wall = fieldValue(P, f.wall, 1.6), clearance = fieldValue(P, f.clearance, 0.3), least = TWO_PART_WALL[arch], limit = c && c.limit ? c.limit : null, asked = (f.spec && f.spec.asked) || {};
  const level = c ? c.level : 0, two = least != null; // step, top: how tight it is now and how tight it can be, in steps of "smaller"; a two-part case has one, its fit
  return { feature: f, level, limit, meta: c || null, style: f.style, wall, clearance, arch, two, leastWall: least ?? 1.2, sized: [asked.length, asked.width, asked.height].some((v) => v != null),
    step: two ? +(clearance <= TIGHT_FIT + 1e-9 && wall <= least + 1e-9) : level, top: two ? Math.min(1, limit ? limit.level - 1 : 1) : limit ? Math.max(0, limit.level - 1) : 2 };
}
/** The highest level this board reached on the exact check: 2, or one below the level that failed. */
export const maxLevel = (st) => (st && st.limit ? Math.max(0, st.limit.level - 1) : 2);
const KIND = { clamshell: 'two halves with screws', snap: 'a snap-fit case', slide: 'a case with a sliding lid' };
/** Why a two-part case gets no smaller, and the size of the case that does. '' for a case with an end cap. */
export function twoPartFloor(st) {
  if (!st || !st.two) return ''; const t = KIND[st.arch], m = st.meta, many = st.arch === 'clamshell';
  return `${t[0].toUpperCase() + t.slice(1)} ${many ? 'are' : 'is'} as small as ${many ? 'they get' : 'it gets'}: ${many ? 'their' : 'its'} walls must be ${st.leastWall} mm.${m && m.floor_mm ? ` A case with an end cap can be ${m.floor_mm.map((v) => r1(v)).join(' × ')} mm: say "one-piece case, super compact".` : ''}`;
}

const r1 = (v) => Math.round(v * 10) / 10;
const cm3Of = (mm) => mm[0] * mm[1] * mm[2] / 1000;

/**
 * The numbers a level stands on, from the parts alone: the envelope it gives (no build), the smallest envelope this board allows at
 * the same wall and clearance (level 2), and what sets each size.
 */
export function compactMeta(pcb, { level, wall, clearance, style, screws = false, fastener = 'M2' }) {
  const here = envelopeOf(pcb, { wall, clearance, level: Math.max(level, 1), screws, fastener, style });
  const flo = envelopeOf(pcb, { wall: Math.min(wall, 1.2), clearance, level: 2, screws: !!screws, fastener, style: 'monolith' });
  const withScrews = screws ? here : envelopeOf(pcb, { wall, clearance, level: Math.max(level, 1), screws: true, fastener, style });
  const lim = limitingParts(pcb), p = here.plan;
  return {
    level, wall, clearance, screws: !!screws && level > 0,
    minWall: level >= 2 ? p.minWall : level === 1 ? p.minWall : wall,
    margin_mm: level > 0 ? { side: p.mz, bottom: p.mb, top: p.mt } : null,
    corner_radius_mm: level > 0 ? [p.rb, p.rt] : null,
    nose_mm: level > 0 ? p.nose : 12,
    predicted_mm: level > 0 ? here.mm : null, predicted_cm3: level > 0 ? here.cm3 : null,
    floor_mm: flo.mm, floor_cm3: flo.cm3, floor_wall: flo.plan.minWall,
    limits: lim, screw_cost_mm: r1(withScrews.mm[1] - here.mm[1]),
  };
}

/** A part name as words: "M3_LONG_BOLT" -> "M3 long bolt" (a size like M3 or 0805 keeps its case). */
const words = (n) => String(n).replace(/_+/g, ' ').trim().split(/\s+/).map((w) => (/^[a-z]?\d/i.test(w) ? w.toUpperCase() : w.toLowerCase())).join(' ');
/**
 * What the width measures: the part at each side ("the M3 long bolt and nut" when both sides are one bolt and its nut, "the board" when one part
 * spans it). Older documents without the two sides name the part farthest from the middle, as before.
 */
function widthBy(L, name) {
  if (!L.side0 || !L.side1) return name(L.width);
  let a = words(name(L.side0)), b = words(name(L.side1)); if (b.split(' ').length > a.split(' ').length) [a, b] = [b, a]; // the longer name leads: "the M3 long bolt and nut"
  const art = (t) => (/^(part \d|\d)/i.test(t) ? t : 'the ' + t);
  if (a === b) return art(a);
  const x = a.split(' '), y = b.split(' '); let k = 0; while (k < x.length - 1 && k < y.length - 1 && x[k] === y[k]) k++;
  return k ? `${art(a)} and ${y.slice(k).join(' ')}` : `${art(a)} and ${art(b)}`;
}
/** What limits a level: the parts that set each size, the wall floor, the clearance, the cap. */
export function limitsText(meta, pcb) {
  const L = meta.limits || limitingParts(pcb), bits = [];
  const name = (o) => (o && o.name ? String(o.name).replace(/\s*\(.*$/, '').replace(/ assumed.*$/, '').replace(/ footprint$/, '') : '');
  const h = L.tall && L.low ? r1(L.tall.v - L.low.v) : null;
  const len = L.front && L.rear ? r1(L.rear.v - L.front.v) : null;
  const wid = L.width ? r1(2 * L.width.v) : null;
  const ends = L.front && L.rear && name(L.front) !== name(L.rear) ? `${name(L.front)} to ${name(L.rear)}` : name(L.front);
  bits.push(`Length: parts (${ends}, ${len} mm) plus ${r1(meta.wall + meta.clearance)} mm wall and clearance per end. Width is ${widthBy(L, name)} (${wid} mm) plus walls. Height is ${name(L.tall)}, the tallest part (${h} mm), plus walls.`);
  if (meta.level > 0) bits.push(`Walls are ${meta.wall} mm, the thinnest that prints.${meta.level >= 2 ? ` Next to a part: ${meta.minWall} mm, near the exact check's ${CHECK_WALL} mm limit.` : ''} Clearance is ${meta.clearance} mm.`);
  else bits.push(`Walls are ${meta.wall} mm with ${meta.clearance} mm clearance. Cradle rails and an air gap add room.`);
  if (meta.level > 0 && !meta.screws) bits.push(`No room for screw bosses, so the cap is a push fit. Say "with screws" to restore them (about ${meta.screw_cost_mm} mm taller).`);
  if (meta.level > 0) bits.push('Not checked for heat or strength yet: run the heat analysis before printing.');
  return bits.join(' ');
}

/**
 * What to say after a design has stood the exact check: the envelope that was built against the floor for this board.
 * `env` = [L, H, W] from the exact scorecard (metrics.envelope_mm). Returns { head, limits, text }.
 */
export function reportParts(meta, env, pcb) {
  if (!meta || !env) return { head: '', limits: '', text: '' };
  const cm3 = cm3Of(env), fl = meta.floor_cm3, over = fl ? (cm3 / fl - 1) * 100 : 0;
  const size = `${lwh(env).map((v) => r1(v)).join(' x ')} mm (${(Math.round(cm3 * 10) / 10).toFixed(1)} cm3)`;
  const rel = over < 0.5 ? 'this is that size' : `you are ${Math.round(over)}% above it`;
  const hint = over < 0.5 || meta.level >= 2 || meta.two ? '' : meta.level === 0 ? ' Say "compact" or "super compact" to tighten it.' : ' Say "even smaller" to tighten it.';
  const head = `Envelope ${size}. ${meta.two ? 'A case with an end cap could be' : 'Smallest under Forge\'s rules:'} about ${fl.toFixed(1)} cm3 (${lwh(meta.floor_mm).join(' x ')} mm; ${Math.min(meta.wall, 1.2)} mm walls, ${meta.clearance} mm clearance)${meta.two ? '' : `, ${rel}`}.${hint}`;
  const limits = limitsText(meta, pcb);
  return { head, limits, text: `${head} What limits it: ${limits}` };
}
export const reportText = (meta, env, pcb) => reportParts(meta, env, pcb).text;

/**
 * What "smallest" stands on and how to go past it: Forge's own rules (clearance and wall, by number), what each lever would give on this
 * board (from the parts, no build), and what each costs. The floor is a product of these rules, not of physics, and the reply says so.
 */
export function leversText(P) {
  const st = compactState(P); if (!st || !st.meta) return '';
  const m = st.meta, w = Math.min(st.wall || m.wall, 1.2), c = Number.isFinite(st.clearance) ? st.clearance : m.clearance, pcb = P.pcb || {};
  const at = (clearance) => { try { return envelopeOf(pcb, { wall: w, clearance, level: 2, screws: !!m.screws, fastener: 'M2', style: 'monolith' }); } catch (_) { return null; } };
  const sz = (e) => `${lwh(e.mm).join(' x ')} mm (${e.cm3.toFixed(1)} cm3)`;
  const bits = [`That is the minimum under Forge's rules, not a physical minimum. It uses ${c} mm clearance and ${w} mm walls; the exact check keeps ${CHECK_WALL} mm around every part.`];
  if (c > 1e-9) { const e = at(0); if (e) bits.push(`The one lower figure is "0 mm clearance": about ${sz(e)}. It leaves no room for print tolerance, so parts may not slide in. Undo brings the other back.`); }
  else bits.push('Clearance is already 0 mm, so the parts set the size.');
  bits.push(`Walls below 1.2 mm are raised to 1.2 mm. Ask for thicker by number ("2 mm walls") for strength.`);
  return bits.join(' ');
}

/** The "already at the floor" reply, from the document alone. */
export function floorText(P) {
  const st = compactState(P); if (!st) return '';
  if (st.two) return twoPartFloor(st);
  const m = st.meta;
  if (!m) return '';
  const env = m.predicted_mm || m.floor_mm;
  const why = st.limit ? ` Super compact did not pass the exact check on this board (${st.limit.why}).` : '';
  return `Already at the smallest under Forge's rules: ${cm3Of(env).toFixed(1)} cm3, ${lwh(env).join(' x ')} mm. It is ${levelLabel(st.level)}, with ${Math.min(st.wall || m.wall, 1.2)} mm walls and ${Number.isFinite(st.clearance) ? st.clearance : m.clearance} mm clearance.${why} ${limitsText(m, P.pcb || {})} ${leversText(P)}`.trim();
}

/** What the model is told about how tight the enclosure is: the level, the envelope it should give, the smallest this board allows, and any limit found. */
export function fitForAI(P) {
  const st = compactState(P); if (!st || !st.meta) return undefined;
  const m = st.meta;
  return { level: st.level, name: LEVEL_NAMES[st.level], expected_envelope_mm: m.predicted_mm || undefined, smallest_this_board_allows_mm: m.floor_mm, smallest_cm3: m.floor_cm3, max_level_for_this_board: maxLevel(st), ...(st.limit ? { limit: st.limit } : {}) };
}

const failWhy = (res) => { const c = (res.checks || []).find((x) => !x.pass && x.severity !== 'advisory'); return c ? `${c.label}: ${c.detail}` : 'the exact check failed'; };

/**
 * The ladder, run after a design. `check()` runs the exact scorecard on what is built now ({ passed, checks, metrics }), `read()` returns the
 * enclosure now ({ level, style }), `redesign(o)` applies a new design_enclosure with the fields o and rebuilds. On a failure it steps
 * down: level 2 -> 1 -> 0, then a straight body, each with the reason. Returns { passed, res, steps: [{ kind, from, to, why }] }.
 * Another size or look of the case only helps a case that does not fit: when all that fails is a step made on it (stepsOnly), nothing is stepped down. When no rung
 * passes, `restore()` puts the case that was asked for back, so its look is not lost for nothing.
 */
export async function settle({ check, read, redesign, restore }) {
  const steps = [];
  const first = await check(); let res = first;
  for (let i = 0; i < 6 && !res.passed && !stepsOnly(res); i++) {
    const cur = read(), why = failWhy(res);
    if (cur.level > 0) { steps.push({ kind: 'level', from: cur.level, to: cur.level - 1, why }); await redesign({ compact: cur.level - 1, limit: { level: cur.level, why } }); }
    else if (cur.style && cur.style !== 'monolith') { steps.push({ kind: 'straight', from: cur.style, to: 'monolith', why }); await redesign({ style: 'monolith', compact: 0 }); }
    else break;
    res = await check();
  }
  if (steps.length && !res.passed && restore && await restore()) return { passed: false, res: first, steps: [] };
  return { passed: res.passed, res, steps };
}
const isSteps = (c) => c.id === 'features' || c.id === 'cuts' || /^(?:No failing features|Some features did not build)$/.test(c.label || '');
/** True when nothing but steps other than the case itself failed: the case is fine, and only the step can be mended. */
export function stepsOnly(res) {
  const bad = (res.checks || []).filter((c) => !c.pass && c.severity !== 'advisory');
  return bad.length > 0 && bad.every((c) => isSteps(c) && (c.items || []).length > 0 && c.items.every((x) => x.type && x.type !== 'enclosure'));
}

/** The sentence for a step down. */
export function stepText(s) {
  if (s.kind === 'straight') return `The ${s.from} body failed the exact check (${s.why}); kept a straight body.`;
  return `${levelLabel(s.from)[0].toUpperCase() + levelLabel(s.from).slice(1)} did not pass the exact check on this board (${s.why}), so I stepped back to ${levelLabel(s.to)}.`;
}

export { EPS };
