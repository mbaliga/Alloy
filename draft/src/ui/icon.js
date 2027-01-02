// One set of icons, drawn once in index.src.html as symbols (#i-name) and used from there by the page and by what main.js and layers.js build.
const NS = 'http://www.w3.org/2000/svg';
export function icon(name, cls = '') {
  const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
  s.setAttribute('class', `ic ${cls}`.trim()); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', `#i-${name}`); s.append(u); return s;
}
/** An element with a class, text or children, and attributes: what the page builds itself is never read as HTML. */
export function el(tag, cls = '', inside = null, attrs = {}) {
  const e = document.createElement(tag); if (cls) e.className = cls; if (inside !== null) e.append(...(Array.isArray(inside) ? inside : [inside]));
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v)); return e;
}
