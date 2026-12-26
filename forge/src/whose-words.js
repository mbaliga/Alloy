// What a size or a hole in a request belongs to, settled on the design before the other readers look: a slot or hole that is said of a part ("the sd slot", "the slot for the camera") is that part's
// opening and never a row of vents, and a size said against the board ("5 mm longer than the board") is worked out from the board that is there. What cannot be settled is asked, never guessed. Pure functions.
import { N, LEN, TO_MM, inMm, findNamed, flat, clauseAt, MORE, LESS } from './read-words.js';
import { makeScope } from '../../packages/core/src/expr.js';
import { partNames } from './part-words.js';

const S = (v) => String(+(+v).toFixed(2));
/** The outer size of the circuit board: { length, width } in mm, from an imported board or from the wizard's numbers; null when there is none. */
export function boardSize(P) {
  const b = (((P && P.pcb) || {}).components || []).find((c) => c.role === 'board' && c.box); if (b) return { length: b.box[1] - b.box[0], width: b.box[5] - b.box[4] };
  const has = new Set(((P && P.params) || []).map((p) => p.name)); if (!has.has('pcbL') || !has.has('pcbW')) return null;
  try { const sc = makeScope(P.params); return { length: sc.ev('pcbL'), width: sc.ev('pcbW') }; } catch (_) { return null; }
}
const BOARD = '(?:(?:the|my|this|its|our)\\s+)?(?:circuit\\s+)?(?:board|pcb|circuit)(?:\\s+(?:itself|is))?', NOW = '(?:(?:it|this|that) (?:is|was)(?: now)?|now|before|currently|the (?:current|present) (?:one|case|size|box)|(?:the |this )?(?:case|enclosure|housing|box|shell)(?: is)?(?: now)?|today|at present)';
const AXIS = { longer: 'length', wider: 'width', taller: 'height', higher: 'height', deeper: 'height', shorter: 'length', narrower: 'width', lower: 'height', bigger: '', larger: '', smaller: '' }, SIDES = '(?:\\s+(?:on|at)\\s+(each|both|either|every|all)(?:\\s+(?:sides?|ends?))?)?';
/** "5 mm longer than the board" -> "70 mm long"; "2 mm wider than it is now" -> "2 mm wider". { text } | { ask }. */
function against(t, P) {
  let ask = null; const say = (why) => { ask = ask || why; return ' '; };
  const text = t.replace(new RegExp(`${N}\\s*${LEN}\\s+(?:(?:more|extra)\\s+)?(${Object.keys(AXIS).join('|')})\\s+(?:all (?:round|around)\\s+)?than\\s+(?!\\d)([^,;.]+?)${SIDES}(?=\\s*(?:$|[,;.]|\\band\\b|\\bbut\\b|\\bwith\\b))`, 'g'), (m, n, u, w, what, side) => {
    const mm = TO_MM(n, u), own = AXIS[w], down = /^(?:shorter|narrower|lower|smaller)$/.test(w), both = side ? 2 : 1;
    if (new RegExp(`^${NOW}$`).test(what.trim())) return `${S(mm * both)} mm ${w}`;
    if (/^(?:the |its |my )?(?:plugs?|parts?|connectors?|sockets?|cables?)(?: (?:itself|is))?$/.test(what.trim())) return say('An opening is as large as its part and a little more. Say its own size, like "make the hdmi opening 14 mm wide", or "make the hdmi opening 2 mm wider".'); // said of an opening
    if (!new RegExp(`^${BOARD}$`).test(what.trim())) return say(`"${m.trim()}" was not done. I only know the size of the case and of the board. Say the size itself, like "100 mm long".`);
    const b = boardSize(P); if (!b) return say('There is no board here to compare with. Say the size itself, like "100 mm long".');
    if (own === 'height') return say('The board is flat, so a height is not measured from it. Say the height itself, like "20 mm high".');
    const at = (k) => S(b[k] + (down ? -1 : 1) * mm * both);
    return own ? `${at(own)} mm ${own === 'length' ? 'long' : 'wide'}` : `${at('length')} mm long, ${at('width')} mm wide`;
  });
  const same = ask ? '' : text.replace(new RegExp(`\\bas (long|wide) as ${BOARD}(?=\\s*(?:$|[,;.]|\\band\\b|\\bbut\\b))`, 'g'), (m, w) => { const b = boardSize(P); return b ? `${S(b[w === 'long' ? 'length' : 'width'])} mm ${w}` : m; });
  return ask ? { ask } : { text: same };
}

const PLAIN_HOLE = /^(?:vents?|ventilation|cooling|air|heat|more|fewer|less|extra|new|another|bigger|larger|smaller|wider|narrower|longer|shorter|thinner|slimmer|wide|narrow|long|short|big|small|top|bottom|front|back|rear|left|right|side|sides|upper|lower|first|second|last|each|every|all|both|these|those|this|that|the|a|an|my|its|your|of|in|on|to|and|with|some|few|many|round|rect\w*|square|screw|bolt|mounting|mount|cable|ribbon|wire|strap|one|two|three|four|five|six|seven|eight|nine|ten|x|by|mm|cm|make|made|set|keep|give|want|need|have|get|change|size|widen|enlarge|increase|decrease|reduce|shrink|lengthen|shorten|please|much|bit|little|slightly|even|same|\d[\d.x×]*|open|close|cover|seal|fill|block|deep|tall|high|case|enclosure|housing|box|shell|lid|cap|wall|walls|is|are|be|should|must|at|most|least|honeycomb|through|also|it|only|just)$/;
const ADDS = /\b(?:add|drill|cut|put|place|punch|create)\b|\b(?:an?|another|one)\s+(?:(?!(?:sd|card)\b)[\w.-]+\s+){0,3}(?:slots?|holes?)\s+(?:for|to)\b/, CHANGES = new RegExp(`${MORE.source}|${LESS.source}|\\b(?:close[ds]?|cover|seal|fill|block|reopen|restore|open|move|shift|raise)\\b|\\d\\s*mm`);
/** "make the sd slot bigger" -> "make the sd opening bigger", when a part has that name. A name nobody has is said. { text } | { ask }. */
function holes(t, P) {
  const comps = (((P && P.pcb) || {}).components || []).filter((c) => c.role !== 'board'), open = comps.filter((c) => c.opening || (((P.pcb || {}).portOverrides || {})[c.name] || {}).remove); if (!open.length) return { text: t };
  const find = (words) => {
    const w = words.map((x) => x.replace(/^(?:card|memory|tf|microsd|micro-sd)$/, 'sd')).filter((x, i, a) => a.indexOf(x) === i), f = findNamed(open, w.join(' ')); if (!f.none) return f;
    const sd = w.includes('sd') ? findNamed(open, 'sd') : f; return sd.none ? findNamed(comps, w.join(' ')) : sd;
  };
  let ask = null, out = t;
  for (let from = 0, k = 0; k < 6; k++) {
    const m = /\b(slots?|holes?|windows?|gaps?)\b(?:\s+(?:for|of|around|at)\s+(?:the |my |its |an? )?((?!(?:air|cooling|heat|the|vents?|ventilation)\b)[a-z][\w-]*(?:\s+(?!(?:and|but|with|to|by|is|are|should|must|a|in|on|at|\w+er|up|\d[\d.]*)\b)[a-z][\w-]*){0,3}))?/.exec(out.slice(from)); if (!m) break;
    const i = from + m.index, [a, b] = clauseAt(out, i, i + m[0].length), piece = out.slice(a, b), lead = out.slice(a, i).trim().split(/\s+/).filter((w) => w && !PLAIN_HOLE.test(w)), after = m[2] ? m[2].split(/\s+/).filter((w) => !PLAIN_HOLE.test(w)) : [], words = after.length ? after : lead; from = i + m[0].length;
    if (!words.length || /\b(?:vents?|ventilation)\b/.test(piece) || !CHANGES.test(piece) || ADDS.test(piece) || words.length > 5) continue;
    if (/^(?:gaps?|windows?|holes?)$/.test(m[1]) && find(words).none) continue; // "the gap round the lid": other readers know those
    if (/^(?:ports?|connectors?|sockets?|jacks?|plugs?|openings?)$/.test(words.join(' '))) { out = `${out.slice(0, a)}${piece.replace(m[0], 'openings')}${out.slice(b)}`; from = a; continue; }
    const f = find(words); if (f.none) { ask = ask || `No part with an opening is called "${words.join(' ')}": there is ${open.map((c) => c.name).join(', ')}. For the slots that let air through, say "vents".`; continue; }
    const say = `${after.length ? `${flat((f.one || {}).name || words.join(' '))} ` : ''}opening${/s$/.test(m[1]) ? 's' : ''}`; let p = `${piece.slice(0, i - a)}${say}${piece.slice(i - a + m[0].length)}`;
    if (f.one && !after.length) { const at = p.indexOf(lead[0]); p = `${p.slice(0, at)}${flat(f.one.name)} ${p.slice(p.indexOf(say))}`; } // "the micro sd card slot": its own name, once
    out = `${out.slice(0, a)}${p}${out.slice(b)}`; from = a + p.length;
  }
  return ask ? { ask } : { text: out };
}

/** whose(text, project, cased) -> { text } the request with each size and hole given to the thing it is said of, or { ask } a plain reason when it cannot be. cased: the project with a case round its board. */
export function whose(text, P, cased = P) {
  if (!P || /["“”]/.test(text) || /^\s*(?:please\s+)?(?:engrave|emboss|write|letter|label|rename|call)\b/i.test(text)) return { text };
  let t = inMm(String(text).toLowerCase()), was = t; const c = against(t, cased); if (c.ask) return c; t = c.text;
  if (partNames(P).length) t = t.replace(new RegExp(`\\b(?:for|around|round)\\s+(?:this|the|my|our)\\s+(?:circuit\\s+)?(?:board|pcb),?\\s+(?:that|which)\\s+is\\s+(?=(?:at (?:most|least) )?${N}\\s*mm\\b|(?:at (?:most|least) )?${N}\\s*x)`, 'g'), ' '); // the board that was imported has its size, so the size is the case's
  const h = holes(t, P); if (h.ask) return h; t = h.text;
  return { text: t === was ? text : t.replace(/ {2,}/g, ' ').trim() };
}
