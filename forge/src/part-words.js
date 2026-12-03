// "delete the capacitor", "move this part 2 mm up", "hide the header", "rename the header to J1", "show all parts": read by plain rules into the
// part ops of src/part-ops.js. Returns null when the words are not about parts (the other rules then get them). It never guesses between
// several parts: when a name fits more than one it says so and does nothing.
import { live } from './part-ops.js';

/** The part chosen in the list or the view, kept here by the parts panel so the rules can read "this part". */
const NONE = { __none: true };
export const partSelection = { cur: null };

const DIRS = [[/\b(up|upwards?|higher|raise)\b/, 'dy', 1], [/\b(down|downwards?|lower)\b/, 'dy', -1], [/\b(left)\b/, 'dx', -1], [/\b(right)\b/, 'dx', 1],
  [/\b(forwards?|front|closer|towards? me)\b/, 'dz', 1], [/\b(back|backwards?|rear|away|further)\b/, 'dz', -1]];
const STOP = new Set(['the', 'a', 'an', 'this', 'that', 'it', 'part', 'parts', 'component', 'components', 'please', 'my', 'from', 'of', 'to', 'by', 'mm', 'millimetres', 'millimeters', 'solid', 'one', 'everything']);
const norm = (s) => String(s || '').toLowerCase().replace(/[_\-.:]+/g, ' ').replace(/\s+/g, ' ').trim();

function findPart(a, phrase) {
  const words = norm(phrase).split(' ').filter((w) => w && !STOP.has(w));
  if (!words.length) return { none: true };
  const idx = a.parts.map((_, k) => k).filter((k) => live(a.parts[k]));
  const tryQ = (q) => idx.filter((k) => norm(a.parts[k].name).includes(q));
  let m = tryQ(words.join(' '));
  if (!m.length) for (const w of [...words].sort((x, y) => y.length - x.length)) { m = tryQ(w); if (m.length) break; }
  return m.length === 1 ? { i: m[0] } : m.length ? { many: m } : { none: true };
}

/** A named part of the last assembly: { i, id, name } | { many: [names] } | { none: true }. Used where a part is named inside a design request ("without the GPIO header"). */
export function findPartIn(project, phrase) {
  const ids = Object.keys((project && project.assets) || {}).filter((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  if (!ids.length) return { none: true };
  const id = ids[ids.length - 1], a = project.assets[id], f = findPart(a, phrase);
  if (f.i != null) return { i: f.i, id, name: a.parts[f.i].name };
  return f.many ? { many: f.many.map((k) => a.parts[k].name) } : { none: true };
}

/** planParts(text, project, sel) -> { ops, run: null, say, understood } | null. sel = { id, i } of the selected part. */
export function planParts(text, project, sel = partSelection.cur) {
  const out = plan(text, project, sel); return out === NONE ? null : out;
}
function plan(text, project, sel) {
  const t = String(text || '').trim(), low = t.toLowerCase();
  const ids = Object.keys((project && project.assets) || {}).filter((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  if (!ids.length) return NONE;
  const id = sel && ids.includes(sel.id) ? sel.id : ids[ids.length - 1], a = project.assets[id];
  const re = /^\s*(?:please\s+)?(delete|remove|hide|show|unhide|move|nudge|rename)\b\s*(.*)$/i, m = low.match(re);
  if (!m) return NONE;
  const verb = m[1], rest = m[2].trim(), tail = ' (Read by rules: no AI model was used.)';
  const reply = (ops, say) => ({ ops, run: null, say: say + tail, understood: ops.length > 0 });
  if ((verb === 'show' || verb === 'unhide') && /^(all|every|everything)\b/.test(rest) && !/\b(feature|body)\b/.test(rest)) return reply([{ op: 'set_part_visible', asset: id, part: 0, all: true }], 'Showing every part.');
  // which part: "this part" / "it" is the selected one; else a name
  const thisWord = /^(this|that|it|the selected|selected)\b(?!\s+\w*\s*(feature|body))/.test(rest) || rest === '';
  let name = rest, target = null, nameTxt = '';
  if (verb === 'rename') {
    const rm = t.match(/^\s*(?:please\s+)?rename\s+(.+?)\s+(?:to|as)\s+(.+?)\s*$/i); if (!rm) return NONE;
    name = rm[1]; const nn = rm[2].replace(/^["']|["']$/g, '');
    const r = pick(rm[1]); if (r.say) return r.say; target = r.i;
    return reply([{ op: 'rename_part', asset: id, part: target, name: nn }], `Renaming "${a.parts[target].name}" to "${nn}".`);
  }
  if (verb === 'move' || verb === 'nudge') {
    const mm = low.match(/(-?\d+(?:\.\d+)?)\s*(?:mm|millimet\w+)?/);
    const dir = DIRS.find(([re2]) => re2.test(low));
    if (!mm || !dir) return NONE;
    const amount = parseFloat(mm[1]);
    name = rest.replace(/(-?\d+(?:\.\d+)?)\s*(mm|millimet\w+)?/, ' ');
    for (const [r2] of DIRS) name = name.replace(new RegExp(r2.source, 'g'), ' ');
    const r = pickFrom(name, thisWord || !norm(name).split(' ').filter((w) => w && !STOP.has(w)).length); if (r.say) return r.say; target = r.i;
    return reply([{ op: 'move_part', asset: id, part: target, [dir[1]]: dir[2] * amount }], `Moving "${a.parts[target].name}" ${Math.abs(amount)} mm ${dir[0].source.match(/\((\w+)/)[1]}.`);
  }
  const r = pick(rest); if (r.say) return r.say; target = r.i;
  const nm = a.parts[target].name;
  if (verb === 'delete' || verb === 'remove') return reply([{ op: 'delete_part', asset: id, part: target }], `Deleting "${nm}" from the assembly (undo brings it back).`);
  if (verb === 'hide') return reply([{ op: 'set_part_visible', asset: id, part: target, visible: false }], `Hiding "${nm}".`);
  return reply([{ op: 'set_part_visible', asset: id, part: target, visible: true }], `Showing "${nm}".`);

  function pick(phrase) { return pickFrom(phrase, thisWord && !norm(phrase).split(' ').filter((w) => w && !STOP.has(w)).length); }
  function pickFrom(phrase, useSel) {
    if (useSel) {
      if (sel && sel.id === id && a.parts[sel.i] && live(a.parts[sel.i])) return { i: sel.i };
      return { say: { ops: [], run: null, understood: false, say: 'Select a part first (click it in the view or in the Layers list), then say it again.' + tail } };
    }
    const f = findPart(a, phrase);
    if (f.i != null) return f;
    if (f.many) return { say: { ops: [], run: null, understood: false, say: `"${phrase.trim()}" fits ${f.many.length} parts (${f.many.slice(0, 4).map((k) => a.parts[k].name).join(', ')}${f.many.length > 4 ? ', …' : ''}). Name one of them, or select it and say "this part".${tail}` } };
    return { say: NONE };
  }
}
