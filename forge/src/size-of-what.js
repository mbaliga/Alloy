// Which thing a size is said of, where a box, a board and other things stand in one sentence: "box 90 x 50 x 20 for my pcb", "box for my pcb, 90 x 50 x 20", "a battery of 90 x 50 x 20 needs a box". One rule for the first
// sentence, the plain box and a case round a board. Pure text functions.
import { CASE } from './read-words.js';
import { COLOUR_SAID } from './colour-names.js';

export const BOX = `(?:${CASE}|trays?|containers?|tubs?|bins?|crates?|drawers?)`; // what is made as a box and a lid when a size is said of it
/** Words about the look of a case: no thing of their own. */
export const LOOKS = new RegExp(`^(?:${COLOUR_SAID.source}|petg|pla|abs|asa|nylon|polycarbonate|honeycomb|organic|snap\\S*|sliding|compact|light|dark|pale|deep)$`);
export const BOARD = '(?:pcb|(?:circuit )?board)s?';
const N1 = '(\\d+(?:\\.\\d+)?)(?: ?mm)?';
// ───────── whose the sizes of the first sentence are. A box is made at a size only when that is plainly its own ("box 90 x 50 x 20 for my pcb", "90 x 50 x 20 mm box", "outside"); the size said with a board is the board's, and the size of any other thing is asked about
const JOIN = '(?:[\\s,;:()-]|\\.(?=\\s)|(?:with|and|plus) (?:a |an |its )?(?:lid|cover|cap)\\b|(?:of|is|are|at|that|which|with|and|in|to|be|about|roughly|exactly|measuring|measures?|has|having|should|must|a|an|the|its?|i|we|need|want|please|made|make|sizes?|sized|dimensions?|measurements?|outer|outside|overall|external|total|mm)\\b)*', PURPOSE = /(?<!\b(?:snap|push|press|tight|loose)[- ])\b(?:for|around|round|holds?|holding|fits?|fitting|keeps?|keeping|stores?|storing|carry|carries|carrying|of|houses?|housing for|protects?|protecting|contains?|containing|takes?)\b/;
export const OWN_SIZE = new RegExp(`\\b${BOX}\\b(?:\\s+(?:for (?:me|us)|please))?${JOIN}$`), OUTER = '(?:outside|outer|overall|external(?:ly)?)', SAID_OUT = new RegExp(`^\\s*(?:mm)?\\s*(?:on the |in )?${OUTER}\\b|^\\s*(?:mm)?\\s*(?:with|including) the walls\\b`), SAID_IN = new RegExp(`\\b${OUTER}\\b[^,;]*$`);
const FILL = /^(?:a|an|the|my|our|your|this|that|these|it|its|it's|i|i'm|we|you|me|us|is|are|was|be|has|have|had|got|need|needs|want|wants|would|like|please|can|could|make|makes|made|build|create|design|generate|give|print|add|put|do|get|size|sizes|sized|dimensions?|measurements?|measures?|measuring|about|around|roughly|exactly|of|at|in|on|to|from|by|with|without|and|or|so|then|which|mm|x|new|plain|simple|small|little|big|large|tall|high|long|wide|deep|length|width|height|depth|inside|outside|outer|inner|overall|total|hello|hi|hey|ok|one|some|just|only|up|lid|cover|cap|closed|open|custom|3d|printed|plastic|walls?|thick|corners?|rounded|vents?|screws?)$/;
export const things = (s) => s.replace(new RegExp(`\\b${BOX}\\b`, 'g'), ' ').split(/[^a-z\d'-]+/).filter((w) => /[a-z]/.test(w) && !FILL.test(w) && !LOOKS.test(w));
const NOT_HELD = new RegExp(`^(?:${BOX}|${BOARD}|holes?|windows?|slots?|openings?|cut-?outs?|ports?|footprint|bases?|floors?|plates?|cavity|space|rooms?|volume|recess|pocket|label|vent)$`);
/** Whose the sizes between `from` and `to` are: 'own' (plainly the box's), 'board', 'thing', or 'box' when nothing else is named. */
export function sizeOf(t, from, to) {
  const head = t.slice(0, from), tail = t.slice(to), next = /^\s*(?:mm)?\s*\)?\s+(?!(?:mm|for|with|and|in|to|that|which|please|from|of|made|by|on|as|or|so|is|are|needs?|outside|inside|it|lid|walls?|no|without|out|i|we|my|the|an?)\b)([a-z][\w-]*)/.exec(tail);
  if (next && /\bwith (?:an?|my|the)\s*$/.test(head) && !LOOKS.test(next[1]) && !FILL.test(next[1]) && !NOT_HELD.test(next[1])) return 'thing'; // "a case with a 50 x 30 x 5 mm battery inside"
  if (new RegExp(`^\\s*(?:mm)?\\s*\\)?\\s+${BOX}\\b`).test(tail) || SAID_OUT.test(tail) || SAID_IN.test(head) || OWN_SIZE.test(head)) return 'own';
  if (new RegExp(`^\\s*(?:mm)?\\s*\\)?\\s+${BOARD}\\b`).test(tail)) return 'board';
  const boxAt = [...head.matchAll(new RegExp(`\\b${BOX}\\b`, 'g'))].at(-1), since = boxAt ? head.slice(boxAt.index + boxAt[0].length) : head, boards = [...since.matchAll(new RegExp(`\\b${BOARD}\\b`, 'g'))].at(-1), more = boards ? since.slice(boards.index + boards[0].length) : since;
  if (boards) return /\b(?:and|plus|with)\s+(?:an?|my|the|some|two|three|\d+)\s+/.test(more) && things(more.replace(/\b(?:holes?|mounting|screws?|usb\S*|hdmi|connectors?|ports?|parts|components?|standoffs?|posts?|headers?)\b/g, ' ')).length ? 'thing' : 'board';
  if (next && !LOOKS.test(next[1])) return 'thing';
  return boxAt ? (PURPOSE.test(since) ? 'thing' : 'box') : things(since).length || PURPOSE.test(since) ? 'thing' : 'box';
}
/** Is a size that is said of a design the size of its board? "For my pcb, 90 x 50 mm" is, "my pcb is small, make it 90 x 50 mm" is the design's again. */
export function saidOfBoard(t, from, to) {
  if (sizeOf(t, from, to) !== 'board') return false; const head = t.slice(0, from), at = [...head.matchAll(new RegExp(`\\b${BOARD}\\b`, 'g'))].at(-1), next = new RegExp(`^\\s*(?:mm)?\\s*\\)?\\s+${BOARD}\\b`).test(t.slice(to));
  return next || !!at && !/\b(?:make|set|resize|change|keep|want|need|let'?s|go|use)\b|\b(?:it|this|that) (?:should|must|has|needs)\b/.test(head.slice(at.index + at[0].length));
}
/** How high the parts stand on it: "with 20 mm of components", "parts up to 15 mm high". */
export const PARTS_HIGH = [new RegExp(`(?:\\b(?:with|and)\\s+)?(?:\\b(?:up to|at most|about)\\s+)?${N1}\\s*(?:of |tall |high )*(?:components?|parts|electronics)\\b(?: on (?:it|top))?`), new RegExp(`(?:\\b(?:with|and)\\s+)?(?:the )?\\b(?:components?|parts)\\s+(?:(?:that |which |are|of|stand|up to|at most|about)\\s*)*${N1}(?:\\s*(?:high|tall))?`)];
