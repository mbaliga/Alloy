// How sizes are read, in one place for the start, the box and the case. A size is a number beside a name ("90 mm long", "90 length", "length 90", "length: 90", "90L", "W = 60") or its place in a row
// ("100 x 60 x 30": length, width, height). Names and numbers that touch on both sides ("150 length 90 width 50 height") are paired so that the most of them are used. What cannot be told is never
// guessed: `loose` are the numbers beside a size that no name took, `maybe` the sides a depth could be; sizeAsk() is the question they and two values for one side lead to. Pure text functions.
import { N } from './word-lengths.js';

const NAMED = { long: 'length', length: 'length', l: 'length', wide: 'width', width: 'width', w: 'width', tall: 'height', high: 'height', height: 'height', h: 'height', deep: 'depth', depth: 'depth', d: 'depth' }, ROW = ['length', 'width', 'height'];
const NOUN = /^(?:length|width|height|depth)$/, LETTER = /^[lwhd]$/, LIMIT = '(?:at least|no less than|minimum|min|at most|no more than|not more than|up to|maximum|max|under|below)';
const TOKEN = new RegExp([
  `(?<bound>\\b${LIMIT}\\b(?:\\s+of\\b)?)`, `(?<num>(?<![\\w.])${N}(?:\\s*(?:mm|millimet(?:er|re)s?)\\b)?(?:(?![\\w%/]|\\.\\d)|(?=[lwhd](?![\\w'])))|(?<=(?<![a-z\\d])[lwhd])${N}(?:\\s*mm\\b)?(?![\\w%/]|\\.\\d))`, '(?<times>\\b(?:x|by)\\b|×|\\*)',
  '(?<name>\\b(?:long|length|wide|width|tall|high|height|deep(?!\\s+(?:red|blue|green|purple|orange|pink|teal|violet|brown|yellow)\\b)|depth)\\b|(?<![a-z\\d\'])[lwhd](?![a-z\'])|(?<=\\d)[lwhd](?![\\w\']))',
  '(?<soft>[,;&+]|\\.(?=\\s)|\\b(?:and|then|with|also)\\b)', '(?<lead>\\b(?:is|to|of|at|should be|must be|be|about|around|exactly|only|just|from)\\b|[=:])', '(?<link>\\b(?:in|as|for|the|a|an|its|it|that|which)\\b|[()\\[\\]-])', '(?<word>[a-z][\\w\'-]*)', '(?<odd>\\S)',
].join('|').replace(/\(\?<(\w+)>/g, '(?<$1>'), 'gi');
const PLAIN = /^(?:it|this|that|box|case|enclosure|housing|casing|shell|tray|make|be|is|to|size|sized|sizes?|dimensions?|measures|measuring|set|resize|change|now)$/; // a number after one of these is a size of the thing itself, and not "walls 3"

/** The text as items: numbers and names, each with what stands between it and the one before: 'next' (they may belong together), 'times', 'soft' (a comma, "and") or 'far' (other words). */
function items(t) {
  const out = []; let gap = { words: [], times: false, soft: false, far: false }, bound = null;
  for (const m of t.matchAll(TOKEN)) {
    const g = m.groups, at = m.index, end = at + m[0].length;
    if (g.num || g.name) { out.push({ num: !!g.num, mm: g.num ? parseFloat(/[\d.]+/.exec(m[0])[0]) : null, name: g.name ? m[0].toLowerCase() : '', at: bound ? bound.at : at, end, gap, bound: bound && (/least|less|min/.test(bound.text) ? 'least' : 'most') }); gap = { words: [], times: false, soft: false, far: false }; bound = null; continue; }
    if (g.bound) { bound = { at, text: m[0] }; continue; } if (g.times) gap.times = true; else if (g.soft) gap.soft = true; else if (g.lead || g.link) gap.words.push(m[0].toLowerCase()); else { gap.far = true; gap.last = m[0].toLowerCase(); }
    if (!g.lead) bound = null;
  }
  return Object.assign(out, { tail: gap });
}
/** May two neighbours be one size? "90 mm in length", "90 is the width" and "90 (L)"; "length is 90", "width of the box to 90". */
function joins(a, b) {
  const { times, soft, far, words } = b.gap; if (a.num === b.num || times || soft) return false; const s = words.join(' ');
  if (a.num) return !far && /^(?:(?:is|as|for|in|of)?(?: ?the)?|[([-]|in)$/.test(s);
  return NOUN.test(a.name) ? (far ? /^(?:box|case|enclosure|housing|casing|shell|tray)$/.test(b.gap.last) && /^of (?:the|it|its|this)\b.*(?:to|is|at|be)$/.test(s) : /^(?:of it |it |its )?(?:is|to|of|at|should be|must be|be|about|around|exactly|only|just|[=:()[\]-]|\s)*$/.test(s)) : !far && /^(?:[=:()[\]-]|\s|is)*$/.test(s);
}
/** The pairs of a chain that use the most of it; of two ways alike, a number goes before "long" and after "length". */
function pair(c) {
  const memo = new Map(), best = (i) => {
    if (i >= c.length - 1) return { score: 0, list: [] }; if (memo.has(i)) return memo.get(i); let r = best(i + 1);
    if (joins(c[i], c[i + 1])) { const q = best(i + 2), name = c[i].num ? c[i + 1].name : c[i].name, score = q.score + 1 + (c[i].num === !NOUN.test(name) ? 0.1 : 0); if (score > r.score) r = { score, list: [[i, i + 1], ...q.list] }; }
    memo.set(i, r); return r;
  }; return best(0).list;
}
/**
 * Every size that is set in a text (lower case, in mm): [{ axis, how: 'set', mm, bound, row, text, index, maybe?, loose? }], in the order they are said. row: it has its side from its place only.
 * maybe: the sides a depth can be, where nothing says which (its axis is then the height). loose: numbers beside it that have no name.
 */
export function namedSizes(t) {
  const all = items(t), out = [], chains = []; for (const x of all) { if (!chains.length || x.gap.far && !(chains.at(-1).length && joins(chains.at(-1).at(-1), x))) chains.push([]); chains.at(-1).push(x); }
  const after = (x) => { const n = all[all.indexOf(x) + 1], g = n ? n.gap : all.tail; return !!g.far && !g.soft && !g.times || !!n && LETTER.test(n.name); }; // "4 holes": the number is of the next word
  for (const chain0 of chains) {
    const letters = chain0.filter((x) => LETTER.test(x.name)), told = letters.length > 1 && new Set(letters.map((x) => x.name)).size === letters.length && (letters.some((x) => /[ld]/.test(x.name)) || chain0.some((x) => x.gap.times)), chain = told ? chain0 : chain0.filter((x) => !LETTER.test(x.name)), nums = chain.filter((x) => x.num); if (!nums.length) continue;
    const of = new Map(), by = (x) => of.get(x); for (const [i, j] of pair(chain)) { const [n, w] = chain[i].num ? [chain[i], chain[j]] : [chain[j], chain[i]]; of.set(n, { axis: NAMED[w.name], at: chain[i].at, end: chain[j].end + /^(?:[)\]](?:\s*mm\b)?)?/.exec(t.slice(chain[j].end))[0].length, bound: n.bound || w.bound }); }
    const rows = []; for (const n of nums) { const k = chain.indexOf(n), last = rows.at(-1), prev = last && last.at(-1), between = prev ? chain.slice(chain.indexOf(prev) + 1, k + 1) : []; if (prev && between.some((x) => x.gap.times) && !between.some((x) => x.gap.soft)) last.push(n); else rows.push([n]); }
    const here = [], loose = [];
    for (const row of rows) {
      const said = row.map(by), free = ROW.filter((a) => !said.some((q) => q && q.axis === a)), open = row.filter((n) => !by(n)), text = (a, b) => ({ index: a, text: t.slice(a, b) }), whole = text(Math.min(...row.map((n) => (by(n) || n).at)), Math.max(...row.map((n) => (by(n) || n).end)));
      if (row.length === 1) { const q = said[0]; if (q) here.push({ axis: q.axis, mm: row[0].mm, bound: q.bound, ...text(q.at, q.end) }); else loose.push(row[0]); continue; }
      const sides = row.length === 2 ? (said.some((q) => q && q.axis === 'height') ? [] : free.filter((a) => a !== 'height')) : free, deep = said.some((q) => q && q.axis === 'depth'), bound = (by(row[0]) || row[0]).bound;
      const take = deep && row.length > 2 ? (open.length > 1 ? ['length', 'width'] : free.filter((a) => a !== 'height')) : sides; // "100 x 60 x 30 deep"
      row.forEach((n) => { const q = by(n), axis = q ? q.axis : take[open.indexOf(n)]; if (!axis) { loose.push(n); return; } here.push({ axis, mm: n.mm, bound: (q || n).bound || bound, ...(said.some(Boolean) ? { named: true } : { row: true }), ...whole }); });
    }
    const odd = here.length ? loose.filter((n) => !after(n) && !(n === chain[0] && n.gap.far && !PLAIN.test(n.gap.last)) && !(n === chain[0] && !n.gap.far && n.gap.words.length)) : []; if (odd.length) here[0].loose = odd.map((n) => n.mm);
    out.push(...here);
  }
  const has = (a) => out.some((q) => q.axis === a), deep = out.filter((q) => q.axis === 'depth'), L = has('length'), W = has('width'), H = has('height');
  for (const q of deep) { if (deep.length === 1 && W && !L) q.axis = 'length'; else if (deep.length === 1 && L && W && !H) q.axis = 'height'; else if (deep.length === 1 && L && !W && (H || q.named)) q.axis = 'width'; else { q.axis = 'height'; q.maybe = H ? ['length', 'width'] : L ? ['width', 'height'] : ['height', 'length']; } q.deep = true; }
  return out.map((q) => ({ how: 'set', bound: null, ...q }));
}

/** "110 wide 50 deep 30 high" of a box that stands with its front along its length: wide is from left to right and deep from front to back. */
export const fromFront = (list) => { const set = list.filter((q) => q.how === 'set'), w = set.filter((q) => q.axis === 'width'), d = set.filter((q) => q.deep && q.axis === 'length'); return w.length === 1 && d.length === 1 && !set.some((q) => q.axis === 'length' && !q.deep) ? list.map((q) => (q === w[0] ? { ...q, axis: 'length' } : q === d[0] ? { ...q, axis: 'width' } : q)) : list; };

const SAID = { length: 'length', width: 'width', height: 'height' }, LIKE = { length: 'long', width: 'wide', height: 'high' }, S = (v) => String(Math.round(v * 100) / 100);
/**
 * What has to be asked before the sizes of one thing are used: { ask, ways: [[label, the size to say]] } | null. `list`: sizes of that thing; `front`: the side that runs from front to back.
 */
export function sizeAsk(list, front = 'width') {
  const set = list.filter((q) => q.how === 'set'), loose = set.flatMap((q) => q.loose || []), deep = set.find((q) => q.maybe); if (loose.length) return { ask: `What is ${loose.map((v) => `the ${S(v)}`).join(' and ')} for? Say it with its side, like "${S(loose[0])} mm ${LIKE[ROW.find((a) => !set.some((q) => q.axis === a)) || 'height']}".`, ways: [] };
  if (deep) { const way = set.length === 1 && deep.maybe.includes('height') ? ['height', front] : deep.maybe, name = (a) => (way.includes('height') && a === front ? 'front to back' : `the ${SAID[a]}`); return { ask: `Is ${S(deep.mm)} mm deep ${name(way[0])} or ${name(way[1])}?`, ways: way.map((a) => [name(a).replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()), `${S(deep.mm)} mm ${LIKE[a]}`]), text: deep.text }; }
  for (const a of ROW) { const l = set.filter((q) => q.axis === a && !q.bound), mm = [...new Set(l.map((q) => q.mm))]; if (mm.length > 1) return { ask: `Two values were said for the ${SAID[a]}, ${mm.slice(0, 2).map(S).join(' and ')} mm. Say one.`, ways: [] }; }
  return null;
}
/** "10 mm deeper" can be the height or front to back, like "60 mm deep": the question, or null. "Deeper at the bottom" is the floor. */
export function deeperAsk(list, t, front = 'width') {
  const q = list.length === 1 && list[0].how === 'by' && /\bdeeper\b|\bdepth\b/.test(list[0].text) && !/\b(?:bottom|underside|floor|down|inside|inner)\b/.test(t) ? list[0] : null; if (!q) return null;
  const mm = S(Math.abs(q.mm)), say = q.mm < 0 ? ['lower', front === 'length' ? 'shorter' : 'narrower'] : ['taller', front === 'length' ? 'longer' : 'wider'];
  return { ask: `Is that ${mm} mm in height, or front to back?`, ways: [['Height', `${mm} mm ${say[0]}`], ['Front to back', `${mm} mm ${say[1]}`]], text: q.text };
}
/** The answers to sizeAsk as chips: each sends the sentence with that size said clearly. */
export const sizeWays = (doubt, text) => (doubt.text ? doubt.ways.map(([label, say], i) => ({ act: `size-${i + 1}`, label, text: text.replace(doubt.text, say).replace(/\s+/g, ' ').trim() })) : []);
