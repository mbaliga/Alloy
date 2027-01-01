// Tiny safe expression evaluator for parametric fields. No eval / Function.
// Supports + - * / % ^, parentheses, named parameters, constants and functions.
// Trig works in DEGREES (CAD convention).

import { fieldNumbers } from './numbers.js';

export class ExprError extends Error {}

const D2R = Math.PI / 180;
const FN = {
  sin: (x) => Math.sin(x * D2R), cos: (x) => Math.cos(x * D2R), tan: (x) => Math.tan(x * D2R),
  asin: (x) => Math.asin(x) / D2R, acos: (x) => Math.acos(x) / D2R, atan: (x) => Math.atan(x) / D2R,
  atan2: (y, x) => Math.atan2(y, x) / D2R,
  sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, round: Math.round,
  floor: Math.floor, ceil: Math.ceil, pow: Math.pow, hypot: Math.hypot,
};
const CONST = { pi: Math.PI, tau: Math.PI * 2 };

/** Names an expression reads as something of its own, so a parameter cannot have them. */
export const isReserved = (n) => Object.hasOwn(CONST, n) || Object.hasOwn(FN, n);
/** Why a parameter cannot be called this, or ''. */
export function paramNameTrouble(n) {
  if (isReserved(n)) return `"${n}" is a number the app already knows (${n === 'pi' ? '3.1416' : n === 'tau' ? '6.2832' : 'a function'}): give the parameter another name`;
  return /^[A-Za-z_]\w*$/.test(n || '') ? '' : `bad parameter name "${n || ''}": letters, digits and _, starting with a letter`;
}

const astCache = new Map();

function tokenize(src) {
  const t = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([A-Za-z_][A-Za-z_0-9]*)|(.))/gy;
  let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1] !== undefined) t.push({ t: 'n', v: parseFloat(m[1]) });
    else if (m[2] !== undefined) t.push({ t: 'i', v: m[2] });
    else t.push({ t: 'o', v: m[3] });
  }
  return t;
}

function parse(src) {
  if (astCache.has(src)) return astCache.get(src);
  const toks = tokenize(src.trimEnd()); // a space after the last number is no operator
  let p = 0;
  const peek = () => toks[p];
  const eat = (v) => {
    const k = toks[p];
    if (!k || k.t !== 'o' || (v && k.v !== v)) throw new ExprError(v === ')' ? `A bracket is not closed in "${src}"` : `Something is missing in "${src}"`);
    p++;
    return k;
  };
  const isOp = (v) => toks[p] && toks[p].t === 'o' && toks[p].v === v;
  function expr() {
    let l = term();
    while (isOp('+') || isOp('-')) { const o = toks[p++].v; l = { o, l, r: term() }; }
    return l;
  }
  function term() {
    let l = unary();
    while (isOp('*') || isOp('/') || isOp('%')) { const o = toks[p++].v; l = { o, l, r: unary() }; }
    return l;
  }
  function unary() {
    if (isOp('-')) { p++; return { o: 'neg', l: unary() }; }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power() {
    const b = atom();
    if (isOp('^')) { p++; return { o: '^', l: b, r: unary() }; }
    return b;
  }
  function atom() {
    const k = peek();
    if (!k) throw new ExprError(`"${src.trim()}" stops halfway: a number is missing at the end`);
    if (k.t === 'n') { p++; return { n: k.v }; }
    if (k.t === 'i') {
      p++;
      if (isOp('(')) {
        p++;
        const args = [];
        if (!isOp(')')) { args.push(expr()); while (isOp(',')) { p++; args.push(expr()); } }
        eat(')');
        return { f: k.v, args };
      }
      return { id: k.v };
    }
    if (isOp('(')) { p++; const e = expr(); eat(')'); return e; }
    throw new ExprError(`"${k.v}" does not belong there in "${src}"`);
  }
  if (!toks.length) throw new ExprError('This needs a number');
  const ast = expr();
  if (p < toks.length) { // a comma for a point: say what to write
    const n = toks[p].v === ',' ? fieldNumbers(src) : null; if (n && (n.ask || n.text !== src.trim())) throw new ExprError(n.ask || `"${src}": write a part of a number with a point, ${n.text}`);
    throw new ExprError(`"${toks[p].v}" does not belong there in "${src}"`);
  }
  astCache.set(src, ast);
  return ast;
}

function run(n, get) {
  if (n.n !== undefined) return n.n;
  if (n.id !== undefined) {
    if (n.id in CONST) return CONST[n.id];
    return get(n.id);
  }
  if (n.f !== undefined) {
    const f = FN[n.f];
    if (!f) throw new ExprError(`There is no function called "${n.f}"`);
    return f(...n.args.map((a) => run(a, get)));
  }
  if (n.o === 'neg') return -run(n.l, get);
  const a = run(n.l, get), b = run(n.r, get);
  switch (n.o) {
    case '+': return a + b; case '-': return a - b; case '*': return a * b;
    case '/': return a / b; case '%': return a % b; case '^': return Math.pow(a, b);
  }
  throw new ExprError('This cannot be worked out');
}

/** `: did you mean "wall"?` for a name one letter away from one that is there. */
function nearest(name, names) {
  const near = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, x = a.length - 1, y = b.length - 1; while (i < a.length && a[i] === b[i]) i++; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; } return x - i < 1 && y - i < 1 || x - i === 1 && y - i === 1 && a[i] === b[y] && a[x] === b[i]; };
  const low = name.toLowerCase(), hit = [...names].find((n) => near(low, n.toLowerCase())); return hit ? `: did you mean "${hit}"?` : '';
}
/** Build an evaluation scope from [{name, expr}] parameters (later params may use earlier ones, any order works). */
export function makeScope(params) {
  const defs = new Map();
  for (const p of params || []) defs.set(p.name, p.expr);
  const memo = new Map();
  const stack = new Set();
  const get = (name) => {
    if (memo.has(name)) return memo.get(name);
    if (!defs.has(name)) throw new ExprError(`There is no parameter called "${name}"${nearest(name, defs.keys())}`);
    if (stack.has(name)) throw new ExprError(`"${name}" is worked out from itself`);
    stack.add(name);
    try {
      const v = run(parse(String(defs.get(name))), get);
      if (!Number.isFinite(v)) throw new ExprError(`"${name}" does not come to a number`);
      memo.set(name, v);
      return v;
    } finally { stack.delete(name); }
  };
  const ev = (e) => {
    if (typeof e === 'number') return e;
    const v = run(parse(String(e)), get);
    if (!Number.isFinite(v)) throw new ExprError(`"${e}" does not come to a number`);
    return v;
  };
  const values = () => {
    const out = {};
    for (const n of defs.keys()) { try { out[n] = get(n); } catch (e) { out[n] = NaN; } }
    return out;
  };
  return { ev, get, values, has: (n) => defs.has(n) };
}

/** Throws ExprError if the expression cannot be parsed (does not resolve names). */
export function checkSyntax(e) { if (typeof e !== 'number') parse(String(e)); }

/** The number a feature field stands for in this project: its expression with the project's parameters. `dflt` when it is blank or cannot be read. Never parseFloat a field: "wall" is a wall too. */
export function fieldValue(project, e, dflt = NaN) {
  if (e === undefined || e === null || e === '') return dflt;
  try { const v = makeScope((project && project.params) || []).ev(e); return Number.isFinite(v) ? v : dflt; } catch (_) { return dflt; }
}
/** True when a field is an expression (a parameter or a sum), not a plain number: something a person linked, so it is kept as it is unless they ask for a new value. */
export const isLinked = (e) => typeof e === 'string' && /[A-Za-z_]/.test(e.replace(/\d+(?:\.\d+)?e[+-]?\d+/gi, ''));
