// Sizes as people type them, also as formulas with the building's parameters. In a formula a bare number means the document's unit, like it does
// alone: bay - 0.5 is half a metre less. The document keeps formulas in millimetres, so one gives the same size whatever the unit is changed to,
// and one from an older file gives what it always gave. Which bare numbers are lengths follows from the sum: bay * 2 is twice, bay - 2 is 2 m less.
import { OpError, plainExpr, scopeOf } from './doc.js';
import { ExprError } from '../../packages/core/src/expr.js';
import { parseLen, UNIT, splitPair } from './snap.js';

export const PER = { m: 1000, mm: 1, ft: 304.8 };
const SMALL = 10; // no size in a building is under 10 mm: a parameter below that is a count or a ratio
const NUM = /(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)(?:\s*((?:mm|cm|m|ft|in)(?![A-Za-z_0-9])|'|"))?/y, WORDS = /[A-Za-z_]\w*/y, FT = ['ft', "'"], FLAT = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan'], CONST = ['pi', 'tau'], WHOLE = ['floor', 'ceil', 'round'];
const bad = (s) => { throw new OpError(`"${s}" is not a size or a formula`); };

/** The formula as a tree. Numbers keep where they stand in the text: { n, u (mm for one of its unit, or 0), from, to }. */
function tree(s) {
  let i = 0; const ws = () => { while (/\s/.test(s[i] || '')) i++; }, is = (c) => { ws(); return s[i] === c; }, hit = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i += m[0].length; return m; };
  const sum = () => { let l = term(); while (is('+') || is('-')) { const o = s[i++]; l = { o, l, r: term() }; } return l; }, term = () => { let l = sign(); while (is('*') || is('/') || is('%')) { const o = s[i++]; l = { o, l, r: sign() }; } return l; };
  const sign = () => { if (is('-')) { i++; return { o: 'neg', l: sign() }; } if (is('+')) { i++; return sign(); } const l = atom(); if (is('^')) { i++; return { o: '^', l, r: sign() }; } return l; };
  const atom = () => {
    ws(); const from = i; let m = hit(NUM);
    if (m) { let n = Number(m[1]), u = m[2] ? UNIT[m[2]] : 0; if (FT.includes(m[2])) { const back = i; ws(); const k = hit(NUM); if (k && (!k[2] || k[2] === 'in' || k[2] === '"')) { n = n * UNIT.ft + Number(k[1]) * UNIT.in; u = 1; } else i = back; } return { n, u, from, to: i }; }
    if ((m = hit(WORDS))) { if (!is('(')) return { id: m[0] }; i++; const args = []; if (!is(')')) { args.push(sum()); while (is(',')) { i++; args.push(sum()); } } if (!is(')')) bad(s); i++; return { f: m[0], args }; }
    if (is('(')) { i++; const e = sum(); if (!is(')')) bad(s); i++; return e; } return bad(s);
  };
  const t = sum(); ws(); if (i < s.length) bad(s); return t;
}
const each = (t, f) => { f(t); for (const k of [t.l, t.r, ...(t.args || [])]) if (k) each(k, f); };
/** Works out what every bare number is: d = 1 a length, 2 an area, 0 a plain number. value(name) gives a parameter in mm. */
function measure(t, value) {
  const dim = (n) => { // null = could be anything: only bare numbers in it
    if (n.n != null) return n.u ? 1 : null; if (n.id) return CONST.includes(n.id) || Math.abs(value(n.id)) < SMALL ? 0 : 1; if (n.f) return FLAT.includes(n.f) || n.f === 'atan2' ? 0 : ((d) => (d != null && n.f === 'sqrt' ? d / 2 : d))(n.args.map(dim).find((d) => d != null) ?? null);
    const a = dim(n.l), b = n.r ? dim(n.r) : null; switch (n.o) { case 'neg': return a; case '*': return a == null && b == null ? null : (a || 0) + (b || 0); case '/': return a == null ? null : a - (b || 0); case '^': return a == null ? null : a * (n.r.n ?? 1); default: return a ?? b; }
  };
  const parts = (n) => WHOLE.includes(n.f) && n.args.length === 1 && n.args[0].o === '/' && dim(n.args[0].l) === 1 && dim(n.args[0].r) == null, ok = (d) => (d === 1 || d === 2 ? d : 0); // floor(bay / 0.6): how many go in
  const set = (n, want) => {
    if (n.n != null) { if (!n.u) n.d = ok(want); return; } if (n.id) return; if (n.f) { const w = FLAT.includes(n.f) ? 0 : n.f === 'atan2' ? 1 : n.f === 'sqrt' ? want * 2 : want; if (n.f === 'pow' && n.args.length === 2) { set({ o: '^', l: n.args[0], r: n.args[1] }, want); return; } n.args.forEach((a) => set(a, w)); return; }
    if (n.o === 'neg') return set(n.l, want); const a = dim(n.l), b = dim(n.r);
    if (n.o === '*') { for (const [x, y] of [[n.l, n.r], [n.r, n.l]]) if (parts(x) && dim(y) == null) { set(x.args[0].l, 1); set(x.args[0].r, 1); return set(y, want); } set(n.l, a ?? want - (b || 0)); return set(n.r, b ?? (a == null ? 0 : want - a)); }
    if (n.o === '/') { set(n.l, a ?? want + (b || 0)); return set(n.r, b ?? (a == null ? 0 : a - want)); } if (n.o === '^') { set(n.l, a ?? want / (n.r.n || 1)); return set(n.r, 0); } set(n.l, want); set(n.r, want);
  };
  set(t, 1); return t;
}
const plain = (v) => { const s = String(Number(v.toPrecision(12))); return s.includes('e') ? v.toFixed(12).replace(/\.?0+$/, '') : s; };
/** The text again with its numbers turned from one unit into another: to mm (k = mm in a unit), or back. */
function turned(s, t, k, back) { const N = []; each(t, (n) => { if (n.n != null) N.push(n); }); let out = s; for (const n of N.sort((a, b) => b.from - a.from)) { if (!n.u && !n.d) continue; const v = n.u ? n.n * n.u : back ? Math.round(n.n / k ** n.d * 1e6) / 1e6 : n.n * k ** n.d; out = out.slice(0, n.from) + plain(v) + out.slice(n.to); } return out; }
const words = (t) => { let any = false; each(t, (n) => { if (n.id && !CONST.includes(n.id)) any = true; }); return any; };
const tidy = (s) => { s = String(s).trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/×/g, '*'); return /[A-Za-z_]\w*\s*\(/.test(s) ? s : s.replace(/(\d),(\d)/g, '$1.$2'); };

/** A size box's text: { v: what the document keeps (mm, or a formula in mm), mm: its size now }. Throws an OpError in plain words. */
export function readSize(text, d) {
  const n = parseLen(text, d.units); if (Number.isFinite(n)) return { v: n, mm: n };
  const s = tidy(text), t = tree(s), sc = scopeOf(d); try { const v = turned(s, measure(t, sc.get), PER[d.units] || 1), mm = sc.ev(v); return { v: words(t) ? v : mm, mm }; } catch (e) { if (e instanceof ExprError) throw new OpError(plainExpr(e).replace(/^"[^"]*" does not/, `"${s}" does not`)); throw e; }
}
/** How a size box shows what the document keeps: a formula in the document's unit. */
export function showSize(v, d) { if (typeof v !== 'string') return v; try { return turned(v, measure(tree(v), scopeOf(d).get), PER[d.units] || 1, true); } catch (_) { return v; } }
/** What a parameter is set to. Its bare numbers are mm, or a count or a ratio; one with a unit is turned into mm. */
export function readParam(text) { const s = tidy(text); return turned(s, tree(s), 1); }
/** Two sizes in mm, for a rectangle: 4 x 3, or bay x 3. Null when it is not two sizes. */
export function readPair(text, d) { const p = splitPair(text); if (p.length !== 2) return null; try { const v = p.map((x) => readSize(x, d).mm); return v.every((x) => x > 0) ? v : null; } catch (_) { return null; } }
