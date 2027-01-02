// The mount holes of a board somebody describes in words, and the posts a plain box gets under them: "holes 3.5 mm from the edges", "4 M3 holes, 80 x 40 mm apart", "with posts", "no holes". A post
// at a place nobody gave misses the hole or lifts a solder joint, so a box for a board has none until its holes are said or posts are asked for. Pure.
import { WIZARD_DEFAULTS } from '../../packages/core/src/model.js';

const S = (v) => String(Math.round(v * 100) / 100), N = '(\\d+(?:\\.\\d+)?)\\s*(?:mm)?', SIZE = 'm(?:2(?:\\.5)?|3|4)', POSTS = '(?:posts|standoffs|stand-offs|spacers)';
const HOLES = `(?:(?:the|its|their|four|4|all|${SIZE})\\s+)*(?:(?:mounting|mount|screw|fixing|fastening|corner|drill(?:ed)?|pcb|board)\\s+)*(?:${SIZE}\\s+)?holes(?:\\s+(?:for\\s+)?${SIZE}(?:\\s+screws)?)?`, LEAD = '(?:[,;]\\s*)?(?:(?:(?:my|the)\\s+(?:pcb|board)|it|which|that|i)\\s+(?:has|have|having)\\s+|there are\\s+|(?:and|with)\\s+)*', BE = '(?:\\s*(?:,|:|\\b(?:are|is|sit|at|with|spaced|placed|about|each|in)\\b)\\s*)*';
const EDGE = '(?:\\s*(?:in|inwards?|away|off)\\b)?\\s*(?:\\bfrom|\\bto|\\boff|\\binside)\\s+(?:(?:the|its|each|every|all|both|four|board|pcb)\\s+)*(?:edges?|sides?|corners?|rim|outline)(?:\\s+of\\s+(?:the\\s+|my\\s+)?(?:pcb|board))?';
const INSET = new RegExp(`${LEAD}\\b(?:${HOLES}|(?:the |four |4 )*${POSTS})${BE}\\s*${N}${EDGE}`), GRID = new RegExp(`${LEAD}\\b${HOLES}${BE}\\s*(?:(?:a|an|the|spacing|pattern|grid|rectangle|on|of)\\s+)*${N}\\s*(?:x|×|by)\\s*${N}(?:\\s*(?:apart|spacing|pattern|grid|rectangle|centres?|centers?|cent(?:re|er) to cent(?:re|er)))?`);
const NONE = new RegExp(`(?:\\b(?:remove|delete|drop|get rid of|take (?:out|away|off))\\s+(?:(?:the|all|its|four|screw|pcb|board)\\s+)*${POSTS}(?:\\s+(?:away|out))?)|${LEAD}\\b(?:no|without|has no|have no|does ?n[o']t have|doesn't have)\\s+(?:any\\s+)?(?:(?:(?:mounting|mount|screw|fixing)\\s+)?holes(?=\\s*(?:$|[,;.]|in (?:it|the (?:pcb|board))|and\\b))(?:\\s+in (?:it|the (?:pcb|board)))?|(?:screw\\s+)?${POSTS})`), WANT = new RegExp(`(?:[,;]\\s*)?\\b(?:add|with|put(?: in)?|and|on|give it|i (?:want|need)|it (?:needs|has))\\s+(?:(?:the|some|four|4|screw|mounting|corner|board|pcb)\\s+)*${POSTS}\\b(?!\\s*(?:\\d|taller|shorter|higher|lower))(?:\\s+(?:for|under)\\s+(?:it|the (?:pcb|board)|my (?:pcb|board)))?`), BARE = new RegExp(`${LEAD}\\b(?:(?:four|4|${SIZE})\\s+)*(?:mounting|mount|fixing)\\s+holes\\b`);
export const NO_POSTS = 'Say where its holes are and I add the posts.';
/** What a sentence (lower case, in mm) says of the holes: { rest: the sentence without it, words, posts: posts are wanted, inset, grid: [a, b], screwD, none }. */
export function readHoles(t) {
  const nothing = { rest: t, words: '', posts: false }; if (/["“”]/.test(t)) return nothing; const m0 = NONE.exec(t); if (m0) return { ...nothing, rest: t.replace(m0[0], ' '), words: m0[0].trim(), none: true };
  for (const [re, get] of [[INSET, (m) => ({ inset: +m[1] })], [GRID, (m) => ({ grid: [+m[1], +m[2]] })], [WANT, () => ({})], [BARE, () => ({ posts: false })]]) {
    const m = re.exec(t); if (!m || (re === WANT ? /\b(?:remove|delete|take|drop|rid|without|no)\b/ : /\b(?:cut|drill|punch|add|make|put|bore)\s+(?:some\s+)?$/).test(t.slice(0, m.index)) && !/\b(?:mount|mounting|pcb|board|fixing)\b/.test(m[0])) continue; const size = /\bm(\d(?:\.\d)?)\b/.exec(m[0]); return { rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`, words: m[0].replace(/^[\s,;]+/, '').trim(), posts: true, ...(size ? { screwD: { 2: 1.6, 2.5: 2, 3: 2.5, 4: 3.3 }[size[1]] } : {}), ...get(m) };
  }
  return nothing;
}
/** Where the posts stand on a board of L x W mm: { inset, insetW, say, hint, ops(P) } or { no: why }. Said places are used; else the usual inset, and the words say that it is assumed. */
export function placePosts(h, L, W) {
  const r2 = (v) => Math.round(v * 100) / 100, half = r2(Math.min(L, W) / 2 - 0.5), d = h.screwD || WIZARD_DEFAULTS.screwD; let inset = h.inset, insetW = h.inset;
  if (h.grid) { const [a, b] = h.grid[0] < L && h.grid[1] < W ? h.grid : [h.grid[1], h.grid[0]]; if (!(a < L && b < W)) return { no: `Holes ${S(h.grid[0])} × ${S(h.grid[1])} mm apart do not fit on a board of ${S(L)} × ${S(W)} mm.` }; inset = r2((L - a) / 2); insetW = r2((W - b) / 2); }
  const told = inset != null; if (!told) inset = insetW = Math.min(WIZARD_DEFAULTS.holeInset, half);
  if (Math.min(inset, insetW) < d / 2) return { no: `Holes ${S(Math.min(inset, insetW))} mm from the edge run off the board. Say ${S(Math.ceil(d * 5) / 10)} mm or more.` }; if (insetW >= W / 2 || inset >= L / 2) return { no: `Holes ${S(insetW >= W / 2 ? insetW : inset)} mm from the edges cross the middle of the board.` };
  const two = Math.abs(inset - insetW) > 0.005, where = two ? `${S(r2(L - 2 * inset))} × ${S(r2(W - 2 * insetW))} mm apart` : `${S(inset)} mm in from its edges`;
  return { inset, insetW, say: `Four posts stand ${where}, ${told ? 'under its holes' : 'assumed'}.`, hint: told ? '' : 'Say where its holes are, like "holes 3 mm from the edges".',
    ops: (P) => { const post = P.features.find((f) => f.type === 'standoff' && /\bpcbL\b/.test(String((f.pos || [])[0]))), own = two ? 'holeInsetW' : 'holeInset', has = post && String(post.pos[1]).includes(own) && (two || !/holeInsetW/.test(post.pos[1])); return [...(two ? [{ op: 'set_param', name: 'holeInsetW', expr: S(insetW) }] : []), ...(post && !has ? [{ op: 'update_feature', id: post.id, set: { pos: [post.pos[0], `pcbW/2 - ${own}`, post.pos[2]] } }] : [])]; } };
}
