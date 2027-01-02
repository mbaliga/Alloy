// A request in an empty project. Two things need no file: the board that comes with Forge ("design a pi zero enclosure") and a plain box and lid of a stated size ("box 100 x 60 x 30 mm").
// Each gives the project to start from, and the rest of the sentence is read on it, so one request makes the whole thing. Anything else is answered with the ways to begin. Pure.
import { an } from '../../packages/core/src/article.js';
import { emptyProject, wizardProject, WIZARD_DEFAULTS } from '../../packages/core/src/model.js';
import { wizardProblems, lipWords } from '../../packages/core/src/box-lid.js';
import { starterProject, STARTER } from './starter.js';
import { sizesIn, CASE, inMm } from './read-words.js';
import { readWall, COLOUR_SAID } from './case-words.js';
import { readSizes } from './size-subject.js';
import { insideSizes } from './wish-words.js';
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
const BOX = `(?:${CASE}|trays?|containers?|tubs?|bins?|crates?|drawers?)`; // what is made as a box and a lid when a size is said of it
const NAMES = new RegExp(`\\b(?:(?:a|an|the|my|one|new|plain|simple|small|little|project|electronics?|plastic|rectangular|i|we|want|need|would like|make|build|create|design|generate|give me|me|please)\\s+)*(?:${CASE})(?:\\s+(?:and|with|plus)\\s+(?:a |an |its )?(?:lid|cover|cap))?\\b|\\b(?:with|and)\\s+(?:a |an )?(?:lid|cover|cap)\\b`, 'g');
const PLAIN = /^(?:a|an|the|my|one|new|plain|simple|small|little|project|electronics?|plastic|rectangular|make|build|create|design|generate|give|me|i|we|want|need|for|with|and|of|in|on|to|from|that|this|is|please|x|by|mm|inside|outside|inner|outer)$/;

/** What a box is for, in the words after it. */
const USE = /\b(?:for|to (?:hold|keep|store|carry|fit)|that (?:holds?|keeps?|stores?|fits?)|holding|storing)\s+(?:(?!\b(?:with|and|in|from)\b)[^,;\d])*/;
const LOOKS = new RegExp(`^(?:${COLOUR_SAID.source}|petg|pla|abs|asa|nylon|polycarbonate|honeycomb|organic|snap\\S*|sliding|compact|light|dark|pale|deep)$`);

/** The plain box and lid of a stated size, outside or inside: { project, rest, said } | { no } | { ask: the sizes, when they may be of what goes in it } | null when no size of a box is said. What else the sentence holds comes back in `rest`. */
function boxOf(text) {
  let t = ` ${inMm(String(text).toLowerCase(), { metres: true })} `.replace(/,?\s*\bclose the [\w -]+? opening\b|,?\s*\b(?:with no|without|no)\s+(?:any\s+)?(?:holes?|openings?|ports?|cut-?outs?|vents?|screws?|usb(?:[- ]?c)?)\b(?:\s+(?:and|or)\s+(?:holes?|openings?|ports?|cut-?outs?|vents?|screws?)\b)?/g, ' '); const M = '(\\d+(?:\\.\\d+)?)(?: ?mm)?';
  t = t.replace(new RegExp(`\\bl\\s*=?\\s*${M}[\\s,x]*w\\s*=?\\s*${M}[\\s,x]*h\\s*=?\\s*${M}(?![\\w.])`), '$1 x $2 x $3 mm').replace(new RegExp(`\\b(${BOX})\\s+${M}\\s+${M}\\s+${M}(?![\\w.]|\\s*(?:x|by|×|walls?))`), '$1 $2 x $3 x $4 mm'); // "box L100 W60 H30", "box 100 60 30"
  if (!new RegExp(`\\b${BOX}\\b`).test(t) && !/^\s*[\d.]+\s*(?:mm\s*)?(?:x|by|×)/.test(t) && !insideSizes(t)) return null;
  if (/\b(?:sketch|draw|extrude|cylinder|sphere|cone|tube|solid)\b/.test(t)) return null;
  const w = { ...WIZARD_DEFAULTS, ports: /\busb\b/.test(t) ? WIZARD_DEFAULTS.ports.map((p) => ({ ...p })) : [] }, own = readWall(t, null); if (own && own.wall) { w.wall = own.wall; t = own.rest; }
  // the words in front of "box" say what kind it is ("a sensor box", "big wooden box"): they are no thing of their own, and the box is made without them
  const kinds = [], keep = []; t = t.replace(new RegExp(`((?:(?<![\\w.])[a-z][\\w'-]*\\s+)+)(?=${BOX}\\b)`, 'g'), (m) => m.split(/\s+/).filter(Boolean).map((x) => (PLAIN.test(x) ? (/^(?:plain|simple|small|little|project|electronics?|plastic|rectangular)$/.test(x) ? '' : x) : ((LOOKS.test(x) ? keep : kinds).push(x), ''))).filter(Boolean).join(' ') + ' ').replace(new RegExp(`\\b${BOX}\\b`, 'g'), (m) => (new RegExp(`^${CASE}$`).test(m) ? m : (kinds.push(m), 'box')));
  const inner = insideSizes(t); if (inner) t = ` ${inner.rest} `;
  const list = sizesIn(t).filter((q) => q.how === 'set'), at = (k) => list.find((q) => q.axis === k), L = at('length'), W = at('width'), H = at('height'); if (!L || !W) return null;
  const board = new RegExp(`\\b(?:pcb|board)\\b[^,;]*$`).test(t.slice(0, L.index)) || /^\s*(?:mm\s+)?(?:circuit )?(?:pcb|board)\b/.test(t.slice(L.index + L.text.length));
  const named = !board && new RegExp(`\\b${BOX}\\b`).test(t) ? USE.exec(t) : null; // "a box for my drill bits": what it is for, which is no wish
  if (!board && readSizes(t, emptyProject()).sizes.some((q) => q.of && [L, W, H].some((x) => x && x.index === q.index))) { // "a box for my drill bits, 120 x 80 x 40 mm inside" is the box, "a case for a 50 x 30 x 8 mm battery" may be the battery
    if (!named) return null; const last = H && H.index > W.index ? H : W, tail = t.slice(last.index + last.text.length);
    if (!inner && !/\b(?:outside|outer|overall)\b/.test(t) && !/[,;:]\s*$/.test(t.slice(0, L.index))) return { ask: [L.mm, W.mm, ...(H ? [H.mm] : [])], more: [[...keep, 'box'].join(' '), [own && own.wall ? `${own.wall} mm walls` : '', /^\s*(?:mm)?\s*(?:$|[,;]|with\b|and\b|in\b)/.test(tail) ? tail.replace(/^\s*(?:mm)?[\s,;]*(?:and\s+)?/, '').replace(/[\s,;]*(?:\b(?:with|and)\b[\s,;]*)*$/, '').trim() : ''].filter(Boolean).join(', ')] };
  }
  if (named) t = `${t.slice(0, named.index)}${' '.repeat(named[0].length)}${t.slice(named.index + named[0].length)}`;
  const r1 = (v) => Math.round(v * 100) / 100, wall = inner ? 0 : 2 * w.wall, plates = inner ? 0 : w.floor + w.lidT;
  w.board = board ? 'given' : 'none'; if (!board) w.standoffH = 0; // a box for loose things needs no posts and no board in it
  if (board) { w.pcbL = L.mm; w.pcbW = W.mm; if (H && H.mm <= 5) w.pcbT = H.mm; else if (H) w.innerH = r1(H.mm - w.floor - w.lidT); }
  else { w.pcbL = r1(L.mm - wall - 2 * w.clr); w.pcbW = r1(W.mm - wall - 2 * w.clr); w.innerH = r1((H ? H.mm : 30) - plates); }
  const S = (v) => String(r1(v)), low = board ? w.standoffH + w.pcbT + w.lipH : w.lipH; w.cornerR = Math.min(w.cornerR, Math.max(1, Math.floor(Math.min(L.mm, W.mm) / 8)));
  if (!(w.pcbL > 0 && w.pcbW > 0)) return { no: 'That is too small for a box with walls and a lid. Say a larger size, like "box 100 x 60 x 30 mm".' };
  if (w.innerH < low - 1e-6) return { no: `A box with a lid has to be ${S(Math.ceil((low + plates) * 10 - 1e-6) / 10)} mm high or more${inner ? ' inside' : ''}.` };
  w.holeInset = Math.min(w.holeInset, r1(Math.min(w.pcbL, w.pcbW) / 2 - 0.5)); const bad = wizardProblems(w)[0]; if (bad) return { no: bad.text };
  for (const q of list) t = t.replace(q.text, ' ');
  const inL = w.pcbL + 2 * w.clr, inW = w.pcbW + 2 * w.clr, out = [inL + 2 * w.wall, inW + 2 * w.wall, w.floor + w.innerH + w.lidT], size = (l) => l.map(S).join(' × ');
  const rest = [...keep, t.replace(NAMES, ' ')].join(' ').replace(/\busb(?:[- ]?c)?\b(?: (?:port|opening|cut-?out))?/g, ' ').replace(/\b(?:for|of|by|a|an|the|my|circuit|pcb|board|mm|with|and|that is|outside|in size|size|sized|measuring|add|put|i|we|need|want|me|make|give)\b/g, ' ').replace(/[\s,;.!]+/g, ' ').trim();
  return { project: wizardProject({ ...w, name: 'Box and lid', follows: inner ? 'inside' : 'outside' }), kinds: kinds.join(' '), rest, said: `Made a box and lid, ${inner && !board ? `${size([inL, inW, w.innerH])} mm inside and ${size(out)} mm outside` : `${size(out)} mm outside${board ? '' : ` and ${size([inL, inW, w.innerH])} mm inside`}`}${H || board ? '' : ' (30 mm high, because no height was said)'}. ${board ? `It holds a board of ${S(w.pcbL)} × ${S(w.pcbW)} mm` : lipWords(w).slice(0, -1)}` };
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
  const other = OTHER_BOARD.exec(text), box = boxOf(other ? text.replace(new RegExp(`(?:\\b(?:for|around|round|to (?:fit|hold)|fitting|of|with)\\s+)?(?:\\b(?:an?|the|my|our|this)\\s+)*${other[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(?:board|pcb))?`, 'i'), ' ') : text), file = other ? `Forge has no file for ${/^(?:arduino|raspberry|teensy|esp|pi)/i.test(other[1]) ? 'that board' : `"${other[1]}"`}` : '';
  if (box && box.ask) { const n = (v) => String(Math.round(v * 100) / 100), list = (add) => box.ask.map((v, i) => n(v + add[i])); return { ...say(`Is ${list([0, 0, 0]).join(' × ')} mm the size of the box, or of what goes in it?`), choices: [['size-box', 'The box', [0, 0, 0], ''], ['size-thing', 'What goes in it', [2, 2, 4], ' inside']].map(([act, label, add, how]) => ({ act, label, text: [`${box.more[0]} ${list(add).join(' x ')} mm${how}`, box.more[1]].filter(Boolean).join(', ') })) }; } // 1 mm round it, and the lid's lip over it
  if (box && box.no) return say(`Nothing was made. ${box.no}`);
  if (box) { const r = box.rest ? read(box.rest, box.project) : null, more = r && r.ops.length ? ` ${r.say}` : r && /[a-z]{3}/.test(box.rest) ? ` Not used: "${[box.kinds, box.rest].filter(Boolean).join(' ')}".` : '', kind = box.kinds && !(r && !r.ops.length && /[a-z]{3}/.test(box.rest)) ? ` Not used: "${box.kinds}".` : ''; return { start: box.project, ops: r ? r.ops : [], run: null, say: `${file ? box.said.replace('. ', `. ${file}, so the box has no openings or posts for it. `) : box.said}.${more}${kind}`, understood: true }; }
  if (other) return say(`${file}. Only the Pi Zero 2 W is built in. Upload the board (STEP, or an IDF pair) and Forge designs round it.`);
  return null;
}
// ───────── a case for another board or thing than the one in the project
const split = (s) => String(s || '').toLowerCase().replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean), SPELT = { esp: 'ESP', stm: 'STM', rp: 'RP', nodemcu: 'NodeMCU', xiao: 'XIAO' };
const spelt = (s) => s.replace(/[a-z]+/gi, (w) => SPELT[w.toLowerCase()] || w[0].toUpperCase() + w.slice(1).toLowerCase());
const HELD = 'batter(?:y|ies)|power ?banks?|(?:smart)?phones?|iphones?|tablets?|ipads?|laptops?|kindles?|watch(?:es)?|gopros?|ssds?|hard ?(?:drives?|disks?)|psus?|power suppl(?:y|ies)|chargers?|routers?|speakers?|amplifiers?|radios?|clocks?|keyboards?|controllers?|joysticks?|motors?|servos?|glasses|sunglasses|earbuds|headphones|keys|coins|pills|cards?';
const FOR_HELD = new RegExp(`\\b(?:${CASE})\\s+(?:for|around|round|that (?:holds|fits)|to (?:hold|fit))\\s+((?:(?:an?|my|the|this|our|two|three|four|some|\\d+)\\s+)+(?:[\\w.-]+\\s+){0,3}?(?:${HELD}))\\b`, 'i');
/** A request that names another board, or another thing to hold, than the project has: { say, choices } | null. Without it the case would be made round the board that is there, and called done. */
export function anotherBoard(text, P) {
  const id = Object.keys((P && P.assets) || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'), a = id && P.assets[id]; if (!a || /["“”]/.test(text) || /^\s*(?:what|how|why|which|who|where|when|is|are|does|did|do|rename|label|engrave|write|call)\b/i.test(text)) return null;
  const holds = `This project holds ${a.starter ? 'the Pi Zero 2 W' : `"${a.name}"`}.`, parts = new Set(a.parts.flatMap((p) => `${p.name} ${p.what || ''}`.toLowerCase().split(/[^a-z0-9]+/)));
  if (namesStarter(text) && !a.starter && !/\bpi\b.*\bzero\b/i.test(`${a.name} ${P.name}`)) return { say: `${holds} The Pi Zero 2 W is built in, and it starts a project of its own.`, choices: [{ act: 'newpi', label: 'New project with the Pi Zero' }] };
  const t = String(text).replace(new RegExp(PI_RE.source, 'gi'), ' '), m = OTHER_BOARD.exec(t);
  if (m) {
    const own = new Set(split(a.starter ? a.name : `${a.name} ${P.name}`)), words = split(m[1].replace(/\b(?:plus|model \w\+?|r\d)\b/gi, ' ')), said = words.filter((w) => !/^(?:raspberry|arduino)$/.test(w) && !(w === 'pi' && words.includes('pico'))); if ((said.length ? said : words).every((w) => own.has(w)) || parts.has(m[1].toLowerCase().replace(/[^a-z0-9]/g, ''))) return null;
    const known = a.starter || OTHER_BOARD.test(`${a.name} ${P.name}`); return { say: `${holds} Forge has no file for the ${spelt(m[1])}: start a new project and upload it (STEP, or an IDF pair).${known ? '' : ' If that is the board in this project, say "design a case".'}`, choices: [] };
  }
  const h = FOR_HELD.exec(t); if (!h || !findPartIn(P, h[1]).none) return null; const what = h[1].replace(/^(?:my|the|this|our)\s+/i, '');
  return { say: `${holds} Forge makes the case round it, not round ${/^(?:an?|two|three|four|some|\d)/i.test(what) ? what : `the ${what}`}. For a plain box, start a new project and say its size, like "box 100 x 60 x 30 mm inside".`, choices: [] };
}
export const START_SAY = 'There is nothing to change yet. Start with a board, or say a size, like "box 100 x 60 x 30 mm".';
const DRAWN = /\b(cylinder|sphere|ball|cone|tube|pipe|ring|torus|cube|block|slab|plate|disc|disk|wedge|pyramid|prism|rod|hexagon|bracket|handle|hook|knob|gear|stand|vase)s?\b/, LOST = /^\s*(?:help|hello|hi|hey|what (?:can|do) (?:you|i|it)\b.*|how (?:do|can|should) i (?:start|begin|use)\b.*|where do i start|get started|start)\s*[?.!]*\s*$/;
/** What to say in an empty project to a request that cannot be begun: { say, choices }. */
export function startSay(text) {
  const t = String(text || '').toLowerCase(), m = DRAWN.exec(t);
  if (LOST.test(t)) return { say: 'Say what to make, like "design a pi zero enclosure" or "box 100 x 60 x 30 mm". Or start with one of these.', choices: waysFor('') };
  if (m && !new RegExp(`\\b(?:${CASE})\\b`).test(t)) return { say: `${an(m[1], true)} is drawn, not said: choose a shape in the Draw menu, tap where it goes, then set its size.`, choices: [{ act: 'draw', label: 'Open Draw' }, ...waysFor('')] };
  return { say: START_SAY, choices: waysFor(text) };
}
