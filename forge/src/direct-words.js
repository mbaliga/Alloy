// Requests that name one thing to change or to know, read without a model: a colour, a size, a material, the board's watts, a drop height, one opening, the vents, "delete the
// case", "what does it weigh". Each becomes the typed op for it, so an enclosure that is there is not designed again for a sentence that asked for something else.
// Also here: which sentences change nothing (a question, "do not ..."), and which words no rule read. Pure functions; local-prompt.js puts them together.
import { caseScrews } from '../../packages/core/src/clamshell-design.js';
import { an } from '../../packages/core/src/article.js';
import { idFor } from '../../packages/core/src/file-name.js';
import { applyOps } from '../../packages/core/src/model.js';
import { bodyNames, madeBodies } from '../../packages/core/src/bodies.js';
import { makeScope, fieldValue, isLinked } from '../../packages/core/src/expr.js';
import { caseSize, fittedLength, lowers, sizeEdit } from '../../packages/core/src/enclosure-stations.js';
import { boardPart } from '../../packages/core/src/analysis/defaults.js';
import { autoRows } from '../../packages/core/src/vent-rows.js';
import { canBeName } from './everyday-asks.js';
import { densityText, massOf } from '../../packages/core/src/weight.js';
import { findPartIn, manyParts } from './part-words.js';
import { MOVE_WORDS } from '../../packages/core/src/sides.js';
import { openingsNow } from './focus-open.js';
import { isBox, isBoxLid, boxBodies, outsideWords, boxPorts, boxSizes, boxPlates, insideSay, postsSay, partsHighSay } from './box-words.js';
import { boardSize } from './whose-words.js';
import { sizeOwner } from './size-subject.js';
import { placedIn } from './no-case.js';
import { insideSizes } from './wish-words.js';
import { sizeAsk, deeperAsk } from './size-grammar.js';
import { saidOfBoard } from './size-of-what.js';
import { connectorDepths } from '../../packages/core/src/connector-depth.js';
import { kindOfPart } from '../../packages/core/src/device.js';
import { N, LEN, TO_MM, clauseAt, MORE, LESS, sizesIn, applyChange, fitRow, limitAlone, findNamed, flat, CASE, sideOf, sideWord, frameOfProject, FACTOR } from './read-words.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { coloursIn, saidOf, noSuchPart, COLOUR_SAID } from './case-words.js';
import { COMPACT_ANY } from './compact-words.js';
import { FIRST_VENTS } from './negated-words.js';
import { ventCount, ventEdit, limitBefore, joinSizes, sizesRound } from './vent-words.js';

const spotOne = (w) => w.replace(/^bosses$/, 'boss').replace(/([^s])s$/, '$1'); // "openings": opening
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, S = (v) => String(r2(v));
const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed);
/** Why an op was refused, in words: a cross-section that is too small for a part says which part needs how much. */
export const plainErr = (e) => String(e.message || e).replace(/ — .*$/, '').replace(/^set_enclosure_stations /, '')
  .replace(/^the section at x = \S+ mm is too short for part "([^"]+)"\. It reaches y = ([\d.-]+) mm; wall and clearance start at ([\d.-]+) mm$/, (m, n, a, b) => `${nicePart(n)} needs ${S(a - b)} mm more height than that`)
  .replace(/^the section at x = \S+ mm is too narrow for part "([^"]+)"\. It needs ([\d.-]+) mm half width; the table has ([\d.-]+) mm$/, (m, n, a, b) => `${nicePart(n)} needs ${S(2 * (a - b))} mm more width than that`);
const nicePart = (n) => (/^(?:pcb|board)$/i.test(n) ? 'the board' : String(n).replace(/_/g, ' ').replace(/\s*\bassumed\b.*$/, '').trim());

// ───────── what kind of sentence it is
const POLITE = /^\s*(?:please|kindly|(?:can|could|would|will) (?:you|we)(?: please)?|i(?:'d| would) like (?:you )?to|i (?:want|need) (?:you )?to|let'?s|how about|what about|now|then|and|so|ok(?:ay)?|hey|hi|just)\b[,\s]*/;
const QUESTION = /^(?:what|what's|whats|how|why|which|who|where|when|is|are|does|do (?!not\b)|did|has|have|can|could|would|should|will|shall|may|tell me|show me (?:the|how|what)|(?:the )?print(?:ing)? time(?=\s*\??\s*$))\b/;
// "it should not be red", "I don't like the blue", "I'm not sure about 3 mm walls": a no to something a request could ask for
const DENY = /^(?:(?:i|we)\s+(?:really\s+)?(?:(?:do not|don'?t|dont|would not|wouldn'?t)\s+(?:want|like|need|care for|think|mean)|never\s+(?:want|asked|said)|hate|dislike|can(?:no|')?t stand)\b|(?:i'?m|i am|we'?re|we are)\s+not\b|(?:(?:it|this|that|they)|(?:the|my|its)\s+[\w ]+?)\s+(?:(?:should|must|may|can|could|would|will|does|do|is|are|need)\s*(?:not|n?'?t|never)|cannot|cant|wont|isnt|must never|should never)\b)/;
const WISHED = new RegExp(`${COLOUR_SAID.source}|${COMPACT_ANY.source}|\\b(?:rugged|tough|sturdy|robust|thick\\w*|thin\\w*|protective|honeycomb|hex\\w*|pattern\\w*|textur\\w*|voronoi|lattice|organic|smooth|flowing|rounded|curvy|sculpted|bullet|tapered|plain|boxy|square|roomy|spacious|airy|snap\\S*|sliding|clamshell|sleeve|screw\\w*|petg|pla|abs|asa|nylon|bigger|larger|longer|shorter|wider|narrower|taller|higher|lower|vents?)\\b|\\d\\s*mm`);
const denies = (c) => DENY.test(c) && WISHED.test(c.replace(DENY, ' ')) && !/\b(?:too|enough)\b/.test(c) && !/\b(?:at most|at least)\b/.test(c);
const NOT = /^(?:do not|don'?t|dont|never|not|no need to|without (?:changing|touching|moving)|avoid|stop|leave .*\b(?:alone|as (?:it|they|that) (?:is|are)|unchanged)|keep .*\b(?:as (?:it|they|that) (?:is|are)|unchanged|the same|untouched))\b/;
// what a case has that a sentence can ask to keep: a clause of only these words asks for no change, and it is never about the size or the word next to it
const KEEPABLE = /^(?:the|my|its|their|all|both|these|those|of|and|or|on|in|at|existing|current|present|same|original|own|top|bottom|front|back|rear|side|sides|left|right|vents?|vent|slots?|ventilation|air|holes?|rows?|screws?|bolts?|ports?|openings?|cut-?outs?|connectors?|buttons?|labels?|text|logo|feet|foot|standoffs?|posts?|ribs?|boss(?:es)?|pattern|honeycomb|texture|cells?|lid|cap|cover|base|corners?|edges?|radius|walls?|thickness|clearance|gaps?|spacing|size|sizes|dimensions?|length|width|height|depth|count|number|amount|colou?rs?|material|plastic|style|shape|look|design|layout|positions?|places?|parts?|components?|board|pcb|case|enclosure|housing|box|shell|everything|rest|else|other|others|as|is|are|it|they|was|were|that|be|now|there|alone|unchanged|untouched|usb|hdmi|sd|card|for|cooling|though|please)$/;
export const asksToKeep = (c) => keeps(String(c));
const keeps = (c) => { const m = /^(?:please )?(?:(?:keep|leave|retain|preserve|maintain|save)\s+(.+)|(.+?)\s+(?:stays?|remains?|(?:should|must|can|to)\s+(?:stay|remain|be kept)|(?:is|are) (?:fine|ok(?:ay)?|good))(?:\s+(.+))?)$/.exec(c); return !!m && `${m[1] || m[2]} ${m[3] || ''}`.trim().split(/\s+/).every((w) => KEEPABLE.test(w)) && !/^(?:it|that)$/.test((m[1] || m[2]).trim()); };
/**
 * { text: the part that asks for something, dropped: [clauses that say what not to do], question: bool }. "make it smaller but do not move the ports" keeps the
 * first half and hands back the second. `saysNo(clause)`: a clause that says no in other words ("I don't want vents", negated-words.js).
 */
export function readSentence(raw, saysNo = () => false) {
  let t = String(raw || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  for (let was = null; was !== t;) { was = t; t = t.replace(POLITE, ''); }
  const question = QUESTION.test(t), dropped = [], keep = [];
  if (question) return { text: t, dropped, question };
  const same = []; if (!/\d\s*mm[^,;]*\bsame\b/.test(t)) t = t.replace(/,?\s*\b(?:but |and )?(?:with|keeping|leaving|while keeping|having) (?:all )?((?:the|its) same [a-z][a-z ]*?|the (?:vents?|screws?|ports?|walls?|openings?|corners?|pattern|lid)(?: (?:the same|unchanged|alone|as (?:it|they) (?:is|are))))(?=\s*(?:$|[,;.]|\band\b|\bbut\b))/g, (m, x) => (x.split(' ').every((w) => KEEPABLE.test(w)) ? (same.push(`keep ${x}`), '') : m)); // "more compact with the same vents"
  for (const c of t.split(/\s*[;!]\s*|\.\s+|,?\s*\bbut\b\s*|,\s*(?=(?:(?:i|we) (?:do not|don'?t|dont)|do not|don'?t|dont|never|not|leave|keep|retain|preserve)\b|(?:the |its |all )?\w+(?: \w+)? (?:stays?|remains?|(?:should|must|can) (?:stay|remain))\b)|\s+(?:and|then)\s+(?=(?:(?:i|we) (?:do not|don'?t|dont)|do not|don'?t|dont|never|leave|keep|retain|preserve)\b)/)) {
    if (!c) continue; const bare = c.replace(POLITE, '');
    (NOT.test(bare) || denies(bare) || keeps(bare.replace(/[.,?!\s]+$/, '')) || saysNo(bare) ? dropped : keep).push(c.replace(/[.,?!\s]+$/, ''));
  }
  return { text: keep.join(', ').replace(/[.,?!\s]+$/, ''), dropped: [...dropped, ...same], question };
}

// ───────── the case bodies a request is about
const OPENS_FOR = [[/\b(?:switch(?:es)?|buttons?|keys?)\b/, 'switch'], [/\b(?:leds?|lights?|lamps?|indicators?)\b/, 'led'], [/\b(?:pogos?|contacts?)\b/, 'pin']]; // words for an opening by what is behind it
// "no hole for the led" and "the pin header needs no opening" (a sentence that asks for one reads the same up to the "no")
const NO_HOLE_FOR = /\b(?:i (?:want|need) )?no (?:openings?|holes?|cut-?outs?) (?:for|at|over|by|around) (?:the |my )?((?:(?!and\b)[\w-]+\s?){1,5}?)(?=\s*(?:[,;]|$|\band\b))/;
const NEEDS_NO_HOLE = /(?:\bthe |\bmy )?\b((?:(?!(?:and|the|my|so|but)\b)[\w-]+ ?){1,5}?) (?:needs?|should have|must have|gets?|has|wants?|does ?n.?t need|does not need|should ?n.?t have|should not have) (?:no|an?|any) (?:openings?|holes?|cut-?outs?)\b/;
const LID = /\b(?:lid|cap|cover|top half)\b/;
export function caseBodies(P) {
  const e = encOf(P); if (!e) return boxBodies(P);
  const made = madeBodies(P); return [e.body || 'Shell', e.capBody || 'Cap'].filter((n, i, a) => made.has(n) && a.indexOf(n) === i);
}
/** The button caps and light pipes that were made: prints of their own, which take a colour like the case. */
const MADE_CAPS = 'button caps?|buttons?|light[ -]?pipes?', capsOf = (P) => P.features.filter((f) => /^(?:button_cap|light_pipe)$/.test(f.type) && !f.suppressed).map((f) => f.body);
const SLIDES = /\bslid(?:e|ing)[- ](?:lid|top|cover)\b|\b(?:lid|top|cover) (?:(?:that|which|to|should|can) )?slides?\b/;
/** The bodies the words mean: one named in full, the lid, the case, else every body when there is only one. */
function targets(t, P) {
  const names = [...bodyNames(P)].filter((n) => madeBodies(P).has(n)), named = names.filter((n) => new RegExp(`(^|[^a-z0-9])${n.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]+')}([^a-z0-9]|$)`).test(t)), cb = caseBodies(P);
  if (LID.test(t) && cb.length > 1 && !named.length) return [cb[1]];
  if (named.length && !(cb.length && named.every((n) => n === cb[0]) && /\b(?:enclosure|case|housing|box)\b/.test(t))) return named;
  return cb.length ? cb : names.length === 1 ? names : [];
}

// ───────── materials
const MATERIALS = [[/\bpetg\b/, 'petg', 'PETG'], [/\bpla\b/, 'pla', 'PLA'], [/\basa\b/, 'asa', 'ASA'], [/\babs\b/, 'abs', 'ABS'], [/\b(?:nylon|pa ?12)\b/, 'pa12', 'PA12'], [/\b(?:polycarbonate|pc)\b/, 'pc', 'PC'], [/\balumini?um\b/, 'al6061', 'aluminium 6061'], [/\bstainless(?: steel)?\b/, 'stainless-304', 'stainless steel 304']];
/** What a material is called in a sentence: "petg" -> "PETG". */
export const materialName = (id) => (MATERIALS.find((m) => m[1] === id) || [])[2] || String(id);

// how a material is said of a body: "the lid in PLA", "a case made out of PETG"
const OUT_OF = '(?:is|are|be|to be|in|to|as|should be|must be|a|an|all|completely|made|printed|out of|of|from|with|using)';

// ───────── sizes: x = length, z = width, y = height of the enclosure frame
export { caseSize };
/** The body a name in a request means: its own name, or "the lid", "the case". */
export function bodyCalled(P, name) {
  const n = String(name || '').toLowerCase().trim(), cb = caseBodies(P);
  return [...madeBodies(P)].find((b) => b.toLowerCase() === n) || (cb.length > 1 && /^(lid|cap|cover)$/.test(n) ? cb[1] : cb.length && new RegExp(`^(?:${CASE}|base)$`).test(n) ? cb[0] : null);
}
const VENTS_ARE = 'Vents are straight slots with round ends. Words change how many there are, how wide and how long: "8 vents", "wider vents", "vents 20 mm long". For a round hole, tap the face and say "add a hole here".';
const VENT_SHAPE = '(?:round(?:ed)?|circular|circles?|square|rectang\\w*|hex\\w*|honeycomb|oval|elliptic\\w*|triang\\w*|star\\w*|diagonal\\w*|angled|slanted|sloped|tilted|vertical\\w*|horizontal\\w*|crosswise|lengthwise|curved|wavy|louv\\w+|mesh|grilles?)';
const BACK = /\b(?:add|put|give|restore|bring back|put back)\b|\bback\b/;
const VENT_NOUN = '(?:vent slots?|vents?|ventilation|air (?:holes?|slots?)|slots)', SHAPED_VENTS = new RegExp(`\\b${VENT_SHAPE}\\s+(?:and\\s+\\w+\\s+)?${VENT_NOUN}\\b|\\b${VENT_NOUN}\\s+(?:(?:to be|should be|must be|are|be|look|more|all|into|as|a|the|like|shaped|in)\\s+)*${VENT_SHAPE}\\b(?!\\s+(?:the|my|hdmi|usb))`);
/** The screws of the case, in words: how many, which size and how long. */
function screwsOf(P, e, ask) {
  if (!e) { const box = isBox(P) && P.params.find((p) => p.name === 'screwD'); if (box && !P.features.some((f) => f.type === 'standoff' && !f.suppressed)) return `There are no screws in this box.${isBoxLid(P) ? ' The lid is held by its lip.' : ''}`; if (!box) return 'There is no case yet, so there are no screws. A case is made with M2 screws unless you say "M2.5 screws" or "M3 screws".'; const d = makeScope(P.params).ev('screwD'); return d > 0 ? `The four posts have ${S(d)} mm holes for the screws that hold the board. The lid is held by its lip.` : 'The posts have no screw holes. The lid is held by its lip.'; }
  const l = caseScrews(P); if (!l.length) return 'This case has no screws of its own. Say "with screws" for a case that is screwed shut.';
  return `The case is held by ${l.map((s) => `${s.count} ${s.size} ${s.count === 1 ? 'screw' : 'screws'}${s.long ? `, ${S(s.long)} mm long` : ''}`).join(' and ')}.${ask && !l.some((s) => s.long) ? ' How long they have to be is not worked out for this kind of case.' : ''} For another size, say "M2.5 screws" or "M3 screws".`;
}
/** "how big is the hdmi opening", "how long is the board", "how wide are the vents": the size of the thing that is named, or '' when no such thing is. */
function sizeOfNamed(t, P) {
  if (!/\b(?:how (?:big|large|small|wide|long|tall|high|deep|many)|size|dimensions?|width|height|length)\b/.test(t)) return '';
  const rows = autoRows(P).map((x) => x.f), many = /\bhow many\b/.test(t); if (/\b(?:vents?|vent slots?|air holes?)\b/.test(t) && rows.length) return rows.map((f) => `"${f.name}": ${S(fieldValue(P, f.patN, 1))} slots, each ${S(fieldValue(P, f.length))} mm long and ${S(fieldValue(P, f.width))} mm wide`).join('. ') + '.';
  if (many) return '';
  const comps = ((P.pcb || {}).components || []), asked = t.replace(/\b(?:what(?:'s| is| are)?|how|is|are|the|my|big|large|small|wide|long|tall|high|deep|size|dimensions?|width|height|length|of|for|tell me|does|do|need|be|right now|now|currently|in mm|openings?|cut-?outs?|holes?|slots?|ports?)\b|[?.!]/g, ' ').replace(/\s+/g, ' ').trim(); if (!asked || new RegExp(`^${CASE}$`).test(asked)) return '';
  if (/^(?:circuit )?(?:board|pcb)$/.test(asked)) { const b = boardSize(P); return b ? `The board is ${S(b.length)} mm long and ${S(b.width)} mm wide.` : ''; }
  const hole = /\b(?:openings?|cut-?outs?|holes?|slots?|ports?)\b/.test(t), cuts = isBox(P) ? boxPorts(P) : [];
  if (isBox(P)) { const g = findNamed(cuts, asked); return g.one ? `The opening for ${g.one.name} is ${S(g.one.w)} mm wide and ${S(g.one.h)} mm high.` : hole ? `There is no opening called "${asked}" here${cuts.length ? `: there is ${cuts.map((c) => c.name).join(', ')}` : ''}.` : ''; }
  if (!encOf(P)) return hole ? 'There is no case yet, so there is no opening to measure.' : '';
  const f = findNamed(comps.filter((c) => c.role !== 'board'), asked); if (hole && f.none) return `There is no opening called "${asked}" here: there is ${comps.filter((c) => c.opening).map((c) => plainPartName(c.name)).join(', ') || 'none'}.`; if (f.many) return `"${asked}" fits ${f.many.slice(0, 5).map((c) => plainPartName(c.name)).join(', ')}. Name one of them.`; if (!f.one || !f.one.box) return '';
  const c = f.one, cut = ((P.pcb || {}).cutouts || []).find((x) => x.name === `port: ${c.name}`), size = (b) => { const side = c.opening && c.opening[1] === 'x'; return [side ? b[5] - b[4] : b[1] - b[0], b[3] - b[2]]; };
  if (/\b(?:openings?|cut-?outs?|holes?|slots?|ports?)\b/.test(t)) { if (!cut || !c.opening) return `${c.name} has no opening in the case.`; const [w, h] = size(cut.box); return `The opening for ${c.name} is ${S(w)} mm wide and ${S(h)} mm high.`; }
  const b = c.box; return `${c.name} is ${S(b[1] - b[0])} × ${S(b[5] - b[4])} mm on the board and ${S(b[3] - b[2])} mm high.`;
}
/** The one box a body is made of, when it is that simple: its size can be set directly. */
export function plainBox(P, t) {
  const [b, ...more] = targets(t, P); if (!b || more.length) return null;
  const add = P.features.filter((f) => f.body === b && f.op === 'add' && !f.suppressed), change = P.features.some((f) => f.body === b && ['transform', 'split', 'pattern_body', 'mirror_body', 'align', 'offset_body'].includes(f.type));
  return !change && add.length === 1 && /^(box|shell_box)$/.test(add[0].type) ? add[0] : null;
}

// what draws the board's own watts, and the words round a power that name nothing
const BOARDISH = /^(?:how|what|why|when|if|does|will)\b|^(?:|it|this|that|he|she|they|we|you|i|(?:whole |entire |full |main )?(?:board|pcb|circuit|electronics|device|thing|product|unit|system|design|assembly|power|heat|consumption|total|everything|all|enclosure|case|pi|box))$/;
const ROUND_POWER = /^(?:the|a|an|my|our|its|it|is|are|be|at|of|to|for|in|on|from|by|with|and|or|then|than|set|make|use|put|give|gives?|add|have|has|assume|say|about|around|roughly|up|most|least|max|maximum|total|average|peak|constant|continuous|full|only|just|now|instead|please|if|when|while|heat|power|load|loss|losses|dissipation|dissipat\w*|consum\w*|draws?|drawing|uses?|using|burns?|increase|decrease|reduce|raise|lower|change|board|pcb|circuit|electronics|device|thing|system|whole|entire|design|assembly|case|enclosure|housing|box|shell|run|runs|running|check|test|analy\w+|simulat\w*|thermal|airflow|temperature|hot|cool|cold|continuously|each|every|per|always|on|off|that|this|there|here|will|would|can|could|should|must|does|do|makes?|put\w*|out|it's|i|we|me|you|\d[\d.]*|min\w*|sec\w*|hours?|day|mm|c|degrees?|ambient|air|room|outside|again)$/;
/**
 * What a power is said of: { who } a name to look up, { odd } a thing that is on no board here ("a 5 W charger"), or {} for the board or the whole device. `again`: not the first power of the sentence.
 */
export function heatOf(t, pw, P) {
  const before = t.slice(0, pw.index), after = t.slice(pw.index + pw[0].length), m = /(?:^|[,;]|\band\b)\s*(?:the |my |our )?([a-z][\w -]*?)\s+(?:draws?|uses?|consumes?|dissipates?|burns?|gives? off|puts? out|makes?|runs? at|is)\s+(?:about |around |up to |at most |some )?$/.exec(before) || /^\s*(?:of (?:heat|power)\s+)?(?:in|on|for|from|into|to)\s+(?:the |my |our )?([a-z][\w -]*?)\s*(?:$|[,;]|\band\b)/.exec(after);
  if (m) { const who = m[1].trim(); return BOARDISH.test(who) ? {} : { who }; }
  // no verb: the words beside the number, "SoC 2 W", "soc: 2 W", "2 W soc", "hdmi 0.5 W"
  const words = (x) => x.replace(/[^\w.+-]+/g, ' ').trim().split(/\s+/).filter(Boolean), left = words(before.split(/[,;]|\band\b|\bwith\b/).pop()), right = words(after.split(/[,;]|\b(?:and|with|then|when|while|for|in|at|but|or)\b/)[0]);
  const near = [left.filter((w) => !ROUND_POWER.test(w)), right.filter((w) => !ROUND_POWER.test(w))];
  for (const l of near) for (let k = 0; k < l.length; k++) for (const q of [l.slice(k), l.slice(0, l.length - k)]) { const f = findPartIn(P, q.join(' ')); if (!f.none && !(f.many && /^\d/.test(q[0]))) return { who: q.join(' ') }; }
  const next = right[0] && !ROUND_POWER.test(right[0]) ? right[0] : '', last = left.length && !ROUND_POWER.test(left[left.length - 1]) && !new RegExp(`^${CASE}$`).test(left[left.length - 1]) && !COMPACT_ANY.test(left[left.length - 1]) ? left[left.length - 1] : '';
  return next || last ? { odd: next || last } : {};
}
/**
 * planDirect(text, project, { bodies, focus, question, fresh }) -> { ops, said: [..], notes: [..], run, rest } | { doubt: a size that is not clear (sizeAsk) } | null. `rest` is the text without what was read here (the design and analysis
 * rules get it). bodies: the built bodies [{ name, volume, bbox }] for the questions; focus(text, focus): local-focus.js planFocus, for one opening and the vents. fresh: the case is made by this very sentence. sizes: readSizes of the whole sentence this is a piece of.
 */
export function planDirect(text, P, { bodies = [], focus = null, question = false, fresh = false, sizes = null } = {}) {
  let t = ` ${text} `; const ops = [], said = [], notes = [], e = encOf(P); let run = null, hit = false, failed = false;
  const cut = (m) => { hit = true; t = t.replace(m, ' '); }, no = (why, all = false) => { hit = true; failed = true; if (!notes.includes(why)) notes.push(why); if (all) { const i = all === true ? -1 : t.indexOf(all), [a, b] = i < 0 ? [0, t.length] : clauseAt(t, i, i + all.length); t = `${t.slice(0, a)} ${t.slice(b)}`; } }; // all: everything left is about the same thing, or the piece of the sentence that holds these words is
  const inCase = caseBodies(P), shell = inCase[0];

  if (question) {
    const tg = targets(t, P), bs = bodies.filter((b) => !b.ghost && (!tg.length || tg.includes(b.name)));
    if (/^\s*(?:what|which)\b[^,;]*\b(?:filament|plastic|material)s?\b[^,;]*\b(?:should|use|best|good|better|recommend\w*|right|need|suits?|print)\b|^\s*(?:what|which)\s+(?:is the |are the )?(?:best|right|good)\b[^,;]*\b(?:filament|plastic|material)s?\b/.test(t)) return { answer: 'PLA is the easiest to print and right for a case that stays cool and indoors. PETG takes more heat and bends before it breaks, and suits snaps. ASA stands the sun. Say "make it PETG" and the weight, heat and strength are worked out for it.' };
    // how long a print takes, how much filament or money: Forge does not slice, so it says who knows and what it does know
    if (/\bprint(?:ing|ed|er|s)?\b/.test(t) && /\b(?:how long|how quickly|how fast|how many (?:hours?|minutes?|days?)|time|hours?|minutes?|finish\w*|take|duration|cost|price)\b/.test(t) || /\bfilament\b|\b(?:how much|cost|price)\b.*\b(?:plastic|material|cost)\b/.test(t)) {
      const g = bs.reduce((a, b) => a + massOf(P, b.name, b.volume), 0), cm = bs.reduce((a, b) => a + (b.volume || 0), 0) / 1000, know = bs.length ? `The ${bs.length > 1 ? 'bodies hold' : 'body holds'} ${r1(cm)} cm³ of plastic, about ${g < 10 ? r1(g) : Math.round(g)} g printed solid (${densityText(P, bs.map((b) => b.name))}).` : 'Nothing is built yet, so there is no volume to give either.';
      return { answer: `${/\bfilament\b|\b(?:cost|price|plastic|material)\b/.test(t) && !/\b(?:how long|time|hours?|minutes?)\b/.test(t) ? 'What a print really uses' : 'The print time'} comes from your slicer, for your printer, layers and infill. ${know}` };
    }
    if (/\b(?:weigh\w*|weight|heavy|mass|grams?)\b/.test(t)) {
      const asked = MATERIALS.find(([re]) => re.test(t)); if (asked) P = { ...P, bodies: { ...P.bodies, ...Object.fromEntries(bs.map((b) => [b.name, { ...(P.bodies || {})[b.name], material: asked[1] }])) } }; // "how heavy is it in aluminium"
      if (!bs.length) return { answer: 'Nothing is built yet, so there is no weight to give.' };
      const g = bs.reduce((a, b) => a + massOf(P, b.name, b.volume), 0);
      return { answer: `${bs.map((b) => b.name).join(' and ')}: about ${g < 10 ? r1(g) : Math.round(g)} g printed solid (${densityText(P, bs.map((b) => b.name))}).` };
    }
    if (e && SHAPED_VENTS.test(t)) return { answer: VENTS_ARE };
    const high = /\bhow (?:high|tall) (?:can|may|could|are|do|must) (?:the |my )?(?:parts|components)\b|\b(?:room|space) (?:over|above) the (?:board|pcb|parts)\b/.test(t); if (high && isBox(P)) return { answer: partsHighSay(P) }; if (high && e) return { answer: 'The case is made round the parts, as high as they are on this board. For more room over them, say "add 2 mm space above the board".' };
    if (e && /\bdeep\b/.test(t)) { const all = connectorDepths(P), f = findNamed(all.map((x) => ({ name: x.name, what: (((P.pcb || {}).components || []).find((c) => c.name === x.name) || {}).what, x })), t.replace(/\b(?:why|how|is|are|the|my|so|too|very|deep|does|do|sit|sits|inside|in|it|case|that|this|what|makes?)\b|[?.!]/g, ' ').trim()), x = f.one && f.one.x; if (x) return { answer: x.depth <= 0.05 ? `${plainPartName(x.name)} reaches the outside of the case.` : `${plainPartName(x.name)} sits ${S(x.depth)} mm behind the outside of the case${Number.isFinite(x.limit) ? `, and up to ${S(x.limit)} mm is fine: ${x.why}` : ''}. The corners, the walls and the parts beside it hold the wall out there. To bring it closer, say "smaller" or "thinner walls".` }; }
    if (isBox(P) && /\b(?:posts?|standoffs?|pillars?)\b/.test(t) && /\b(?:where|how far|place|placed|positions?)\b/.test(t)) return { answer: postsSay(P) };
    if (/\b(?:screws?|bolts?|fasteners?)\b/.test(t) && !/\b(?:add|remove|use)\b/.test(t.replace(/\b(?:does|do|should) (?:it|i|we|the case) use\b/, ' '))) return { answer: screwsOf(P, e, /\b(?:long|length)\b/.test(t)) };
    if (/\b(?:what|which) (?:board|pcb|circuit)\b/.test(t)) { const a = Object.values(P.assets || {}).filter((x) => x && x.kind === 'assembly').map((x) => x.name); return { answer: a.length ? `The board is ${a.join(' and ')}.` : 'There is no board in this design.' }; }
    const about = sizeOfNamed(t, P); if (about) return { answer: about };
    if (isBox(P) && /\b(?:thick|thickness)\b/.test(t)) { const b = boxPlates(P), one = (k, n) => `The ${k} ${k === 'walls' ? 'are' : 'is'} ${S(n)} mm thick.`, lid = /\b(?:lid|cap|cover)\b/.test(t), floor = /\b(?:floor|base|bottom)\b/.test(t), walls = /\bwalls?\b/.test(t); if (walls || lid || floor || /\b(?:it|this|box|case|plastic)\b/.test(t)) { const all = !(walls || lid || floor); return { answer: [(walls || all) && one('walls', b.wall), (floor || all) && one('floor', b.floor), (lid || all) && (b.lid ? one('lid', b.lid) : lid && 'This box has no lid.')].filter(Boolean).join(' ') }; } }
    if (/^\s*(?:which|what) (?:parts?|components?)\b.*\b(?:close|closest|near|nearest)\b/.test(t)) return { answer: 'How near each part is to the wall is in the Check panel, one row a part.' };
    if (/\bwalls?\b/.test(t) && e) return { answer: `The walls are ${S(fieldValue(P, e.wall, 1.6))} mm thick, with ${S(fieldValue(P, e.clearance, 0.3))} mm around the parts.` };
    if (/\b(?:big|large|small|size|dimensions?|long|length|wide|width|tall|high|height|deep)\b/.test(t)) {
      if (isBox(P) && !/\b(?:base|lid|cap|cover)\b/.test(t)) { const inside = /\b(?:inside|inner|internal|interior|room|space)\b/.test(t), o = boxSizes(P); return { answer: inside ? insideSay(P) : `The box is ${S(o.length)} × ${S(o.width)} × ${S(o.height)} mm ${outsideWords(P)}.` }; }
      if (/\b(?:inside|inner|internal|interior)\b/.test(t) && !isBox(P)) return { answer: e ? `The room inside follows the parts: ${S(fieldValue(P, e.clearance, 0.3))} mm round each of them. The walls are ${S(fieldValue(P, e.wall, 1.6))} mm thick.` : 'The inside is not measured for this body. Use Measure, or Section to look inside.' };
      if (bs.length) { const lo = [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.bbox.min[k]))), d = [0, 1, 2].map((k) => r1(Math.max(...bs.map((b) => b.bbox.max[k])) - lo[k])); return { answer: `${bs.map((b) => b.name).join(' and ')}: ${e ? `${d[0]} mm long, ${d[2]} mm wide, ${d[1]} mm high` : `${d[0]} × ${d[1]} × ${d[2]} mm`}.` }; }
      const c = e && caseSize(P); if (c) return { answer: `The case is ${r1(c.length)} mm long, ${r1(c.width)} mm wide, ${r1(c.height)} mm high.` };
    }
    if (/\bcolou?r\b/.test(t) && tg.length) return { answer: tg.map((n) => `${n}: ${((P.bodies || {})[n] || {}).color || 'the default colour'}`).join(', ') + '.' };
  }

  // a drop first: its height is no height of the case
  t = t.replace(/\bdrop (the |its )?(?=(?:height|width|length|walls?|wall thickness|clearance|size)\b[^,;]*\b(?:by|to)\b)/, 'reduce $1');
  const drop = new RegExp(`\\b(?:drop\\w*|fall\\w*|fell)\\b[^.;]*?${N}\\s*${LEN}(?![a-z])(?:\\s*(?:high|height|tall|up|above[\\w ]*))?|(?:height of\\s+)?${N}\\s*${LEN}\\s*(?:high\\s+)?(?:drops?|falls?)\\b(?: (?:test|height))?`).exec(t);
  if (drop) {
    const m = TO_MM(drop[1] || drop[3], drop[2] || drop[4]) / 1000, on = /\b(?:(?:lands?|landing|falls?)\s+)?(?:on|onto)\s+(?:its|the)\s+(top|bottom|underside|front|back|rear|left|right)(?:\s+(?:side|face|end))?\b|\b(top|bottom|front|back|rear|left|right)\s+(?:side\s+|face\s+)?(?:first|down)\b/.exec(t), side = on ? on[1] || on[2] : null, odd = !on && /\b(?:on|onto)\s+(?:its|the|a|an|one)\s+(corner|edge|side)\b/.exec(t); cut(drop[0]); // the side first: "drop onto the top from 1 m" has it between the drop and its height
    t = t.replace(/\b(?:test|make|set|run)\s*(?:an?|the)?\s*$/, ' ');
    if (!(m >= 0.01 && m <= 100)) no(`A drop can be from 0.01 to 100 m, not ${m}.`);
    else {
      if (on) cut(on[0]); else if (odd) { cut(odd[0]); notes.push(odd[1] === 'side' ? 'Say which side it lands on: left, right, front, back, top or bottom.' : `Not used: "${odd[1]}". A drop is worked out flat, with the push spread over one whole side.`); }
      const ID = 'xyz.mdhv.structural', { assumed_preset, ...cur } = ((P.ext || {})[ID] || {}).settings || {}; void assumed_preset; const lands = side || sideWord(cur.preset_dir || (e ? '-y' : '-z'), frameOfProject(P)); ops.push({ op: 'ext_set', id: ID, key: 'settings', value: { ...cur, preset: 'drop', drop_m: +m.toFixed(3), ...(side ? { preset_dir: sideOf(side, frameOfProject(P)) } : cur.preset_dir ? {} : { preset_dir: e ? '-y' : '-z' }) } }); said.push(`a drop from ${+m.toFixed(3)} m onto its ${lands}${/left|right/.test(lands) ? ' side' : ''}`); run = 'structural'; }
  }

  if (!question) {
    // colour: each one goes to the noun it is said of, and only bodies take one
    t = t.replace(/,?\s*\b(?:instead of|rather than|not)\s+(?:the\s+)?([a-z]+)(?=\s*(?:$|[,.;]))/g, (all, w, at) => coloursIn(w, 'x').length && coloursIn(t.slice(0, at), 'x').length ? ' ' : all); // "blue rather than red"
    const names = [...madeBodies(P)].map((n) => n.toLowerCase().replace(/[^a-z0-9 ]/g, '\\$&')), cols = coloursIn(t, [...names, ...(capsOf(P).length ? [MADE_CAPS] : []), CASE, 'lid', 'cap', 'cover', 'body', 'walls?', 'base', 'bottom half', 'top half', 'halves'].join('|')), paint = [], refused = [];
    // the materials are read here too, before a colour takes the word for its body away ("a red PETG shell and a black PLA cap")
    t = t.replace(new RegExp(`,?\\s*\\b(?:not|instead of|rather than)\\s+(?:${MATERIALS.map(([re]) => re.source).join('|')})`, 'g'), ' '); // "PETG, not PLA"
    const mats = saidOf(t, [...names, CASE, 'lid', 'cap', 'cover', 'base', 'bottom half', 'top half', 'rest', 'others?'].join('|'), MATERIALS.map(([re]) => re.source).join('|'), OUT_OF).map((x) => ({ ...x, mat: MATERIALS.find(([re]) => re.test(x.m[0])) }));
    const wanted = cols.filter((c) => !/\b(?:not|never|no|without|\w+n't|dont|wont|cant|shouldnt|wouldnt|cannot|(?:anything|everything) but|except|rather than|instead of)\s+(?:(?:paint|colou?r|make|have|be|it|this|in|a|any|the|so)\s+)*$/.test(t.slice(0, c.index).split(/[,;]/).pop())); // "make it not red", "anything but red"
    for (const c of cols) if (!wanted.includes(c)) { t = t.replace(c.word, ' '); if (!wanted.length) no(`Nothing was made ${c.word}, as you asked. For another colour, say it like "make it black".`); }
    for (const c of wanted) {
      if (MATERIALS.some(([re]) => new RegExp(`^(?:${re.source})$`).test(c.noun))) c.noun = ''; // "blue petg": the plastic is no thing of its own
      if (/^(?:leds?|light|wires?|cables?)$/.test(c.noun)) continue;
      const own = madeBodies(P).size ? [...madeBodies(P)].find((n) => n.toLowerCase() === c.noun) : null, wide = !c.noun || /^(?:body|walls?|halves)$/.test(c.noun);
      const to = own ? [own] : new RegExp(`^(?:${MADE_CAPS})$`).test(c.noun) ? capsOf(P).filter((n) => /pipe/.test(c.noun) === /^Light pipe/.test(n)) : wide ? (inCase.length ? inCase : targets('', P)) : /^(?:lid|cap|cover|top half)$/.test(c.noun) ? (inCase.length > 1 ? [inCase[1]] : targets('lid', P)) : /^(?:base|bottom half)$/.test(c.noun) ? inCase.slice(0, 1) : new RegExp(`^${CASE}$`).test(c.noun) ? (inCase.length ? inCase : targets('', P)) : null;
      if (!to) { refused.push(c); continue; }
      if (!to.length) { no(madeBodies(P).size ? `Which body should be ${c.word}? Name one of ${[...madeBodies(P)].slice(0, 5).join(', ')}.` : `There is no body to make ${c.word} yet.`); t = t.replace(c.word, ' '); continue; }
      paint.push({ c, to, wide: to.length > 1 });
    }
    for (const c of refused) { no(`Only the case and its lid take a colour, so nothing was made ${c.word} for "${c.noun.replace(new RegExp(`\\s*(?:${MORE.source}|${LESS.source})`, 'g'), '')}".`); t = t.replace(new RegExp(`(?:\\bin\\s+)?${c.word}`), ' ').replace(/\b(?:paint(?:ed)?|colou?r(?:ed)?|dye)\b/, ' '); if (!MORE.test(c.noun) && !LESS.test(c.noun)) t = t.replace(c.noun, ' '); } // "make the hdmi opening bigger in black": bigger it still gets
    if (paint.length) { // the words for one body win over the words for all of them
      const single = new Set(paint.filter((p) => !p.wide).flatMap((p) => p.to)), done = new Set();
      for (const p of paint) { const tg = p.to.filter((b) => (!p.wide || !single.has(b)) && !done.has(b)); cut(new RegExp(`(?:\\bin\\s+)?${p.c.word}`)); if (new RegExp(`^(?:${MADE_CAPS})$`).test(p.c.noun)) t = t.replace(new RegExp(`\\b(?:${MADE_CAPS})\\b`), ' '); if (!tg.length) continue; for (const b of tg) { done.add(b); ops.push({ op: 'set_body_color', body: b, color: p.c.hex }); } said.push(`${tg.join(' and ')} ${p.c.word}`); }
      t = t.replace(/\b(?:colou?r(?:ed)?|paint(?:ed)?|dye|matte?|glossy)\b/g, ' '); if (!SLIDES.test(t)) { t = t.replace(LID, ' '); if (!P.features.length) t = t.replace(LID, ' '); } // "a black case with a sliding lid": how it closes is read after the colour
    }

    // material
    if (mats.length > 1) { // "a case for my pc in PETG", "a PETG case with nylon screws": a word that is no plastic here, and a plastic said of something that is no body
      const say = mats.filter((x) => x.m[0] !== 'pc'), use = say.length ? say : mats, body = new RegExp(`^(?:${[...names, CASE, 'lid', 'cap', 'cover', 'base', 'bottom half', 'top half', 'rest', 'others?'].join('|')})$`), odd = use.filter((x) => x.noun && !body.test(x.noun));
      if (odd.length < use.length) { for (const x of odd) { t = t.replace(x.m[0], ' ').replace(x.noun, ' '); no(`Only the case and its lid take a material, so nothing was set for "${x.noun}".`); } mats.splice(0, mats.length, ...use.filter((x) => !odd.includes(x))); }
    }
    const one = mats.length < 2, put = (tg, mat) => { for (const b of tg) ops.push({ op: 'set_body_material', body: b, material: mat[1] }); said.push(`${tg.join(' and ')} in ${mat[2]}`); };
    if (mats.length) {
      const all = [...madeBodies(P)], own = (n) => (all.find((b) => b.toLowerCase() === n) ? [all.find((b) => b.toLowerCase() === n)] : /^(?:lid|cap|cover|top half)$/.test(n) ? targets('lid', P) : /^(?:rest|others?)$/.test(n) ? ['*'] : n && new RegExp(`^(?:${CASE}|base|bottom half)$`).test(n) ? inCase.slice(0, 1) : null);
      const pairs = one ? [{ tg: targets(t, P), mat: mats[0].mat }] : mats.map((x) => ({ tg: own(x.noun), mat: x.mat })), named = new Set(pairs.flatMap((x) => x.tg || []));
      for (const x of pairs) if (x.tg && x.tg[0] === '*') x.tg = (inCase.length ? inCase : all).filter((b) => !named.has(b));
      const got = pairs.map((x) => (x.tg || []).join()); // two materials: each has to be said of a body of its own
      if (one && !pairs[0].tg.length) { t = t.replace(mats[0].m[0], ' '); no(all.length ? `Which body should be ${pairs[0].mat[2]}? Name one of ${all.slice(0, 5).join(', ')}.` : `There is no body to make of ${pairs[0].mat[2]} yet.`); }
      else if (!one && (got.some((g) => !g) || pairs.some((x, i) => x.tg.some((b) => pairs.some((y, k) => k !== i && y.mat !== x.mat && (y.tg || []).includes(b)))))) { for (const x of mats) t = t.replace(x.m[0], ' '); const other = pairs.find((x) => x.mat !== pairs[0].mat) || pairs[0]; no(all.length ? `Which body is ${pairs.map((x) => x.mat[2]).filter((v, i, a) => a.indexOf(v) === i).join(' and which is ')}? Say it like "${(inCase[0] || all[0]).toLowerCase()} in ${pairs[0].mat[2]}${inCase[1] ? `, ${inCase[1].toLowerCase()} in ${other.mat[2]}` : ''}". No material was changed.` : 'There is no body to give a material yet.'); }
      else { for (const x of mats) cut(new RegExp(`(?:\\b(?:in|of|from)\\s+)?${x.m[0]}`)); t = t.replace(/\b(?:material|plastic|print(?:ed)?|out of|made (?:of|from))\b/g, ' '); if (!one) t = t.replace(LID, ' ').replace(/\b(?:the )?(?:rest|others?)\b/, ' '); for (const x of pairs) put(x.tg, x.mat); }
    }

    // one opening: "make the usb port bigger"
    const KINDS = '(?:ports?|openings?|connectors?|sockets?|jacks?|cut-?outs?)', OPEN = new RegExp(`\\b(?:${KINDS}|usb(?:[- ]?c)?|hdmi|ethernet)\\b`), CHANGE = /\b(?:bigger|larger|wider|taller|smaller|narrower|tighter|close[ds]?|cover|seal|fill|enlarge|widen|shrink|reopen|restore|increase|decrease|reduce)\b/;
    const inWall = ((P.pcb || {}).components || []).filter((c) => c.opening);
    // the opening of a part, by its name or else by what the part is: "the button" is SW_Push, "the light" is D3
    const openingNamed = (phrase) => {
      const can = ((P.pcb || {}).components || []).filter((c) => c.opening || ((P.pcb.portOverrides || {})[c.name] || {}).remove), f = findNamed(can, phrase); if (!f.none || !phrase) return f;
      const kind = (OPENS_FOR.find(([re]) => re.test(phrase)) || [])[1], m = kind ? can.filter((c) => { const p = c.part != null && ((P.assets || {})[c.source] || { parts: [] }).parts[c.part]; return p && kindOfPart(p) === kind; }) : [];
      return m.length === 1 ? { one: m[0], how: 'kind' } : m.length ? { many: m } : f;
    };
    if (e && inWall.length) { // "open all openings"; "the pin header needs no opening", "no hole for the led": close it
      t = t.replace(/^(\s*)(?:re-?open|open|unblock|uncover|restore|bring back)\s+((?:(?:all|every|each|the)\s+)*(?:of\s+)?(?:the\s+|its\s+)?)(openings?|ports?|connectors?|cut-?outs?)(?:\s+(?:again|up|back))?\s*$/, (m, lead, which, noun) => `${lead}restore ${/\b(?:all|every|each)\b/.test(which) || /s$/.test(noun) ? 'all openings' : 'the opening'} `).replace(/^(\s*restore\b.*?)\s+(?:again|up|back)\s*$/, '$1');
      if (/^\s*(?:re-?open|open|unblock|uncover|restore|bring back)\s+(?:it|this|that|one|the (?:case|box|enclosure))(?:\s+(?:again|up|back))?\s*$/.test(t)) { // no opening named: the one that is closed, or a question; never more room round the parts
        const closed = inWall.concat(((P.pcb || {}).components || []).filter((c) => !inWall.includes(c))).filter((c) => ((P.pcb.portOverrides || {})[c.name] || {}).remove);
        if (closed.length === 1) t = ` restore the ${flat(closed[0].name)} opening `; else { no(closed.length ? `Which opening? ${closed.map((c) => plainPartName(c.name)).join(' and ')} are closed.` : 'No opening is closed, so there is none to open.', true); t = ''; }
      }
      const shut = (all, who) => (openingNamed(who.trim()).none ? all : ` close the ${who.trim()} opening `);
      t = t.replace(NO_HOLE_FOR, shut).replace(NEEDS_NO_HOLE, (all, who) => (/ no \S+$|n.?t (?:need|have) |\bnot (?:need|have) /.test(all) ? shut(all, who) : all));
    }
    const opening = () => {
      const plainly = t.replace(/\b(?:without|no)\b[^,;]*/g, ' '); // "smaller without the hdmi connector" is no request about its opening
      const sized = new RegExp(`\\b(?:the |my )?(.*?)\\b${KINDS}\\s+(?:to |to be |of |at most |at least )*${N}\\s*(?:mm\\b|(?:x|by|×)\\s*\\d)`).exec(t);
      const shifts = /\b(?:move|shift|nudge|slide|raise|lower|push)\b/.test(plainly) && /\b(?:openings?|cut-?outs?)\b/.test(plainly); // "move the hdmi opening left by 2 mm": the hole in the wall, not the part behind it
      if ((OPEN.test(plainly) || /\b(?:close|seal|reopen|restore)\b/.test(plainly) && inWall.some((c) => plainly.includes(flat(c.name)))) && (CHANGE.test(plainly) || sized || shifts)) {
        const phrase = (shifts ? MOVE_WORDS.reduce((q, re) => q.replace(new RegExp(re.source, 'g'), ' '), t).replace(/\b(?:move|shift|nudge|slide|raise|lower|push|to the|towards?|a (?:bit|little))\b/g, ' ') : t)
          .replace(FACTOR, ' ').replace(/\bat (?:most|least)\b|\b(?:on|at) (?:each|every|both|all|either) (?:sides?|ends?)\b|\ball (?:round|around)\b/g, ' ').replace(new RegExp(`(?:\\band\\s+)?${N}\\s*${LEN}\\s*(?:wide|tall|high|long|narrow|short|bigg|larg|small)(?:e?r)?\\b`, 'g'), ' ').replace(CHANGE, ' ').replace(new RegExp(`${N}\\s*(?:${LEN}\\s*)?(?:x|by|×)\\s*${N}\\s*(?:${LEN}\\b)?`), ' ').replace(new RegExp(`${N}\\s*${LEN}\\b`), ' ').replace(new RegExp(`\\b(?:make|set|the|a|an|by|${KINDS}|hole|for|to|of|please|all|every|wide|tall|high|long|across|up|off|size)\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim(), plural = /\b(?:ports|openings|connectors|sockets|jacks|cut-?outs)\b/.test(t);
        const had = openingNamed(phrase), f = phrase ? findPartIn(P, phrase) : { none: true }, asset = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly');
        const each = !had.one && !had.many && /\band\b|,/.test(phrase) ? phrase.split(/\s*(?:,|\band\b)\s*/).filter(Boolean).flatMap((q) => { const n = findNamed(inWall, q); return n.one ? [n.one] : plural && n.many ? n.many : [null]; }) : [], pick = had.one ? [had.one] : each.length > 1 && each.every(Boolean) ? each : phrase ? had.many || [] : plural || inWall.length === 1 ? inWall : [];
        if (f.i != null && !pick.length) no(`${f.name} has no opening to change.`, true);
        else if (!pick.length || pick.length > 1 && !plural && pick !== each) no(`Which opening? ${pick.length ? `"${phrase}" fits ${pick.map((c) => plainPartName(c.name)).join(', ')}` : phrase ? `None is called "${phrase}": there is ${inWall.map((c) => plainPartName(c.name)).join(', ') || 'none'}` : `There is ${inWall.map((c) => plainPartName(c.name)).join(', ') || 'none'}`}. No opening was changed.`, true);
        else {
          let Q = P; const done = ops.filter((o) => o.op === 'set_port'); if (done.length) try { Q = applyOps(P, done, { actor: 'user' }).project; } catch (_) { Q = P; } const got = [], ask = (!phrase || !(had.one || pick === each) ? t : t.includes(phrase) ? t.replace(phrase, ' ') : phrase.split(' ').reduce((q, w) => q.replace(new RegExp(`(?<![\\w-])${w.replace(/[^\w-]/g, '')}(?![\\w-])`), ' '), t)).replace(/\bclose[ds]\b/, 'close').replace(new RegExp(`\\b${KINDS}\\b`, 'g'), 'opening').replace(/^\s*(open|close)\s+(?:the\s+)?(?!opening)$/, '$1 opening').replace(/^\s*(?:please )?(?:cover|seal|fill|block)(?: (?:up|over|in))?\b/, 'close').replace(/\bincrease\b/, 'bigger').replace(/\b(?:decrease|reduce)\b/, 'smaller').trim();
          let left = ''; const kept = [], short = []; for (const c of pick) { const i = c.part ?? -1, r = i >= 0 && focus(/\bopening\b/.test(ask) ? ask : `${ask} opening`, { kind: 'part', asset, i, name: c.name }, Q); if (r && r.ops && r.ops.length) { ops.push(...r.ops); got.push(c.name); left = left || (/Not used: .*\.$/.exec(r.say) || [''])[0]; if (pick.length === 1) notes.push(r.say); } else if (r && r.say && pick.length === 1) { no(r.say, true); return true; } else kept.push(c.name); if (r && /as far as it goes|is the most I allow/.test(r.say || '')) short.push(c.name); }
          if (got.length) { hit = true; t = ' '; if (pick.length > 1) { said.push(`${ops.some((o) => o.op === 'set_port' && o.remove) ? 'closed' : ops.some((o) => o.op === 'set_port' && o.reset) ? 'restored' : 'changed'} the openings for ${openingsNow(Q, ops.filter((o) => o.op === 'set_port' && !done.includes(o)), got).join(', ')}`); const call = (l, one, more) => `${l.map(plainPartName).join(' and ')} ${l.length > 1 ? more : one}`; if (kept.length && ops.some((o) => o.op === 'set_port' && !o.remove && !o.reset)) notes.push(`${call(kept, 'stays as it is', 'stay as they are')}: no further that way.`); if (short.length) notes.push(`${call(short, 'is', 'are')} at the limit of an opening, short of what was asked.`); if (left) notes.push(left); } } else no('That opening could not be changed.', true);
        }
        return true;
      }
      return false;
    };
    // each piece of the sentence about an opening is read by itself, so the words beside it stay for the others ("sliding lid and make the hdmi opening bigger")
    const strip = (p) => p.replace(new RegExp(`\\b(?:make|the|a|an|my|please|also|${KINDS})\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim(), beside = (p) => !CHANGE.test(p) && (OPEN.test(p) && !/\d\s*mm/.test(p) || !!strip(p) && !!findNamed(inWall, strip(p)).one);
    const MORE_SIZE = /^\s*\d+(?:\.\d+)?\s*mm\s+(?:wide|tall|high|long|wider|taller|higher|narrower|shorter)\s*$/; // "2 mm wider and 1 mm taller": both are said of the opening
    for (let from = 0, k = 0; e && focus && k < 6; k++) {
      const q = new RegExp(`${OPEN.source}|\\b(?:close|seal|reopen|restore)\\b`).exec(t.slice(from)); if (!q) break;
      const i = from + q.index, sized = /\d\s*mm/.test(t.slice(...clauseAt(t, i, i + q[0].length))), [a, b] = clauseAt(t, i, i + q[0].length, (p) => beside(p) || sized && MORE_SIZE.test(p)), all = t, head = t.slice(0, a), tail = t.slice(b); t = t.slice(a, b);
      if (opening()) { from = head.length + t.length + 2; t = `${head} ${t} ${tail}`; } else { t = all; from = b; }
    }
    // "more room around U1", "open J1": as if that part were pointed at
    const roomAt = e && focus ? /\b(?:room|space|clearance|gap)\b|^\s*(?:re-?)?open\b/.exec(t) : null, [ra, rb] = roomAt ? clauseAt(t, roomAt.index, roomAt.index + roomAt[0].length) : [0, t.length], beforeIt = t.slice(0, ra), afterIt = t.slice(rb); t = t.slice(ra, rb); // only its own piece of the sentence
    const near = roomAt && (/\b(?:more|less|extra)\s+(?:room|space)\s+(?:inside|within)( )?/.exec(t) || /\b(?:more|less|extra|bigger|smaller|tighter|looser)\b[^,;]*\b(?:room|space|clearance|gap)\s+(?:around|round|about|for|near|by|at)\s+(?:the |my )?([a-z][\w -]*?)\s*$/.exec(t) || /^\s*(?:re-?)?open(?: up)?\s+(?:the |my )?([a-z][\w -]*?)(?:\s+(?:port|opening|connector|socket))?\s*$/.exec(t));
    if (near) {
      const who = String(near[1] || '').trim() || 'parts', f = findPartIn(P, who);
      if (f.i != null) { const r = focus(/\bopen\b/.test(near[0]) ? 'restore the opening' : t.replace(near[0], near[0].replace(/\s+(?:around|round|about|for|near|by|at)\s+.*$/, ' around this')).trim(), { kind: 'part', asset: f.id, i: f.i, name: f.name }, P); if (r && r.handled) { hit = true; ops.push(...(r.ops || [])); notes.push(r.say); t = ' '; } }
      else if (f.many) no(`Which one? ${manyParts(who, f.many)}. Nothing was changed.`, true);
      else if (/^(?:all )?(?:the )?(?:parts?|components?|board|pcb|electronics|everything|it)$/.test(who) && !/\bopen\b/.test(near[0])) { const r = focus(t.replace(near[0], /\b(?:less|smaller|tighter)\b/.test(near[0]) ? 'less room inside' : 'more room inside').trim(), { kind: 'body', name: shell }, P); if (r && r.handled) { hit = true; ops.push(...(r.ops || [])); notes.push(r.say); t = ' '; } }
      else if (!/^(?:it|this|that|all|every\w*|(?:all )?the parts?|parts?|everything|board|components?|inside|electronics)\b/.test(who) && !/\bopen\b/.test(near[0])) no(canBeName(who) ? noSuchPart(who) : 'The space was not changed. Say a part by its name, like "more room around J1".', near[0]);
    }
    t = `${beforeIt} ${t} ${afterIt}`;
    // the vents, thicker or thinner walls: as if the case were pointed at
    const VENTS = /\b(?:vent slots?|vents?|slots?|ventilation|air holes?)\b/;
    const first = fresh && /(?:\b(?:and|with|add|put|give it|cut)\s+)*(?:(\d+)\s+)?(?:some |the )?\b(?:vent slots?|vents?|ventilation|air holes?)\b(?:\s+((?:over|above|near|next to|beside|on|in|at)\s+(?:(?:the|both|each|either|all|its)\s+)*[\w-]+(?:\s+(?:side|sides|only|half|end))*))?/.exec(t);
    if (first && !/\b(?:no|without)\s+(?:any\s+|the\s+)?$/.test(t.slice(0, first.index)) && !new RegExp(`${N}\\s*mm`).test(first[0])) {
      const lim = limitBefore(t, first.index), n0 = Math.max(0, ...autoRows(P).map((x) => Math.round(fieldValue(P, x.f.patN, 0)))), n = first[1] && (lim === 'most' && n0 ? Math.min(n0, +first[1]) : lim === 'least' ? Math.max(n0, +first[1]) : +first[1]);
      cut(first[0]); if (lim) t = t.replace(/\bat (?:most|least)\b/, ' '); if (n && n !== n0) ops.push({ op: 'design_enclosure', vents: n }); said.push(n ? `${n} vents in each row` : 'vents in the top and the bottom');
      if (SHAPED_VENTS.test(` ${text} `)) notes.push(VENTS_ARE);
      const some = /\b(?:only|just)\s+(?:on|in|at)\s+(?:the\s+)?(?:top|bottom|lid|cap|base|sides?|front|back|rear|left|right)\b|^\s*only\b/.exec(t.slice(first.index)); if (some) { t = t.slice(0, first.index) + t.slice(first.index).replace(some[0], ' '); notes.push(FIRST_VENTS); }
      const sz = sizesRound(t, first.index, first[0]); if (sz) { t = sz.rest; notes.push(`The first design sets the size of its vents, so ${sz.words.map((w) => `"${w}"`).join(' and ')} ${sz.words.length > 1 ? 'were' : 'was'} not used. Once it is there, say "make the vents ${sz.words[0]}".`); }
      if (first[2] && !/\b(?:top|bottom|case|enclosure|box|housing|shell)$/.test(first[2])) notes.push(`Vents were not placed "${first[2]}". The first design puts them in the top and the bottom. Tap the case there and say "add vents here".`);
    } else if (e && focus && shell && VENTS.test(t)) for (let from = 0, k = 0, _ = t = joinSizes(t); k < 4; k++) { // each piece about the vents by itself: "snap fit with vents and 2 mm walls" keeps its other words
      const q = VENTS.exec(t.slice(from)); if (!q) break; const i = from + q.index, [a, b] = clauseAt(t, i, i + q[0].length, (p) => /^\s*(?:the |on the |in the )?(?:top|bottom|sides?|(?:front|back|rear|left|right|top|bottom)(?: sides?)?|more|fewer|bigger|larger|wider|smaller|narrower|longer|shorter)\s*$/.test(p) || /^\s*\d+(?:\.\d+)?\s*mm\s+wide\s*$/.test(p) && !(sizes && sizes.sizes.some((s) => s.of === null && p.includes(s.text.trim())))), head = t.slice(0, a), tail = t.slice(b); t = t.slice(a, b);
      const overM = /\b(?:add|put|cut|more|i (?:want|need))\b[^,;]*\b(?:over|above|on top of)\s+(?:the |my )?([\w -]+?)\s*(?=$|[,;]|\band\b)/.exec(t), overF = overM && !/\b(?:board|pcb|case|parts|components)\b/.test(overM[1]) ? findPartIn(P, overM[1]) : {}, overPart = overF.i != null ? overF : null; // "add vents over T1": a row of its own, over that part
      const side = /\b(?:on|in|through|at|to) (?:both |each |either |all )?(?:the |its )?(top|bottom|sides?|front|back|rear|left|right|lid|base)\b/.exec(t), cable = !/\b(?:vents?|ventilation|cooling|air ?\w*|heat|breathe)\b/.test(t) && /\bslots?\s+(?:for|to (?:pass|fit|feed|run|let))\b|\b(?:an?|one|another)\s+(?:(?!slot\b)[\w.-]+\s+){0,5}slot\b/.test(t); // "a slot for the ribbon cable" is one opening in a wall, not a row of vents
      if (!cable) {
      const rows = autoRows(P).map((x) => x.f), w = new RegExp(`${N}\\s*${LEN}\\s*(?:wide\\s+)?vents?\\b|vents?\\b,?[^.,;]*?${N}\\s*${LEN}\\s*wide\\b`).exec(t), edit = ventEdit(t, P, { rows: autoRows(P), focus });
      if (edit) { hit = true; if (edit.why) no(edit.why, true); else { ops.push(...edit.ops); said.push(...edit.said); notes.push(...edit.notes); t = ` ${edit.rest} `; } }
      else if (w && rows.length) { const mm = TO_MM(w[1] || w[3], w[2] || w[4]), most = Math.min(...rows.map((f) => Math.abs(fieldValue(P, f.patD[0], 4.6)))) - 0.8, b = limitBefore(t, w.index + w[0].indexOf(w[1] || w[3])), have = Math.max(...rows.map((f) => fieldValue(P, f.width, 2.4))); if (b && (b === 'most' ? have <= mm : have >= mm)) no(`The vents are ${S(have)} mm wide, ${b === 'most' ? 'within' : 'at least'} the ${S(mm)} mm asked, so they stay.`, true); else if (!(mm >= 0.4 && mm <= most)) no(`Vents can be 0.4 to ${S(most)} mm wide at this spacing. They were not changed.`, true); else { cut(w[0]); t = t.replace(VENTS, ' '); for (const f of rows) ops.push({ op: 'update_feature', id: f.id, set: { width: S(mm) } }); said.push(`vents ${S(mm)} mm wide`); } }
      else if (rows.length && BACK.test(t) && !rows.some((f) => f.row === ((side || [])[1] ? (/^(?:top|lid)$/.test(side[1]) ? 'top' : /^(?:bottom|base)$/.test(side[1]) ? 'low' : f.row) : /\btop\b/.test(t) ? 'top' : /\bbottom\b/.test(t) ? 'low' : 'both')) && new Set(rows.map((f) => f.row)).size < 2) { // one of the two rows of the design was taken away: the design makes both again, with as many slots as the row that stayed
        const [f] = rows, top = f.row !== 'top', Q = applyOps(P, [{ op: 'design_enclosure', vents: Math.round(fieldValue(P, f.patN, 5)) }], { actor: 'user' }).project, now = Q.features.find((x) => x.auto && x.row === f.row), own = now && ['length', 'width'].some((k) => Math.abs(fieldValue(P, f[k], 0) - fieldValue(Q, now[k], 0)) > 0.01);
        hit = true; t = ' '; ops.push({ op: 'design_enclosure', vents: Math.round(fieldValue(P, f.patN, 5)) }); said.push(`the vents on the ${top ? 'top' : 'bottom'} are back`); if (own) notes.push(`Both rows have slots of ${S(fieldValue(Q, now.length, 0))} by ${S(fieldValue(Q, now.width, 0))} mm now.`);
      }
      else if (SHAPED_VENTS.test(t)) no(`${rows.length ? '' : 'There are no vents yet: say "add vents". '}${VENTS_ARE}`, true);
      else if (/\b(?:move|shift|turn|rotate|swap)\b/.test(t)) no('Vents cannot be moved in words. Tap the face where you want them and say "add vents here", or "remove the vents from the top".', true);
      else if (side && rows.length && /\b(?:bigger|larger|wider|smaller|narrower|more|fewer|less|longer|shorter|slimmer|thinner)\b/.test(t)) no('Vents change on every side together from here. Tap one row and say "make these vents bigger" for that row alone.', true);
      else if (/\b(?:double|twice)\b/.test(t) && rows.length) { cut(/\b(?:double|twice(?: as many)?)\b/); t = t.replace(VENTS, ' '); const n = Math.round(fieldValue(P, rows[0].patN, 5)); ops.push({ op: 'design_enclosure', vents: Math.min(12, 2 * n) }); said.push(`${Math.min(12, 2 * n)} vents in each row`); }
      else if (overPart && focus) { const r = focus('add vents over it', { kind: 'part', asset: overPart.id, i: overPart.i, name: overPart.name }, P); hit = true; if (r && r.ops && r.ops.length) ops.push(...r.ops); else failed = true; notes.push(r ? r.say : 'Point at the part, then say "add vents over it".'); t = t.replace(overM[0], ' '); }
      else if (/\b(?:bigger|larger|wider|smaller|narrower|more|fewer|less|extra|another|longer|shorter|slimmer|thinner)\b/.test(t) && rows.length) { const r = focus(t.trim().replace(/\b(?:slimmer|thinner)\b/, 'narrower'), { kind: 'body', name: shell }, P); if (r && r.ops && r.ops.length) { hit = true; ops.push(...r.ops); notes.push(r.say); t = ' '; } }
      else if ((/\b(?:add|with|put|give|cut|more|restore|bring back)\b/.test(t) || new RegExp(`^\\s*(?:some |the )?${VENTS.source}(?:\\s+(?:on|in|at)\\s+(?:(?:the|both|each|either|its)\\s+)*\\w+(?:\\s+sides?)?)?\\s*$`).test(t)) && !/\b(?:no|without)\b/.test(t)) { if (rows.length) no(/^(?:sides?|front|back|rear|left|right)$/.test((side || [])[1] || '') ? 'A design puts vents in the top and the bottom. For another side, tap that side and say "add vents here".' : 'It already has vents. Say "more vents" or "wider vents".', true); else { const t0 = t; cut(VENTS); t = t.replace(/\b(?:add|with|put|give|cut|some|more|restore|bring|back|again)\b/g, ' '); const n = ventCount(t0); ops.push({ op: 'design_enclosure', vents: n || true }); said.push(n ? `${n} vents in each row` : 'vents added'); if (side && !/^(?:top|bottom)$/.test(side[1])) notes.push('A design puts them in the top and the bottom. For another side, tap it and say "add vents here".'); } }
      else if (rows.length && /\b(?:vents?|ventilation|air holes?)\b/.test(t) && !/\b(?:run\w*|analy\w+|simulat\w*|check|test|flow\w*|airflow|cool\w*|enough|how|heat\w*|hot|no|not|without|remove|delete|keep|leave|same)\b/.test(t)) no(VENTS_ARE, true);
      }
      from = head.length + t.length + 2; t = `${head} ${t} ${tail}`;
    }
    if (e && focus && shell && /\b(?:thicker|thicken|stronger|sturdier|stiffer|thinner)\b/.test(t) && !/\b(?:lid|cap|base|floor|here|compact|slim|small\w*)\b/.test(t) && !new RegExp(`${N}\\s*mm`).test(t) && /\b(?:walls?|it|case|enclosure|shell|housing|thicker|stronger|sturdier|stiffer)\b/.test(t)) {
      const m = /\b(?:thicker|thicken|stronger|sturdier|stiffer)\b/.exec(t);
      if (m) { const r = focus('thicker walls', { kind: 'body', name: shell }, P); if (r && r.ops && r.ops.length) { cut(m[0]); t = t.replace(/\bwalls?\b/, ' '); const { op, asset, clearance, ...o } = r.ops[0]; ops.push({ op, ...o }); said.push(`wall ${o.wall} mm`); } else no(r && r.say ? r.say : 'The walls are as thick as Forge makes them.'); }
    }
    // a hole, a slot, a pocket: made where a person points, so its sizes go into the sentence to say there and never onto the case
    const SPOT = /\b(?:add|drill|cut|put|make|need|want|needs|wants)\b[^,;]*?\b(holes?|boss(?:es)?|standoffs?|ribs?|slots?|slits?|channels?|grooves?|notch(?:es)?|windows?|cut-?outs?|openings?|pockets?|recess(?:es)?)\b/, place = e && !fresh && !hit && SPOT.test(t) ? placedIn(t) : null;
    if (place && place.called !== 'Vents') { no(`${place.called ? `${place.called} go` : `${an(place.noun, true)} goes`} where you point: tap the face, then say "${place.say}".`); t = `${t.slice(0, place.at[0])} ${t.slice(place.at[1])}`; }
    // outer sizes: "100 mm long", "2 mm wider", "width to 40 mm", "100 x 50 x 30 mm", "add 5 mm to the length"
    const subject = /\b(?:walls?|holes?|bosses|standoffs?|text|label|lip|gap|clearance|vents?|slots?|ports?|openings?|button|rib|screws?|feet|corners?|edges?)\b/, box = !e && plainBox(P, text);
    const ours = (q) => !!sizes && sizes.of(q) === null; // "a snap fit case 50 mm wide with no vents": the vents have no say in a size that is the case's
    if (!subject.test(t) || sizes && sizesIn(t).some(ours)) {
      const inner = (e || box) && insideSizes(t); if (inner && sizesIn(t).length) { for (const q of sizesIn(t)) t = t.replace(q.text, ' '); t = t.replace(/\b(?:on the )?(?:inside|inner|internal(?:ly)?|interior|cavity|usable)\b/g, ' '); no(e ? 'A size in words is the outside of the case; the room inside follows the parts. For more of it, say "1 mm more room inside", or say the outside size, like "90 mm long".' : `A size in words is the outside of ${box.body}. Say that, like "make it 80 mm long".`); }
      const alone = (e || box) && limitAlone(t), whole = alone && (e ? caseSize(P) : null), long = whole && Math.max(whole.length, whole.width, whole.height);
      if (alone) { cut(alone.text); if (long && alone.bound === 'most' && long <= alone.mm + 0.05) said.push(`the case is ${S(long)} mm at its longest, within the ${S(alone.mm)} mm asked`); else no(`Which size should be at ${alone.bound} ${S(alone.mm)} mm${whole ? `? The case is ${S(whole.length)} mm long, ${S(whole.width)} mm wide and ${S(whole.height)} mm high` : ''}${whole ? '.' : '?'} Say it like "at ${alone.bound} ${S(alone.mm)} mm long".`); }
      let list = fitRow(subject.test(t) ? sizesIn(t).filter(ours) : sizesIn(t), e && caseSize(P)); const whose = list.map((q) => sizeOwner(t, q, P, sizes, { single: !!box })), others = [...new Set(whose.filter(Boolean))], other = others.find((x) => x !== 'a new thing') || others[0], ofLid = e && /\b(?:lid|cap|cover)\b/.test(t) && !SLIDES.test(t) && !/\b(?:screw|snap|clip)\S*[- ](?:lid|cap|cover)\b/.test(t) && !new RegExp(`\\b${CASE}\\b|\\bit\\b`).test(t);
      if (other) { const why = `${e ? 'Sizes in words are for the whole case' : isBox(P) ? 'Sizes in words are for the whole box' : `Sizes in words change ${box ? box.body : 'one plain box'}`}, so ${other === 'a new thing' ? `no "${(/\b(?:box|block|cube|plate|slab|body|case|enclosure|housing)\b/.exec(t) || ['part'])[0]}" was added` : `nothing was changed for ${others.filter((x) => x !== 'a new thing').map((x) => `"${x}"`).join(' and ')}`}.${box ? ` To resize ${box.body}, say "make it 80 mm long".` : ''}`; no(why); for (const [i, q] of list.entries()) if (whose[i]) t = t.replace(q.text, ' '); list = list.filter((q, i) => !whose[i]); }
      const ofBoard = e ? list.filter((q) => q.how === 'set' && saidOfBoard(t, q.index, q.index + q.text.length)) : []; if (ofBoard.length > 1) { const size = ofBoard.map((q) => S(q.mm)).join(' x '); const b = boardSize(P); no(`${b ? `The board in this project is ${S(b.length)} × ${S(b.width)} mm` : 'The board in this project has its own size'}, so ${size} mm was not used. If that is the outside of the case, say "make it ${size} mm".`); for (const q of ofBoard) t = t.replace(q.text, ' '); list = list.filter((q) => !ofBoard.includes(q)); } // "a case for my pcb, 90 x 50 x 20 mm"
      const doubt = sizeAsk(list, e ? 'length' : 'width') || deeperAsk(list, text, e ? 'length' : 'width'); if (doubt) return { doubt };
      if (list.length && ofLid) { for (const q of list) cut(q.text); no('The lid follows the case, so it has no size of its own. Say the size of the case, like "make the case 2 mm wider".'); t = t.replace(LID, ' '); }
      else for (const q of list) {
        const { axis } = q, end = axis === 'height' && /(?:^\s*|\b(?:at|on|from) (?:the )?|\bthe )(bottom|top|underside)\b/.exec(t), odd = !box && /\b(?:at|on|from|to|towards?) (?:the )?(left|right|back|rear|front)(?: side| end)?\b/.exec(t); cut(q.text);
        if (odd && !(axis === 'length' && odd[1] === 'front')) { t = t.replace(odd[0], ' '); t = t.replace(/\b(?:extend|increase|reduce|grow|stretch|lengthen|widen|expand|shrink)\b/g, ' '); const side = /left|right/.test(odd[1]), mm = Number.isFinite(q.mm) ? `${S(Math.abs(q.mm))} mm ` : ''; no(axis === 'length' && !side ? 'The case grows at its front: the parts go in at the back.' : side ? `The case grows the same on both sides, so nothing was changed on the ${odd[1]} alone. Say "${mm}wider" for both sides, or "${mm}longer" for its front.` : `Nothing was changed at the ${odd[1]} alone. Say "${mm}${{ length: 'longer', width: 'wider', height: 'taller' }[axis]}" for the whole case.`); continue; }
        if (end) t = t.replace(end[0], ' ');
        if (box) {
          const k = { length: 0, width: 1, height: 2 }[axis], cur = fieldValue(P, box.size[k]), to = applyChange(q, cur, 0), last = ops.find((o) => o.op === 'update_feature' && o.id === box.id);
          if (isLinked(box.size[k])) { no(`The ${axis} of ${box.body} follows "${box.size[k]}": change that parameter.`); continue; }
          if (!(to > 0)) { no(`${S(to)} mm is not a size.`); continue; }
          if (Math.abs(to - cur) < 0.005) { said.push(`${box.body} is ${q.bound ? '' : 'already '}${S(cur)} mm ${{ length: 'long', width: 'wide', height: 'high' }[axis]}${q.bound ? `, ${q.bound === 'most' ? 'within' : 'at least'} the ${S(q.mm)} mm asked` : ''}`); continue; }
          const size = (last ? last.set.size : box.size).map((v, j) => (j === k ? S(to) : v)); if (last) last.set.size = size; else ops.push({ op: 'update_feature', id: box.id, set: { size } }); said.push(`${box.body} ${S(to)} mm ${{ length: 'long', width: 'wide', height: 'high' }[axis]}`); continue;
        }
        const size = e && caseSize(P); if (!size) { no(e ? 'This case has no size table, so its size cannot be set in words.' : `There is no case or single box yet for "${q.text.trim()}".`); continue; }
        const cur = size[axis], to = applyChange(q, cur, 0), by = to - cur, word2 = { length: 'long', width: 'wide', height: 'high' }[axis];
        if (Math.abs(by) < 0.05) { if (/^\s*(?:it|this|the \w+)\s*$/.test(t)) t = ' '; said.push(q.bound ? `the case is ${S(cur)} mm ${word2}, ${q.bound === 'least' ? 'at least' : 'within'} the ${S(q.mm)} mm asked` : `already ${S(cur)} mm ${word2}`); continue; }
        if (axis === 'length' && by < 0) {
          const fit = fittedLength(P, (Q) => applyOps(Q, [{ op: 'design_enclosure', asset: e.asset }], { actor: 'user' }).project) ?? cur;
          if (to < fit - 0.05) { no(fit < cur - 0.05 ? `The parts need a case ${S(fit)} mm long, so it cannot be ${S(to)} mm. Say "make it ${S(fit)} mm long" for the shortest.` : `The parts set the length, ${S(cur)} mm now. Say "smaller" to fit closer around them.`); continue; }
        }
        const low = end && end[1] !== 'top' && q.how === 'by' ? (/\bhigher\b/.test(q.text) ? -1 : 1) * Math.abs(q.mm) : 0; // "2 mm deeper at the bottom": the floor goes down, the top stays
        const op = { op: 'set_enclosure_stations', stations: sizeEdit(P, low ? 'floor' : axis, low || by, size) };
        try { applyOps(P, [op], { actor: 'user' }); ops.push(op); said.push(`the case is ${S(low ? cur + low : to)} mm ${word2} (was ${S(cur)} mm)${low || (axis === 'height' && lowers(P, by)) ? ', the floor moved' : ''}`); } catch (x) { no(`The case stays ${S(cur)} mm ${word2}: ${plainErr(x)}.`); }
      }
      if (list.length) t = t.replace(/\b(?:increase|decrease|reduce|extend|raise|lower|widen|lengthen|shorten|shrink|grow|stretch|cut|trim|overall|total|outside)\b/g, 'change');
      const how = /\b(?:longer|wider|narrower|taller|deeper|flatter|shorter|higher|lower(?=\s*$))\b|\b(?:increase|raise|reduce|decrease|lower|change|set|extend) (?:the |its )?(?:length|width|height|depth)\b|\bless (?:tall|high|wide|long|deep)\b/.exec(t);
      if (!hit && (e || box) && how) { const w = how[0]; no(`How much ${/^(?:less |[a-z]+er$)/.test(w) ? w : 'should it change'}? Say it with a number, like "2 mm ${/narrow|wid/.test(w) ? (/less|narrow|reduce|decrease/.test(w) ? 'narrower' : 'wider') : /long|length|short/.test(w) ? (/less|short|reduce|decrease/.test(w) ? 'shorter' : 'longer') : /less|reduce|decrease|lower|flat/.test(w) ? 'lower' : 'taller'}".`); t = t.replace(w, ' '); }
    }
    // what needs a spot, the eye in Layers or another step is said with the way to do it
    const spot = fresh ? SPOT.exec(t) : null, hide = /^\s*(hide|show|unhide)\s+(?:the |my )?(lid|cap|cover|case|enclosure|housing|shell|box|inside)\s*$/.exec(t), shift = /^\s*(?:(?:move|shift|nudge|rotate|turn|raise|lower|flip)\s+(?:the |my )?|slide\s+(?:the |my |(?!lid|cover)))(lid|cap|cover|case|enclosure|housing|shell|box|it)\b(?!\s+(?:on|off)\b)/.exec(t);
    const lid = e && /^\s*(?:bring back|put back|put|add|restore)\s+(?:back\s+)?(?:the |a |my )?(?:lid|cap|cover)(?:\s+back)?(?:\s+on)?\s*$/.test(t);
    if (lid) { if (e.cap === 'none') { hit = true; t = ' '; ops.push({ op: 'update_feature', id: e.id, set: { cap: 'plug-screws' } }); said.push('the lid is back'); } else no('The lid is there already.', true); }
    else if (e && spot && !hit) { const p = placedIn(t); no(`${p.called ? `${p.called} go` : `${an(spotOne(spot[1]), true)} goes`} where you point: tap the face, then say "${p.say}".`); } if (e && spot && fresh) t = t.replace(/(?:\b(?:with|and|add|cut|put)\s+)*(?:an? |some )?(?:[\d.]+ ?mm )?\b(?:holes?|boss(?:es)?|standoffs?|ribs?|slots?|slits?|channels?|grooves?|notch(?:es)?|windows?|cut-?outs?|openings?|pockets?|recess(?:es)?)\b(?:\s+(?:for|on|in|over)\s+(?:the |a )?[\w-]+)?/g, ' ');
    else if (e && hide) no(`${hide[2] === 'inside' ? 'To see inside, use Section' : `The ${hide[2]} is shown and hidden with the eye in its Layers row`}.`, true);
    else if (e && shift) no(`The ${shift[1] === 'it' ? 'case' : shift[1]} is made round the parts, so it is not moved on its own.`, shift[0]);
    // a factor is no size: the parts inside do not grow with the case
    const scale = /\b(?:scale\w*(?: (?:it|the \w+))?(?: (?:up|down))?(?: (?:by|to))? [\d.]+(?:\s*(?:%|percent|times|x))?|[\d.]+\s*(?:%|percent) (?:bigger|larger|smaller|longer|wider|taller)|(?:twice|two times|three times|[\d.]+ ?(?:times|x))(?: as)? (?:big|bigger|large|larger|small|smaller|the size))\b/.exec(t);
    if (e && scale) { const c = caseSize(P); no(`A case is not scaled, because the parts inside stay the size they are${c ? ` (it is ${r1(c.length)} × ${r1(c.width)} × ${r1(c.height)} mm)` : ''}. Say a size, like "5 mm wider", or "roomy".`, scale[0]); }
  }

  // the board's watts and the drop height go into the setup the analysis reads
  let heatGone = '', early = null; const of = (pw) => heatOf(t, pw, P);
  for (let k = 0, m; k < 3 && (m = new RegExp(`${N}\\s*(?:m|k)?(?:wh|watt[- ]?hours?|w[- ]hours?|ah|amp[- ]?hours?)\\b`).exec(t)); k++) no(`"${m[0].trim()}" is what a battery holds, not heat. No power was changed. Say the watts, like "the board draws 2 W".`, m[0]);
  if (!((P.pcb || {}).components || []).length && new RegExp(`${N}\\s*(?:mw|milliwatts?|w|watts?)\\b`).test(t)) { // no case yet: its parts as the case will have them, so what is said of them now holds when it is there
    const asset = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop(); try { if (asset) early = applyOps(P, [{ op: 'design_enclosure', asset }], { actor: 'user' }).project.pcb; } catch (_) { /* nothing to wrap: said below */ }
  }
  const parts = early ? { pcb: early } : P;
  t = t.replace(new RegExp(`\\b(?:no more than|not more than|at most|up to|max(?:imum)?(?: of)?)\\s+(?=${N}\\s*(?:mw|milliwatts?|w|watts?)\\b)`, 'g'), ''); // heat is worked out for the most it draws
  for (let k = 0, pw; k < 20 && (pw = new RegExp(`${N}\\s*(mw|milliwatts?|w|watts?)\\b`).exec(t)); k++) { // "the board draws 2.5 W and the hdmi 0.3 W"
    const w = +pw[1] * (/^m/.test(pw[2]) ? 0.001 : 1), part = boardPart(parts), heat = ((P.analysis || {}).conditions || {}).heat || [], old = heat.find((h) => h.id === 'board') || heat.find((h) => h.assumed) || (part && heat.find((h) => h.target && h.target.pcb === part.name)) || (heat.length === 1 && !(part && /\b(?:board|pcb)\b/.test(t)) ? heat[0] : null);
    if (w > 500) { cut(pw[0]); no(`${w} W is more than Forge takes (500 W).`); }
    else if (of(pw).odd) no(`"${of(pw).odd}" is not a part of this board. No power was changed. Say a part by its name, or "the board draws ${w} W".`, pw[0]);
    else if (of(pw).who) {
      const { who } = of(pw), f = findPartIn(P, who), c = f.i != null && ((parts.pcb || {}).components || []).find((x) => x.source === f.id && x.part === f.i), was = c && heat.find((h) => h.target && h.target.pcb === c.name);
      if (!c && f.i != null) no(`${f.name} is not one of the parts the case is made round, so no power was changed.`, pw[0]);
      else if (!c) no(f.many ? `Which part draws ${w} W? "${who}" fits ${f.many.slice(0, 5).join(', ')}. No power was changed.` : /\band\b/.test(who) ? `Say the watts for one part at a time, like "${who.split(/ and /)[0]} draws ${w} W". No power was changed.` : canBeName(who) ? `There is no part called "${who}" to put ${w} W on, so no power was changed.` : `No power was changed. Say a part by its name, or "the board draws ${w} W".`, pw[0]);
      else { cut(pw[0]); t = t.replace(who, ' ').replace(/\b(?:power|consum\w*|draws?|dissipat\w*|uses?|heat of|increase|decrease|reduce|raise|lower)\b/g, ' '); const { assumed, basis, ...rest } = was || { id: idFor(`part-${c.name}`, (id) => [...heat, ...ops.filter((o) => o.op === 'set_condition').map((o) => o.item)].some((g) => g.id === id && (g.target || {}).pcb !== c.name)), target: { pcb: c.name } }; ops.push({ op: 'set_condition', list: 'heat', item: { ...rest, power_W: +w.toFixed(4) } }); said.push(`${+w.toFixed(4)} W of heat in ${c.name}`); for (const g of heat) if (g.assumed && g !== was && !heatGone) { heatGone = `the assumed ${g.power_W} W in ${g.target.pcb || g.target.body} is gone`; } }
    } else if (!old && !part) { no(P.params && isBox(P) ? 'A plain box holds no board, so there is nothing to put the watts on. Import the board (Import, PCB assembly), or add a heat source under Analyze, Conditions.' : 'There is no board part to put the watts on. Import the board first (Import, PCB assembly).', pw[0]); break; }
    else { cut(pw[0]); t = t.replace(/\b(?:power|consum\w*|draws?|dissipat\w*|uses?|heat of|increase|decrease|reduce|raise|lower)\b/g, ' '); const { assumed, basis, ...rest } = old || { id: 'board', target: { pcb: part && part.name } }; ops.push({ op: 'set_condition', list: 'heat', item: { ...rest, power_W: +w.toFixed(4) } }); said.push(`${+w.toFixed(4)} W of heat in ${rest.target.pcb || rest.target.body}`); if (old && old.assumed) heatGone = 'set'; }
  }
  if (heatGone && heatGone !== 'set') said.push(heatGone);
  if (early && !fresh && ops.some((o) => o.list === 'heat')) notes.push('It is used as soon as there is a case.');
  return hit ? { ops, said, notes, run, rest: t.replace(/\s+/g, ' ').trim(), failed } : null;
}

// ───────── words nobody read
const STOP = /^(?:but|instead|add|a|an|the|this|that|these|those|it|its|my|our|your|me|us|i|we|you|is|are|be|been|was|to|of|for|from|in|on|at|by|with|and|or|so|as|if|then|than|into|onto|out|up|off|over|around|about|please|make|made|making|do|does|did|done|get|gets|got|have|has|had|give|put|set|let|want|wants|need|needs|like|would|could|can|will|should|shall|just|also|too|very|much|more|most|less|some|any|all|each|every|own|new|bit|little|lot|really|quite|now|again|still|even|only|same|way|thing|things|one|ones|there|here|them|they|his|her|enclosure|case|housing|box|shell|body|bodies|lid|cap|cover|base|design|board|pcb|parts|part|device|model|print|printed|mm|cm|m|w|c|deg|degrees|watts|watt|number|how|what|which|why|where|when|who|while|use|used|using|run|runs|test|tests|check|checks|show|tell|keep|change|look|looks|see|sure)$/;
/** The content words of `rest` that no rule knows. `known`: a RegExp of the words the rules read. */
export function unreadWords(rest, known) {
  const words = String(rest || '').toLowerCase().replace(/["“”()?!,;:]/g, ' ').replace(/(\d)\s*(?:%|percent\b)/g, '$1%').replace(/(^|\s)(?:%|percent)(?=\s|$)/g, '$1').split(/\s+/).map((w) => w.replace(/^['.\-]+|['.\-]+$/g, '')).filter(Boolean);
  const out = []; for (const w of words) if (!STOP.test(w) && !known.test(w) && !out.includes(w)) out.push(w);
  return out;
}
