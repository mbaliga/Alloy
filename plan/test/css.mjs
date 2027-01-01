// The page's own rules, worked out without a browser: which of them hold for a part of the page at a size, and what their lengths come to.
// It knows what index.src.html uses: media queries on size and pointer, classes on body, :has() on what is shown, var(), calc(), min, max, clamp.
import fs from 'node:fs';
import { withTokens } from '../../packages/core/src/tokens.js';
export const html = withTokens(fs.readFileSync(new URL('../index.src.html', import.meta.url), 'utf8')), css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace('/*@leaflet*/', '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Splits at a mark that is not inside brackets or quotes. */
function split(s, mark) { const out = []; let d = 0, q = '', cur = ''; for (const c of s) { if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')') d--; if (c === mark && !d && !q) { out.push(cur); cur = ''; } else cur += c; } return [...out, cur].map((v) => v.trim()).filter(Boolean); }
/** [{ media: [..], sel: [..], set: { prop: value } }] in the order they are written. */
function rulesOf(text, media = []) {
  const out = []; let i = 0; while (i < text.length) { let j = i, q = ''; while (j < text.length && (q || (text[j] !== '{' && text[j] !== ';'))) { if (q) { if (text[j] === q) q = ''; } else if (/["']/.test(text[j])) q = text[j]; j++; } if (text[j] !== '{') { i = j + 1; if (j >= text.length) break; continue; }
    const head = text.slice(i, j).trim(); let d = 1, k = j + 1; q = ''; for (; d; k++) { const c = text[k]; if (q) { if (c === q) q = ''; } else if (/["']/.test(c)) q = c; else if (c === '{') d++; else if (c === '}') d--; } const body = text.slice(j + 1, k - 1); i = k;
    if (head.startsWith('@media')) out.push(...rulesOf(body, [...media, head.slice(6).trim()])); else if (!head.startsWith('@')) out.push({ media, sel: split(head, ','), set: Object.fromEntries(split(body, ';').map((d2) => { const n = d2.indexOf(':'); return [d2.slice(0, n).trim(), d2.slice(n + 1).replace('!important', '').trim()]; })) }); }
  return out;
}
export const RULES = rulesOf(css);

/** A screen: { w, h, touch, sat, sab, sal, sar, sheet, history (its panel is open), set: lengths the page sets itself, shown: Set of ids that are on the page }. */
function query(m, s) { return split(m, ',').some((one) => one.split(/\s+and\s+/).every((t) => { const [, k, v] = /\(([\w-]+)\s*:\s*([^)]+)\)/.exec(t); const n = parseFloat(v); return { 'max-width': s.w <= n, 'min-width': s.w >= n, 'max-height': s.h <= n, 'min-height': s.h >= n, pointer: (v.trim() === 'coarse') === !!s.touch, 'prefers-reduced-motion': false }[k] ?? false; })); }
const weigh = (full, c = full.replace(/:is\(([^(),]+),[^()]*\)/g, '$1')) => [(c.match(/#[\w-]+/g) || []).length, (c.match(/\.[\w-]+|\[[^\]]*\]|:(?!has|is|not|root)[\w-]+/g) || []).length];
/** Does one selector name the part with this id as things stand? Only what ends in the id itself counts. */
function names(sel, id, s) {
  const tail = split(sel.replace(/\s*([>+~])\s*/g, ' '), ' ').at(-1) || '', own = tail.startsWith(':is(') ? split(tail.slice(4, -1), ',') : [tail]; if (!own.some((t) => t === '#' + id || (id === 'header' && t === 'header') || (id === 'root' && t === ':root'))) return false;
  const lead = sel.slice(0, sel.length - tail.length); const on = [...lead.matchAll(/body\.([\w-]+)/g)].map(([, c]) => (c === 'sheeton' ? !!s.sheet : c === 'ah-on' ? !!s.history : false)); if (on.length && !(/^:is\(body/.test(lead) ? on.some(Boolean) : on.every(Boolean))) return false;
  for (const m of lead.matchAll(/:has\(((?:[^()]|\([^()]*\))*)\)/g)) if (!split(m[1], ',').some((q) => { const [, k] = /[#.]([\w-]+)/.exec(q) || [], up = s.shown.has(k); return /\[hidden\]/.test(q) && !/:not/.test(q) ? !up : up; })) return false; return true;
}
/** The value of one property of a part, by weight and then by order; undefined when nothing sets it. */
export function prop(id, name, s) { let best = null; RULES.forEach((r, i) => { if (!(name in r.set) || !r.media.every((m) => query(m, s))) return; for (const sel of r.sel) if (names(sel, id, s)) { const w = [...weigh(sel), i]; if (!best || w.some((v, k) => v !== best.w[k] && w.slice(0, k).every((q, n) => q === best.w[n]) && v > best.w[k])) best = { w, v: r.set[name] }; } }); return best?.v; }
/** A length in pixels. */
export function px(v, s) {
  if (v == null) return null; let t = String(v); const safe = { '--sat': s.sat, '--sab': s.sab, '--sal': s.sal, '--sar': s.sar }; for (let n = 0; n < 20 && t.includes('var('); n++) t = t.replace(/var\((--[\w-]+)\)/g, (_, k) => (k in (s.set || {}) ? `${s.set[k]}px` : k in safe ? `${safe[k] || 0}px` : `(${prop('root', k, s)})`));
  const js = t.replace(/(-?[\d.]+)(dvh|vh|vw|px)/g, (_, n, u) => String(u === 'px' ? +n : (+n * (u === 'vw' ? s.w : s.h)) / 100)).replace(/calc\(/g, '(').replace(/\bclamp\(/g, 'K(').replace(/\b(min|max)\(/g, 'Math.$1('); if (!/^[\d\s.+\-*/(),KMathminx]+$/.test(js)) return null;
  return Function('K', `return ${js}`)((lo, x, hi) => Math.max(lo, Math.min(x, hi)));
}
