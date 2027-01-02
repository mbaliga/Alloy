// "remove the hdmi opening", "delete J1", "remove the vents from the top", "turn off the honeycomb": what a request to take away names, and the typed op that takes exactly that.
// It never settles for something near: a thing that is not there is said, two that fit are asked about. The kinds are tried from the plainest name to the loosest.
import { applyOps } from '../../packages/core/src/model.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { autoRows } from '../../packages/core/src/vent-rows.js';
import { REMOVE, CASE, findNamed, flat, nameWords, sideOf, sideWord, frameOfProject, quotesIn, mapQuotes } from './read-words.js';
import { findPartIn, manyParts, looseName, askLoose } from './part-words.js';
import { readNamed, noneLike, stepLabel, sideOfFeature } from './named-step.js';
export { sideOfFeature };

const encOf = (P) => (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const plainErr = (e) => String(e.message || e).replace(/ — .*$/, '');
const SIDES = 'top|bottom|front|back|rear|left|right|underside|lid|base|sides?', ON = new RegExp(`\\s+(?:(?:on|from|off|at|in|of)\\s+(?:the\\s+|its\\s+)?)(${SIDES})(?:\\s+(?:side|face|wall|end|edge|part|half))?(?:\\s+of\\s+(?:the\\s+)?(?:${CASE}|it))?$`);
const OF = new RegExp(`\\s+(?:(?:on|from|off|in|of)\\s+(?:the\\s+|its\\s+)?(?:${CASE}|it|design|model|board|assembly|wall))$`);
const HAND = [ // what a person adds to a case, by the words for it
  [/^(?:all |every )?(?:(?:round|rect\w*|square|screw|cable|mounting) )?(holes?)$/, 'hole', ['hole', 'rect_hole', 'slot_hole']],
  [/^(?:all |every )?(boss(?:es)?|standoffs?|posts?|pillars?)$/, 'boss', ['standoff']],
  [/^(?:all |every )?(ribs?)$/, 'rib', ['box'], /^Rib/], [/^(?:all |every )?((?:thicker |thick )?(?:pads?|patch(?:es)?))$/, 'thicker patch', ['box'], /^Thicker/],
  [/^(?:all |every )?((?:label|text) recess(?:es)?)$/, 'label recess', ['box'], /^Label/],
  [/^(?:all |every )?(texts?|labels?|letters?|lettering|engravings?|logos?|names?|name ?plates?|writing|words?)$/, 'lettering', ['text', 'box'], null, (f) => f.type === 'text' || /^Label/.test(f.name || '')],
  [/^(?:all |every )?(buttons?|button caps?)$/, 'button cap', ['button_cap']], [/^(?:all |every )?(light ?pipes?)$/, 'light pipe', ['light_pipe']],
  [/^(?:all |every )?(fillets?|rounding(?: (?:on|of) (?:the )?(?:edges|corners))?|chamfers?|bevels?|rounded (?:edges|corners)|round (?:edges|corners))$/, 'rounding step', ['fillet']],
];
/** planRemove(text, project, { focus }) -> { ops, said, notes } | { rewrite } | null (nothing here is called that and the other readers may know it). `text` is lower case, in mm. */
export function planRemove(text, P, { inCase = [], focus = null } = {}) {
  const t = String(text || '').trim().replace(/[.!?]+$/, ''), v = REMOVE.exec(t); if (!v || !P || !P.features) return null;
  let obj = t.slice(v[0].length).trim().replace(/^(?:the |my |this |that |whole |entire |any |some |all of the |all the |all )+(?=\S)/, (m) => (/\ball\b/.test(m) ? 'all ' : ''));
  if (!obj || /^(?:it|this|that|these|those|them)$/.test(obj) || /\b(?:this|here|selected)\b/.test(t)) return null;
  const cutOut = /^(.+?)\s+from\s+(?:the\s+)?(.+)$/.exec(obj), isBody = (w) => [...madeBodies(P)].some((n) => flat(n) === flat(w)); if (cutOut && isBody(cutOut[1]) && isBody(cutOut[2])) return null; // "remove Hole from Body" cuts one body from another
  const pieces = obj.split(/\s*,\s*(?:and\s+)?(?:the\s+)?|\s+and\s+(?:the\s+)?/).filter(Boolean);
  if (pieces.length > 1 && pieces.length < 7) { // "delete the hdmi and the usb data port"
    const rs = pieces.map((x) => planRemove(`remove ${x}`, P, { inCase, focus })), out = { ops: [], said: [], notes: [] };
    rs.forEach((r, i) => { const f = !r && findPartIn(P, pieces[i]), loose = f && looseName(P, pieces[i]); if (loose) out.notes.push(askLoose(pieces[i], loose)); else if (f && f.i != null) { out.ops.push({ op: 'delete_part', asset: f.id, part: f.i }); out.said.push(`deleted ${f.name}`); } else if (f && f.many) out.notes.push(`${manyParts(pieces[i], f.many)}, so none of them was deleted.`); else if (!r || r.rewrite) out.notes.push(`There is no "${pieces[i]}" here.`); else { out.ops.push(...r.ops); out.said.push(...r.said); out.notes.push(...r.notes); } });
    if (out.ops.length) out.notes = out.notes.map((n) => n.replace(/, so nothing was removed/, '').replace(/ Nothing was changed\./, ''));
    return out;
  }
  const no = (why) => ({ ops: [], said: [], notes: [why] }), did = (ops, what) => { try { applyOps(P, ops, { actor: 'user' }); } catch (e) { return no(`Nothing was removed: ${plainErr(e)}.`); } return { ops, said: [what], notes: [] }; };
  const drop = (fs, what) => did(fs.slice().reverse().map((f) => ({ op: 'remove_feature', id: f.id })), what);
  const e = encOf(P), made = [...madeBodies(P)], frame = frameOfProject(P), full = obj;
  const comps = ((P.pcb || {}).components || []), byName = (phrase) => findNamed(comps.filter((c) => c.role !== 'board'), phrase);
  // a step, body or part whose whole name was said
  const quoted = /^["“'](.+?)["”']$/.exec(obj); if (quoted) obj = quoted[1];
  const steps = P.features.filter((f) => f.type !== 'enclosure'), asStep = findNamed(steps, obj), step = asStep.one || e ? asStep : findNamed(steps.filter((f) => f.op === 'cut'), obj.replace(/\s+(?:openings?|holes?|cut-?outs?|ports?|slots?|windows?)$/, '')), whole = made.some((n) => flat(n) === flat(obj)); if (step.one && step.how === 'exact' && !whole && !/^vents?$/.test(obj)) return drop([step.one], `removed "${step.one.name}"`);
  // the case, one body, the lid
  const body = made.find((n) => flat(n) === flat(obj)) || (/^(?:lid|cap|cover)$/.test(obj) && inCase[1]) || (new RegExp(`^${CASE}$`).test(obj) && inCase[0]) || null, exactPart = findPartIn(P, obj);
  const kill = (names, label) => { const fs = P.features.filter((f) => names.includes(f.body) || names.includes(f.wall) || f.type === 'split' && names.includes(f.other)); return fs.length ? drop(fs, `deleted ${label} (${fs.length} step${fs.length === 1 ? '' : 's'})`) : no(`There is no ${obj} to delete.`); };
  if (body) {
    if (e && body === inCase[0]) return kill(inCase, 'the case');
    if (e && body === inCase[1]) return (e.architecture || 'sleeve') === 'sleeve' ? did([{ op: 'update_feature', id: e.id, set: { cap: 'none' } }], `${body} left out, so the rear is open`) : no(`${body} is half of this case, so it cannot be left out.`);
    return kill([body], body);
  }
  if (new RegExp(`^(?:${CASE}|lid|cap|cover)$`).test(obj) && !(exactPart.i != null && exactPart.how === 'exact')) return no(`There is no ${obj} to delete.`);
  if (/^(?:all )?(?:everything|design|project|model|thing|features?|steps?|bodies|parts|components)$/.test(obj)) return no('Say what to remove by name. For an empty design, use New project.');
  // "the round hole", "the 10 mm hole", "the holes on the front": a shape, a size or a side says which
  const which = quotesIn(full).length ? null : readNamed(`remove ${full}`, P); if (which && which.told && which.all.length && which.kind !== 'vents' && /^remove (?:the )?[a-z -]+$/.test(which.text) && new RegExp(`^remove (?:the )?${which.noun}$`).test(which.text)) {
    const l = which.list; if (l.length === 1 || l.length && (which.many || /^all\b/.test(full))) return drop(l, `removed ${l.map((f) => `"${f.name}"`).join(', ')}`);
    return no(l.length ? `Which one? There is ${l.slice(0, 6).map((f) => `the ${stepLabel(P, f)}`).join(', ')}. Nothing was removed.` : noneLike(P, which));
  }
  // the side it is on
  let side = null; const on = ON.exec(obj); if (on && !/^sides?$/.test(on[1])) { side = sideOf(on[1], frame); obj = obj.slice(0, on.index); } else if (OF.test(obj)) obj = obj.replace(OF, '');
  obj = obj.trim(); const many = /^(?:all|every)\b/.test(obj), at = side ? ` on the ${sideWord(side, frame)}` : '';
  // vents
  if (/^(?:all |every )?(?:vents?|vent slots?|vent rows?|slots|ventilation|air ?holes?)$/.test(obj)) {
    const auto = autoRows(P).map((x) => x.f), rows = P.features.filter((f) => auto.includes(f) || f.type === 'slot' && f.op === 'cut' && /vent/i.test(f.name || '')), hit = side ? rows.filter((f) => sideOfFeature(P, f) === side) : rows;
    return !hit.length ? no(`There are no vents${rows.length ? at : ''} to remove.`) : drop(hit, `removed the vents${at}`);
  }
  // the pattern on the walls
  if (/^(?:all )?(?:honey ?comb|pattern|texture|cells?|cell pattern|hex(?:agon)?s?|lattice)(?: pattern)?$/.test(obj)) return !e ? no('There is no pattern to remove.') : e.style === 'cell' ? did([{ op: 'design_enclosure', style: 'monolith' }], 'plain walls, no pattern') : no('The walls have no pattern to remove.');
  if (/^(?:all )?(?:m\d(?:\.\d)? )?(?:screws?|bolts?|screw holes?|screw bosses)$/.test(obj) && e) return { rewrite: 'no screws' };
  // an opening through the wall, or the part behind it
  const op = /^(?:all |every )?(.*?)\s*\b(openings?|cut-?outs?|ports?|holes? for|hole for)\b\s*(.*)$/.exec(obj);
  if (op && e) {
    const phrase = `${op[1]} ${op[3]}`.trim(), isPort = /^port/.test(op[2]), open = comps.filter((c) => c.opening), plural = /s$/.test(op[2]) && !/for$/.test(op[2]);
    const f = phrase ? byName(phrase) : open.length === 1 || plural ? { many: open } : { many: open, ask: true }, list = f.one ? [f.one] : f.many || [];
    if (!list.length) return no(phrase ? `There is no opening called "${phrase}"${open.length ? `: there is ${open.map((c) => plainPartName(c.name)).join(', ')}` : ''}. Nothing was changed.` : 'This case has no openings.');
    if (list.length > 1 && !plural || f.ask) return no(`Which opening? ${phrase ? `"${phrase}" fits` : 'There is'} ${list.map((c) => plainPartName(c.name)).join(', ')}. Nothing was changed.`);
    if (isPort) return no(`Is it the opening or the part? Say "close the ${list.length === 1 ? flat(list[0].name) : phrase || ''} opening${list.length > 1 ? 's' : ''}" to close the wall there, or "delete the ${flat(list[0].name)} part" to take the part away. Nothing was changed.`.replace(/ {2,}/g, ' '));
    const now = list.filter((c) => c.opening); if (!now.length) return no(`${list.map((c) => plainPartName(c.name)).join(', ')} has no opening to remove.`);
    return did(now.map((c) => ({ op: 'set_port', part: c.name, remove: true })), `closed the opening${now.length > 1 ? 's' : ''} for ${now.map((c) => c.name).join(', ')}`);
  }
  // what a person added by hand
  const words = quotesIn(full)[0];
  for (const [re, label, types, name, test] of HAND) {
    if (!re.test(mapQuotes(obj, () => ' ').replace(/ {2,}/g, ' ').trim() || (words ? 'text' : ''))) continue;
    if (exactPart.i != null && exactPart.how === 'exact') break;
    const all = P.features.filter((f) => types.includes(f.type) && !(f.suppressed && /[a-z]/i.test(String((f.pos || [])[0]))) && /* the posts a box without a board keeps switched off are not there */ (!name || name.test(f.name || '')) && (!test || test(f)) && (!words || flat(f.text) === flat(words.text))), hit = side ? all.filter((f) => sideOfFeature(P, f) === side) : all;
    if (!hit.length) { if (findPartIn(P, obj).i != null || findPartIn(P, obj).many) break; return no(`There is no ${label}${all.length ? at : ''} to remove.${label === 'rounding step' && e ? ' The corners of the case are part of its shape: say "corner radius 1 mm" to sharpen them.' : ''}`); }
    if (hit.length > 1 && !many && !/s$/.test(re.exec(obj)?.[1] || '')) return no(`Which one? There is ${hit.map((f) => `"${f.name}"`).slice(0, 6).join(', ')}. Nothing was removed.`);
    return drop(hit, `removed ${hit.map((f) => `"${f.name}"`).join(', ')}`);
  }
  // a part of the board: planParts takes it from here
  const p = side ? findPartIn(P, full) : exactPart; if (p.i != null || p.many) return null;
  const again = findPartIn(P, obj.replace(/\s+(?:on|from|off|at|in)\s+.*$/, '')); if (again.many) return no(`${manyParts(obj, again.many)[0].toUpperCase() + manyParts(obj, again.many).slice(1)}. Name one of them.`);
  if (step.one && nameWords(obj).length) return drop([step.one], `removed "${step.one.name}"`);
  if (step.many) return no(`"${obj}" fits ${step.many.map((f) => `"${f.name}"`).slice(0, 6).join(', ')}. Name one of them.`);
  const known = made.length || comps.length || Object.keys(P.assets || {}).length; return known ? no(`There is nothing called "${full}" here, so nothing was removed.`) : null;
}
