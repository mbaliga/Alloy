// The ground of a plan. Free heights lie under the whole area; a survey the person adds takes their place where it covers. Heights are facts
// about the place, not part of an option, so every option stands on the same ground. Drawing is in src/ui/ground.js.
import { gridOf } from './geo.js';
import { makeGround, gridFrom, readGrid, packGrid } from '../../packages/site/src/ground.js';
import { readSite, FORMAT, VERSION, GRADES } from '../../packages/site/src/site.js';

const MOST = 60000, WORDS = { A: 0.05, B: 0.2, C: 4 }, text = (v, n = 200) => (v == null ? '' : String(v).slice(0, n));
/** One set of heights, checked and completed, or an Error that says what is wrong. See packages/site and docs/PLAN_GROUND.md for the shape. */
export function readHeights(g, id = 'ground1') {
  if (!g || typeof g !== 'object') throw new Error('There are no heights in that.'); if (!GRADES[g.grade]) throw new Error('Say how the heights were measured: A survey, B laser or drone, C satellite.');
  const n = (g.points?.length || 0) + (g.breaks || []).reduce((s, l) => s + l.length, 0); if (!g.grid && n < 3) throw new Error('A surface needs three heights or more.'); if (n > MOST) throw new Error(`That is ${n.toLocaleString('en')} heights. Thin them to ${MOST.toLocaleString('en')} or fewer, or bring them as a grid.`);
  const [t] = readSite({ format: FORMAT, v: VERSION, terrain: [{ ...g, id: String(g.id || id), vertical: g.vertical ?? WORDS[g.grade] }] }).terrain; if (!(t.vertical > 0)) throw new Error('Say how far the heights can be off, in metres.');
  const r = { ...t, datum: text(g.datum, 80), credit: text(g.credit, 600), ...(g.local ? { local: true } : {}), ...(g.relative > 0 ? { relative: +g.relative } : {}), ...(g.short ? { short: text(g.short, 40) } : {}), ...(g.surface ? { surface: true } : {}), ...(g.invented ? { invented: true } : {}) }; if (g.grid) { r.grid = packGrid(readGrid(g.grid)); if (r.grid.z.length < 1) throw new Error('The height grid is empty.'); }
  const P = [...r.points, ...r.breaks.flat()]; if (P.some((p) => Math.abs(p[2]) > 9000)) throw new Error('Some heights are above 9,000 m. Are they in millimetres or feet?'); if (P.length && !r.breaks.length) { const x = P.map((p) => p[0]), y = P.map((p) => p[1]); if (Math.max(...x) - Math.min(...x) < 0.5 || Math.max(...y) - Math.min(...y) < 0.5) throw new Error('The heights lie on one line, so they make no surface.'); }
  return r;
}
/** Does a survey touch the area of the plan? */
export function reaches(rec, box) { const P = [...rec.points, ...rec.breaks.flat()], g = rec.grid, b = g ? [g.x0, g.y0, g.x0 + g.nx * g.dx, g.y0 + g.ny * g.dx] : P.reduce((q, p) => [Math.min(q[0], p[0]), Math.min(q[1], p[1]), Math.max(q[2], p[0]), Math.max(q[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]); return b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]; }

const live = new WeakMap(), opened = (r) => { if (!r.grid) return r; if (!live.has(r)) live.set(r, { ...r, grid: readGrid(r.grid) }); return live.get(r); };
/** The ground to stand on, from the plan's surveys and free heights (its own, or `free` when they were fetched), or null. */
export function groundOf(base, free = base.ground?.free) { const surveys = base.ground?.surveys || []; return free || surveys.length ? makeGround({ free: free ? opened(free) : null, surveys: surveys.map(opened) }) : null; }

/** The steps that change the ground, for doc.js. */
export const GROUND_OPS = {
  add_ground(p, op) {
    const have = p.base.ground?.surveys || [], used = new Set(have.map((s) => s.id)); let i = 1; while (used.has('ground' + i)) i++; const rec = readHeights({ ...op.ground, id: used.has(op.ground?.id) ? null : op.ground?.id }, 'ground' + i); if (!reaches(rec, p.base.box)) throw new Error('Those heights lie outside this map.');
    groundOf({ ground: { surveys: [rec] } }, null); // refuses what makes no surface
    p.base = { ...p.base, ground: { ...p.base.ground, surveys: [...have, rec] } }; const n = rec.points.length + rec.breaks.flat().length; return rec.grid ? 'Height grid added' : `${n.toLocaleString('en')} heights added`;
  },
  remove_ground(p, op) { const have = p.base.ground?.surveys || []; if (!have.some((s) => s.id === op.id)) throw new Error('There is no such survey.'); p.base = { ...p.base, ground: { ...p.base.ground, surveys: have.filter((s) => s.id !== op.id) } }; return 'Survey removed'; },
};

/** Heights typed or exported as text: x, y, z in the plan's metres, or latitude, longitude, height. One to a line, any separator, a heading line is fine. */
export function readPoints(t, base) {
  const rows = String(t).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/[,;\t ]+/).map(Number)), ok = rows.filter((r) => r.length >= 3 && r.slice(0, 3).every(Number.isFinite)); if (ok.length < 3) throw new Error('This file needs three numbers on a line: x, y, height, or latitude, longitude, height.');
  const at = base.origin, near = (a, b) => ok.filter((r) => Math.abs(r[a] - at[0]) < 0.6 && Math.abs(r[b] - at[1]) < 0.6).length > ok.length / 2, G = gridOf(base); if (near(0, 1)) return ok.map((r) => [...G.to(r[0], r[1]), r[2]]); if (near(1, 0)) return ok.map((r) => [...G.to(r[1], r[0]), r[2]]);
  if (ok.some((r) => Math.abs(r[0]) > 1e5 || Math.abs(r[1]) > 1e5)) throw new Error('These look like coordinates of a map grid. Bring the file in with its coordinate system.'); return ok.map((r) => r.slice(0, 3));
}

/** Made-up ground for the made-up district: a slope to its lake, two hills and a dry hollow. */
export function inventedHeights(base) {
  const bump = (x, y, a, b, h, s) => h * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (2 * s * s)), lake = base.areas.find((a) => a.kind === 'water' && a.ring), c = lake ? lake.ring.reduce((s, p) => [s[0] + p[0] / lake.ring.length, s[1] + p[1] / lake.ring.length], [0, 0]) : [400, 300], [x0, y0, x1, y1] = base.box, m = 130;
  const grid = gridFrom([x0 - m, y0 - m, x1 + m, y1 + m], 20, (x, y) => 512 - 0.011 * x - 0.008 * y + bump(x, y, ...c, -5, 170) + bump(x, y, -480, -230, 21, 190) + bump(x, y, 330, -330, 11, 150) + bump(x, y, -300, 330, -6, 90));
  return { id: 'free', name: 'Invented ground', grade: 'C', source: 'Invented', short: 'Invented', date: '', licence: '', credit: '', datum: '', vertical: 0.5, relative: 0.5, invented: true, points: [], breaks: [], edge: null, grid: packGrid(grid) };
}
export const packed = (r) => (r.grid && typeof r.grid.z !== 'string' ? { ...r, grid: packGrid(r.grid) } : r);
