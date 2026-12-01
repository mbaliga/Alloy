// Hyle toggles. capToggle: the slanted cap switch (the "#" and "*" cap) for page-level toggles. Geometry and morph are the canonical
// Hyle cap toggle (vertex-by-vertex between the off and on shapes, 180 ms ease-out), themed through CSS variables; when on the cap turns
// green and glows green. discToggle: the flat disc with a white pill, the field-level on/off that sits beside a field (green = on,
// grey = off at rest, red = off as a negative outcome). State is never colour alone: the cap slides and morphs, the disc pill changes shape.
const NS = 'http://www.w3.org/2000/svg';
export const CAP_SHAPES = {
  cap: [{ s: [316.018, 199.018], g: [[316.008, 176.919, 333.919, 159, 356.018, 159], [578.566, 159], [596.616, 159, 612.429, 171.088, 617.165, 188.506], [682.415, 428.506], [689.331, 453.944, 670.178, 479, 643.816, 479], [356.125, 479], [334.041, 479, 316.135, 461.102, 316.125, 439.018], [316.018, 199.018]] },
    { s: [652.844, 188.522], g: [[657.574, 171.096, 673.391, 159, 691.447, 159], [914, 159], [936.091, 159, 954, 176.909, 954, 199], [954, 439], [954, 461.091, 936.091, 479, 914, 479], [626.304, 479], [599.95, 479, 580.798, 453.957, 587.701, 428.522], [652.844, 188.522]] }],
  hi: [{ s: [460.111, 206.254], g: [[464.205, 187.986, 480.422, 175, 499.144, 175], [593.971, 175], [605.214, 175, 615.074, 182.505, 618.068, 193.342], [683.004, 428.347], [690.043, 453.822, 670.879, 479, 644.448, 479], [448.954, 479], [423.336, 479, 404.321, 455.253, 409.922, 430.254], [460.111, 206.254]] },
    { s: [717.111, 206.254], g: [[721.205, 187.986, 737.422, 175, 756.144, 175], [929, 175], [942.807, 175, 954, 186.193, 954, 200], [954, 439], [954, 461.091, 936.091, 479, 914, 479], [705.954, 479], [680.336, 479, 661.321, 455.253, 666.922, 430.254], [717.111, 206.254]] }],
  hook: [{ s: [558.143, 182], g: [[577.04, 182], [587.104, 182, 595.89, 188.818, 598.39, 198.567], [603.5, 218.5]] },
    { s: [896, 182], g: [[909.959, 182], [922.132, 182, 932, 191.868, 932, 204.041], [932, 218]] }],
};
const f3 = (n) => Math.round(n * 1000) / 1000;
const mx = (a, b, t) => a + (b - a) * t;
export function morph(p, t, open) {
  const A = p[0], B = p[1];
  let d = 'M' + f3(mx(A.s[0], B.s[0], t)) + ' ' + f3(mx(A.s[1], B.s[1], t));
  for (let i = 0; i < A.g.length; i++) { const a = A.g[i], b = B.g[i], o = []; for (let k = 0; k < a.length; k++) o.push(f3(mx(a[k], b[k], t))); d += (a.length === 2 ? 'L' : 'C') + o.join(' '); }
  return open ? d : d + 'Z';
}
const el = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixHex = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(mx(v, B[i], t)).toString(16).padStart(2, '0')).join(''); };
let uid = 0;
export const CAP_ON = { top: '#5bbf7a', bottom: '#14472a' }; // Hyle signal.success and a deep shade; the off cap is the canonical #565656 to black

/** The cap switch as an SVG; returns { svg, render(t) }. Height is set by the caller (CSS), the width follows the viewBox. */
export function capSvg() {
  const id = 'cap' + ++uid;
  const g0 = el('linearGradient', { id: id + 'g0', x1: 0, y1: 168.5, x2: 0, y2: 479, gradientUnits: 'userSpaceOnUse' });
  const s0 = el('stop', { 'stop-color': '#565656' }), s1 = el('stop', { offset: 0.0480769 }), s2 = el('stop', { offset: 1 }); g0.append(s0, s1, s2);
  const g1 = el('linearGradient', { id: id + 'g1', x1: 651.5, y1: 305.5, x2: 445.045, y2: 359.673, gradientUnits: 'userSpaceOnUse' });
  g1.append(el('stop', { 'stop-color': '#565656' }), el('stop', { offset: 0.1, 'stop-opacity': 0 }), el('stop', { offset: 1, 'stop-opacity': 0 }));
  const filt = el('filter', { id: id + 'in', x: 315, y: 158, width: 643, height: 325, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  filt.innerHTML = '<feFlood flood-opacity="0" result="b"/><feBlend in="SourceGraphic" in2="b" result="s"/><feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="h"/><feOffset dx="4" dy="4"/><feGaussianBlur stdDeviation="2"/><feComposite in2="h" operator="arithmetic" k2="-1" k3="1"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.1 0"/><feBlend in2="s"/>';
  const track = el('rect', { class: 'cap-track', x: 315, y: 158, width: 639, height: 321, rx: 40, filter: `url(#${id}in)` });
  const cap = el('path', { fill: `url(#${id}g0)` }), hi = el('path', { fill: `url(#${id}g1)` });
  const hook = el('path', { fill: 'none', stroke: '#fff', 'stroke-width': 8, 'stroke-linecap': 'round' });
  const dot = el('rect', { y: 234, width: 8, height: 8, rx: 4, fill: '#fff' });
  const glyph = (d) => { const g = el('g', { style: 'mix-blend-mode:exclusion' }); g.append(el('path', { fill: '#fff', d })); return g; };
  const svg = el('svg', { viewBox: '305 148 660 345', class: 'cap-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = el('defs'); defs.append(filt, g0, g1);
  svg.append(defs, track, cap, hi, hook, dot,
    glyph('M763.916 368.965C761.277 372.401 756.382 373.112 752.875 370.569C749.241 367.934 748.485 362.825 751.201 359.251L773.585 329.798C775.239 327.621 774.271 324.464 771.682 323.588L740.272 312.964C736.214 311.592 733.968 307.254 735.192 303.147C736.47 298.855 741.035 296.461 745.293 297.849L776.88 308.15C779.466 308.993 782.12 307.066 782.12 304.347V271C782.12 266.582 785.781 263 790.2 263C794.618 263 798.279 266.582 798.279 271V304.334C798.279 307.057 800.94 308.984 803.527 308.134L835.032 297.786C839.198 296.418 843.71 298.72 845.123 302.871C846.547 307.052 844.333 311.659 840.152 313.084L809.319 323.59C806.743 324.468 805.777 327.606 807.412 329.781L829.58 359.259C832.268 362.834 831.469 367.943 827.847 370.568C824.353 373.102 819.446 372.43 816.799 369.02L793.376 338.835C791.77 336.765 788.64 336.773 787.044 338.851L763.916 368.965Z'),
    glyph('M412.278 371L420.396 342.732H403V332.584H423.295L432.283 301.416H414.887V291.268H435.183L443.301 263H454.898L446.78 291.268H477.223L485.341 263H496.938L488.82 291.268H506.216V301.416H485.921L476.933 332.584H494.329V342.732H474.034L465.915 371H454.318L462.436 342.732H431.993L423.875 371H412.278ZM434.893 332.584H465.336L474.323 301.416H443.881L434.893 332.584Z'));
  const render = (t) => {
    cap.setAttribute('d', morph(CAP_SHAPES.cap, t)); hi.setAttribute('d', morph(CAP_SHAPES.hi, t)); hook.setAttribute('d', morph(CAP_SHAPES.hook, t, true));
    dot.setAttribute('x', f3(mx(605.143, 928, t)));
    g1.setAttribute('x1', f3(mx(651.5, 954, t))); g1.setAttribute('y1', f3(mx(305.5, 332.225, t))); g1.setAttribute('x2', f3(mx(445.045, 683.251, t))); g1.setAttribute('y2', f3(mx(359.673, 331.739, t)));
    s0.setAttribute('stop-color', mixHex('#565656', CAP_ON.top, t)); s2.setAttribute('stop-color', mixHex('#000000', CAP_ON.bottom, t)); s1.setAttribute('stop-color', mixHex('#000000', CAP_ON.bottom, t));
    svg.style.setProperty('--glow', String(t)); // the CSS glow scales with t
  };
  render(0);
  return { svg, render };
}

/**
 * The page-level toggle: [icon] [label] [cap]. A <button role="switch"> (Space and Enter work natively). `checked` is a property;
 * setting it morphs the cap over `duration` ms (ease-out). A click flips it and fires `change` and opts.onChange(checked).
 * opts: { id, icon (svg node), label, tip, checked, duration = 180, className, onChange, controlled }. controlled: a click only
 * reports; the owner sets `checked` itself.
 */
export function capToggle(opts = {}) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'ctog ' + (opts.className || ''); if (opts.id) b.id = opts.id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false');
  if (opts.icon) b.append(opts.icon);
  if (opts.label) { const l = document.createElement('span'); l.className = 'lb'; l.textContent = opts.label; b.append(l); }
  const host = document.createElement('span'); host.className = 'cap'; const { svg, render } = capSvg(); host.append(svg); b.append(host);
  if (opts.tip) { b.title = opts.tip; b.setAttribute('aria-label', opts.tip); } else if (opts.label) b.setAttribute('aria-label', opts.label);
  let t = 0, on = false, raf = 0;
  const reduce = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function set(v, animate = true) {
    v = !!v; if (v === on && !raf) { return; }
    on = v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on);
    cancelAnimationFrame(raf); const from = t, to = on ? 1 : 0, D = opts.duration ?? 180;
    if (!animate || reduce() || D <= 0) { t = to; render(t); raf = 0; return; }
    const t0 = performance.now();
    (function step(now) { const p = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - p, 3); t = mx(from, to, e); render(t); raf = p < 1 ? requestAnimationFrame(step) : 0; })(t0);
  }
  Object.defineProperty(b, 'checked', { get: () => on, set: (v) => set(v) });
  b.setChecked = (v, animate) => set(v, animate);
  b.addEventListener('click', () => { const next = !on; if (!opts.controlled) set(next); b.dispatchEvent(new CustomEvent('toggle', { detail: { checked: next }, bubbles: true })); if (opts.onChange) opts.onChange(next); });
  if (opts.checked) set(true, false);
  return b;
}

/** The field-level toggle: a flat disc with a white pill. On is green and the pill is long; off is grey (or red when `negative`) and the pill is a dot. */
export function discToggle(opts = {}) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'dtog ' + (opts.className || ''); if (opts.id) b.id = opts.id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false'); if (opts.label) b.setAttribute('aria-label', opts.label); if (opts.tip) b.title = opts.tip;
  b.innerHTML = '<span class="disc"><span class="pill"></span></span>';
  let on = false;
  const set = (v) => { on = !!v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); };
  b.classList.toggle('neg', !!opts.negative);
  Object.defineProperty(b, 'checked', { get: () => on, set });
  b.addEventListener('click', () => { set(!on); b.dispatchEvent(new CustomEvent('toggle', { detail: { checked: on }, bubbles: true })); if (opts.onChange) opts.onChange(on); });
  if (opts.checked) set(true);
  return b;
}
