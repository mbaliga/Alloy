// What a size or a hole in a request belongs to, settled on the design before the other readers look: a slot or hole that is said of a part ("the sd slot", "the slot for the camera") is that part's
// opening and never a row of vents, and a size said against the board ("5 mm longer than the board") is worked out from the board that is there. What cannot be settled is asked, never guessed. Pure functions.
import { N, LEN, TO_MM, inMm, findNamed, flat, clauseAt, MORE, LESS } from './read-words.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { makeScope } from '../../packages/core/src/expr.js';
import { partNames } from './part-words.js';

const S = (v) => String(+(+v).toFixed(2));
/** The outer size of the circuit board: { length, width } in mm, from an imported board or from the wizard's numbers; null when there is none. */
export function boardSize(P) {
  const b = (((P && P.pcb) || {}).components || []).find((c) => c.role === 'board' && c.box); if (b) return { length: b.box[1] - b.box[0], width: b.box[5] - b.box[4] };
  const has = new Set(((P && P.params) || []).map((p) => p.name)); if (!has.has('pcbL') || !has.has('pcbW') || P.features.some((f) => f.op === 'ref' && f.suppressed && Array.isArray(f.size) && f.size[0] === 'pcbL')) return null;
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

const PLAIN_HOLE = /^(?:i|id|would|like|higher|vents?|ventilation|cooling|air|heat|more|fewer|less|extra|new|another|bigger|larger|smaller|wider|narrower|longer|shorter|thinner|slimmer|wide|narrow|long|short|big|small|top|bottom|front|back|rear|left|right|side|sides|upper|lower|first|second|last|each|every|all|both|these|those|this|that|the|a|an|my|its|your|of|in|on|to|and|with|some|few|many|round|rect\w*|square|screw|bolt|mounting|mount|cable|ribbon|wire|strap|one|two|three|four|five|six|seven|eight|nine|ten|x|by|mm|cm|make|made|set|keep|give|want|need|have|get|change|size|widen|enlarge|increase|decrease|reduce|shrink|lengthen|shorten|please|much|bit|little|slightly|even|same|\d[\d.x×]*|open|close|cover|seal|fill|block|deep|tall|high|case|enclosure|housing|box|shell|lid|cap|wall|walls|is|are|be|should|must|at|most|least|honeycomb|through|also|it|only|just|move|shift|nudge|slide|raise|lower|push|drop|bring|put|up|down|upwards?|downwards?|further|farther|back|sideways|over|away|towards?|too|off|out|delete|remove|get|rid|take|from|for|copy|copies|duplicate|clone|repeat|mirror|array|smooth|fillet|chamfer|bevel|rotate|turn|tilt|spin|flip|corners?|edges?|degrees?|hide|show|unhide|erase|far|looks?|sits?|about|times)$/;
const ADDS = /\b(?:add|drill|cut|put|place|punch|create)\b|\b(?:an?|another|one)\s+(?:(?!(?:sd|card)\b)[\w.-]+\s+){0,3}(?:slots?|holes?)\s+(?:for|to)\b/, CHANGES = new RegExp(`${MORE.source}|${LESS.source}|\\b(?:close[ds]?|cover|seal|fill|block|reopen|restore|open|move|shift|raise|nudge|slide|lower|push|drop|bring|delete|remove|erase|get rid|take (?:out|away|off)|cop(?:y|ies)|duplicate|clone|repeat|mirror|array|round|smooth|fillet|chamfer|bevel|rotate|turn|tilt|flip|hide|show|unhide|too)\\b|\\d\\s*mm`);
/** "make the sd slot bigger" -> "make the sd opening bigger", when a part has that name. A name nobody has is said. { text } | { ask }. */
function holes(t, P) {
  const comps = (((P && P.pcb) || {}).components || []).filter((c) => c.role !== 'board'), open = comps.filter((c) => c.opening || (((P.pcb || {}).portOverrides || {})[c.name] || {}).remove); if (!open.length) return { text: t };
  const find = (words) => {
    const w = words.map((x) => x.replace(/^(?:card|memory|tf|microsd|micro-sd)$/, 'sd')).filter((x, i, a) => a.indexOf(x) === i), f = findNamed(open, w.join(' ')); if (!f.none) return f;
    const sd = w.includes('sd') ? findNamed(open, 'sd') : f; return sd.none ? findNamed(comps, w.join(' ')) : sd;
  };
  let ask = null, out = t.replace(/\b((?:[\w-]+ ){1,3})and ((?:the )?(?:[\w-]+ ){1,3})(holes|slots|windows)\b/g, (m, x, y, w) => { const n = (z) => find(z.trim().split(' ').filter((q) => !PLAIN_HOLE.test(q))); return n(x).one && n(y).one ? `${x}and ${y}openings` : m; }); // "the hdmi and usb data holes"
  for (let from = 0, k = 0; k < 6; k++) {
    const m = /\b(slots?|holes?|windows?|gaps?)\b(?:\s+(?:for|of|around|at)\s+(?:the |my |its |an? )?((?!(?:air|cooling|heat|the|vents?|ventilation)\b)[a-z][\w-]*(?:\s+(?!(?:and|but|with|to|by|is|are|should|must|a|in|on|at|\w+er|up|\d[\d.]*)\b)[a-z][\w-]*){0,3}))?/.exec(out.slice(from)); if (!m) break;
    const i = from + m.index, [a, b] = clauseAt(out, i, i + m[0].length), piece = out.slice(a, b), lead = out.slice(a, i).trim().split(/\s+/).filter((w) => w && !PLAIN_HOLE.test(w)), after = m[2] ? m[2].split(/\s+/).filter((w) => !PLAIN_HOLE.test(w)) : [], words = after.length ? after : lead; from = i + m[0].length;
    const moves = /\b(?:move|shift|nudge|slide|raise|lower|push|delete|remove)\b/.test(piece);
    if (!words.length && moves && /^holes?$/.test(m[1]) && !/\b(?:vents?|ventilation|air|cooling|heat|screw|bolt|mount\w*|cable|wire|strap|ribbon|round|small|big|top|bottom|side)\b/.test(piece)) { ask = ask || `Which hole? The openings are named after their parts, like "the ${flat(open[0].name)} opening". For the screw holes or the vents, say so.`; continue; }
    if (!words.length || /\b(?:vents?|ventilation)\b/.test(piece) || !CHANGES.test(piece) || ADDS.test(piece) || words.length > 5) continue;
    if (/^(?:gaps?|windows?|holes?)$/.test(m[1]) && find(words).none && !(moves && /^(?:holes?|windows?)$/.test(m[1]) && !(P.features || []).some((x) => words.some((w) => flat(x.name).split(' ').includes(w))))) continue; // "the gap round the lid": other readers know those
    if (/^(?:ports?|connectors?|sockets?|jacks?|plugs?|openings?)$/.test(words.join(' '))) { out = `${out.slice(0, a)}${piece.replace(m[0], 'openings')}${out.slice(b)}`; from = a; continue; }
    const f = find(words); if (f.none) { ask = ask || `No part with an opening is called "${words.join(' ')}": there is ${open.map((c) => plainPartName(c.name)).join(', ')}. For the slots that let air through, say "vents".`; continue; }
    const say = `${after.length ? `${flat((f.one || {}).name || words.join(' '))} ` : ''}opening${/s$/.test(m[1]) ? 's' : ''}`; let p = `${piece.slice(0, i - a)}${say}${piece.slice(i - a + m[0].length)}`;
    if (f.one && !after.length) { const at = p.indexOf(lead[0]); p = `${p.slice(0, at)}${flat(f.one.name)} ${p.slice(p.indexOf(say))}`; } // "the micro sd card slot": its own name, once
    out = `${out.slice(0, a)}${p}${out.slice(b)}`; from = a + p.length;
  }
  return ask ? { ask } : { text: out };
}

// What is said of the hole in the wall is done to the hole, whatever the verb: taking it away closes the wall, "too low" moves it up, and what a hole cannot do is answered. The part behind it is never changed in its place.
const HOLES = '(?:openings?|cut-?outs?)', WALL_PORT = /\b(?:ports?|connectors?|sockets?|jacks?)(?=\s+(?:in|on|of|through)\s+(?:the |my |its )?(?:walls?|case|enclosure|housing|shell|box|casing|sides?)\b)/, GONE = /\b(?:please\s+)?(?:delete|remove|erase|get rid of|take (?:out|away|off)|drop(?!.*\d))\b/;
const IN_WALL = new RegExp(`\\b(${HOLES})\\s+(?:in|on|of|through)\\s+(?:the |my |its )?(?:walls?|case|enclosure|housing|shell|casing)\\b`, 'g'), VERB = /\b(?:move|shift|nudge|slide|raise|lower|push|bring|put|drop|make|set|close[ds]?|seal|cover|fill|open|reopen|restore|delete|remove|erase|get rid of|take|widen|enlarge|shrink|increase|decrease|reduce)\b/;
const BACK = { low: 'up', high: 'down', left: 'right', right: 'left' }, side = (w) => ({ 'higher up': 'up', 'lower down': 'down' }[w] || w.replace(/wards?$/, ''));
const CANNOT = [
  [/\b(?:cop(?:y|ies)|duplicate|clone|repeat|mirror|array)\b/, 'An opening belongs to its part, so it is not copied. For another hole, tap the face and say "add a 5 mm hole here".'],
  [/\b(?:rotate|turn|tilt|spin|flip)\b/, 'An opening stays straight in front of its part, so it is not turned. It can be moved, made bigger or smaller, or closed.'],
  [/\b(?:round(?:ed)?|smooth|fillet|chamfer|bevel)\b(?!\s+(?:the |my )?(?:usb|soc|board)\b)/, 'An opening is cut with square corners, so they cannot be rounded. It can be moved, made bigger or smaller, or closed.'],
  [/^\s*(?:please\s+)?(?:hide|show|unhide)\b/, (n) => `An opening is a hole, so there is nothing to hide or show. Say "close the ${n} opening" to close the wall, or "hide ${n}" for the part behind it.`],
];
function onHole(t, P) {
  const open = (((P && P.pcb) || {}).components || []).filter((c) => c.opening); if (!open.length) return { text: t };
  let ask = null, out = t.replace(WALL_PORT, (m) => (/s$/.test(m) ? 'openings' : 'opening')).replace(IN_WALL, '$1');
  const who = `((?:the |my |all |every )*(?:[\\w-]+ ){0,5}?${HOLES})`, mm = `(${N}\\s*mm)`, FAR = '(?:further |farther |more )?(?:to(?:wards)? the )?', WAYS = '(higher up|lower down|upwards?|downwards?|up|down|left|right)';
  const rules = [
    [`${who} (?:is|are|sits?|looks?) (?:about |around )?(?:${mm} )?too (?:far (?:to the )?)?(low|high|left|right)`, (x, size, _n, way) => { if (size) return `move ${x} ${BACK[way]} ${size}`; ask = ask || `How far should it move ${BACK[way]}? Say it like "move ${x} ${BACK[way]} 1 mm".`; return null; }],
    [`${who} (?:is|are|looks?) (?:about |around )?(?:${mm} )?too (small|tight|big|large|loose|narrow|wide)`, (x, size, _n, how) => `make ${x} ${size ? `${size} ` : ''}${{ small: 'bigger', tight: 'bigger', big: 'smaller', large: 'smaller', loose: 'smaller', narrow: 'wider', wide: 'narrower' }[how]}`],
    [`(?:i(?:'d| would)? (?:want|need|like) |bring |put |get |have )?${who}(?: (?:should|must|needs? to|has to|have to|ought to|could|to))?(?: (?:be|go|move|sit|come))? (?:by )?(?:about |around )?${mm} ${FAR}${WAYS}`, (x, size, _n, way) => `move ${x} ${side(way)} ${size}`],
    [`(?:i(?:'d| would)? (?:want|need|like) |bring |put |get )?${who}(?: (?:should|must|needs? to|has to|have to|ought to|could|to))?(?: (?:be|go|move|sit|come))? ${FAR}${WAYS} (?:by )?(?:about |around )?${mm}`, (x, way, size) => `move ${x} ${side(way)} ${size}`],
    [`drop ${who} (?:down )?(?:by )?${mm}`, (x, size) => `move ${x} down ${size}`], [`take ${who} (?:away|out|off)`, (x) => `close ${x}`],
  ].map(([re, f]) => [new RegExp(`^\\s*(?:please )?${re}\\s*$`), f]);
  // "move the hdmi hole up 1 mm and 2 mm left", "make it wider and move it up 1 mm": the second half is about the same opening
  for (let k = 0; k < 3; k++) out = out.replace(new RegExp(`\\b((?:the |my )?(?:[\\w-]+ ){0,5}?${HOLES})\\b([^;]*?)((?:\\s*,|\\s+and|\\s+then)+\\s+)(?:(move|shift|nudge|raise|lower|push) it\\b|(?=${mm} ${FAR}${WAYS}(?:\\s*$|\\s*[,;]|\\s+and\\b)))`), (m, x, mid, join, verb) => { if (new RegExp(`\\b${HOLES}\\b`).test(mid)) return m; const w = x.replace(new RegExp(`^(?:the |my )?(?:please )?${VERB.source} `), ''); return `${x}${mid}${join}${verb || 'move'} ${w}${verb ? '' : ' '}`; });
  for (let from = 0, k = 0; k < 6; k++) {
    const m = new RegExp(`\\b${HOLES}\\b`).exec(out.slice(from)); if (!m) break;
    const i = from + m.index, own = out.slice(...clauseAt(out, i, i + m[0].length)), lists = !VERB.test(own), [a, b] = clauseAt(out, i, i + m[0].length, (q) => lists && VERB.test(q) && !new RegExp(HOLES).test(q) && !findNamed(open, q.replace(VERB, ' ').replace(/\b(?:the|my|please)\b/g, ' ').trim()).none); const [lead, tail] = [/^\s*/, /\s*$/].map((re) => re.exec(out.slice(a, b))[0]); let p = out.slice(a, b).trim(); // "delete the hdmi and usb data openings": the verb stands before the first of them
    const said = p.slice(0, Math.max(0, p.search(new RegExp(`\\b${HOLES}\\b`)))).replace(/\b(?:the|my|an?|please|hide|show|unhide|of)\b/g, ' ').trim(), f = said ? findNamed(open, said) : {}, name = flat((f.one || open[0]).name);
    const no = /\b(?:add|drill|punch)\b/.test(p) ? null : CANNOT.find(([re]) => re.test(p)); if (no) { ask = ask || (typeof no[1] === 'function' ? no[1](name) : no[1]); break; }
    for (const [re, to] of rules) { const g = re.exec(p); if (!g) continue; p = to(...g.slice(1)) || p; break; }
    if (GONE.test(p) && !/\d\s*mm/.test(p)) p = p.replace(GONE, 'close');
    out = `${out.slice(0, a)}${lead}${p}${tail}${out.slice(b)}`; from = a + lead.length + p.length;
  }
  return ask ? { ask } : { text: out };
}

/** whose(text, project, cased) -> { text } the request with each size and hole given to the thing it is said of, or { ask } a plain reason when it cannot be. cased: the project with a case round its board. */
export function whose(text, P, cased = P) {
  const renamed = /^\s*(?:please\s+)?rename\s+(?:the |my )?(.+?\s(?:hole|slot|opening|cut-?out|window))\s+(?:to|as)\s/i.exec(text); if (P && renamed && !partNames(P).some((n) => flat(n) === flat(renamed[1])) && (((P.pcb || {}).components) || []).some((c) => c.opening)) return { ask: `An opening has no name of its own: it goes by its part. To rename the part, say "rename ${renamed[1].toLowerCase().replace(/\s+\S+$/, '')} to ...".` };
  if (!P || /["“”]/.test(text) || /^\s*(?:please\s+)?(?:engrave|emboss|write|letter|label|rename|call)\b/i.test(text)) return { text };
  let t = inMm(String(text).toLowerCase()), was = t; const c = against(t, cased); if (c.ask) return c; t = c.text;
  if (partNames(P).length) t = t.replace(new RegExp(`\\b(?:for|around|round)\\s+(?:this|the|my|our)\\s+(?:circuit\\s+)?(?:board|pcb),?\\s+(?:that|which)\\s+is\\s+(?=(?:at (?:most|least) )?${N}\\s*mm\\b|(?:at (?:most|least) )?${N}\\s*x)`, 'g'), ' '); // the board that was imported has its size, so the size is the case's
  const h = holes(t, P); if (h.ask) return h; const g = onHole(h.text, P); if (g.ask) return g; t = g.text;
  return { text: t === was ? text : t.replace(/ {2,}/g, ' ').trim() };
}
