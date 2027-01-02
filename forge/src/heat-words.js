// Whose the watts of a sentence are, settled on the whole sentence before its clauses are read one by one: "the board uses 5 W, 3 W of that in T1" is 3 W in T1 and the other 2 W on the board, "K1, K2 and K3 use 0.5 W
// each" is three parts, and "T1 gets hot, 3 W" is T1. The reply says the sum (heatSum). Pure functions.
import { findPartIn } from './part-words.js';
import { heatOf } from './direct-words.js';
import { plainPartName } from '../../packages/core/src/labels.js';

const W = '(\\d+(?:\\.\\d+)?|\\.\\d+)\\s*(mw|milliwatts?|w|watts?)\\b', DRAWS = '(?:draws?|uses?|consumes?|dissipates?|burns?|gives? off|puts? out|makes?|takes?|runs? at|is|are|at)', ID = '[a-z]{1,4}\\d{1,3}[a-z]?';
const S = (v) => String(Math.round(v * 1e4) / 1e4), watts = (m) => +m[1] * (/^m/.test(m[2]) ? 0.001 : 1), listed = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
const OF_IT = /\b(?:out )?of (?:it|that|which|this|them|those|these|the total|the \d[\d.]* ?w(?:atts?)?)\b|\b(?:including|included|thereof)\b/, IN_ALL = /\b(?:in total|in all|all in all|altogether|all together|overall|(?:a |the )?total(?: (?:power|heat|load|draw|consumption))?(?: (?:of|is))?)\b/;
/** shareWatts(text, project) -> { text } with each part's watts said of that part, or { ask } why it cannot be. */
export function shareWatts(text, P) {
  const same = { text }; if (!P || !new RegExp(W, 'i').test(text) || /["“”]|^\s*(?:what|how|why|which|who|where|when|is|are|does|did|will|can|would)\b/i.test(text)) return same;
  let t = text.toLowerCase(), ask = ''; const id = (w) => findPartIn(P, w).i != null, ids = (x) => [...new Set((x.match(new RegExp(`\\b${ID}\\b`, 'g')) || []).filter(id))], each = (l, n, u) => l.map((x) => `${x} draws ${n} ${u}`).join(' and ');
  // several parts and one power
  t = t.replace(new RegExp(`\\b((?:the )?${ID}(?:(?:\\s*(?:,|&)\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${ID})+)\\b\\s*(,?\\s*each\\b)?\\s*:?\\s*(?:${DRAWS}\\s+)?(?:about |around )?${W}(\\s*,?\\s*(?:each|apiece|per \\w+)\\b)?`, 'g'), (m, list, e1, n, u, e2) => { const l = ids(list); if (l.length < 2) return m; if (e1 || e2) return each(l, n, u); const up = l.map((x) => x.toUpperCase()); ask = ask || `Is ${n} W for each of them, or for all together? Say "${listed(up)} use ${n} W each", or the watts of each part.`; return m; });
  const kind = (m, name, n, u) => { const f = findPartIn(P, name), g = f.none ? findPartIn(P, name.replace(/s$/, '')) : f, l = g.many || (g.name ? [g.name] : null); return l ? each(l.map((x) => x.toLowerCase()), n, u) : m; };
  t = t.replace(new RegExp(`\\b(?:each|every) (?:of the )?([a-z][\\w-]*?)\\s+${DRAWS}\\s+(?:about |around )?${W}`, 'g'), (m, k, n, u) => kind(m, k, n, u)).replace(new RegExp(`\\b(?:the |all )*([a-z][\\w-]*s)\\s+${DRAWS}\\s+(?:about |around )?${W}\\s*,?\\s*(?:each|apiece)\\b`, 'g'), (m, k, n, u) => kind(m, k, n, u)).replace(new RegExp(`${W}\\s+(?:per|(?:in|for|on) (?:each|every)(?: of the)?)\\s+([a-z][\\w-]*)`, 'g'), (m, n, u, k) => kind(m, k, n, u));
  if (ask) return { ask };
  t = t.replace(/\b(?:and )?the (?:rest|remainder|others?|remaining parts?)(?: of (?:the (?:board|pcb|circuit)|it))?(?=\s)/g, (m, at, all) => (new RegExp(`^(?:\\s+${DRAWS})?\\s+(?:about )?${W}`).test(all.slice(at + m.length)) ? `${/^and/.test(m) ? 'and ' : ''}the board` : m));
  const found = (x) => [...x.matchAll(new RegExp(W, 'g'))], list = found(t), from = (x, i) => Math.max(...[...x.slice(0, i).matchAll(/[,;]|\.(?=\s)|\band\b/g)].map((q) => q.index + q[0].length), 0), to = (x, i) => { const m = /[,;]|\.(?=\s)|\band\b/.exec(x.slice(i)); return m ? i + m.index : x.length; };
  if (list.length > 1 && (OF_IT.test(t) || IN_ALL.test(t))) { // a share of a whole: what is in the parts comes off the board's
    const clean = t.replace(new RegExp(OF_IT.source, 'g'), ' ').replace(new RegExp(IN_ALL.source, 'g'), ' '), all = found(clean).map((m) => ({ w: watts(m), m, ...heatOf(clean, m, P) })), whole = all.find((x) => !x.who && !x.odd), shares = all.filter((x) => x !== whole);
    if (whole && shares.length && shares.every((x) => x.who && findPartIn(P, x.who).i != null)) {
      const rest = Math.round((whole.w - shares.reduce((a, x) => a + x.w, 0)) * 1e4) / 1e4; if (rest < 0) return { ask: `${listed(shares.map((x) => plainPartName(findPartIn(P, x.who).name)))} would draw ${S(whole.w - rest)} W, which is more than the ${S(whole.w)} W in all.` };
      const a = from(clean, all[0].m.index), b = to(clean, all.at(-1).m.index + all.at(-1).m[0].length); return { text: `${clean.slice(0, a)} the board draws ${S(rest)} w and ${shares.map((x) => `${x.who} draws ${S(x.w)} w`).join(' and ')} ${clean.slice(b)}`.replace(/\s+/g, ' ').trim() };
    }
  }
  if (list.length === 1) { // one part, one power, and no word that puts it on the board
    const m = list[0], own = ids(t); if (own.length === 1 && !/\b(?:board|pcb|circuit|device|everything|whole|total)\b/.test(t)) { const o = heatOf(t, m, P), i = t.search(new RegExp(`\\b${own[0]}\\b`)); if (!o.odd && (!o.who || findPartIn(P, o.who).none)) { const a = from(t, Math.min(i, m.index)), b = to(t, Math.max(i + own[0].length, m.index + m[0].length)); return { text: `${t.slice(0, a)} ${own[0]} draws ${m[0]} ${t.slice(b)}`.replace(/\s+/g, ' ').trim() }; } }
  }
  return t === text.toLowerCase() ? same : { text: t };
}
/** "5 W in all: 3 W in T1, 2 W on the board", when the heat of a design is in more than one place; else ''. */
export function heatSum(P) {
  const on = (((P.analysis || {}).conditions || {}).heat || []).filter((h) => h.power_W > 0), board = ((P.pcb || {}).components || []).filter((c) => c.role === 'board').map((c) => c.name); if (on.length < 2) return '';
  return `That is ${S(on.reduce((a, h) => a + h.power_W, 0))} W in all: ${on.map((h) => `${S(h.power_W)} W ${h.target.pcb ? (board.includes(h.target.pcb) || /^(?:board|pcb)$/i.test(h.target.pcb) ? 'on the board' : `in ${plainPartName(h.target.pcb)}`) : `in ${h.target.body}`}`).join(', ')}.`;
}
