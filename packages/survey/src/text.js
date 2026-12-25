// Bytes to text, whatever the program that wrote them used, and a small reader for XML.
import { FileError } from './err.js';

/** UTF-8, UTF-16 with its mark, or the Windows page most Indian office files fall back to. */
export function decode(b, page = 'windows-1252') {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { try { return new TextDecoder(page).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } }
}
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Only XML's own five names and numbers are read. A name the file defines for itself stays as text, so it can never swell or fetch. */
export const unescape = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (m, k) => { if (k[0] !== '#') return NAMED[k.toLowerCase()] ?? m; const c = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : Number(k.slice(1)); return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c < 0xe000) ? String.fromCodePoint(c) : ''; }) : s);
/** Walks XML and calls on.open(name, attrs), on.text(text), on.close(name), names without their prefix. Fast enough for a large sheet, and nothing nests on the stack. */
export function walkXml(s, on) {
  let i = 0, deep = 0; const n = s.length, bad = () => { throw new FileError('This file is damaged: its text breaks off or does not nest.'); };
  while (i < n) {
    const a = s.indexOf('<', i); if (a < 0) break; if (a > i) on.text?.(s.slice(i, a), false);
    if (s.startsWith('<!--', a)) { const e = s.indexOf('-->', a + 4); if (e < 0) bad(); i = e + 3; continue; }
    if (s.startsWith('<![CDATA[', a)) { const e = s.indexOf(']]>', a + 9); if (e < 0) bad(); on.text?.(s.slice(a + 9, e), true); i = e + 3; continue; }
    if (s[a + 1] === '?') { const e = s.indexOf('?>', a); if (e < 0) bad(); i = e + 2; continue; }
    if (s[a + 1] === '!') { let k = a + 2, sq = 0; for (; k < n; k++) { if (s[k] === '[') sq++; else if (s[k] === ']') sq--; else if (s[k] === '>' && sq <= 0) break; } if (k >= n) bad(); i = k + 1; continue; }
    let e = a + 1, q = ''; for (; e < n; e++) { const c = s[e]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; } if (e >= n) bad(); i = e + 1;
    if (s[a + 1] === '/') { if (--deep < 0) bad(); on.close?.(bare(s.slice(a + 2, e).trim())); continue; }
    const end = s[e - 1] === '/', body = s.slice(a + 1, end ? e - 1 : e), m = /^[^\s/]+/.exec(body); if (!m) bad(); const at = {}; if (body.length > m[0].length) for (const p of body.slice(m[0].length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) at[bare(p[1])] = unescape(p[3] ?? p[4]);
    const name = bare(m[0]); on.open?.(name, at); if (end) on.close?.(name); else if (++deep > 200) bad();
  }
  if (deep > 0) bad();
}
const bare = (n) => { const k = n.indexOf(':'); return k < 0 ? n : n.slice(k + 1); };
/** XML as a tree: { n: name, a: attributes, c: children, t: text }. For files of ordinary size. */
export function parseXml(s, most = 2e6) {
  const root = { n: '', a: {}, c: [], t: '' }, st = [root]; let count = 0;
  walkXml(s, { open(n, a) { if (++count > most) throw new FileError('This file has too much in it to open here. Save only the part you need.'); const e = { n, a, c: [], t: '' }; st.at(-1).c.push(e); st.push(e); }, text(t, raw) { st.at(-1).t += raw ? t : unescape(t); }, close() { st.pop(); } }); return root;
}
export const kids = (e, n) => e.c.filter((q) => q.n === n), kid = (e, n) => e.c.find((q) => q.n === n), find = (e, n, out = []) => { const st = [e]; while (st.length) { const q = st.pop(); if (q.n === n) out.push(q); for (let i = q.c.length - 1; i >= 0; i--) st.push(q.c[i]); } return out; };
