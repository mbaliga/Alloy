// One gate for every change, whoever makes it: what was open, held or reached before it, held against what is after it. What a change does not ask for and still takes away (a hole that plastic
// closes, a cut that reaches nothing now, an opening, the vents, a screw) is said on the card; what moved along is said too. Pure: it reads the project and the build in hand, on either kernel.
import { firstHit } from '../../packages/core/src/checks.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { caseScrews, shutNote } from '../../packages/core/src/clamshell-design.js';
import { autoRows } from '../../packages/core/src/vent-rows.js';
import { partLabel } from '../../packages/core/src/labels.js';
import { textAxes, textSegments } from '../../packages/core/src/stroke-font.js';

const DRILL = /^(?:hole|rect_hole|slot_hole)$/, AXES = { x: 0, y: 1, z: 2 };
const turn = (r, v) => { const [a, b, c] = r.map((q) => q * Math.PI / 180), rx = ([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)], ry = ([x, y, z]) => [x * Math.cos(b) + z * Math.sin(b), y, -x * Math.sin(b) + z * Math.cos(b)], rz = ([x, y, z]) => [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z]; return rz(ry(rx(v))); };
/** Which letters of a label can be read from outside, one letter a stroke: 'o' in the open, 'x' under plastic. */
function seenLetters(P, f, R) {
  const ev = (e, d = NaN) => fieldValue(P, e, d), at = (f.at || []).map((v) => ev(v)), size = ev(f.size), deep = ev(f.depth, 0.6), m = (R.bodies || []).filter((b) => !b.ghost && b.name === f.body).map((b) => b.mesh || b.view).find((q) => q && q.pos && q.idx); if (!m || at.length !== 3 || ![...at, size].every(Number.isFinite)) return '';
  const { n, u, v } = textAxes(f.face, ev(f.turn, 0)), up = f.mode === 'emboss' ? deep + 0.03 : -deep / 2; return textSegments(f.text, size).slice(0, 60).map(([p, q]) => { const a = 0.47 * p[0] + 0.53 * q[0], b = 0.47 * p[1] + 0.53 * q[1]; return Number.isFinite(firstHit(m, at.map((w, k) => w + n[k] * up + u[k] * a + v[k] * b + 1.3e-4 * (k + 1)), n)) ? 'x' : 'o'; }).join('');
}
/** Which ways a cut is open, one letter a ray: 'o' where air goes past its own end, 'x' where plastic stands in it, over every slot of a row. '' when it is not a cut that can be looked through. */
function openWays(P, f, R) {
  if (f.type === 'text') return seenLetters(P, f, R);
  const ev = (e, d = NaN) => fieldValue(P, e, d), p = (f.pos || []).map((v) => ev(v)); if (f.op !== 'cut' || p.length !== 3 || !p.every(Number.isFinite)) return '';
  const rot = (f.rot || [0, 0, 0]).map((v) => ev(v, 0)); let rays, pairs = false; // pairs: a box cut goes through along an axis when both ways are open, and is a recess when one is
  if (DRILL.test(f.type) && /^[+-][xyz]$/.test(f.dir || '')) { const d = [0, 0, 0]; d[AXES[f.dir[1]]] = f.dir[0] === '+' ? 1 : -1; rays = [[d, ev(f.depth, 0)], [d.map((v) => -v), 0]]; }
  else if (f.type === 'slot') { const d = turn(rot, [0, 0, 1]), h = ev(f.h, 0) / 2; rays = [[d, h], [d.map((v) => -v), h]]; }
  else if (f.type === 'box' && Array.isArray(f.size) && !rot.some((v) => v % 360)) { const s = f.size.map((v) => ev(v, 0)); p.forEach((v, k) => { if (f.anchor === 'min' || f.anchor === 'bottom' && k === 2) p[k] = v + s[k] / 2; }); pairs = true; rays = [0, 1, 2].flatMap((k) => [1, -1].map((q) => [[0, 1, 2].map((j) => (j === k ? q : 0)), s[k] / 2])); }
  else return '';
  const bodies = (R.bodies || []).filter((b) => !b.ghost && (f.body === '*' || b.name === f.body)).map((b) => b.mesh || b.view).filter((m) => m && m.pos && m.idx), n = f.pat === 'linear' ? Math.min(40, Math.max(1, Math.round(ev(f.patN, 1)))) : 1, step = (f.patD || [0, 0, 0]).map((v) => ev(v, 0)); let out = '';
  for (let i = 0; i < n; i++) for (const [d, end] of rays) { const o = p.map((v, k) => v + step[k] * i + 1.3e-4 * (k + 1)); out += bodies.some((m) => firstHit(m, o, d) <= end + 0.05) ? 'x' : bodies.some((m) => end === 0 && Number.isFinite(firstHit(m, o, d))) ? 'i' : 'o'; } // 'i': behind it, inside the case, something stands further off
  return pairs ? out.replace(/../g, (q) => (q === 'oo' ? 'o' : q === 'xx' ? 'x' : 'i')) : out;
}
const casing = (P) => ((P || {}).features || []).find((f) => f.type === 'enclosure' && !f.suppressed), titled = (n) => partLabel(String(n).replace(/\s*\(.*$/, '')).text;
/** What the design has before or after a change: every step with what it does in the build, the openings, the vents and the screws. */
export function takeStock(P, R) {
  const status = (R || {}).status || {}, steps = new Map(), rows = P ? autoRows(P) : [], auto = new Set(rows.map((r) => r.f.id));
  for (const f of (P || {}).features || []) { const s = status[f.id] || {}; let ways = ''; try { ways = R && !f.suppressed && s.ok !== false ? openWays(P, f, R) : ''; } catch (_) { /* a size that cannot be read says so itself */ } steps.set(f.id, { name: f.name || f.type, type: f.type, auto: auto.has(f.id) || !!f.auto || !!f.row, off: !!f.suppressed, idle: /^This cuts nothing/.test(s.warning || ''), why: s.warning || '', ways, as: JSON.stringify(f) }); }
  const pcb = (P || {}).pcb || {}, e = casing(P), slots = rows.filter((r) => !r.f.suppressed).reduce((n, r) => n + (Math.round(fieldValue(P, r.f.patN, 1)) || 1), 0);
  return { P, steps, parts: new Set((pcb.components || []).map((c) => c.name)), opens: new Set((pcb.cutouts || []).filter((c) => /^port: /.test(c.name || '')).map((c) => c.name.slice(6))), slots, screws: e ? caseScrews(P).reduce((n, s) => n + s.count, 0) : 0, arch: e ? e.architecture || 'sleeve' : '' };
}
const list = (l) => { const q = l.map((n) => `"${n}"`); return q.length > 3 ? `${q.slice(0, 2).join(', ')} and ${q.length - 2} more` : q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q.at(-1)}` : q[0]; };
/** What the ops say themselves, so that it is no loss: the steps they name, and whether they are about the openings, the vents or the way the case closes. */
function meantBy(ops) {
  const has = (re) => ops.some((o) => re.test(o.op)), design = ops.filter((o) => o.op === 'design_enclosure'), ids = new Set(ops.filter((o) => /^(?:update|remove|retype)_feature$/.test(o.op)).map((o) => o.id));
  return { ids, steps: has(/^(?:remove_template|remove_style|apply_style|apply_template|set_part_type|rename_body)$/), ports: has(/^(?:set_part_role|delete_part|remove_pcb_component|set_part_type|add_button|add_light_pipe|split_part|rename_part|set_pcb_component|set_part_shapes)$/), closed: new Set(ops.filter((o) => o.op === 'set_port' && o.remove).map((o) => o.part)), vents: design.some((o) => o.vents != null || o.vents_on != null), closing: design.some((o) => o.architecture != null || o.cap != null || o.screws != null) || ops.some((o) => o.op === 'update_feature' && o.set && ('cap' in o.set || 'architecture' in o.set)) };
}
/**
 * What a change took away that nobody asked to lose, one sentence each: []. was, now: takeStock before and after it. ops: what was asked. hand: made by hand in a panel, where the step that is being
 * changed speaks for itself and nothing says what was meant to go. told: what a model says it did (null: the ops were read from a person's own words); what it took away and does not name is said too.
 */
export function lostBetween(was, now, { ops = [], hand = false, told = null } = {}) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), still = hand && same(was.P.params, now.P.params) && same(casing(was.P), casing(now.P)), m = meantBy(ops), out = [], gone = [], shut = [], covered = [], idle = [], names = (n) => told == null || told.toLowerCase().includes(String(n).toLowerCase().replace(/\s*\(.*$/, '').split('_')[0]);
  for (const [id, a] of was.steps) {
    const b = now.steps.get(id), own = m.ids.has(id) || m.ids.has(a.name) || still && b && a.as !== b.as; if (a.off || / lip notch$/.test(a.name)) continue;
    if (!b || b.off) { if (!hand && (own ? !names(a.name) : !a.auto && !m.steps)) gone.push(a.name); continue; }
    if (own && hand) continue; // the step itself is being changed, and it speaks for itself
    if (b.idle && !a.idle) idle.push(b.name);
    else if (a.ways && a.ways.length === b.ways.length && [...a.ways].some((c, i) => c !== 'x' && b.ways[i] === 'x' || c === 'o' && b.ways[i] === 'i')) (b.type === 'text' ? covered : shut).push(b.name);
  }
  if (gone.length) out.push(`${list(gone)} ${gone.length > 1 ? 'are' : 'is'} gone.`);
  if (idle.length) out.push(`${list(idle)} ${idle.length > 1 ? 'cut' : 'cuts'} nothing now.`);
  if (shut.length) out.push(`Plastic closes ${list(shut)} now.`);
  if (covered.length) out.push(`Plastic covers ${list(covered)} now.`);
  if (!hand && !m.ports) { const l = [...was.opens].filter((n) => !now.opens.has(n) && now.parts.has(n) && !(m.closed.has(n) && names(n))); if (l.length) out.push(`${l.length > 3 ? `${l.length} parts` : l.map(titled).join(' and ')} ${l.length > 1 ? 'have' : 'has'} no opening now.`); }
  if (!hand && !m.vents && was.slots && now.slots < was.slots && ![...m.ids].some((id) => (was.steps.get(id) || {}).auto)) out.push(now.slots ? `There are ${now.slots} vent slots now, not ${was.slots}: there is no room for more.` : 'The vents are gone: there is no room for them.');
  if (was.screws && now.arch && now.screws < was.screws && !m.closing && now.arch === was.arch) { if (now.screws) out.push(`${now.screws === 1 ? 'One screw holds' : `${now.screws} screws hold`} the case now, not ${was.screws}.`); }
  if (now.arch && (!hand || now.screws < was.screws)) { const t = shutNote(was.P, now.P); if (t && !(was.arch === now.arch && was.screws === now.screws && now.arch === 'clamshell' && shutNote(null, was.P) === t)) out.push(t); }
  return out;
}
/** What the case does about a part that was deleted: it is as if the part were not there, and the real board may be another matter. */
export const goneText = (many, shut) => (many ? `Their ${shut ? 'openings are closed and their places' : 'places'} are no longer kept free. If they are` : `Its ${shut ? 'opening is closed and its place' : 'place'} is no longer kept free. If it is`) + ' still on your board, undo. To fit the case to what is left, say "redesign".';
/** A part of the board moved, turned or went, and the case was not made again: one sentence, or ''. */
export function staleText(now, ops, was = null) {
  const s = now.P.pcb && now.P.pcb.stale, did = (re) => ops.some((o) => re.test(o.op)); if (!s || !now.arch || ops.some((o) => o.op === 'design_enclosure') || !did(/^(?:move|rotate|delete|split)_part$/)) return '';
  const board = ops.some((o) => o.op === 'move_part' && (((now.P.assets || {})[o.asset] || { parts: [] }).parts[o.part] || {}).tag === 'board'); if (board) return 'The case was made round the old place. "Redesign" makes the same case round the new one, so this wins no room under or over the board. For room, say "3 mm clearance" or "add 5 mm space above the board".';
  const gone = ops.filter((o) => o.op === 'delete_part').length, shut = was && [...was.opens].some((n) => !now.opens.has(n)); // what was deleted is no longer kept free: plastic may stand there now
  if (gone && !did(/^(?:move|rotate)_part$/)) return goneText(gone > 1, shut);
  return `The case was made round ${did(/^split_part$/) && !did(/^(?:move|rotate)_part$/) ? 'it as one piece' : 'the old place'}: say "redesign" to fit it again.`;
}
/** The lines of a log that say what went with the case or the box, and what could not: { moved, left } as sentences, or ''. */
export function movedText(log) {
  const pick = (re) => log.map((l) => re.exec(l)).filter(Boolean), m = pick(/^~ (?:~ )?moved with the (case|box): (.+)$/), c = pick(/^~ (?:~ )?check ("(?:.+?)"): (.+)$/);
  return { moved: m.length ? `Moved with the ${m[0][1]}: ${[...new Set(m.flatMap((x) => x[2].split(', ')))].join(', ')}.` : '', left: [...new Set(c.map((x) => `Check ${x[1]}: ${x[2]}.`))].join(' ') };
}
/** All of it after a change, as sentences: { lost (what stands on the card as wrong), moved (what went along), stale }. was: takeStock before it, null when that is not known. */
export function gateText(was, S, { ops = [], log = [], hand = false, said = '', ai = false } = {}) {
  const now = takeStock(S.project, S.result), { moved, left } = movedText(log), fresh = (t) => t && !said.includes(t), lost = was ? lostBetween(was, now, { ops, hand, told: ai ? said : null }) : [];
  return { lost: [...lost, left].filter(fresh).join(' '), moved: fresh(moved) ? moved : '', stale: /\bredesign\b/.test(said) ? '' : staleText(now, ops, was) };
}
