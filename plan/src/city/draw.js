// Draws the city map in Plan's own colours: vector tiles onto canvases, and the names over them.

export const LAYERS = new Set(['landcover', 'park', 'water', 'waterway', 'building', 'transportation', 'transportation_name', 'place', 'water_name']);
/** Roads from small to large: [class, width in pixels at zoom 12, first zoom, the first zoom with an edge drawn round it]. */
const ROADS = [['path', 0.35, 15, 99], ['track', 0.45, 15, 99], ['service', 0.5, 14.5, 17], ['minor', 0.75, 13, 14.5], ['tertiary', 1.25, 11, 13], ['secondary', 1.7, 10, 12], ['primary', 2.2, 9, 11], ['trunk', 2.6, 7, 10], ['motorway', 2.9, 5, 10]];
const RANK = new Map(ROADS.map((r, i) => [r[0], i]));
export const widthAt = (cls, z) => { const r = ROADS[RANK.get(cls)]; return r ? r[1] * 1.42 ** (z - 12) : 0; };

/** One decoded tile onto a canvas context that is `size` pixels wide, for map zoom z. */
export function drawTile(x, T, size, z, C) {
  const path = (l, keep) => { const p = new (globalThis.Path2D)(), k = size / l.extent; let any = false; for (const f of l.list) { if (!keep(f)) continue; any = true; for (const r of f.g) { r.forEach((q, i) => (i ? p.lineTo(q[0] * k, q[1] * k) : p.moveTo(q[0] * k, q[1] * k))); if (f.t === 3) p.closePath(); } } return any ? p : null; };
  const fill = (name, col, keep = () => true) => { const p = T[name] && path(T[name], (f) => f.t === 3 && keep(f)); if (p) { x.fillStyle = col; x.fill(p, 'evenodd'); } };
  x.fillStyle = C.ground; x.fillRect(0, 0, size, size); x.lineJoin = x.lineCap = 'round';
  fill('landcover', C.green, (f) => /wood|grass|forest|park/.test(f.p.class || '')); fill('park', C.green); fill('water', C.water, (f) => f.p.brunnel !== 'tunnel'); if (z >= 14) fill('building', C.build);
  const w = T.waterway && path(T.waterway, (f) => f.t === 2 && f.p.brunnel !== 'tunnel' && (z > 12 || f.p.class === 'river')); if (w) { x.strokeStyle = C.water; x.lineWidth = Math.max(1, 1.2 * 1.3 ** (z - 12)); x.stroke(w); }
  const R = T.transportation; if (!R) return; const cls = (f) => (f.p.class === 'busway' || f.p.class === 'raceway' ? 'service' : f.p.class), sets = ROADS.map(([c, , from]) => (z >= from ? [path(R, (f) => f.t === 2 && cls(f) === c && f.p.brunnel !== 'tunnel' && !f.p.ramp), path(R, (f) => f.t === 2 && cls(f) === c && f.p.brunnel !== 'tunnel' && f.p.ramp)] : []));
  const rail = z >= 11 && path(R, (f) => f.t === 2 && /^(rail|transit)$/.test(f.p.class) && f.p.brunnel !== 'tunnel' && !f.p.service); if (rail) { x.strokeStyle = C.walk; x.lineWidth = z > 14 ? 1.6 : 1; x.setLineDash([5, 3]); x.stroke(rail); x.setLineDash([]); }
  const each = (f) => ROADS.forEach((r, i) => sets[i].forEach((p, ramp) => { if (p) f(p, Math.max(0.6, widthAt(r[0], z) * (ramp ? 0.55 : 1)), r); }));
  each((p, wd, [c, , , edge]) => { x.strokeStyle = c === 'path' ? C.walk : C.edge; if (z < edge) { if (c === 'path') x.setLineDash([2, 3]); x.lineWidth = RANK.get(c) > 3 ? wd + 0.8 : wd; if (RANK.get(c) > 4) x.strokeStyle = C.walk; x.stroke(p); x.setLineDash([]); } else { x.strokeStyle = RANK.get(c) > 4 && z < 15 ? C.walk : C.edge; x.lineWidth = wd + (z < 15.6 ? 1.4 : 2.2); x.stroke(p); } });
  each((p, wd, [, , , edge]) => { if (z < edge) return; x.strokeStyle = C.road; x.lineWidth = wd; x.stroke(p); });
}

/** Names worth showing at a zoom, the most important first: { text, at: [lat, lon] in tile terms, size, weight, tone, angle }. */
export function namesIn(T, z) {
  const out = [], K = { city: [0, 19, 5, 15], town: [1, 15, 9, 16], borough: [2, 13, 11, 16], suburb: [2, 13, 11, 17], quarter: [3, 12, 13, 18], village: [3, 12, 12, 17], neighbourhood: [4, 11.5, 13.4, 19], hamlet: [5, 11, 14, 18] };
  for (const f of T.place?.list || []) { const k = K[f.p.class], text = f.p['name:en'] || f.p.name_en || f.p['name:latin'] || f.p.name; if (!k || !text || z < k[2] || z > k[3] || f.t !== 1) continue; out.push({ kind: 'place', cls: f.p.class, text, e: T.place.extent, p: f.g[0][0], rank: k[0] * 100 + (f.p.rank || 50), size: k[1], tone: k[0] < 3 ? 'ink' : 'dim' }); }
  if (z >= 12.5) for (const f of T.water_name?.list || []) { const text = f.p['name:en'] || f.p.name_en || f.p['name:latin'] || f.p.name; if (text) { const q = f.g[0], p = q[q.length >> 1]; out.push({ kind: 'water', text, e: T.water_name.extent, p, rank: 350, size: 11.5, tone: 'dim' }); } }
  if (z >= 14) for (const f of T.transportation_name?.list || []) { const i = RANK.get(f.p.class), text = f.p['name:en'] || f.p.name_en || f.p['name:latin'] || f.p.name; if (!text || i === undefined || (z < 15 && i < 4) || (z < 16.4 && i < 3)) continue; let best = null; for (const r of f.g) { let len = 0; for (let k = 1; k < r.length; k++) len += Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1]); if (!best || len > best.len) best = { len, r }; } if (!best) continue; let s = best.len / 2, k = 1; for (; k < best.r.length - 1; k++) { const d = Math.hypot(best.r[k][0] - best.r[k - 1][0], best.r[k][1] - best.r[k - 1][1]); if (s <= d) break; s -= d; } const a = best.r[k - 1], b = best.r[k]; let g = Math.atan2(b[1] - a[1], b[0] - a[0]); if (g > Math.PI / 2) g -= Math.PI; if (g < -Math.PI / 2) g += Math.PI; out.push({ kind: 'road', text, e: T.transportation_name.extent, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len: best.len / T.transportation_name.extent, rank: 500 + (9 - i) * 10, size: 11, tone: 'ink', angle: g }); }
  return out;
}

/** Writes names where they do not run into each other or into the boxes in `taken`. */
export function drawNames(x, names, toXY, C, w, h, font, taken = []) {
  const used = taken.map((t) => [...t]); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; let n = 0;
  for (const q of names) { if (n > 90) break; const p = toXY(q.at); if (p[0] < -40 || p[1] < -20 || p[0] > w + 40 || p[1] > h + 20) continue; x.font = `${q.kind === 'place' && q.size > 12.5 ? 600 : 500} ${q.size}px ${font}`; const wd = x.measureText(q.text).width; if (q.kind === 'road' && q.len < wd * 0.9) continue; const c = q.angle ? Math.abs(Math.cos(q.angle)) : 1, s = q.angle ? Math.abs(Math.sin(q.angle)) : 0, bw = (wd * c + q.size * s) / 2 + 5, bh = (wd * s + q.size * 1.25 * c) / 2 + 3; if (used.some((u) => Math.abs(u[0] - p[0]) < u[2] + bw && Math.abs(u[1] - p[1]) < u[3] + bh)) continue; used.push([p[0], p[1], bw, bh]); n++; x.save(); x.translate(p[0], p[1]); if (q.angle) x.rotate(q.angle); x.lineWidth = 3.5; x.strokeStyle = q.kind === 'road' ? C.road : C.ground; x.globalAlpha = 0.9; x.strokeText(q.text, 0, 0); x.globalAlpha = 1; x.fillStyle = C[q.tone]; x.fillText(q.text, 0, 0); x.restore(); }
}
