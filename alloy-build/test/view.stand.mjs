// A view without a picture, for test/page.mjs: it looks straight down at 20 mm a pixel, and finds the wall under a point by its outline.
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
export function createView(el) {
  const canvas = document.createElement('canvas'), K = 20, mid = () => [innerWidth / 2, innerHeight / 2], on = (x, y) => [4000 + (x - mid()[0]) * K, 3000 - (y - mid()[1]) * K], nothing = () => {}; el.append(canvas); let plan = false, bodies = [];
  return {
    el: canvas, controls: { enabled: true }, get plan() { return plan; }, setPlan(v) { plan = v; }, setBodies(b) { bodies = b; }, setLand: nothing, relief: nothing, setUnder: nothing, setSun: nothing, setSky: nothing, setTheme: nothing, showFace: nothing, overlay: nothing, frame: nothing, showIn(pts, r) { this.shownIn = { pts, r }; }, goBack() { this.shownIn = null; }, look: nothing, nav: nothing, select: nothing, roof: nothing,
    onPlane: on, toScreen: (p) => [mid()[0] + (p[0] - 4000) / K, mid()[1] - (p[1] - 3000) / K, true], mmPerPx: () => K, alongLine: (x, y, p, n) => { const q = on(x, y); return (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1]; }, ray: () => ({ o: { x: 0, y: 0, z: 10 }, d: { x: 0, y: 0, z: -1 } }), shot: () => Promise.resolve(new Blob(['x'])),
    pick(x, y, want = () => true) { const q = on(x, y), b = bodies.find((k) => k.role === 'wall' && want(k) && k.el.poly && inside(q, k.el.poly)); return b ? { id: b.id, key: b.key, role: b.role, el: b.el, point: [...q, 1200], normal: [0, 0, 1], dist: 0 } : null; },
  };
}
