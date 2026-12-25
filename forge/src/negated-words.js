// "don't use screws", "I don't want vents", "stop using screws", "don't leave the microSD open": a sentence that says no to something the case has now asks for it to go.
// "don't move the ports" says no to a change, and changes nothing. Pure functions over the project; local-prompt.js reads the answer as the request it stands for.
import { COMPACT_ANY } from './compact-words.js';
import { CASE } from './read-words.js';

const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const NO = "(?:do not|don'?t|dont|never|please don'?t)", WHO = "(?:i|we)\\s+(?:really\\s+)?(?:do not|don'?t|dont)\\s+(?:want|need|like)|(?:i|we)(?:'d| would) rather (?:not have|have no)|(?:stop|quit|avoid)\\s+(?:using|having|putting|leaving|with)";
const HAVE = `(?:${WHO}|${NO}\\s+(?:use|have|want|need|put|leave|keep|open|cut|make|give (?:it|me)|include))`, ADD = `(?:${NO}|avoid|stop)\\s+(?:add(?:ing)?|includ(?:e|ing))`;
const SAID = new RegExp(`^(?:please\\s+)?(?:(${HAVE})|(${ADD}))\\s+(.+)$`), CHANGE = /\b(?:to|be|bigger|smaller|wider|narrower|longer|shorter|taller|thicker|thinner|deeper|different|change[sd]?|moved?|hotter|too|than|so)\b/;

/** Has the case screws of its own now? */
export function hasScrews(P) {
  const e = encOf(P); if (!e) return false; if (e.architecture === 'clamshell') return true; if (e.architecture && e.architecture !== 'sleeve') return false;
  return e.cap !== 'none' && e.cap !== 'push-fit' && (((e.spec || {}).cap || {}).screwPositions || []).length > 0;
}
/** One clause (lower case) that starts with a no: { ask: the request it stands for } | { design: words for the case that is being asked for in the same sentence } | { note: what to say, nothing is changed } | null (a no to a change, or not read here). */
export function askedAway(clause, P) {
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
