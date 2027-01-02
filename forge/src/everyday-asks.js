// Ordinary ways to say a wish that the other readers know in another form, and wishes whose answer is a plain sentence. Pure text functions over the design there is.
//   "20 mm corner radius" -> "corner radius 20 mm"; "split it into two halves with screws" -> "two halves with screws"; "lighter", "less plastic" -> "thinner walls"
//   "5 watts in a 40 degree room" -> "5 watts, ambient 40 c"
import { compactState } from '../../packages/core/src/compact.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { isBox } from './box-words.js';

const M = '(\\d+(?:\\.\\d+)?)\\s*mm', CASE = '(?:enclosure|case|casing|housing|box|shell)', HOT = /\b(?:overheat\w*|hot|heat\w*|thermal\w*|temperature|warm|cool|watts?|\d\s*m?w)\b/;
const LIGHTER = new RegExp(`\\b(?:(?:make|get)\\s+(?:it|this|the ${CASE})\\s+(?:a (?:bit|little) |much |even )?(?:lighter|less heavy)(?:\\s+(?:in )?weight)?(?!\\s*(?:colou?r|red|green|blue|gr[ae]y|shade|tone))|(?:(?:use|with|make it with|print it with|save|cut|need|take)\\s+)*(?:(?:a (?:bit|little)|much|some)\\s+)?(?:less|reduce|cut|save|save some)\\s+(?:the\\s+)?(?:plastic|material|filament|weight)(?:\\s+used)?)\\b`);
const DEG = '(?:°|º|deg(?:rees?)?)?\\s*(?:(c|f)(?:elsius|entigrade|ahrenheit)?)?';
/** A word or a phrase that can be the name of a part: no size, no number alone, nothing that goes on after it ("the left for a battery"). */
export const canBeName = (x) => !!x && /[a-z]/i.test(x) && !/^\d+(?:\.\d+)?\s*(?:mm|cm|%|w|watts?|c|f|degrees?|deg)?\b(?!-)\s*(?:$|[a-z]+$)/i.test(x.trim().replace(/^(?:an?|the)\s+/i, '')) && !/\s(?:for|with|so|because|when|while|where|in|at)\s/i.test(` ${x.trim()} `.slice(1));

/** everydayAsk(text, project) -> { text } the request as the readers know it, or { say } when the answer is a sentence and nothing changes. */
export function everydayAsk(text, project) {
  const src = String(text ?? ''); if (!project || /["“”]/.test(src) || /\b(?:engrave|emboss|write|letter|label|rename|call)\w*\b/i.test(src)) return { text: src };
  const low = src.toLowerCase(), hasCase = !!compactState(project), hasBoard = Object.values(project.assets || {}).some((a) => a && a.kind === 'assembly'), alone = low.replace(/^\s*(?:please|can you|could you)\s+|\s*(?:please)?[\s.!?]*$/g, '').trim();
  if (/^(?:make|get|have) (?:the |my )?(?:board|pcb|circuit(?: board)?) (?:a (?:bit|little) |much )?(?:bigger|larger|smaller|longer|shorter|wider|narrower|thicker|thinner)$|^(?:resize|scale|enlarge|shrink) (?:the |my )?(?:board|pcb|circuit(?: board)?)(?: (?:up|down))?$/.test(alone)) return { say: hasBoard ? `The board comes from your file, so its size was not changed.${hasCase ? ' For more room round it, say "2 mm wider" or "roomy".' : ' Say "make a case" to design one around it.'}` : 'There is no board here yet. Import one first (Import, PCB assembly).' };
  const spare = new RegExp(`^(?:add|leave|give(?: me| it)?|make|i (?:need|want)|keep)?\\s*(?:about |another |an? (?:extra )?)?${M}\\s+(?:of\\s+)?(?:extra |more |free |spare )?(?:space|room|gap)\\s+(?:on|at|to|in)\\s+(?:the\\s+)?(left|right|front|back|rear|end|top|side)(?:[- ]hand)?(?:\\s+(?:side|end|of (?:it|the ${CASE}|the board)))*(?:\\s+for\\s+((?:(?:an?|the|my)\\s+)?(?!(?:with|and|but)\\b)[\\w-]+(?:\\s+(?!(?:with|and|but)\\b)[\\w-]+)?))?$`).exec(alone);
  if (spare && hasBoard) {
    const [, mm, side, what] = spare, n = +mm, forIt = what ? ` for ${what}` : ''; if (!hasCase) return { say: `There is no case yet to leave room in${forIt ? forIt : ''}. Say "make a case" first.` };
    if (side === 'front') return { text: `${n} mm longer` }; if (side === 'top') return { text: `${n} mm taller` };
    return { say: /left|right|side/.test(side) ? `The case grows on both sides at once, not on the ${side} alone. Say "${2 * n} mm wider" for ${n} mm on each side.` : `The parts go in at the back, so the case grows at its front. Say "${n} mm longer" for ${n} mm there.` };
  }
  let t = low.replace(new RegExp(`\\b(?:an?\\s+)?${M}\\s+(?:radius\\s+)?((?:(?:top|bottom)\\s+)?(?:corner|edge)) radius(?:es)?\\b`, 'g'), '$2 radius $1 mm').replace(new RegExp(`\\b(?:an?\\s+)?${M}\\s+radius\\s+(?:on|at|for)\\s+(?:the\\s+|all\\s+|its\\s+)*((?:(?:top|bottom)\\s+)?(?:corner|edge))s?\\b`, 'g'), '$2 radius $1 mm');
  t = t.replace(new RegExp(`(^|,|\\band\\b|\\bwith\\b|\\bbut\\b)\\s*(?:(?:make|set|change|give it|i want)\\s+)?(?:(?:the|its|all|all the)\\s+)?(?:((?:top|bottom) )?corners?\\s+(?:(?:to|to be|of|at|by|=|are|is)\\s+)?${M}|${M}\\s+((?:top |bottom )?)corners?)(?=\\s*(?:$|[,.;!?]|\\b(?:and|but|with|then|round|radius|please)\\b))(?:\\s+(?:round|radius)\\b)?`, 'g'), (m, lead, a, n, n2, b) => `${lead} ${a || b || ''}corner radius ${n ?? n2} mm`)
    .replace(/\b(?:(?:bigger|larger) ((?:top |bottom )?)corners?|((?:top |bottom )?)corners? (?:a (?:bit|little) |much |even )?(?:bigger|larger))\b(?!\s+(?:holes?|screws?|posts?|radius))/g, (m, a, b) => `rounder ${a || b || ''}corners`).replace(/\b(?:(?:smaller|tighter) ((?:top |bottom )?)corners?|((?:top |bottom )?)corners? (?:a (?:bit|little) |much |even )?(?:smaller|tighter))\b(?!\s+(?:holes?|screws?|posts?|radius))/g, (m, a, b) => `sharper ${a || b || ''}corners`);
  t = t.replace(new RegExp(`\\b(?:split|cut|divide|separate|break)\\s+(?:it|this|the ${CASE})?\\s*(?:up\\s+)?(?:in|into)\\s+(?:two|2)\\s+(?:equal\\s+)?(?:halves|parts|pieces|shells)\\b`), 'two halves');
  if (hasCase) t = t.replace(/^\s*(?:(?:a (?:bit|little)|slightly|much)\s+)?(?:(less|smaller|tighter|reduce(?: the)?|decrease(?: the)?)|(?:more|larger|bigger|increase(?: the)?))\s+clearance(?: (?:around|round) the (?:board|parts))?[\s.!]*$/, (m, less) => `${less ? 'less' : 'more'} room around the parts`);
  if ((hasCase || isBox(project)) && !/\d/.test(t)) t = t.replace(/\b(?:(?:make|get|have|want)\s+)?(?:(?:the|its|all the|my)\s+)*walls?\s+(?:should be\s+|to be\s+|must be\s+)?((?:a (?:bit|little)|much|even|slightly)\s+)?(thicker|thinner|stronger|sturdier)\b(?!\s+(?:by|than|at|on|in|near|here|there|round|around)\b)/g, (m, much, w) => `${much || ''}${w === 'thinner' ? 'thinner' : 'thicker'} walls`); // "make the walls thinner"
  t = t.replace(/\b(no|without)((?: any| more)?(?: [a-z]+){1,2}?) (?:at all|whatsoever|anywhere)\b/g, '$1$2');
  t = t.replace(/\b(remove|delete|get rid of|take (?:off|away)|no) (?:the |all |any )*(top|bottom|front|back|rear|left|right|side) (vents?|vent slots?|air holes?)\b/g, (m, v, side, w) => (v === 'no' ? m : `${v} the ${w} from the ${side}`));
  if (HOT.test(t)) t = t.replace(new RegExp(`\\s*\\b(?:in|inside)\\s+(?:an?\\s+|the\\s+)?(\\d+(?:\\.\\d+)?)\\s*-?\\s*${DEG}\\s*(?:hot\\s+|warm\\s+)?(?:room|office|garage|attic|cabinet|car|weather|heat|environment|ambient)\\b|\\s*\\bat\\s+(\\d+(?:\\.\\d+)?)\\s*(?:°|º|deg(?:rees?)?)?\\s*(c|f)(?:elsius|ahrenheit)?\\b(?!\\s*(?:or|max|at most|limit))`, 'g'), (m, a, ua, b, ub) => `, ambient ${a ?? b} ${(ua ?? ub) === 'f' ? 'f' : 'c'}`);
  const light = LIGHTER.exec(t); if (light) {
    if (!hasCase && isBox(project)) t = t.replace(light[0], 'thinner walls');
    else if (!hasCase && madeBodies(project).size) return { say: project.features.some((f) => f.type === 'import' && !f.suppressed) ? 'An imported model keeps its shape. Less infill in your slicer makes the print lighter.' : 'To make it lighter, hollow it: say "hollow it with 2 mm walls".' };
    if (!hasCase && alone === t.trim().replace(/[\s.!?]*$/, '') && light[0].length > alone.length - 4) return { say: hasBoard ? 'There is no case yet to make lighter. Say "make a case with 1.2 mm walls": thinner walls save the most.' : 'There is nothing here yet to make lighter. Import a board first (Import, PCB assembly).' }; if (hasCase) t = t.replace(light[0], 'thinner walls'); }
  return { text: t === low ? src : t.replace(/\s{2,}/g, ' ').trim() };
}
