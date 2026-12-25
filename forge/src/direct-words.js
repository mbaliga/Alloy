// Requests that name one thing to change or to know, read without a model: a colour, a size, a material, the board's watts, a drop height, one opening, the vents, "delete the
// case", "what does it weigh". Each becomes the typed op for it, so an enclosure that is there is not designed again for a sentence that asked for something else.
// Also here: which sentences change nothing (a question, "do not ..."), and which words no rule read. Pure functions; local-prompt.js puts them together.
import { applyOps } from '../../packages/core/src/model.js';
import { bodyNames, madeBodies } from '../../packages/core/src/bodies.js';
import { fieldValue, isLinked } from '../../packages/core/src/expr.js';
import { stationsForAI } from '../../packages/core/src/enclosure-stations.js';
import { boardPart } from '../../packages/core/src/analysis/defaults.js';
import { autoRows } from '../../packages/core/src/vent-rows.js';
import { densityText, massOf } from '../../packages/core/src/weight.js';
import { findPartIn } from './part-words.js';
import { N, LEN, TO_MM } from './word-lengths.js';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, S = (v) => String(r2(v));
const encOf = (P) => ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const plainErr = (e) => String(e.message || e).replace(/ — .*$/, '').replace(/^set_enclosure_stations /, '');

// ───────── what kind of sentence it is
const POLITE = /^\s*(?:please|kindly|(?:can|could|would|will) (?:you|we)(?: please)?|i(?:'d| would) like (?:you )?to|i (?:want|need) (?:you )?to|let'?s|how about|what about|now|then|and|so|ok(?:ay)?|hey|hi|just)\b[,\s]*/;
const QUESTION = /^(?:what|what's|whats|how|why|which|who|where|when|is|are|does|do (?!not\b)|did|has|have|can|could|would|should|will|shall|may|tell me|show me (?:the|how|what))\b/;
const NOT = /^(?:do not|don'?t|dont|never|not|no need to|without (?:changing|touching|moving)|avoid|stop|leave .*\b(?:alone|as (?:it|they|that) (?:is|are)|unchanged)|keep .*\b(?:as (?:it|they|that) (?:is|are)|unchanged|the same|untouched))\b/;
/**
 * { text: the part that asks for something, dropped: [clauses that say what not to do], question: bool }. "make it smaller but do not move the ports" keeps the
 * first half and hands back the second.
 */
export function readSentence(raw) {
  let t = String(raw || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  for (let was = null; was !== t;) { was = t; t = t.replace(POLITE, ''); }
  const question = QUESTION.test(t), dropped = [], keep = [];
  if (question) return { text: t, dropped, question };
  for (const c of t.split(/\s*[;!]\s*|\.\s+|,?\s*\bbut\b\s*|,\s*(?=(?:do not|don'?t|dont|never|not|leave|keep)\b)|\s+(?:and|then)\s+(?=(?:do not|don'?t|dont|never|leave|keep)\b)/)) {
    if (!c) continue; const bare = c.replace(POLITE, '');
    (NOT.test(bare) ? dropped : keep).push(c.replace(/[.,?!\s]+$/, ''));
  }
  return { text: keep.join(', ').replace(/[.,?!\s]+$/, ''), dropped, question };
}

// ───────── the case bodies a request is about
const CASE = '(?:enclosure|case|housing|box|shell)', LID = /\b(?:lid|cap|cover|top half)\b/;
function caseBodies(P) {
  const e = encOf(P); if (!e) return [];
  const made = madeBodies(P); return [e.body || 'Shell', e.capBody || 'Cap'].filter((n, i, a) => made.has(n) && a.indexOf(n) === i);
}
/** The bodies the words mean: one named in full, the lid, the case, else every body when there is only one. */
function targets(t, P) {
  const names = [...bodyNames(P)].filter((n) => madeBodies(P).has(n)), named = names.filter((n) => new RegExp(`(^|[^a-z0-9])${n.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]+')}([^a-z0-9]|$)`).test(t)), cb = caseBodies(P);
  if (LID.test(t) && cb.length > 1 && !named.length) return [cb[1]];
  if (named.length && !(cb.length && named.every((n) => n === cb[0]) && /\b(?:enclosure|case|housing|box)\b/.test(t))) return named;
  return cb.length ? cb : names.length === 1 ? names : [];
}

// ───────── colours
const COLOURS = { red: 'c0392b', orange: 'e67e22', yellow: 'f1c40f', green: '2e9e5b', blue: '2f6fd0', navy: '1f3a68', teal: '1a8f8a', cyan: '25b5c8', turquoise: '2ec4b6', purple: '7d4bc4', violet: '8e5bd6', pink: 'e77fa6', magenta: 'c2388b', brown: '7a5236', beige: 'd8c8a4', cream: 'ece2c6', white: 'f2f2f0', black: '1d1f21', gray: '8a8f94', grey: '8a8f94', silver: 'b9bec4', gold: 'c9a227', olive: '7d7a2e', lime: '9bd32f', maroon: '7b2230' };
const COLOUR = new RegExp(`\\b(?:(light|pale|dark|deep)\\s+)?(${Object.keys(COLOURS).join('|')})\\b|#([0-9a-f]{6})\\b`);
const shade = (hex, how) => (!how ? hex : [0, 2, 4].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16), to = /light|pale/.test(how) ? 255 : 0; return Math.round(v + (to - v) * 0.4).toString(16).padStart(2, '0'); }).join(''));

const MATERIALS = [[/\bpetg\b/, 'petg', 'PETG'], [/\bpla\b/, 'pla', 'PLA'], [/\basa\b/, 'asa', 'ASA'], [/\babs\b/, 'abs', 'ABS'], [/\b(?:nylon|pa ?12)\b/, 'pa12', 'PA12'], [/\b(?:polycarbonate|pc)\b/, 'pc', 'PC'], [/\balumini?um\b/, 'al6061', 'aluminium 6061'], [/\bstainless(?: steel)?\b/, 'stainless-304', 'stainless steel 304']];

// ───────── sizes: x = length, z = width, y = height of the enclosure frame
const AXES = [['length', /\b(?:long|longer|length|short|shorter)\b/], ['width', /\b(?:wide|wider|width|narrow|narrower)\b/], ['height', /\b(?:tall|taller|high|higher|height|low|lower|deep|deeper|depth|flatter)\b/]];
const LESS = /\b(?:shorter|narrower|lower|flatter)\b/, MORE = /\b(?:longer|wider|taller|higher|deeper)\b/;
/** Outer size of the designed case from its own table: { length, width, height, stations }. */
export function caseSize(P) {
  const st = stationsForAI(P), e = encOf(P); if (!st || !e) return null;
  const s = st.stations, cap = (e.architecture || 'sleeve') === 'sleeve' && e.cap !== 'none' ? fieldValue(P, (e.spec.cap || {}).thickness, 0) : 0;
  return { length: r2(s[s.length - 1].x_mm - s[0].x_mm + cap), width: r2(2 * Math.max(...s.map((q) => Math.max(q.half_width_bottom_mm, q.half_width_top_mm)))), height: r2(Math.max(...s.map((q) => q.y_top_mm)) - Math.min(...s.map((q) => q.y_bottom_mm))), stations: s };
}
function sizeOps(P, axis, by, size) {
  const e = encOf(P), tab = e.spec.stations[e.style === 'bullet' ? 'bullet' : e.style === 'organic' && e.spec.stations.organic ? 'organic' : 'monolith'] || [];
  if (axis === 'length') { // the front moves; the rear is where the parts go in and the cap sits
    const front = Math.min(...((P.pcb || {}).components || []).filter((c) => c.box).map((c) => c.box[0]));
    return size.stations.filter((q) => typeof tab[q.i]?.[0] === 'number' && q.x_mm <= front + 0.01 || q.i <= 1 && typeof tab[q.i]?.[0] === 'number').map((q) => ({ i: q.i, x_mm: r2(q.x_mm - by) }));
  }
  if (axis === 'width') return size.stations.map((q) => ({ i: q.i, half_width_bottom_mm: r2(q.half_width_bottom_mm + by / 2), half_width_top_mm: r2(q.half_width_top_mm + by / 2) }));
  return size.stations.map((q) => ({ i: q.i, y_top_mm: r2(q.y_top_mm + by) }));
}
/** The body a name in a request means: its own name, or "the lid", "the case". */
export function bodyCalled(P, name) {
  const n = String(name || '').toLowerCase().trim(), cb = caseBodies(P);
  return [...madeBodies(P)].find((b) => b.toLowerCase() === n) || (cb.length > 1 && /^(lid|cap|cover)$/.test(n) ? cb[1] : cb.length && new RegExp(`^${CASE}$`).test(n) ? cb[0] : null);
}
/** The one box a body is made of, when it is that simple: its size can be set directly. */
function plainBox(P, t) {
  const [b, ...more] = targets(t, P); if (!b || more.length) return null;
  const add = P.features.filter((f) => f.body === b && f.op === 'add' && !f.suppressed), change = P.features.some((f) => f.body === b && ['transform', 'split', 'pattern_body', 'mirror_body', 'align', 'offset_body'].includes(f.type));
  return !change && add.length === 1 && /^(box|shell_box)$/.test(add[0].type) ? add[0] : null;
}

/** The thing a power is said of ("the chip draws 2 W" -> "chip"), or '' when it is the board or the whole device. */
function heatOf(t, pw) {
  const before = t.slice(0, pw.index), after = t.slice(pw.index + pw[0].length), m = /(?:^|[,;]|\band\b)\s*(?:the |my |our )?([a-z][\w -]*?)\s+(?:draws?|uses?|consumes?|dissipates?|burns?|gives? off|puts? out|makes?|runs? at|is)\s+(?:about |around |up to |some )?$/.exec(before) || /^\s*(?:of (?:heat|power)\s+)?(?:in|on|for|from|into|to)\s+(?:the |my |our )?([a-z][\w -]*?)\s*(?:$|[,;]|\band\b)/.exec(after);
  const who = m ? m[1].trim() : ''; return /^(?:how|what|why|when|if|does|will)\b|^(?:|it|this|that|he|she|they|we|you|i|(?:whole |entire |full |main )?(?:board|pcb|circuit|electronics|device|thing|product|unit|system|design|assembly|power|heat|consumption|total|everything|all|enclosure|case|pi|box))$/.test(who) ? '' : who;
}
/**
 * planDirect(text, project, { bodies, focus }) -> { ops, said: [..], notes: [..], run, rest } | null. `rest` is the text without what was read here (the design and analysis
 * rules get it). bodies: the built bodies [{ name, volume, bbox }] for the questions; focus(text, focus): local-focus.js planFocus, for one opening and the vents.
 */
export function planDirect(text, P, { bodies = [], focus = null, question = false } = {}) {
  let t = ` ${text} `; const ops = [], said = [], notes = [], e = encOf(P); let run = null, hit = false, failed = false;
  const cut = (m) => { hit = true; t = t.replace(m, ' '); }, no = (why, all = false) => { hit = true; failed = true; notes.push(why); if (all) t = ' '; }; // all: what is left of the sentence is about the same thing
  const inCase = caseBodies(P), shell = inCase[0];

  if (question) {
    const tg = targets(t, P), bs = bodies.filter((b) => !b.ghost && (!tg.length || tg.includes(b.name)));
    if (/\b(?:weigh\w*|weight|heavy|mass|grams?)\b/.test(t)) {
      if (!bs.length) return { answer: 'Nothing is built yet, so there is no weight to give.' };
      const g = bs.reduce((a, b) => a + massOf(P, b.name, b.volume), 0);
      return { answer: `${bs.map((b) => b.name).join(' and ')}: about ${g < 10 ? r1(g) : Math.round(g)} g printed solid (${densityText(P, bs.map((b) => b.name))}).` };
    }
    if (/\bwalls?\b/.test(t) && e) return { answer: `The walls are ${S(fieldValue(P, e.wall, 1.6))} mm thick, with ${S(fieldValue(P, e.clearance, 0.3))} mm around the parts.` };
    if (/\b(?:big|large|small|size|dimensions?|long|length|wide|width|tall|high|height|deep)\b/.test(t)) {
      if (bs.length) { const lo = [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.bbox.min[k]))), d = [0, 1, 2].map((k) => r1(Math.max(...bs.map((b) => b.bbox.max[k])) - lo[k])); return { answer: `${bs.map((b) => b.name).join(' and ')}: ${e ? `${d[0]} mm long, ${d[2]} mm wide, ${d[1]} mm high` : `${d[0]} × ${d[1]} × ${d[2]} mm`}.` }; }
      const c = e && caseSize(P); if (c) return { answer: `The case is ${r1(c.length)} mm long, ${r1(c.width)} mm wide, ${r1(c.height)} mm high.` };
    }
    if (/\bcolou?r\b/.test(t) && tg.length) return { answer: tg.map((n) => `${n}: ${((P.bodies || {})[n] || {}).color || 'the default colour'}`).join(', ') + '.' };
  }

  if (!question) {
    // delete: the case and what stands on it, or one body
    const del = new RegExp(`\\b(?:delete|remove|get rid of|scrap|discard|throw away)\\s+(?:the |my |this |that |whole |entire )*(${CASE}|(?:${[...madeBodies(P)].map((n) => n.toLowerCase().replace(/[^a-z0-9 ]/g, '\\$&')).join('|') || 'zz9'})|lid|cap|cover|vents?|vent slots|ventilation)\\b`).exec(t);
    if (del) {
      const w = del[1], one = [...madeBodies(P)].find((n) => n.toLowerCase() === w) || (/^(lid|cap|cover)$/.test(w) && inCase[1]) || undefined;
      const kill = (names, label) => {
        const fs = P.features.filter((f) => names.includes(f.body) || names.includes(f.wall) || f.type === 'split' && names.includes(f.other));
        if (!fs.length) return no(`There is no ${w} to delete.`);
        const o = fs.slice().reverse().map((f) => ({ op: 'remove_feature', id: f.id })); try { applyOps(P, o, { actor: 'user' }); } catch (x) { return no(`Nothing was deleted: ${plainErr(x)}.`); }
        cut(del[0]); ops.push(...o); said.push(`deleted ${label} (${fs.length} step${fs.length === 1 ? '' : 's'})`);
      };
      if (/^vent/.test(w)) { const rows = P.features.filter((f) => autoRows(P).some((x) => x.f === f) || f.type === 'slot' && f.op === 'cut' && /vent/i.test(f.name || '')); if (!rows.length) no('There are no vents to remove.'); else { cut(del[0]); ops.push(...rows.map((f) => ({ op: 'remove_feature', id: f.id }))); said.push('removed the vents'); } }
      else if (e && (one ? one === shell : new RegExp(`^${CASE}$`).test(w))) kill(inCase, 'the case');
      else if (one) { if (e && one === inCase[1]) { if ((e.architecture || 'sleeve') === 'sleeve') { cut(del[0]); ops.push({ op: 'update_feature', id: e.id, set: { cap: 'none' } }); said.push(`${one} left out, so the rear is open`); } else no(`${one} is half of this case, so it cannot be left out.`); } else kill([one], one); }
      else no(`There is no ${w} to delete.`);
    }

    // colour
    for (let k = 0, col; k < 4 && (col = COLOUR.exec(t)) && !/\b(?:led|leds|light pipe|wires?|cables?)\b/.test(t); k++) {
      const parts = t.split(/,|\band\b/), own = parts.find((x) => x.includes(col[0])), where = targets(own, P), done = ops.filter((o) => o.op === 'set_body_color').map((o) => o.body), tg = (where.length ? where : targets(t, P)).filter((b) => !done.includes(b)), hex = '#' + (col[3] || shade(COLOURS[col[2]], col[1]));
      if (!tg.length) { t = t.replace(col[0], ' '); no(madeBodies(P).size ? `Which body should be ${col[0]}? Name one of ${[...madeBodies(P)].slice(0, 5).join(', ')}.` : 'There is no body to colour yet.'); }
      else { cut(col[0]); t = t.replace(/\b(?:colou?r(?:ed)?|paint(?:ed)?|dye)\b/g, ' ').replace(LID, ' '); for (const b of tg) ops.push({ op: 'set_body_color', body: b, color: hex }); said.push(`${tg.join(' and ')} ${col[0]}`); }
    }

    // material
    const mat = MATERIALS.find(([re]) => re.test(t));
    if (mat) { const tg = targets(t, P); if (!tg.length) no('There is no body to give a material yet.'); else { cut(mat[0]); t = t.replace(/\b(?:material|plastic|print(?:ed)?|out of|made (?:of|from))\b/g, ' '); for (const b of tg) ops.push({ op: 'set_body_material', body: b, material: mat[1] }); said.push(`${tg.join(' and ')} in ${mat[2]}`); } }

    // one opening: "make the usb port bigger"
    const OPEN = /\b(?:ports?|openings?|connectors?|sockets?|jacks?|cut-?outs?|usb(?:[- ]?c)?|hdmi|ethernet)\b/, CHANGE = /\b(?:bigger|larger|wider|taller|smaller|narrower|tighter|close[ds]?|cover|seal|enlarge|widen|shrink|reopen|restore)\b/;
    if (e && focus && OPEN.test(t) && CHANGE.test(t)) {
      const cs = ((P.pcb || {}).components || []).filter((c) => c.opening), phrase = t.replace(CHANGE, ' ').replace(new RegExp(`${N}\\s*${LEN}\\b`), ' ').replace(/\b(?:make|the|a|an|by|ports?|openings?|connectors?|sockets?|jacks?|cut-?outs?|hole|for|to|of|please|all|every)\b/g, ' ').trim();
      const f = phrase ? findPartIn(P, phrase) : { none: true }, words = phrase.split(' ').filter(Boolean), byName = cs.filter((c) => words.length && words.every((w) => c.name.toLowerCase().includes(w.replace(/s$/, ''))));
      const pick = byName.length ? byName : phrase || cs.length === 1 || !/\b(?:ports|openings|connectors)\b/.test(t) ? cs.length === 1 && !phrase ? cs : [] : cs, asset = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly');
      if (f.i != null && !byName.length) no(`${f.name} has no opening to change.`, true);
      else if (!pick.length || pick.length > 1 && phrase) no(`Which opening? ${pick.length ? `"${phrase}" fits ${pick.map((c) => c.name).join(', ')}` : phrase ? `None is called "${phrase}": there is ${cs.map((c) => c.name).join(', ') || 'none'}` : `There is ${cs.map((c) => c.name).join(', ') || 'none'}`}. No opening was changed.`, true);
      else {
        let Q = P; const got = [];
        for (const c of pick) { const i = Q.assets[asset].parts.findIndex((p) => p.name === c.name || p.name.replace(/[^A-Za-z0-9_ -]/g, '') === c.name || findPartIn(P, c.name).name === p.name), r = i >= 0 && focus(t.replace(/\b(ports|openings|connectors)\b/g, 'opening').trim(), { kind: 'part', asset, i }, Q); if (r && r.ops && r.ops.length) { ops.push(...r.ops); got.push(c.name); if (pick.length === 1) notes.push(r.say); } }
        if (got.length) { hit = true; t = ' '; if (pick.length > 1) said.push(`the openings for ${got.join(', ')}`); } else no('That opening could not be changed.', true);
      }
    }
    // the vents, thicker or thinner walls: as if the case were pointed at
    const VENTS = /\b(?:vents?|vent slots?|slots?|ventilation|air holes?)\b/;
    if (e && focus && shell && VENTS.test(t)) {
      const rows = autoRows(P).map((x) => x.f), w = new RegExp(`${N}\\s*${LEN}\\s*(?:wide\\s+)?vents?\\b|vents?\\b[^.,;]*?${N}\\s*${LEN}\\s*wide\\b`).exec(t);
      if (w && rows.length) { const mm = TO_MM(w[1] || w[3], w[2] || w[4]), most = Math.min(...rows.map((f) => Math.abs(fieldValue(P, f.patD[0], 4.6)))) - 0.8; if (!(mm >= 0.4 && mm <= most)) no(`Vents can be 0.4 to ${S(most)} mm wide at this spacing. They were not changed.`, true); else { cut(w[0]); t = t.replace(VENTS, ' '); for (const f of rows) ops.push({ op: 'update_feature', id: f.id, set: { width: S(mm) } }); said.push(`vents ${S(mm)} mm wide`); } }
      else if (/\b(?:bigger|larger|wider|smaller|narrower|more|fewer|less|extra|another|longer|shorter)\b/.test(t) && rows.length) { const r = focus(t.trim(), { kind: 'body', name: shell }, P); if (r && r.ops && r.ops.length) { hit = true; ops.push(...r.ops); notes.push(r.say); t = ' '; } }
      else if (/\b(?:add|with|put|give|cut|more)\b/.test(t) && !/\b(?:no|without)\b/.test(t)) { if (rows.length) no('It already has vents. Say "more vents" or "wider vents".', true); else { cut(VENTS); t = t.replace(/\b(?:add|with|put|give|cut|some|more)\b/g, ' '); ops.push({ op: 'design_enclosure', vents: true }); said.push('vents added'); } }
    }
    if (e && focus && shell && /\b(?:thicker|thicken|stronger|sturdier|stiffer|thinner)\b/.test(t) && !/\b(?:lid|cap|base|floor|here|compact|slim|small\w*)\b/.test(t) && !new RegExp(`${N}\\s*mm`).test(t) && /\b(?:walls?|it|case|enclosure|shell|housing|thicker|stronger|sturdier|stiffer)\b/.test(t)) {
      const m = /\b(?:thicker|thicken|stronger|sturdier|stiffer)\b/.exec(t);
      if (m) { const r = focus('thicker walls', { kind: 'body', name: shell }, P); if (r && r.ops && r.ops.length) { cut(m[0]); t = t.replace(/\bwalls?\b/, ' '); const { op, asset, clearance, ...o } = r.ops[0]; ops.push({ op, ...o }); said.push(`wall ${o.wall} mm`); } else no(r && r.say ? r.say : 'The walls are as thick as Forge makes them.'); }
    }
    // "3 mm thick" of a case is its wall
    const th = new RegExp(`\\b${CASE}\\b[^.,;]*?${N}\\s*mm\\s*thick\\b|\\bit\\b[^.,;]*?${N}\\s*mm\\s*thick\\b`).exec(t);
    if (e && th) { const w = +(th[1] || th[2]); cut(th[0]); if (w < 1.2 || w > 6) no(`A wall can be 1.2 to 6 mm thick, not ${w}.`); else { ops.push({ op: 'design_enclosure', wall: w }); said.push(`wall ${w} mm`); } }

    // outer sizes: "100 mm long", "2 mm wider", "width to 40 mm"
    const reSize = new RegExp(`(?:by\\s+)?${N}\\s*${LEN}?\\s*(longer|shorter|wider|narrower|taller|higher|lower|deeper|flatter|long|wide|tall|high|deep)\\b|\\b(longer|shorter|wider|narrower|taller|higher|lower|deeper|flatter)\\s+by\\s+${N}\\s*${LEN}?|\\b(length|width|height|depth)\\s*(?:is|to|of|=|at)?\\s*${N}\\s*${LEN}?`);
    const subject = /\b(?:walls?|holes?|bosses|standoffs?|text|label|lip|gap|clearance|vents?|slots?|ports?|openings?|button|rib)\b/;
    for (let k = 0, m; k < 3 && !subject.test(t) && (m = reSize.exec(t)); k++) {
      const word = m[3] || m[4] || m[7], n = m[1] || m[5] || m[8], u = m[2] || m[6] || m[9], mm = TO_MM(n, u), axis = AXES.find(([, re]) => re.test(word))[0], rel = MORE.test(word) || LESS.test(word);
      cut(m[0]); if (k === 0) t = t.replace(LID, ' ');
      const box = !e && plainBox(P, text);
      if (box) {
        const q = { length: 0, width: 1, height: 2 }[axis], cur = fieldValue(P, box.size[q]), to = rel ? cur + (LESS.test(word) ? -mm : mm) : mm;
        if (isLinked(box.size[q])) { no(`The ${axis} of ${box.body} follows "${box.size[q]}": change that parameter.`); continue; }
        if (!(to > 0)) { no(`${S(to)} mm is not a size.`); continue; }
        ops.push({ op: 'update_feature', id: box.id, set: { size: box.size.map((v, j) => (j === q ? S(to) : v)) } }); said.push(`${box.body} ${S(to)} mm ${{ length: 'long', width: 'wide', height: 'high' }[axis]}`); continue;
      }
      const size = e && caseSize(P); if (!size) { no(e ? 'This case has no size table, so its size cannot be set in words.' : 'There is no case or single box to size.'); continue; }
      const cur = size[axis], to = rel ? cur + (LESS.test(word) ? -mm : mm) : mm, by = to - cur, word2 = { length: 'long', width: 'wide', height: 'high' }[axis];
      if (Math.abs(by) < 0.05) { said.push(`already ${S(cur)} mm ${word2}`); continue; }
      if (axis === 'length' && by < 0) { no(`The parts set the length, ${S(cur)} mm now. Say "smaller" to fit closer around them.`); continue; }
      const op = { op: 'set_enclosure_stations', stations: sizeOps(P, axis, by, size) };
      try { applyOps(P, [op], { actor: 'user' }); ops.push(op); said.push(`the case is ${S(to)} mm ${word2} (was ${S(cur)})`); } catch (x) { no(`The case stays ${S(cur)} mm ${word2}: ${plainErr(x)}.`); }
    }
    if (!hit && e && /\b(?:longer|wider|narrower|taller|deeper|flatter)\b/.test(t) && !subject.test(t)) { const w = /\b(?:longer|wider|narrower|taller|deeper|flatter)\b/.exec(t)[0]; no(`How much ${w}? Say it with a number, like "2 mm ${w}".`); t = t.replace(w, ' '); }
  }

  // the board's watts and the drop height go into the setup the analysis reads
  const pw = new RegExp(`${N}\\s*(mw|milliwatts?|w|watts?)\\b`).exec(t);
  if (pw) {
    const w = +pw[1] * (/^m/.test(pw[2]) ? 0.001 : 1), part = boardPart(P), heat = ((P.analysis || {}).conditions || {}).heat || [], old = heat.find((h) => h.id === 'board') || heat.find((h) => h.assumed) || (heat.length === 1 ? heat[0] : null);
    if (w > 500) no(`${w} W is more than Forge takes (500 W).`);
    else if (heatOf(t, pw)) {
      const who = heatOf(t, pw), f = findPartIn(P, who), c = f.i != null && ((P.pcb || {}).components || []).find((x) => x.source === f.id && x.part === f.i), was = c && heat.find((h) => h.target && h.target.pcb === c.name);
      if (!c) no(f.many ? `Which part draws ${w} W? "${who}" fits ${f.many.slice(0, 5).join(', ')}. No power was changed.` : `There is no part called "${who}" to put ${w} W on, so no power was changed.`, true);
      else { cut(pw[0]); t = t.replace(who, ' ').replace(/\b(?:power|consum\w*|draws?|dissipat\w*|uses?|heat of)\b/g, ' '); const { assumed, basis, ...rest } = was || { id: `part-${c.name}`.replace(/[^\w-]+/g, '-'), target: { pcb: c.name } }; ops.push({ op: 'set_condition', list: 'heat', item: { ...rest, power_W: +w.toFixed(4) } }); said.push(`${+w.toFixed(4)} W of heat in ${c.name}`); }
    } else if (!old && !part) no('There is no board part to put the watts on.');
    else { cut(pw[0]); t = t.replace(/\b(?:power|consum\w*|draws?|dissipat\w*|uses?|heat of)\b/g, ' '); const { assumed, basis, ...rest } = old || { id: 'board', target: { pcb: part && part.name } }; ops.push({ op: 'set_condition', list: 'heat', item: { ...rest, power_W: +w.toFixed(4) } }); said.push(`${+w.toFixed(4)} W of heat in ${rest.target.pcb || rest.target.body}`); }
  }
  const drop = new RegExp(`\\b(?:drop\\w*|fall\\w*|fell)\\b[^.;]*?${N}\\s*${LEN}(?![a-z])|${N}\\s*${LEN}\\s*(?:drop|fall)\\b`).exec(t);
  if (drop) {
    const m = TO_MM(drop[1] || drop[3], drop[2] || drop[4]) / 1000; cut(drop[0]);
    if (!(m >= 0.01 && m <= 100)) no(`A drop can be from 0.01 to 100 m, not ${m}.`);
    else { const ID = 'xyz.mdhv.structural', { assumed_preset, ...cur } = ((P.ext || {})[ID] || {}).settings || {}; void assumed_preset; ops.push({ op: 'ext_set', id: ID, key: 'settings', value: { ...cur, preset: 'drop', drop_m: +m.toFixed(3), ...(cur.preset_dir ? {} : { preset_dir: e ? '-y' : '-z' }) } }); said.push(`a drop from ${+m.toFixed(3)} m`); run = 'structural'; }
  }
  return hit ? { ops, said, notes, run, rest: t.replace(/\s+/g, ' ').trim(), failed } : null;
}

// ───────── words nobody read
const STOP = /^(?:add|a|an|the|this|that|these|those|it|its|my|our|your|me|us|i|we|you|is|are|be|been|was|to|of|for|from|in|on|at|by|with|and|or|so|as|if|then|than|into|onto|out|up|off|over|around|about|please|make|made|making|do|does|did|done|get|gets|got|have|has|had|give|put|set|let|want|wants|need|needs|like|would|could|can|will|should|shall|just|also|too|very|much|more|most|less|some|any|all|each|every|own|new|bit|little|lot|really|quite|now|again|still|even|only|same|way|thing|things|one|ones|there|here|them|they|his|her|enclosure|case|housing|box|shell|body|bodies|lid|cap|cover|base|design|board|pcb|parts|part|device|model|print|printed|mm|cm|m|w|c|deg|degrees|watts|watt|number|how|what|which|why|where|when|who|while|use|used|using|run|runs|test|tests|check|checks|show|tell|keep|change|look|looks|see|sure)$/;
/** The content words of `rest` that no rule knows. `known`: a RegExp of the words the rules read. */
export function unreadWords(rest, known) {
  const words = String(rest || '').toLowerCase().replace(/["“”()?!,;:]/g, ' ').split(/\s+/).map((w) => w.replace(/^['.\-]+|['.\-]+$/g, '')).filter(Boolean);
  const out = []; for (const w of words) if (!STOP.test(w) && !known.test(w) && !out.includes(w)) out.push(w);
  return out;
}
