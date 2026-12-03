// A prompt that needs no model. When no AI is configured (or a person picks "No model"), the words of a request are read by plain rules
// and turned into the same typed ops the copilot would produce (design_enclosure, set_ambient) plus an analysis to run. It understands a
// small, honest vocabulary and says what it understood; anything else it says it could not read. It never invents geometry.
import { readCompact, COMPACT_ANY } from './compact-words.js';
import { compactState, floorText } from './compact.js';
import { pcbFromTags } from './pcb-tags.js';
import { portCutouts } from './assembly-design.js';
import { planParts } from './part-words.js';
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

  const rc = readCompact(t, project); // the compaction words, read against the enclosure there is now (src/compact-words.js: the one list both tests use)
  const wantsDesign = rc.words || has(t, /\b(enclosure|case|housing|box|shell|design|make|build|fit(ted)?|rugged|tough|sturdy|style|pattern|honeycomb|texture)\b/);
  const wantsRun = has(t, /\b(analy[sz]e|analysis|simulate|run|check|test|how hot|heat|thermal|temperature|hot|airflow|air flow|flow|vents?|fan|strength|structural|stress|drop)\b/);
  if (asm && wantsDesign && !has(t, /^\s*(run|analy[sz]e|how hot)/)) {
    const o = { op: 'design_enclosure', asset: asm };
    if (has(t, /\b(bullet|tapered|snout|streamlin\w*|aerodynamic)\b/)) { o.style = 'bullet'; said.push('tapered (bullet) body'); }
    else if (has(t, /\b(honeycomb|hex(agonal)?|pattern(ed)?|textur\w+|cell|voronoi|organic|lattice|mesh pattern)\b/)) { o.style = 'cell'; said.push('cell pattern'); }
    else if (has(t, /\b(plain|simple|clean|smooth|straight|monolith)\b/)) { o.style = 'monolith'; said.push('plain body'); }
    let wall = num(t, /(\d+(?:\.\d+)?)\s*mm\s*(?:thick\s*)?walls?/) ?? num(t, /walls?\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)\s*mm/);
    let clr = num(t, /(\d+(?:\.\d+)?)\s*mm\s*(?:of\s*)?(?:clearance|gap|space|room|spacing)/) ?? num(t, /(?:clearance|gap|space|room|spacing)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)\s*mm/);
    if (rc.target != null) {
      // a level: "compact" = 1, "super compact" = 2, "even smaller" = one more than the enclosure has, "less compact" = one back
      const same = rc.step !== 0 && rc.target === (cs ? cs.level : 0);
      if (same) floorMsg = rc.step > 0 ? floorText(project) : 'The enclosure is already at the normal size; say "roomy" for 3 mm of space around the parts.';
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
    if (!(floorMsg && Object.keys(o).length === 2)) ops.push(o); // "even smaller" at the floor changes nothing and says why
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
  else msg = (floorMsg ? floorMsg + ' ' : '') + (ops.some((o) => o.op === 'design_enclosure') ? `Designing a fitted enclosure (${said.join(', ') || 'default settings'}).` : said.length ? `Set ${said.join(', ')}.` : '') + (run ? ` Running the ${run === 'thermal3d' ? 'heat 3D' : run === 'thermal' ? 'heat' : run} analysis.` : '') + ' (Read by rules: no AI model was used.)';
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
