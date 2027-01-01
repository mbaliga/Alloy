// Just enough of a page for tests of small DOM helpers under Node: h(tag, attributes, ...children), class and tag selectors (".a", "tag", "a, b"), attributes and text.
const flat = (l) => l.flat(9).filter((c) => c != null && c !== false);
class El {
  constructor(tag, attrs, kids) { this.tag = tag; this.at = {}; this.kids = kids; for (const [k, v] of Object.entries(attrs || {})) if (typeof v !== 'function' && v !== false && v != null) this.at[k] = String(v); }
  getAttribute(k) { return k in this.at ? this.at[k] : null; }
  setAttribute(k, v) { this.at[k] = String(v); }
  get textContent() { return this.kids.map((c) => (c instanceof El ? c.textContent : String(c))).join(''); }
  is(sel) { return sel.split(',').some((s) => { const q = s.trim(); return q[0] === '.' ? (this.at.class || '').split(/\s+/).includes(q.slice(1)) : q === this.tag; }); }
  querySelectorAll(sel) { return this.kids.filter((c) => c instanceof El).flatMap((c) => [...(c.is(sel) ? [c] : []), ...c.querySelectorAll(sel)]); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
export const h = (tag, attrs, ...kids) => new El(tag, attrs, flat(kids));
export const nameIn = (root, sel) => root.querySelectorAll(sel).map((e) => e.getAttribute('aria-label'));
