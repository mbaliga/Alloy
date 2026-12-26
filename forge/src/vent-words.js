// "Add 8 vent slots", "10 vents 1.5 mm wide", "make the vents 20 mm long": how many slots a row has and how large each one is, read without a model. Pure functions over the
// document; direct-words.js asks here before its own vent rules. The slots of a row are one pattern, so they share a size: words that size only the new ones are said as not used.
import { fieldValue } from '../../packages/core/src/expr.js';
import { caseSize } from '../../packages/core/src/enclosure-stations.js';
import { N, LEN, TO_MM } from './word-lengths.js';

const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = `(\\d+|${Object.keys(WORDS).join('|')})`, NOUN = '(?:vent slots?|vents?|slots?|air holes?)', NEW = '(?:more|extra|additional|new|further|another)';
const SIZE = `${N}\\s*${LEN}\\s*(wide|long)\\b`;
const COUNT = [new RegExp(`\\b${NUM}\\s+(?:${NEW}\\s+)?(?:(?:of the|cooling)\\s+)?(?:${N}\\s*${LEN}\\s*(?:wide|long)?\\s+)*${NOUN}`), new RegExp(`\\b${NEW}\\s+${NUM}\\s+${NOUN}`), new RegExp(`\\b${NOUN}\\s+(?:to|at)\\s+${NUM}\\b(?!\\s*(?:%|x\\b|${LEN}\\b))`)];
const r2 = (v) => Math.round(v * 100) / 100, S = (v) => String(r2(v)), list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);

/** "at most" or "at least" right before a number: 'most' | 'least' | null. */
export const limitBefore = (t, i) => { const m = /\bat (most|least)\s+$/.exec(t.slice(0, i)); return m ? m[1] : null; }, limited = (bound, now, to) => (bound === 'most' ? Math.min(now, to) : bound === 'least' ? Math.max(now, to) : to);
const countIn = (t) => { for (const re of COUNT) { const m = re.exec(t); if (m) return { n: WORDS[m[1]] || +m[1], said: m[0], bound: limitBefore(t, m.index) }; } return null; };
/** The count of vents a sentence names, or null. */
export const ventCount = (t) => (countIn(t) || { n: null }).n;

/** "vents 2 mm wide and 20 mm long" is one thing about the vents: the "and" between the two sizes goes, so the sentence is not split there. */
export const joinSizes = (t) => t.replace(new RegExp(`(\\b${NOUN}\\s+(?:to\\s+|at\\s+)?${SIZE})\\s*(?:,|and|by|x)\\s*(?=${SIZE})`), '$1 ');

/**
 * Sizes right after or right before the words `noun` of a first design's vents (already cut from `t` at `i`), small enough to be a slot's and not the case's:
 * { rest: t without them, words } or null.
 */
export function sizesRound(t, i, noun) {
  const run = `(?:${SIZE}\\s*(?:,|and|by|x)?\\s*)+`, small = (s) => { const all = [...s.matchAll(new RegExp(SIZE, 'g'))]; return all.length && !all.some((x) => TO_MM(x[1], x[2]) > (x[3] === 'wide' ? 8 : 30)) ? all.map((x) => x[0].trim()) : null; };
  const a = new RegExp(`^\\s*${run}`).exec(t.slice(i)), b = /^\s*(?:and|with|add|put|give|cut)\b/.test(noun) ? null : new RegExp(`${run}$`).exec(t.slice(0, i));
  const wa = a && small(a[0]), wb = b && small(b[0]); if (!wa && !wb) return null;
  return { rest: `${wb ? t.slice(0, b.index) : t.slice(0, i)} ${t.slice(i + (wa ? a[0].length : 0))}`, words: [...(wb || []), ...(wa || [])] };
}

/** Sizes said of the vents, after the word or right before it: { wide, long, words: [as said] } in mm. "2 mm vents" is a width. */
export function ventSizes(t) {
  const out = { words: [] }, noun = new RegExp(`\\b${NOUN}`).exec(t);
  for (const m of t.matchAll(new RegExp(SIZE, 'g'))) {
    if (!noun || (m.index < noun.index && !new RegExp(`^(?:\\s*(?:,|and|x)?\\s*${SIZE})*\\s*${NOUN}`).test(t.slice(m.index + m[0].length)))) continue; out[m[3]] = TO_MM(m[1], m[2]); out[`${m[3]}Bound`] = limitBefore(t, m.index); out.words.push(m[0].trim()); }
  if (out.wide == null) { const m = new RegExp(`${N}\\s*${LEN}\\s+${NOUN}`).exec(t); if (m) { out.wide = TO_MM(m[1], m[2]); out.words.push(`${m[1]} ${m[2]}`); out.wideBound = limitBefore(t, m.index); } }
  return out;
}

/**
 * ventEdit(t, project, { rows: [{ key: 'top' | 'low', f }], focus }) -> null (no count and no length: not read here) | { why } (nothing can be done, and why) |
 * { ops, said: [..], notes: [..], rest }: rest is what was not read. `t` is the piece of the sentence about the vents; focus(text, focus, project) is the planner that knows how many slots fit a row.
 */
export function ventEdit(t, P, { rows, focus }) {
  const count = ventCount(t), size = ventSizes(t);
  if (!rows.length || (count == null && size.long == null) || /\b(?:fewer|less|remove|delete|without|no|double|twice|move|shift|turn|rotate|swap|by|clos\w*|shut|block\w*|cover\w*|open)\b/.test(t)) return null;
  const more = new RegExp(`\\b(?:add|plus|${NEW.slice(3, -1)})\\b`).test(t) && count != null;
  const side = /\b(?:on|in|through|at|to|into) (?:the |its )?(top|bottom|sides?|front|back|rear|left|right|lid|base|cap)\b/.exec(t), over = /\b(?:over|above|near|next to|beside|around|by|under)\s+(?:the\s+)?([\w-]+)/.exec(t);
  const again = count != null ? `add ${count} vents` : 'add vents';
  if (over) return { why: `For vents over one part, tap the part. Then say "add vents over it". The rows that are there were not changed.` };
  if (side && !/^(?:top|bottom|base|lid)$/.test(side[1])) return { why: `Vents go on another side where you point: tap it, then say "${again} here". The rows that are there were not changed.` };
  const key = side && (/^(?:top|lid)$/.test(side[1]) ? 'top' : 'low'), on = key ? rows.filter((x) => x.key === key) : rows;
  if (!on.length) return { why: `There is no row of vents on the ${side[1]}. Tap it, then say "${again} here".` };
  const ops = [], said = [], notes = [], full = [];
  if (count != null) {
    if (count < 1) return null;
    for (const { f } of on) {
      const n0 = Math.max(1, Math.round(fieldValue(P, f.patN, 1))), lim = (countIn(t) || {}).bound, want = more ? n0 + count : limited(lim, n0, count), d = want - n0; if (!d) { notes.push(`"${f.name}" has ${n0} slots${lim && n0 !== count ? `, ${lim === 'most' ? 'within' : 'at least'} the ${count} asked` : ' already'}.`); continue; }
      const r = focus(`add ${Math.abs(d)} ${d > 0 ? 'more' : 'fewer'} vents`, { kind: 'body', name: f.body }, P), op = r && (r.ops || []).find((o) => o.id === f.id), n1 = op ? +op.set.patN : n0;
      if (op) { ops.push(op); said.push(`"${f.name}": ${n0} → ${n1} slots`); }
      if (n1 !== want) full.push({ name: f.name, n0, n1 });
    }
    if (full.length) notes.push(`${new Set(full.map((x) => x.n1)).size === 1 && full.length > 1 ? `${list(full.map((x) => `"${x.name}"`))} hold ${full[0].n1} at most here` : list(full.map((x) => `"${x.name}" holds ${x.n1} at most here`))}${more ? `, so ${full[0].n1 - full[0].n0 || 'none'} of the ${count} ${full[0].n1 - full[0].n0 === 1 ? 'was' : 'were'} added` : ''}.`);
  }
  if (more && size.words.length) notes.push(`The slots of a row share one size, so ${list(size.words.map((w) => `"${w}"`))} ${size.words.length > 1 ? 'were' : 'was'} not used. To size every slot, say "make the vents ${size.words[0].replace(/\s*(?:wide|long)$/, '')} ${/long$/.test(size.words[0]) ? 'long' : 'wide'}".`);
  else if (size.wide != null || size.long != null) {
    const most = r2(Math.min(...on.map(({ f }) => Math.abs(fieldValue(P, f.patD[0], 4.6)))) - 0.8), cs = caseSize(P), room = cs ? Math.floor(cs.width - 6) : 60, set = {};
    const wide0 = Math.max(...on.map(({ f }) => +fieldValue(P, f.width, 2.4))), long0 = Math.max(...on.map(({ f }) => +fieldValue(P, f.length, 16))), stays = (k, now, to, b) => b && limited(b, now, to) === now && !!notes.push(`The vents are ${S(now)} mm ${k}, ${b === 'most' ? 'within' : 'at least'} the ${S(to)} mm asked, so that stays.`);
    if (size.wide != null && !stays('wide', wide0, size.wide, size.wideBound)) { if (size.wide >= 0.4 && size.wide <= most) set.width = S(size.wide); else notes.push(`Vents can be 0.4 to ${S(most)} mm wide at this spacing. Their width stays.`); }
    const w = Math.max(...on.map(({ f }) => +(set.width ?? fieldValue(P, f.width, 2.4)))), least = Math.max(3, r2(w + 0.5));
    if (size.long != null && !stays('long', long0, size.long, size.longBound)) { if (size.long >= least && size.long <= room) set.length = S(size.long); else notes.push(`Vents can be ${S(least)} to ${room} mm long on this case. Their length stays.`); }
    if (Object.keys(set).length) { for (const { f } of on) ops.push({ op: 'update_feature', id: f.id, set: { ...set } }); said.push(`vents ${[set.width && `${set.width} mm wide`, set.length && `${set.length} mm long`].filter(Boolean).join(' and ')}`); }
  }
  // what is left of the piece once the count, the sizes, the side and the words for doing it are out: "in 2 rows" is said back as not used
  let rest = t; for (const w of [(countIn(t) || {}).said, ...size.words, side && side[0]]) if (w) rest = rest.replace(w, ' ');
  rest = rest.replace(/\b(?:on |in |at )?(?:both|each|every)(?: (?:sides?|rows?))?\b|\btop and bottom\b/g, ' ').replace(new RegExp(`\\b(?:add|plus|set|make|give|put|cut|only|just|keep|want|need|have|reduce|increase|change|to|it|the|a|an|of|and|with|please|row|wide|long|at|most|least|${NEW.slice(3, -1)}|vents?|vent|slots?|ventilation|air holes?)\\b`, 'g'), ' ');
  return ops.length ? { ops, said, notes, rest } : { why: notes.join(' ') || 'The vents are that way already.' };
}
