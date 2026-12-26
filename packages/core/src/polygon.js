// A face with many corners as triangles. A mesh file may hold a face as one polygon, and only a polygon without an inward corner can be cut as a fan from its first one: across a notch
// the fan lays triangles outside the face. Pure function; no imports.

/**
 * Triangles of the polygon `loop` (corner numbers, in order) over pos [x, y, z, ...]: a list of corner numbers, three to a triangle, wound as the polygon is. Every corner is used, so the
 * triangles still meet those of the faces next to it. A polygon that goes round a hole and back along the same line is read too.
 */
export function trianglesOf(loop, pos) {
  const n = loop.length; if (n === 3) return loop.slice();
  const P = loop.map((i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]), N = [0, 0, 0];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; for (let k = 0; k < 3; k++) { const u = (k + 1) % 3, v = (k + 2) % 3; N[k] += (a[u] - b[u]) * (a[v] + b[v]); } } // Newell: the direction the face looks, whatever its shape
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(N[i]) > Math.abs(N[m]) ? i : m), 0), s = N[k] < 0 ? -1 : 1, Q = P.map((p) => [p[(k + 1) % 3], s * p[(k + 2) % 3]]); // flat, and turned the same way round every time
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), size = Math.max(1e-12, ...Q.flatMap((q) => q.map((v, i) => Math.abs(v - Q[0][i])))), eps = 1e-10 * size * size;
  const fan = () => { const out = []; for (let i = 1; i < n - 1; i++) out.push(loop[0], loop[i], loop[i + 1]); return out; };
  if (Q.every((q, i) => cross(Q[(i + n - 1) % n], q, Q[(i + 1) % n]) > eps)) { // no inward corner; one turn round (a star turns twice)
    let turn = 0; for (let i = 0; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], c = Q[(i + 2) % n]; turn += Math.atan2(cross(a, b, c), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])); }
    if (turn < 7) return fan();
  }
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 * size && Math.abs(a[1] - b[1]) < 1e-9 * size, left = [...loop.keys()], out = [];
  while (left.length > 3) {
    const m = left.length; let best = -1, area = -Infinity, flat = -1;
    for (let i = 0; i < m; i++) {
      const a = Q[left[(i + m - 1) % m]], b = Q[left[i]], c = Q[left[(i + 1) % m]], x = cross(a, b, c);
      if (x > area) { area = x; flat = i; } if (!(x > eps)) continue;
      const blocked = left.some((j) => { const p = Q[j]; return !same(p, a) && !same(p, b) && !same(p, c) && cross(a, b, p) >= -eps && cross(b, c, p) >= -eps && cross(c, a, p) >= -eps; });
      if (!blocked) { best = i; break; }
    }
    const i = best >= 0 ? best : flat; // corners left on one straight line, or a polygon that crosses itself: still closed, never a corner lost
    out.push(loop[left[(i + m - 1) % m]], loop[left[i]], loop[left[(i + 1) % m]]); left.splice(i, 1);
  }
  out.push(...left.map((i) => loop[i])); return out;
}
