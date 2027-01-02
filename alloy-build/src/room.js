// The room tool's sizes. A room is told by its inside faces (`left`), its outside ones (`right`) or its centre lines, and the walls stand
// beside the drawn rectangle. A side drawn along a wall that is there, on this level or the one below, is that wall's centre line: the two
// rooms share it, and walls stand on walls. One that runs on from the end of a wall stays in its line. ctx: { by, t (thickness of the new walls, or a list of one for each side: x0, x1, y0, y1), walls, below } (walls as resolve.js gives them).

const tOf = (t, i) => (Array.isArray(t) ? t[i] : t);
/** The sides x0, x1, y0, y1 of the rectangle a-b, each { v, half }: half the thickness of the wall it lies on, or null. */
function sides(a, b, { t, walls, below }) {
  const lo = [0, 1].map((k) => Math.min(a[k], b[k])), hi = [0, 1].map((k) => Math.max(a[k], b[k])), there = [...walls.map((w) => [w, w.t / 2]), ...below.map((w) => [w, null])];
  return [[0, lo[0]], [0, hi[0]], [1, lo[1]], [1, hi[1]]].map(([k, v], i) => {
    const j = 1 - k, over = ([w]) => Math.min(hi[j], Math.max(w.a[j], w.b[j])) - Math.max(lo[j], Math.min(w.a[j], w.b[j])), line = there.filter(([w]) => !w.path.arc && Math.abs(w.a[k] - v) < 2 && Math.abs(w.b[k] - v) < 2), on = line.find((x) => over(x) > 50);
    return { v, half: on?.[1] ?? (on || line.some((x) => over(x) > -5) ? tOf(t, i) / 2 : null) }; // running on from the end of a wall, a side stays in its line
  });
}
const SIGN = { left: 1, centre: 0, right: -1 };
/** Centre lines of the walls round a drawn rectangle. */
export function roomPts(a, b, ctx) {
  const [x0, x1, y0, y1] = sides(a, b, ctx).map((s, i) => s.v + (s.half != null ? 0 : (i % 2 ? 1 : -1) * SIGN[ctx.by] * tOf(ctx.t, i) / 2) + 0); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
/** What the rectangle measures, the way the room is told. */
export function roomSize(a, b, ctx) {
  const s = sides(a, b, ctx), part = (x) => (x.half == null ? 0 : -SIGN[ctx.by] * x.half); return [s[1].v - s[0].v + part(s[0]) + part(s[1]), s[3].v - s[2].v + part(s[2]) + part(s[3])];
}
/** The far corner of a room of a typed size that starts at a and goes in directions dir ([1 or -1, 1 or -1]). */
export function roomTo(a, dir, size, ctx) {
  const k = SIGN[ctx.by], first = [0, 1].map((i) => a[i] + dir[i] * size[i]); if (!k) return first; const s = sides(a, first, ctx), near = [s[dir[0] > 0 ? 0 : 1], s[dir[1] > 0 ? 2 : 3]];
  return first.map((v, i) => { const x = v + dir[i] * k * (near[i].half ?? 0), j = 1 - i, w = ctx.walls.find((q) => !q.path.arc && Math.abs(q.a[i] - q.b[i]) < 1 && Math.abs(q.a[i] - dir[i] * k * q.t / 2 - x) < 2 && Math.min(Math.max(a[j], first[j]), Math.max(q.a[j], q.b[j])) - Math.max(Math.min(a[j], first[j]), Math.min(q.a[j], q.b[j])) > -5); return w ? w.a[i] : x; }); // it comes out at the face of a wall that is there, beside the room: that wall is the side
}
