// A prompt that needs no model. When no AI is configured (or a person picks "No model"), the words of a request are read by plain rules
// and turned into the same typed ops the copilot would produce (design_enclosure, set_ambient) plus an analysis to run. It understands a
// small, honest vocabulary and says what it understood; anything else it says it could not read. It never invents geometry.
import { readCompact, COMPACT_ANY } from './compact-words.js';
import { compactState, floorText } from '../../packages/core/src/compact.js';
import { pcbFromTags } from '../../packages/core/src/pcb-tags.js';
import { portCutouts, designEnclosure } from '../../packages/core/src/assembly-design.js';
import { planParts, findPartIn, manyParts, partNames, looseName, askLoose } from './part-words.js';
import { depthText } from '../../packages/core/src/connector-depth.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { applyOps, emptyProject } from '../../packages/core/src/model.js';
import { stationsForAI, cornersThatJoin } from '../../packages/core/src/enclosure-stations.js';
import { caseScrews } from '../../packages/core/src/clamshell-design.js';
import { autoRows } from '../../packages/core/src/vent-rows.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { partExtra, PART_CLEARANCE_MAX } from '../../packages/core/src/part-overrides.js';
import { splitRequests, amountIn, changeIn, applyChange, flat, clauseAt, asksAt } from './read-words.js';
import { plainWords, typed } from './plain-words.js'; // limits, sizes and spoken numbers in one form, before anything else reads the sentence
import { whose } from './whose-words.js'; // a slot that is a part's opening, a size said against the board
import { readWall, readGap, cornerWords, heldText, COLOUR_SAID } from './case-words.js';
import { planBox, isBox, aboutPosts, BOARD_GONE } from './box-words.js'; // the wizard's box and lid
import { sizeWays } from './size-grammar.js';
import { planRemove } from './remove-words.js';
import { planRoles, planFace } from './role-words.js';
import { inMm } from './word-lengths.js';
import { sentenceNumbers } from '../../packages/core/src/numbers.js';
import { inCelsius, airIn } from './word-degrees.js';
import { planTools } from './local-tools.js'; // F8 modelling tools in plain sentences
import { organicPlan } from '../../packages/core/src/organic-ai.js'; // ORGANIC
import { ORGANIC_TYPES } from '../../packages/core/src/organic-types.js'; // ORGANIC
import { withoutTallest, assumedTallText, nice } from './compact-lever.js';
import { shareWatts, heatSum } from './heat-words.js'; // whose the watts of a sentence are
import { readUse } from './use-words.js'; // how the device is used over time (heat analyses)
import { plainPlan } from './plain-reply.js';
import { planMeaning, planLetters } from './meaning-words.js'; // E7: part types, button caps, light pipes, labels
import { planTemplates, hasTemplates } from '../../packages/core/src/ext/templates.js'; // E8: mounts and style packs from installed extensions
import { askedAway, ventSides, oneVentSide, FIRST_VENTS } from './negated-words.js'; // "don't use screws": a no to something that is there
import { everydayAsk } from './everyday-asks.js'; // ordinary wishes in the words the readers know
import { readSentence, planDirect, unreadWords, bodyCalled, caseBodies, materialName } from './direct-words.js'; // one thing to change or to know: a colour, a size, a weight, the watts, an opening
import { planFocus } from './local-focus.js';
import { readMinus } from './minus-words.js';
import { turned, unheard, leaveOut } from './turned-words.js'; // "no", "without", "less": a wish that is turned round
import { planNoCase, TRY_BODY } from './no-case.js'; // a body and no board: a plain box, an imported STL
import { planStart, planNew, leavesExample, saysMine, ASIDE, OWN_BOARD, nothingYet, anotherBoard, namesStarter, withoutStarter, startSay, drawnSay, waysFor } from './start-words.js'; // an empty project, and the untouched example
import { isExample } from './starter.js';
import { readSizes } from './size-subject.js'; // whose each size of the sentence is
import { readWish, buttonFor, askedHow, inPickedUnit, sayInUnit, unitOfProject } from './wish-words.js'; // a complaint as the wish it stands for; the unit picked in the status bar
import { wishes, joined, doubtOf, askBack, onePlace } from './deciding-words.js'; // a word nobody knows that decides the request: asked about, never passed over
const has = (t, re) => re.test(t);
const RULED = ' (Read by rules: no AI model was used.)';
// the words that ask an enclosure that is there to be designed again; anything else leaves it alone
/** "start again", "from scratch": the case as it comes, with nothing that was set; "normal size": the outer size that was set goes. */
const AFRESH = /\b(?:start (?:it |the (?:case|design) )?(?:over|again|afresh|from scratch)|from scratch|reset (?:it|the (?:case|design|enclosure)))\b/, NATURAL = /\b(?:(?:back )?to )?(?:its |the |a )?(?:natural|normal|original|default|standard|usual) size\b/;
const REDO = /\b(?:re-?design\w*|re-?fit|redo|start (?:over|again)|fit (?:it|the \w+) again)\b|\b(?:design|build|create|generate|make|fit|give me|i (?:need|want))\b\s*(?:me |us )?\b(?:an?|another|a new|the new)\s+(?:(?!(?:in|into|inside|to|on|onto|for|of|from|with|under|over|the)\b)[\w-]+\s+){0,4}(?:enclosure|case|housing|box|shell)\b|\bdesign (?:it|(?:the|my|an?) (?:enclosure|case|housing|box|shell))\b|^\s*(?:an? |the |new )*(?:enclosure|case|housing|box|shell)\s*(?:please|for .*|around .*)?$/;
const STYLE_WORDS = /\b(?:rugged|tough|sturdy|robust|thick|heavy[- ]duty|protective|honeycomb|hex(?:agonal)?|pattern(?:ed)?|textur(?:e|ed)|cells?|voronoi|lattice|organic|smooth|flowing|flows?|rounded|blobby|blob|curvy|sculpted|soft|bullet|tapered|snout|streamlin\w*|aerodynamic|plain|simple|clean|straight|monolith|boxy|square|roomy|spacious|generous|airy|screws?|screwed|bolted)\b/;
// words that ask for a case and carry no wish of their own; every other word is used by a rule below, or named in the reply as not used
const NEUTRAL = /^(?:design\w*|re-?design\w*|re-?fit|redo|build|create|generate|fit|fits|fitted|fitting|styl\w*|new|around|round|closed|together|time|once|start|over)$/;
const ASKING = /^(?:happens?|happening|enough|fine|ok|okay|safe|ever|actually|likely|probably|possible|withstand|handle|take|stand|before|after|when|person|someone|hand|hands|table|desk|floor|ground|concrete|outside|outdoors|sun|summer|winter|say|think|know|become|becomes|crack|cracks|cope|work|works|working|stay|stays|does|doesn't|won't|isn't|can't|what's|it's|\d.*)$/;
const CASE_WORDS = /\b(?:enclosure|case|casing|housing|box|shell)\b|\b(?:clam\s*shell|snap[- ]?fit)\b/;
const NO_PATTERN = /\b(?:no|no more|without(?: the| a| any)?|not)\s+(?:honeycomb|hex(?:agonal)?|pattern(?:ed)?|textur\w+|cells?|voronoi|lattice)\b/;
const SIZE_WORDS = /\b(?:compact\w*|super|ultra|hyper|extremely|incredibly|insanely|maximally|small\w*|tiny|tini\w*|mini\w*|tight\w*|slim\w*|thin\w*|shr[iu]nk\w*|squeez\w*|loos\w*|big\w*|larg\w*|roomier|relax\w*|low[- ]profile|possibl\w+|physically|reasonably|less|more|room|space)\b/;
const RUN_WORDS = /\b(?:overheat\w*|run\w*|analy\w+|simulat\w*|check|test|heat\w*|hot\w*|thermal|temperature|warm|cool\w*|airflow|air|flow|fan|convection|cfd|strength|strong|structural|stress|drop\w*|load|stiff\w*|hold|holds|surviv\w*|break|3d|voxel|vents?|ventilation|look|looks|degrees|ambient)\b/;
const USE_WORDS = /\b(?:on|off|always|every|for|seconds?|minutes?|hours?|min|hrs?|day|a|continuous\w*|burst|while|use|used|runs?|running|heating|\d+(?:\.\d+)?(?=\s*(?:s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?|days?|times|percent)\b))\b/;

const MADE = new WeakMap(); // the same design is asked for several times for one reply, and is made once
/** The design a sentence would make, or null when it cannot be made. */
function designed(project, ...ops) {
  if (!MADE.has(project)) MADE.set(project, new Map()); const m = MADE.get(project), k = JSON.stringify(ops);
  if (!m.has(k)) { if (m.size > 20) m.clear(); let r = null; try { r = applyOps(project, ops, { actor: 'user' }); } catch (e) { /* the op says why itself */ } m.set(k, r); } const r = m.get(k); return r && r.project;
}
/** { project, log } of ops that were already worked out on this design while the sentence was read, or null. Handed out once: the page goes on to change what it gets. */
export function takeMade(project, ops) { const m = MADE.get(project), k = JSON.stringify(ops), r = m && m.get(k); if (r) m.delete(k); return r || null; }

/** designEnclosure as a try: the same design is asked about several times for one reply (what it refuses, what it raised, what it keeps), and is worked out once. */
const TRIED = new WeakMap();
function tried(project, asm, opts) {
  if (!TRIED.has(project)) TRIED.set(project, new Map()); const m = TRIED.get(project), k = JSON.stringify([asm, Object.entries(opts).sort(([a], [b]) => (a < b ? -1 : 1))]);
  if (!m.has(k)) { if (m.size > 20) m.clear(); try { m.set(k, { out: designEnclosure(project, asm, opts) }); } catch (e) { m.set(k, { e }); } } const r = m.get(k); if (r.e) throw r.e; return r.out;
}

// one thing and a word about it: "a thicker lid", "bigger screws", "make the base stronger"
const THING = '(?:lid|cap|cover|base|bottom|top half|screws?|holes?|bolts?|buttons?|text|labels?|standoffs?|boss(?:es)?|ribs?|leds?|lip|feet|foot|board|pcb|ports?|openings?|connectors?|usb|hdmi|corners?|edges?|logo)', ABOUT = '(?:bigger|larger|smaller|tighter|looser|thinner|slimmer|thicker|thick|thin|stronger|sturdier|stiffer|rugged|robust|sturdy|compact|slim|tiny|small|big|large|roomier|wider|narrower|longer|shorter|taller|smooth|soft|plain|simple|square|curvy)';
function setAside(t0) {
  const away = []; let t = t0;
  for (const re of [new RegExp(`\\b(?:make |keep |get )?(?:the |my |a |an )?${THING}\\s+(?:is |are |to be |should be |even |much |slightly |a (?:bit|little) |\\d+(?:\\.\\d+)? ?mm )*${ABOUT}\\b(?!\\s+(?:${CASE_ANY}))`), new RegExp(`\\b(?:with |make |add |use )?(?:the |a |an |some )?(?:much |slightly |\\d+(?:\\.\\d+)? ?mm )*${ABOUT}\\s+${THING}\\b`), new RegExp(`\\b(?:make |set |keep )?(?:the |my |a )?(?:lid|cap|cover|base|bottom)\\s+(?:to |is |of )*\\d+(?:\\.\\d+)? ?mm(?: \\w+)?`)]) for (let k = 0, m; k < 3 && (m = re.exec(t)); k++) {
    t = t.replace(m[0], ' '); const lid = /\b(?:lid|cap|cover|base|bottom)\b/.test(m[0]);
    away.push({ words: new RegExp(`\\b${THING}\\b`).exec(m[0])[0], why: lid ? `"${m[0].trim()}" was not done. The lid and the base are as thick as the walls. Say "3 mm walls" for both.` : '' });
  }
  return { rest: t, away };
}

/**
 * The corners of a case: { rest, op, say } | { rest, no } | null. "rounded corners", "round the edges 2 mm", "corner radius 5 mm", "sharper corners". A case is a rounded section swept
 * along its length, so its corners are one radius at the top and one at the bottom. Edges said of the lid, or upright ones, stay with the edge tools.
 */
const SHARPEST = 0.5; // mm: a corner of a case is never sharper
function readCorner(t, project) {
  const m = cornerWords(t);
  const near = m && t.slice(...clauseAt(t, m.index, m.index + m.text.length)); // only the words said with the corners count: "a sliding lid, rounded corners" is not about the edges of the lid
  if (!m || /\b(?:vertical|upright)\b/.test(near) || /\b(?:lid|cap|cover)\b/.test(near)) return null;
  const by = changeIn(near), moved = by && (by.how === 'times' || by.how === 'by') && /\b(?:bigger|larger|smaller|more|less|rounder|sharper|increase|decrease|reduce|twice|double|half)\b|%/.test(near) ? by : null; let { rest } = m; if (moved) rest = rest.replace(moved.text, ' ').replace(/\b(?:bigger|larger|smaller|more|less|rounder|sharper|increase|decrease|reduce|as big|as large|by)\b/, ' '); // "corner radius 20 % bigger"
  const st = stationsForAI(project); if (!st) return { rest, say: '' };
  const a = amountIn(m.text), { at, less } = m, keys = /top|upper/.test(at || '') ? ['radius_top_mm'] : /bottom|lower/.test(at || '') ? ['radius_bottom_mm'] : ['radius_bottom_mm', 'radius_top_mm'], now = Math.max(...st.stations.flatMap((q) => keys.map((k) => q[k])));
  const lim = a && changeIn(m.text), held = lim && lim.bound && applyChange(lim, now, 0) === now; if (held) return { rest, no: heldText(`The ${keys.length > 1 ? 'corners' : `${/top/.test(keys[0]) ? 'top' : 'bottom'} corners`} are`, now, lim) };
  const want = moved ? Math.max(SHARPEST, applyChange(moved, now, 0)) : a ? a.mm : less ? (/\bsharper\b|\bless\b/.test(m.text) ? Math.max(SHARPEST, now / 2) : SHARPEST) : /\b(?:rounder|softer|more)\b/.test(m.text) ? now + 1.5 : Math.max(4, now), where = keys.length > 1 ? 'corners' : `${/top/.test(keys[0]) ? 'top' : 'bottom'} corners`;
  if (less && !a && now <= SHARPEST + 0.05) return { rest, no: `The ${where} of the case are as sharp as they can be, ${+now.toFixed(2)} mm.` };
  if (Math.abs(want - now) < 0.05) return { rest, no: `The ${where} of the case are rounded ${+now.toFixed(2)} mm already.${a ? '' : ' For more, say "rounder corners".'}` };
  const fit = cornersThatJoin(project, st.stations, keys, want), op = { op: 'set_enclosure_stations', stations: fit.stations }, most = fit.joint ? `the most ${fit.joint === 'screws' ? 'its screws leave' : 'the joint between the halves has'} room for` : 'the most this case has room for';
  try { applyOps(project, [op], { actor: 'user' }); } catch (e) { return { rest, no: `The ${where} stay at ${+now.toFixed(2)} mm: ${String(e.message || e).replace(/ — .*$/, '').replace(/^set_enclosure_stations /, '')}.` }; }
  const got = Math.max(...op.stations.flatMap((q) => keys.map((k) => q[k]))), short = got < want - 0.05; // what the case has room for, read from the change itself
  if (short && Math.abs(got - now) < 0.05) return { rest, no: `The ${where} are ${+now.toFixed(2)} mm already, ${most}.` };
  return { rest, op, say: `${where} rounded to ${+got.toFixed(2)} mm${short ? `, ${most}` : `${!a && less && want === SHARPEST ? ', the sharpest a case can have' : ''} (was ${+now.toFixed(2)} mm)`}` };
}
const CASE_ANY = 'enclosure|case|casing|housing|box|shell|body';

const CLAMSHELL_WORDS = /\b(?:clam\s*shell|two[- ]part|two[- ]piece|2[- ]part|split (?:case|enclosure|housing|box|shell)|(?:top and bottom|upper and lower|two) halves|screwed together|bolted together)\b/;
const SLEEVE_WORDS = /\b(?:sleeve|one[- ]piece|single[- ]piece|slide[- ]in)\b/;
// E4: the snap-fit (two halves that clip together, no tools) and the sliding lid. Read before the clamshell words: "a two-part snap-fit case" is a snap-fit
const SNAP_WORDS = /\b(?:snap[- ]?fit(?:ted|s)?|snaps|snap(?:s|ped)? (?:together|shut|closed|on)|snap[- ](?:on|lid|top|cover|case)|clips? together|clip[- ]on|clip[- ]together|tool[- ]?free|tool[- ]?less|without (?:any )?tools)\b/;
const SLIDE_WORDS = /\b(?:slid(?:e|ing)[- ](?:lid|top|cover)|(?:lid|top|cover) (?:(?:that|which|to|should|can) )?slides?|slide[- ]top|pencil[- ]box)\b/;

/** E4: the lines of the design log the reply repeats for a snap-fit or a sliding lid (read from the design itself, as the clamshell's note). */
function archNote(project, asm, o) {
  try {
    const { asset, op, ...opts } = o;
    const log = tried(project, asm, opts).log;
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const pick = o.architecture === 'snap' ? log.filter((l) => /^snaps:/.test(l)) : log.filter((l) => /^slide lid: (?:the front wall|prints without support)/.test(l));
    return pick.map((l) => cap(l.replace(/^(?:snaps|slide lid):\s*/, '').replace(/, 1\.5·t·y\/L²/, '')) + '.').join(' ');
  } catch (e) { return ''; }
}

/** The project with the materials a sentence says already set: a snap is sized for its plastic. */
function inPlastic(P, dr) {
  const m = ((dr && dr.ops) || []).filter((o) => o.op === 'set_body_material'); if (!P || !m.length) return null;
  try { return applyOps(P, m, { actor: 'user' }).project; } catch (e) { return null; }
}

/** What the clamshell holds the board with, read from the design itself (so the reply says edge clamps exactly when the build has them). */
function clamshellNote(project, asm, o) {
  try {
    const { asset, op, ...opts } = o;
    const log = tried(project, asm, opts).log;
    const clamps = log.find((l) => /^edge clamps:/.test(l)), screws = log.find((l) => /^screws:/.test(l)), some = log.find((l) => /^holes:/.test(l)), gaps = log.filter((l) => /^clamshell: (?:no screw|the case is [\d.]+ mm wider)/.test(l));
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1), rest = [screws && cap(screws.replace(/^screws:\s*/, '')), some && cap(some.replace(/^holes:\s*/, '')), ...gaps.map((g) => cap(g.replace(/^clamshell:\s*/, '')))].filter(Boolean).map((x) => x + '.').join(' ');
    if (clamps) { const [, why, how] = clamps.match(/^edge clamps:\s*the board(.*), so (it is held.*)$/); return `This board${why}, so it gets edge clamps: ${how}. ${rest}`.trim(); }
    return rest;
  } catch (e) { return ''; }
}

/** localPlan(text, project, { bodies }) -> { ops, run, say, understood }. `bodies`: the built ones, for questions about weight and size. `run` is 'thermal' | 'thermal3d' | 'airflow' | 'structural' | null. */
export function localPlan(text0, project, ctx = {}) {
  if (ctx.nested) return planText(text0, project, ctx);
  const r = plainPlan(heard(inPickedUnit(text0, unitOfProject(project)), project, ctx)); return { ...r, say: sayInUnit(r.say, ((project || {}).settings || {}).units) }; // src/plain-reply.js
}
const NOTHING = /^(?:(?:please|make|keep|get|have|want|it|this|that|the|and|but|with|a|an|be|should|case|box)\b\s*)*$/, without = (r, no) => ({ ...r, understood: true, say: r.ops.length || r.run ? `${r.say.replace(RULED, '')} ${/ was not done:/.test(no) ? '' : 'Not done: '}${no}${RULED}` : `Nothing changed. ${no}${RULED}`, ...(r.ops.length || r.run ? {} : { refused: true }) }), refuse = (say) => ({ ops: [], run: null, say: `Nothing changed. ${say}${RULED}`, understood: true, refused: true });
/** A request with what it turns round read first, and nothing done on half of what was said: a clause whose "no" or "less" no rule heard is left out, and the reply says so (src/turned-words.js). */
/** Words about an opening while there is no case: a case makes the openings, and the part behind one is not what was meant. '' when it is none of that. */
function noOpeningYet(text, project) {
  const t = String(text).toLowerCase(); if (!project || (project.features || []).some((f) => f.type === 'enclosure' && !f.suppressed) || !Object.values(project.assets || {}).some((a) => a && a.kind === 'assembly') || /["“”]|\b(?:design|build|create|generate|compact|wrap|case|enclosure|housing)\b|^\s*(?:what|how|why|which|who|is|are|does|do i)\b/.test(t)) return '';
  const m = /\b(?:close|cover|seal|block|fill|shut|remove|delete|skip|drop|get rid of|take (?:out|away)|open|reopen|restore|enlarge|widen|move|shift|make)\b\s+(?:up\s+)?((?:the|all|every|my|its|an?)\s+)*([^,;]*?)\s*\b(?:openings?|cut-?outs?)\b/.exec(t) || /\b(?:no|needs? no|n.?t need an?|n.?t want an?)\s+(?:hole|opening|cut-?out)s?\b(?:\s+for\s+(?:the )?([^,;.]*))?/.exec(t); if (!m) return '';
  const name = (m.length > 2 ? m[2] : m[1] || '').trim(), what = name && /^[\w -]{2,24}$/.test(name) ? name : 'hdmi'; return `There is no case yet, so there are no openings. Say "design a case", or "design a case with no ${what} opening".`;
}
function heard(text0, project, ctx) {
  const { text: told, no } = turned(text0); if (!ctx.aside && leavesExample(plainWords(sentenceNumbers(told).text || told), project)) { const r = heard(text0, emptyProject(), { ...ctx, bodies: [], aside: true }); return r.start ? { ...r, say: `${r.say.replace(RULED, '')} ${ASIDE}${RULED}` } : r; } // it is about something else: read as in an empty project, where it says the same
  const text = isBox(project) ? told.replace(/^\s*,?\s*(?:please\s+)?(?:close|cover|seal|block|fill)(?:\s+up)?\s+((?:the\s+)?(?:(?!(?:and|or|with)\b)[\w-]+\s+){1,4}?(?:openings?|holes?|cut-?outs?|ports?|slots?))\s*$/i, 'remove $1') : told; if (no && NOTHING.test(text)) return refuse(no);
  const more = text.split(/[,;]|\b(?:and|but|then)\b/).slice(1), early = more.length && (/\d/.test(text) || more.some(asksAt) || !/\b(?:openings?|cut-?outs?)\s*[.!]*$|\b(?:openings|cut-?outs) for\b/i.test(text)) ? '' : noOpeningYet(text, project); if (early) return refuse(early);
  const fresh = planNew(text, project); if (fresh && !ctx.aside) return { ...fresh, say: fresh.say + RULED };
  const other = anotherBoard(text, project); if (other) return { ...refuse(other.say), ...(other.choices.length ? { choices: other.choices } : {}) };
  const seen = new Map(), plan = (x) => { if (!seen.has(x)) seen.set(x, fromStart(x, project, ctx)); return seen.get(x); }, r = plan(text), loose = r.start || !r.ops.some((o) => o.op === 'design_enclosure') ? null : (r.unread || []).find((w) => /^\d+(?:\.\d+)?$/.test(w) && new RegExp(`(?<![\\w.])${w}\\s*(?:mm\\b)?\\s*(?:$|[,;.!]|and\\b|with\\b)`).test(text.toLowerCase())); // "design a case, 60 mm": a size of nothing
  if (loose) return refuse(`What is the ${loose} for? Say it with what it is the size of, like "${loose} mm long" or "2 mm walls".`);
  const deaf = r.start || !(r.ops.length || r.run) ? [] : unheard(plainWords(text), plan); if (!deaf.length) return no ? without(r, no) : r;
  const rest = deaf.reduce((t, c) => leaveOut(t, c.t), text), why = `${[...(no ? [no] : []), `${deaf.map((c) => `"${c.t}"`).join(' and ')} was not done: say what you want in its place.`].join(' ')}`;
  return NOTHING.test(rest) || rest === text ? refuse(why) : without(plan(rest), why);
}
/** An empty project first gets what the request is about (the built-in board, a box of the size it says); what cannot be begun is answered with the ways to begin. */
function fromStart(text0, project, ctx) {
  const minus = readMinus(text0), text = minus.text; if (minus.no && !text) return { ops: [], run: null, say: `Nothing changed. ${minus.no}${RULED}`, understood: true, refused: true };
  if (minus.no) { const r = fromStart(text, project, ctx); return { ...r, understood: true, say: r.ops.length || r.run ? `${r.say.replace(RULED, '')} Not done: ${minus.no}${RULED}` : `Nothing changed. ${minus.no}${RULED}` }; }
  if (!nothingYet(project)) { // the board that is here, called by its name
    const r = planText(namesStarter(text) && Object.values((project && project.assets) || {}).some((a) => a && a.starter) && !/["“”]|\brename\b|^\s*(?:how|what|is|are|does|why|which)\b/i.test(text) ? withoutStarter(text) : text, project, ctx);
    const shape = !r.understood && !r.ops.length && isExample(project) && drawnSay(text); if (shape) return { ops: [], run: null, say: shape.say + RULED, understood: false, refused: true, choices: shape.choices };
    return r.ops.some((o) => o.op === 'design_enclosure') && saysMine(text, project) ? { ...r, say: `${r.say.replace(RULED, '')} ${OWN_BOARD}${RULED}` } : r;
  }
  const st = (ctx.aside && namesStarter(text) ? null : planStart(plainWords(sentenceNumbers(text).text || text), project, (rest, P) => planText(rest, P, ctx))) || planNew(text, project, !!ctx.aside); if (st) return { ...st, say: st.say.includes(RULED) ? st.say : st.say + RULED };
  const r = planText(text, project, ctx); if (r.ops.length || r.run && !/\b(?:run|heat|airflow|strength|analy\w+)\b/.test(text) || r.understood && readSentence(text).question || /^I could not tell/.test(r.say)) return r;
  if (TOOL.test(text) && !r.understood && !/found nothing to do/.test(r.say)) return { ...r, refused: true, choices: waysFor(text) }; // "extrude it" with no sketch: the tool says what it needs
  const { say, choices } = startSay(text); return { ops: [], run: null, say: `${say}${RULED}`, understood: false, refused: true, choices };
}
function planText(text0, project, ctx) {
  const num = sentenceNumbers(text0); if (num.ask) return { ops: [], run: null, say: `${num.ask} Nothing changed.${RULED}`, understood: true };
  const ask = ctx.nested ? { text: num.text } : everydayAsk(plainWords(num.text), project); if (ask.say) return { ops: [], run: null, say: `Nothing changed. ${ask.say}${RULED}`, understood: true };
  const button = ctx.nested ? null : buttonFor(ask.text, nothingYet(project) ? null : project); if (button) return { ops: [], run: null, say: button.say + RULED, understood: true, answer: true, choices: button.choices };
  if (!ctx.nested && project && !(project.features || []).length && !nothingYet(project) && !Object.values(project.assets || {}).some((a) => a && a.kind === 'assembly') && /\b(?:box|case|enclosure|housing|it|lighter|plastic|mm|bigger|smaller|walls?|lid)\b/i.test(ask.text)) return { ops: [], run: null, say: `Nothing changed. Nothing is left in this project. Undo brings back what was deleted. For a box, choose New project and say "box 100 x 60 x 30 mm".${RULED}`, understood: true, refused: true };
  const how = ctx.nested ? null : askedHow(ask.text); if (how) { const r = planText(how, project, { ...ctx, sizes: null }); if (r.ops.length) return { ops: [], run: null, say: `Say "${how}" and Forge does it.${RULED}`, understood: true, answer: true }; if (r.refused || r.understood && !r.run) return { ...r, answer: true, run: null }; }
  const wish = ctx.nested ? null : readWish(ask.text, project); if (wish && !wish.text) return { ops: [], run: null, say: wish.say ? `Nothing changed. ${wish.say}${RULED}` : `Nothing changed, as you asked.${RULED}`, understood: true, ...(wish.say ? { refused: true } : {}) };
  if (wish) { const r = planText(wish.text, project, { ...ctx, sizes: null, wished: true }); return wish.note ? { ...r, say: r.say.includes(RULED) ? r.say.replace(RULED, ` ${wish.note}${RULED}`) : `${r.say} ${wish.note}` } : r; }
  const caps = /^(\s*(?:please\s+)?)(?:put|add|print)\s+(?!(?:USB|HDMI|LED|PCB|SD|GPIO|DC|IC|M\d|RJ\d+)\b)([A-Z][A-Z\d][A-Z\d .:-]*?)(\s+on(?:to)?\s+(?:the|it)\b.*)$/.exec(ask.text); if (caps && !ctx.nested) return planText(`${caps[1]}engrave ${caps[2]}${caps[3]}`, project, ctx); // "put GARAGE on the lid": words in capitals are to be read
  const text = ask.text.replace(/\bsnap[- ]on(?=[- ](?:lid|cover|cap|top|case|enclosure|housing)\b)/gi, 'snap-fit'); // 2,5 mm is 2.5 mm; a snap-on lid is a snap fit, nothing on a lid
  const faced = ctx.nested ? null : planFace(text, project); if (faced) return faced;
  const own = ctx.nested ? { text } : whose(text, project, /\b(?:board|pcb|circuit)\b/i.test(text) ? withCase(project) : project); if (own.ask) return { ops: [], run: null, say: `Nothing changed. ${own.ask}${RULED}`, understood: true };
  if (!ctx.sizes && project) ctx = { ...ctx, sizes: readSizes(inMm(own.text.toLowerCase()), project, { single: !compactState(project) && !isBox(project) && madeBodies(project).size > 0 }) };
  const heat = ctx.nested ? own : shareWatts(own.text, project); if (heat.ask) return { ops: [], run: null, say: `Nothing changed. ${heat.ask}${RULED}`, understood: true, refused: true };
  let r = planAll(heat.text, project, ctx); if (!ctx.nested && r.say) r = { ...r, say: typed(r.say, num.text).replace(/^Designed a fitted enclosure \((?:default settings|with what you set)\)\. (?:Kept: [^]*?\. )?(?=Designed a fitted enclosure)/, '') }; // two clauses, one case
  if (!ctx.nested && project) r = { ...r, ops: roundClosed(project, r.ops || []) };
  if (!ctx.nested && project && (r.ops || []).some((o) => o.op === 'set_condition' && o.list === 'heat')) { const P = designed(project, ...r.ops), sum = P ? heatSum(P) : ''; if (sum) r = { ...r, say: r.say.includes(RULED) ? r.say.replace(RULED, ` ${sum}${RULED}`) : `${r.say} ${sum}` }; }
  if (ctx.nested || !project || !(r.ops || []).some((o) => RESIZES.has(o.op))) return r;
  const P = designed(project, ...r.ops), note = P ? depthText(project, P) : '';
  return note && !r.say.includes(note) ? { ...r, say: r.say.includes(RULED) ? r.say.replace(RULED, ` ${note}${RULED}`) : `${r.say} ${note}` } : r;
}
/** A port that is closed in the sentence that asks for the case: the wall goes round that connector now, so the case is made with it closed, where that makes another one. */
function roundClosed(project, ops) {
  const d = ops.findIndex((o) => o.op === 'design_enclosure'); if (d < 0 || ops.findLastIndex((o) => o.op === 'set_port' && o.remove) < d) return ops;
  const again = { op: 'design_enclosure', asset: ops[d].asset }, P = designed(project, ...ops), Q = P && designed(project, ...ops, again), size = (X) => JSON.stringify((X.features.find((f) => f.type === 'enclosure' && !f.suppressed) || { spec: {} }).spec.stations); return Q && size(Q) !== size(P) ? [...ops, again] : ops;
}
/** The project with its first case, when an imported board has none yet: only then the size of the board is known. */
function withCase(P) {
  if (!P || compactState(P)) return P; const asset = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'); return (asset && designed(P, { op: 'design_enclosure', asset })) || P;
}
/** The ops that can move a wall away from the connectors behind it. */
const RESIZES = new Set(['set_enclosure_stations', 'design_enclosure', 'set_param', 'update_feature', 'set_port', 'set_part_clearance', 'set_pcb_component']);
function planAll(text, project, ctx = {}) {
  if (!hasTemplates()) return basePlan(text, project, ctx); // no template or style pack installed: exactly the rules there were before E8
  const pt = planTemplates(text, project); if (!pt) return basePlan(text, project, ctx);
  // E8: the words of an installed template or style pack. The rest of the request is read as before; generic words ("add it to the case")
  // do not redesign an enclosure that is already there.
  const enc = ((project && project.features) || []).some((f) => f.type === 'enclosure' && !f.suppressed);
  const asm = Object.keys((project && project.assets) || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  const rest = enc ? pt.rest.replace(/\b(?:enclosure|case|housing|box|shell|design|make|build|add|put|give|fit|mount(?:ed|ing)?|attach|with|to|on|onto|under|for|the|a|an|it|this|please|and|style|look|pack)\b/g, ' ') : pt.rest;
  const r = rest.trim() ? basePlan(rest, project, ctx) : { ops: [], understood: false, say: '', run: null };
  const ops = r.understood ? [...r.ops] : [];
  const needsEnc = pt.ops.some((o) => o.op === 'apply_template' || o.op === 'apply_style');
  if (needsEnc && !enc && !ops.some((o) => o.op === 'design_enclosure')) {
    if (!asm) return { ops: [], run: null, say: `${pt.said.join(', ')} goes on an enclosure: import a board first (Import, PCB assembly).${RULED}`, understood: true };
    ops.push({ op: 'design_enclosure', asset: asm });
  }
  ops.push(...pt.ops);
  const did = pt.ops.every((o) => o.op === 'remove_template' || o.op === 'remove_style') ? `Taken off: ${pt.said.join(', ').replace(/^no /, '').replace(/, no /g, ', ')}.` : `Added ${pt.said.join(', ')}.`;
  const say = r.asked && !r.ops.length ? `${did} Not done: ${r.asked}${RULED}` : r.understood && r.say ? r.say.replace(RULED, ` ${did}${RULED}`) : `${!enc && ops[0] && ops[0].op === 'design_enclosure' ? 'Designed a fitted enclosure (default settings). ' : ''}${did}${RULED}`;
  return { ops, run: r.understood ? r.run : null, say, understood: true };
}

/** What a design builds another way than it was asked: { wall: the wall it gets, notes: [sentences] }. */
function builtAs(project, asm, o) {
  try { const { asset, op, ...opts } = o, s = tried(project, asm, opts).summary; return { wall: s.wall, notes: s.raised.map((l) => l[0].toUpperCase() + l.slice(1) + '.') }; } catch (e) { return { wall: null, notes: [] }; }
}
/** What this board or body cannot be made as ("a tapered body cannot take a lid that slides"): { keys: the options to leave out, text } | null. The rest of the request is still done. */
function refusedBy(project, asm, o) {
  const { asset, op, ...opts } = o; if (!opts.architecture && !opts.style) return null; void op;
  const fails = (x) => { try { tried(project, asm, x); return ''; } catch (e) { return String(e.message || e); } }, why = fails(opts); if (!why) return null;
  const keys = [['architecture'], ['style'], ['architecture', 'style']].find((l) => l.every((k) => opts[k]) && !fails(Object.fromEntries(Object.entries(opts).filter(([k]) => !l.includes(k))))); if (!keys) return null;
  const words = { snap: 'It was not made a snap-fit', slide: 'It got no sliding lid', clamshell: 'It was not made a clamshell', sleeve: 'It was not made one piece', bullet: 'The body was not tapered', organic: 'The body was not made organic', cell: 'It got no pattern', monolith: 'The body was not made plain' };
  return { keys, text: `${keys.map((k) => words[opts[k]]).join('. ')}: ${why.replace(/^[\w -]+:\s*/, '')}.` };
}
/** What a design would keep of a person's own settings and what it would replace, as notes for the reply. */
function keptNote(project, asm, o, typed = { wall: true, clearance: true }) {
  try {
    const { asset, op, ...opts } = o; if (opts.compact >= 1) for (const k of ['wall', 'clearance']) if (!typed[k]) delete opts[k]; // the level's own numbers, not asked for by name
    const { kept: all, dropped, moved, lost } = tried(project, asm, opts).summary, kept = all.filter((l) => !(typed.size && /^the case [\d.]+ mm/.test(l)) && !(typed.corner && new RegExp(`^(?:${typed.corner}) corners rounded`).test(l))), out = [];
    if (dropped.length) out.push(`Replaced: ${dropped.join('; ')}.`); if (kept.length) out.push(`Kept: ${kept.join('; ')}.`);
    if (moved.length) out.push(`Moved with the case: ${quoted(moved)}.`); if (lost.length) out.push(`Check ${lost.map((l) => `"${l.name}": ${l.why}`).join('; ')}.`);
    return out.join(' ');
  } catch (e) { return ''; }
}
/** What a case made again with nothing said comes out as: its walls and its plastic, or "default settings" for a first one. */
function asIs(project, asm, o) {
  const mats = [...new Set(caseBodies(project).map((n) => ((project.bodies || {})[n] || {}).material).filter(Boolean))], b = compactState(project) ? builtAs(project, asm, o) : {};
  return [b.wall != null && `${b.wall} mm walls`, ...mats.map((m) => materialName(m))].filter(Boolean).join(', ') || 'default settings';
}
const quoted = (l) => l.map((x) => `"${x}"`).join(', ');

// ───────── a sentence can hold several requests: each is read by itself, on the design the ones before it left
const TOOL = /\b(?:sketch|draw|extrude|revolve|lathe|loft|sweep|hollow|combine|union|merge|subtract|intersect|mirror|array|align|stack)\b|^pattern (?:the|it|this)\b|^(?:round|fillet|chamfer|bevel)\b/i, OWN = /^(?:please\s+)?(?:delete|remove|get rid of|discard|scrap|take|turn off|switch off|leave out|skip|ignore|omit|rename|move|nudge|shift|hide|show|unhide|engrave|emboss|write|label|tag|mark|close|open|seal|reopen|restore|add an? (?:button|light))\b/i, WATTS = /^(?:the |my )?[\w -]+? (?:draws?|uses?|consumes?|dissipates?|gives? off)\s+(?:about )?[\d.]+\s*(?:mw|w|watts?|milliwatts?)\b/i;
const kindOf = (c) => (TOOL.test(c) ? 'tool' : OWN.test(c) ? 'own' : WATTS.test(c) ? 'watts' : 'general');
/** The requests of a sentence, neighbours of one kind kept together where they are read together ("sketch a circle and extrude it", "compact, 2 mm walls"). */
function requests(text) {
  const out = [];
  for (const c of splitRequests(text)) { const last = out[out.length - 1], k = last && last.k === 'tool' && /\b(?:sketch|draw)\b/i.test(last.t) && /^(?:then )?(?:cut|pocket)\b/i.test(c) ? 'tool' : kindOf(c); if (last && last.k === k && (k === 'tool' || k === 'general')) last.t += (k === 'tool' ? ' and ' : ', ') + c; else out.push({ k, t: c }); }
  return out;
}
const SHAPED = /\b(?:bullet|tapered|snout|streamlin\w*|aerodynamic|organic|smooth|flowing|rounded|curvy|sculpted|plain|simple|clean|straight|monolith|boxy|square|honeycomb|cells?|cell pattern|hex(?:agonal)?|voronoi|lattice|patterned|textured)\s+(?:body|nose|shape|form|outline|style|look)\b/;
const noThing = (m) => m.replace(/\s+(?:body|nose|shape|form|outline)$/, ' '); // "bullet nose": the look is what counts
const PART_OP = /^(?:delete_part|set_part_role|rename_part|move_part|restore_part)$/;

/** Vents in the top or the bottom alone: the rest of the sentence first, then the one row, in the same step. null when the sentence does not say so, or when a row only has to go. */
function oneSided(text, project, ctx) {
  const asm = project && Object.keys(project.assets || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly'), v = asm && !readSentence(text).question ? oneVentSide(text) : null; if (!v) return null;
  const has = !!compactState(project), rest = new RegExp(`^(?:(?:an?|the|my|design|make|build|create|give|me|please|new|i|want|need|fitted)\\s+)*(?:${CASE_ANY})$`, 'i').test(v.rest) ? '' : v.rest;
  if (has && autoRows(project).some((r) => r.key === (v.on === 'top' ? 'top' : 'low') && !r.f.suppressed)) { const asked = [rest, `vents only on the ${v.on}`].filter(Boolean).join(', '); return asked === text ? null : basePlan(asked, project, ctx); } // the other row is taken away, as for any clause
  const r = basePlan(rest || (has ? '' : 'design an enclosure'), project, ctx), at = r.ops.findIndex((o) => o.op === 'design_enclosure'), design = { ...(at < 0 ? { op: 'design_enclosure', asset: asm } : r.ops[at]), vents_on: v.on }, ops = at < 0 ? [...r.ops, design] : r.ops.map((o, i) => (i === at ? design : o));
  try { applyOps(project, ops, { actor: 'user' }); } catch (e) { const why = String(e.message || e); return { ...r, say: (r.say || '').replace(RULED, '') + ` Not done: ${why.replace(/^[\w ]+: /, '')}.${RULED}` }; }
  const said = `Vents in the ${v.on} only.`; return { ...r, ops, understood: true, refused: false, say: r.ops.length ? (r.say.includes(RULED) ? r.say.replace(RULED, ` ${said}${RULED}`) : `${r.say} ${said}`) : `Done: vents in the ${v.on} only.${RULED}` };
}
function basePlan(text, project, ctx = {}) {
  const sided = oneSided(text, project, ctx); if (sided) return sided;
  const no = new Map(), away = (c) => { if (!no.has(c)) no.set(c, project ? askedAway(c, project) : null); return no.get(c); };
  const sen = readSentence(text, (c) => !!away(c)), read = sen.dropped.map((c) => [c, away(c.trim())]);
  const cs0 = sen.dropped.length && sen.text && project ? compactState(project) : null, hold = cs0 ? [[/\b(?:walls?|thickness)\b/, `${cs0.wall} mm walls`], [/\b(?:clearance|gaps?|spacing)\b/, `${cs0.clearance} mm clearance`], ...(/screw/.test(cs0.feature.cap || '') ? [[/\bscrews?\b/, 'with screws']] : [])].filter(([re]) => COMPACT_ANY.test(sen.text) && !re.test(sen.text) && sen.dropped.some((c) => /\b(?:keep|leave|retain|preserve|maintain|stays?|same)\b/.test(c) && re.test(c))) : [];
  const asks = read.filter(([c]) => !hold.some(([re]) => re.test(c))).map(([, x]) => (x ? x.ask || (sen.text && x.design) : null)).filter(Boolean), hints = read.map(([, x]) => x && x.note).filter(Boolean), dropped = read.filter(([c]) => !hold.some(([re]) => re.test(c))).filter(([, x]) => !x || !x.ask && !x.note && !(sen.text && x.design)).map(([c]) => c); // "don't use screws" on a case that has them asks for them to go
  asks.push(...hold.map(([, say]) => say)); // "smaller, but keep the walls": a tighter case thins them, so the number they have is asked for
  if (sen.dropped.length && !sen.text && !asks.length) return { ops: [], run: null, say: `Nothing changed${hints.length ? `. ${hints.join(' ')}` : ', as you asked.'}${!hints.length && sen.dropped.some((c) => COLOUR_SAID.test(c)) ? ' For another colour, say it like "make it black".' : ''}${RULED}`, understood: true };
  const tail = (dropped.length ? ` Not used: ${quoted(dropped)}: rules only read what to change.` : '') + hints.map((x) => ` ${x}`).join('');
  const said0 = sen.dropped.length ? [sen.text, ...asks].filter(Boolean).join(', ') : String(text || ''), body = project && !sen.question && /\bvents?\b|\bair ?holes?\b/i.test(said0) ? said0.replace(/\s+(?:with no|without)\s+(?=(?:any |the )?(?:vents?|air ?holes?)\s+(?:on|in|at)\s)/i, compactState(project) ? ', no ' : '$&').split(/(\s*[,;]\s*|\s+(?:and|but)\s+)/).map((c) => (ventSides(c.trim().toLowerCase().replace(/[.!]+$/, ''), project) || {}).ask || c).join('') : said0, list = sen.question || !project ? [] : requests(body.replace(/^\s+|[\s.!]+$/g, ''));
  if (asks.length) sen.text = body;
  const r = askFirst(list.length > 1 ? readSeveral(list, body, project, sen, ctx) : readPlan(body, project, sen, ctx), body, project, sen, ctx);
  if (tail) r.say = r.say.includes(RULED) ? r.say.replace(RULED, tail + RULED) : r.say + tail;
  return r;
}
/** A plan that would act on a wish whose deciding word nobody understood: that wish is asked about, and the others are still done. */
function askFirst(r, body, project, sen, ctx) {
  if (sen.question || !project || !(r.run || r.ops.some((o) => o.op === 'design_enclosure'))) return r;
  const hasCase = !!compactState(project); if (!hasCase && !r.run || r.unread && !r.unread.length && !r.asks && !onePlace(body)) return r; // every word was used
  const list = wishes(body), doubts = [], keep = [];
  for (const w of list) { const one = list.length > 1 ? readPlan(w.t, project, { ...sen, text: w.t.toLowerCase() }, ctx) : r, d = doubtOf(w.t, one, hasCase); if (d) doubts.push(askBack(w.t, d, quoted)); else keep.push(w); }
  if (!doubts.length) return r;
  const rest = keep.length ? basePlan(joined(keep), project, ctx) : null, asks = doubts.join(' ');
  if (!rest || !(rest.ops.length || rest.run)) return { ops: [], run: null, say: `Nothing changed. ${asks}${RULED}`, understood: true, asked: asks };
  return { ...rest, say: rest.say.replace(RULED, ` Not done: ${asks}${RULED}`), asked: asks };
}
function readSeveral(list, body, project, sen, ctx) {
  const try1 = (c, P) => readPlan(c.t, P, { ...sen, text: c.t.toLowerCase() }, ctx), apply = (P, ops) => designed(P, ...ops);
  for (const c of list) c.part = c.k === 'own' && (() => { const r = try1(c, project); return r.ops.length > 0 && PART_OP.test(r.ops[0].op); })(); // what is on the board is settled before the case is made round it
  const hasCase = (project.features || []).some((f) => f.type === 'enclosure' && !f.suppressed), order = hasCase ? list : [...list.filter((c) => c.part), ...list.filter((c) => !c.part)];
  let P = project, run = null, any = false; const ops = [], says = [], missed = [], ids = new Set((project.features || []).map((f) => f.id));
  for (const c of order) {
    const r = try1(c, P);
    if (!r.understood && !r.ops.length) { missed.push(c.t); if (!/(?:simple|own) rules/.test(r.say)) says.push(r.say); continue; }
    any = true; const late = r.ops.some((o) => o.id && /_feature$/.test(o.op) && !ids.has(o.id)), Q = r.ops.length && !late ? apply(P, r.ops) : P;
    if (late || !Q) { says.push(`"${c.t}" was not done: say it again now that the rest is there.`); continue; } // it changes a step that this very sentence makes
    if (r.ops.some((o) => o.op === 'design_enclosure')) for (let i = ops.length - 1; i >= 0; i--) if (ops[i].op === 'design_enclosure' && Object.keys(ops[i]).every((k) => k === 'op' || k === 'asset')) ops.splice(i, 1); // one design round the parts is enough
    P = Q; ops.push(...r.ops); run = r.run || run; says.push(r.say);
  }
  if (!any) return readPlan(body, project, sen, ctx);
  const say = [...says.map((x) => x.replace(/ ?\(Read by rules: no AI model was used\.\)/, '').trim()).map((x) => (ops.length ? x.replace(/^Nothing changed\.\s+(?=\S)/, 'Not done: ') : x)), ...(missed.length ? [`Not used: ${quoted(missed)}.`] : [])].filter(Boolean);
  return { ops, run, say: say.join(' ') + RULED, understood: true };
}

function readPlan(text, project, sen, ctx) {
  // ORGANIC: towers, canopies, pavilions and edits of them (src/organic-ai.js). With an imported assembly in the project and no tower-like noun, "organic", "flowing" and
  // "smooth" are about the body wrapped around it (the organic enclosure style below), not a new sculpture.
  const lt = project && !sen.question ? planLetters(text, project) : null; if (lt) return lt;
  const hasAsm = !!project && Object.values(project.assets || {}).some((a) => a && a.kind === 'assembly'), hasOrgF = !!project && (project.features || []).some((f) => ORGANIC_TYPES[f.type]);
  const og = hasAsm && !hasOrgF && !/\b(tower|skyscraper|spire|canopy|pavilion|bridge|wave wall|undulating wall|flowing wall|curved wall|vessel|vase)s?\b/.test(String(text || '').toLowerCase()) ? null : organicPlan(text, project); if (og) return og;
  const rn = /^\s*rename\s+(?:the\s+)?(?:body\s+)?(.+?)\s+(?:to|as)\s+["']?(.+?)["']?\s*[.!]?\s*$/i.exec(text), rb = rn && project && findPartIn(project, rn[1]).none && bodyCalled(project, rn[1].replace(/^["']|["']$/g, ''));
  if (rb) return { ops: [{ op: 'rename_body', body: rb, to: rn[2] }], run: null, say: `Renamed ${rb} to ${rn[2]}.${RULED}`, understood: true };
  const asm = Object.keys((project && project.assets) || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  const low = inCelsius(inMm(String(text || '').toLowerCase()).replace(/\b(?:please|kindly|thanks|thank you)\b/g, ' ').replace(new RegExp(`^\\s*(?:go|switch|swap|change|convert|turn|make)(?: (?:it|this|that|the (?:${CASE_ANY})))?(?: back)? (?:in)?to (?=(?:an? )?(?:${SNAP_WORDS.source}|${SLIDE_WORDS.source}|${CLAMSHELL_WORDS.source}|${SLEEVE_WORDS.source}))`), 'use ').replace(/^\s*(?:go|switch|swap|change|convert)(?: it)?(?: back)? to\b/, 'use').replace(/\bhot (?=pink|magenta)/, '').replace(/^\s*drop (?=(?:the|that|this|its|all) (?:lid|cap|cover|screws?|vents?|slots?|pattern|honeycomb|texture|logo|label|text|feet|foot|mounts?|ribs?|holes?|bosses|buttons?|colou?r)\b)/, 'remove ')
    .replace(/\b(?:bigger|larger|big|large|coarser) (cells|honeycomb|pattern)\b|\b(cells|honeycomb|pattern) (?:bigger|larger|coarser)\b/, (m, a, b) => `${a || b} coarse`).replace(/\b(?:smaller|finer|denser|small|tighter) (cells|honeycomb|pattern)\b|\b(cells|honeycomb|pattern) (?:smaller|finer|denser|tighter)\b/, (m, a, b) => `${a || b} dense`)), firstWords = sen.question ? low : inMm(readSentence(low).text), focusOf = ctx.nested ? null : (x, f, P) => planFocus(x, f, P, { bodies: ctx.bodies, nested: true });
  const posts = !sen.question && project && aboutPosts(low, project), nc = !posts && !sen.question && !asm && project && madeBodies(project).size ? planNoCase(firstWords, project, ctx.sizes, ctx.bodies) : null;
  if (nc && nc.rewrite) return readPlan(nc.rewrite, project, { ...sen, text: nc.rewrite }, ctx); if (nc) { // the rest of the sentence is still read
    const rest = nc.clause ? firstWords.replace(nc.clause, ' ').replace(/^(?:\s|,|and\b|with\b|then\b|but\b)+|(?:\s|,|\band|\bwith|\bthen|\bbut)+$/g, '').trim() : '', more = /[a-z]/.test(rest) ? readPlan(rest, project, { ...sen, text: rest }, ctx) : null, body = more && more.say.replace(RULED, '').replace(/^Nothing changed[.:]\s*/, '');
    return { ...nc, ...(more && (more.ops.length || more.run) ? { ops: more.ops, run: more.run, refused: false } : {}), say: `${more && (more.ops.length || more.run) ? `${body} Not done: ${nc.say}` : `Nothing changed. ${nc.say}${more && !/^(?:The simple rules|Forge's own rules)/.test(body) ? ` ${body}` : more ? ` Not used: "${rest}".` : ''}`}${RULED}` };
  }
  const rw = planRoles(text, project); if (rw) return rw; // leave out / sticks out / inside / old case for a family or a part (src/role-words.js)
  const pm = planMeaning(text, project); if (pm) return pm; // E7: "tag J1 as USB-C", "add a button over SW1", "label J1 USB" (src/meaning-words.js)
  const rm = !posts && !sen.question && project && !(isBox(project) && BOARD_GONE.test(firstWords)) ? planRemove(firstWords, project, { inCase: caseBodies(project) }) : null; // what is named to be taken away, and nothing near it (src/remove-words.js)
  if (rm && rm.rewrite) return readPlan(rm.rewrite, project, { ...sen, text: rm.rewrite }, ctx);
  if (rm) return { ops: rm.ops.map((o) => (o.op === 'design_enclosure' ? { asset: asm, ...o } : o)), run: null, say: `${rm.said.length ? `Done: ${rm.said.join(', ')}. ` : rm.ops.length ? '' : /^Nothing/.test(rm.notes[0] || '') ? '' : 'Nothing changed. '}${rm.notes.join(' ')}`.trim() + RULED, understood: true };
  const bx = !sen.question && project ? planBox(low, project, ctx.sizes) : null;
  if (bx && bx.ask) return { ...refuse(bx.ask), ...(bx.choices.length ? { choices: bx.choices } : {}) };
  if (bx) { // its sizes are parameters; a colour or a material beside them is read as for any body
    const d = bx.rest ? planDirect(bx.rest, bx.project, { bodies: ctx.bodies, sizes: ctx.sizes }) : null, more = d ? d.ops : [], left = unreadWords(d ? d.rest : bx.rest, NEUTRAL), said = [...bx.said, ...(d ? d.said : [])], notes = [...bx.notes, ...(d ? d.notes : []), ...(left.length ? [`Not used: ${quoted(left)}.`] : [])];
    return { ops: [...bx.ops, ...more], run: null, say: `${!said.length ? 'Nothing changed.' : bx.ops.length || more.length ? `Done: ${said.join(', ')}.` : `Nothing changed: ${said.join(', ')}.`}${notes.length ? ' ' + notes.join(' ') : ''}${RULED}`, understood: true };
  }
  const pw = planParts(text, project); if (pw) return pw; // delete / hide / move / rename a part of the imported assembly (src/part-words.js)
  const cs = project ? compactState(project) : null, wantsCase = has(low, CASE_WORDS) || [SLIDE_WORDS, SLEEVE_WORDS, SNAP_WORDS, CLAMSHELL_WORDS].some((re) => has(low, re)) || has(low, /\b(?:vents?|vent slots?|ventilation|air holes?)\b/) && !has(low, /\b(?:run|analy\w+|simulat\w+|check|test|flow|airflow|how)\b/); // "vents, black": what only a case can have
  const corner = asm && (cs || wantsCase || !madeBodies(project).size) ? readCorner(low, project) : null; // the corners of a case are part of its section, not a step on top of it
  const tl = corner && !has(corner.rest, TOOL) ? null : planTools(text, project, { bodies: ctx.bodies }); if (tl) return { ops: tl.ops, run: null, say: tl.say + RULED, understood: tl.understood };

  // no case yet, and the sentence asks for one: it is designed first, then the rest of the sentence is read on it ("a red snap-fit case", "a case that is 80 mm long")
  const onto = has(low, /^\s*(?:add|put|attach|install|fit|mount|fix)\b/) && has(low, /\b(?:to|on|onto|in|into|for) (?:the|my|it)\b/) && !has(low, /\b(?:design|build|create|generate|make)\b/); // "put feet on the case" asks for feet, not for a case
  const shaped = has(low, SHAPED) || has(low, /^\s*(?:an?\s+)?(?:bullet|tapered|streamlined|aerodynamic|boxy)\s*$/); // "tapered body", "boxy shape": the case, by the look it should have
  const design0 = asm && !cs && !onto && !sen.question && (wantsCase || shaped || has(low, COMPACT_ANY) || (readWall(low, null) || {}).wall) && !has(low, /^\s*(?:run|analy[sz]e|how hot)/);
  const base = design0 ? designed(project, { op: 'design_enclosure', asset: asm }) : project, now = compactState(base || {}) || cs;
  if (corner && !cs && !design0) corner.no = 'There is no case yet, so no corners were rounded.';
  if (corner && corner.no && !corner.rest.trim()) return { ops: [], run: null, say: `Nothing changed. ${corner.no}${RULED}`, understood: true };
  // the wall and the space round the parts are read first, so their numbers are never taken for a size of the case
  let t = corner ? corner.rest : low; const early = [], after = []; let wall = null, clr = null, whole = false, screwsAsked = 0;
  if (!sen.question) {
    if (asm && (/\bm\d(?:\.\d)?\s+(?:screws|bolts)\b/.test(t) || CLAMSHELL_WORDS.test(low))) t = t.replace(/(?<![\w.])(\d+|two|three|four|six|eight)\s+(?:x\s+)?(?=(?:m\d(?:\.\d)?\s+)?(?:screws|bolts)\b)/, (m, n) => { screwsAsked = { two: 2, three: 3, four: 4, six: 6, eight: 8 }[n] || +n; return ''; }); // how many is the case's own matter: it is said when it comes out otherwise
    if (now) { const w = readWall(t, cs ? cs.wall : null); if (w) { t = w.rest; if (w.no) early.push(w.no); else { wall = w.wall; whole = true; } } }
    for (let k = 0; k < 2 && now; k++) { const g = readGap(t, cs ? cs.clearance : null, base); if (!g) break; t = g.rest; if (g.no) early.push(g.no); else if (g.gap != null) { clr = g.gap; whole = true; } else after.push(g); }
  }
  const dr0 = base ? planDirect(t, base, { bodies: ctx.bodies, sizes: ctx.sizes, focus: focusOf, question: sen.question, fresh: !!design0 }) : null;
  if (dr0 && dr0.doubt) { const ways = sizeWays(dr0.doubt, low); return { ...refuse(dr0.doubt.ask), ...(ways.length ? { choices: ways } : {}) }; }
  if (dr0 && dr0.answer) return { ops: [], run: null, say: dr0.answer + RULED, understood: true };
  let dr = dr0; const asSaid = t; if (dr) t = ` ${dr.rest} `;
  const apart = cs || design0 ? setAside(t) : { rest: t, away: [] }; t = apart.rest; // "a thicker lid", "bigger screws": said of one thing, so never done to the whole case
  early.push(...apart.away.map((x) => x.why).filter(Boolean));
  let lead = ''; const out = [], ops = [], said = [], notes = [...early], read = []; // read: the pieces of the sentence a rule has used
  const num = (s, re) => { const m = s.match(re); if (m) read.push(m[0]); return m ? parseFloat(m[1]) : null; }, use = (re) => { const all = t.match(new RegExp(re.source, 'g')) || []; read.push(...all); return all.length > 0; };
  let run = dr ? dr.run : null, floorMsg = '', remade = null; // remade: the case made again only for its snaps

  const typed = { wall: wall != null, clearance: clr != null, size: !!dr && dr.ops.some((x) => x.op === 'set_enclosure_stations'), corner: corner && corner.op ? (/^(top|bottom) /.exec(corner.say) || ['', 'top|bottom'])[1] : '' }; // what the sentence sets itself is not "kept"
  const THIN = /\b(?:thinner|thin|slimmer|thinnest|minimum)\s+walls?\b/, thinWalls = !!cs && THIN.test(t);
  const hasNeg = !!cs && /\b(?:without|no)\s+(?:the\s+|a\s+|an\s+|any\s+)?[a-z0-9]/.test(t);
  const lever = !!cs && (wall != null || clr != null || thinWalls);
  const closes = [[SNAP_WORDS, 'snap'], [SLIDE_WORDS, 'slide'], [CLAMSHELL_WORDS, 'clamshell'], [SLEEVE_WORDS, 'sleeve']].find(([re]) => has(t, re)), rc = readCompact(thinWalls ? t.replace(THIN, ' ') : t, project, { other: !!closes && !!cs && closes[1] !== cs.arch }); // the compaction words, read against the enclosure there is now (src/compact-words.js: the one list both tests use)
  const baseWords = shaped || has(t, /\b(enclosure|case|housing|box|shell|design|make|build|fit(ted)?|rugged|tough|sturdy|style|pattern|honeycomb|texture|organic|smooth|flowing|blobby|rounded)\b/) || has(t, CLAMSHELL_WORDS) || has(t, SNAP_WORDS) || has(t, SLIDE_WORDS); // "two halves, screwed together" (or "clips together", "sliding lid") asks for a design too
  const again = [REDO, AFRESH, NATURAL, STYLE_WORDS, CLAMSHELL_WORDS, SNAP_WORDS, SLIDE_WORDS, SLEEVE_WORDS].some((re) => has(t, re));
  const wantsDesign = !sen.question && (rc.words || (cs ? again : (baseWords && !onto) || !!design0) || lever || hasNeg);
  const thing = !cs && asm && !design0 && !sen.question ? /^\s*(?:please )?(?:make|build|design|create|give me|i (?:want|need))\s+(?:me |us )?(?:an?|some|the)\s+((?:(?!(?:for|with|that|to|on|in|of|round|around)\b)[\w-]+\s*)+)/.exec(t) : null, last = thing && thing[1].trim().split(/\s+/).pop();
  if (last && !/\b(?:openings?|ports?|slots?|holes?|vents?|walls?|corners?|lid|cap)\b/.test(thing[1]) && !STYLE_WORDS.test(last) && !has(last, CASE_WORDS) && !COMPACT_ANY.test(last) && unreadWords(last, NEUTRAL).length && !/^(?:model|prototype|print|product|look|version|fit)s?$/.test(last)) return { ops: [], run: null, say: `Nothing changed. Forge makes a case round this board, not "${thing[1].trim()}". Say "design a case", or draw it with the Draw menu.${RULED}`, understood: true, refused: true };
  const negOnly = !design0 && !rc.words && !(cs ? again : baseWords) && !lever;
  const adding = has(t, /^\s*(?:add|put|attach|install|include|fit|mount|build|i (?:want|need)|give (?:it|me))\b/) && !has(t, /\b(?:run|analy[sz]e|simulate|check|test)\b/); // "add a fan" asks for a part, not for an analysis
  const wantsRun = !adding && has(t, /\b(analy[sz]e|analysis|simulate|run|check|test|how hot|heat|thermal|temperature|hot|airflow|air flow|flow|fan|strength|structural|stress|drop|overheat\w*)\b/) || sen.question && (has(t, /\b(?:strong|survive|break|hold|stiff)\b/) || has(t, /\b(?:vents?|ventilation)\b/) && has(t, /\b(?:enough|work\w*|good|help|cool\w*|air|let|big|many)\b/)); // a word about the vents is a wish about them, not a run
  let made = null; // the design as this sentence leaves it, for what is set on top of it
  if (asm && wantsDesign && !has(t, /^\s*(run|analy[sz]e|how hot)/)) {
    const o = { op: 'design_enclosure', asset: asm }; if (shaped) t = t.replace(SHAPED, noThing); if (rc.words) use(SIZE_WORDS); if (thinWalls) use(THIN);
    if (use(/\b(bullet|tapered|snout|streamlin\w*|aerodynamic)\b/)) { o.style = 'bullet'; said.push('tapered (bullet) body'); }
    else if (!has(t, /\b(?:not|no|without)\s+(?:organic|smooth|rounded)\b/) && use(/\b(organic|smooth|flowing|flows?|rounded|blobby|blob|curvy|sculpted|soft|streamlined body)\b/)) { o.style = 'organic'; said.push('organic body'); } // a smooth shell that follows the parts (src/device.js organicStations)
    else if (!has(t, NO_PATTERN) && use(/\b(honeycomb|hex(agonal)?|pattern(ed)?|textur\w+|cells?|voronoi|lattice|mesh pattern)\b/)) { o.style = 'cell'; said.push('cell pattern'); }
    else if (use(/\b(plain|simple|clean|straight|monolith|boxy|square)\b/)) { o.style = 'monolith'; said.push('plain body'); }
    // E3: how the case comes apart. "two-part case with screws" is a clamshell; "one-piece" or "sleeve" goes back to the default
    if (use(SNAP_WORDS)) { o.architecture = 'snap'; said.push('snap-fit halves, tool-free'); use(CLAMSHELL_WORDS); use(/\binstead of (?:the )?screws\b|\b(?:replace|swap)\b(?= (?:the )?screws)|\b(?:the )?screws(?= (?:with|for))\b/); }
    else if (use(SLIDE_WORDS)) { o.architecture = 'slide'; said.push('open box with a sliding lid'); }
    else if (use(CLAMSHELL_WORDS)) { o.architecture = 'clamshell'; said.push('two-part clamshell, screwed together'); }
    else if (use(SLEEVE_WORDS)) { o.architecture = 'sleeve'; said.push('one-piece sleeve'); }
    if (o.style === 'organic' && o.architecture && o.architecture !== 'sleeve') { o.style = 'monolith'; said[said.indexOf('organic body')] = 'plain body (an organic body is one piece)'; } // a two-part case is not made organic (designEnclosure refuses it)
    const pre = [], fresh0 = cs ? (has(t, AFRESH) ? 'all' : has(t, NATURAL) ? 'size' : '') : ''; if (fresh0) { use(AFRESH); use(NATURAL); o.natural = fresh0; o.compact = 0; said.push(fresh0 === 'all' ? 'from the start, its size, openings and screws as they come' : 'its natural size'); if (rc.target != null) rc.target = null; }
    const least = cs && cs.two && !(closes && closes[1] === 'sleeve') ? cs.leastWall : 1.2; if (thinWalls && wall == null && !(rc.target != null && cs && cs.two)) { wall = least; if (cs && cs.wall <= least + 1e-9) notes.push(`Walls are already ${least} mm, the thinnest ${cs.two ? 'this kind of case can have' : 'that prints'}.`); }
    if (rc.target != null) {
      // a level: "compact" = 1, "super compact" = 2, "even smaller" = one more than the enclosure has, "less compact" = one back
      const same = rc.step !== 0 && rc.target === (cs ? cs.step : 0);
      const stale = !!(project && project.pcb && project.pcb.stale); // a part moved, went or changed role since the design: redesign at this level, never "already at the smallest"
      if (same && stale) { o.compact = rc.target; said.push('redesigned around the parts as they are now'); }
      else if (same && rc.step > 0 && (cs.sized || cs.wall > cs.leastWall + 1e-9)) { o.step = 1; said.push('as small as its parts let it be'); } // nothing tighter, but a size or a wall that was set holds it larger
      else if (same && rc.step > 0) floorMsg = floorText(project) + (() => { const w = withoutTallest(project); return w ? ' ' + assumedTallText(w) : ''; })();
      else if (same) { clr = clr ?? Math.round(((cs ? cs.clearance : 0.3) + 0.5) * 100) / 100; notes.push('Say "roomy" for 3 mm of space.'); } // looser than normal: the same step as "it is too tight"
      else {
        if (rc.step < 0 && cs) o.step = -1; else o.compact = rc.target; said.push(rc.step ? rc.label : rc.target >= 2 ? 'super compact' : 'compact');
        if (rc.target >= 1 && !rc.step) { if (!closes || closes[1] === 'sleeve') wall = wall ?? 1.2; clr = clr ?? 0.2; }
      }
    }
    const SCREWS = /\b(?:with|and|using|use|add|put in)\s+(?:the |some )?(?:m\d(?:\.\d)?\s+)?screws?\b|\bscrewed\b|\bbolted\b|\bscrew (?:holes|bosses)\b/, ANY_SCREWS = /\b(?:m\d(?:\.\d)?\s+)?screws\b/;
    const arch = o.architecture || (cs && cs.feature.architecture) || 'sleeve', NO_SCREWS = /\b(?:no|without)\s+(?:any\s+|the\s+)?screws?\b|\bpush[- ]?fit\b|\b(?:glued?|glue it)(?: shut| on)?\b(?=[^.]*\bscrew)/;
    let blocked = ''; // about screws, on a case that closes another way and stays one: nothing is designed for it
    if (cs && !o.architecture && arch !== 'sleeve') {
      const none = has(t, NO_SCREWS), some = !none && (has(t, SCREWS) || arch !== 'clamshell' && has(t, /\bm(?:2(?:\.5)?|3) screws?\b/)); use(NO_SCREWS); use(SCREWS); if (arch !== 'clamshell') use(/\bm(?:2(?:\.5)?|3) screws?\b/);
      if (arch === 'clamshell') blocked = none ? 'The screws stay: they hold the two halves of a clamshell together. A snap-fit, a sliding lid or a one-piece sleeve closes without them.' : some && !has(t, /\bm(?:2(?:\.5)?|3)\b/) ? 'It has its screws already.' : '';
      else if (none || some) blocked = `${none ? 'It has no screws' : 'No screws were added'}: ${arch === 'snap' ? 'the halves of a snap-fit clip together' : 'a sliding lid is held by its rails'}.${some ? ' A clamshell or a one-piece sleeve closes with screws.' : ''}`;
    }
    else if (o.architecture === 'clamshell') { if (use(NO_SCREWS)) o.screws = false; use(SCREWS); if (o.compact >= 1) notes.push('Two halves with screws take the tighter fit only: their lip and screw bosses need 1.6 mm walls.'); }
    else if (o.architecture === 'snap') {
      if (o.compact >= 1) notes.push('A snap-fit takes the tighter fit only: its lip and snap hooks need 1.6 mm walls.');
      use(NO_SCREWS); if (use(SCREWS) || use(ANY_SCREWS)) notes.push('I ignored the screws: a snap-fit has none, its halves clip together.');
    } else if (o.architecture === 'slide') {
      if (o.compact >= 1) notes.push('A sliding lid takes the tighter fit only: its rails need 2 mm walls.');
      use(NO_SCREWS); if (use(SCREWS) || use(ANY_SCREWS)) notes.push('I ignored the screws: a sliding lid has none.');
    }
    else if (use(NO_SCREWS)) { o.screws = false; said.push('without screws'); }
    else if (use(SCREWS)) { o.screws = true; said.push('with screws'); }
    const fz = /\bm(2(?:\.5)?|3)\b/.exec(t); if (fz && o.screws !== false && !/^(?:snap|slide)$/.test(arch)) { use(/\bm(2(?:\.5)?|3)(?: screws?)?\b/); o.fastener = `M${fz[1]}`; said.push(`M${fz[1]} screws`); }
    if (use(/\b(rugged|thick|tough|sturdy|robust|heavy[- ]duty|protective)\b/)) {
      if (o.compact >= 1 && !rc.step) notes.push(`I ignored "rugged": it conflicts with "compact" (${wall ?? 1.2} mm walls). Say "${wall != null && wall > 1.2 ? wall : 2.5} mm walls" for stronger walls, or drop "compact".`);
      else { const had = cs && !fresh0 ? cs : { wall: 0, clearance: 0 }; wall = wall ?? Math.max(3, had.wall); clr = clr ?? Math.max(1, had.clearance); said.push('rugged'); }
    }
    if (use(/\b(roomy|spacious|generous|airy|room to breathe)\b/)) { clr = clr ?? Math.max(3, cs && !fresh0 ? cs.clearance : 0); said.push('roomy'); }
    if (wall != null) {
      o.wall = Math.min(6, Math.max(1.2, wall)); said.push(`wall ${o.wall} mm`);
      if (wall < 1.2 && arch === 'sleeve') notes.push(`Raised the wall from ${wall} mm to 1.2 mm, the thinnest that prints.`);
      if (wall > 6) notes.push(`I lowered the wall from ${wall} mm to 6 mm, the most Forge makes.`);
    }
    if (clr != null) { o.clearance = Math.min(10, Math.max(0, clr)); said.push(`${o.clearance} mm around the parts${o.clearance !== clr ? ` (${clr} mm is outside the 0 to 10 mm I set)` : ''}`); }
    if (!has(t, /\b(?:ports?|connectors?)\b[^.,;]*\b(?:closed|sealed|covered|blocked)\b/) && use(/\b(?:ports?|connectors?|usb|hdmi)\b[^.,;]*\b(?:open|accessible|exposed|reachable|free|clear|usable)\b|\b(?:open|accessible|exposed|reachable|free|clear|usable)\s+(?:ports?|connectors?)\b|\bwith (?:the )?(?:ports|connectors)\b/)) notes.push(portsNote(project, asm, o, wall, clr));
    if (use(/\b(dense|fine|small cells)\b/)) o.textureDensity = 1.6; if (use(/\b(coarse|large cells|big cells)\b/)) o.textureDensity = 0.6;
    const w = num(t, /(\d+(?:\.\d+)?)\s*w(?:att|atts)?\b/); if (w != null && w <= 500) { o.power_W = w; said.push(`${w} W of board heat`); }
    if (o.style === 'bullet' && o.compact >= 1) said.push('the snout adds length to a compact body');
    // explicit negations: honoured when they map to an op (a part to delete, vents, the pattern, screws), otherwise said as ignored with the reason
    for (const m of t.matchAll(/\b(?:without|no)\s+(?:more\s+)?(?:the\s+|a\s+|an\s+|any\s+)?([a-z0-9][a-z0-9 _\-]*?)(?=\s*(?:[,.;:]|\band\b|\bwith\b|\bbut\b|\bfor\b|$))/g)) {
      const w = m[1].trim(); if (/^screws?$/.test(w)) continue; read.push(m[0]); if (o.architecture === 'snap' && /^tools?$/.test(w)) continue; // "without tools" is the snap-fit's word
      if (/^(?:vents?|vent slots?|ventilation|slots|air holes?)$/.test(w)) { o.vents = false; said.push('no vents'); continue; }
      const vs = ventSides(`no ${w}`, project); if (vs) { const r = vs.ask && planRemove(vs.ask, project, {}); if (r && r.ops.length) { pre.push(...r.ops); said.push(...r.said); } else notes.push(vs.note || (r && r.notes[0]) || FIRST_VENTS); continue; } // taken away before the design, which then leaves that side closed
      if (/^(?:patterns?|textures?|honeycomb|cells?)$/.test(w)) { o.style = 'monolith'; said.push('plain body, no pattern'); continue; }
      if (/^(?:ports?|connectors?|openings?|cutouts?)$/.test(w)) { notes.push(`I ignored "${m[0].trim()}": every edge connector gets an opening. To close one, point at it, or delete the part.`); continue; }
      if (/^(?:holes?|gaps?)$/.test(w)) { notes.push(`I ignored "${m[0].trim()}": the openings are for the connectors and the vents are for air. Say "no vents" to close the vents, or name the opening to close.`); continue; }
      const f = findPartIn(project, w), loose = looseName(project, w); if (loose) { notes.push(askLoose(w, loose, 'remove')); continue; }
      if (f.i != null && project.assets[f.id].parts[f.i].tag === 'board') notes.push(`I ignored "${m[0].trim()}": the board cannot be left out.`);
      else if (f.i != null) { if (!pre.some((x) => x.part === f.i)) { pre.push({ op: 'delete_part', asset: f.id, part: f.i }); said.push(`without ${nice(f.name)}`); out.push(plainPartName(f.name)); } }
      else if (f.many) notes.push(`I ignored "${m[0].trim()}": ${manyParts(w, f.many)}. Name one of them.`);
      else notes.push(`I ignored "${m[0].trim()}": no part of the board is called "${w}".`);
    }
    if (floorMsg && (pre.length || Object.keys(o).length > 2)) { floorMsg = ''; said.push(rc.step > 0 ? 'the level stays at the smallest it reaches' : 'already at the normal size'); } // the headline follows what happened, not the pre-change state
    if (negOnly && !pre.length && Object.keys(o).length === 2) { floorMsg = notes.join(' ') || floorMsg; notes.length = 0; } // only a negation that maps to nothing: no redesign, just the reason
    if (o.clearance != null && o.clearance < 0.2) notes.push(`${o.clearance} mm of clearance leaves no room for print tolerance, so the parts may not slide in; the exact check still has to pass, and Undo brings the other back.`);
    if (o.architecture === 'clamshell') notes.push(clamshellNote(project, asm, o));
    else if (o.architecture === 'snap' || o.architecture === 'slide') { const n = archNote(inPlastic(base, dr) || project, asm, o); if (n) notes.push(n); }
    { const b = builtAs(project, asm, o); if (o.wall != null && b.wall != null && Math.abs(b.wall - o.wall) > 1e-9) { const i = said.indexOf(`wall ${o.wall} mm`); if (i >= 0) said[i] = `wall ${b.wall} mm`; } notes.push(...b.notes.filter((n) => !notes.includes(n) && (o.wall != null || !/^Wall raised/.test(n)))); }
    if (blocked) { if (!pre.length && Object.keys(o).length === 2 && !rc.words) floorMsg = blocked; else notes.push(blocked); }
    if (cs && !pre.length && !(negOnly && Object.keys(o).length === 2)) { const k = keptNote(project, asm, o, typed); if (k) notes.push(k); }
    const no = refusedBy(project, asm, o); // what this body cannot be is said, and the rest is still done
    if (no) {
      const SAID = { architecture: /^(?:snap-fit halves|open box with|two-part clamshell|one-piece sleeve)/, style: /^(?:tapered \(|organic body|cell pattern|plain body)/ };
      for (const k of no.keys) { delete o[k]; const i = said.findIndex((x) => SAID[k].test(x)); if (i >= 0) said.splice(i, 1); } notes.push(no.text);
      if (!pre.length && Object.keys(o).length === 2) { floorMsg = notes.join(' '); notes.length = 0; }
    }
    if (pre.length) ops.push(...pre);
    if (pre.length || !(floorMsg && Object.keys(o).length === 2) && !(negOnly && Object.keys(o).length === 2)) ops.push(o); // "even smaller" at the floor changes nothing and says why
    if (dr0) for (const { op, asset, ...more } of dr0.ops.filter((x) => x.op === 'design_enclosure')) for (const k of Object.keys(more)) o[k] = o[k] ?? more[k];
    made = ops.length && (dr0 || corner && !corner.no || after.length) ? designed(project, ...ops) : null; // a size, a colour or a drop said with a design is read again on the design it goes on
    if (made && dr0 && !dr0.ops.some((x) => x.op === 'design_enclosure')) {
      dr = planDirect(asSaid, made, { bodies: ctx.bodies, sizes: ctx.sizes, focus: focusOf, question: false, fresh: !cs }) || dr0;
      if (dr !== dr0) t = ` ${shaped ? dr.rest.replace(SHAPED, noThing) : dr.rest} `; // what it read now is not left over
    }
  }
  const on = made || base;
  if (corner && !corner.no) { const c = (made && readCorner(low, made)) || corner; if (c.op) { after.push({ op: c.op, say: c.say }); } else if (c.no) notes.push(c.no); } else if (corner && corner.no) notes.push(corner.no);
  const later = []; // what is set on top of the case: room for one part, room above the board, the corners
  for (const g of after) {
    if (g.op) { later.push(g.op); said.push(g.say); continue; }
    const c = on && (g.part ? ((on.pcb || {}).components || []).find((x) => x.source === g.part.id && x.part === g.part.i) : null);
    if (g.part) {
      if (!c) { notes.push(`${g.part.name} is not one of the parts the case is made round, so it gets no space of its own.`); continue; }
      const all = compactState(on).clearance, cur = all + partExtra(on.pcb, c), to = Math.max(0, Math.min(PART_CLEARANCE_MAX, +(applyChange(g.change, cur, 0.5) - all).toFixed(2)));
      if (Math.abs(to + all - cur) < 0.005) { notes.push(`${nice(c.name)} already has ${+cur.toFixed(2)} mm round it.`); continue; }
      later.push({ op: 'set_part_clearance', part: c.name, mm: to }); said.push(`${+(all + to).toFixed(2)} mm of space round ${nice(c.name)} (the other parts keep ${all} mm)`); continue;
    }
    const b = on && ((on.pcb || {}).components || []).find((x) => x.role === 'board' && x.box), st = on && stationsForAI(on); if (!b || !st) { notes.push('There is no board in a case here to leave space above.'); continue; }
    const top = Math.max(...st.stations.map((q) => q.y_top_mm)), have = top - compactState(on).wall - b.box[3], want = applyChange(g.above, have, 1);
    if (want <= have + 0.05) { notes.push(`There is ${have.toFixed(1)} mm above the board already, because the parts on it need that.`); continue; }
    later.push({ op: 'set_enclosure_stations', stations: st.stations.map((q) => ({ i: q.i, y_top_mm: +(q.y_top_mm + want - have).toFixed(2) })) }); said.push(`${+want.toFixed(1)} mm above the board (was ${have.toFixed(1)} mm)`);
  }
  if (dr) notes.unshift(...dr.notes);
  const air = airIn(t), amb = air ? air.c : null; if (air) read.push(air.said);
  if (amb != null && amb >= -40 && amb <= 90) { use(/\b(?:set|ambient|room|outside|outdoors?|summer|hot day|car|cabinet|temperature)\b/); ops.push({ op: 'set_ambient', ambient: { temperature_K: +(amb + 273.15).toFixed(2) } }); said.push(`ambient ${amb} °C`); }
  else if (amb != null) { use(/\b(?:set|ambient|temperature)\b/); notes.push(`The air around it can be -40 to 90 °C, not ${amb}. It was not changed.`); }
  const ru = (asm && wantsDesign) || /\b(?:wall|clearance|mm|compact)\b/.test(t) ? null : readUse(t);
  if (ru && ru.note) notes.push(ru.note); else if (ru) { use(USE_WORDS); ops.push({ op: 'set_use', use: ru.use }); said.push(ru.said); }
  const fan = num(t, /(\d+(?:\.\d+)?)\s*m\/s/);
  if (fan != null && fan >= 0 && fan <= 100) { use(/\b(?:air|wind|airflow|fan|airspeed|speed)\b/); ops.push({ op: 'set_ambient', ambient: { airspeed_ms: fan } }); said.push(`${fan} m/s air`); }

  if (wantsRun && (!ops.some((o) => o.op === 'design_enclosure') || has(t, /\b(then|and then|and run|and analy[sz]e|and check|run|analy[sz]e|how hot)\b/))) {
    if (dr && dr.run) run = dr.run;
    else if (has(t, /\b(3d heat|thermal 3d|heat 3d|voxel)\b/)) run = 'thermal3d';
    else if (has(t, /\b(airflow|air flow|flow|vents?|fan|convection|cfd)\b/)) run = 'airflow';
    else if (has(t, /\b(strength|structural|stress|drop|load|stiff\w*)\b/) || sen.question && has(t, /\b(?:strong|survive|break|hold)\b/)) run = 'structural';
    else if (has(t, /\b(heat|thermal|temperature|hot|cool\w*|degrees|overheat\w*)\b/) || has(t, /\b(analy[sz]e|analysis|simulate)\b/)) run = 'thermal';
  }
  if (run) use(RUN_WORDS);
  if (dr) { // the direct changes: one design at most, before what is set on top of it
    const own = dr.ops.filter((o) => o.op === 'design_enclosure'), d = ops.find((o) => o.op === 'design_enclosure');
    for (const { op, ...o } of own) { if (d) for (const k of Object.keys(o)) d[k] = d[k] ?? o[k]; else ops.unshift({ op, asset: asm, ...o }); }
    const heat = !cs && d && dr.ops.find((o) => o.op === 'set_condition' && o.item.id === 'board'); if (heat) d.power_W = heat.item.power_W; // the watts of the board go in with its first case
    const old = new Set((project.features || []).map((f) => f.id)), direct = dr.ops.filter((o) => o.op !== 'design_enclosure' && o !== heat), fresh = direct.filter((o) => /_feature$/.test(o.op) && o.id && !old.has(o.id));
    if (fresh.length) notes.push('A step this sentence makes cannot be changed in the same sentence: say that part again.');
    const made = d || ops.find((o) => o.op === 'design_enclosure'), stuff = made && cs ? direct.filter((o) => o.op === 'set_body_material') : []; // the material first: a snap or a wall is sized for the plastic the case is said to be in
    if (stuff.length) ops.splice(ops.indexOf(made), 0, ...stuff);
    ops.push(...direct.filter((o) => !fresh.includes(o) && !stuff.includes(o))); said.unshift(...dr.said);
    const plastic = !made && cs && cs.feature.architecture === 'snap' && asm && direct.find((o) => o.op === 'set_body_material'); // the snaps bend as far as their plastic lets them: another plastic, other snaps
    if (plastic) { const again = { op: 'design_enclosure', asset: asm }, beam = (Q) => { try { return (/and ([\d.]+) mm long/.exec(tried(Q, asm, {}).log.find((l) => /^snaps:/.test(l)) || '') || [])[1]; } catch (_) { return null; } }, was = beam(project), now2 = inPlastic(project, dr), to = now2 && beam(now2); if (to && designed(project, ...ops, again)) { ops.push(again); remade = again; notes.push(was && was !== to ? `The snaps were made again for it: ${to} mm long, they were ${was} mm.` : 'The snaps hold in it as they are.'); } else notes.push('The snaps could not be sized for it. Say "two halves with screws" for a case that closes without them.'); lead = `${dr.said.find((x) => / in /.test(x)) || 'New material'}.`; }
    if (made && !cs && made.architecture === 'snap' && direct.some((o) => o.op === 'set_body_material')) ops.push({ op: 'design_enclosure', asset: asm }); // the first case has no body to be of a plastic: made again, its snaps are sized for the one that was said
    if (own.length && !d && asm) { const k = keptNote(project, asm, ops.find((o) => o.op === 'design_enclosure'), { ...typed, wall: true, clearance: true }); if (k) notes.push(k); }
  }
  ops.push(...later);
  if (out.length) lead = [lead, `The case has no room for ${out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out.at(-1)}` : out[0]} now.`].filter(Boolean).join(' '); // a part that is left out is on the face of the card: the real one no longer fits
  let rest = t; for (const m of [...read].sort((x, y) => y.length - x.length)) if (m.trim()) rest = rest.replace(new RegExp(`${/^\w/.test(m) ? '(?<!\\w)' : ''}${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${/\w$/.test(m) ? '(?!\\w)' : ''}`, 'g'), ' '); // whole words: the "a" of "a day" is not in "and"
  const boardWords = new Set(flat(asm && project.assets[asm].name).split(' ')); // "a case for a raspberry pi zero": the board that is here
  const named = new Set(notes.flatMap((n) => [...String(n).matchAll(/nothing was changed for ((?:"[^"]+"(?: and )?)+)/g)].flatMap((m) => m[1].match(/[\w-]+/g)))); // said already
  const acts0 = ops.length > 0 || !!run, acts = acts0 || !!floorMsg, unread = sen.question ? (acts0 ? [...(rest.match(/(?<![\w.])\d+(?:\.\d+)?(?:\s*(?:mm|degrees?|deg|c|w|n|kg|g|m)\b)?/g) || []), ...(ops.length ? unreadWords(rest, NEUTRAL).filter((w) => !ASKING.test(w)) : [])] : []) : [...apart.away.filter((x) => !x.why || !acts).map((x) => x.words), ...unreadWords(rest, NEUTRAL).filter((w) => !boardWords.has(w)), ...(adding ? rest.match(/\bfans?\b/g) || [] : [])].filter((w, i, a) => a.indexOf(w) === i), tell = unread.filter((w) => !named.has(w) && !(named.size && /^(?:[\d.]+|top|bottom|front|back|left|right|side|inside|outside)$/.test(w))), understood = acts || !!(dr && (said.length || notes.length)) || early.length > 0 || notes.length > 0;
  let msg;
  if (!understood) {
    const what = sen.question ? 'cannot answer that' : `found nothing to do${unread.length ? ` with ${quoted(unread)}` : ''}`;
    msg = `${ctx.away ? "Forge's own rules" : 'The simple rules'} ${what}. ${asm ? 'Try "compact enclosure with a honeycomb pattern", "make it red", "2 mm wider" or "run the heat analysis".' : project && madeBodies(project).size ? TRY_BODY : 'Import a board first (Import, PCB assembly).'}${ctx.away ? '' : ' Add an AI key in Settings for free-form requests.'}`;
  } else if (floorMsg && !ops.length && !run) msg = floorMsg + RULED;
  else {
    const des = ops.some((o) => o.op === 'design_enclosure' && o !== remade), list = said.join(', ');
    msg = (floorMsg ? floorMsg + ' ' : '') + (des && !list && dr && dr.ops.some((o) => o.op === 'design_enclosure') ? '' : des ? `Designed a fitted enclosure (${list || (notes.some((n) => /(?:^|\. )Kept: /.test(n)) ? 'with what you set' : asIs(project, asm, ops.find((o) => o.op === 'design_enclosure')))}).` : (dr && dr.said.length) || later.length ? `Done: ${list}.` : said.length ? `Set ${list}.` : '') + (run ? ` Running the ${run === 'thermal3d' ? 'heat 3D' : run === 'thermal' ? 'heat' : run} analysis.` : ''); msg = msg.trim() + RULED;
    if (!ops.length && !run) msg = (floorMsg ? floorMsg : said.length ? `Nothing to change: ${list}.` : 'Nothing changed.') + RULED;
  }
  if (screwsAsked && ops.some((o) => o.op === 'design_enclosure')) { const Q = designed(project, ...ops), n = Q ? caseScrews(Q).reduce((a, s) => a + s.count, 0) : screwsAsked; if (n && n !== screwsAsked) notes.push(`It has ${n} ${n === 1 ? 'screw' : 'screws'}, not ${screwsAsked}: the case places them where they have room.`); }
  if (understood) {
    if (tell.length && (acts || !sen.question)) notes.push(`Not used: ${quoted(tell)}.`);
    if (/^Nothing changed\./.test(msg) && /^Nothing changed: /.test(notes[0] || '')) { msg = RULED; } // one "nothing changed" is enough
    if (acts) for (let i = 0; i < notes.length; i++) notes[i] = String(notes[i]).replace(/^Nothing changed[.:]\s*/, ''); // something was done beside it
    if (notes.length) msg = msg.replace(RULED, ` ${notes.join(' ')}${RULED}`).trim();
  }
  if (!understood) return { ops, run, say: msg, understood, plain: !!cs };
  return { ops, run, say: msg, understood, unread, ...(lead ? { lead } : {}), asks: notes.find((n) => /^How much \w+\?/.test(n)) || '' };
}

/** "Ports open" is how Forge designs every enclosure: say which openings it makes (from the part boxes, no build). */
function portsNote(project, asm, o, wall, clr) {
  try {
    const P = pcbFromTags(project, asm, { addFeature: false }).project;
    const w = o.wall ?? wall ?? 1.6, c = o.clearance ?? clr ?? 0.3, r = portCutouts(P.pcb, w, c);
    if (!r.names.length) return 'Ports open is the default, but no connector reaches the board edge.';
    return `Ports open is the default, so no extra step is needed: openings for ${r.names.map((n) => `${n.replace(/\s*\(.*$/, '')} (${r.dirs[n] === '+x' ? 'rear, through the cap' : r.dirs[n]})`).join(', ')}, each the part plus a little margin, and the exact check fails if any is closed.`;
  } catch (_) { return 'Ports open is the default: every edge connector gets an opening.'; }
}
