// Type a size where it stands. A small box opens on the number itself; on a touch screen it brings its own keys, so the system keyboard
// does not come up and push the drawing away. A real keyboard works in it as usual. Imports nothing.
//
//   openKeypad({ x, y, value, label, touch, units, ends, onTry(text, end) -> true | false, onDone(text, end) -> true | false, onClose() })
//   ends: [[id, label, glyph]] : which end moves, when the thing can grow either way
let open = null;
export const closeKeypad = () => open?.close();
export const keypadOpen = () => !!open;

export function openKeypad({ x, y, value, label = 'Size', touch, units = 'm', ends = null, end = ends?.[0][0], root = document.body, onTry, onDone, onClose, blip = () => {} }) {
  closeKeypad(); const mk = (t, c, more = {}) => Object.assign(document.createElement(t), { className: c, ...more }), pad = mk('div', 'pad glass'), row = mk('div', 'pad-row'), input = mk('input', '', { value, autocomplete: 'off', spellcheck: false, inputMode: touch ? 'none' : 'text' }); input.setAttribute('aria-label', label); pad.setAttribute('role', 'dialog'); pad.setAttribute('aria-label', label); let fresh = true;
  const tryIt = () => { const ok = onTry ? onTry(input.value, end) : true; input.classList.toggle('err', !ok); return ok; }, close = () => { if (open !== me) return; open = null; removeEventListener('pointerdown', away, true); pad.remove(); onClose?.(); }, done = () => { if (onDone(input.value, end)) { blip(880); close(); } else { input.classList.add('err'); blip(180); } };
  row.append(input); let marks = []; if (ends) for (const [id, name, glyph] of ends) { const b = mk('button', 'pad-end', { type: 'button', textContent: glyph, title: name }); b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', id === end); marks.push(b); b.addEventListener('click', () => { end = id; marks.forEach((m) => m.setAttribute('aria-pressed', m === b)); blip(620); tryIt(); }); row.append(b); } pad.append(row);
  const put = (s) => { if (fresh) { input.value = ''; fresh = false; } const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a; input.value = input.value.slice(0, a) + s + input.value.slice(b); input.setSelectionRange(a + s.length, a + s.length); tryIt(); };
  if (touch) { const keys = mk('div', 'pad-keys'), ft = units === 'ft', K = ['7', '8', '9', '⌫', '4', '5', '6', ft ? "'" : 'mm', '1', '2', '3', ft ? '"' : '+', '.', '0', ft ? '/' : '-', 'OK']; for (const k of K) { const b = mk('button', k === 'OK' ? 'go' : '', { type: 'button', textContent: k }); if (k === '⌫') b.setAttribute('aria-label', 'Delete'); b.addEventListener('click', () => { blip(560, 0.015); if (k === 'OK') return done(); if (k === '⌫') { if (fresh) { input.value = ''; fresh = false; } else input.value = input.value.slice(0, -1); return tryIt(); } if ('+-/'.includes(k)) fresh = false; put(k); }); keys.append(b); } pad.append(keys); }
  input.addEventListener('input', () => { fresh = false; tryIt(); }); input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape') close(); }); pad.addEventListener('pointerdown', (e) => e.stopPropagation());
  const away = (e) => { if (!pad.contains(e.target)) close(); }; addEventListener('pointerdown', away, true); root.append(pad); const w = pad.offsetWidth || 200, h = pad.offsetHeight || 60; pad.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; pad.style.top = Math.max(8, y - 22 + h > innerHeight - 8 ? Math.min(innerHeight - h - 8, y - h - 24) : y + (touch ? 24 : -22)) + 'px';
  const me = (open = { close, pad, input }); input.focus({ preventScroll: true }); input.select(); return me;
}
