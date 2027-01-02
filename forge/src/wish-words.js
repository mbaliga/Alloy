// What a person says of what they have, turned into what they want: "the fit is too tight" asks for more room, never for a tighter case. Read before the readers of sizes and styles, which see
// only the word. Also the numbers without a unit, which are in the unit picked in the status bar, and the words that make a size an inside size. Pure text functions over the design there is.
import { compactState } from '../../packages/core/src/compact.js';
import { isBox, isBoxLid } from './box-words.js';
import { N, CASE } from './read-words.js';
import { paramLabel } from '../../packages/core/src/labels.js';

const VERB = "(?:is|are|was|were|'s|came out|comes out|turned out|ended up|looks?|feels?|seems?|got|gets|has become)", SOME = '(?:a (?:bit|little|touch)|slightly|somewhat|much|way|far|really|just|still|always|rather|quite|very)';
const TOO = new RegExp(`^(.*?)\\s*\\b(?:${VERB}\\s+)?(?:(?:still|just|also|all|way|much|far|a (?:bit|little)|slightly|really|about|around)\\s+)*(?:${N}\\s*mm\\s+)?too\\s+(?:much\\s+)?([a-z]+)\\b(.*)$`), NOT_ENOUGH = new RegExp(`^(.*?)\\s*\\b(?:(?:is|are|was|were|does|do)\\s*(?:not|n'?t)|not|isnt|arent|ain'?t)\\s+(?:(?:quite|really)\\s+)?([a-z]+)\\s+enough\\b(.*)$`);
const FLAT_OUT = new RegExp(`^(.*?)\\s+${VERB}\\s+(?:${SOME}\\s+)*(tight|cramped|snug|loose|small|tiny|big|large|bulky|huge|flimsy|weak|heavy)$`);
const OTHER = { tight: 'loose', small: 'big', tiny: 'big', cramped: 'roomy', big: 'small', large: 'small', roomy: 'tight', loose: 'tight', long: 'short', short: 'long', wide: 'narrow', narrow: 'wide', high: 'low', tall: 'low', low: 'high', deep: 'low', thick: 'thin', thin: 'thick', strong: 'thin', sturdy: 'thin', light: 'heavy', round: 'sharp', rounded: 'sharp', slim: 'big', compact: 'big' };
const WHOLE = new RegExp(`^(?:(?:so|well|but|and|now|because|since|the|this|that|my|whole|entire|thing|fit|print|result|design|inside|space|room|board|pcb|parts?|components?|electronics|everything|it|there|all|${CASE.slice(3, -1)})\\s*)*$`);
const LEAD = /^(?:so |well |ok |now )*(?:i|we)(?:'ve| have)? (?:just |already )?(?:printed|tried|tested|made|built|assembled|put|got|checked|measured)\b(?:(?!\btoo\b).)*$/, WANTED = /\b(?:make sure|should|must|want|need|keep|so that|until|if|unless|don'?t|do not|never|avoid|without)\b/;
const OPENING = /\b(?:openings?|ports?|cut-?outs?|holes?|slots?|windows?|connectors?|sockets?|usb|hdmi|sd)\b/;
const SIZE = { long: 'shorter', short: 'longer', wide: 'narrower', narrow: 'wider', high: 'lower', tall: 'lower', deep: 'lower', low: 'taller' };

/** What to do about the heat, said the same way however it is asked; '' where there is nothing to cool. */
const cooler = (P) => (compactState(P) ? 'For more air, say "more vents" or "bigger vents". To see how hot it gets, say "run the heat analysis".' : isBox(P) ? 'For more air, tap a face and say "add vents here". To see how hot it gets, say "run the heat analysis".' : '');
/** What the words about one thing ask for: a sentence the readers know, { say } when words cannot do it, or null when it is not about the design. */
function wishFor(who, adj, mm, P) {
  const s = String(who || '').replace(/^\s*(?:i|we) (?:think|feel|believe|guess|find|fear)(?: that)?\b|^\s*(?:it seems|looks like)(?: that)?\b/, ' ').replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim(), e = !!compactState(P), box = isBox(P), lidded = isBoxLid(P), tight = /^(?:tight|small|cramped|snug|compact|tiny|slim)$/.test(adj), loose = adj === 'loose', big = /^(?:big|large|bulky|huge|roomy|spacious|wobbly)$/.test(adj);
  if (OPENING.test(s) && !/\bvent/.test(s)) return null; // the openings have a reader of their own
  if (/\bvents?\b|\bair ?holes\b/.test(s)) return tight || adj === 'narrow' || adj === 'thin' ? 'bigger vents' : big || adj === 'wide' ? 'smaller vents' : adj === 'few' ? 'more vents' : adj === 'many' ? 'fewer vents' : null;
  if (/\bwalls?\b|^(?:the )?plastic$/.test(s)) return /^(?:thin|weak|flimsy|flexible)$/.test(adj) ? 'thicker walls' : /^(?:thick|strong|heavy)$/.test(adj) ? 'thinner walls' : null;
  if (/\bcorners?\b|\bedges?\b/.test(s)) return /^(?:sharp|square|hard)$/.test(adj) ? 'rounder corners' : /^(?:round|rounded|soft)$/.test(adj) ? 'sharper corners' : null;
  if (/\b(?:lid|cap|cover)\b/.test(s)) return tight || loose || adj === 'hard' ? { say: lidded ? `How tight the lid sits is the gap round its lip, "${paramLabel('lipTol').name}" under Params. Make it ${loose ? 'smaller' : 'larger'} by 0.05 mm and print the lid again.` : 'How tight the lid sits is not set in words. For a lid that closes another way, say "snap-fit", "sliding lid" or "two halves with screws".' } : /^(?:thin|thick)$/.test(adj) && lidded ? `make the lid ${adj === 'thin' ? 'thicker' : 'thinner'}` : null;
  if (!WHOLE.test(s)) return OTHER[adj] && !/\b(?:vents?|corners?|edges?|walls?)\b/.test(s) ? { say: `What should change about "${s.replace(/^(?:the|my|this|that|its) /, '')}"? Say it as a wish, like "more room inside" or "2 mm wider".` } : null; // never the word alone: "the snaps are too tight" asks for no tighter case
  if (mm && SIZE[adj]) return `${mm} mm ${SIZE[adj]}`;
  if (tight || loose || big) return e ? tight ? 'more room inside' : loose ? 'less room inside' : 'smaller' : { say: `How much ${tight ? 'bigger' : 'smaller'}? Say a size, like "${tight ? '5 mm wider' : '5 mm narrower'}" or "make it 80 x 50 x 30 mm".` };
  if (/^(?:hot|warm)$/.test(adj) && cooler(P)) return { say: cooler(P) };
  if (SIZE[adj]) return `make it ${SIZE[adj]}`;
  if (!e && !box && /^(?:thin|weak|flimsy|fragile|flexible|thick|heavy)$/.test(adj)) return { say: /^(?:thick|heavy)$/.test(adj) ? 'Do you want it smaller? Say a size, like "5 mm lower". To make it hollow, select it and choose Hollow in the Modify menu.' : 'Do you want it thicker? Say a size, like "2 mm higher" or "make it 80 x 50 x 30 mm".' };
  if (/^(?:thin|weak|flimsy|fragile|flexible)$/.test(adj)) return 'thicker walls';
  if (/^(?:thick|heavy)$/.test(adj)) return 'thinner walls';
  return null;
}
/**
 * readWish(text, P) -> { text } with every complaint said as a wish, { say } when the answer is a sentence and nothing changes, or null when nothing in it complains. "it is not too tight" asks
 * for nothing.
 */
export function readWish(text, P) {
  if (P && new RegExp(`^\\s*(?:please\\s+)?(?:(?:make|keep|get) (?:it|this|the (?:${CASE.slice(3, -1)}|inside|board)) (?:stay )?(?:a (?:bit|little) |much )?(?:cooler|colder|less hot)|cool (?:it|this|the (?:${CASE.slice(3, -1)}|board))(?: down)?|less heat)\\s*[.!]*$`, 'i').test(String(text || ''))) { const say = cooler(P); if (say) return { say }; }
  const by = P && /^\s*(?:please\s+)?(?:(?:make|get|i (?:want|need|'d like))\s+(?:it|this|the (?:\w+))\s+)?(?:([\d.]+)\s*mm\s+(bigger|larger|smaller)|(bigger|larger|smaller)\s+by\s+([\d.]+)\s*mm)(?:\s+please)?\s*[.!]*$/i.exec(String(text || '')); // which way is not said
  if (by && WHOLE.test((/\bthe (\w+)\s/i.exec(text) || [, 'it'])[1])) { const n = by[1] || by[4], less = /smaller/i.test(by[0]); return { say: `${n} mm which way? Say "${n} mm ${less ? 'shorter' : 'longer'}", "${n} mm ${less ? 'narrower' : 'wider'}" or "${n} mm ${less ? 'lower' : 'higher'}".` }; }
  const low = String(text || '').toLowerCase().replace(/[’‘]/g, "'"); if (!P || /["“”]/.test(low) || !/\btoo\b|\benough\b|\b(?:tight|cramped|snug|loose|small|tiny|big|large|bulky|huge|flimsy|weak|heavy)\s*[.!]*$|\b(?:tight|cramped|snug|loose|small|tiny|big|large|bulky|huge)\s*(?:,|;|\band\b|\bbut\b)/.test(low) || /^\s*(?:what|why|how|is|are|does|do|did|which|will|can|could|should)\b/.test(low)) return null;
  const parts = low.replace(/[\s.!]+$/, '').split(/(\s*[,;]\s*|\.\s+|\s+(?:and|but|because|since|so)\s+)/), out = []; let hit = false, say = null;
  for (let i = 0; i < parts.length; i += 2) {
    const c = parts[i].trim(), sep = i ? parts[i - 1] : ''; if (!c) continue; let m, wish;
    if (/\b(?:not|never|n'?t)\s+(?:be\s+|get\s+)?too\b/.test(c)) { if (new RegExp(`^(?:it|this|that|the \\w+)?\\s*(?:is|'s|are|was)?\\s*(?:not|isn'?t|aren'?t)\\s+too\\b`).test(c)) { hit = true; continue; } out.push(sep, c); continue; }
    if (!WANTED.test(c)) {
      if (/^(?:there(?:'s| is) )?(?:not enough|no|too little) (?:room|space)(?: (?:inside|in (?:it|there)|for (?:it|the (?:board|pcb|parts))))?$/.test(c)) wish = wishFor('', 'tight', null, P);
      else if (/^(?:there(?:'s| is) )?too much (?:room|space)(?: (?:inside|in (?:it|there)|around the (?:board|parts)))?$/.test(c)) wish = wishFor('', 'loose', null, P);
      else if ((m = TOO.exec(c))) wish = wishFor(m[1], m[3], m[2], P);
      else if ((m = NOT_ENOUGH.exec(c)) && OTHER[m[2]]) wish = wishFor(m[1], OTHER[m[2]], null, P);
      else if ((m = FLAT_OUT.exec(c)) && m[1].trim() && (WHOLE.test(m[1]) || /\bwalls?\b/.test(m[1]) && /^(?:flimsy|weak)$/.test(m[2]))) wish = /^(?:tight|cramped|snug|loose|flimsy|weak|heavy)$/.test(m[2]) ? wishFor(m[1], m[2], null, P) : { say: `Do you want it ${/^(?:small|tiny)$/.test(m[2]) ? 'bigger' : 'smaller'}? Say "more room inside", "smaller", or a size like "5 mm wider".` };
    }
    if (wish && wish.say) { hit = true; say = say || wish.say; continue; }
    if (wish) { hit = true; out.push(out.length ? ', ' : '', wish); continue; }
    out.push(out.length ? sep : '', c);
  }
  if (!hit) return null;
  const rest = out.join('').split(/\s*,\s*|\s+(?:and|but|because|since|so)\s+(?=\S)/).filter((c) => c && !LEAD.test(c.trim())).join(', ').trim();
  return say && !rest ? { say } : rest ? { text: rest, ...(say ? { note: say } : {}) } : { say: say || '' };
}

// ───────── what the page does with a button, and how-to questions
const THING = `(?:it|this|that|everything|(?:the |my )?(?:${CASE}|lid|model|design|project|part|file|work|body))`, EXPORT = [{ act: 'export', label: 'Export' }];
const HELP = /^\s*(?:help(?: me)?|hello|hi|hey|what can (?:you|i|it) (?:do|say|ask|change|type)\b.*|what (?:do|should) i (?:do|say|type)\b.*|(?:where|how) do i start|get started)\s*[?.!]*\s*$/;
/** "help", "what can you do": the things that work on what is there, each a button that does it. */
function helpFor(P) {
  const way = (label, text, i) => ({ act: `try-${i + 1}`, label, text }), has = compactState(P) ? [['Smaller', 'make it smaller'], ['3 mm walls', '3 mm walls'], ['Black', 'make it black'], ['How hot it gets', 'run the heat analysis']] : isBox(P) ? [['10 mm longer', '10 mm longer'], ['3 mm walls', '3 mm walls'], ['Black', 'make it black'], ['The room inside', 'how big is it inside']] : Object.values(P.assets || {}).some((a) => a && a.kind === 'assembly') ? [['Design a case', 'design a case'], ['A compact case', 'design a compact case']] : [['10 mm longer', '10 mm longer'], ['Black', 'make it black'], ['How heavy it is', 'how heavy is it']];
  return { say: 'Say a change in your own words, or tap a spot and say what goes there. These work now.', choices: has.map(([l, t], i) => way(l, t, i)) };
}
/** "export it as stl", "print it", "save it", "is it printable": done with a button, which the answer brings: { say, choices } | null. */
export function buttonFor(text, P = null) {
  if (P && (P.features || []).length + Object.keys(P.assets || {}).length && HELP.test(String(text || '').toLowerCase())) return helpFor(P);
  const t = String(text || '').toLowerCase().replace(/^\s*(?:please |can (?:you|i) |could you |how (?:do|can) i |i want to |let me )+/, '').replace(/[\s.!?]+$/, '');
  if (/^(?:export|download)\b/.test(t) || /^save\b.*\b(?:stl|step|3mf|obj|file)\b/.test(t)) return { say: 'Export makes the file: STL or 3MF for a printer, STEP for another CAD program.', choices: EXPORT };
  if (new RegExp(`^(?:3d[- ]?)?(?:print|slice)(?: ${THING})?$`).test(t)) return { say: 'Your slicer prints it, from a file. Choose Export, then 3MF or STL.', choices: EXPORT };
  if (/^(?:(?:what|which|how (?:much|many|high|thick))\b.*)?\b(?:layer (?:height|thickness)|layers|infill|nozzle|(?:print(?:er|ing)?|slicer) settings|print(?:ing)? speed)\b(?: (?:should|do|can) i (?:use|need|set).*| is (?:best|good|right).*| for (?:it|this|a case))?$/.test(t)) return { say: 'Your slicer sets that. For a case, 0.2 mm layers and 20 % infill are a good start.', choices: EXPORT };
  if (/^(?:(?:where|open|load|show|find|go back to|get back|bring back|see|list|continue|what happened to)\b.*\b(?:old|older|last|latest|recent|previous|earlier|other|saved|another|all|my)\s+(?:\w+\s+)?(?:projects?|designs?|work|files?)|(?:my )?(?:recent|old|saved|previous|other) (?:projects?|designs?))(?: (?:again|back|please|now|gone|is|are|go|saved|kept))*$/.test(t)) return { say: 'Your other projects are kept on this device, under Import, Recent projects.', choices: [{ act: 'recent', label: 'Recent projects' }] };
  if (new RegExp(`^save(?: ${THING})?$`).test(t)) return { say: 'This project is saved on this device as you work. For a file of it, choose Export, then Project.', choices: EXPORT };
  if (new RegExp(`^(?:is|will|can|does) ${THING} (?:be )?(?:print(?:able|ed|s)?|ready to print)\\b`).test(t)) return { say: 'Check says whether the walls, the fit and the size are right for a print.', choices: [{ act: 'check', label: 'Check' }] };
  if (/^(?:(?:run|do|show|start|open|see) (?:me )?(?:the |all (?:the )?)?checks?(?: again)?|check\b(?: (?:it|this|that|everything|the (?:design|case|box|model|fit|print)))?(?: again)?|(?:what|whats|what's|is there anything|is something|is anything|anything) (?:is |s )?(?:wrong|failing|broken)(?: (?:with (?:it|this|the \w+)|here))?|does it pass|is it (?:ok(?:ay)?|right|correct|valid))$/.test(t)) return { say: 'Check lists what passes and what does not, with what to do about it.', choices: [{ act: 'check', label: 'Check' }] };
  return null;
}
/** "how do I remove the vents?", "can it be smaller?": the request the question is about, or null. */
export function askedHow(text) {
  const t = String(text || '').trim().replace(/[\s?.!]+$/, ''), how = /^(?:and |so |but )?how (?:do|can|could|should|would|to) (?:i |we |you |one )?(.+)$/i.exec(t), be = /^(?:can|could|may|might) (?:it|this|that|the [a-z]+) (?:be(?: made)?|get|go) (.+)$/i.exec(t);
  return how ? (/^(?:i|we|you|it|the|this|that)\b/i.test(how[1]) ? null : how[1].trim()) : be ? `make it ${be[1].trim()}` : null;
}

// ───────── numbers without a unit, and inside sizes
const FACTOR = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }, dec = (v) => String(+(+v).toFixed(3));
const B = `(?<![\\w.])${N}(?![\\w%°²³/]|\\.\\d|\\s*(?:mm|cm|m|in|inch(?:es)?|ft|feet|foot|millimet\\w*|centimet\\w*|met(?:er|re)s?|"|'|%|°|deg\\w*|w|mw|watts?|milliwatts?|v|a|g|kg|n|c|f|k|percent|times|hours?|minutes?|mins?|seconds?|secs?|days?|copies|sides?|holes?|vents?|slots?|screws?|feet|rows?|pins?|parts?|pieces?|halves|boxes|bodies|compartments?)\\b)`;
const WORDS = 'long|longer|wide|wider|tall|taller|high|higher|deep|deeper|lower|shorter|narrower|flatter|thick|thicker|thinner|diameter|across|radius|apart|clearance|walls?';
/** The unit a design is read in: 'mm' unless another one was picked. */
export const unitOfProject = (P) => { const u = P && P.settings && P.settings.units && P.settings.units.len; return FACTOR[u] ? u : 'mm'; };
/** "make it 3 x 2 x 1" with inches picked -> "make it 76.2 x 50.8 x 25.4 mm". A number with a unit stays, and so does one that counts something. */
export function inPickedUnit(text, unit) {
  const k = FACTOR[unit]; if (!k || k === 1 || !/\d/.test(text)) return text; const mm = (n) => dec(n * k), times = '\\s*(?:x|by|×|\\*)\\s*', kept = [];
  let t = String(text).replace(/(?<!\d)"[^"]*"|“[^”]*”/g, (q) => { kept.push(q); return `\u0001${kept.length - 1}\u0002`; });
  t = t.replace(new RegExp(`(?<![\\w.])${N}${times}${N}(?:${times}${N})?(?!\\s*(?:mm|cm|m|in|inch(?:es)?|ft|feet|foot|"|'|grid|array|holes?|vents?|slots?)(?![a-z]))(?![\\w.]*\\d)(?!${times}\\d)`, 'gi'), (m, a, b, c) => `${[a, b, c].filter(Boolean).map(mm).join(' x ')} mm`);
  t = t.replace(new RegExp(`(?:(\\ban?\\s+)|(?<![\\w.])(?=\\d*\\.\\d))${N}(?=\\s+(?:round\\s+|square\\s+)?(?:holes?|slots?|openings?|windows?|boss(?:es)?|standoffs?|posts?|ribs?|fillets?|chamfers?|radius|letters?|text)\\b(?!\\s+(?:pattern|row|grid)))`, 'gi'), (m, a, n) => `${a || ''}${mm(n)} mm`); // "a 0.5 hole", "0.25 holes"
  t = t.replace(new RegExp(`${B}(?=\\s*(?:${WORDS})\\b)`, 'gi'), (m, n) => `${mm(n)} mm`);
  t = t.replace(new RegExp(`\\b(length|width|height|depth|walls?|thickness|radius|diameter|clearance|gap|size|corners?|edges?)(\\s*(?:to|is|of|at|by|=|:)?\\s*(?:at (?:most|least) )?)${B}`, 'gi'), (m, w, j, n) => `${w}${j || ' '}${mm(n)} mm`);
  t = t.replace(new RegExp(`\\b(by|to|at (?:most|least)|than|make it|make this)\\s+${B}(?=\\s*(?:$|[,;.]|and\\b))`, 'gi'), (m, w, n) => `${w} ${mm(n)} mm`);
  return t.replace(/\u0001(\d+)\u0002/g, (m, i) => kept[+i]);
}
/** A reply in the picked unit: "60 × 40 × 20 mm" -> "2.36 × 1.57 × 0.79 in". What stands in quotes is there to be typed, and stays. */
export function sayInUnit(say, units) {
  const unit = units && units.len, k = FACTOR[unit]; if (!k || k === 1 || !say) return say; const d = units.dec == null ? 2 : units.dec, num = (n) => { const v = n / k, s = v.toFixed(d); return v && v < 1 && Math.abs(s - v) > 0.02 * v ? v.toFixed(d + 1) : s; }; // 1/8 in is 0.125 in, not 0.12
  return String(say).split(/("[^"]*")/).map((p, i) => (i % 2 ? p : p.replace(/(?<![\w.])(\d+(?:\.\d+)?(?:(?:\s*(?:×|x|by|to|->|and|or)\s*)\d+(?:\.\d+)?)*)\s*mm\b(?![²³])/g, (m, run) => `${run.replace(/\d+(?:\.\d+)?/g, num)} ${unit}`))).join('');
}
const IN = /\b(?:on the inside|inside|inner|internal(?:ly)?|interior|cavity|usable)\b/;
/** Are the sizes of a request said of the inside ("100 x 60 x 30 mm inside", "inner size")? { rest: the text without those words } | null. "a 5 mm hole inside" is no inside size. */
export function insideSizes(t) {
  const m = IN.exec(t); if (!m) return null; const size = '[\\d.]+\\s*(?:mm)?(?:\\s*(?:x|by|×)\\s*[\\d.]+\\s*(?:mm)?)*(?:\\s*(?:long|wide|tall|high|deep|,|and|of|space|room))*';
  const told = new RegExp(`(?:${size})\\s*(?:on the |of )?(?:${IN.source})|(?:${IN.source})\\s*(?:sizes?|dimensions?|measurements?|space|volume|length|width|height|depth|to|is|of|should be|must be|at least|at most|=|:|,|\\s)*${size}`); if (!told.test(t)) return null;
  return { rest: t.replace(/\b(?:on the |with |the |of |an? )*(?:inside|inner|internal(?:ly)?|interior|cavity|usable)\b(?:\s+(?:sizes?|dimensions?|measurements?|space|volume))?(?:\s+(?:of|is|to be|should be|must be)\b)?|\b(?:of |with )?(?:space|room)\b(?=\s*(?:$|[,;]|in\b|a\b))/g, ' ').replace(/\s{2,}/g, ' ').trim() };
}
