// Whose size a sentence gives: "the antenna is 20 mm long", "add a box 10 x 10 x 10 mm", "my printer is 250 x 210 x 220 mm". A size is put on the case, the wizard's box or the one box of a
// design only when it is said of that: "it", "this", "the box", its own name, or a size by itself. The size of anything else is handed back with its name and changes nothing. Pure.
import { bodyNames } from '../../packages/core/src/bodies.js';
import { flat } from './read-words.js';
import { COMPACT_ANY } from './compact-words.js';

const WHOLE = new RegExp(`^(?:it|this|that|everything|whole|entire|overall|total|outer|outside|thing|design|size|body|dimensions?|length|width|height|depth|new|make|want|need|be|is|to|at|by|of|about|around|exactly|least|most|sure|certain|more|than|less|no|not|up|max|maximum|min|minimum|under|below|another|extra|bit|little|so|now|and|with|but|also|then|just|set|change|increase|decrease|reduce|raise|lower|extend|shrink|grow|stretch|widen|lengthen|shorten|the|a|an|my|its|keep|get|have|has|give|i|we|us|me|should|must|would|like|enclosure|case|casing|housing|box|shell|pcb|lid|cap|cover|bottom|top|floor|cut|trim|take|add|from|off|on|in|for|which|x|mm|long|wide|high|tall|deep|if|possible|please|again|\\d+(?:\\.\\d+)?|front|back|rear|left|right|side|end)$`);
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
  const head = t.slice(0, q.index).split(/[,;]|\b(?:and|but|with|then)\b/).pop(), tail = t.slice(q.index + q.text.length), before = head.trim().split(/\s+/).filter(Boolean), after = /^\s+(?!and\b|or\b)([a-z][\w-]*)/.exec(tail), names = [...bodyNames(P)].map((n) => flat(n));
  const strange = (w) => !WHOLE.test(w) && !names.includes(flat(w)) && !/^qz[a-z]$/.test(w) && !COMPACT_ANY.test(w) && !STYLE.test(w), next = after && strange(after[1]) && !DOES.test(after[1]) ? after[1] : '', own = new RegExp(`\\b(?:it|this|that|the (?:${BOXY}))\\b`);
  if (BRINGS.test(head) && !/\b(?:to|from)\b/.test(q.text)) {
    const w = before.slice(1).filter((x) => strange(x) && !DOES.test(x)), known = (after && WHOLE.test(after[1]) && after[1]) || ''; if (!/^\s*make\b/.test(head) || next || w.length) return w.join(' ') || next || (/^\s*add\b/.test(head) && known && !/^(?:on|in|at|to|for|from|x)$/.test(known) && !new RegExp(`^(?:${BOXY})$`).test(known) ? known : 'a new thing');
  }
  const w = before.filter(strange), said = w.filter((x) => !DOES.test(x)); if (said.length) return said.join(' ');
  if (next) return next; if (w.length) return w.join(' ');
  if (single && !own.test(head)) { const m = new RegExp(`^(.*?)\\b(?:${BOXY})\\s*(?:(?:of|is|that is|which is|with|measuring|at|:)\\s*)*$`).exec(head), here = m ? m[1] : new RegExp(`^\\s+(?:${BOXY})\\b`).test(tail) ? head : null; if (here != null && OTHER_BOX.test(here)) return 'a new thing'; }
  return null;
}
