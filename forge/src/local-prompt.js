// A prompt that needs no model. When no AI is configured (or a person picks "No model"), the words of a request are read by plain rules
// and turned into the same typed ops the copilot would produce (design_enclosure, set_ambient) plus an analysis to run. It understands a
// small, honest vocabulary and says what it understood; anything else it says it could not read. It never invents geometry.
import { readCompact, COMPACT_ANY } from './compact-words.js';
import { compactState, floorText } from '../../packages/core/src/compact.js';
import { pcbFromTags } from '../../packages/core/src/pcb-tags.js';
import { portCutouts, designEnclosure } from '../../packages/core/src/assembly-design.js';
import { planParts, findPartIn } from './part-words.js';
import { planRoles } from './role-words.js';
import { inMm } from './word-lengths.js';
import { planTools } from './local-tools.js'; // F8 modelling tools in plain sentences
import { organicPlan } from '../../packages/core/src/organic-ai.js'; // ORGANIC
import { ORGANIC_TYPES } from '../../packages/core/src/organic-types.js'; // ORGANIC
import { withoutTallest, assumedTallText, nice } from './compact-lever.js';
import { readUse } from './use-words.js'; // how the device is used over time (heat analyses)
import { planMeaning } from './meaning-words.js'; // E7: part types, button caps, light pipes, labels
import { planTemplates, hasTemplates } from '../../packages/core/src/ext/templates.js'; // E8: mounts and style packs from installed extensions
import { readSentence, planDirect, unreadWords, bodyCalled } from './direct-words.js'; // one thing to change or to know: a colour, a size, a weight, the watts, an opening
import { planFocus } from './local-focus.js';
const has = (t, re) => re.test(t);
const RULED = ' (Read by rules: no AI model was used.)';
// the words that ask an enclosure that is there to be designed again; anything else leaves it alone
const REDO = /\b(?:re-?design\w*|re-?fit|redo|start (?:over|again)|fit (?:it|the \w+) again)\b|\b(?:design|build|create|generate|make|fit|give me|i (?:need|want))\b\s*(?:me |us )?\b(?:an?|another|a new|the new)\s+(?:(?!(?:in|into|inside|to|on|onto|for|of|from|with|under|over|the)\b)[\w-]+\s+){0,4}(?:enclosure|case|housing|box|shell)\b|\bdesign (?:it|(?:the|my|an?) (?:enclosure|case|housing|box|shell))\b|^\s*(?:an? |the |new )*(?:enclosure|case|housing|box|shell)\s*(?:please|for .*|around .*)?$/;
const STYLE_WORDS = /\b(?:rugged|tough|sturdy|robust|thick|heavy[- ]duty|protective|honeycomb|hex(?:agonal)?|pattern(?:ed)?|textur(?:e|ed)|cells?|voronoi|lattice|organic|smooth|flowing|flows?|rounded|blobby|blob|curvy|sculpted|soft|bullet|tapered|snout|streamlin\w*|aerodynamic|plain|simple|clean|straight|monolith|boxy|square|roomy|spacious|generous|airy|screws?|screwed|bolted)\b/;
// every word some rule below reads (compaction, use over time and analysis words included): what is left of a request after these was not used, and is said
const KNOWN = new RegExp(`${STYLE_WORDS.source}|^(?:compact\\w*|super|ultra|extremely|small\\w*|tiny|tini\\w*|mini\\w*|tight\\w*|slim\\w*|thin\\w*|thick\\w*|shr[iu]nk\\w*|squeez\\w*|loos\\w*|big\\w*|larg\\w*|roomier|low|profile|possible|possibl\\w*|walls?|clearance|gaps?|space|spacing|without|no|not|vents?|ventilation|ports?|connectors?|open|opened|accessible|exposed|reachable|free|clear|usable|closed|usb|hdmi|snap\\w*|fit|fits|fitted|fitting|clips?|clip-on|tools?|tool-?less|tool-?free|slid\\w*|slide-\\w+|top|bottom|upper|lower|two|part|two-\\w+|2-part|piece|one-piece|single\\S*|clam\\w*|halves|half|split|sleeve|together|coarse|dense|fine|large|re-?design\\w*|re-?fit|redo|design\\w*|build|create|generate|analy\\w+|simulat\\w*|heat\\w*|hot\\w*|thermal|temperature|warm|cool\\w*|airflow|air|flow|fan|convection|cfd|strength|strong|structural|stress|drop\\w*|load|stiff\\w*|hold|holds|survive\\w*|break|ambient|room|outside|outdoors?|summer|day|car|cabinet|3d|voxel|on|off|always|time|once|every|seconds?|minutes?|hours?|min|hrs?|continuous\\w*|burst|while|board|heating|styl\\w*|lot|m2(?:\\.5)?|m3|bosses|holes?|screw-?\\w*)$`);

const CLAMSHELL_WORDS = /\b(?:clam\s*shell|two[- ]part|two[- ]piece|2[- ]part|split (?:case|enclosure|housing|box|shell)|(?:top and bottom|upper and lower|two) halves|screwed together|bolted together)\b/;
const SLEEVE_WORDS = /\b(?:sleeve|one[- ]piece|single[- ]piece|slide[- ]in)\b/;
// E4: the snap-fit (two halves that clip together, no tools) and the sliding lid. Read before the clamshell words: "a two-part snap-fit case" is a snap-fit
const SNAP_WORDS = /\b(?:snap[- ]?fit(?:ted|s)?|snaps|snap(?:s|ped)? (?:together|shut|closed|on)|snap[- ]on|clips? together|clip[- ]on|clip[- ]together|tool[- ]?free|tool[- ]?less|without (?:any )?tools)\b/;
const SLIDE_WORDS = /\b(?:slid(?:e|ing)[- ](?:lid|top|cover)|lid that slides|slide[- ]top|pencil[- ]box)\b/;

/** E4: the lines of the design log the reply repeats for a snap-fit or a sliding lid (read from the design itself, as the clamshell's note). */
function archNote(project, asm, o) {
  try {
    const { asset, op, ...opts } = o;
    const log = designEnclosure(project, asm, opts).log;
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const pick = o.architecture === 'snap' ? log.filter((l) => /^snaps:/.test(l)) : log.filter((l) => /^slide lid: (?:the front wall|prints without support)/.test(l));
    return pick.map((l) => cap(l.replace(/^(?:snaps|slide lid):\s*/, '')) + '.').join(' ');
  } catch (e) { return ''; }
}

/** What the clamshell holds the board with, read from the design itself (so the reply says edge clamps exactly when the build has them). */
function clamshellNote(project, asm, o) {
  try {
    const { asset, op, ...opts } = o;
    const log = designEnclosure(project, asm, opts).log;
    const clamps = log.find((l) => /^edge clamps:/.test(l)), screws = log.find((l) => /^screws:/.test(l)), some = log.find((l) => /^holes:/.test(l)), gaps = log.filter((l) => /^clamshell: (?:no screw|the case is [\d.]+ mm wider)/.test(l));
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1), rest = [screws && cap(screws.replace(/^screws:\s*/, '')), some && cap(some.replace(/^holes:\s*/, '')), ...gaps.map((g) => cap(g.replace(/^clamshell:\s*/, '')))].filter(Boolean).map((x) => x + '.').join(' ');
    if (clamps) { const [, why, how] = clamps.match(/^edge clamps:\s*the board(.*), so (it is held.*)$/); return `This board${why}, so it gets edge clamps: ${how}. ${rest}`.trim(); }
    return rest;
  } catch (e) { return ''; }
}

/** localPlan(text, project, { bodies }) -> { ops, run, say, understood }. `bodies`: the built ones, for questions about weight and size. `run` is 'thermal' | 'thermal3d' | 'airflow' | 'structural' | null. */
export function localPlan(text, project, ctx = {}) {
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
  const say = r.understood && r.say ? r.say.replace(RULED, ` ${did}${RULED}`) : `${!enc && ops[0] && ops[0].op === 'design_enclosure' ? 'Designed a fitted enclosure (default settings). ' : ''}${did}${RULED}`;
  return { ops, run: r.understood ? r.run : null, say, understood: true };
}

/** What a design would keep of a person's own settings and what it would replace, as notes for the reply. */
function keptNote(project, asm, o, typed = { wall: true, clearance: true }) {
  try {
    const { asset, op, ...opts } = o; if (opts.compact >= 1) for (const k of ['wall', 'clearance']) if (!typed[k]) delete opts[k]; // the level's own numbers, not asked for by name
    const { kept, dropped } = designEnclosure(project, asm, opts).summary, out = [];
    if (dropped.length) out.push(`Replaced: ${dropped.join('; ')}.`); if (kept.length) out.push(`Kept: ${kept.join('; ')}.`);
    return out.join(' ');
  } catch (e) { return ''; }
}
const quoted = (l) => l.map((x) => `"${x}"`).join(', ');

function basePlan(text, project, ctx = {}) {
  const sen = readSentence(text);
  if (sen.dropped.length && !sen.text) return { ops: [], run: null, say: `Nothing changed, as you asked.${RULED}`, understood: true };
  const tail = sen.dropped.length ? ` Not used: ${quoted(sen.dropped)}: rules only read what to change.` : '';
  const r = readPlan(sen.dropped.length ? sen.text : text, project, sen, ctx);
  if (tail) r.say = r.say.includes(RULED) ? r.say.replace(RULED, tail + RULED) : r.say + tail;
  return r;
}

function readPlan(text, project, sen, ctx) {
  // ORGANIC: towers, canopies, pavilions and edits of them (src/organic-ai.js). With an imported assembly in the project and no tower-like noun, "organic", "flowing" and
  // "smooth" are about the body wrapped around it (the organic enclosure style below), not a new sculpture.
  const hasAsm = !!project && Object.values(project.assets || {}).some((a) => a && a.kind === 'assembly'), hasOrgF = !!project && (project.features || []).some((f) => ORGANIC_TYPES[f.type]);
  const og = hasAsm && !hasOrgF && !/\b(tower|skyscraper|spire|canopy|pavilion|bridge|wave wall|undulating wall|flowing wall|curved wall|vessel|vase)s?\b/.test(String(text || '').toLowerCase()) ? null : organicPlan(text, project); if (og) return og;
  const rn = /^\s*rename\s+(?:the\s+)?(?:body\s+)?(.+?)\s+(?:to|as)\s+["']?(.+?)["']?\s*[.!]?\s*$/i.exec(text), rb = rn && project && findPartIn(project, rn[1]).none && bodyCalled(project, rn[1].replace(/^["']|["']$/g, ''));
  if (rb) return { ops: [{ op: 'rename_body', body: rb, to: rn[2] }], run: null, say: `Renamed ${rb} to ${rn[2]}.${RULED}`, understood: true };
  const rw = planRoles(text, project); if (rw) return rw; // leave out / sticks out / inside / old case for a family or a part (src/role-words.js)
  const pm = planMeaning(text, project); if (pm) return pm; // E7: "tag J1 as USB-C", "add a button over SW1", "label J1 USB" (src/meaning-words.js)
  const pw = planParts(text, project); if (pw) return pw; // delete / hide / move / rename a part of the imported assembly (src/part-words.js)
  const tl = planTools(text, project); if (tl) return { ops: tl.ops, run: null, say: tl.say + ' (Read by rules: no AI model was used.)', understood: tl.understood };
  const asm = Object.keys((project && project.assets) || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  const low = inMm(String(text || '').toLowerCase()), dr = project ? planDirect(low, project, { bodies: ctx.bodies, focus: ctx.nested ? null : (x, f, P) => planFocus(x, f, P, { nested: true }), question: sen.question }) : null;
  if (dr && dr.answer) return { ops: [], run: null, say: dr.answer + RULED, understood: true };
  const t = dr ? ` ${dr.rest} ` : low;
  const ops = [], said = [], notes = dr ? [...dr.notes] : [], read = []; // read: the pieces a number was taken from
  const num = (s, re) => { const m = s.match(re); if (m) read.push(m[0]); return m ? parseFloat(m[1]) : null; };
  let run = dr ? dr.run : null, floorMsg = '';
  const cs = project ? compactState(project) : null;

  // lever phrases the reply itself recommends ("0.1 mm clearance", "wall 1 mm", "thinner walls") are a design request once an enclosure exists
  const NUM = '(\\d+(?:\\.\\d+)?)';
  let wall = num(t, new RegExp(NUM + '\\s*mm\\s*(?:thick\\s*)?walls?')) ?? num(t, new RegExp('walls?\\s*(?:of|at|=)?\\s*' + NUM + '\\s*mm'));
  let clr = num(t, new RegExp(NUM + '\\s*mm\\s*(?:of\\s*)?(?:clearance|gap|space|room|spacing)')) ?? num(t, new RegExp('(?:clearance|gap|space|room|spacing)\\s*(?:of|at|=)?\\s*' + NUM + '\\s*mm'));
  const typed = { wall: wall != null, clearance: clr != null };
  const THIN = /\b(?:thinner|thin|slimmer|thinnest|minimum)\s+walls?\b/, thinWalls = !!cs && THIN.test(t);
  const hasNeg = !!cs && /\b(?:without|no)\s+(?:the\s+|a\s+|an\s+|any\s+)?[a-z0-9]/.test(t);
  const lever = !!cs && (wall != null || clr != null || thinWalls);
  // "bigger screws" is about the screws, not the case
  const THING = '(?:screws?|holes?|bolts?|buttons?|text|labels?|standoffs?|boss(?:es)?|ribs?|corners?|leds?|lip|feet)', SIZED = '(?:bigger|larger|smaller|tighter|looser|thinner|slimmer)', aboutThing = !!cs && has(t, new RegExp(`\\b${THING}\\s+(?:a (?:bit|little) )?${SIZED}\\b|\\b${SIZED}\\s+${THING}\\b`));
  const rc = aboutThing ? { words: false, target: null, step: 0 } : readCompact(thinWalls ? t.replace(THIN, ' ') : t, project); // the compaction words, read against the enclosure there is now (src/compact-words.js: the one list both tests use)
  const baseWords = has(t, /\b(enclosure|case|housing|box|shell|design|make|build|fit(ted)?|rugged|tough|sturdy|style|pattern|honeycomb|texture|organic|smooth|flowing|blobby|rounded)\b/) || has(t, CLAMSHELL_WORDS) || has(t, SNAP_WORDS) || has(t, SLIDE_WORDS); // "two halves, screwed together" (or "clips together", "sliding lid") asks for a design too
  const td = aboutThing ? t.replace(new RegExp(`\\b${THING}\\b`, 'g'), ' ') : t;
  const again = has(td, REDO) || has(td, STYLE_WORDS) || has(td, CLAMSHELL_WORDS) || has(td, SNAP_WORDS) || has(td, SLIDE_WORDS) || has(td, SLEEVE_WORDS);
  const wantsDesign = !sen.question && (rc.words || (cs ? again : baseWords) || lever || hasNeg);
  const negOnly = !rc.words && !(cs ? again : baseWords) && !lever;
  const adding = has(t, /^\s*(?:add|put|attach|install|include)\b/) && !has(t, /\b(?:run|analy[sz]e|simulate|check|test)\b/); // "add a fan" asks for a part, not for an analysis
  const wantsRun = !adding && has(t, /\b(analy[sz]e|analysis|simulate|run|check|test|how hot|heat|thermal|temperature|hot|airflow|air flow|flow|vents?|fan|strength|structural|stress|drop)\b/) || sen.question && has(t, /\b(?:strong|survive|break|hold|stiff)\b/);
  if (asm && wantsDesign && !has(t, /^\s*(run|analy[sz]e|how hot)/)) {
    const o = { op: 'design_enclosure', asset: asm };
    if (has(t, /\b(bullet|tapered|snout|streamlin\w*|aerodynamic)\b/)) { o.style = 'bullet'; said.push('tapered (bullet) body'); }
    else if (has(t, /\b(organic|smooth|flowing|flows?|rounded|blobby|blob|curvy|sculpted|soft|streamlined body)\b/) && !has(t, /\b(?:not|no|without)\s+(?:organic|smooth|rounded)\b/)) { o.style = 'organic'; said.push('organic body'); } // a smooth shell that follows the parts (src/device.js organicStations)
    else if (has(t, /\b(honeycomb|hex(agonal)?|pattern(ed)?|textur\w+|cell|voronoi|lattice|mesh pattern)\b/)) { o.style = 'cell'; said.push('cell pattern'); }
    else if (has(t, /\b(plain|simple|clean|straight|monolith|boxy|square)\b/)) { o.style = 'monolith'; said.push('plain body'); }
    // E3: how the case comes apart. "two-part case with screws" is a clamshell; "one-piece" or "sleeve" goes back to the default
    if (has(t, SNAP_WORDS)) { o.architecture = 'snap'; said.push('snap-fit halves, tool-free'); }
    else if (has(t, SLIDE_WORDS)) { o.architecture = 'slide'; said.push('open box with a sliding lid'); }
    else if (has(t, CLAMSHELL_WORDS)) { o.architecture = 'clamshell'; said.push('two-part clamshell, screwed together'); }
    else if (has(t, SLEEVE_WORDS)) { o.architecture = 'sleeve'; said.push('one-piece sleeve'); }
    if (o.style === 'organic' && o.architecture && o.architecture !== 'sleeve') { o.style = 'monolith'; said[said.indexOf('organic body')] = 'plain body (an organic body is one piece)'; } // a two-part case is not made organic (designEnclosure refuses it)
    const pre = [];
    if (thinWalls && wall == null) { wall = 1.2; if (cs && cs.wall <= 1.2 + 1e-9) notes.push('Walls are already 1.2 mm, the thinnest that prints.'); }
    if (rc.target != null) {
      // a level: "compact" = 1, "super compact" = 2, "even smaller" = one more than the enclosure has, "less compact" = one back
      const same = rc.step !== 0 && rc.target === (cs ? cs.level : 0);
      const stale = !!(project && project.pcb && project.pcb.stale); // a part moved, went or changed role since the design: redesign at this level, never "already at the smallest"
      if (same && stale) { o.compact = rc.target; said.push('redesigned around the parts as they are now'); }
      else if (same) floorMsg = rc.step > 0 ? floorText(project) + (() => { const w = withoutTallest(project); return w ? ' ' + assumedTallText(w) : ''; })() : 'Already at normal size. Say "roomy" for 3 mm of space.';
      else {
        o.compact = rc.target; said.push(rc.step ? rc.label : rc.target >= 2 ? 'super compact' : 'compact');
        if (rc.target >= 1 && !rc.step) { wall = wall ?? 1.2; clr = clr ?? 0.2; }
      }
    }
    if (o.architecture === 'clamshell') { if (o.compact >= 1) notes.push('A clamshell is built at the normal size: its lip and screw bosses need 1.6 mm walls.'); }
    else if (o.architecture === 'snap') {
      if (o.compact >= 1) notes.push('A snap-fit is built at the normal size: its lip and snap hooks need 1.6 mm walls.');
      if (has(t, /\b(?:screwed|bolted)\b|\b(?:with|and|using)\s+(?:m\d(?:\.\d)?\s+)?screws?\b/)) notes.push('I ignored the screws: a snap-fit has none, its halves clip together.');
    } else if (o.architecture === 'slide') {
      if (o.compact >= 1) notes.push('A sliding lid is built at the normal size: its rails need 2 mm walls.');
      if (has(t, /\b(?:with|and|using)\s+(?:m\d(?:\.\d)?\s+)?screws?\b|\bscrewed\b/)) notes.push('I ignored the screws: a sliding lid has none.');
    }
    else if (has(t, /\b(?:no|without)\s+screws?\b/)) { o.screws = false; said.push('without screws'); }
    else if (has(t, /\b(with|and|using)\s+(?:m\d(?:\.\d)?\s+)?screws?\b|\bscrewed\b|\bscrew (?:holes|bosses)\b/)) { o.screws = true; said.push('with screws'); }
    const fz = /\bm(2(?:\.5)?|3)\b/.exec(t); if (fz && o.screws !== false && !/^(?:snap|slide)$/.test(o.architecture || (cs && cs.feature.architecture) || '')) { o.fastener = `M${fz[1]}`; said.push(`M${fz[1]} screws`); }
    if (has(t, /\b(rugged|thick|tough|sturdy|robust|heavy[- ]duty|protective)\b/)) {
      if (o.compact >= 1 && !rc.step) notes.push(`I ignored "rugged": it conflicts with "compact" (${wall ?? 1.2} mm walls). Say "${wall != null && wall > 1.2 ? wall : 2.5} mm walls" for stronger walls, or drop "compact".`);
      else { wall = wall ?? 3; clr = clr ?? 1; said.push('rugged'); }
    }
    if (has(t, /\b(roomy|spacious|generous|airy|room to breathe)\b/)) { clr = clr ?? 3; said.push('roomy'); }
    if (wall != null) {
      o.wall = Math.min(6, Math.max(1.2, wall)); said.push(`wall ${o.wall} mm`);
      if (wall < 1.2) notes.push(`Raised the wall from ${wall} mm to 1.2 mm, the thinnest that prints.`);
      if (wall > 6) notes.push(`I lowered the wall from ${wall} mm to 6 mm, the most Forge makes.`);
    }
    if (clr != null) { o.clearance = Math.min(10, Math.max(0, clr)); said.push(`${o.clearance} mm around the parts`); }
    if (has(t, /\b(?:ports?|connectors?|usb|hdmi)\b[^.,;]*\b(?:open|accessible|exposed|reachable|free|clear|usable)\b|\b(?:open|accessible|exposed|reachable|free|clear|usable)\s+(?:ports?|connectors?)\b|\bwith (?:the )?(?:ports|connectors)\b/) && !has(t, /\b(?:ports?|connectors?)\b[^.,;]*\b(?:closed|sealed|covered|blocked)\b/)) notes.push(portsNote(project, asm, o, wall, clr));
    if (has(t, /\b(dense|fine|small cells)\b/)) o.textureDensity = 1.6; if (has(t, /\b(coarse|large cells|big cells)\b/)) o.textureDensity = 0.6;
    const w = num(t, /(\d+(?:\.\d+)?)\s*w(?:att|atts)?\b/); if (w != null && w <= 500) { o.power_W = w; said.push(`${w} W of board heat`); }
    if (o.style === 'bullet' && o.compact >= 1) said.push('the snout adds length to a compact body');
    // explicit negations: honoured when they map to an op (a part to delete, vents, the pattern, screws), otherwise said as ignored with the reason
    for (const m of t.matchAll(/\b(?:without|no)\s+(?:the\s+|a\s+|an\s+|any\s+)?([a-z0-9][a-z0-9 _\-]*?)(?=\s*(?:[,.;:]|\band\b|\bwith\b|\bbut\b|$))/g)) {
      const w = m[1].trim(); if (/^screws?$/.test(w)) continue; if (o.architecture === 'snap' && /^tools?$/.test(w)) continue; // "without tools" is the snap-fit's word
      if (/^(?:vents?|vent slots?|ventilation|slots|air holes?)$/.test(w)) { o.vents = false; said.push('no vents'); continue; }
      if (/^(?:patterns?|textures?|honeycomb|cells?)$/.test(w)) { o.style = 'monolith'; said.push('plain body, no pattern'); continue; }
      if (/^(?:ports?|connectors?|openings?|cutouts?)$/.test(w)) { notes.push(`I ignored "${m[0].trim()}": every edge connector gets an opening. To close one, point at it, or delete the part.`); continue; }
      const f = findPartIn(project, w);
      if (f.i != null && project.assets[f.id].parts[f.i].tag === 'board') notes.push(`I ignored "${m[0].trim()}": the board cannot be left out.`);
      else if (f.i != null) { if (!pre.some((x) => x.part === f.i)) { pre.push({ op: 'delete_part', asset: f.id, part: f.i }); said.push(`without ${nice(f.name)}`); } }
      else if (f.many) notes.push(`I ignored "${m[0].trim()}": "${w}" fits ${f.many.length} parts (${f.many.slice(0, 4).join(', ')}${f.many.length > 4 ? ', ...' : ''}). Name one of them.`);
      else notes.push(`I ignored "${m[0].trim()}": no part of the board is called "${w}".`);
    }
    if (floorMsg && (pre.length || Object.keys(o).length > 2)) { floorMsg = ''; said.push('the level stays at the smallest it reaches'); } // the headline follows what happened, not the pre-change state
    if (negOnly && !pre.length && Object.keys(o).length === 2) { floorMsg = notes.join(' ') || floorMsg; notes.length = 0; } // only a negation that maps to nothing: no redesign, just the reason
    if (o.clearance != null && o.clearance < 0.2) notes.push(`${o.clearance} mm of clearance leaves no room for print tolerance, so the parts may not slide in; the exact check still has to pass, and Undo brings the other back.`);
    if (o.architecture === 'clamshell') notes.push(clamshellNote(project, asm, o));
    else if (o.architecture === 'snap' || o.architecture === 'slide') { const n = archNote(project, asm, o); if (n) notes.push(n); }
    if (cs && !pre.length) { const k = keptNote(project, asm, o, typed); if (k) notes.push(k); }
    if (pre.length) ops.push(...pre);
    if (pre.length || !(floorMsg && Object.keys(o).length === 2) && !(negOnly && Object.keys(o).length === 2)) ops.push(o); // "even smaller" at the floor changes nothing and says why
  }
  const amb = has(t, /\b(ambient|room|outside|outdoor|summer|hot day|car|cabinet|ambient temperature)\b/) ? num(t, /(-?\d+(?:\.\d+)?)\s*(?:°|deg(?:rees)?)?\s*c\b/) : null;
  if (amb != null && amb >= -40 && amb <= 90) { ops.push({ op: 'set_ambient', ambient: { temperature_K: +(amb + 273.15).toFixed(2) } }); said.push(`ambient ${amb} °C`); }
  const ru = (asm && wantsDesign) || /\b(?:wall|clearance|mm|compact)\b/.test(t) ? null : readUse(t);
  if (ru && ru.note) notes.push(ru.note); else if (ru) { ops.push({ op: 'set_use', use: ru.use }); said.push(ru.said); }
  const fan = num(t, /(\d+(?:\.\d+)?)\s*m\/s/);
  if (fan != null && fan >= 0 && fan <= 100) { ops.push({ op: 'set_ambient', ambient: { airspeed_ms: fan } }); said.push(`${fan} m/s air`); }

  if (wantsRun && (!ops.some((o) => o.op === 'design_enclosure') || has(t, /\b(then|and then|and run|and analy[sz]e|and check|run|analy[sz]e|how hot)\b/))) {
    if (dr && dr.run) run = dr.run;
    else if (has(t, /\b(3d heat|thermal 3d|heat 3d|voxel)\b/)) run = 'thermal3d';
    else if (has(t, /\b(airflow|air flow|flow|vents?|fan|convection|cfd)\b/)) run = 'airflow';
    else if (has(t, /\b(strength|structural|stress|drop|load|stiff\w*)\b/) || sen.question && has(t, /\b(?:strong|survive|break|hold)\b/)) run = 'structural';
    else if (has(t, /\b(heat|thermal|temperature|hot|cool\w*|degrees)\b/) || has(t, /\b(analy[sz]e|analysis|simulate)\b/)) run = 'thermal';
  }
  if (dr) { // the direct changes: one design at most, before what is set on top of it
    const own = dr.ops.filter((o) => o.op === 'design_enclosure'), d = ops.find((o) => o.op === 'design_enclosure');
    for (const { op, ...o } of own) { if (d) for (const k of Object.keys(o)) d[k] = d[k] ?? o[k]; else ops.unshift({ op, asset: asm, ...o }); }
    ops.push(...dr.ops.filter((o) => o.op !== 'design_enclosure')); said.unshift(...dr.said);
    if (own.length && !d && asm) { const k = keptNote(project, asm, ops.find((o) => o.op === 'design_enclosure')); if (k) notes.push(k); }
  }
  let rest = t; for (const m of read) rest = rest.replace(m, ' ');
  const unread = sen.question ? [] : [...unreadWords(rest, KNOWN), ...(rest.match(aboutThing ? /\b(?:screws?|holes?|bolts?|buttons?|text|labels?|standoffs?|bosses|boss|ribs?|corners?|leds?|lip|feet)\b/g : adding ? /\bfans?\b/g : /$^/) || [])].filter((w, i, a) => a.indexOf(w) === i), acts = ops.length > 0 || !!run || !!floorMsg, understood = acts || !!(dr && (said.length || notes.length));
  let msg;
  if (!understood) {
    const what = sen.question ? 'cannot answer that' : `found nothing to do${unread.length ? ` with ${quoted(unread)}` : ''}`;
    msg = `No AI model is set up: simple rules ${what}. Nothing changed. ${asm ? 'Try "compact enclosure with a honeycomb pattern", "make it red", "2 mm wider" or "run the heat analysis".' : 'Import a board first (Import, PCB assembly).'} Add an AI key in Settings for free-form requests.`;
  } else if (floorMsg && !ops.length && !run) msg = floorMsg + RULED;
  else {
    const des = ops.some((o) => o.op === 'design_enclosure'), list = said.join(', ');
    msg = (floorMsg ? floorMsg + ' ' : '') + (des ? `Designed a fitted enclosure (${list || 'default settings'}).` : dr && dr.said.length ? `Done: ${list}.` : said.length ? `Set ${list}.` : '') + (run ? ` Running the ${run === 'thermal3d' ? 'heat 3D' : run === 'thermal' ? 'heat' : run} analysis.` : '') + RULED;
    if (dr && !ops.length && !run) msg = (said.length ? `Nothing to change: ${list}.` : 'Nothing changed.') + RULED;
  }
  if (understood) {
    if (unread.length && acts) notes.push(`Not used: ${quoted(unread)}.`);
    if (notes.length && (acts || dr)) msg = msg.replace(RULED, ` ${notes.join(' ')}${RULED}`).trim();
  }
  if (!understood) return { ops, run, say: msg, understood, plain: !!cs };
  return { ops, run, say: msg, understood };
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
