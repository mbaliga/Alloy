// Handles and sizes that sit on the thing itself, over any canvas. The app says where they are in its own coordinates and how to turn those
// into the screen; this draws them, keeps them in place as the view moves, and passes on what is done to them. Imports nothing.
//
//   const layer = createOnThing(root, { project: (p) => [x, y, inFront], onGrip, onSize, clear, avoid })
//   layer.set({ grips: [{ id, at, kind: 'end'|'side'|'turn'|'slope', dir, label }], sizes: [{ id, a, b, away, off, text, label, fixed }] })
//   layer.place()  after every frame
// clear() gives the part of the window they have to keep to ({ left, top, right, bottom }) or null, and avoid() the boxes ([x, y, width, height]
// round the middle) that sizes keep off. A grip with a `core` (the middle of its thing) hides while the thing is too small on screen to be moved and pulled apart; a size with a
// `min` hides while it is shorter than that many pixels.
const coarse = () => matchMedia('(pointer: coarse)').matches;
const NS = 'http://www.w3.org/2000/svg';

/** The nearest place to x, y for a size w wide that nothing has taken: further out from the thing, along its own line, or in over the thing, in the window R. */
export function clearSpot([x, y], w, { out: n, along: u, reach, taken, window: R }) {
  const put = (i, j) => [Math.max(R.left + w / 2 + 6, Math.min(R.right - w / 2 - 6, x + n[0] * i + u[0] * j)), Math.max(R.top + 17, Math.min(R.bottom - 17, y + n[1] * i + u[1] * j))], open = (q) => !taken.some((k) => Math.abs(k[0] - q[0]) < (k[2] + w) / 2 && Math.abs(k[1] - q[1]) < (k[3] + 30) / 2);
  /** In a crowd, past either end of its own line. */ const ends = [38, 54, 70].flatMap((k) => [reach + k, -reach - k]);
  for (let d = 0; d < 170; d += 14) for (const [i, j] of d ? [[d, 0], ...(d < reach ? [[0, d], [0, -d]] : []), ...(d > 40 ? [[28 - d, 0]] : [])] : [[0, 0]]) { const q = put(i, j); if (open(q)) return q; } for (const j of ends) { const q = put(0, j); if (open(q)) return q; } return put(0, 0);
}

export function createOnThing(root, { project, onGrip, onSize, clear = () => null, avoid = () => [] }) {
  const svg = document.createElementNS(NS, 'svg'), box = document.createElement('div'); svg.setAttribute('class', 'dims'); svg.setAttribute('aria-hidden', 'true'); box.className = 'grips'; root.append(svg, box); const G = new Map(), Z = new Map(); let held = null, hidden = false;
  const unit = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l, l]; }, keep = (map, list, make) => { const live = new Set(list.map((x) => x.id)); for (const [k, v] of map) if (!live.has(k) && k !== held) { v.el.remove(); v.line?.remove(); map.delete(k); } for (const x of list) { let v = map.get(x.id); if (!v) map.set(x.id, (v = make(x.id))); v.it = x; } };
  function grip(id) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'grip'; const v = { el, it: null }; let from = null;
    el.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } held = id; from = [e.clientX, e.clientY]; el.classList.add('on'); onGrip(v.it, 'start', e); });
    el.addEventListener('pointermove', (e) => { if (held !== id || !from) return; e.stopPropagation(); if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 3 && !from.moved) return; from.moved = true; onGrip(v.it, 'move', e); });
    const end = (e) => { if (held !== id) return; e.stopPropagation(); held = null; el.classList.remove('on'); const moved = from?.moved; from = null; onGrip(v.it, e.type === 'pointercancel' ? 'cancel' : moved ? 'end' : 'tap', e); }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); box.append(el); return v;
  }
  function size(id) { const el = document.createElement('button'), line = document.createElementNS(NS, 'path'); el.type = 'button'; el.className = 'size'; svg.append(line); const v = { el, line, it: null }; el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', () => { if (!v.it.fixed) onSize(v.it, el); }); box.append(el); return v; }
  function place() {
    if (hidden) return; const C = clear(), R = C || { left: 0, top: -Infinity, right: innerWidth, bottom: Infinity }; for (const v of G.values()) { const [x, y, ok] = project(v.it.at), d = v.it.dir && project(v.it.at.map((c, i) => c + v.it.dir[i])); const m = v.it.core && project(v.it.core); v.el.hidden = !ok || (held !== v.it.id && (y > R.bottom - 8 || y < R.top)) || (m && held !== v.it.id && Math.hypot(m[0] - x, m[1] - y) < (coarse() ? 40 : 22)); v.el.style.transform = `translate(${x}px,${y}px)`; if (d) v.el.style.setProperty('--turn', `${Math.atan2(d[1] - y, d[0] - x)}rad`); v.x = x; v.y = y; }
    const taken = [...G.values()].filter((v) => !v.el.hidden).map((v) => [v.x, v.y, 30, 30]).concat(avoid());
    for (const v of Z.values()) {
      const s = v.it, p = project(s.a), q = project(s.b), ok = p[2] && q[2], [ux, uy, l] = unit(p, q); let nx = -uy, ny = ux; if (s.away) { const w = project(s.a.map((c, i) => c + s.away[i])), dx = w[0] - p[0], dy = w[1] - p[1]; if (nx * dx + ny * dy < 0) { nx = -nx; ny = -ny; } } const off = s.off ?? 26, a = [p[0] + nx * off, p[1] + ny * off], b = [q[0] + nx * off, q[1] + ny * off];
      const my = (a[1] + b[1]) / 2, show = ok && l > (s.min ?? (s.fixed ? 34 : 14)) && my < R.bottom + 24 && my > R.top - 24; v.el.hidden = !show; v.line.style.display = show ? '' : 'none'; if (!show) continue; const t = 4, tick = (c) => `M${c[0] - nx * t} ${c[1] - ny * t}L${c[0] + nx * t} ${c[1] + ny * t}`; v.line.setAttribute('d', `M${a[0]} ${a[1]}L${b[0]} ${b[1]}${tick(a)}${tick(b)}`);
      const w = v.w || (v.w = v.el.offsetWidth || 56); let x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; if (l < w + 12) { x += nx * (Math.abs(nx) * w / 2 + 16); y += ny * (Math.abs(nx) * w / 2 + 16); } [x, y] = clearSpot([x, y], w, { out: [nx, ny], along: [ux, uy], reach: l / 2 - 16, taken, window: R }); taken.push([x, y, w, 30]); v.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; v.x = x; v.y = y;
    }
  }
  return {
    set({ grips = [], sizes = [] }) { keep(G, grips, grip); keep(Z, sizes, size); for (const v of G.values()) { const c = `grip ${v.it.kind || 'side'}${held === v.it.id ? ' on' : ''}`; if (v.el.className !== c) v.el.className = c; v.el.setAttribute('aria-label', v.it.label || 'Handle'); v.el.title = v.it.label || ''; } for (const v of Z.values()) { if (v.el.textContent !== v.it.text) { v.el.textContent = v.it.text; v.w = 0; } v.el.className = 'size' + (v.it.fixed ? ' fixed' : ''); v.el.setAttribute('aria-label', `${v.it.label}: ${v.it.text}`); v.el.title = v.it.label || ''; } place(); },
    place, get held() { return held; }, hide(on) { hidden = on; root.hidden = on; if (!on) place(); }, el: (id) => (G.get(id) || Z.get(id))?.el, at: (id) => { const v = G.get(id) || Z.get(id); return v && [v.x, v.y]; }, ids: () => [...G.keys(), ...Z.keys()],
  };
}
