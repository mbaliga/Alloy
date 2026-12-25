// Plain-sentence entry to the F8 modelling tools for the no-model rules planner (local-prompt.js): "sketch a 40 by 20 rectangle and
// extrude it 10 mm", "round the top edges 2 mm", "hollow it 2 mm open top", "subtract Hole from Body", "mirror it across x".
// It returns typed ops (the same ones the copilot writes) or null when the words are not about these tools. It never invents geometry
// it was not told: a missing size takes the default said in the reply.
import { toolGap } from '../../packages/core/src/kernel-tools.js';
import { inMm, SIDE_AXES, frameOfProject, findNamed } from './read-words.js';
import { bodyCalled, caseBodies, unreadWords } from './direct-words.js';
import { isBoxLid } from './box-words.js';

const NUM = '(\\d+(?:\\.\\d+)?)';
const r2 = (v) => +(+v).toFixed(3);
const SIDES = { triangle: 3, square: 4, pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10 };

function bodyNames(P) { return [...new Set(P.features.filter((f) => f.op !== 'ref' && f.body && f.body !== '*').map((f) => f.body))]; }
function findBody(P, t, word) { const f = findNamed(bodyNames(P).map((name) => ({ name })), word); return f.one ? f.one.name : bodyCalled(P, word); }
function uniq(P, taken, base) { const all = new Set([...P.features.map((f) => f.name), ...taken]); if (!all.has(base)) return base; for (let i = 2; ; i++) if (!all.has(`${base} ${i}`)) return `${base} ${i}`; }

// words for a body that name none, and words round a tool that are no body at all
const ANY = /^(?:it|its|this|that|them|these|those|the|a|an|my|our|body|bodies|part|model|shape|solid|thing|object|piece|design|selection|everything|all|both|each|every|case|box|enclosure|housing|shell|edges?|corners?|sides?|faces?|walls?|top|bottom|upper|lower|vertical|horizontal|outer|inner|outside|inside|front|back|rear|left|right|sharp|rounded|round|open|closed|out|by|with|to|at|in|on|of|across|about|over|and|copy|copies|times|hole|holes|x|y|z|[xyz][xyz]|plane|axis|centre|center|origin|sketch|profile|circle|rect\w*|square|slot|polygon|symmetrically|again|please|now|then|mm)$/;

// the words these tools read
const TOOL_WORDS = /^(?:sketch\w*|draw\w*|extrud\w*|revolv\w*|lathe\w*|spin|loft\w*|sweep|swept|fillet\w*|chamfer\w*|bevel\w*|hollow\w*|combin\w*|union|merge|join|subtract|intersect\w*|cut|cuts|remove|pocket|mirror\w*|array|align\w*|stack\w*|pattern|repeat\w*|round|rounded|rounding|edges?|corners?|shape|solid|object|piece|selection|everything|rect(?:angle)?|square|circle|ellipse|slot|triangle|(?:penta|hexa|hepta|octa|nona|deca|poly)gon|radius|r|dia(?:meter)?|wide|width|long|length|tall|high|height|thick|thickness|deep|depth|by|x|y|z|xy|xz|yz|front|back|rear|left|right|top|bottom|upper|lower|vertical|horizontal|outer|inner|outside|inside|sharp|sides?|faces?|plane|through|symmetric\w*|both|ways|mid|midplane|mid-plane|taper\w*|draft\w*|blind|axis|axes|u|smooth|ruled|smoothly|walls?|open|closed|copies|copy|times|instances|apart|spacing|between|pitch|polar|circular|radial|linear|linearly|direction|along|across|above|below|near|next|offset|per|onto|it'?s|b-?rep|kernel|gon|\d+-?(?:gon|sided))$/;

/** planTools(text, project) -> { ops, say } | null */
export function planTools(text, project) {
  const t = inMm(String(text || '').toLowerCase(), { metres: true });
  const P = project || { features: [], settings: {} }, sides = SIDE_AXES[frameOfProject(P)], upAxis = sides.top[1]; // the top of a case is +y, of anything else +z
  const verbs = /\b(sketch|draw|extrude|revolve|lathe|loft|sweep|fillet|chamfer|bevel|hollow|combine|union|merge|subtract|intersect|mirror|array|align|stack)\b|\b(round|rounded)\b.*\b(edges?|corners?)\b|\bshell out\b|\bpattern (?:the|it|this|that)\b/;
  if (!verbs.test(t)) return null;
  const ops = [], said = [], taken = [];
  const used = []; // where in the text a number was read: one that nothing read is asked about, not left out
  const see = (re) => { const m = new RegExp(re.source || re, 'd').exec(t); if (m) m.indices.slice(1).forEach((x) => { if (x) used.push(x); }); return m; };
  const n1 = (_, re) => { const m = see(re); return m ? parseFloat(m[1]) : null; };
  const sketches = () => [...P.features, ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature)].filter((f) => f.type === 'sketch');
  const isOpen = (s) => ['points', 'spline'].includes(s.shape) && s.closed === 'open';
  const lastClosed = () => sketches().filter((s) => !isOpen(s)).pop();
  const lastOpen = () => sketches().filter(isOpen).pop();
  const bodies = () => [...new Set([...bodyNames(P), ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature.body).filter((b) => b && b !== 'Sketches' && b !== '*')])];
  const refuse = (say) => ({ ops: [], say, understood: false });
  // the bodies the words mean: each one named, else the last one made. A name nothing has is asked about: another body is never changed in its place
  const word = (n) => new RegExp(`(?<![a-z0-9])${n.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]+')}(?![a-z0-9])`), spoken = () => {
    const all = bodies(), got = all.filter((n) => word(n).test(t)); if (got.length) return { names: got };
    const lid = /\b(lid|cap|cover)\b/.exec(t), cap = lid && bodyCalled(P, lid[1]); if (cap) return { names: [cap] };
    for (const re of [/\b(?:of|on|from) (?:the |my |this )?([a-z][\w-]*)/g, /\b(?:hollow|shell|mirror|pattern|array|repeat|fillet|chamfer|bevel|round)(?: out)? (?:the |my |this )?(?:(?:top|bottom|vertical|outer|sharp) )?([a-z][\w-]*)/g]) for (const m of t.matchAll(re)) if (!ANY.test(m[1])) return { missing: m[1] };
    if (isBoxLid(P) && !ops.length) { // a box and its lid are one thing in two bodies: neither is changed alone unless it is named
      if (/\b(?:mirror|array|pattern|repeat)\b/.test(t)) return { names: ['Base', 'Lid'] };
      const one = /\b(?:fillet|round|rounded|chamfer|bevel)\b/.test(t) && /\b(top|bottom)\b/.exec(t); return one ? { names: [one[1] === 'top' ? 'Lid' : 'Base'] } : { ask: true };
    }
    return { names: [all.slice(-1)[0] || 'Body'] };
  };
  const unknown = (w) => refuse(w ? `There is no body called "${w}": there is ${bodies().join(', ') || 'none yet'}. Nothing was changed.` : 'Which part, the base or the lid? Say it like "round the edges of the lid 1 mm". Nothing was changed.');
  const noExact = (type) => ((toolGap(P, type) || {}).why ? 'That needs exact curves. A twisted, scaled or flowing step in this design only works without them. Nothing was changed.' : '');
  const needBrep = () => { if (P.settings?.kernel !== 'occt' && !ops.some((o) => o.op === 'set_setting')) { ops.unshift({ op: 'set_setting', key: 'kernel', value: 'occt' }); said.push('switched to the B-rep kernel (needed for this)'); } };

  // sketch ("sketch a 40 by 20 rectangle", "draw a circle 25 mm", "hexagon 30 mm")
  const shp = t.match(/\b(rounded rect(?:angle)?|rect(?:angle)?|square|circle|ellipse|slot|triangle|pentagon|hexagon|heptagon|octagon|nonagon|decagon|polygon)\b/);
  if (/\b(sketch|draw)\b/.test(t) && shp) {
    const kind = shp[1], by = see(new RegExp(NUM + '(?:\\s*mm)?\\s*(?:x|by|×)\\s*' + NUM)), round = /rounded/.test(kind);
    const r = round ? null : n1(t, new RegExp('radius\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*radius')), d = by || r != null ? null : n1(t, new RegExp('(?:diameter|dia)\\s*(?:of\\s*)?' + NUM)) ?? n1(t, new RegExp(`\\b${kind}\\b(?:\\s+of)?\\s*` + NUM)) ?? n1(t, new RegExp(NUM + `(?:\\s*mm)?\\s*(?:wide\\s*)?\\b${kind}\\b`)) ?? (/\bextrude\b/.test(t) ? null : n1(t, new RegExp(NUM + '\\s*mm')));
    const plane = /\b(front|xz)\b/.test(t) ? 'xz' : /\b(side|right|yz)\b/.test(t) ? 'yz' : 'xy';
    const f = { type: 'sketch', name: uniq(P, taken, 'Sketch'), plane };
    if (/rounded/.test(kind)) { f.shape = 'rounded_rect'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); f.r = String(n1(t, new RegExp('\\b(?:corners?|radius|rounded|r)(?:\\s*(?:of|by|at))?\\s*' + NUM + '(?!\\d|\\.\\d|(?:\\s*mm)?\\s*(?:x|by|×))')) ?? n1(t, new RegExp(NUM + '(?:\\s*mm)?\\s*(?:corners?|radius|rounded corners?|rounding)\\b')) ?? 3); }
    else if (/^(rect|square)/.test(kind)) { f.shape = 'rect'; const w = by ? +by[1] : d ?? 40; f.w = String(w); f.h = String(kind === 'square' ? w : by ? +by[2] : w / 2); }
    else if (kind === 'circle') { f.shape = 'circle'; f.w = String(r != null ? r * 2 : d ?? 20); }
    else if (kind === 'ellipse') { f.shape = 'ellipse'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); }
    else if (kind === 'slot') { f.shape = 'slot'; f.w = String(by ? by[1] : d ?? 30); f.h = String(by ? by[2] : 8); }
    else { f.shape = 'polygon'; f.n = String(SIDES[kind] || n1(t, new RegExp(NUM + '[- ]?(?:sides|gon)')) || 6); f.w = String(d ?? 30); }
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
    said.push(`sketched ${f.shape === 'ellipse' ? 'an' : 'a'} ${f.shape.replace('_', ' ')} on ${plane}`);
  }

  // extrude
  if (/\bextrude\b/.test(t)) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Extrude needs a sketch. Say "sketch a 40 by 20 rectangle and extrude it 10 mm", or add a sketch first (Add, Sketch).', understood: false };
    const dist = n1(t, new RegExp('\\bextrude\\b(?:(?!\\b(?:taper|draft)).)*?' + NUM + '(?!\\s*(?:°|deg)|\\d|\\.\\d)')) ?? 10, taper = n1(t, new RegExp('(?:taper|draft)(?:ed)?(?:\\s*(?:of|by|at))?\\s*' + NUM)) ?? n1(t, new RegExp(NUM + '\\s*(?:°|deg\\w*)?\\s*(?:of\\s*)?(?:taper|draft)\\b')) ?? 0;
    const cut = /\b(cut|through|subtract|remove|pocket)\b/.test(t), w = cut ? spoken() : null; if (w && (w.missing || w.ask)) return unknown(w.missing); if (w && w.names.length > 1) return refuse(`Which body should it cut: ${w.names.join(' or ')}? Nothing was changed.`);
    const f = { type: 'extrude', name: uniq(P, taken, 'Extrude'), profile: sk.name, dist: String(dist), mode: /\b(symmetric|both ways|both sides|mid[- ]?plane)\b/.test(t) ? 'symmetric' : /\bthrough\b/.test(t) ? 'through' : 'blind', taper: String(taper), body: cut ? w.names[0] : 'Body', op: cut ? 'cut' : 'add' };
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
    said.push(`extruded "${sk.name}" ${f.mode === 'through' ? 'through' : r2(dist) + ' mm'}${f.mode === 'symmetric' ? ' both ways' : ''}${taper ? `, ${taper} degree draft` : ''}${cut ? ' as a cut' : ''}`);
  }
  // revolve
  if (/\b(revolve|lathe|spin)\b/.test(t)) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Revolve needs a sketch on one side of an axis. Add a sketch first.', understood: false };
    const ang = n1(t, new RegExp(NUM + '\\s*(?:°|deg)')) ?? 360;
    const f = { type: 'revolve', name: uniq(P, taken, 'Revolve'), profile: sk.name, angle: String(ang), axis: /\b(horizontal|u axis)\b/.test(t) ? 'u' : 'v', body: 'Body', op: 'add' };
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f }); said.push(`revolved "${sk.name}" ${ang} degrees`);
  }
  if (/\bsweep\b/.test(t)) {
    const pr = lastClosed(), pa = lastOpen();
    if (!pr || !pa) return { ops: [], say: 'Sweep needs a closed sketch and an open sketch to follow. Make the path with shape points or spline, closed set to open.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'sweep', name: uniq(P, taken, 'Sweep'), profile: pr.name, path: pa.name, body: 'Body', op: 'add' } }); said.push(`swept "${pr.name}" along "${pa.name}"`);
  }
  if (/\bloft\b/.test(t)) {
    const list = sketches().filter((s) => !isOpen(s));
    if (list.length < 2) return { ops: [], say: 'Loft needs two or more closed sketches on different planes. Add them first.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'loft', name: uniq(P, taken, 'Loft'), profiles: list.map((s) => s.name).join('|'), style: /\bsmooth\b/.test(t) ? 'smooth' : 'ruled', body: 'Body', op: 'add' } }); said.push(`lofted ${list.length} sketches`);
  }

  // fillet / chamfer ("round the top edges 2 mm", "chamfer the bottom edges 1 mm")
  const fil = /\b(fillet|round|rounded)\b/.test(t) && /\b(edges?|corners?)\b/.test(t) && !/\brounded rect/.test(t), cha = /\b(chamfer|bevel)\b/.test(t);
  if (fil || cha) {
    const edges = /\bvertical\b/.test(t) ? 'vertical' : /\btop\b/.test(t) ? 'top' : /\bbottom\b/.test(t) ? 'bottom' : 'all';
    const r = n1(t, new RegExp('\\b(?:edges?|corners?)\\b[^,;]*?' + NUM + '\\s*mm')) ?? n1(t, new RegExp(NUM + '\\s*mm')) ?? n1(t, new RegExp('(?:by|to|radius|of|edges?|corners?)\\s*' + NUM)) ?? 1;
    const w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    if (!bodies().length) return { ops: [], say: 'There is no body to round yet.', understood: false };
    if (noExact('fillet')) return refuse(noExact('fillet')); needBrep();
    for (const body of w.names) { const name = uniq(P, taken, cha && !fil ? 'Chamfer' : 'Fillet'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'fillet', name, body, edges, ...(upAxis !== 'z' && /^(?:vertical|top|bottom)$/.test(edges) ? { up: upAxis } : {}), radius: String(r), mode: cha && !fil ? 'chamfer' : 'fillet' } }); }
    said.push(`${cha && !fil ? 'chamfered' : 'rounded'} ${edges === 'all' ? 'all' : `the ${edges}`} edges of ${w.names.join(' and ')} by ${r2(r)} mm`);
  }
  if (/\b(hollow|shell out)\b/.test(t)) {
    const wall = n1(t, new RegExp(NUM + '\\s*mm')) ?? n1(t, new RegExp('\\b(?:to|by|with|walls?|out|it)\\s*' + NUM)) ?? 2, w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    const open = /\bopen (?:the )?(top|bottom)\b|\b(top|bottom) open\b/.exec(t);
    if (noExact('hollow')) return refuse(noExact('hollow')); needBrep();
    for (const body of w.names) { const name = uniq(P, taken, 'Hollow'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'hollow', name, body, wall: String(wall), open: open ? sides[open[1] || open[2]] : /\bclosed\b/.test(t) ? 'none' : sides.top } }); }
    said.push(`hollowed ${w.names.join(' and ')} with ${r2(wall)} mm walls`);
  }

  // combine ("subtract Tool from Body", "union A and B", "intersect A with B")
  let m;
  if ((m = t.match(/\bsubtract\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\b(?:cut|remove)\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/))) {
    const tool = findBody(P, t, m[1]), tg = findBody(P, t, m[2]);
    if (!tool || !tg) return { ops, say: `I could not find ${!tool ? m[1] : m[2]} among the bodies (${[...new Set([...bodies(), ...caseBodies(P)])].join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, 'Subtract'), body: tg, tool, mode: 'subtract' } }); said.push(`subtracted ${tool} from ${tg}`);
  } else if ((m = t.match(/\b(combine|union|merge|join|intersect)\s+(?:the\s+)?([\w-]+)\s+(?:and|with|into|to)\s+(?:the\s+)?([\w-]+)/))) {
    const a = findBody(P, t, m[2]), b = findBody(P, t, m[3]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[2] : m[3]} among the bodies (${[...new Set([...bodies(), ...caseBodies(P)])].join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const mode = m[1] === 'intersect' ? 'intersect' : 'union';
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, mode === 'union' ? 'Union' : 'Intersect'), body: a, tool: b, mode } }); said.push(`${mode === 'union' ? 'joined' : 'intersected'} ${a} and ${b}`);
  }
  // mirror, pattern, align
  if ((m = t.match(/\bmirror\b[^.]*?\b(?:across|about|over|in|on)\s+(?:the\s+)?([xyz])\b/)) || (/\bmirror\b/.test(t) && (m = [null, 'x']))) {
    const off = n1(t, new RegExp('(?:at|offset|=)\\s*(?:by\\s*|[xyz]\\s*=?\\s*)?' + NUM)) ?? 0, w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    for (const body of w.names) { const name = uniq(P, taken, 'Mirror'); taken.push(name); ops.push({ op: 'add_feature', feature: { type: 'mirror_body', name, body, plane: m[1], offset: String(off) } }); } said.push(`mirrored ${w.names.join(' and ')} across ${m[1]}${off ? ' at ' + off : ''}`);
  }
  if ((m = see(new RegExp('\\b(?:array|pattern|repeat)\\b[^.]*?' + NUM + '(?!\\s*mm|\\d|\\.\\d)\\s*(?:copies|times|instances|x)?')))) {
    const n = Math.round(parseFloat(m[1])), w = spoken(); if (w.missing || w.ask) return unknown(w.missing);
    const step = n1(t, new RegExp(NUM + '\\s*mm\\s*(?:apart|spacing|between|pitch)?')) ?? 15;
    const polar = /\b(around|circular|polar|radial)\b/.test(t), ax = /\bin y\b|\balong y\b/.test(t) ? [0, 1, 0] : /\bin z\b|\balong z\b/.test(t) ? [0, 0, 1] : [1, 0, 0];
    if (n >= 2 && n <= 200) {
      for (const body of w.names) ops.push({ op: 'add_feature', feature: { type: 'pattern_body', name: uniq(P, taken, 'Pattern'), body, kind: polar ? 'polar' : 'linear', count: String(n), step: ax.map((v) => String(v * step)) } });
      said.push(`repeated ${w.names.join(' and ')} ${n} times${polar ? ' around z' : `, ${r2(step)} mm apart`}`);
    }
  }
  if ((m = t.match(/\bstack\s+(?:the\s+)?([\w-]+)\s+(?:on top of|on|onto|above)\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\balign\s+(?:the\s+)?([\w-]+)\s+(?:to|with)\s+(?:the\s+)?([\w-]+)/))) {
    const a = findBody(P, t, m[1]), b = findBody(P, t, m[2]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[1] : m[2]} among the bodies (${[...new Set([...bodies(), ...caseBodies(P)])].join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const stack = /\bstack\b/.test(t);
    ops.push({ op: 'add_feature', feature: { type: 'align', name: uniq(P, taken, stack ? 'Stack' : 'Align'), body: a, to: b, axes: stack ? 'z' : 'xy', mode: stack ? 'stack' : 'center' } }); said.push(`${stack ? 'stacked' : 'aligned'} ${a} ${stack ? 'on' : 'with'} ${b}`);
  }

  if (!ops.length) return null;
  const named = [...bodies(), ...sketches().map((x) => x.name)].flatMap((n) => { const x = word(n).exec(t); return x ? [[x.index, x.index + x[0].length]] : []; }); // "Body 2" is a name, not a size
  const left = [...t.matchAll(/(?<![\w.-])\d+(?:\.\d+)?(?!\w)(?:\s*(?:mm|°|deg\w*))?/g)].filter((x) => ![...used, ...named].some(([a, b]) => x.index >= a && x.index < b)).map((x) => x[0].trim());
  // every word that says something was used, or is asked about: "near the hinge" is not something these tools can do
  let words = t; for (const [a, b] of named) words = words.slice(0, a) + ' '.repeat(b - a) + words.slice(b);
  left.push(...unreadWords(words.replace(/(?<![\w.-])\d+(?:\.\d+)?\s*(?:mm\b|°|deg\w*)?/g, ' '), TOOL_WORDS));
  if (left.length) return refuse(`I could not tell what ${left.map((x) => `"${x}"`).join(' and ')} ${left.length > 1 ? 'are' : 'is'} for, so nothing was changed. Say one thing at a time, like "round the top edges 2 mm".`);
  return { ops, say: `${said[0][0].toUpperCase()}${said.join(', ').slice(1)}.`, understood: true };
}
