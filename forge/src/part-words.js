// "delete the capacitor", "move this part 2 mm up", "hide the header", "rename the header to J1", "show all parts": read by plain rules into the
// part ops of src/part-ops.js. Returns null when the words are not about parts (the other rules then get them). It never guesses between
// several parts: when a name fits more than one it says so and does nothing.
import { moveIn, MOVE_WORDS } from '../../packages/core/src/sides.js';
import { live, onBoard } from '../../packages/core/src/part-ops.js';
import { findNamed, nameWords, maskNames, amountIn, inMm, REMOVE, flat, kindOnly } from './read-words.js';

/** The part chosen in the list or the view, kept here by the parts panel so the rules can read "this part". */
const NONE = { __none: true };
export const partSelection = { cur: null };


/** The last assembly of a design: { id, a } | null. */
const assemblyOf = (project) => { const id = Object.keys((project && project.assets) || {}).filter((k) => project.assets[k] && project.assets[k].kind === 'assembly').pop(); return id ? { id, a: project.assets[id] } : null; };
const itemsOf = (a) => a.parts.map((p, i) => ({ name: p.name, what: p.what, i })).filter(({ i }) => live(a.parts[i]));
/** The names of the parts that are there, for the reader that sets names aside before it looks for numbers. */
export const partNames = (project) => { const x = assemblyOf(project); return x ? itemsOf(x.a).map((p) => p.name) : []; };

/** "the connector" when several parts reach through the case: they are all it could be, whatever one of them is called. */
function named(project, a, phrase) {
  const f = findNamed(itemsOf(a), phrase); if (!f.one || f.how === 'exact' || !kindOnly(phrase)) return f;
  const open = new Set((((project || {}).pcb || {}).components || []).filter((c) => c.opening).map((c) => c.part)), all = itemsOf(a).filter((p) => p.i === f.one.i || open.has(p.i));
  return all.length > 1 ? { many: all } : f;
}
/** A named part of the last assembly: { i, id, name, how } | { many: [names] } | { none: true }. Used wherever a sentence names a part. */
export function findPartIn(project, phrase) {
  const x = assemblyOf(project); if (!x) return { none: true };
  const f = named(project, x.a, phrase);
  return f.one ? { i: f.one.i, id: x.id, name: f.one.name, how: f.how } : f.many ? { many: f.many.map((p) => p.name) } : { none: true };
}
export const manyParts = (phrase, many) => `"${String(phrase).trim()}" fits ${many.length} parts (${many.slice(0, 4).join(', ')}${many.length > 4 ? ', …' : ''})`;

// words that say what goes through a part or where it sits, never which part it is: "the power" is in USB_POWER, and is no name for it
const LOOSE = /^(?:power|data|signals?|main|input|output|supply|ground|gnd|energy|electricity|current|charge|charging|charger|net|network|system|memory|storage|control|debug|audio|video|sound|picture|display|assumed|size|place|height|left|right|top|bottom|front|back|rear|side|upper|lower|middle|center|centre|new|old|big|small|mini|micro|zero|test|run|tv)$/;
/** True when a phrase is only loose words and fits a part by one of them, so that part is asked about before it is taken away: "remove the power". */
export function looseName(project, phrase) {
  const w = nameWords(phrase), f = w.length && !w.some((x) => kindOnly(x)) ? findPartIn(project, phrase) : { none: true }; return f.i != null && f.how !== 'exact' && w.every((x) => LOOSE.test(x)) ? f : null;
}
export const askLoose = (phrase, f, how = 'delete') => `Do you mean the part ${f.name}? "${flat(phrase)}" is only one word of its name, so nothing was removed. Say "${how} ${f.name}" to take it away.`;

/** planParts(text, project, sel) -> { ops, run: null, say, understood } | null. sel = { id, i } of the selected part. */
export function planParts(text, project, sel = partSelection.cur) {
  const out = plan(text, project, sel); return out === NONE ? null : out;
}
function plan(text, project, sel) {
  const t = String(text || '').trim();
  const ids = Object.keys((project && project.assets) || {}).filter((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  if (!ids.length) return NONE;
  const id = sel && ids.includes(sel.id) ? sel.id : ids[ids.length - 1], a = project.assets[id];
  // names are set aside before anything else is read: the 1 of J1 is no distance
  const mask = maskNames(t.replace(/^\s*(?:please\s+)/i, ''), a.parts.map((p) => p.name)), low = inMm(mask.text.toLowerCase()).trim(), gone = REMOVE.exec(low);
  const m = gone ? [low, 'delete', low.slice(gone[0].length)] : low.match(/^(hide|show|unhide|move|nudge|shift|raise|lower|rename)\b\s*(.*)$/);
  if (!m) return NONE;
  const verb = m[1], rest = m[2].trim(), tail = ' (Read by rules: no AI model was used.)';
  const reply = (ops, say) => ({ ops, run: null, say: say + tail, understood: ops.length > 0 });
  // "all parts" is every one of them only when nothing narrows it: "everything except J1" and "all connectors" are not every part
  const ALL = /^(?:(?:all|every|each)(?:\s+of)?(?:\s+(?:the|my|its))?\s+(?:board\s+|imported\s+)?(?:parts?|components?)|(?:the\s+)?(?:parts|components)|(?:all|everything)(?=\s*$|\s+(?:on|of|except|but|with|again|now|please)\b))\b\s*/.exec(rest), every = !!ALL && !/\b(?:feature|body|bodies)\b/.test(rest);
  const beyond = every && /^hide$|^show$|^unhide$/.test(verb) ? rest.slice(ALL[0].length).replace(/^(?:on|of|from) (?:the |my )?(?:board|pcb|assembly|design)\b|\b(?:again|now|please|too)\b|[.!?]/g, '').trim() : '';
  if (beyond) return reply([], `Nothing changed. I did not understand "${mask.back(beyond)}": say "${verb} all parts", or name them.`);
  if ((verb === 'show' || verb === 'unhide') && every) return reply([{ op: 'set_part_visible', asset: id, part: 0, all: true }], 'Showing every part.');
  if (/^(?:hide|show|unhide)$/.test(verb)) {
    const list = every && verb === 'hide' ? a.parts.map((p, i) => i).filter((i) => live(a.parts[i])) : [];
    const pieces = rest.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean), found = !every && pieces.length > 1 ? pieces.map((q) => named(project, a, flat(mask.back(q)))) : [];
    if (found.length && found.some((f) => f.one)) { // "hide J1 and J10": each name by itself, and the ones that fit nothing are said
      const bad = pieces.filter((q, i) => !found[i].one).map((q) => `"${mask.back(q)}"`), on = found.filter((f) => f.one).map((f) => f.one);
      return reply(on.map((p) => ({ op: 'set_part_visible', asset: id, part: p.i, visible: verb !== 'hide' })), `${verb === 'hide' ? 'Hiding' : 'Showing'} ${on.map((p) => `"${p.name}"`).join(', ')}.${bad.length ? ` No one part is called ${bad.join(', ')}.` : ''}`);
    }
    if (list.length) return reply(list.map((i) => ({ op: 'set_part_visible', asset: id, part: i, visible: false })), 'Hiding every part. Say "show all parts" to bring them back.');
  }
  // which part: "this part" / "it" is the selected one; else a name
  const thisWord = /^(this|that|it|the selected|selected)\b(?!\s+\w*\s*(feature|body))/.test(rest) || rest === '';
  let name = rest, target = null;
  if (verb === 'rename') {
    const rm = t.match(/^\s*(?:please\s+)?rename\s+(.+?)\s+(?:to|as)\s+(.+?)\s*$/i); if (!rm) return NONE;
    const nn = rm[2].replace(/^["']|["'.!]+$/g, '');
    const r = pick(rm[1].replace(/^["']|["']$/g, '')); if (r.say) return r.say; target = r.i;
    return reply([{ op: 'rename_part', asset: id, part: target, name: nn }], `Renaming "${a.parts[target].name}" to "${nn}".`);
  }
  if (/^(?:move|nudge|shift|raise|lower)$/.test(verb)) {
    if (/\b(?:openings?|cut-?outs?)\b/.test(rest) && ((project.pcb || {}).components || []).some((c) => c.opening)) return NONE; // the hole in the wall, not the part behind it (direct-words.js)
    const mm = amountIn(rest), dir = moveIn(partNames(project).reduce((q, n) => (n.length > 1 ? q.split(n.toLowerCase()).join(' ') : q), t.toLowerCase()), 'case'); // the parts of a board stand the way its case does // a part called LEFT_BTN does not say left
    if (!mm || !dir) return NONE;
    const amount = Math.abs(mm.mm);
    name = rest.replace(mm.text, ' ').replace(/\b(?:by|to the|towards?|a (?:bit|little))\b/g, ' ');
    for (const r2 of MOVE_WORDS) name = name.replace(new RegExp(r2.source, 'g'), ' ');
    const r = pickFrom(name, thisWord || !nameWords(name).length); if (r.say) return r.say; target = r.i;
    const on = onBoard(a, target).length, what = on ? `the board and ${on === 1 ? 'the part' : `the ${on} parts`} on it` : `"${a.parts[target].name}"`, hole = ((project.pcb || {}).components || []).some((c) => c.opening && c.source === id && c.part === target); // the hole in the wall follows its part: said, with the words for the hole alone
    return reply([{ op: 'move_part', asset: id, part: target, [dir.key]: dir.sign * amount }], `Moving ${what} ${amount} mm ${dir.word}.${hole ? ` That is the part on the board, and its opening goes with it. For the hole in the wall alone, say "move the ${flat(a.parts[target].name)} opening ${amount} mm ${dir.word}".` : ''}`);
  }
  if (/^(?:the |my )?(?:case|enclosure|housing|shell|box|lid|cap|cover)$/.test(rest) && findNamed(a.parts.map((p) => ({ name: p.name })), rest).how !== 'exact') return NONE; // a body of the case, not a part of the board
  const loose = verb === 'delete' && !thisWord ? looseName(project, flat(mask.back(rest))) : null; if (loose) return { ops: [], run: null, understood: true, say: `Nothing changed. ${askLoose(mask.back(rest), loose)}${tail}` };
  const r = pick(rest); if (r.say) return r.say; target = r.i;
  const nm = a.parts[target].name;
  if (verb === 'delete') return reply([{ op: 'delete_part', asset: id, part: target }], `Deleting "${nm}" from the assembly (undo brings it back).`);
  if (verb === 'hide') return reply([{ op: 'set_part_visible', asset: id, part: target, visible: false }], `Hiding "${nm}".`);
  return reply([{ op: 'set_part_visible', asset: id, part: target, visible: true }], `Showing "${nm}".`);

  function pick(phrase) { return pickFrom(phrase, thisWord && !nameWords(phrase).filter((w) => !/^(?:selected|part|component)$/.test(w)).length); }
  function pickFrom(phrase, useSel) {
    if (useSel) {
      if (sel && sel.id === id && a.parts[sel.i] && live(a.parts[sel.i])) return { i: sel.i };
      return { say: { ops: [], run: null, understood: false, say: 'Select a part first, then say it again.' + tail } };
    }
    const said = flat(mask.back(phrase)), f = named(project, a, said);
    if (f.one) return { i: f.one.i };
    if (f.many) return { say: { ops: [], run: null, understood: false, say: `Nothing changed: ${manyParts(said, f.many.map((p) => p.name))}. Name one of them, or select it and say "this part".${tail}` } };
    return { say: NONE };
  }
}
