// The plain box and lid of the wizard (Base and Lid, made from parameters), changed in words: its outside size, walls and corners are parameters, so both parts follow and the lid still
// closes. A board somebody gave is a real thing: a size said of the box changes the room round it, never the board, its posts or its thickness; "board 80 x 50 mm" changes the board. A board nobody gave only fills the box, so it follows the box, smaller too (`follows` on pcbL and pcbW, model.js wizardProject). What only a case round a board can have (vents, a snap fit, a pattern) is named as not used. Pure functions; local-prompt.js calls planBox before anything else reads the sentence.
import { readSpread } from './hole-spread.js';
import { applyOps, WIZARD_DEFAULTS } from '../../packages/core/src/model.js';
import { makeScope, isLinked } from '../../packages/core/src/expr.js';
import { wizardProblems, roomOps, boxLinkOps, lipWords, boardNeeds } from '../../packages/core/src/box-lid.js';
import { amountIn, changeIn, applyChange, clauseAt, sizesIn, fitRow, limitAlone } from './read-words.js';
import { readWall, cornerWords, caseTalk, heldText } from './case-words.js';
import { sizeOwner } from './size-subject.js';
import { insideSizes } from './wish-words.js';
import { sizeAsk, sizeWays, deeperAsk, fromFront } from './size-grammar.js';
import { sizeOf, saidOfBoard, PARTS_HIGH } from './size-of-what.js';
import { readHoles, placePosts, NO_POSTS } from './post-words.js';

const NEED = ['outL', 'outW', 'baseH', 'lidT', 'cornerR', 'wall', 'innerH', 'pcbL', 'pcbW'], S = (v) => String(Math.round(v * 100) / 100);
/** Its two bodies, as they are named now: { base, lid }; lid: null for a tray. null when the project is not the wizard's box, or a size of it is no longer the one under Parameters. */
function partsOf(P) {
  const has = new Set(((P && P.params) || []).map((p) => p.name)); if (!NEED.every((n) => has.has(n)) || P.features.some((f) => f.type === 'enclosure' && !f.suppressed)) return null;
  const made = (type, last) => P.features.find((f) => f.type === type && f.op === 'add' && !f.suppressed && Array.isArray(f.size) && String(f.size) === `outL,outW,${last}`), base = made('shell_box', 'baseH'), lid = made('box', 'lidT'); return base ? { base: base.body, lid: lid ? lid.body : null } : null;
}
/** The project is the wizard's box, with its lid or as an open tray. */
export const isBox = (P) => !!partsOf(P);
/** The same with its lid. */
export const isBoxLid = (P) => !!(partsOf(P) || {}).lid;
/** The names of its bodies: the box, then the lid. */
export const boxBodies = (P) => Object.values(partsOf(P) || {}).filter(Boolean);
/** The step that draws the board in the box: switched off or gone, the box holds no board. */
const boardStep = (P) => P.features.find((f) => f.op === 'ref' && Array.isArray(f.size) && f.size[0] === 'pcbL');
/** The posts under its board. */
const postsOf = (P, base) => P.features.filter((f) => f.type === 'standoff' && f.body === base);
/** How far its posts stand in from the sides of the board; the inset from its ends is holeInset. */
const acrossOf = (P, w) => (P.params.some((p) => p.name === 'holeInsetW') && postsOf(P, partsOf(P).base).some((f) => /holeInsetW/.test(String(f.pos[1]))) ? makeScope(P.params).ev('holeInsetW') : w.holeInset);
/** The sizes of the box as the wizard asks for them, with its ports read back from their cuts. */
function sizesOf(P) {
  const sc = makeScope(P.params), v = (n, d = 0) => { try { return sc.ev(n); } catch (_) { return d; } }, w = { floor: v('floorT') };
  for (const k of ['pcbL', 'pcbW', 'pcbT', 'clr', 'wall', 'lidT', 'cornerR', 'innerH', 'standoffH', 'standoffD', 'screwD', 'holeInset', 'lipH', 'lipTol', 'lipW', 'boardH']) w[k] = v(k);
  const on = (f) => !!f && !f.suppressed, lip = P.features.find((f) => f.name === 'Lid lip'), { base, lid } = partsOf(P) || {}; if (!lid || lip && !on(lip)) w.lipH = 0; w.base = base; w.top = lid ? w.lidT : 0; w.lidded = !!lid;
  w.follows = (P.params.find((p) => p.name === 'pcbL') || {}).follows || ''; w.board = !on(boardStep(P)) ? 'none' : w.follows ? 'follows' : 'given'; if (w.board === 'none') w.follows ||= 'outside';
  w.slab = lid && on(lip) && lip.type === 'box' ? w.lipH : 0; // the lip of an older project is a plate that fills the box
  const board = w.floor + w.standoffH + w.pcbT, inL = v('inL', w.pcbL + 2 * w.clr), inW = v('inW', w.pcbW + 2 * w.clr); w.roomL = inL - w.pcbL - 2 * w.clr; w.roomW = inW - w.pcbW - 2 * w.clr;
  w.ports = P.features.filter((f) => f.type === 'box' && f.op === 'cut' && f.body === '*' && !f.suppressed).map((f) => { const size = f.size.map((x) => v(x)), pos = f.pos.map((x) => v(x)), horiz = /wall/.test(f.size[0]); return { name: f.name, side: (pos[horiz ? 0 : 1] < 0 ? '-' : '+') + (horiz ? 'x' : 'y'), along: pos[horiz ? 1 : 0], w: size[horiz ? 1 : 0], h: size[2], z: pos[2] - size[2] / 2 - board }; });
  return { w, out: { length: v('outL', inL + 2 * w.wall), width: v('outW', inW + 2 * w.wall), height: v('baseH', w.floor + w.innerH) + w.top } };
}
/** The openings of the box, each with its name and its size: { name, w, h } in mm. */
export const boxPorts = (P) => sizesOf(P).w.ports;
/** Its outside size, with the lid on when it has one: { length, width, height } in mm. */
export const boxSizes = (P) => sizesOf(P).out;
/** How thick its walls, its floor and its lid are, in mm. */
export const boxPlates = (P) => { const { w } = sizesOf(P); return { wall: w.wall, floor: w.floor, lid: w.top }; };
/** "outside with its lid on", or what a tray is called. */
export const outsideWords = (P) => (isBoxLid(P) ? 'outside with its lid on' : 'outside, without a lid');
/** The room inside a box of an outside size. */
const roomIn = (P, o) => { const { w } = sizesOf(P); return { length: o.length - 2 * w.wall, width: o.width - 2 * w.wall, height: o.height - w.floor - w.top - w.slab }; };
/** The room inside the closed box: { length, width, height } in mm. */
export const boxRoom = (P) => roomIn(P, boxSizes(P));
/** "Inside it is 96 × 56 × 26 mm.", and what the lid's lip takes of it. */
export const insideSay = (P) => { const o = boxRoom(P), { w } = sizesOf(P); return [`Inside it is ${S(o.length)} × ${S(o.width)} × ${S(o.height)} mm.`, w.slab ? '' : lipWords(w)].filter(Boolean).join(' '); };
const PARAM = { length: 'roomL', width: 'roomW', height: 'innerH' }, BOARD = { length: 'pcbL', width: 'pcbW', height: 'pcbT' };
/** The most a board itself is thick, in mm: a height above it is the board with its parts on. */
export const PLATE_MOST = 5;
const AROUND = { '-y': ['roomW', 'front'], '+y': ['roomW', 'back'], '-x': ['roomL', 'left'], '+x': ['roomL', 'right'] };

const ANOTHER = /^\s*(?:please\s+)?(?:(?:add|place|insert|attach|stack|glue)\s+(?=.*\d)(?!\d[\d.]*\s*mm\s+(?:to|of|on)\b)(?!.*\b(?:room|space|clearance|vents?|to the (?:length|width|height))\b)|(?:make|create|draw|sketch|model|build|extrude|put)\s+.*\b(?:cylinder|sphere|ball|cone|torus|tube|pipe|ring|disc|disk|cube|block|slab|plate|bracket|wedge|pyramid|prism|rod|peg|pillar|knob|hook|handle|rib|boss|gear|spring|star|hexagon|triangle|circle|rectangle|polygon)s?\b)/;
/** "remove the board", "without a board": the box holds loose things. */
export const BOARD_GONE = /(?:\b(?:remove|delete|drop|leave out|take (?:out|away)|get rid of|without|there is no|there's no|no)\s+(?:the |a |any |my |this )?(?:circuit )?(?:pcb|board)\b|\b(?:pcb|board) (?:out|away)\b)(?:\s+(?:and|with|or)\s+(?:the |its |any )?(?:standoffs?|posts?))?/;
/** How high the parts on its board may be, with the lid on. */
export function partsHighSay(P) { const { w } = sizesOf(P), loose = w.board === 'none', high = w.innerH - (loose ? 0 : w.standoffH) - w.lipH; return `${loose ? 'What goes in' : 'The board with its parts'} can be ${S(high)} mm high at the walls, where the lid's lip is${w.lipH > 0 && !w.slab ? `, and ${S(high + w.lipH)} mm in the middle` : ''}.`; }
/** Where the posts of the box stand, in words. */
export function postsSay(P) {
  const { w, base } = { ...sizesOf(P), ...partsOf(P) }; if (!postsOf(P, base).some((f) => !f.suppressed)) return `There are no posts in this box.${w.board === 'given' ? ` ${NO_POSTS}` : ''}`;
  const across = acrossOf(P, w); return `The four posts stand ${S(w.holeInset)} mm in from the ends of the board and ${S(across)} mm in from its sides. To move them, say "holes 3 mm from the edges".`;
}
/** Does a sentence speak of the mount holes of the board in this box, or of the posts under it? "Add a hole 5 mm from the edge" is a hole to cut. */
export function aboutPosts(text, P) {
  const h = readHoles(text); if (!h.words || !isBox(P)) return false; const none = sizesOf(P).w.board === 'none'; if (none && /^\s*(?:please\s+)?(?:add|drill|cut|make|put)\b/.test(text) && !/\b(?:pcb|board|posts|standoffs)\b/.test(text) && readSpread(text)) return false; // holes to cut, in a box that holds no board
  return (!none || /\b(?:pcb|board|mount\w*|posts|standoffs)\b/.test(text));
}
const NEW_LID = /^\s*(?:please\s+)?(?:(?:add|make|put|give|bring|restore|create|design|print|i (?:want|need))\b(?:(?!\d).)*\b|(?:a |the |new )+)(?:lid|cap|cover)(?:\s+(?:back|again|on|for it|please|to it|on it))*\s*$/;
/** planBox(text, project, sizes) -> { ops, said, notes, rest, project } | { ask, choices } | null. `rest`: the words left for the other readers (a colour, a material); project: with the ops on it. */
export function planBox(text, P, said0 = null) {
  const then = /(?:\b(?:and|so|then)|,)\s*(?:make|set|resize)\s+(?:it|this|the (?:box|case|enclosure|whole))\b/.test(text) && said0 && said0.sizes.some((q) => q.of === null); if (!isBox(P) || !then && ANOTHER.test(text)) return null; // "add a cylinder 20 mm tall" is a thing of its own, and its size is not the box's
  let t = ` ${text} `, tie = boxLinkOps(P), Q = tie.length ? applyOps(P, tie, { actor: 'user' }).project : P, hit = false; const ops = [], said = [], notes = []; // a size that was once set to a plain number follows the others again
  const now = sizesOf(Q), holes = aboutPosts(text, P) ? readHoles(t) : { words: '' }; if (holes.words) { t = holes.rest; hit = true; }
  if (!now.w.lidded && NEW_LID.test(text)) return { ops, said, notes: ['This box has no lid now. Undo brings back the one that was deleted. For a new one, start a new box with a size, like "box 100 x 60 x 30 mm".'], rest: '', project: P };
  /** Sets parameters together, or says once why not. The posts of a board that follows the box stay on it. */
  const put = (set, done, stay, o = {}) => {
    hit = true; const q = sizesOf(Q).w; if (q.board === 'follows' && !o.ops && (set.pcbL || set.pcbW)) { const inset = Math.round((Math.min(set.pcbL ?? q.pcbL, set.pcbW ?? q.pcbW) / 2 - 0.5) * 100) / 100; if (inset > 0 && q.holeInset > inset) set = { ...set, holeInset: inset }; }
    const linked = Object.keys(set).find((k) => isLinked((Q.params.find((p) => p.name === k) || {}).expr)); if (linked) return notes.push(`${stay} because "${linked}" follows "${Q.params.find((p) => p.name === linked).expr}". Change it under Params.`);
    const { roomL, roomW, ...own } = set, list = [...(o.ops || []), ...Object.entries(own).map(([name, v]) => ({ op: 'set_param', name, expr: S(v), ...(o.follows && /^pcb[LW]$/.test(name) ? { follows: o.follows } : {}) })), ...roomOps(Q, { roomL, roomW })]; let R;
    try { R = applyOps(Q, list, { actor: 'user' }).project; } catch (e) { return notes.push(`${stay}: ${String(e.message || e).replace(/ — .*$/, '')}.`); }
    const was = new Set(wizardProblems(sizesOf(Q).w).map((x) => x.key)), bad = wizardProblems(sizesOf(R).w).filter((x) => !was.has(x.key))[0]; if (bad) return notes.push(`${stay}. ${bad.text}`);
    Q = R; ops.push(...tie, ...list); tie = []; said.push(typeof done === 'function' ? done() : done); return true;
  };
  const size3 = (x) => `${S(x.length)} × ${S(x.width)} × ${S(x.height)} mm`;
  /** Thicker walls, floor or lid. Where the outside is the size that was stated it stays, and the room inside gives way; a board somebody gave, or a stated inside, makes the box grow. */
  const thicker = (set, side, up, done, stay) => { const q = sizesOf(Q).w, keep = q.follows === 'outside'; if (put({ ...set, ...(keep && side ? { pcbL: q.pcbL - side, pcbW: q.pcbW - side } : {}), ...(keep && up ? { innerH: q.innerH - up } : {}) }, done, stay, keep ? { follows: 'outside' } : {})) thick = true; }; let thick = false;
  const gone = BOARD_GONE.exec(t);
  if (gone) {
    t = t.replace(gone[0], ' '); hit = true; const q = now.w, off = [boardStep(P), ...postsOf(P, now.w.base)].filter((f) => f && !f.suppressed);
    if (q.board === 'none') notes.push('There is no board in this box.'); else put({ pcbL: q.pcbL + q.roomL, pcbW: q.pcbW + q.roomW, ...(P.params.some((x) => x.name === 'roomL') ? { roomL: 0 } : {}), ...(P.params.some((x) => x.name === 'roomW') ? { roomW: 0 } : {}), standoffH: 0 }, `the board ${off.length > 1 ? 'and its posts are' : 'is'} out, the box stays ${size3(now.out)}`, 'The board stays', { follows: 'outside', ops: off.map((f) => ({ op: 'update_feature', id: f.id, set: { suppressed: true } })) });
  }
  t = t.replace(/\b(?:make |with )?(?:the |its )?(?:(?:a (?:bit|little) |much |even )?(thicker|thinner|sturdier|stronger) walls?|walls? (?:a (?:bit|little) |much |even )?(thicker|thinner|sturdier|stronger))\b(?! (?:by|than))/, (m, a, b) => { const to = now.w.wall + ((a || b) === 'thinner' ? -0.4 : 0.4); return `${S(now.w.wall > 1.205 ? Math.max(1.2, to) : to)} mm walls`; }); // a step of one line of plastic, never under the thinnest that prints
  const w = readWall(t, now.w.wall); if (w) { t = w.rest; hit = true; if (w.no) notes.push(w.no); else if (Math.abs(w.wall - now.w.wall) < 0.005) said.push(`the walls are ${S(w.wall)} mm already`); else thicker({ wall: w.wall }, 2 * (w.wall - now.w.wall), 0, `walls ${S(w.wall)} mm (was ${S(now.w.wall)} mm)`, `The walls stay ${S(now.w.wall)} mm`); }
  const PLATE = /\b(?:make |set |change |give )?(?:the |its |my )?(lid|cap|cover|floor|base|bottom)\b(?! (?:corners?|edges?))[^,;]*?\b(?:(thicker|thinner|sturdier|stronger)|thick|thickness)\b(?:(?!\s+(?:and|with|but)\s)[^,;])*|\b(thicker|thinner|sturdier|stronger) (lid|cap|cover|floor|base|bottom)\b|\b[\d.]+ ?mm (?:thick )?(lid|cap|cover|floor)\b/, ALSO = /\b(?:the |its |my )?(lid|cap|cover|floor|base|bottom) (?:to |is |of )?[\d.]+ ?mm\b(?! ?(?:x|by|×|long|wide|high|tall|deep|longer|wider|higher|taller|deeper|radius|holes?)\b)/;
  const SET = /(?:^|,|\band\b|\bwith (?:an? )?)\s*(?:please )?(?:make |set |change |i want )?(?:the |its |my )?(lid|cap|cover|floor|base|bottom) (?:to |is |of |at )?[\d.]+ ?mm\b(?=\s*(?:$|[.,;!]|and\b|but\b|please\b))/; // "make the floor 3 mm"
  const edges = /\b(?:edges?|chamfer|fillet|bevel|round|hollow)\b/.test(t); for (let k = 0, plate = PLATE.exec(t) || !edges && SET.exec(t); plate && k < 2 && !/\bwalls?\b/.test(plate[0]); plate = PLATE.exec(t) || ALSO.exec(t), k++) { // the plates have a thickness of their own; "the base 2 mm thick and the lid 3 mm" is two of them
    if (!now.w.lidded && /^(?:lid|cap|cover)$/.test(plate[1] || plate[4] || plate[5])) { t = t.replace(plate[0], ' '); hit = true; notes.push('This box has no lid, so its lid was not changed.'); continue; }
    const q = sizesOf(Q).w, key = /^(?:lid|cap|cover)$/.test(plate[1] || plate[4] || plate[5]) ? 'lidT' : 'floorT', what = key === 'lidT' ? 'lid' : 'floor', was = key === 'lidT' ? q.lidT : q.floor, c = changeIn(plate[0]), to = Math.round((!c || c.how === 'dir' ? was + (/thinner/.test(plate[0]) ? -0.5 : 1) : applyChange(c, was, 1)) * 100) / 100; t = t.replace(plate[0], ' '); hit = true;
    if (to < 1.2) notes.push(`The ${what} stays ${S(was)} mm. The thinnest that prints well is 1.2 mm.`); else if (Math.abs(to - was) < 0.005) said.push(`the ${what} is ${S(was)} mm thick already`); else thicker({ [key]: to }, 0, to - was, `the ${what} is ${S(to)} mm thick (was ${S(was)} mm)`, `The ${what} stays ${S(was)} mm`);
  }
  const cuts = now.w.ports, p = cuts.length && /\b(?:openings?|ports?|cut-?outs?|connectors?|sockets?|usb(?:[- ]?c)?|hdmi)\b/.exec(t); // a port is a cut of its own here
  if (p) { const [a, b] = clauseAt(t, p.index, p.index + p[0].length); t = `${t.slice(0, a)} ${(/\sin\s.*$/.exec(t.slice(p.index, b)) || [''])[0]} ${t.slice(b)}`; hit = true; notes.push(`Tap "${cuts[0].name}" in Layers to change an opening.`); }
  const odd = caseTalk(t); // a snap fit, vents, a pattern
  if (odd.list.length) { hit = true; t = odd.rest; notes.push(`Not used: ${odd.list.map((x) => `"${x}"`).join(', ')}. A plain box and lid takes a size, walls, corners, a colour and a material. Import a board for the rest (Import, PCB assembly).`); }
  const named = /\b(?:corners?|edges?)\s+(?:of|on)\s+(?:the |my |its )?([a-z][\w-]*)/.exec(t), other = named && !/^(?:box|case|enclosure|housing|shell|it|both|all|lid|cap|cover|base)$/.test(named[1]); // "the edges of the drawer": the edge tools say there is no such body
  const c = other ? null : cornerWords(t.replace(/\b(?:vertical|upright)\s+(?=corners?|edges?)/, '').replace(/\bcorners?\s+(?:of|on)\s+(?:the |my |its )?(?:lid|cap|cover|base)\b/, 'corners')); // one radius for the box and its lid
  if (c && !c.at && !(/\b(?:lid|cap|cover|base)\b/.test(t) && /\bedges?\b/.test(c.text))) {
    const a = amountIn(c.text), r = now.w.cornerR, to = a ? a.mm : c.less ? (r > 1 && /\bsharper\b|\bless\b/.test(c.text) ? r / 2 : 0) : r + 1; t = c.rest; hit = true;
    const lim = a && changeIn(c.text); if (lim && lim.bound && applyChange(lim, r, 0) === r) notes.push(heldText('The corners are', r, lim));
    else if (!to && !r) said.push('the corners are sharp already');
    else if (Math.abs(to - r) < 0.05) notes.push(`The corners of the box are rounded ${S(r)} mm already.`);
    else put({ cornerR: to }, `corners of the box${now.w.lidded ? ' and the lid' : ''} ${to ? `rounded to ${S(to)} mm` : 'sharp'} (was ${S(r)} mm)`, `The corners stay ${S(r)} mm`);
  }
  let parts = 0; if (/\b(?:pcb|board)\b/.test(t)) for (const re of PARTS_HIGH) { const m = re.exec(t); if (m) { parts = +m[1]; t = t.replace(m[0], ' '); break; } } // "and its parts are 20 mm high"
  const inner = insideSizes(t); if (inner) t = ` ${inner.rest} `; // "100 x 60 x 30 mm inside": the walls, the floor and the lid come on top
  // each size belongs to what its own part of the sentence names: "the box 100 mm long and the board 80 mm long", "80 x 60 x 30 mm, black with a white lid"
  const OTHER = /\b(?:lid|cap|cover|standoffs?|posts?|holes?|port|opening|usb[\w-]*|lip|floor)\b/, about = (q) => { const from = q.index, to = q.index + q.text.length; if (!inner && saidOfBoard(t, from, to)) return 'board'; if (inner && q.row && !/\b(?:pcb|board)\b/.test(t.slice(0, from))) return 'box'; if (/\b(?:pcb|board)\b/.test(t) && sizeOf(t, from, to) === 'own') return 'box'; if (!/\b(?:pcb|board)\b/.test(t) && sizeOwner(t, q, P, said0)) return ''; const [i, j] = clauseAt(t, q.index, q.index + q.text.length), x = t.slice(i, j); return OTHER.test(x) ? '' : /\b(?:fits?|for|round|around|holds?|takes?)\s+(?:(?:a|an|my|the)\s+)?\d[\d.\s×xbym]*(?:circuit )?(?:pcb|board)\b/.test(x) || /\b(?:pcb|board)\b/.test(x) && !/\b(?:box|case|enclosure|housing)\b/.test(x) ? 'board' : /\b(?:pcb|board)\b/.test(x) ? '' : 'box'; };
  const alone = limitAlone(t); if (alone) { const o = now.out, long = Math.max(o.length, o.width, o.height); hit = true; t = ' '; notes.push(alone.bound === 'most' && long <= alone.mm + 0.005 ? `The box is ${S(long)} mm at its longest, within the ${S(alone.mm)} mm asked, so it stays.` : `Which size should be at ${alone.bound} ${S(alone.mm)} mm? The box is ${S(o.length)} mm long, ${S(o.width)} mm wide and ${S(o.height)} mm high. Say it like "at ${alone.bound} ${S(alone.mm)} mm long".`); }
  const read = fromFront(sizesIn(t)).map((q) => ({ ...q, about: about(q) })).map((q) => (inner && q.about === 'box' && q.how === 'set' ? { ...q, mm: q.mm + (q.axis === 'height' ? sizesOf(Q).w.floor + sizesOf(Q).w.top + now.w.slab : 2 * sizesOf(Q).w.wall) } : q)); for (let i = 1; i < read.length; i++) { const a = read[i - 1], b = read[i]; if (a.about === 'board' && /^\s*(?:,|and|by|x|×|&)*\s*(?:and\s*)?$/.test(t.slice(a.index + a.text.length, b.index))) b.about = 'board'; } // "for this board that is 90 mm long, 50 mm wide"
  const sizes = read.every((q) => q.about === 'box') ? fitRow(read, now.out) : read, ofBoard = sizes.filter((q) => q.about === 'board'), list = sizes.filter((q) => q.about === 'box'), doubt = sizeAsk(list) || sizeAsk(ofBoard) || deeperAsk(list, text); if (doubt) return { ask: doubt.ask, choices: sizeWays(doubt, text) };
  if (ofBoard.length || parts) {
    const b = sizesOf(Q).w, first = b.board !== 'given', fit = /\bfits?\b/.test(t), o = sizesOf(Q).out, set = {}; for (const q of ofBoard) { t = t.replace(q.text, ' '); const k = q.axis === 'height' && q.mm > PLATE_MOST ? 'boardH' : BOARD[q.axis]; set[k] = applyChange(q, set[k] ?? (b[k] || b.pcbT), 0); }
    t = t.replace(/\b(?:room|fits?|round|around|holds?|takes?)\s+(?=(?:for\s+)?(?:(?:a|an|my|the)\s+)?(?:circuit\s+)?(?:pcb|board)\b)|\broom(?=\s+for\b)|\b(?:measures|measuring|size|dimensions?)\b|\b(?:circuit )?(?:pcb|board)\b/g, ' '); const say = (x) => `${S(x.pcbL)} × ${S(x.pcbW)} × ${S(Math.max(x.pcbT, x.boardH))} mm`;
    const room = {}; if (holes.posts && !(b.standoffH > 0)) set.standoffH = WIZARD_DEFAULTS.standoffH; const on = first ? [boardStep(Q), ...(holes.posts ? postsOf(Q, now.w.base) : [])].filter((f) => f && f.suppressed).map((f) => ({ op: 'update_feature', id: f.id, set: { suppressed: false } })) : [];
    if (parts) set.boardH = Math.round(((set.pcbT ?? b.pcbT) + parts) * 100) / 100;
    if (first) { // the first word of a board: it stands on posts, and the box that was stated stays where the board fits in it
      for (const k of ['pcbL', 'pcbW']) set[k] ??= b[k]; if (b.boardH) set.boardH ??= set.pcbT ?? b.pcbT; const l = b.pcbL + b.roomL - set.pcbL, r = b.pcbW + b.roomW - set.pcbW; if (!fit && l >= -1e-6 && r >= -1e-6) Object.assign(room, { roomL: l, roomW: r });
      set.holeInset = Math.min(WIZARD_DEFAULTS.holeInset, Math.round((Math.min(set.pcbL, set.pcbW) / 2 - 0.5) * 100) / 100);
    }
    const ref = boardStep(Q); if (set.boardH && ref && ref.size[2] !== 'boardH') on.push({ op: 'update_feature', id: ref.id, set: { size: [ref.size[0], ref.size[1], 'boardH'] } });
    const stood = first || holes.words ? [] : postsOf(Q, now.w.base).filter((f) => !f.suppressed), L = set.pcbL ?? b.pcbL, W = set.pcbW ?? b.pcbW, usual = Math.min(WIZARD_DEFAULTS.holeInset, Math.round((Math.min(L, W) / 2 - 0.5) * 100) / 100); let posts = ''; if (!first && holes.words && b.holeInset > Math.min(L, W) / 2 - 0.5) set.holeInset = usual; // its own places are read below
    if (stood.length && b.standoffH > 0 && (L !== b.pcbL || W !== b.pcbW)) { // another board: its posts keep to its corners while they fit on it, and are said
      if (Math.min(L / 2 - b.holeInset, W / 2 - acrossOf(Q, b)) < 0.5) { Object.assign(set, { standoffH: 0, holeInset: usual }); on.push(...stood.map((f) => ({ op: 'update_feature', id: f.id, set: { suppressed: true } }))); posts = `The posts do not fit on this board, so they are out. ${NO_POSTS}`; }
      else posts = `Its four posts stand ${S(b.holeInset)} mm in from its ends and ${S(acrossOf(Q, b))} mm in from its sides, as before. If its holes are elsewhere, say where.`;
    }
    const need = boardNeeds({ ...b, ...set }); if (b.innerH < need - 1e-6) set.innerH = Math.round(need * 100) / 100; // a board too high for the box makes the box follow, as a longer one does
    if (!first && Object.keys(set).every((k) => Math.abs(set[k] - b[k]) < 0.005)) { hit = true; said.push(`the board is ${say(b)} already`); }
    else if (put({ ...set, ...room }, `the board is ${say({ ...b, ...set })}${first ? '' : ` (was ${say(b)})`}`, first ? 'No board was put in' : `The board stays ${say(b)}`, { ops: on })) { if (posts) notes.push(posts); const n = sizesOf(Q).out; said.push(size3(n) === size3(o) ? `the box stays ${size3(o)} outside` : `the box follows: ${size3(n)} outside`); }
  }
  if (list.length) {
    const o = sizesOf(Q).out, free = sizesOf(Q).w.board !== 'given', set = {}, to = {}, held = []; for (const q of list) { t = t.replace(q.text, ' ').replace(/\b(?:outside|overall|in total)\b/, ' '); const cur = to[q.axis] ?? o[q.axis], v = applyChange(q, cur, 0); if (q.bound && v === cur) { held.push(`${S(cur)} mm ${{ length: 'long', width: 'wide', height: 'high' }[q.axis]}, ${q.bound === 'most' ? 'within' : 'at least'} the ${S(q.mm)} mm asked`); continue; } to[q.axis] = v; const k = free && q.axis !== 'height' ? BOARD[q.axis] : PARAM[q.axis]; set[k] = Math.round((+sizesOf(Q).w[k] + v - o[q.axis]) * 1000) / 1000; }
    const say = size3, was = sizesOf(Q).w, roomy = set.roomL !== undefined || set.roomW !== undefined;
    const proud = Object.keys(to).length && Q.features.find((f) => f.type === 'text' && f.mode === 'emboss' && !f.suppressed && f.body === boxBodies(Q)[1] && f.face === '+z'); if (proud) notes.push(`The raised letters stand ${S(makeScope(Q.params).ev(proud.depth))} mm above that.`);
    if (held.length) { hit = true; notes.push(`The box is ${held.join('; ')}, so ${held.length > 1 ? 'those stay' : 'that stays'}.`); }
    const same = !inner && Object.keys(to).length && Object.keys(to).every((k) => Math.abs(to[k] - o[k]) < 0.005); if (same) { hit = true; if (!held.length) said.push(`the box is ${say(o)} already`); }
    else if (Object.keys(set).length && put(set, `the box is ${inner ? `${say(roomIn(Q, { ...o, ...to }))} inside, ` : ''}${say({ ...o, ...to })} ${outsideWords(Q)} (was ${say(o)})${roomy ? `; the board stays ${S(was.pcbL)} × ${S(was.pcbW)} mm` : ''}`, `The box stays ${say(o)}`, free ? { follows: inner ? 'inside' : 'outside' } : {}) && roomy) {
      const n = sizesOf(Q).w, far = n.ports.filter((q) => n[AROUND[q.side][0]] > was[AROUND[q.side][0]] + 0.005).map((q) => `${q.name} at the ${AROUND[q.side][1]}: the board is now ${S(n.clr + n[AROUND[q.side][0]] / 2)} mm from that wall`);
      if (far.length) notes.push(`${far.join('; ')}.`);
    }
  }
  if (holes.words) { // the posts come last: they stand on the board that the same sentence may give
    const q = sizesOf(Q).w, posts = postsOf(Q, now.w.base), off = posts.filter((f) => f.suppressed); if (q.board !== 'given' && !(holes.none && q.standoffH > 0)) notes.push(holes.none ? 'There are no posts in it.' : 'The posts hold a board. Say its size first, like "board 90 x 50 mm".');
    else if (holes.none) { if (q.standoffH > 0 && posts.length > off.length) put({ standoffH: 0 }, 'the posts are out, and the board lies on the floor', 'The posts stay', { ops: posts.filter((f) => !f.suppressed).map((f) => ({ op: 'update_feature', id: f.id, set: { suppressed: true } })) }); else if (!ofBoard.length) notes.push('There are no posts in it.'); }
    else if (holes.posts && !posts.length) notes.push('The posts were deleted. Undo brings them back.');
    else if (holes.posts) {
      const at = placePosts(holes, q.pcbL, q.pcbW); if (at.no) notes.push(at.no); else {
        const high = q.standoffH > 0 ? q.standoffH : WIZARD_DEFAULTS.standoffH, need = Math.round(boardNeeds({ ...q, standoffH: high }) * 100) / 100, was = sizesOf(Q).out;
        if (put({ standoffH: high, holeInset: at.inset, ...(holes.screwD ? { screwD: holes.screwD } : {}), ...(q.innerH < need - 1e-6 ? { innerH: need } : {}) }, at.say.replace(/^F/, 'f').replace(/\.$/, ''), 'No posts were made', { ops: [...off.map((f) => ({ op: 'update_feature', id: f.id, set: { suppressed: false } })), ...at.ops(Q)] })) { const o = sizesOf(Q).out; if (o.height > was.height + 0.005) said.push(`the box is now ${size3(o)} outside`); if (at.hint) notes.push(at.hint); }
      }
    } else notes.push(NO_POSTS);
  } else if (ofBoard.length && ops.length && !(sizesOf(Q).w.standoffH > 0) && !notes.some((n) => n.endsWith(NO_POSTS))) notes.push(NO_POSTS);
  if (thick && !list.length && !ofBoard.length) { const o = sizesOf(Q).out; said.push(size3(o) === size3(now.out) ? `the box stays ${size3(o)} outside, with ${size3(boxRoom(Q))} inside` : `the box is now ${size3(o)} outside`); }
  return hit ? { ops, said, notes, rest: t.replace(/\s+/g, ' ').trim(), project: ops.length ? Q : P } : null;
}
