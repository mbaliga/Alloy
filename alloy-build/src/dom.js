// One element at a time: the page is built with this and nothing else.
/** h('button', { className, text, on: { click } }, ...kids). A prop with no value is left out. One that is false is set where it means something: a state
 *  such as aria-pressed says "false" in words, and a switch of the element itself goes off. */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue; if (v === false) { if (k.startsWith('aria-')) e.setAttribute(k, 'false'); else if (typeof e[k] === 'boolean') e[k] = false; continue; }
    if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f); else if (k === 'html') e.innerHTML = v; else if (k === 'text') e.textContent = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...real(kids)); return e;
}
/** A kid that is not there, written as `test && element`, is left out and not put in as the word "false". */
const real = (kids) => kids.flat().filter((x) => x != null && x !== false);
/** What is in e gives way to kids. One of them that is in e already and holds the keyboard stays where it is, since moving it would take the keyboard away. */
export const fill = (e, ...kids) => {
  const K = real(kids), i = K.findIndex((k) => k.parentNode === e && k.contains(document.activeElement)); if (i < 0) { e.replaceChildren(...K); return e; }
  for (const c of [...e.childNodes]) if (c !== K[i]) c.remove(); K[i].before(...K.slice(0, i)); K[i].after(...K.slice(i + 1)); return e;
};
