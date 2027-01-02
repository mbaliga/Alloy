// E7 in plain words, for the rules reader (no AI model): what a part is, and the button caps, light pipes and labels that follow.
//   "tag J1 as USB-C", "J1 is a micro-USB", "mark BT1 as a CR2032"   -> set_part_type (then design_enclosure when the part needs room)
//   "add a button over SW1", "button cap for SW1"                   -> add_button (the switch is tagged first, from its name and size)
//   "light pipe for LED1", "add a light pipe over LED1"             -> add_light_pipe
//   "label this port USB", "label J1 USB-C", "label the port PWR"   -> add_text beside the connector's opening
//   "engrave ACME on the top", "emboss "V2" on the left side"       -> add_text on a face
// Each plan is tried on a copy of the design first (applyOps), so the reply says what happened or why nothing did. The same ops are what the
// model emits from the op lines in ai.js.
import { an } from '../../packages/core/src/article.js';
import { applyOps } from '../../packages/core/src/model.js';
import { madeBodies } from '../../packages/core/src/bodies.js';
import { libraryEntries, partTypeOf, guessType, roomBox, requirementText } from '../../packages/core/src/part-types.js';
import { plainPartName } from '../../packages/core/src/labels.js';
import { edgeConnectors } from '../../packages/core/src/port-edges.js';
import { findNamed, sideOf, N, LEN, TO_MM, quotesIn, mapQuotes, labelWords } from './read-words.js';
import { COLOUR_SAID, coloursIn } from './case-words.js';
import { kindOfPart } from '../../packages/core/src/device.js';
import { CHARSET } from '../../packages/core/src/stroke-font.js';

const RULES = ' (Read by rules: no AI model was used.)';
const norm = (s) => String(s || '').toLowerCase().replace(/[_\s]+/g, '-').replace(/[^a-z0-9.\-/]/g, '');
const comps = (P) => ((P && P.pcb && P.pcb.components) || []).filter((c) => c.role !== 'board' && c.box);

/** The pcb part a word names (read-words.js findNamed), or null when none or several fit. */
export function partNamed(P, w) {
  if (!w) return null;
  const f = findNamed(comps(P), w); return f.one || null;
}

/** The library type a phrase names ("usb-c", "a 6x6 tactile switch", "cr2032", "3 mm led"), or null; { many } when it fits several equally. */
export function typeFromWords(phrase) {
  const p = norm(phrase).replace(/^(?:an?|the)-/, '').replace(/-(?:receptacle|connector|port|socket|header|holder|cell|battery)$/, (m) => m);
  if (!p) return null;
  const scored = libraryEntries().map((e) => {
    const lab = norm(e.label), id = e.id;
    let s = 0;
    if (p === id || p === lab) s = 10;
    else if (p.includes(id)) s = 6 + id.length / 100;
    else if (lab.includes(p) && p.length >= 3) s = 4;
    else if ((e.names || []).some((n) => new RegExp(n, 'i').test(phrase))) s = 2;
    const dig = (p.match(/\d+(?:x\d+)?/g) || []);
    if (s && dig.length) s += dig.some((d) => id.includes(d) || lab.includes(d)) ? 1 : -1;
    return { e, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const top = scored.filter((x) => x.s === scored[0].s);
  return top.length === 1 ? top[0].e : { many: top.map((x) => x.e) };
}

/** The height and depth said of letters, and the sentence without them: 'write "V1.2" on the bottom, 5 mm high' -> { size: 5, rest }. What is inside quotes is never read as a size. */
export function letterSize(raw) {
  const kept = [], out = {}; let t = mapQuotes(raw, (q) => `\u0001${kept.push(q) - 1}\u0001`);
  const say = (words) => new RegExp(`\\s*,?\\s*(?:\\b(?:and|with|in|at|about|make (?:it|them)|letters?|characters?)\\s+)*(?<![\\w.])${N}\\s*${LEN}[\\s-]*(?:${words})\\b(?:\\s+(?:letters?|text|lettering|characters?))?`, 'i');
  for (const [k, words] of [['depth', 'deep|in depth'], ['size', 'high|tall|big|large|in height|in size|letters?|lettering|characters?|text']]) { const m = say(words).exec(t); if (m) { out[k] = +TO_MM(m[1], m[2]).toFixed(2); t = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`; } }
  return { ...out, rest: t.replace(/\u0001(\d+)\u0001/g, (m, i) => kept[+i]).replace(/\s+/g, ' ').trim() };
}
function tryOps(P, ops, done) {
  try {
    const r = applyOps(P, ops);
    return { ops, run: null, say: done(r.project, r.log) + RULES, understood: true };
  } catch (e) {
    if (ops[0] && ops[0].op === 'add_text' && !enclosureHere(P) && madeBodies(P).size) return { ops: [], run: null, say: `Nothing changed. Letters go where you point: tap the face, then say engrave "${ops[0].text}" here.${RULES}`, understood: true, refused: true };
    return { ops: [], run: null, say: `Nothing changed: ${String(e.message || e).replace(/\.$/, '')}.${RULES}`, understood: true };
  }
}
const enclosureHere = (P) => (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const QUOTED = { test: (s) => quotesIn(s).length > 0 };
/** What goes on a label: the text in quotes, else the words as they are. */
const labelText = (raw) => { const q = quotesIn(raw)[0]; return (q ? q.text : String(raw)).replace(/\s+/g, ' ').trim(); };

/** "make the text say BOX", "make the letters 8 mm high", "make the text bigger": the lettering that is there, on a case or on any body -> a plan, or null. */
export function planLetters(text, project) {
  const raw = String(text || '').trim().replace(/[.!?]+$/, ''), T = '(?:text|label|letter(?:s|ing)?|engraving|writing|words?)', say = (why) => ({ ops: [], run: null, say: `Nothing changed. ${why}${RULES}`, understood: true, refused: true });
  const to = new RegExp(`^(?:please\\s+)?(?:make|change|set|let|have)\\s+(?:the |my )?${T}\\s+(?:to\\s+)?(?:(?:say|read|be|to)\\s+)["“]?(.+?)["”]?$`, 'i').exec(raw), low = raw.toLowerCase(), size = !to && new RegExp(`^(?:please )?(?:make|set) (?:the |my )?${T} (?:to )?(?:(?:a (?:bit|little) |much )?(bigger|larger|smaller)|([\\d.]+) ?mm(?: (?:high|tall|big))?)$`).exec(low);
  const sized = to && /^[\d.]+\s*mm(?:\s+(?:high|tall|big))?$/i.exec(to[1]); if (!to && !size) return null;
  const on = ((project && project.features) || []).filter((f) => f.type === 'text' && !f.suppressed); if (!on.length) return say('There is no text on it yet. Tap a face, then say engrave "ON" here.');
  if (on.length > 1) return say(`There are ${on.length} texts: ${on.map((f) => `"${f.text}"`).join(', ')}. Pick one in Layers to change it.`);
  const f = on[0], now = Number(f.size) || 4, mm = sized ? parseFloat(sized[0]) : size && size[2] ? +size[2] : size ? now * (size[1] === 'smaller' ? 0.8 : 1.25) : 0, words = to && !sized ? labelText(to[1]) : '';
  if (to && !sized && !words) return say(`The font has ${CHARSET}.`);
  const v = Math.round(mm * 10) / 10; return tryOps(project, [{ op: 'update_feature', id: f.id, set: mm ? { size: String(v) } : { text: words } }], () => (mm ? `The text "${f.text}" is ${v} mm high now (was ${now} mm).` : `The text says "${words}" now (was "${f.text}").`));
}
// ───────── labels beside ports: "label J1 IN and the J2 port OUT", with what is said of the letters taken out of their words first
const KIND = '(?:port|connector|socket|jack|opening|plug|slot|terminal|header)', ID = '[A-Za-z]+\\d+[\\w-]*', FACE = '(top|lid|bottom|base|front|rear|back|left|right)(?:\\s+(?:side|face|wall|end))?';
/** What is said of the letters and not in them: { rest, size, depth, side, colour }. A text in quotes is never looked into. */
function letterWishes(raw, sides = true) {
  const kept = [], L = letterSize(raw); let t = mapQuotes(L.rest, (q) => `\u0001${kept.push(q) - 1}\u0001`), m; const out = { ...(L.size ? { size: L.size } : {}), ...(L.depth ? { depth: L.depth } : {}) }; let side = '', colour = '';
  for (let k = 0; k < 2; k++) {
    if ((m = new RegExp(`\\s+(?:in|with|painted)\\s+(?:${COLOUR_SAID.source})(?:\\s+(?:letters?|text|paint|ink|colou?r))?(?=\\s*(?:$|[,;]|on\\b|at\\b|in\\b))`, 'i').exec(t))) { colour = m[0].trim().replace(/^\w+\s+/, ''); t = t.replace(m[0], ''); }
    if ((m = new RegExp(`\\s+(?:on|onto|at|in)\\s+(?:the\\s+)?${FACE}\\s*$`, 'i').exec(t)) && sides && !side) { side = m[1].toLowerCase(); t = t.slice(0, m.index); }
  }
  return { letters: out, side, colour, rest: t.replace(/\u0001(\d+)\u0001/g, (x, i) => kept[+i]).trim() };
}
const COLOUR_NOTE = (c) => (c ? ` Letters have the colour of their body, so "${c}" was not used.` : '');
/** The ports a label sentence names, each with its words: [{ c, words }] | null when the first thing named is no port with an id or a name. `part`: looks a word up. */
function portsSaid(body, look) {
  const kept = [], t = mapQuotes(body, (q) => `\u0001${kept.push(q) - 1}\u0001`), list = []; const bits = t.split(/(\s*(?:[,;&]|\s(?:and|then)(?=\s))+\s*(?:(?:and|then)\s+)*)/i);
  for (let i = 0; i < bits.length; i += 2) {
    const b = bits[i].trim(), m = new RegExp(`^(?:the\\s+|my\\s+)?(?:${KIND}\\s+)?(${ID})(?![\\w-])(?:\\s+${KIND}(?![\\w-]))?(?:\\s*[:=]\\s*|\\s+(?:as|with|to|is)\\s+|\\s+|$)(.*)$`, 'i').exec(b) || new RegExp(`^(?:the\\s+|my\\s+)?([\\w .-]+?)\\s+${KIND}(?![\\w-])(?:\\s*[:=]\\s*|\\s+(?:as|with|to|is)\\s+|\\s+|$)(.*)$`, 'i').exec(b), c = m && look(m[1]);
    if (c) list.push({ c, said: m[1], words: m[2].trim() }); else if (list.length && b) list.at(-1).words += bits[i - 1] + b; else if (!list.length) return null;
  }
  for (const x of list) { const q = /\u0001(\d+)\u0001/.exec(x.words); x.words = q ? quotesIn(kept[+q[1]])[0].text.trim() : x.words.trim(); } return list;
}
// ───────── button caps over switches and light pipes over LEDs: over the parts that are named, all of a kind, or the one that is pointed at
const OVER = [
  { kind: 'switch', op: 'add_button', type: 'button_cap', body: 'Button', word: /\bbutton(?:s\b|\b)(?:\s*caps?\b)?/, all: /\b(?:buttons|button caps|switches|keys)\b|\b(?:both|all|each|every)\b/, asks: /\b(?:add|put|make|give|place|want|need|fit|create)\b|^\s*buttons?\b/, ask: 'which switch? Say "add a button over SW1", or point at the switch',
    say: (f, pt, c, g) => `a button cap over ${c.name} (${g ? 'guessed ' : ''}${an(pt.label)}${g ? ' from its name and size' : ''}): ${f.d} mm across, ${f.proud} mm proud for the switch's ${pt.req.travel} mm of travel, through the ${f.wall}. It prints as its own part ("${f.body}"); it goes in from inside before ${f.wall === 'Shell' ? 'the board slides in' : 'the lid goes on'}.` },
  { kind: 'led', op: 'add_light_pipe', type: 'light_pipe', body: 'Light pipe', word: /\blight[\s-]?pipes?\b/, all: /\b(?:light[\s-]?pipes|leds)\b|\b(?:both|all|each|every)\b/, asks: /./, ask: 'which LED? Say "light pipe for LED1", or point at it',
    say: (f, pt, c, g) => `${an(f.d)} mm light pipe over ${c.name} (${g ? 'guessed ' : ''}${an(pt.label)}${g ? ' from its name and size' : ''}), from the LED to the outer face of the ${f.wall}. It prints as its own part ("${f.body}"), in clear or white.` },
];
const isKind = (P, c, kind) => { const t = partTypeOf(P.pcb, c.name); return t ? t.kind === kind : kindOfPart({ name: c.name, what: c.what, bbox: { min: [c.box[0], c.box[2], c.box[4]], max: [c.box[1], c.box[3], c.box[5]] } }) === kind || !!guessType(c, { kind }); };
const listed = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
const partId = (w) => (/^[a-z]+\d+[a-z]?$/.test(w) ? w.toUpperCase() : w);
const NO_NAME = /^(?:this|it|here|that|the|top|case|lid|an?|some|any|each|every|one|my|both|all|switch(?:es)?|leds?|buttons?|keys?|them|these|board|and)$/;
function overParts(t, P, pointed) {
  const K = OVER.find((k) => k.word.test(t)); if (!K || !K.asks.test(t) || /\b(?:remove|delete|drop|no|without|hide|show|move|rename|label|hole|opening)\b/.test(t) || /\b(?:bigger|smaller|larger|taller|shorter|wider|narrower|more|less|thicker|thinner)\b/.test(t)) return null;
  const nothing = (why) => ({ ops: [], run: null, say: `Nothing changed: ${why}.${RULES}`, understood: true }), colour = coloursIn(t, 'buttons?|caps?|light[ -]?pipes?')[0], has = (c) => (P.features || []).some((f) => f.type === K.type && f.part === c.name);
  if (colour && !/\b(?:add|put|give|place|want|need|fit|create|over|for)\b/.test(t)) return null; // "make the button red": the one that is there
  const m = /\b(?:over|on|for|above|onto|to|at)\s+(?:the\s+)?(?:(?:switch(?:es)?|leds?)\s+)?(.+)$/.exec(t), said = (m ? m[1] : '').split(/\s*(?:,|&|\band\b|\bwith\b|\bin\b|\bon\b|\.(?=\s|$))\s*/).map((w) => w.replace(/^(?:the|my|on|over|for)\s+/, '').trim()).filter((w) => w && !w.split(' ').every((x) => NO_NAME.test(x))), named = [], lost = [];
  for (const w of said) { const c = partNamed(P, w) || partNamed(P, w.split(' ')[0]); if (c) { if (!named.includes(c)) named.push(c); } else if (!COLOUR_SAID.test(w)) lost.push(w); }
  let list = named; if (!list.length && lost.length && !K.all.test(t)) return nothing(`no part is called "${partId(lost[0])}"`);
  if (!list.length && pointed && !(K.all.test(t) && !/\b(?:this|it|here|that)\b/.test(t))) list = [pointed];
  if (!list.length) { const own = comps(P).filter((c) => isKind(P, c, K.kind)), left = own.filter((c) => !has(c)); if (own.length === 1 || K.all.test(t) && own.length) list = left.length ? left : own; else if (left.length === 1 && own.length > 1) list = left; }
  if (!list.length) return nothing(K.ask);
  const ops = [], out = []; let Q = P; // each one is tried by itself, so that one that cannot be made is said and the others are
  for (const c of list) { const own = [{ op: K.op, part: c.name }, ...(colour ? [{ op: 'set_body_color', body: `${K.body} ${c.name}`, color: colour.hex }] : [])]; try { const r = applyOps(Q, own), f = r.project.features.filter((x) => x.type === K.type && x.part === c.name).pop(); ops.push(...own); out.push({ c, f, pt: partTypeOf(r.project.pcb, c.name), g: r.log.some((l) => /guessed/.test(l)) }); Q = r.project; } catch (e) { out.push({ c, no: String(e.message || e).replace(/\.$/, '') }); } }
  const made = out.filter((x) => x.f), no = [...new Set(out.filter((x) => x.no).map((x) => cap1(x.no))), ...lost.filter(() => named.length).map((w) => `No part is called "${partId(w)}"`)]; const caps = K.kind === 'switch' ? 'button cap' : 'light pipe'; if (!made.length && out.length > 1 && out.every((x) => has(x.c))) return nothing(`${listed(out.map((x) => x.c.name))} have their ${caps}s already. Remove one to make it again`);
  if (!made.length) return nothing(no.join('. ').replace(/^./, (x) => (out.length && /^"/.test(out[0].no || '') ? x : x.toLowerCase())));
  const many = made.length > 1, names = listed(made.map((x) => x.c.name)), say = many ? `Added ${caps}s over ${names}${colour ? `, ${colour.word}` : ''}. Each prints as its own part${K.kind === 'switch' ? ` and goes in from inside before ${made[0].f.wall === 'Shell' ? 'the board slides in' : 'the lid goes on'}` : ', in clear or white'}.${made.some((x) => x.g) ? ` What they are was guessed from their names and sizes.` : ''}` : `Added ${K.say(made[0].f, made[0].pt, made[0].c, made[0].g)}${colour ? ` It is ${colour.word}.` : ''}`;
  return { ops, run: null, say: `${say}${no.length ? ` Not done: ${no.join('. ')}.` : ''}${RULES}`, understood: true };
}
/**
 * planMeaning(text, project, { part }) -> { ops, run, say, understood } | null. `part` is the name of the part pointed at (a focus), so
 * "label this port USB" and "add a button here" work on it. null when the words are not about part types, buttons, light pipes or labels.
 */
export function planMeaning(text, project, { part = null } = {}) {
  const raw = String(text || '').trim(), t = raw.toLowerCase().replace(/[’]/g, "'");
  if (!project || !t) return null;
  const pointed = part ? partNamed(project, part) : null;

  // what a part is
  let m = t.match(/^\s*(?:please\s+)?(?:tag|mark|treat)\s+(?:part\s+)?(this|it|the part|(?:the\s+)?[a-z][\w. -]{0,40}?)\s+as\s+(?:an?\s+|the\s+)?(.+?)\s*[.!]?$/);
  const isA = !m && t.match(/^\s*(?:the\s+)?(this|it|[a-z][\w. -]{0,40}?)\s+(?:is\s+an?|are(?:\s+an?)?)\s+(?!not\b)(.+?)\s*[.!]?$/);
  if (isA) { const c = /^(this|it)$/.test(isA[1]) ? pointed : partNamed(project, isA[1]), e = c && typeFromWords(isA[2]); if (c && e) m = [isA[0], c.name, isA[2]]; } // "J1 is a USB-C", "the run pads are a tactile switch": only when both halves mean something
  if (m && !/\b(button|light ?pipe|label|text)\b/.test(m[2])) {
    const c = /^(this|it|the part)$/.test(m[1]) ? pointed : partNamed(project, m[1].replace(/^the\s+/, ''));
    if (!c) return { ops: [], run: null, say: `Nothing changed: no part is called "${m[1]}"${comps(project).length ? ` (parts: ${comps(project).map((x) => plainPartName(x.name)).join(', ')})` : ''}.${RULES}`, understood: true };
    if (!libraryEntries().length) return { ops: [], run: null, say: `Nothing changed: no component library is installed. Add the Component library package (Settings > Extensions) to tag parts by type.${RULES}`, understood: true };
    const e = typeFromWords(m[2]);
    if (!e) return { ops: [], run: null, say: `Nothing changed: "${m[2]}" is not a part type I know. Types: ${libraryEntries().map((x) => x.label).join(', ')}.${RULES}`, understood: true };
    if (e.many) return { ops: [], run: null, say: `Nothing changed: "${m[2]}" fits ${e.many.map((x) => x.label).join(' and ')}. Say which, like "${c.name} is ${an(e.many[0].label)}", or pick it under the part in Layers.${RULES}`, understood: true };
    const ops = [{ op: 'set_part_type', part: c.name, type: e.id }];
    const asm = Object.keys(project.assets || {}).find((k) => project.assets[k] && project.assets[k].kind === 'assembly');
    const probe = { ...project, pcb: { ...project.pcb, partTypes: { ...(project.pcb.partTypes || {}), [c.name]: { kind: e.kind, req: e.req } } } };
    const room = roomBox(probe, c) && asm && (project.features || []).some((f) => f.type === 'enclosure');
    if (room) ops.push({ op: 'design_enclosure', asset: asm });
    return tryOps(project, ops, (Q) => { const cc = Q.pcb.components.find((x) => x.name === c.name); return `Tagged ${c.name} as ${an(e.label)} (${e.quality} values): it needs ${requirementText(cc, partTypeOf(Q.pcb, c.name), Q.pcb)}.${room ? ' Designed the enclosure again to make that room.' : ''} The checks verify it.`; });
  }

  const over = overParts(t, project, pointed); if (over) return over;

  // "write the port names on the case", "label the usb ports": what each should say is not said, and no label is made up
  if (enclosureHere(project) && (/^\s*(?:please\s+)?(?:engrave|emboss|write|print|put|add|label)\b(?:(?!["“]).)*\b(?:(?:port|connector|opening|socket)s?(?:'s|s')?\s+(?:names?|labels?)|(?:names?|labels?)\s+(?:of|for|to|on|at|by|next to|beside)\s+(?:the |each |every |all )*(?:\w+ )?(?:ports?|connectors?|openings?|sockets?))\b/i.test(raw) || /^\s*(?:please\s+)?label\s+(?:all |each |every |the |my )*(?:[\w-]+ )?(?:ports|connectors|openings|sockets|port|connector)\s*[.!]?$/i.test(raw) && !pointed)) {
    const like = edgeConnectors(project.pcb || {}).slice(0, 2).map((x, i) => { const n = plainPartName(x.comp.name).replace(/^(\w+) connector$/i, '$1'); return new RegExp(`^${ID}$`).test(n) ? `label ${n} ${i ? 'OUT' : 'IN'}` : `label the ${n} port ${(n.split(' ').find((w) => /^[A-Z]{2,}$/.test(w)) || n.split(' ')[0]).toUpperCase()}`; }); return { ops: [], run: null, say: `Nothing changed. Say which port and its words, like ${like.length ? like.map((x) => `"${x}"`).join(' or ') : '"label the USB port USB"'}.${RULES}`, understood: true };
  }

  // "label the top HELLO"
  const top = /^\s*(?:please\s+)?label\s+the\s+(top|lid|bottom|base|front|rear|back|left|right)(?:\s+(?:side|face|wall|end))?\s+(?:as\s+|with\s+)?(\S.*?)\s*[.!]?$/i.exec(raw);
  if (top) return planMeaning(`engrave ${labelWords(top[2]) ? `"${labelWords(top[2])}"` : top[2]} on the ${top[1]}`, project, { part });
  // a label beside a port, or beside several: "label J1 IN and J2 OUT"
  const W = /^\s*(?:please\s+)?label\b/i.test(raw) ? letterWishes(raw) : null, face = W && W.side ? { face: W.side === 'lid' && (enclosureHere(project) || {}).architecture !== 'clamshell' ? '+y' : sideOf(W.side, 'case') } : {};
  if (W) {
    const ext = edgeConnectors(project.pcb || {}).map((x) => x.comp), named = portsSaid(W.rest.replace(/^\s*(?:please\s+)?label\s+/i, '').replace(/[.!]+$/, ''), (w) => (new RegExp(`^${ID}$`).test(w) ? partNamed(project, w) : findNamed(ext, w).one) || null);
    if (named && named.length) {
      const bare = named.filter((x) => !x.words); if (bare.length && bare.length < named.length) return { ops: [], run: null, say: `Nothing changed. What should ${bare.map((x) => plainPartName(x.c.name)).join(' and ')} say? Give each port its words, like "label ${named[0].said} IN and ${named[1].said} OUT".${RULES}`, understood: true };
      const ops = named.map((x) => ({ op: 'add_text', text: x.words || x.said, port: x.c.name, ...W.letters, ...face }));
      return tryOps(project, ops, (Q) => { const made = Q.features.filter((x) => x.type === 'text').slice(-ops.length); const the = (n) => (new RegExp(`^${ID}$`).test(n) ? n : `the ${n}`); return `Engraved ${made.map((f, i) => { const n = the(plainPartName(named[i].c.name)); return `"${f.text}" ${f.size} mm tall ${f.face === '+y' ? `on the top along the edge of ${n}` : `beside the ${plainPartName(named[i].c.name)} opening`}`; }).join(', ').replace(/, (?=[^,]*$)/, ' and ')}${made.length === 1 ? ` (${made[0].body}, ${made[0].face} face)` : ''}.${COLOUR_NOTE(W.colour)}`; });
    }
    const it = !pointed && W.side && /^\s*(?:please\s+)?label\s+(?:it|this|the (?:case|box|enclosure))\s+(?:as\s+|with\s+)?(\S.*)$/i.exec(W.rest); if (it) return planMeaning(`engrave "${labelText(it[1])}" on the ${W.side}`, project, { part }); // "label it UNO R3 on the lid"
  }
  m = W && W.rest.match(/^\s*(?:please\s+)?label\s+(?:(this|that|the|it)\s+)?(?:(port|connector|socket|jack|opening|plug)\s+)?(?:([A-Za-z]+\d+[\w-]*)(?:\s+(?:port|connector|socket|jack|opening|plug|slot)\b)?\s+)?(?:as\s+|with\s+)?(.+?)\s*[.!]?$/i);
  if (m) {
    const words = labelText(m[4]);
    let c = m[3] ? partNamed(project, m[3]) : null;
    if (!c && pointed) c = pointed;
    if (!c && m[3]) return { ops: [], run: null, say: `Nothing changed: no part is called "${m[3]}".${RULES}`, understood: true };
    if (!c) {
      const ext = edgeConnectors(project.pcb || {}).map((x) => x.comp);
      // "label the usb port POWER": the port is named first, then the words that go on the case
      const ws = m[4].split(/\s+/), kind = ws.findIndex((w) => new RegExp(`^${KIND}$`, 'i').test(w));
      for (let k = kind > 0 ? kind : ws.length - 1; k > 0 && !m[2]; k--) {
        const said = ws.slice(0, k).join(' '), f = findNamed(ext, said), text = labelText(ws.slice(k + (k === kind ? 1 : 0)).join(' ').replace(/^(?:as|with)\s+/i, '')); if (!text || k !== kind && f.how !== 'exact') continue;
        if (f.one) return planMeaning(`label ${JSON.stringify(text)}`, project, { part: f.one.name });
        return { ops: [], run: null, say: `Nothing changed: ${f.many ? `"${said}" fits ${f.many.map((x) => plainPartName(x.name)).join(', ')}. Say "label the ${plainPartName(f.many[0].name)} port ${text}"` : `no port is called "${said}": there is ${ext.map((x) => plainPartName(x.name)).join(', ') || 'none'}`}, or point at it.${RULES}`, understood: true };
      }
      const typed = ext.filter((x) => (partTypeOf(project.pcb, x.name) || {}).kind === 'connector');
      const named = ext.filter((x) => norm(x.name).includes(norm(words).slice(0, 3)));
      c = ext.length === 1 ? ext[0] : typed.length === 1 ? typed[0] : named.length === 1 ? named[0] : null;
      if (!c) return { ops: [], run: null, say: `Nothing changed: which port? ${ext.length ? `Say "label the ${plainPartName(ext[0].name)} port ${words}" (ports: ${ext.map((x) => plainPartName(x.name)).join(', ')})` : 'No connector reaches the board edge'}, or point at it.${RULES}`, understood: true };
    }
    if (!words || /^(this|it|that|here|there)$/i.test(words)) return null;
    return tryOps(project, [{ op: 'add_text', text: words, port: c.name, ...W.letters, ...face }], (Q) => { const f = Q.features.filter((x) => x.type === 'text').pop(); return `Engraved "${f.text}" ${f.size} mm tall ${f.face === '+y' ? `on the top along the edge of the ${plainPartName(c.name)}` : `beside the ${plainPartName(c.name)} opening`} (${f.body}, ${f.face} face).${COLOUR_NOTE(W.colour)}`; });
  }

  // engrave or emboss a label on a face
  const says = /^\s*(?:please\s+)?(?:add|put|make)\s+(?:a |the )?(?:label|text|sign)\s+(?:that\s+)?(?:says?|saying|reads?|reading)\s+(.+?)(?:\s+(?:on|in|onto)\s+(?:the\s+)?(top|lid|bottom|base|front|rear|back|left|right)(?:\s+(?:side|face|wall|end))?)?\s*[.!]?$/i.exec(raw);
  if (says) return planMeaning(`engrave ${QUOTED.test(says[1]) ? says[1] : `"${says[1]}"`} on the ${says[2] || 'top'}`, project, { part });
  const L = /^\s*(?:please\s+)?(?:engrave|emboss|write|print|put|add)\b/i.test(raw) ? letterWishes(raw, false) : { rest: raw, letters: {}, colour: '' }, { letters } = L; // their size and colour are not the case's
  const which = /^\s*(?:please\s+)?(engrave|emboss|write|print|put|add)\s+(.+?)\s+(?:on|into|onto|in)\s+(?:the|a|one|its|each|both)\s+(?:long\s+|short\s+)?(?:sides?|walls?|ends?)\s*[.!]?$/i.exec(L.rest);
  if (which && enclosureHere(project) && (/^(?:engrave|emboss|write)$/i.test(which[1]) || QUOTED.test(which[2])) && labelWords(which[2])) { // which side: the ones with room for these letters
    const words = labelWords(which[2]), mode = /^emboss$/i.test(which[1]) ? 'emboss' : 'engrave', room = ['left', 'right', 'front', 'rear', 'top'].filter((s) => tryOps(project, [{ op: 'add_text', text: words, face: sideOf(s, 'case'), mode, ...letters }], () => '').ops.length);
    return { ops: [], run: null, say: `Nothing changed. ${room.length ? `Which side? There is room for "${words}" on the ${room.join(', ').replace(/, ([^,]+)$/, ' and $1')}. Say "${mode} "${words}" on the ${room[0]}"` : `No side has room for "${words}". Try fewer letters`}.${RULES}`, understood: true };
  }
  m = L.rest.match(/^\s*(?:please\s+)?(engrave|emboss|write|print|put|add)\s+(.+?)\s+(?:on|into|onto|in)\s+(?:the\s+)?(top|lid|bottom|base|underside|front|rear|back|left|right|it|case|enclosure|housing|box)(?:\s+(?:side|face|wall|end))?\s*[.!]?$/i);
  if (m && (/^(engrave|emboss|write)$/i.test(m[1]) || QUOTED.test(m[2]) || /\b(text|label|word|name)\b/i.test(raw))) {
    const words = labelWords(m[2]), side = m[3].toLowerCase().replace(/^(?:it|case|enclosure|housing|box)$/, 'top');
    const enc = enclosureHere(project), face = side === 'lid' && enc && (enc.architecture || 'sleeve') === 'sleeve' && enc.cap !== 'none' ? '+x' : sideOf(side, 'case'); // the lid of a sleeve is its rear cap
    const mode = /^emboss$/i.test(m[1]) ? 'emboss' : 'engrave';
    if (!words) return { ops: [], run: null, say: `Nothing changed: say the words to put there, like engrave "ACME" on the ${side}.${RULES}`, understood: true };
    const make = (more) => tryOps(project, [{ op: 'add_text', text: words, face, mode, ...letters, ...more }], (Q) => { const f = Q.features.filter((x) => x.type === 'text').pop(); return `${mode === 'emboss' ? 'Embossed' : 'Engraved'} "${f.text}" ${f.size} mm tall on the ${side} (${f.body}, ${f.face} face), clear of the vents and openings.${quotesIn(m[2]).length > 1 ? ' One label at a time: say the other words next.' : ''}${COLOUR_NOTE(L.colour)}`; });
    const r = make({}); if (r.ops.length || !(letters.size > 1)) return r;
    for (let z = Math.min(12, Math.ceil(letters.size * 2) / 2 - 0.5); z >= 3; z -= 0.5) if (make({ size: z }).ops.length) return { ...r, say: r.say.replace(RULES, ` ${letters.size} mm letters do not fit there. The tallest that fit are ${z} mm.${RULES}`) };
    return r;
  }
  if (/^\s*(?:engrave|emboss)\b/.test(t)) return { ops: [], run: null, say: `Nothing changed: say what and where, like "engrave ACME on the top" (the font has ${CHARSET}).${RULES}`, understood: true };
  return null;
}
