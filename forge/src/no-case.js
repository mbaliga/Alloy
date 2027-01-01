// A design with a body and no case round a board: the plain box and lid, one drawn box, an imported STL. What a sentence asks of it is either something the other readers know (a size, a colour,
// "hollow it") or is answered here with the way to do it on that very body: a hole goes where you point, a shape comes from the Draw menu. Nobody is sent to import a board they do not have. Pure.
import { an } from '../../packages/core/src/article.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { dimsIn, sizesIn, quotesIn, clauseAt, N, REMOVE } from './read-words.js';
import { isBoxLid, boxSizes } from './box-words.js';
import { plainBox } from './direct-words.js';
import { sizedThing } from './size-subject.js';
import { namesStarter } from './start-words.js';

const S = (v) => String(Math.round(v * 100) / 100);
const ASKS = /^\s*(?:(?:please|now|then|also|and)\s+)*(?:(?:i|we)\s+(?:want|need|would like)\s+|give (?:it|me|this)\s+|it (?:needs|should have)\s+)?(?:(?:to\s+)?(?:add|drill|cut|put|make|place|punch|bore|have|need|want|open)\s+)?(?:in\s+)?(?:(?:an?|another|some|the|one|two|three|four|five|six|\d+)\s+)?/;
// [the words, what it is called, the sentence to say at the spot]. Checked from the top: "a hole for a button" is a hole
const PLACED = [
  [/\b(?:vents?|vent slots?|ventilation|air ?(?:holes?|slots?)|(?:fan )?gril(?:le?)?s?)\b/, 'Vents', () => 'add vents here'],
  [/\b(?:windows?|cut-?outs?|openings?|pockets?)\b/, null, (d) => `cut a ${S((d.pair || [d.wide ?? d.any ?? 20])[0])} by ${S((d.pair || [0, d.tall ?? 10])[1])} mm hole here${d.deep ? `, ${S(d.deep)} mm deep` : ''}`],
  [/\bholes?\b/, null, (d) => (d.pair ? `cut a ${S(d.pair[0])} by ${S(d.pair[1])} mm hole here` : `add ${an(`${S(d.dia ?? d.wide ?? d.any ?? 5)} mm hole`)} here`)],
  [/\bslots?\b/, null, (d) => (d.pair ? `add a ${S(d.pair[0])} by ${S(d.pair[1])} mm slot here` : 'add a slot here')],
  [/\b(?:feet|foot|boss(?:es)?|standoffs?|posts?|pillars?|pegs?)\b/, null, () => 'add a boss here'], [/\bribs?\b/, null, () => 'add a rib here'],
  [/\b(?:recess(?:es)?)\b/, null, () => 'add a label recess here'],
];
const SHAPES = /\b(cylinder|sphere|ball|cone|tube|pipe|ring|torus|cube|block|slab|plate|box|wedge|pyramid|prism|rod|hexagon|bracket|handle|hook|clip|tab|flange|dome)s?\b/;
const HERE = /\b(?:here|this (?:spot|point|place|face))\b/, FACTOR = [[/\b(?:twice|double[ds]?|two times|200 ?%|200 percent)\b/, 2], [/\b(?:three times|triple[ds]?)\b/, 3], [/\b(?:half|halve[ds]?)\b/, 0.5]];

/**
 * planNoCase(text, project, { away }) -> { ops: [], say, point } | { rewrite } | null. `text` is lower case and in mm. rewrite: the same wish as the other readers know it. null: theirs.
 * clause: the piece of the sentence this answers, when there is more in it. point: a spot on the body is the next step, so the reply offers Point.
 */
export function planNoCase(text, P) {
  const made = [...madeBodies(P)]; if (!made.length || quotesIn(text).length || /\b(?:sketch\w*|draw|extrude\w*|revolve\w*|lathe|loft\w*|sweep|subtract|combine|union|merge|intersect|array|align|stack|mirror|hollow|fillet|chamfer|bevel)\b/i.test(text)) return null; // the modelling tools read their own words
  const t = String(text).trim().replace(/[.!?]+$/, ''), box = isBoxLid(P), one = plainBox(P, ''), name = made.length === 1 ? made[0] : box ? 'the box' : made.slice(-1)[0], say = (why, point = false) => ({ ops: [], run: null, say: why, understood: true, refused: true, ...(point ? { point: true } : {}) });
  const imported = P.features.find((f) => f.type === 'import' && f.op !== 'ref' && !f.suppressed), tool = (what, how) => say(`${what}, select it and choose ${how} in the Modify menu.`);
  if (namesStarter(t)) return say('The Pi Zero 2 W board is built in, and this design has no board. Choose New project, then say "design a pi zero enclosure".');
  // taking away: "delete it" means the one body there is
  if (REMOVE.test(t)) return /^\S+(?: rid of| away| out| off)?\s+(?:it|this|that|everything|the (?:whole thing|model|body|object|part))$/.test(t) ? made.length === 1 ? { rewrite: `delete ${made[0]}` } : say(`Delete which one? Say "delete the ${made[made.length - 1]}". For an empty design, use New project.`) : null;
  // a feature of a face goes where a person points
  const at = ASKS.exec(t)[0], what = t.slice(at.length), verb = /\b(?:add|drill|cut|put|make|place|punch|bore|need|want|needs|give|open)\b/.test(at), there = HERE.test(t), moves = /^\s*(?:make|open)\b/.test(t) && /\b(?:bigger|smaller|wider|narrower|larger|longer|shorter|deeper)\b|^\s*make\s+(?:the|this|that)\b/.test(t);
  const hit = !there && (verb || /^(?:an?|some|\d+)\s/.test(t) || PLACED.some(([re]) => new RegExp(`^(?:${re.source})`).test(what))) && !/\b(?:usb|hdmi)\b/.test(box ? t : '') ? PLACED.map(([re, called, go]) => ({ m: re.exec(t), called, go })).filter((x) => x.m).sort((a, b) => a.m.index - b.m.index)[0] : null;
  if (hit) {
    const clause = t.slice(...clauseAt(t, hit.m.index, hit.m.index + hit.m[0].length)).trim().replace(/\s+(?:in|from|out of)\s+(?!(?:the|an?|its?|this|each|every|all|both|top|bottom|front|back|rear|left|right|side|sides|lid|base|cap|box|case|cover|corners?|middle|cent(?:er|re))\b)[a-z][\w ]*$/, ''), only = (r) => (clause === t ? r : { ...r, clause });
    const noun = hit.m[0].replace(/^feet$/, 'foot').replace(/^bosses$/, 'boss').replace(/^recesses$/, 'recess').replace(/([^s])s$/, '$1'), d = dimsIn(clause.replace(new RegExp(`${N}\\s*mm\\s+(?:from|off|away|to the)\\b.*$`), ' '));
    if (moves && !/\bmake\s+(?:an?|some)\b/.test(t)) return only(say(`Tap the ${noun} first, then say "${/\b(?:bigger|smaller|wider|narrower|larger|longer|shorter|deeper)\b/.exec(t) ? `make this ${noun} ${/\b(?:bigger|smaller|wider|narrower|larger|longer|shorter|deeper)\b/.exec(t)[0]}` : `make this ${noun} ${S(d.any ?? d.wide ?? d.dia ?? 5)} mm`}".`, true));
    return only(say(`${hit.called || an(noun, true)} ${hit.called ? 'go' : 'goes'} where you point: tap ${/^(?:foot|peg)$/.test(noun) ? 'the underside' : 'the face'}, then say "${hit.go(d)}"${noun === 'foot' ? ' for each one' : ''}.`, true));
  }
  if (/^(?:engrave|emboss|write)\b/.test(t) && !there) return say(`Letters go where you point: tap the face, then say "${/^emboss/.test(t) ? 'emboss' : 'engrave'} ${(/^\S+\s+(.+?)(?:\s+(?:on|in|onto|into)\s+.*)?$/.exec(t) || [])[1] || 'ACME'} here".`.replace(/"(engrave|emboss) (.+) here"/, (m, v, w) => `${v} "${w.toUpperCase()}" here`), true);
  // in two, turned, moved
  if (!box && /^(?:(?:split|cut|slice|divide|halve)\b.*\b(?:half|halves|two|pieces|parts)|(?:two|2) halves)\b/.test(t) && !/\bmm\b/.test(t)) return tool(`To cut ${name} in two`, 'Split');
  if (box && /^(?:split|cut|divide)?\b.*\b(?:two|2) (?:halves|parts|pieces)\b/.test(t) && !/\bmm\b/.test(t)) return say('It is in two parts already: the box and its lid.');
  if (/^(?:rotate|turn|tilt|spin|flip)\b(?!\s+(?:on|off)\b)/.test(t)) return tool(`To turn ${name}`, 'Rotate');
  if (/^(?:move|shift|nudge|slide|raise|lower)\b/.test(t) && !sizesIn(t).length && !/\b(?:height|length|width|depth|radius)\b/.test(t)) return tool(`To move ${/\b(lid|base)\b/.test(t) && box ? `the ${/\b(lid|base)\b/.exec(t)[1]}` : name}`, 'Move');
  const copies = /^(?:make|give me|i (?:want|need)|create)\s+(\d+|two|three|four|five|six)\s+(?:copies|of (?:them|it|these|this))\b/.exec(t); if (copies) return { rewrite: `array it ${{ two: 2, three: 3, four: 4, five: 5, six: 6 }[copies[1]] || copies[1]} times` };
  // a factor: worked out on the size there is
  const pct = /\b(\d+(?:\.\d+)?)\s*(?:%|percent\b)/.exec(t), k0 = (FACTOR.find(([re]) => re.test(t)) || [])[1] ?? (/\bscale\b/.test(t) && !/\bscale\b.*\bmm\b/.test(t) && (/\bby (\d+(?:\.\d+)?)(?!\s*(?:%|mm|\d))/.exec(t) || [])[1]), by = k0 ? +k0 : pct ? (/\b(?:bigger|larger|more|up by|increase|taller|wider|longer)\b/.test(t) ? 1 + pct[1] / 100 : /\b(?:smaller|less|down by|decrease|reduce|shorter|narrower)\b/.test(t) ? 1 - pct[1] / 100 : pct[1] / 100) : 0;
  if (by > 0 && !/\b(?:walls?|lid|holes?|corners?|radius|thick\w*|thin\w*)\b/.test(t) && /\b(?:scale|big|bigger|large|larger|small|smaller|size|tall|taller|high|higher|height|wide|wider|width|long|longer|length|short|shorter|narrower)\b/.test(t)) {
    const now = box ? boxSizes(P) : one ? null : undefined; if (now === undefined) return tool(`To scale ${name}`, 'Scale');
    const o = now || { length: +one.size[0], width: +one.size[1], height: +one.size[2] }; if (![o.length, o.width, o.height].every((v) => v > 0)) return tool(`To scale ${name}`, 'Scale');
    const axis = /\b(?:tall|taller|high|higher|height)\b/.test(t) ? 'high' : /\b(?:wide|wider|width|narrower)\b/.test(t) ? 'wide' : /\b(?:long|longer|length|short|shorter)\b/.test(t) ? 'long' : '';
    return { rewrite: axis ? `make it ${S(by * o[{ high: 'height', wide: 'width', long: 'length' }[axis]])} mm ${axis}` : `make it ${S(by * o.length)} x ${S(by * o.width)} x ${S(by * o.height)} mm` };
  }
  // a case needs a board
  if (/\b(?:design|make|build|create|generate|fit|put)\b.*\b(?:enclosure|case|housing)\b/.test(t) && !/\b(?:the|my|this) (?:enclosure|case|housing)\b/.test(t) && !sizesIn(t).length) return say(box ? 'This is a case already: a plain box and lid. Say what to change, like "make it 80 mm long" or "3 mm walls". For a case round a board file, use New project.' : 'Forge designs a case round a board. Import the board first (Import, PCB assembly), then say "design an enclosure".');
  // another body
  const shape = SHAPES.exec(t); if (shape && /^(?:please\s+)?(?:add|put|make|create|build|insert|attach|place)\b/.test(t) && !(box && /^(?:make|build|create)\b/.test(t) && shape[1] === 'box' && !/\b(?:another|second|new|extra)\b/.test(t)) && !/\b(?:make|turn) (?:it|this|the \w+) (?!an?\b)/.test(t) && !(sizesIn(t).length && /\b(?:it|this|the (?:box|block|plate))\b/.test(t.slice(0, shape.index + shape[0].length)) && !/^(?:add|put|insert|attach|place)\b/.test(t))) return say(`${/^(?:make|turn)\s+(?:it|this)\b/.test(t) ? `${name[0].toUpperCase() + name.slice(1)} keeps its shape` : `${an(shape[1], true)} is not made in words here`}. Choose a shape in the Draw menu, then tap where it goes.`);
  // a size of something that has none to set
  const size = sizesIn(t); if (size.length && !box && !plainBox(P, t) && !size.some((q) => sizedThing(t, q, P))) return say(`${imported ? `${imported.body || name} is an imported model` : `${name} is made of several steps`}, so its size is not set in words. Select it and choose Scale in the Modify menu${imported ? '' : ', or change its steps in Layers'}.`);
  return null;
}
/** What to try instead, for a sentence nobody could read on such a design. */
export const TRY_BODY = 'Try "make it red" or "how heavy is it", or tap a face and say "add a 5 mm hole here".';
