// A request in an empty project. Two things need no file: the board that comes with Forge ("design a pi zero enclosure") and a plain box and lid of a stated size ("box 100 x 60 x 30 mm").
// Each gives the project to start from, and the rest of the sentence is read on it, so one request makes the whole thing. Anything else is answered with the ways to begin. Pure.
import { an } from '../../packages/core/src/article.js';
import { applyOps, emptyProject, wizardProject, WIZARD_DEFAULTS } from '../../packages/core/src/model.js';
import { wizardProblems, lipWords, boardNeeds } from '../../packages/core/src/box-lid.js';
import { PLATE_MOST } from './box-words.js';
import { starterProject, isExample, STARTER } from './starter.js';
import { sizesIn, CASE, inMm } from './read-words.js';
import { sizeAsk, sizeWays, fromFront } from './size-grammar.js';
import { readHoles, placePosts, NO_POSTS } from './post-words.js';
import { readWall, COLOUR_SAID } from './case-words.js';
import { readSizes } from './size-subject.js';
import { insideSizes } from './wish-words.js';
import { BOX, BOARD, LOOKS, OWN_SIZE, SAID_OUT, PARTS_HIGH, things, sizeOf } from './size-of-what.js';
import { findPartIn } from './part-words.js';

export const nothingYet = (P) => !!P && !(P.features || []).length && !Object.keys(P.assets || {}).length;
const PI = '(?:raspberry\\s*)?(?:r?pi|raspberry)[\\s-]*(?:zero|0)(?:[\\s-]*(?:version|v)?\\s*2)?(?:[\\s-]*wh?\\b)?(?:\\s+(?:board|computer|pcb))?', PI_RE = new RegExp(`\\b${PI}(?![\\w])`, 'i');
/** Does a request name the board that comes with Forge? */
export const namesStarter = (text) => PI_RE.test(String(text || ''));
/** The request without that name: "design a pi zero enclosure" is "design a enclosure", and the name alone asks for a case. */
export function withoutStarter(text) {
  const t = String(text || '').replace(new RegExp(`\\s*\\b(?:for|around|round|of|that fits|to fit|to hold|fitting|on|with)\\s+(?:(?:a|an|the|my|our|this)\\s+)*${PI}(?![\\w])(?:'s)?`, 'gi'), ' ').replace(new RegExp(`\\b${PI}(?![\\w])(?:'s)?`, 'gi'), ' ').replace(/\s+/g, ' ').trim();
  return /[a-z]/i.test(t.replace(/\b(?:please|an?|the|my|i|want|need|have|got|make|build|create|design|me|for|with|and)\b/gi, '')) ? t : 'design an enclosure';
}
const LOAD = new RegExp(`^\\s*(?:please\\s+)?(?:load|open|show|import|use|add|start with|give me)\\s+(?:me\\s+)?(?:(?:a|an|the|my)\\s+)*${PI}\\s*[.!]?\\s*$`, 'i');
const OTHER_BOARD = /\b(raspberry pi(?: ?\d\w*(?: plus| model \w\+?)?| pico(?: ?\d)?(?: ?w)?)?|pi ?(?:3|4|5|pico)\w*|arduino(?: (?:uno|nano|mega|micro|leonardo|due|zero))?(?: r\d)?|esp-?(?:32|8266)(?:[- ]?[cs]\d)?|nodemcu|teensy(?: ?\d(?:\.\d)?)?|stm32\w*|blue ?pill|feather|xiao|jetson(?: nano)?|beagle ?bone\w*|orange ?pi\w*|banana ?pi\w*|micro:?bit|nucleo\w*|rp2040)\b/i;
export const WAYS = [{ act: 'pizero', label: 'Use the Pi Zero board' }, { act: 'upload', label: 'Upload a PCB' }, { act: 'box', label: 'Plain box and lid' }];
/** The same for a request: the board button carries on with a case that was asked for, and its wishes. */
export const waysFor = (text) => { const t = String(text || '').trim().replace(/[.!\s]+$/, ''), wants = new RegExp(`\\b(?:${CASE}|vents?|compact|honeycomb|design)\\b`, 'i').test(t); return WAYS.map((w) => (w.act === 'pizero' && wants ? { ...w, text: OTHER_BOARD.test(t) ? 'design an enclosure for the pi zero' : `${t} for the pi zero` } : w)); };
const NAMES = new RegExp(`\\b(?:(?:a|an|the|my|one|new|plain|simple|small|little|project|electronics?|plastic|rectangular|lidded|i|we|want|need|would like|make|build|create|design|generate|give me|me|please)\\s+)*(?:${CASE})(?:\\s+(?:and|with|plus)\\s+(?:a |an |its )?(?:lid|cover|cap))?\\b|\\b(?:with|and)\\s+(?:a |an )?(?:lid|cover|cap)\\b`, 'g');
const PLAIN = /^(?:a|an|the|my|one|new|plain|simple|small|little|just|only|empty|hollow|project|electronics?|plastic|rectangular|lidded|make|build|create|design|generate|give|me|i|we|want|need|for|with|and|of|in|on|to|from|that|this|is|please|x|by|mm|inside|outside|inner|outer)$/;

/** What a box is for, in the words after it. */
const USE = /\b(?:for|around|round|to (?:hold|keep|store|carry|fit)|that (?:holds?|keeps?|stores?|fits?)|holding|storing)\s+(?:(?!\b(?:with|and|in|from)\b)[^,;\d])*/;


/** The sizes said in one go with the first one: nothing but commas and joining words between them. */
const oneGo = (t, list, first) => { const out = [first]; for (const way of [1, -1]) for (let k = list.indexOf(first) + way, last = first; list[k]; k += way) { const [a, b] = way > 0 ? [last, list[k]] : [list[k], last]; if (a.index !== b.index && !/^(?:[\s,;x×)]|mm|and|by|is|it|its|the|then)*$/.test(t.slice(a.index + a.text.length, b.index))) break; last = list[k]; way > 0 ? out.push(last) : out.unshift(last); } return out; };
/** What is said after the sizes, without the words that join it to them. */
const tidy = (s) => s.replace(/^\s*(?:mm)?[\s,;.]*(?:and\s+|with\s+)?/, '').replace(/[\s,;.]*(?:\b(?:with|and)\b[\s,;]*)*$/, '').trim();
const PORT_AT = /\busb(?:[- ]?c)?\b(?:\s+(?:port|opening|cut-?out|connector|hole))?(?:\s+(?:is\s+)?(?:on|at|in|to)\s+(?:the\s+)?(front|back|rear|left|right)(?:\s+(?:side|wall|end))?)?/g, WALL_OF = { front: '-y', back: '+y', rear: '+y', left: '-x', right: '+x' };
/** The plain box and lid of a stated size, outside or inside: { project, rest, said, ops } | { no } | { ask: the sizes, when they may be of what goes in it } | { doubt: a size that is not clear } | null when no size of a box is said. What else the sentence holds comes back in `rest`. */
function boxOf(text) {
  const holes = readHoles(` ${inMm(String(text).toLowerCase(), { metres: true })} `);
  let t = holes.rest.replace(/,?\s*\bclose the [\w -]+? opening\b|,?\s*\b(?:with no|without|no)\s+(?:any\s+)?(?:holes?|openings?|ports?|cut-?outs?|vents?|screws?|usb(?:[- ]?c)?)\b(?:\s+(?:and|or)\s+(?:holes?|openings?|ports?|cut-?outs?|vents?|screws?)\b)?/g, ' '); const M = '(\\d+(?:\\.\\d+)?)(?: ?mm)?';
  t = t.replace(new RegExp(`\\b(${BOX})\\s+${M}\\s+${M}\\s+${M}(?![\\w.]|\\s*(?:x|by|×|walls?|long|wide|high|tall|deep|length|width|height|depth))`), '$1 $2 x $3 x $4 mm'); // "box 100 60 30"
  const boxed = new RegExp(`\\b${BOX}\\b`).test(t) || insideSizes(t); if (!boxed && !/^\s*[\d.]+\s*(?:mm\s*)?(?:x|by|×)/.test(t) && !new RegExp(`\\b${BOARD}\\b`).test(t)) return null;
  if (/\b(?:sketch|draw|extrude|cylinder|sphere|cone|tube|solid)\b/.test(t)) return null;
  const usb = [...t.matchAll(PORT_AT)][0], side = WALL_OF[(usb || [])[1]] || '-y'; if (usb) t = t.replace(PORT_AT, ' ');
  const w = { ...WIZARD_DEFAULTS, ports: usb ? WIZARD_DEFAULTS.ports.map((p) => ({ ...p, side })) : [] }, own = readWall(t, null); if (own && own.wall) { w.wall = own.wall; t = own.rest; }
  // the words in front of "box" say what kind it is ("a sensor box", "big wooden box"): they are no thing of their own, and the box is made without them. "A 90 x 50 x 20 mm battery needs a box" names a thing before it
  const kinds = [], keep = []; t = t.replace(new RegExp(`((?:(?<![\\w.])[a-z][\\w'-]*\\s+)+)(?=${BOX}\\b)`, 'g'), (run) => { const q = /^.*\b(?:an?|the|my|our|one|in|into|inside|needs?|wants?)\s/.exec(run), lead = q && things(q[0]).length + (new RegExp(`\\b${BOARD}\\b`).test(q[0]) ? 1 : 0) ? q[0] : '', m = run.slice(lead.length); return lead + m.split(/\s+/).filter(Boolean).map((x) => (PLAIN.test(x) ? (/^(?:plain|simple|small|little|just|only|empty|hollow|project|electronics?|plastic|rectangular|lidded)$/.test(x) ? '' : x) : ((LOOKS.test(x) ? keep : kinds).push(x), ''))).filter(Boolean).join(' ') + ' '; }).replace(new RegExp(`\\b${BOX}\\b`, 'g'), (m) => (new RegExp(`^${CASE}$`).test(m) ? m : (kinds.push(m), 'box')));
  const inner = insideSizes(t); if (inner) t = ` ${inner.rest} `; let parts = 0; if (new RegExp(`\\b${BOARD}\\b`).test(t)) for (const re of PARTS_HIGH) { const m = re.exec(t); if (m) { parts = +m[1]; t = t.replace(m[0], ' '); break; } }
  const list = fromFront(sizesIn(t)).filter((q) => q.how === 'set'), first = list.find((q) => q.axis !== 'height') || list[0], group = first ? oneGo(t, list, first) : [], doubt = sizeAsk(group), at = (k) => group.find((q) => q.axis === k) || list.find((q) => q.axis === k); if (doubt) return { doubt, text: t.trim() };
  const L = at('length'), W = at('width'), H = at('height'); if (!L || !W) return null;
  const ends = (q) => q.index + q.text.length, whose = sizeOf(t, group[0].index, ends(group.at(-1))), inside = inner && H && group.includes(H) && !new RegExp(`^\\s*(?:mm\\s+)?${BOARD}\\b`).test(t.slice(ends(group.at(-1)))), board = whose === 'board' && !inside; if (!boxed && !board && !/^\s*[\d.]/.test(t)) return null; // "my board is 90 x 50 mm" is enough
  // whose height it is: in one row with the other two, or joined to them, it is the board's with its parts on; said of the box, or before the board, it is the box's. Anything else is asked about
  const between = board && H && H.index > W.index ? t.slice(ends(W), H.index) : '', tall = !board || !H || inner ? 'box' : H.index === L.index || /^(?:[\s,x]|mm|and|by|is|it)*$/.test(between) && H.index > W.index && !(W.row && /,/.test(between)) || /\b(?:it|that|which) is\s*$/.test(between) || H.index < L.index && group.includes(H) && !OWN_SIZE.test(t.slice(0, H.index)) ? 'board' : H.index < L.index || new RegExp(`\\b${BOX}\\b`).test(between) || SAID_OUT.test(t.slice(ends(H))) ? 'box' : 'ask';
  if (tall === 'ask' && H.mm > PLATE_MOST) return { askHigh: H.mm, size: [L.mm, W.mm], more: [...keep, own && own.wall ? `${own.wall} mm walls` : '', tidy(t.slice(ends(H)))].filter(Boolean).join(', ') };
  const named = !board && new RegExp(`\\b${BOX}\\b`).test(t) ? USE.exec(t) : null; // "a box for my drill bits": what it is for, which is no wish
  const other = !board && readSizes(t, emptyProject()).sizes.some((q) => q.of && [L, W, H].some((x) => x && x.index === q.index)); if (!board && !inner && whose === 'thing' || other && !inner && whose === 'box') {
    if (whose !== 'thing' && !named) return null; const tail = t.slice(ends(group.at(-1)));
    return { ask: [L.mm, W.mm, ...(H ? [H.mm] : [])], more: [[...keep, 'box'].join(' '), [own && own.wall ? `${own.wall} mm walls` : '', /^\s*(?:mm)?\s*(?:$|[,;]|with\b|and\b|in\b)/.test(tail) ? tail.replace(/^\s*(?:mm)?[\s,;]*(?:and\s+)?/, '').replace(new RegExp(`\\b${BOX}\\b`, 'g'), ' ').replace(/[\s,;]*(?:\b(?:with|and|in|an?|needs?)\b[\s,;]*)*$/, '').trim() : ''].filter(Boolean).join(', ')] };
  }
  if (named) t = `${t.slice(0, named.index)}${' '.repeat(named[0].length)}${t.slice(named.index + named[0].length)}`;
  const r1 = (v) => Math.round(v * 100) / 100, wall = inner ? 0 : 2 * w.wall, plates = inner ? 0 : w.floor + w.lidT;
  w.board = board ? 'given' : 'none'; if (!board || !holes.posts) w.standoffH = 0; // posts only where the holes are said, or posts are asked for; a box for loose things has no board in it
  if (board) { w.pcbL = L.mm; w.pcbW = W.mm; if (holes.screwD) w.screwD = holes.screwD; if (H && tall === 'box') w.innerH = r1(inner ? H.mm : H.mm - w.floor - w.lidT); else if (H && H.mm <= PLATE_MOST) w.pcbT = H.mm; else if (H) w.boardH = H.mm; if (parts) w.boardH = r1(w.pcbT + parts); if (w.boardH && !(H && tall === 'box')) w.innerH = Math.max(w.innerH, r1(boardNeeds(w))); }
  else { w.pcbL = r1(L.mm - wall - 2 * w.clr); w.pcbW = r1(W.mm - wall - 2 * w.clr); w.innerH = r1((H ? H.mm : 30) - plates); }
  const S = (v) => String(r1(v)), low = board ? boardNeeds(w) : w.lipH; w.cornerR = Math.min(w.cornerR, Math.max(1, Math.floor(Math.min(L.mm, W.mm) / 8)));
  if (!(w.pcbL > 0 && w.pcbW > 0)) return { no: 'That is too small for a box with walls and a lid. Say a larger size, like "box 100 x 60 x 30 mm".' };
  if (w.innerH < low - 1e-6) return { no: `A box with a lid has to be ${S(Math.ceil((low + plates) * 10 - 1e-6) / 10)} mm high or more${inner ? ' inside' : ''}.` };
  const posts = board && holes.posts ? placePosts(holes, w.pcbL, w.pcbW) : null; if (posts && posts.no) return { no: posts.no };
  w.holeInset = posts ? posts.inset : Math.min(w.holeInset, r1(Math.min(w.pcbL, w.pcbW) / 2 - 0.5)); const bad = wizardProblems(w)[0]; if (bad) return { no: bad.text };
  for (const q of new Set([L, W, H].map((x) => x && x.text).filter(Boolean))) t = t.replace(q, ' '); const second = !board && new RegExp(`\\d[^,;]*\\b${BOARD}\\b|\\b${BOARD}\\b[^,;]*\\d`).exec(t); // "box 120 x 80 x 40 mm for a 90 x 50 mm board": the board has a size of its own, and is read on the box
  const inL = w.pcbL + 2 * w.clr, inW = w.pcbW + 2 * w.clr, out = [inL + 2 * w.wall, inW + 2 * w.wall, w.floor + w.innerH + w.lidT], size = (l) => l.map(S).join(' × ');
  const rest = second ? [...keep, t.replace(new RegExp(`^.*?\\b(?:${CASE})\\b`), ' ').replace(/\s+/g, ' ').trim(), holes.words].filter(Boolean).join(', ') : [...keep, t.replace(NAMES, ' ')].join(', ').replace(new RegExp(`\\b(?:for|of|by|a|an|the|my|circuit|pcb|board|mm|with|and|that is|outside|outer|overall|in size|dimensions?|measurements?|size|sized|measuring|add|put|i|we|need|want|me|make|give|needs|it|it is|is${board ? '|have|has|got|wants|in|into|room|fit|fits|fitting|that|which|holds?|to hold|lidded|its' : ''})\\b`, 'g'), ' ').replace(/(?<!\d)\.|\.(?!\d)|[\s,;!()]+/g, ' ').trim();
  const P = wizardProject({ ...w, name: 'Box and lid', follows: inner ? 'inside' : 'outside' }), held = board ? (posts ? ` ${[posts.say, posts.hint].filter(Boolean).join(' ')}` : holes.none || second ? '' : ` ${NO_POSTS}`) : '';
  return { project: P, of: board ? 'board' : second ? 'both' : 'box', ops: posts ? posts.ops(P) : [], kinds: kinds.join(' '), rest, held, said: `Made a box and lid, ${inner && !board ? `${size([inL, inW, w.innerH])} mm inside and ${size(out)} mm outside` : `${size(out)} mm outside${board ? '' : ` and ${size([inL, inW, w.innerH])} mm inside`}`}${H || board ? '' : ' (30 mm high, because no height was said)'}. ${board ? `It holds a board of ${S(w.pcbL)} × ${S(w.pcbW)} mm, ${w.boardH ? `${S(w.boardH)} mm` : `up to ${S(w.innerH - w.standoffH - w.lipH)} mm`} high with its parts` : lipWords(w).slice(0, -1)}${usb ? `. An opening for a USB-C plug is in the ${{ '-y': 'front', '+y': 'back', '-x': 'left', '+x': 'right' }[side]} wall` : ''}` };
}

/**
 * planStart(text, project, read) -> { start, ops, run, say, note, understood } | { ops: [], say, choices } | null. read(text, project) reads the rest of the sentence on the new project.
 * null: not an empty project.
 */
export function planStart(text, project, read) {
  if (!nothingYet(project)) return null;
  const pi = namesStarter(text), say = (why) => ({ ops: [], run: null, say: why, understood: true, refused: true, choices: waysFor(text) });
  if (pi) {
    const start = starterProject(), made = ' for the built-in Pi Zero 2 W board';
    if (LOAD.test(text)) return { start, ops: [], run: null, say: 'Loaded the built-in Pi Zero 2 W board. Say "design an enclosure" to make a case for it.', note: STARTER.note, understood: true };
    const r = read(withoutStarter(text), start); if (!r.ops.length) return { ...r, start, note: STARTER.note, say: `Loaded the built-in Pi Zero 2 W board. ${r.say}`, understood: true };
    return { ...r, start, note: STARTER.note, say: /^Designed a fitted enclosure/.test(r.say) ? r.say.replace('Designed a fitted enclosure', `Designed a fitted enclosure${made}`) : `Loaded the built-in Pi Zero 2 W board. ${r.say}` };
  }
  const other = OTHER_BOARD.exec(text), box = boxOf(other ? text.replace(new RegExp(`(?<![\\w.-])${other[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(?:board|pcb))?(\\s+(?:project\\s+)?${BOX}\\b)?`, 'i'), (m, box) => (box ? ` ${box} ` : ' board ')) : text), file = other ? `Forge has no file for ${/^(?:arduino|raspberry|teensy|esp|pi)/i.test(other[1]) ? 'that board' : `"${other[1]}"`}` : '';
  if (box && box.ask) { const n = (v) => String(Math.round(v * 100) / 100), list = (add) => box.ask.map((v, i) => n(v + add[i])); return { ...say(`Is ${list([0, 0, 0]).join(' × ')} mm the size of the box, or of what goes in it?`), choices: [['size-box', 'The box', [0, 0, 0], ''], ['size-thing', 'What goes in it', [2, 2, 4], ' inside']].map(([act, label, add, how]) => ({ act, label, text: [`${box.more[0]} ${list(add).join(' x ')} mm${how}`, box.more[1]].filter(Boolean).join(', ') })) }; } // 1 mm round it, and the lid's lip over it
  if (box && box.askHigh) { const [l, w] = box.size, hi = box.askHigh; return { ...say(`Is ${hi} mm the height of the box, or of the board with its parts?`), choices: [['size-box', 'The box', `box ${hi} mm high for a board of ${l} x ${w} mm`], ['size-thing', 'The board', `box for a board of ${l} x ${w} x ${hi} mm`]].map(([act, label, text]) => ({ act, label, text: [text, box.more].filter(Boolean).join(', ') })) }; }
  if (box && box.doubt) return { ...say(box.doubt.ask), of: 'box', choices: sizeWays(box.doubt, box.text) };
  if (box && box.no) return { ...say(`Nothing was made. ${box.no}`), of: 'box' };
  if (box) { const at = box.ops.length ? applyOps(box.project, box.ops, { actor: 'user' }).project : box.project, r = box.rest ? read(box.rest, at) : null, more = r && r.ops.length ? ` ${r.say}` : r && /[a-z]{3}/.test(box.rest) ? ` Not used: "${[box.kinds, box.rest].filter(Boolean).join(' ')}".` : '', kind = box.kinds && !(r && !r.ops.length && /[a-z]{3}/.test(box.rest)) ? ` Not used: "${box.kinds}".` : ''; return { start: box.project, of: box.of, ops: [...box.ops, ...(r ? r.ops : [])], run: null, say: `${file ? box.said.replace('. ', `. ${file}, so the box has no openings${/ board of /.test(box.said) ? '' : ' or posts'} for it. `) : box.said}.${box.held}${more}${kind}`, understood: true }; }
  if (other) return say(`${file}. Only the Pi Zero 2 W is built in. Upload the board (STEP, or an IDF pair) and Forge designs round it.`);
  return null;
}
// ───────── the example is open and the sentence is about something else
const NEW = new RegExp(`^(?:(?:please|ok|okay|can you|could you|i (?:want|need|would like)(?: to)?|let'?s|how do i|no|now|and)[,\\s]+)*(?:(?:(?:start|open|create|make|begin|go to|give me)\\s+)?(?:with )?(?:an?\\s+|the\\s+)?(?:(?:brand )?new|empty|blank|fresh|clean)\\s+(?:empty |blank )?(?:project|design|file|document|start|page|sheet|slate)|(?:start|begin)\\s+(?:(?:it|this|all|everything)\\s+)?(?:(?:all )?over|again|afresh|fresh|anew|new|from scratch|from zero)|(?:clear|reset|delete|remove|discard|close)\\s+(?:everything|all|it all|(?:the|this) (?:project|example)))(?:\\s+(?:again|please|now))*$`);
const MINE = /\b(?:my|our) own (?:[\w-]+ )?(?:board|pcb|circuit)\b|\b(?:another|a different|a custom|the wrong|not my|not the right) (?:board|pcb|circuit)\b|^i (?:don'?t|do not) (?:have|own|use|want) (?:an?|the) (?:raspberry )?pi\b|^(?:i have|i'?ve got|we have|here is|this is) (?:a|my|our) (?:custom )?(?:board|pcb|circuit)$/;
const bare = (text) => String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?\s]+$/, '').replace(/\s+/g, ' ').trim(), ASKED = /["“”]|^\s*(?:what|how|why|which|who|where|when|is|are|does|did|do|rename|label|engrave|write|call)\b/i;
/** "New project", "start over": a request for an empty page. */
export const asksNew = (text) => NEW.test(bare(text));
const ROUND_BOARD = /\b(?:honeycomb|hex\w*|pattern\w*|textur\w*|voronoi|lattice|organic|tapered|bullet|snap\S*|clam\s?shell|sleeve|sliding|rugged|compact|vents?|ventilat\w*|ports?|connectors?|chip|soc|hdmi|gpio|sd|camera)\b/;
/** The words of a size that is for the case of the board in view: "make it 90 x 50 x 20 mm", "80 x 50 x 20 mm round this", "a compact case, 80 x 40 x 20 mm". A box is a thing of its own. */
function ofThisOne(t) {
  const head = t.slice(0, t.search(/\d/)), m = new RegExp(`\\b(?:it|this|that|(?:the|its) ${CASE})\\b`).exec(head);
  return m && !new RegExp(`\\b${BOX}\\b`).test(head.slice(0, m.index)) || /\b(?:for|around|round|to (?:hold|fit)) (?:it|this|these)\b|\bthis one\b|\b(?:fits? (?:in|into|inside|within)|at most|no (?:larger|bigger|longer|wider|more) than|max(?:imum)?|up to|within|under)\b/.test(t) || !/\bbox\b/.test(t) && ROUND_BOARD.test(t);
}
// "a case for a relay module", "an enclosure to hold my soil sensor", "gps tracker case": a thing of the person's own. What a case is for ("for outdoor use", "for my desk"), a wish ("for a snug fit") and a place for something in it
// ("with a hole for a cable") name no thing it goes round
const NO_THING = /^(?:friend|kids?|child|children|son|daughter|wife|husband|partner|mum|mom|dad|mother|father|boss|clients?|customers?|team|colleague|desk|wall|shelf|table|workshop|kitchen|garden|garage|car|van|bike|boat|office|lab|school|home|house|room|project|build|design|gift|present|birthday|demo|test|prototype|printer|print|use|while|bit|start|change|(?:snug|tight|loose|better|clean|nice|good|close|press|snap)?\s*(?:fit|look|feel|finish|style|closure)|(?:\w+ )?(?:mount|mounting|grip|hanging|hook)|(?:board|pcb|circuit|enclosure|case|it|this|that))\b/;
const FOR_THING = new RegExp(`\\b(?:${CASE})\\b([^,;]*?)\\s(?:for|around|round|(?:that|which|to) (?:holds?|hous(?:e|es)|fits?|protects?|covers?|carry|carries)|holding|housing)\\s+((?:(?:an?|my|our|some|another|two|three|four|\\d+)\\s+)+)([a-z\\d][^,;]*)$`), HOLDS = /\b(?:rooms?|space|openings?|holes?|slots?|windows?|cut-?outs?|place|gap|clearance|supports?|doors?|clips?|hooks?|mounts?|buttons?|pockets?|bays?|posts?|screws?)(?:\s+\S+)?$/;
const THING_CASE = new RegExp(`^(?:(?:please|make|build|create|design|generate|give me|i (?:want|need)|an?|the|my|our|new)\\s+)*((?:[a-z\\d-]+\\s+){0,3}?(?:modules?|sensors?|screens?|displays?|lcds?|oleds?|trackers?|relays?|cameras?|gps|amplifiers?|receivers?|transmitters?|thermostats?|weather stations?|data ?loggers?|doorbells?|antennas?|modems?|hubs?|dongles?|adapters?|inverters?|meters?|power bricks?))\\s+(?:${CASE})(?=$|[,;]|\\s+(?:with|in|that|which|and|please)\\b)`);
/** The thing a request wants a case round, as it was said ("a relay module"), when it is something of the person's own; '' when it names none. */
export function newThing(text) {
  const t = bare(text); if (namesStarter(t) || ASKED.test(t)) return ''; const m = FOR_THING.exec(t);
  if (m && !HOLDS.test(m[1].trim())) { const x = m[3].replace(/\s+(?:with|without|that|which|and|in|from|made|outside|inside|outdoors|using|on|at|but|so|please)\b.*$/, '').trim(); if (x && !NO_THING.test(x) && !/^(?:\w+\s+)?(?:board|pcb|circuit)$/.test(x.replace(/^(?:circuit|custom|own|little|small|new)\s+/, ''))) return `${m[2].trim().replace(/^(?:our|another)$/, 'my')} ${x}`; }
  const k = THING_CASE.exec(t); return k && !LOOKS.test(k[1].split(' ')[0]) ? an(k[1]) : '';
}
/** Is the untouched example open, and does the request name something it is not: another board, a box of a size, a new project? Then it is read as in an empty project, and the example makes way. */
export function leavesExample(text, P) {
  const t = bare(text); if (!isExample(P)) return false; if (asksNew(t) || MINE.test(t) && !/^(?:is|are|what|how do i know)\b/.test(t)) return true; if (namesStarter(t) || ASKED.test(t)) return false;
  if (newThing(t)) return true; const st = planStart(text, emptyProject(), () => ({ ops: [], say: '' })); return !!st && !/\bthis (?:circuit )?(?:board|pcb|circuit)\b/.test(t) && !(st.of === 'box' && ofThisOne(t));
}
export const ASIDE = 'The Pi Zero 2 W example was put aside: Undo brings it back.', OWN_BOARD = 'This is the case of the Pi Zero 2 W example. For your own board, upload it or say its size, like "box for a 90 x 50 mm board".';
/** "design a case for my board" with the example in view makes the example's case, and says so. */
export const saysMine = (text, P) => isExample(P) && /\b(?:my|our) (?:[\w-]+ ){0,2}?(?:board|pcb|circuit)\b/i.test(text);
/** The answer to "new project": an empty page where there is the example, the way to one where there is work. { start } | { choices } | null. */
export function planNew(text, P, aside = false) {
  if (!asksNew(text) && !(aside && MINE.test(bare(text)))) return null; const on = (r) => ({ ops: [], run: null, understood: true, ...r });
  if (aside) return on({ start: emptyProject(), blank: true, say: 'Started a new project. Upload your board, or say a size, like "box for a 90 x 50 mm board".' });
  if (nothingYet(P)) return on({ refused: true, say: 'This is a new project. Start with a board, or say a size, like "box 100 x 60 x 30 mm".', choices: waysFor('') });
  return (P.features || []).some((f) => f.type === 'enclosure') && !/\b(?:project|design|file|document|everything|all)\b/.test(bare(text)) ? null : on({ refused: true, say: 'New project asks first, then puts this one under Recent projects.', choices: [{ act: 'new', label: 'New project' }] });
}
// ───────── a case for another board or thing than the one in the project
const split = (s) => String(s || '').toLowerCase().replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean), SPELT = { esp: 'ESP', stm: 'STM', rp: 'RP', nodemcu: 'NodeMCU', xiao: 'XIAO' };
const spelt = (s) => s.replace(/[a-z]+/gi, (w) => SPELT[w.toLowerCase()] || w[0].toUpperCase() + w.slice(1).toLowerCase());
const HELD = 'batter(?:y|ies)|power ?banks?|(?:smart)?phones?|iphones?|tablets?|ipads?|laptops?|kindles?|watch(?:es)?|gopros?|ssds?|hard ?(?:drives?|disks?)|psus?|power suppl(?:y|ies)|chargers?|routers?|speakers?|amplifiers?|radios?|clocks?|keyboards?|controllers?|joysticks?|motors?|servos?|glasses|sunglasses|earbuds|headphones|keys|coins|pills|cards?';
const FOR_HELD = new RegExp(`\\b(?:${CASE})\\s+(?:for|around|round|that (?:holds|fits)|to (?:hold|fit))\\s+((?:(?:an?|my|the|this|our|two|three|four|some|\\d+)\\s+)+(?:[\\w.-]+\\s+){0,3}?(?:${HELD}))\\b`, 'i'), HELD_CASE = new RegExp(`\\b((?:${HELD}))\\s+(?:${CASE})\\b`, 'i');
/** A thing of one's own has no file yet and no size: the question, with the two ways to go on. */
const sizeOfThing = (thing) => ({ say: `Nothing changed. How large is it? Say it like "box for ${thing}, 90 x 50 x 20 mm", or upload its board.`, choices: WAYS.filter((w) => w.act !== 'pizero') });
/** A request that names another board, or another thing to hold, than the project has: { say, choices } | null. Without it the case would be made round the board that is there, and called done. */
export function anotherBoard(text, P) {
  const none = nothingYet(P) || isExample(P), held = none && !/\d|["“”]/.test(text) && !ASKED.test(text) && (FOR_HELD.exec(text) || HELD_CASE.exec(text)); if (held && findPartIn(P, held[1]).none) return newThing(text) ? { ...sizeOfThing(newThing(text)), say: sizeOfThing(newThing(text)).say.replace('Nothing changed. ', '') } : { say: `How large is it? Say it like "box for ${/^(?:an?|my|our|two|three|four|some)\s/i.test(held[1]) ? held[1] : /s$/i.test(held[1]) ? `my ${held[1].replace(/^(?:the|this)\s+/i, '')}` : an(held[1].replace(/^(?:the|this)\s+/i, ''))}, 90 x 50 x 20 mm".`, choices: nothingYet(P) ? waysFor('') : [] };
  const id = Object.keys((P && P.assets) || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'), a = id && P.assets[id]; if (!a || /["“”]/.test(text) || /^\s*(?:what|how|why|which|who|where|when|is|are|does|did|do|rename|label|engrave|write|call)\b/i.test(text)) return null;
  const holds = `This project holds ${a.starter ? 'the Pi Zero 2 W' : `"${a.name}"`}.`, parts = new Set(a.parts.flatMap((p) => `${p.name} ${p.what || ''}`.toLowerCase().split(/[^a-z0-9]+/)));
  if (namesStarter(text) && !a.starter && !/\bpi\b.*\bzero\b/i.test(`${a.name} ${P.name}`)) return { say: `${holds} The Pi Zero 2 W is built in, and it starts a project of its own.`, choices: [{ act: 'newpi', label: 'New project with the Pi Zero' }] };
  const t = String(text).replace(new RegExp(PI_RE.source, 'gi'), ' '), m = OTHER_BOARD.exec(t);
  if (m) {
    const own = new Set(split(a.starter ? a.name : `${a.name} ${P.name}`)), words = split(m[1].replace(/\b(?:plus|model \w\+?|r\d)\b/gi, ' ')), said = words.filter((w) => !/^(?:raspberry|arduino)$/.test(w) && !(w === 'pi' && words.includes('pico'))); if ((said.length ? said : words).every((w) => own.has(w)) || parts.has(m[1].toLowerCase().replace(/[^a-z0-9]/g, ''))) return null;
    const known = a.starter || OTHER_BOARD.test(`${a.name} ${P.name}`); return { say: `${holds} Forge has no file for the ${spelt(m[1])}: start a new project and upload it (STEP, or an IDF pair).${known ? '' : ' If that is the board in this project, say "design a case".'}`, choices: [] };
  }
  const mine = a.starter && newThing(text), h = FOR_HELD.exec(t) || HELD_CASE.exec(t); if (mine && !(h && !findPartIn(P, h[1]).none)) return { say: `${holds} Forge makes the case round it, not round ${mine.replace(/^my /, 'your ')}. Start a new project for that, and upload its board or say its size.`, choices: [{ act: 'new', label: 'New project' }] };
  if (!h || !findPartIn(P, h[1]).none) return null; const what = h[1].replace(/^(?:my|the|this|our)\s+/i, '');
  return { say: `${holds} Forge makes the case round it, not round ${/^(?:an?|two|three|four|some|\d)/i.test(what) ? what : `the ${what}`}. For a plain box, start a new project and say its size, like "box 100 x 60 x 30 mm inside".`, choices: [] };
}
export const START_SAY = 'There is nothing to change yet. Start with a board, or say a size, like "box 100 x 60 x 30 mm".';
const DRAWN = /\b(cylinder|sphere|ball|cone|tube|pipe|ring|torus|cube|block|slab|plate|disc|disk|wedge|pyramid|prism|rod|hexagon|bracket|handle|hook|knob|gear|stand|vase)s?\b/;
const LOST = /^\s*(?:help(?: me)?|hello|hi|hey|what (?:can|do) (?:you|i|it)\b.*|how (?:do|can|should) i (?:start|begin|use)\b.*|where do i start|get started|start)\s*[?.!]*\s*$/;
/** "A phone stand", "cylinder 20 mm": a shape is drawn. { say, choices } | null. */
export function drawnSay(text) {
  const t = String(text || '').toLowerCase(), m = DRAWN.exec(t);
  return m && !new RegExp(`\\b(?:${CASE})\\b`).test(t) ? { say: `${an(m[1], true)} is drawn, not said: choose a shape in the Draw menu, tap where it goes, then set its size.`, choices: [{ act: 'draw', label: 'Open Draw' }] } : null;
}
/** What to say in an empty project to a request that cannot be begun: { say, choices }. */
export function startSay(text) {
  const t = String(text || '').toLowerCase(), shape = drawnSay(t);
  if (LOST.test(t)) return { say: 'Say what to make, like "design a pi zero enclosure" or "box 100 x 60 x 30 mm". Or start with one of these.', choices: waysFor('') };
  if (shape) return { ...shape, choices: [...shape.choices, ...waysFor('')] };
  const thing = newThing(text); if (thing) return sizeOfThing(thing);
  return { say: START_SAY, choices: waysFor(text) };
}
