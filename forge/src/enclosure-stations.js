// The enclosure's cross-section stations, as the AI reads and edits them (pure; no kernel). The shell is a ruled loft through a table of
// stations along x; each is a rounded rectangle: half width at the bottom and at the top, bottom and top height, corner radii, the centre line
// in z. The table lives in enclosure.spec.stations.{monolith,bullet} as rows [x, hb, ht, yb, yt, rb, rt, zc?]; x may be "rear", "rear-1.2".
//   projectForAI -> enclosure_stations: { style, frame, stations:[{ i, x_mm, half_width_bottom_mm, ... }] }
//   op set_enclosure_stations { style?, stations:[{ i, half_width_bottom_mm?, half_width_top_mm?, y_bottom_mm?, y_top_mm?, radius_bottom_mm?, radius_top_mm?, x_mm?, center_z_mm? }] }
// The op checks, before anything is built, that the wall stays at least `wall` (never under 1.2 mm) and the clearance around every part along
// the edited segments; the exact check after the build is still the judge (the enclosure's own scorecard).
import { coord, frameOf, componentBox } from '../templates/pcb-enclosure/generate.js';

export const MIN_WALL = 1.2;
const COLS = [['x_mm', 0], ['half_width_bottom_mm', 1], ['half_width_top_mm', 2], ['y_bottom_mm', 3], ['y_top_mm', 4], ['radius_bottom_mm', 5], ['radius_top_mm', 6], ['center_z_mm', 7]];
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

const encOf = (P) => P.features.find((f) => f.type === 'enclosure' && f.spec && f.spec.stations);
function refOf(P, f) {
  const sp = f.spec || {}, wall = num(f.wall, 1.6), clearance = num(f.clearance, 0.3);
  return { ref: frameOf(P.pcb || {}, { wall, clearance, xRear: sp.xRear ?? null, xFront: sp.xFront ?? null }), wall, clearance };
}
const tableKey = (style) => (style === 'bullet' ? 'bullet' : 'monolith');

/** The station table in numbers with labels, for projectForAI. undefined when there is no enclosure. */
export function stationsForAI(P) {
  const f = encOf(P); if (!f) return undefined;
  const style = tableKey(f.style), tab = f.spec.stations[style] || f.spec.stations.monolith; if (!tab) return undefined;
  let ref; try { ref = refOf(P, f).ref; } catch (_) { return undefined; }
  return {
    style, frame: 'x along the length (front at the small x), y up, z across; the sections are symmetric about the centre line z = center_z_mm. Edit with set_enclosure_stations (rows by index i).',
    wall_mm: num(f.wall, 1.6), clearance_mm: num(f.clearance, 0.3), min_wall_mm: MIN_WALL,
    stations: tab.map((r, i) => { const o = { i }; for (const [name, c] of COLS) o[name] = c === 0 ? r2(coord(r[0], ref)) : r2(num(r[c], 0)); return o; }),
  };
}

// profile of the loft at x: linear between stations (the loft is ruled)
function profileAt(st, x) {
  if (x <= st[0].x) return st[0]; if (x >= st[st.length - 1].x) return st[st.length - 1];
  let i = 0; while (i < st.length - 2 && x > st[i + 1].x) i++;
  const a = st[i], b = st[i + 1], t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x), L = (u, v) => u + (v - u) * t;
  return { hb: L(a.hb, b.hb), ht: L(a.ht, b.ht), yb: L(a.yb, b.yb), yt: L(a.yt, b.yt), zc: L(a.zc, b.zc) };
}

/** Apply set_enclosure_stations to the project P (already a clone). Returns the log lines. Throws a plain sentence on a bad edit. */
export function setStations(P, op) {
  const f = encOf(P); if (!f) throw new Error('set_enclosure_stations needs an enclosure with a station table (run design_enclosure first)');
  if (f.locked) throw new Error(`"${f.name}" is locked by the user — cannot change its stations. Tell the user it needs unlocking.`);
  const style = tableKey(op.style || f.style);
  const tab = f.spec.stations[style]; if (!tab) throw new Error(`the enclosure has no station table for style ${style}`);
  const edits = Array.isArray(op.stations) ? op.stations : [];
  if (!edits.length) throw new Error('set_enclosure_stations needs stations: [{ i, half_width_bottom_mm, ... }]');
  const { ref, wall: w0, clearance } = refOf(P, f), wall = Math.max(MIN_WALL, w0);
  const next = tab.map((r) => [...r]), touched = new Set(), log = [];
  for (const e of edits) {
    const i = Number(e.i);
    if (!Number.isInteger(i) || i < 0 || i >= next.length) throw new Error(`no station ${e.i}: the table has stations 0..${next.length - 1}`);
    for (const [name, c] of COLS) {
      if (!(name in e)) continue;
      const v = Number(e[name]);
      if (!Number.isFinite(v)) throw new Error(`station ${i}: ${name} must be a number (mm)`);
      if (c === 0) { next[i][0] = v; } else next[i][c] = v;
      touched.add(i);
    }
    if (!touched.has(i)) throw new Error(`station ${i}: nothing to change (use ${COLS.map((c) => c[0]).join(', ')})`);
  }
  const rows = next.map((r) => ({ x: coord(r[0], ref), hb: num(r[1]), ht: num(r[2]), yb: num(r[3]), yt: num(r[4]), rb: num(r[5]), rt: num(r[6]), zc: num(r[7], 0) }));
  rows.forEach((s, i) => {
    if (i && !(s.x > rows[i - 1].x)) throw new Error(`station ${i}: x must stay in order (${r2(s.x)} is not after ${r2(rows[i - 1].x)})`);
    if (!(s.hb > 0 && s.ht > 0)) throw new Error(`station ${i}: half widths must be positive`);
    if (!(s.yt - s.yb > 2 * wall)) throw new Error(`station ${i}: the height ${r2(s.yt - s.yb)} mm leaves no room inside ${wall} mm walls`);
    if (s.rb < 0 || s.rt < 0 || s.rb > Math.min(s.hb, (s.yt - s.yb) / 2) || s.rt > Math.min(s.ht, (s.yt - s.yb) / 2)) throw new Error(`station ${i}: a corner radius is larger than half the section`);
  });
  // the wall and the clearance around every part, along the segments next to an edited station (the rest was fine before)
  const lo = Math.min(...[...touched].map((i) => rows[Math.max(0, i - 1)].x)), hi = Math.max(...[...touched].map((i) => rows[Math.min(rows.length - 1, i + 1)].x));
  for (const c of (P.pcb && P.pcb.components) || []) {
    let b; try { b = componentBox(c); } catch (_) { continue; }
    const cc = clearance + (Number(c.clearanceExtra) || 0), x0 = Math.max(b[0] - cc, lo), x1 = Math.min(c.insert === 'rear' ? ref.xRear - wall : b[1] + cc, hi);
    for (let x = x0, n = 0; x <= x1 + 1e-6 && n < 400; x += Math.max((x1 - x0) / 20, 0.25), n++) {
      const p = profileAt(rows, x), need = cc + wall, half = Math.min(p.hb, p.ht), zext = Math.max(Math.abs(b[4] - p.zc), Math.abs(b[5] - p.zc));
      if (zext + need > half + 1e-6) throw new Error(`the section is too narrow at x = ${r2(x)} mm: part "${c.name}" reaches ${r2(zext)} mm from the centre line and needs ${r2(zext + need)} mm of half width (${cc} mm clearance + ${wall} mm wall), the table gives ${r2(half)} mm`);
      if (c.insert !== 'bottom' && p.yb + need > b[2] + 1e-6) throw new Error(`the section is too low at x = ${r2(x)} mm: part "${c.name}" starts at y = ${r2(b[2])} mm but the bottom wall plus clearance ends at ${r2(p.yb + need)} mm`);
      if (p.yt - need < b[3] - 1e-6) throw new Error(`the section is too short at x = ${r2(x)} mm: part "${c.name}" reaches y = ${r2(b[3])} mm but the top wall plus clearance starts at ${r2(p.yt - need)} mm`);
    }
  }
  f.spec.stations[style] = next;
  f.spec.stationsEdited = true; // design_enclosure rebuilds the table from the parts and replaces these edits
  log.push(`~ stations ${[...touched].sort((a, b) => a - b).join(', ')} of the ${style} section`);
  return log;
}
