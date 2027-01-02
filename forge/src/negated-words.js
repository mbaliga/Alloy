// "don't use screws", "I don't want vents", "stop using screws", "don't leave the microSD open": a sentence that says no to something the case has now asks for it to go.
// "don't move the ports" says no to a change, and changes nothing. Pure functions over the project; local-prompt.js reads the answer as the request it stands for.
import { COMPACT_ANY } from './compact-words.js';
import { CASE, sideWord, frameOfProject } from './read-words.js';
import { sideOfFeature } from './remove-words.js';

const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const NO = "(?:do not|don'?t|dont|never|please don'?t)", WHO = `(?:it|this|that|the (?:${CASE}))\\s+(?:should|must)(?:\\s+not|n'?t)\\s+(?:have|include|contain)|` + "(?:i|we)\\s+(?:really\\s+)?(?:do not|don'?t|dont)\\s+(?:want|need|like)|(?:i|we)(?:'d| would) rather (?:not have|have no)|(?:stop|quit|avoid)\\s+(?:using|having|putting|leaving|with)";
const HAVE = `(?:${WHO}|${NO}\\s+(?:use|have|want|need|put|leave|keep|open|cut|make|give (?:it|me)|include))`, ADD = `(?:${NO}|avoid|stop)\\s+(?:add(?:ing)?|includ(?:e|ing))`;
const SAID = new RegExp(`^(?:please\\s+)?(?:(${HAVE})|(${ADD}))\\s+(.+)$`), CHANGE = /\b(?:to|be|bigger|smaller|wider|narrower|longer|shorter|taller|thicker|thinner|deeper|different|change[sd]?|moved?|hotter|too|than|so)\b/;

const V = '(?:(?:air |cooling )?vents?|vent (?:slots?|rows?|holes?)|ventilation|air ?holes?)', SIDE = '(top|bottom|underside|sides?|front|back|rear|left|right|lid|cover|base|cap)', AT = `(?:on|in|at|through|from)\\s+(?:the\\s+|its\\s+)?${SIDE}(?:\\s+(?:side|face|half|part|end))?`;
const LEAD = "(?:(?:please|make|put|have|keep|leave|with|the|some|all|i (?:want|need|would like)|i'd like)\\s+)*", BE = '(?:\\s+(?:should be|must be|are|to be|go|belong))?';
const NONE = [new RegExp(`^(?:with\\s+)?(?:no|without|leave out|skip|omit|close|block|shut|cover)\\s+(?:up\\s+)?(?:any\\s+|the\\s+|all\\s+)*${V}\\s+${AT}$`), new RegExp(`^(?:with\\s+)?(?:no|without|leave out|skip|omit|close|block|shut|cover)\\s+(?:up\\s+)?(?:any\\s+|the\\s+|all\\s+)*${SIDE}\\s+${V}$`)];
const ONLY = [new RegExp(`^${LEAD}(?:only|just)\\s+(?:the\\s+)?${V}\\s+${AT}$`), new RegExp(`^${LEAD}(?:only|just)\\s+(?:the\\s+)?${SIDE}\\s+${V}$`), new RegExp(`^${LEAD}${V}${BE}\\s+(?:only|just)\\s+${AT}$`), new RegExp(`^${LEAD}${V}${BE}\\s+${AT}\\s+only$`)];
const hit = (list, t) => { for (const re of list) { const m = re.exec(t); if (m) return m[1]; } return null; };
export const FIRST_VENTS = 'The first design puts vents in the top and the bottom. For another side, tap that side of the case and say "add vents here".';
const PLACED = [[`(?:only|just)\\s+(?:the\\s+)?${V}\\s+${AT}`, 1], [`(?:only|just)\\s+(?:the\\s+)?${SIDE}\\s+${V}`, 1], [`${V}${BE}\\s+(?:only|just)\\s+${AT}`, 1], [`${V}${BE}\\s+${AT}\\s+only`, 1], [`(?:no|without)\\s+(?:any\\s+|the\\s+)?${V}\\s+${AT}`, 0], [`(?:no|without)\\s+(?:any\\s+|the\\s+)?${SIDE}\\s+${V}`, 0]]
  .map(([re, only]) => [new RegExp(`(?:(?:^|,|\\band|\\bwith|\\bbut|\\bhave|\\bhas|\\bput|\\bkeep)\\s*)*(?<![\\w-])(?:${re})(?![\\w-])`, 'i'), only]);
/** "a case with vents only on top", "no vents at the bottom": { on: 'top' | 'bottom', rest: the sentence without those words } | null. Only the two sides a design makes vents in. */
export function oneVentSide(text) {
  for (const [re, only] of PLACED) {
    const m = re.exec(text); if (!m) continue; const w = m.slice(1).find(Boolean).toLowerCase(), at = /^(?:top|lid|cover)$/.test(w) ? 'top' : /^(?:bottom|underside|base)$/.test(w) ? 'bottom' : null; if (!at) return null;
    return { on: only ? at : at === 'top' ? 'bottom' : 'top', rest: `${text.slice(0, m.index)}, ${text.slice(m.index + m[0].length)}`.replace(/^[\s,]+|[\s,.!]+$/g, '').replace(/(?:\s*,)+/g, ',') };
  }
  return null;
}
/** "no vents at the bottom", "vents only on the lid": the rows that go, as the requests that take them away; or what to say when words cannot do it. null when the clause says neither. */
export function ventSides(t, P) {
  const none = hit(NONE, t), only = none ? null : hit(ONLY, t), word = none || only; if (!word) return null;
  const e = encOf(P); if (!e) return { note: FIRST_VENTS };
  const two = !!e.architecture && e.architecture !== 'sleeve', side = /^(?:top|lid|cover)$/.test(word) || word === 'cap' && two ? 'top' : /^(?:bottom|underside|base)$/.test(word) ? 'bottom' : word === 'cap' ? 'rear' : word === 'back' ? 'rear' : word;
  const frame = frameOfProject(P), of = P.features.filter((f) => f.type === 'slot' && f.op === 'cut' && !f.suppressed && /vent/i.test(f.name || '')).map((f) => { const w = sideWord(sideOfFeature(P, f), frame); return w === 'back' ? 'rear' : w; });
  const on = (s) => s === side || /^sides?$/.test(side) && /^(?:left|right)$/.test(s), here = of.filter(on), away = [...new Set(none ? here : of.filter((s) => !on(s)))];
  if (!of.length) return { note: 'The case has no vents now.' };
  if (none && !here.length) return { note: `There are no vents on the ${word}.` };
  if (only && !here.length) return { note: `There are no vents on the ${word}, and words can only take rows away. Tap the case there and say "add vents here". Then say "remove the vents from the ${of[0]}".` };
  return away.length ? { ask: away.map((s) => `remove the vents from the ${s}`).join(', ') } : { note: `The vents are only on the ${word} already.` };
}

/** Has the case screws of its own now? */
export function hasScrews(P) {
  const e = encOf(P); if (!e) return false; if (e.architecture === 'clamshell') return true; if (e.architecture && e.architecture !== 'sleeve') return false;
  return e.cap !== 'none' && e.cap !== 'push-fit' && (((e.spec || {}).cap || {}).screwPositions || []).length > 0;
}
/** One clause (lower case) that starts with a no: { ask: the request it stands for } | { design: words for the case that is being asked for in the same sentence } | { note: what to say, nothing is changed } | null (a no to a change, or not read here). */
export function askedAway(clause, P) {
  const vents = ventSides(String(clause || '').trim().replace(/[.!?\s]+$/, '').replace(/,?\s+(?:please|thanks|thank you)$/, ''), P); if (vents) return vents;
  const m = SAID.exec(String(clause || '').trim().replace(/[.!?\s]+$/, '').replace(/,?\s+(?:please|thanks|thank you)$/, '')); if (!m) return null;
  const add = !!m[2], what = m[3].replace(/^(?:any|the|a|an|my|some|more|those|these)\s+/, '').replace(/\s+(?:any ?more|any longer|at all|please|now|anywhere)$/, '').trim(), e = encOf(P), opens = /\bopen$/.test(m[1] || ''); // "don't open the lid" is about opening, not about having one
  const gone = (ask, now, word) => (!now || opens ? null : add ? { note: `The case has ${word} now. Say "${ask}" to take ${/s$/.test(word) ? 'them' : 'it'} off.` } : { ask });
  if (/^(?:case |cap |lid )?(?:screws?|bolts?|fasteners?)(?:\s+(?:in|on|for|with) (?:it|the \w+))?$/.test(what)) return e ? gone('without screws', hasScrews(P), 'screws') : { design: 'without screws' };
  const v = /^(?:vents?|vent slots?|ventilation|air ?holes?|slots)(?:\s+(?:on|in|at) (?:the |its )?(top|bottom|sides?|front|back|rear|left|right))?$/.exec(what);
  if (v) { const rows = ((P && P.features) || []).filter((f) => f.type === 'slot' && f.op === 'cut' && /vent/i.test(f.name || '')); return e ? gone(`remove the vents${v[1] ? ` from the ${v[1]}` : ''}`, rows.length > 0, 'vents') : { design: 'without vents' }; }
  if (/^(?:honey ?comb|pattern|texture|cells?|cell pattern|hex(?:agon)?s?)(?: (?:pattern|on (?:it|the \w+)))?$/.test(what)) return gone('remove the pattern', !!e && e.style === 'cell', 'a pattern');
  if (/^(?:lid|cap|cover)(?: on (?:it|the \w+))?$/.test(what)) return gone('delete the lid', !!e && e.cap !== 'none', 'a lid');
  // an opening: "don't open the microSD", "don't leave the hdmi open", "don't make openings for the camera"
  const o = /^(?:an? |the )?(?:openings?|cut-?outs?|holes?) for (?:the |an? |my )?(.+)$/.exec(what) || /^(.+?)\s+(?:opening|cut-?out)$/.exec(what) || (/\bleave$/.test(m[1] || '') || /\bleaving$/.test(m[1] || '') || /\bkeep$/.test(m[1] || '') ? /^(.+?)\s+open$/.exec(what) : /\bopen$/.test(m[1] || '') ? /^(.+)$/.exec(what) : null);
  if (o && e && !new RegExp(`^(?:${CASE}|lid|cap|cover|top|bottom|back|front|rear|sides?|it|file|project)$`).test(o[1]) && !CHANGE.test(o[1]) && !COMPACT_ANY.test(o[1])) return { ask: `close the ${o[1].replace(/\s+(?:port|connector|socket)$/, '')} opening`, open: o[1] };
  return null;
}
