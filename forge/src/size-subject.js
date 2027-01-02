// Whose size a sentence gives: "the antenna is 20 mm long", "add a box 10 x 10 x 10 mm", "my printer is 250 x 210 x 220 mm". A size is put on the case, the wizard's box or the one box of a
// design only when it is said of that: "it", "this", "the box", its own name, or a size by itself. The size of anything else is handed back with its name and changes nothing. Pure.
// readSizes reads the whole sentence once and says whose each size is; sizedThing is the same question about one piece of it.
import { bodyNames } from '../../packages/core/src/bodies.js';
import { flat, sizesIn, CASE } from './read-words.js';
import { COMPACT_ANY } from './compact-words.js';

const WHOLE = new RegExp(`^(?:it|this|that|everything|whole|entire|overall|total|outer|outside|inside|inner|internal(?:ly)?|interior|thing|design|size|body|dimensions?|length|width|height|depth|new|make|want|need|needs|wants|gets|goes|it's|i'd|i'm|we'd|i've|let's|lets|go|going|prefer|resize|rather|fine|you|can|could|may|might|must|because|since|never|always|be|is|to|at|by|of|about|around|exactly|least|most|sure|certain|more|than|less|no|not|up|max|maximum|min|minimum|under|below|another|extra|bit|little|so|now|and|with|without|but|also|then|just|set|change|increase|decrease|reduce|raise|lower|extend|shrink|grow|stretch|widen|lengthen|shorten|the|a|an|my|its|keep|get|have|has|give|i|we|us|me|should|must|would|like|enclosure|case|casing|housing|box|shell|pcb|lid|cap|cover|bottom|top|floor|cut|trim|take|add|from|off|on|in|for|which|x|mm|long|wide|high|tall|deep|if|possible|please|again|\\d+(?:\\.\\d+)?|[lwhd][=:]?\\d*(?:\\.\\d+)?|front|back|rear|left|right|side|end)$`);
const STYLE = /^(?:rugged|sturdy|roomy|snap|fit|snap-?fit|snap-on|clip-on|clip-together|one-piece|two-piece|sliding|slide|compact|plain|square|honeycomb|organic|smooth|tapered|red|black|white|blue|green|clamshell|sleeve|two-part|design|redesign|build|create|enclosures?|at)$/;
const DOES = /^(?:put|place|insert|attach|stack|glue|leave|save|reserve|allow|fits?|fitting|holds?|holding|takes?|drill|draw|sketch|mill|carve|room|space|there|spare|second|third|fourth|other|separate|inside|into|onto|over)$/; // what is done to a thing, never its name
/** The verbs that bring something new in. "Cut" does too, with "a": "cut a 10 x 10 mm pocket", and not in "cut it to 50 mm". */
const BRINGS = /^\s*(?:add|put|place|insert|attach|stack|glue|leave|save|reserve|allow|draw|sketch)\b|^\s*(?:cut|drill|mill|carve|make)\s+(?:an?|another|some)\s*$|^\s*(?:cut|drill|mill|carve)\s+(?:an?|another|some)\b/;
/** A box that is not the one there: "a box", "a second box", "another one". */
const OTHER_BOX = /\b(?:an?|another|one more|(?:an? |the |my )?(?:second|third|extra|separate|new))\s+(?:(?:small|little|big|large|plain|simple|solid)\s+)*$/, BOXY = 'box|block|cube|case|enclosure|housing|shell|body|one';

/**
 * The thing a size of a sentence belongs to, in words, when that is not the whole design; null when it is. `q`: one entry of sizesIn(t). `single`: the design is one plain box, so "a box" is
 * a second one.
 */
export function sizedThing(t, q, P, { single = false } = {}) {
  const head = t.slice(0, q.index).split(/[,;]|\b(?:and|but|with|then)\b/).pop(), tail = t.slice(q.index + q.text.length), before = head.trim().split(/\s+/).map((w) => w.replace(/[:!?.]+$/, '')).filter(Boolean), after = /^\s+(?!and\b|or\b)([a-z][\w-]*)/.exec(tail), names = [...bodyNames(P)].map((n) => flat(n));
  const strange = (w) => !WHOLE.test(w) && !names.includes(flat(w)) && !/^qz[a-z]$/.test(w) && !COMPACT_ANY.test(w) && !STYLE.test(w), next = after && strange(after[1]) && !DOES.test(after[1]) ? after[1] : '', own = new RegExp(`\\b(?:it|this|that|the (?:${BOXY}))\\b`);
  if (BRINGS.test(head) && !/\b(?:to|from)\b/.test(q.text)) {
    const w = before.slice(1).filter((x) => strange(x) && !DOES.test(x)), known = (after && WHOLE.test(after[1]) && after[1]) || ''; if (!/^\s*make\b/.test(head) || next || w.length) return w.join(' ') || next || (/^\s*add\b/.test(head) && known && !/^(?:on|in|at|to|for|from|x)$/.test(known) && !new RegExp(`^(?:${BOXY})$`).test(known) ? known : 'a new thing');
  }
  const w = before.filter(strange), said = w.filter((x) => !DOES.test(x)); if (said.length) return said.join(' ');
  if (next) return next; if (w.length) return w.join(' ');
  if (single && !own.test(head)) { const m = new RegExp(`^(.*?)\\b(?:${BOXY})\\s*(?:(?:of|is|that is|which is|with|measuring|at|:)\\s*)*$`).exec(head), here = m ? m[1] : new RegExp(`^\\s+(?:${BOXY})\\b`).test(tail) ? head : null; if (here != null && OTHER_BOX.test(here)) return 'a new thing'; }
  return null;
}

// ───────── the whole sentence: what it names, one thing after the other, and which of them each size is said of
const PLACE = /^(?:in|on|onto|into|inside|at|under|underneath|beneath|over|above|below|behind|beside|near|by|next|from|off|of|through|around|round|for|to|against|between|within|outside|with|without|plus|minus)$/, WITH = /^(?:with|without|plus|no)$/;
const DET = /^(?:the|an?|my|our|your|his|her|their|its|this|that|these|those|some|any|another|one|two|three|four|five|six|seven|eight|nine|ten|\d+|both|each|every|no|more|extra)$/, PRONOUN = /^(?:it|this|that|these|those|them|they|everything|all)$/;
const LINK = /^(?:let's|lets|i'd|we'd|i'm|i've|it's|prefer|rather|resize|is|are|was|were|be|been|being|goes|go|going|comes?|came|sits?|stands?|lies|hangs?|has|have|having|had|should|shall|must|can|could|will|would|may|might|needs?|wants?|does|do|did|fits?|holds?|takes?|gets?|stays?|looks?|feels?|measures?|which|who|where|when|while|so|because|since|never|always|as|if|than|not|there|here|i|we|you|he|she|make|makes|made|set|sets|keep|let|please|like|about|exactly|at|least|most|up|also|then|too|just|only|out|down|away|back|x|mm)$/;
const BRING = /^(?:add|put|place|insert|attach|stack|glue|cut|drill|mill|carve|bore|punch|draw|sketch|include|install|fit|mount|make|create|build|need|needs|want|wants|have|has|give|leave|save|reserve|allow|use)$/;
const DIM = /^(?:length|width|height|depth|size|sizes|dimensions?|thickness|diameter|radius|measurements?)$/, CHANGES = /\b(?:set|make|change|increase|decrease|reduce|raise|lower|extend|shrink|grow|stretch|cut|trim|keep)\b/;
// words that are about the look, the fit or the setup of the design and name nothing a size can be said of
const NEUTRAL = /^(?:things?|something|anything|stuff|version|design|designs|project|style|look|looks|finish|way|sort|kind|type|idea|time|job|thanks?|sure|ok|okay|yes|yeah|hello|hi|hey|space|room|fit|form|shape|color|colour|colou?red|plastic|material|filament|pla|petg|abs|asa|nylon|pa12|resin|tpu|red|orange|yellow|green|blue|navy|teal|cyan|turquoise|purple|violet|pink|magenta|brown|beige|cream|white|black|gr[ae]y|silver|gold|olive|lime|maroon|light|dark|pale|matte?|glossy|nice|good|fine|ok|best|better|great|simple|plain|solid|hollow|big|large|small|tiny|huge|little|bigger|smaller|larger|long|wide|tall|high|deep|thick|thin|separate|clean|cheap|strong|stable|honeycomb|pattern|texture|cells?|hex\w*|voronoi|lattice|snap\S*|sliding|slide|clip-\S+|screwed|bolted|clamshell|sleeve|halves|half|piece|pieces|two-part|one-piece|organic|rounded|round|square|smooth|tapered|bullet|nose|compact|rugged|sturdy|tools?|watts?|w|degrees?|hours?|minutes?|underneath|inside|outside|together|again|instead|now|maybe|perhaps|really|very|much|even|still|quite|total|overall|max|min|maximum|minimum|whole|entire|own|new|same|next|last|first|second|third|front|back|rear|left|right|top|bottom|sides?|end|middle|cent(?:er|re))$/;
const ADJ = /(?:er|est|ed|ly|ish|ful|able|ible|ic|ive|ous|less|ing|shiny|pretty|fancy|heavy)$/;
const COMPARED = /^(?:bigger|smaller|larger|wider|narrower|longer|shorter|taller|higher|lower|thicker|thinner|deeper|lighter|heavier|stronger|sturdier|tighter|looser|rounder|closer|nicer|better|biggest|smallest)$/; // "a nice little drawer" ends in a thing, "a little smaller" does not
/** What a case has by itself: said with it ("a case with vents"), it takes no size from the sentence; said alone or asked for, it does. */
const OWN_PART = /^(?:vents?|ventilation|holes? for air|screws?|bolts?|corners?|edges?|radius|walls?|lid|cap|cover|ports?|openings?|cut-?outs?|connectors?|usb|usb-?c|hdmi|standoffs?|feet|clearance|gaps?|ribs)$/;
/** Words another reader takes out of a sentence, with their own number, before the sizes are read. */
const READ_FIRST = /^(?:corners?|edges?|radius|walls?|clearance|gaps?|honeycomb|pattern)$/;
const BOARDS = /^(?:board|pcb|circuit|electronics|pi|zero|raspberry|rpi|pizero|arduino|uno|nano|mega|esp\S*|nodemcu|teensy|pico|feather|xiao|jetson|microcontroller|devboard)$/;

/** The things a piece of a sentence names, in order: [{ whole } | { dim } | { words, one, with, brought }]. Sizes stand in it as "§". */
function namedIn(piece, isWhole, known = false) {
  const words = piece.replace(/(?<![\w.])\d+(?:\.\d+)?\s*mm\b/g, ' ').split(/\s+/).map((w) => w.replace(/^["'(]+|["').!?:]+$/g, '')).filter(Boolean), out = []; let np = [], det = '', prep = '', bring = false, have = false;
  const end = (next = '') => {
    const at = [...np], noun = det && at.length && ADJ.test(at.at(-1)) && !NEUTRAL.test(at.at(-1)) && !COMPARED.test(at.at(-1)) && at.slice(0, -1).every((w) => NEUTRAL.test(w) || ADJ.test(w)); while (!noun && at.length && (NEUTRAL.test(at.at(-1)) && !isWhole(at.at(-1)) && !(at.length === 1 && /^an?$/.test(det) && /^(?:square|piece|half)$/.test(at[0])) || ADJ.test(at.at(-1)) && (known || out.some((x) => x.whole) || at.length > 1) && next !== '§')) at.pop(); // "the lid red", "a screen mounted"
    const head = at.at(-1), at0 = prep, some = !det || /^(?:an?|another|one)$/.test(det);
    if (head && DIM.test(head)) out.push({ dim: true });
    else if (head && isWhole(head)) { if (!PLACE.test(prep)) out.push({ whole: true }); }
    else if (head && BOARDS.test(head) && (prep || det !== 'the')) { /* the board a case is for */ }
    else if (/^(?:lid|cap|cover)$/.test(head) && at.some((w) => /^(?:sliding|slide|snap\S*|clip-\S+|screwed)$/.test(w)) && !/^(?:the|my)$/.test(det)) { /* "sliding lid 30 mm high" is how the case closes */ }
    else if (head) out.push({ words: at.filter((w) => !NEUTRAL.test(w)).join(' ') || head, head, have, one: some && !/[^s]s$|^(?:feet|legs|teeth)$/.test(head), bare: !det && !prep, with: WITH.test(prep), at: !!at0 && !WITH.test(at0), brought: bring && !prep });
    np = []; det = ''; prep = '';
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1] || '';
    if (w === '§') { end('§'); continue; }
    if (/^(?:that|which)$/.test(w) && (np.length || out.length && !out.at(-1).whole && i && !LINK.test(words[i - 1]) && !BRING.test(words[i - 1])) && /^(?:is|are|was|has|have|measures?|should|must|will|can|needs?|comes?|stands?|sits?)$/.test(next)) { end(); continue; } // "a rail that is 50 mm wide": still the rail
    if (w === 'round' && (det || np.length) && next && !DET.test(next) && !BOARDS.test(next)) { np.push(w); continue; } // "a big round mount"
    if (PRONOUN.test(w) && !(np.length === 0 && DET.test(w) && next && next !== '§' && !LINK.test(next) && !PLACE.test(next) && !NEUTRAL.test(next) && !ADJ.test(next))) { end(); if (!PLACE.test(words[i - 1] || '')) out.push({ whole: true, it: true, told: /^(?:is|are|was|has|should|must|will|can|needs?|measures?)$/.test(next) }); det = ''; np = []; continue; }
    if (PLACE.test(w) || w === 'no') { const was = np.length; end(); prep = was || !prep || w !== 'of' ? w : prep; continue; }
    if (det && np.every((x) => NEUTRAL.test(x) || ADJ.test(x)) && (LINK.test(w) || BRING.test(w)) && /^(?:an?|another|the|my|our|your|one|some|two|three|four|five|six|\d+|more)$/.test(det) && /^(?:stand|hold|mount|cut|fit|drill|look|place)$/.test(w)) { np.push(w); continue; } // "a stand", "a mount"
    if (BRING.test(w) && !np.length) { bring = true; have = /^(?:have|has)$/.test(w); det = ''; prep = ''; continue; }
    if (LINK.test(w)) { end(); continue; }
    if (/^(?:two|three|four|five|six|\d+)$/.test(w) && next === 'of') { end(); out.push({ words: 'copies', head: 'copies', one: false, with: false, at: false, brought: true }); i += 2; continue; } // "two of them"
    if (DET.test(w)) { const p = np.length ? '' : prep; end(); prep = p; det = w; continue; }
    np.push(w);
  }
  end('');
  return out;
}

/**
 * readSizes(text, P, { single }) -> { sizes: [{ ...q, of }], of(q) }. `text` is lower case and in mm. The thing a size belongs to is the one its own piece of the sentence names, else the last one named
 * before it, across commas and "and", until the design is meant again ("it", "the box", its height). of(q): the words of that thing, null for the design itself, undefined for a size that is not in
 * this sentence or stands in it for two things.
 */
export function readSizes(text, P, opts = {}) {
  const t = String(text || '').toLowerCase().replace(/(?<=\b(?:box|case|enclosure|housing|shell|base))\s+(?:and|with|plus)\s+(?:an?\s+|its\s+)?(?:lid|cap|cover)\b/g, (m) => ' '.repeat(m.length)).replace(/\b(?:the )?(?:whole|entire) (?:thing|design|model|object)\b/g, (m) => 'it'.padEnd(m.length)), list = sizesIn(t), // "box and lid 100 x 60 x 30 mm" is one thing
     names = new Set([...bodyNames(P)].map((n) => flat(n))), isCase = new RegExp(`^${CASE}$`), isWhole = (w) => isCase.test(w) || names.has(flat(w)) || PRONOUN.test(w) || w === 'body';
  let cur = null, masked = t; for (const q of list) masked = masked.slice(0, q.index) + ' §'.padEnd(q.text.length, '\u0001') + masked.slice(q.index + q.text.length); // same length, so places stay
  const cuts = [...masked.matchAll(/[,;]|\.\s|\b(?:and|but|then)\b/g)], pieces = []; let from = 0; for (const c of cuts) { pieces.push([from, c.index]); from = c.index + c[0].length; } pieces.push([from, t.length]);
  const meansIt = (x) => !!cur && (cur.brought && !cur.have && (cur.one || x.told) || x.told && !whole); // "add a handle and make it 80 mm long", "my dial, it is 50 mm wide"; "I have a screen, make it 90 mm long" is the design
  const sizes = []; let open = [], whole = false; // whole: the design was meant already; open: the sizes of a run that has named nothing yet ("20 mm wide, 30 mm high foot")
  for (const [a, b] of pieces) {
    const body = masked.slice(a, b), here = list.filter((q) => q.index >= a && q.index < b), says = namedIn(body.replace(/\u0001+/g, ' '), isWhole, whole), plain = here.length > 0 && !says.length, of = new Map();
    for (const q of here) {
      const inText = /\bof\s+(?:the\s+)?([a-z][\w-]*)/.exec(q.text), verb = CHANGES.test(masked.slice(a, q.index)) && /\b(?:length|width|height|depth)\b/.test(q.text) || new RegExp(`^(?:increase|raise|grow|extend|stretch|decrease|reduce|lower|shrink|cut|trim|shorten|lengthen|widen|narrow|add|take|remove)\\b`).test(q.text); // "increase the height of the handle by 5 mm"
      const before = namedIn(masked.slice(a, q.index).replace(/\u0001+/g, ' '), isWhole).filter((x) => !(x.with && OWN_PART.test(x.head) && cur === null)).at(-1);
      const head = masked.slice(a, q.index).replace(/\u0001+/g, ' '), meant = before && before.whole && new RegExp(`\\b(?:${[...names].map((n) => n.replace(/ /g, '[^a-z0-9]+')).concat(CASE.slice(3, -1), 'it', 'this', 'that').join('|')})[:,]?\\s+(?:(?:to|be|is|was|should|must|has|needs?|at|now|exactly|about|only|just|at least|at most)\\s+)*$`).test(head); // "the customer wants it 95 mm long"
      let own = inText && !isWhole(inText[1]) ? inText[1] : inText || verb || meant ? null : sizedThing(t, q, P, opts); if (own && before && before.words) own = before.words;
      if (own === null && !inText && !verb) {
        if (q.how === 'by' && !before && cur && (cur.bare && OWN_PART.test(cur.head) || cur.told)) own = null; // "vents, 5 mm wider", "more room around the soc, 5 mm wider": two wishes, one after the other, and the second is for the case
        else if (/\bcut\b/.test(head) && /\bdeep$/.test(q.text.trim()) && q.how === 'set') own = 'cut'; // "cut it 5 mm deep" takes a piece out of it
        else if (before && before.it) own = meansIt(before) ? cur.words : null; // "add a handle and make it 80 mm long"
        else if (before && before.words) own = before.words; else if (!(before && (before.whole || before.dim && CHANGES.test(body))) && cur) own = cur.words;
      }
      of.set(q, own);
    }
    if (here.length && here.every((q) => of.get(q) && !cur) && open.length) for (const o of open) o.of = of.get(here[0]);
    for (const q of here) sizes.push({ ...q, of: of.get(q) }); open = plain && here.every((q) => !of.get(q)) && !cur ? [...open, ...sizes.slice(-here.length)] : [];
    const mine = here.map((q) => of.get(q)).find(Boolean);
    for (const x of says) { if (x.it && meansIt(x) || x.at && cur) continue; if (x.whole || x.dim && CHANGES.test(body)) { cur = null; whole = true; } else if (x.words && !(x.with && OWN_PART.test(x.head) && !cur)) { if (!(x.with && OWN_PART.test(x.head))) cur = x; } }
    if (cur && !here.length && says.length && /\b(?:bigger|smaller|larger|wider|narrower|longer|shorter|taller|higher|lower|thicker|thinner|deeper|more|less)\b/.test(body)) cur = { ...cur, told: true };
    if (mine && !cur) cur = { words: mine, head: mine, one: false };
  }
  const key = (q) => `${q.text.replace(/\s+/g, ' ').trim()}|${q.axis}|${q.how}`;
  return { sizes, of: (q) => { const all = sizes.filter((s) => key(s) === key(q)).map((s) => s.of); return all.length && all.every((o) => o === all[0]) ? all[0] : undefined; } };
}
/** Whose a size of a piece of a sentence is: as the whole sentence says it, else as the piece does. said: readSizes of the whole. */
export function sizeOwner(t, q, P, said = null, opts = {}) {
  const own = said ? said.of(q) : undefined; if (own === undefined) return sizedThing(t, q, P, opts);
  const words = own ? own.split(' ') : []; // the corners are read and gone: what is left of the sentence is about the design again
  return own && words.every((w) => READ_FIRST.test(w)) && !new RegExp(`\\b${words.at(-1)}\\b`).test(t) ? sizedThing(t, q, P, opts) : own;
}
