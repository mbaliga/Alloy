// A prompt that needs no model. When no AI is configured (or a person picks "No model"), the words of a request are read by plain rules
// and turned into the same typed ops the copilot would produce (design_enclosure, set_ambient) plus an analysis to run. It understands a
// small, honest vocabulary and says what it understood; anything else it says it could not read. It never invents geometry.
import { readCompact, COMPACT_ANY } from './compact-words.js';
import { compactState, floorText } from './compact.js';
import { pcbFromTags } from './pcb-tags.js';
import { portCutouts } from './assembly-design.js';
import { planParts, findPartIn } from './part-words.js';
import { withoutTallest, assumedTallText, nice } from './compact-lever.js';
const has = (t, re) => re.test(t);
const num = (t, re) => { const m = t.match(re); return m ? parseFloat(m[1]) : null; };

/** localPlan(text, project) -> { ops, run, say, understood }. `run` is 'thermal' | 'thermal3d' | 'airflow' | 'structural' | null. */
export function localPlan(text, project) {
  const pw = planParts(text, project); if (pw) return pw; // delete / hide / move / rename a part of the imported assembly (src/part-words.js)
  const t = String(text || '').toLowerCase();
  const asm = Object.keys((project && project.assets) || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  const ops = [], said = [], notes = [];
  let run = null, floorMsg = '';
  const cs = project ? compactState(project) : null;

  // lever phrases the reply itself recommends ("0.1 mm clearance", "wall 1 mm", "thinner walls") are a design request once an enclosure exists
  const NUM = '(\\d+(?:\\.\\d+)?)';
  let wall = num(t, new RegExp(NUM + '\\s*mm\\s*(?:thick\\s*)?walls?')) ?? num(t, new RegExp('walls?\\s*(?:of|at|=)?\\s*' + NUM + '\\s*mm'));
  let clr = num(t, new RegExp(NUM + '\\s*mm\\s*(?:of\\s*)?(?:clearance|gap|space|room|spacing)')) ?? num(t, new RegExp('(?:clearance|gap|space|room|spacing)\\s*(?:of|at|=)?\\s*' + NUM + '\\s*mm'));
  const THIN = /\b(?:thinner|thin|slimmer|thinnest|minimum)\s+walls?\b/, thinWalls = !!cs && THIN.test(t);
  const hasNeg = !!cs && /\b(?:without|no)\s+(?:the\s+|a\s+|an\s+|any\s+)?[a-z0-9]/.test(t);
  const lever = !!cs && (wall != null || clr != null || thinWalls);
  const rc = readCompact(thinWalls ? t.replace(THIN, ' ') : t, project); // the compaction words, read against the enclosure there is now (src/compact-words.js: the one list both tests use)
  const baseWords = has(t, /\b(enclosure|case|housing|box|shell|design|make|build|fit(ted)?|rugged|tough|sturdy|style|pattern|honeycomb|texture)\b/);
  const wantsDesign = rc.words || baseWords || lever || hasNeg;
  const negOnly = !rc.words && !baseWords && !lever;
  const wantsRun = has(t, /\b(analy[sz]e|analysis|simulate|run|check|test|how hot|heat|thermal|temperature|hot|airflow|air flow|flow|vents?|fan|strength|structural|stress|drop)\b/);
  if (asm && wantsDesign && !has(t, /^\s*(run|analy[sz]e|how hot)/)) {
    const o = { op: 'design_enclosure', asset: asm };
    if (has(t, /\b(bullet|tapered|snout|streamlin\w*|aerodynamic)\b/)) { o.style = 'bullet'; said.push('tapered (bullet) body'); }
    else if (has(t, /\b(honeycomb|hex(agonal)?|pattern(ed)?|textur\w+|cell|voronoi|organic|lattice|mesh pattern)\b/)) { o.style = 'cell'; said.push('cell pattern'); }
    else if (has(t, /\b(plain|simple|clean|smooth|straight|monolith)\b/)) { o.style = 'monolith'; said.push('plain body'); }
    const pre = [];
    if (thinWalls && wall == null) { wall = 1.2; if (cs && cs.wall <= 1.2 + 1e-9) notes.push('The walls are already 1.2 mm, the thinnest Forge prints reliably, so there is nothing thinner to give.'); }
    if (rc.target != null) {
      // a level: "compact" = 1, "super compact" = 2, "even smaller" = one more than the enclosure has, "less compact" = one back
      const same = rc.step !== 0 && rc.target === (cs ? cs.level : 0);
      if (same) floorMsg = rc.step > 0 ? floorText(project) + (() => { const w = withoutTallest(project); return w ? ' ' + assumedTallText(w) : ''; })() : 'The enclosure is already at the normal size; say "roomy" for 3 mm of space around the parts.';
      else {
        o.compact = rc.target; said.push(rc.step ? rc.label : rc.target >= 2 ? 'super compact' : 'compact');
        if (rc.target >= 1 && !rc.step) { wall = wall ?? 1.2; clr = clr ?? 0.2; }
      }
    }
    if (has(t, /\b(?:no|without)\s+screws?\b/)) { o.screws = false; said.push('without screws'); }
    else if (has(t, /\b(with|and|using)\s+(?:m\d(?:\.\d)?\s+)?screws?\b|\bscrewed\b|\bscrew (?:holes|bosses)\b/)) { o.screws = true; said.push('with screws'); }
    if (has(t, /\b(rugged|thick|tough|sturdy|robust|heavy[- ]duty|protective)\b/)) {
      if (o.compact >= 1 && !rc.step) notes.push(`I ignored "rugged": thick walls and a small enclosure pull opposite ways, and you asked for the small one (${wall ?? 1.2} mm walls). Say "${wall != null && wall > 1.2 ? wall : 2.5} mm walls" to keep a tight fit with stronger walls, or drop "compact" for a rugged one.`);
      else { wall = wall ?? 3; clr = clr ?? 1; said.push('rugged'); }
    }
    if (has(t, /\b(roomy|spacious|generous|airy|room to breathe)\b/)) { clr = clr ?? 3; said.push('roomy'); }
    if (wall != null) {
      o.wall = Math.min(6, Math.max(1.2, wall)); said.push(`wall ${o.wall} mm`);
      if (wall < 1.2) notes.push(`I raised the wall from ${wall} mm to 1.2 mm: that is the thinnest wall Forge prints reliably.`);
      if (wall > 6) notes.push(`I lowered the wall from ${wall} mm to 6 mm, the most Forge makes.`);
    }
    if (clr != null) { o.clearance = Math.min(10, Math.max(0, clr)); said.push(`${o.clearance} mm around the parts`); }
    if (has(t, /\b(?:ports?|connectors?|usb|hdmi)\b[^.,;]*\b(?:open|accessible|exposed|reachable|free|clear|usable)\b|\b(?:open|accessible|exposed|reachable|free|clear|usable)\s+(?:ports?|connectors?)\b|\bwith (?:the )?(?:ports|connectors)\b/) && !has(t, /\b(?:ports?|connectors?)\b[^.,;]*\b(?:closed|sealed|covered|blocked)\b/)) notes.push(portsNote(project, asm, o, wall, clr));
    if (has(t, /\b(dense|fine|small cells)\b/)) o.textureDensity = 1.6; if (has(t, /\b(coarse|large cells|big cells)\b/)) o.textureDensity = 0.6;
    const w = num(t, /(\d+(?:\.\d+)?)\s*w(?:att|atts)?\b/); if (w != null && w <= 500) { o.power_W = w; said.push(`${w} W of board heat`); }
    if (o.style === 'bullet' && o.compact >= 1) said.push('the snout adds length to a compact body');
    // explicit negations: honoured when they map to an op (a part to delete, vents, the pattern, screws), otherwise said as ignored with the reason
    for (const m of t.matchAll(/\b(?:without|no)\s+(?:the\s+|a\s+|an\s+|any\s+)?([a-z0-9][a-z0-9 _\-]*?)(?=\s*(?:[,.;:]|\band\b|\bwith\b|\bbut\b|$))/g)) {
      const w = m[1].trim(); if (/^screws?$/.test(w)) continue;
      if (/^(?:vents?|vent slots?|ventilation|slots|air holes?)$/.test(w)) { o.vents = false; said.push('no vents'); continue; }
      if (/^(?:patterns?|textures?|honeycomb|cells?)$/.test(w)) { o.style = 'monolith'; said.push('plain body, no pattern'); continue; }
      if (/^(?:ports?|connectors?|openings?|cutouts?)$/.test(w)) { notes.push(`I ignored "${m[0].trim()}": every connector at the board edge gets an opening and the exact check fails if one is closed. To close one, point at it and say so, or delete the part it belongs to.`); continue; }
      const f = findPartIn(project, w);
      if (f.i != null && project.assets[f.id].parts[f.i].tag === 'board') notes.push(`I ignored "${m[0].trim()}": the board is what the enclosure is fitted around, so it cannot be left out.`);
      else if (f.i != null) { if (!pre.some((x) => x.part === f.i)) { pre.push({ op: 'delete_part', asset: f.id, part: f.i }); said.push(`without ${nice(f.name)}`); } }
      else if (f.many) notes.push(`I ignored "${m[0].trim()}": "${w}" fits ${f.many.length} parts (${f.many.slice(0, 4).join(', ')}${f.many.length > 4 ? ', ...' : ''}). Name one of them.`);
      else notes.push(`I ignored "${m[0].trim()}": no part of the board is called "${w}", and the rules do not read that as a feature to leave out.`);
    }
    if (floorMsg && (pre.length || Object.keys(o).length > 2)) { floorMsg = ''; said.push('the level stays at the smallest it reaches'); } // the headline follows what happened, not the pre-change state
    if (negOnly && !pre.length && Object.keys(o).length === 2) { floorMsg = notes.join(' ') || floorMsg; notes.length = 0; } // only a negation that maps to nothing: no redesign, just the reason
    if (o.clearance != null && o.clearance < 0.2) notes.push(`${o.clearance} mm of clearance leaves no room for print tolerance, so the parts may not slide in; the exact check still has to pass, and Undo brings the other back.`);
    if (pre.length) ops.push(...pre);
    if (pre.length || !(floorMsg && Object.keys(o).length === 2) && !(negOnly && Object.keys(o).length === 2)) ops.push(o); // "even smaller" at the floor changes nothing and says why
  }
  const amb = has(t, /\b(ambient|room|outside|outdoor|summer|hot day|car|cabinet|ambient temperature)\b/) ? num(t, /(-?\d+(?:\.\d+)?)\s*(?:°|deg(?:rees)?)?\s*c\b/) : null;
  if (amb != null && amb >= -40 && amb <= 90) { ops.push({ op: 'set_ambient', ambient: { temperature_K: +(amb + 273.15).toFixed(2) } }); said.push(`ambient ${amb} °C`); }
  const fan = num(t, /(\d+(?:\.\d+)?)\s*m\/s/);
  if (fan != null && fan >= 0 && fan <= 100) { ops.push({ op: 'set_ambient', ambient: { airspeed_ms: fan } }); said.push(`${fan} m/s air`); }

  if (wantsRun && (!ops.some((o) => o.op === 'design_enclosure') || has(t, /\b(then|and then|and run|and analy[sz]e|and check|run|analy[sz]e|how hot)\b/))) {
    if (has(t, /\b(3d heat|thermal 3d|heat 3d|voxel)\b/)) run = 'thermal3d';
    else if (has(t, /\b(airflow|air flow|flow|vents?|fan|convection|cfd)\b/)) run = 'airflow';
    else if (has(t, /\b(strength|structural|stress|drop|load|stiff\w*)\b/)) run = 'structural';
    else if (has(t, /\b(heat|thermal|temperature|hot|cool\w*|degrees)\b/) || has(t, /\b(analy[sz]e|analysis|simulate)\b/)) run = 'thermal';
  }
  const understood = ops.length > 0 || !!run || !!floorMsg;
  let msg;
  if (!understood) msg = asm
    ? 'No AI model is set up, so I read your words with simple rules and found nothing to do. Try: "compact enclosure with a honeycomb pattern", "rugged, 3 mm walls", "run the heat analysis", or add an AI key or a local model in Settings for free-form requests.'
    : 'No AI model is set up, so I read your words with simple rules and found nothing to do. Import a board first (Import, PCB assembly), or add an AI key or a local model in Settings.';
  else if (floorMsg && !ops.length && !run) msg = floorMsg + ' (Read by rules: no AI model was used.)';
  else msg = (floorMsg ? floorMsg + ' ' : '') + (ops.some((o) => o.op === 'design_enclosure') ? `Designed a fitted enclosure (${said.join(', ') || 'default settings'}).` : said.length ? `Set ${said.join(', ')}.` : '') + (run ? ` Running the ${run === 'thermal3d' ? 'heat 3D' : run === 'thermal' ? 'heat' : run} analysis.` : '') + ' (Read by rules: no AI model was used.)';
  if (notes.length && ops.length) msg = msg.replace(' (Read by rules: no AI model was used.)', ` ${notes.join(' ')} (Read by rules: no AI model was used.)`);
  return { ops, run, say: msg, understood };
}

/** "Ports open" is how Forge designs every enclosure: say which openings it makes (from the part boxes, no build). */
function portsNote(project, asm, o, wall, clr) {
  try {
    const P = pcbFromTags(project, asm, { addFeature: false }).project;
    const w = o.wall ?? wall ?? 1.6, c = o.clearance ?? clr ?? 0.3, r = portCutouts(P.pcb, w, c);
    if (!r.names.length) return 'Ports open is the default: Forge opens every connector that reaches the board edge, but none reaches an edge on this board, so there are no openings to make.';
    return `Ports open is the default, so no extra step is needed: openings for ${r.names.map((n) => `${n.replace(/\s*\(.*$/, '')} (${r.dirs[n] === '+x' ? 'rear, through the cap' : r.dirs[n]})`).join(', ')}, each the part plus a little margin, and the exact check fails if any is closed.`;
  } catch (_) { return 'Ports open is the default: every connector at the board edge gets an opening through the wall, and the exact check fails if one is closed.'; }
}
