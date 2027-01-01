// The cell pattern in the wall: cells recessed into the two side walls, for every way a case is put together. One place decides how far the cutters reach (past the widest section, whatever
// the board's size), how deep a cell may go (0.6 mm of wall is always left under it) and whether there is a pattern at all, and says so when it is not what was asked for.
import { cellLayout } from './voronoi.js';

export const CELL_WALL = 0.6; // mm: the wall left under a cell
const SMALL = 'the side walls are too small for one';
const MIN_GAP = 0.4, MAX_DENSITY = 3; // mm of wall between two cells, so they never run into each other; the most cells for the template's one
const r2 = (v) => Math.round(v * 100) / 100;

/** How deep the cells are cut in a wall: { asked, depth, held }. `held`: less than was asked, so the wall stays closed. depth 0: this wall takes no pattern, or none was asked for. */
export function cellDepth(enc) {
  const asked = +((enc.texture || {}).depth ?? 0.7), most = Math.max(0, r2(enc.wall - CELL_WALL)), depth = asked > 0 ? Math.min(asked, most) : 0;
  return { asked, depth: depth >= 0.05 ? depth : 0, held: asked > most + 1e-6 };
}

/**
 * Cuts the pattern into `body`. outer: the closed outer body; st: its stations; inner(d): the body with its walls d mm further in; prism(cell, h): a cutter from -h to +h;
 * plain: [y0, y1], a band of the walls that stays plain. Returns { body, cells: { asked, depth, held, n, why } }: n is the number of cells cut, 0 with the reason in `why`.
 */
export function cutCells(k, body, { enc, ref, st, outer, inner, prism, plain = null, warn = () => {}, lap = () => {} }) {
  const tx = enc.texture || {}, d = cellDepth(enc), info = { ...d, n: 0, why: '' }, none = (why) => { info.why = why; warn(`no cell pattern: ${why}`); return { body, cells: info }; };
  if (!(d.asked > 0)) return none('its depth is 0');
  if (!d.depth) return none(`a ${r2(enc.wall)} mm wall is too thin for one, ${CELL_WALL} mm must be left under the cells`);
  const ob = k.bounds(outer), zc = (st[0] && st[0].zc) || 0, reach = Math.max(ob.max[2] - zc, zc - ob.min[2]) + 2; // past the widest section on both sides
  const win = tx.window || [ref.xFront + 3.6, ref.xRear - 11.6, enc.yBottom + 2.4, Math.min(enc.yBottom + 19.4, ob.max[1] - 2.4)], [x0, x1, y0, y1] = win;
  if (!(x1 - x0 > 1 && y1 - y0 > 1)) return none(SMALL);
  const layout = (ny, density) => cellLayout({ window: win, nx: tx.nx ?? 10, ny, jitter: tx.jitter ?? 0.28, gap: Math.max(tx.gap ?? 1.1, MIN_GAP), round: tx.round ?? 0.6, minArea: tx.minArea ?? 4, seed: tx.seed ?? 11, density }).cells;
  const rows = tx.ny ?? 3, many = Math.min(tx.density ?? 1, MAX_DENSITY); let cells = layout(rows, many);
  for (let ny = rows - 1; !cells.length && ny > 0 && many <= 1; ny--) cells = layout(ny, many); // a low case has room for fewer rows of cells
  if (!cells.length && many <= 1 && !((tx.gap ?? 1.1) > 1.1)) return none(SMALL);
  const cuts = []; for (const c of cells) { try { const p = prism(c, reach); cuts.push(zc ? p.translate(0, 0, zc) : p); } catch (e) { warn('a texture cell was skipped: ' + String((e && e.message) || 'geometry operation failed').slice(0, 120)); } }
  lap('cellPrisms');
  if (!cuts.length) return none(`the cells would be too small (density ${r2(tx.density ?? 1)}, ${r2(tx.gap ?? 1.1)} mm between them). Use a lower density or a smaller gap`);
  const half = Math.max(...st.map((s) => Math.max(s.hb, s.ht))), clear = Math.min(tx.keepClearHalfWidth ?? 10.2, half - 3); // the middle of the top and the floor stays whole, also when the section was made narrower by hand
  let band = k.box(x0, x1, y0, y1, zc - reach, zc + reach); if (clear > 0) band = band.cut(k.box(x0, x1, y0, y1, zc - clear, zc + clear));
  if (plain) band = band.cut(k.box(x0 - 1, x1 + 1, plain[0], plain[1], zc - reach - 1, zc + reach + 1));
  let rec = band.intersect(k.R.makeCompound(cuts)); // cells are separated by the gap, so the compound is a valid disjoint tool
  lap('texture:bandCells');
  rec = rec.cut(inner(d.depth)); lap('texture:cutEnv');
  rec = rec.intersect(outer); lap('texture:clipOuter');
  if (!rec.solids.length || !(k.volume(rec) > 0.5)) return none('the cells do not reach the side walls');
  if (d.held) warn(`the cells are ${d.depth} mm deep, not ${r2(d.asked)}, so ${CELL_WALL} mm of the ${r2(enc.wall)} mm wall is left under them`);
  info.n = cuts.length; info.volume_mm3 = r2(k.volume(rec));
  return { body: body.cut(rec), cells: info };
}

/** The scorecard row of a case that asked for the pattern: it is in the walls of the built case, and it leaves them closed. */
export function cellRow(cells, wall) {
  // a wall too low for any cell is advice: no setting can change it, and the case is a good one without the pattern
  if (!cells || !cells.n) return { check: 'the cell pattern is in the walls', pass: false, ...(cells && cells.why === SMALL ? { severity: 'advisory' } : {}), detail: `no cell was cut: ${cells ? cells.why : 'the pattern is missing'}` };
  return { check: 'the cell pattern is in the walls', pass: true, detail: `cells ${r2(cells.depth)} mm deep, ${r2(wall - cells.depth)} mm of wall left under them${cells.held ? ` (${r2(cells.asked)} mm was asked for; at least ${CELL_WALL} mm of wall stays)` : ''}` };
}
