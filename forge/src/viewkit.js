// View toolkit: stands where a CAD program keeps its UCS icon. A live axes triad (X red, Y green, Z blue) that turns with the camera and is also
// a view cube: click an axis tip to look along it; the ISO corner is the default view. It sits in the right column above the navigation bar.
// (Projection lives in the status bar, Centre in the navigation bar: one control each.)
const AX = [
  { id: 'x', c: '#e5484d', v: [1, 0, 0], name: 'right', neg: 'left' },
  { id: 'y', c: '#3fb950', v: [0, 1, 0], name: 'back', neg: 'front' },
  { id: 'z', c: '#4c8dff', v: [0, 0, 1], name: 'top', neg: 'bottom' },
];
export function mountViewKit({ $, setView, home }) {
  const cv = $('#vk-cv'); if (!cv) return { update() {} };
  const ctx = cv.getContext('2d'), W = cv.width, R = W * 0.34, C = W / 2;
  let cam = { az: 30, el: 25 }, tips = [];
  const basis = () => {
    const az = cam.az * Math.PI / 180, el = cam.el * Math.PI / 180, sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el);
    const d = [sa * ce, -ca * ce, se], r = [ca, sa, 0], u = [-d[2] * r[1], d[2] * r[0], d[0] * r[1] - d[1] * r[0]]; // up = d x r
    return { d, r, u };
  };
  const proj = (p, b) => ({ x: C + R * (p[0] * b.r[0] + p[1] * b.r[1] + p[2] * b.r[2]), y: C - R * (p[0] * b.u[0] + p[1] * b.u[1] + p[2] * b.u[2]), z: p[0] * b.d[0] + p[1] * b.d[1] + p[2] * b.d[2] });
  const css = (n) => getComputedStyle(document.body).getPropertyValue(n).trim() || '#888';
  function draw() {
    const b = basis(); ctx.clearRect(0, 0, W, W); tips = [];
    ctx.fillStyle = css('--glass') || 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.arc(C, C, W * 0.47, 0, 7); ctx.fill();
    const items = [];
    for (const a of AX) for (const sgn of [1, -1]) { const p = proj(a.v.map((x) => x * sgn), b); items.push({ a, sgn, p }); }
    items.sort((m, n) => m.p.z - n.p.z); // far first
    const o = { x: C, y: C };
    for (const { a, sgn, p } of items) {
      const near = p.z > -0.05, rad = sgn > 0 ? 17 : 11;
      ctx.globalAlpha = near ? 1 : 0.55; ctx.strokeStyle = a.c; ctx.lineWidth = sgn > 0 ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.fillStyle = a.c; ctx.globalAlpha = sgn > 0 ? (near ? 1 : 0.7) : (near ? 0.55 : 0.3); ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      if (sgn > 0) { ctx.fillStyle = '#fff'; ctx.font = '700 20px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(a.id.toUpperCase(), p.x, p.y + 1); }
      tips.push({ x: p.x, y: p.y, r: rad + 4, view: sgn > 0 ? a.name : a.neg, z: p.z, label: (sgn > 0 ? '+' : '-') + a.id.toUpperCase() });
    }
  }
  const hit = (e) => { const r = cv.getBoundingClientRect(), k = W / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k; return tips.filter((t) => Math.hypot(t.x - x, t.y - y) <= t.r).sort((m, n) => n.z - m.z)[0]; };
  cv.addEventListener('click', (e) => { const t = hit(e); if (t) setView(t.view); });
  cv.addEventListener('pointermove', (e) => { const t = hit(e); cv.style.cursor = t ? 'pointer' : 'default'; cv.title = t ? `Look ${t.view}` : ''; });
  const iso = $('#vk-iso'); if (iso) iso.onclick = () => home(); // the ISO corner of the triad is the default view
  const api = { update(c) { cam = { az: c.az, el: c.el }; draw(); }, tips: () => tips.map((t) => ({ ...t })), draw };
  if (window.MutationObserver) new MutationObserver(draw).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  draw(); return api;
}
