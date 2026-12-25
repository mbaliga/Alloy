// The plain box and lid of the wizard (Base and Lid, made from parameters), changed in words: its outside size, walls and corners are parameters, so both parts follow and the lid still
// closes. The board inside is a real thing: a size said of the box changes the room round the board, never the board, its posts or its thickness; "board 80 x 50 mm" changes the board. What only a case round a board can have (vents, a snap fit, a pattern) is named as not used. Pure functions; local-prompt.js calls planBox before anything else reads the sentence.
import { applyOps } from '../../packages/core/src/model.js';
import { makeScope, isLinked } from '../../packages/core/src/expr.js';
import { wizardProblems, roomOps } from '../../packages/core/src/box-lid.js';
import { amountIn, applyChange, clauseAt, sizesIn } from './read-words.js';
import { readWall, cornerWords, caseTalk } from './case-words.js';

const NEED = ['outL', 'outW', 'baseH', 'lidT', 'cornerR', 'wall', 'innerH', 'pcbL', 'pcbW'], S = (v) => String(Math.round(v * 100) / 100);
/** The project is the wizard's box and lid: its two bodies and the parameters they are made from. */
export function isBoxLid(P) {
  const has = new Set(((P && P.params) || []).map((p) => p.name)), of = (n) => ((P && P.features) || []).some((f) => f.body === n && f.op === 'add' && !f.suppressed);
  return NEED.every((n) => has.has(n)) && of('Base') && of('Lid') && !P.features.some((f) => f.type === 'enclosure' && !f.suppressed);
}
/** The sizes of the box as the wizard asks for them, with its ports read back from their cuts. */
function sizesOf(P) {
  const sc = makeScope(P.params), v = (n, d = 0) => { try { return sc.ev(n); } catch (_) { return d; } }, w = { floor: v('floorT') };
  for (const k of ['pcbL', 'pcbW', 'pcbT', 'clr', 'wall', 'lidT', 'cornerR', 'innerH', 'standoffH', 'standoffD', 'screwD', 'holeInset', 'lipH', 'lipTol']) w[k] = v(k);
  const board = w.floor + w.standoffH + w.pcbT, inL = v('inL', w.pcbL + 2 * w.clr), inW = v('inW', w.pcbW + 2 * w.clr); w.roomL = inL - w.pcbL - 2 * w.clr; w.roomW = inW - w.pcbW - 2 * w.clr;
  w.ports = P.features.filter((f) => f.type === 'box' && f.op === 'cut' && f.body === '*' && !f.suppressed).map((f) => { const size = f.size.map((x) => v(x)), pos = f.pos.map((x) => v(x)), horiz = /wall/.test(f.size[0]); return { name: f.name, side: (pos[horiz ? 0 : 1] < 0 ? '-' : '+') + (horiz ? 'x' : 'y'), along: pos[horiz ? 1 : 0], w: size[horiz ? 1 : 0], h: size[2], z: pos[2] - size[2] / 2 - board }; });
  return { w, out: { length: inL + 2 * w.wall, width: inW + 2 * w.wall, height: w.floor + w.innerH + w.lidT } };
}
const PARAM = { length: 'roomL', width: 'roomW', height: 'innerH' }, BOARD = { length: 'pcbL', width: 'pcbW', height: 'pcbT' };
const AROUND = { '-y': ['roomW', 'front'], '+y': ['roomW', 'back'], '-x': ['roomL', 'left'], '+x': ['roomL', 'right'] };

/** planBox(text, project) -> { ops, said, notes, rest, project } | null. `rest`: the words left for the other readers (a colour, a material); project: with the ops on it. */
export function planBox(text, P) {
  if (!isBoxLid(P)) return null;
  let t = ` ${text} `, Q = P, hit = false; const ops = [], said = [], notes = [];
  const now = sizesOf(P);
  /** Sets parameters together, or says once why not. */
  const put = (set, done, stay) => {
    hit = true; const linked = Object.keys(set).find((k) => isLinked((Q.params.find((p) => p.name === k) || {}).expr)); if (linked) return notes.push(`${stay} because "${linked}" follows "${Q.params.find((p) => p.name === linked).expr}". Change it under Parameters.`);
    const { roomL, roomW, ...own } = set, list = [...Object.entries(own).map(([name, v]) => ({ op: 'set_param', name, expr: S(v) })), ...roomOps(Q, { roomL, roomW })]; let R;
    try { R = applyOps(Q, list, { actor: 'user' }).project; } catch (e) { return notes.push(`${stay}: ${String(e.message || e).replace(/ — .*$/, '')}.`); }
    const was = new Set(wizardProblems(sizesOf(Q).w).map((x) => x.key)), bad = wizardProblems(sizesOf(R).w).filter((x) => !was.has(x.key))[0]; if (bad) return notes.push(`${stay}. ${bad.text}`);
    Q = R; ops.push(...list); said.push(done); return true;
  };
  const w = readWall(t, now.w.wall); if (w) { t = w.rest; hit = true; if (w.no) notes.push(w.no); else if (Math.abs(w.wall - now.w.wall) < 0.005) said.push(`the walls are ${S(w.wall)} mm already`); else put({ wall: w.wall }, `walls ${S(w.wall)} mm (was ${S(now.w.wall)})`, `The walls stay ${S(now.w.wall)} mm`); }
  const cuts = now.w.ports, p = cuts.length && /\b(?:openings?|ports?|cut-?outs?|connectors?|sockets?|usb(?:[- ]?c)?|hdmi)\b/.exec(t); // a port is a cut of its own here
  if (p) { const [a, b] = clauseAt(t, p.index, p.index + p[0].length); t = `${t.slice(0, a)} ${(/\sin\s.*$/.exec(t.slice(p.index, b)) || [''])[0]} ${t.slice(b)}`; hit = true; notes.push(`Tap "${cuts[0].name}" in Layers to change an opening.`); }
  const odd = caseTalk(t); // a snap fit, vents, a pattern
  if (odd.list.length) { hit = true; t = odd.rest; notes.push(`Not used: ${odd.list.map((x) => `"${x}"`).join(', ')}. A plain box and lid takes a size, walls, corners, a colour and a material. Import a board for the rest (Import, PCB assembly).`); }
  const named = /\b(?:corners?|edges?)\s+(?:of|on)\s+(?:the |my |its )?([a-z][\w-]*)/.exec(t), other = named && !/^(?:box|case|enclosure|housing|shell|it|both|all|lid|cap|cover|base)$/.test(named[1]); // "the edges of the drawer": the edge tools say there is no such body
  const c = other ? null : cornerWords(t.replace(/\b(?:vertical|upright)\s+(?=corners?|edges?)/, '').replace(/\bcorners?\s+(?:of|on)\s+(?:the |my |its )?(?:lid|cap|cover|base)\b/, 'corners')); // one radius for the box and its lid
  if (c && !c.at && !(/\b(?:lid|cap|cover|base)\b/.test(t) && /\bedges?\b/.test(c.text))) {
    const a = amountIn(c.text), r = now.w.cornerR, to = a ? a.mm : c.less ? Math.max(0.5, r / 2) : r + 1; t = c.rest; hit = true;
    if (Math.abs(to - r) < 0.05 || c.round && to < r) notes.push(`The corners of the box are already rounded, ${S(r)} mm. Say "corner radius ${S(to)} mm" to make them exactly that.`);
    else put({ cornerR: to }, `corners of the box and the lid rounded to ${S(to)} mm (was ${S(r)})`, `The corners stay ${S(r)} mm`);
  }
  // each size belongs to what its own part of the sentence names: "the box 100 mm long and the board 80 mm long", "80 x 60 x 30 mm, black with a white lid"
  const OTHER = /\b(?:lid|cap|cover|standoffs?|posts?|holes?|port|opening|usb[\w-]*|lip|floor)\b/, about = (q) => { const [i, j] = clauseAt(t, q.index, q.index + q.text.length), x = t.slice(i, j); return OTHER.test(x) ? '' : /\b(?:fits?|for|round|around|holds?|takes?)\s+(?:(?:a|an|my|the)\s+)?\d[\d.\s×xbym]*(?:circuit )?(?:pcb|board)\b/.test(x) || /\b(?:pcb|board)\b/.test(x) && !/\b(?:box|case|enclosure|housing)\b/.test(x) ? 'board' : /\b(?:pcb|board)\b/.test(x) ? '' : 'box'; };
  const sizes = sizesIn(t).map((q) => ({ ...q, about: about(q) })), ofBoard = sizes.filter((q) => q.about === 'board'), list = sizes.filter((q) => q.about === 'box');
  if (ofBoard.length) {
    const b = now.w, set = {}; for (const q of ofBoard) { t = t.replace(q.text, ' '); const k = BOARD[q.axis]; set[k] = applyChange(q, set[k] ?? b[k], 0); }
    t = t.replace(/\b(?:room|fits?|round|around|holds?|takes?)\s+(?=(?:for\s+)?(?:(?:a|an|my|the)\s+)?(?:circuit\s+)?(?:pcb|board)\b)|\broom(?=\s+for\b)|\b(?:circuit )?(?:pcb|board)\b/g, ' '); const say = (x) => `${S(x.pcbL)} × ${S(x.pcbW)} × ${S(x.pcbT)} mm`;
    if (put(set, `the board is ${say({ ...b, ...set })} (was ${say(b)})`, `The board stays ${say(b)}`)) { const o = sizesOf(Q).out; said.push(`the box follows: ${S(o.length)} × ${S(o.width)} × ${S(o.height)} mm outside`); }
  }
  if (list.length) {
    const o = sizesOf(Q).out, set = {}, to = {}; for (const q of list) { t = t.replace(q.text, ' ').replace(/\b(?:outside|overall|in total)\b/, ' '); const v = applyChange(q, to[q.axis] ?? o[q.axis], 0); to[q.axis] = v; const k = PARAM[q.axis]; set[k] = Math.round((+sizesOf(Q).w[k] + v - o[q.axis]) * 1000) / 1000; }
    const say = (x) => `${S(x.length)} × ${S(x.width)} × ${S(x.height)} mm`, was = sizesOf(Q).w, roomy = set.roomL !== undefined || set.roomW !== undefined;
    if (put(set, `the box is ${say({ ...o, ...to })} outside with its lid on (was ${say(o)})${roomy ? `; the board stays ${S(was.pcbL)} × ${S(was.pcbW)} mm` : ''}`, `The box stays ${say(o)}`) && roomy) {
      const n = sizesOf(Q).w, far = n.ports.filter((q) => n[AROUND[q.side][0]] > was[AROUND[q.side][0]] + 0.005).map((q) => `${q.name} at the ${AROUND[q.side][1]}: the board is now ${S(n.clr + n[AROUND[q.side][0]] / 2)} mm from that wall`);
      if (far.length) notes.push(`${far.join('; ')}.`);
    }
  }
  return hit ? { ops, said, notes, rest: t.replace(/\s+/g, ' ').trim(), project: Q } : null;
}
