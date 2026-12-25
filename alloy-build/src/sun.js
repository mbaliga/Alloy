// Where the sun is (NOAA's equations: about 0.01° for the years 1950 to 2050, before refraction) and what it reaches.
import { massMesh } from './land.js';
const R = Math.PI / 180;
/** date: { y, m, d }, hour: local clock time in hours, site: { lat, lon, tz }. Returns altitude and azimuth in degrees (azimuth clockwise from north). */
export function sunAt({ y, m, d }, hour, { lat, lon, tz }) {
  const jd = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 + (hour - tz) / 24, T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360, M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * R) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * R) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * R) * 0.000289;
  const om = 125.04 - 1934.136 * T, lam = L0 + C - 0.00569 - 0.00478 * Math.sin(om * R), eps = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om * R);
  const dec = Math.asin(Math.sin(eps * R) * Math.sin(lam * R)) / R, v = Math.tan(eps * R / 2) ** 2;
  const eot = 4 / R * (v * Math.sin(2 * L0 * R) - 2 * e * Math.sin(M * R) + 4 * e * v * Math.sin(M * R) * Math.cos(2 * L0 * R) - 0.5 * v * v * Math.sin(4 * L0 * R) - 1.25 * e * e * Math.sin(2 * M * R));
  const st = ((hour * 60 + eot + 4 * lon - 60 * tz) % 1440 + 1440) % 1440, ha = st / 4 - 180;
  const cz = Math.sin(lat * R) * Math.sin(dec * R) + Math.cos(lat * R) * Math.cos(dec * R) * Math.cos(ha * R), alt = 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / R;
  const az = (Math.atan2(Math.sin(ha * R), Math.cos(ha * R) * Math.sin(lat * R) - Math.tan(dec * R) * Math.cos(lat * R)) / R + 180 + 360) % 360;
  return { altitude: alt, azimuth: az, declination: dec };
}
/** Direction to the sun in the building's axes (x, y on plan, z up). north = degrees the north arrow is turned clockwise from +Y. */
export function sunVector(s, north = 0) { const a = (s.azimuth + north) * R, h = s.altitude * R; return [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)]; }
/** Sunrise and sunset in clock hours, or null when the sun stays up or down all day. */
export function daylight(date, site) {
  const up = (h) => sunAt(date, h, site).altitude + 0.833; let rise = null, set = null; // 0.833: refraction and the sun's radius
  for (let h = 0; h < 24; h += 0.25) { const a = up(h), b = up(h + 0.25); if (a < 0 === b < 0) continue; let lo = h, hi = h + 0.25; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (up(m) < 0 === a < 0) lo = m; else hi = m; } if (a < 0) rise = lo; else set = lo; }
  return rise == null || set == null ? null : { rise, set };
}
/** A ray test against the building: hit(origin, direction, skip ids) -> true when something is in the way. */
export function shadower(bodies) {
  const B = bodies.filter((b) => b.role !== 'glass').map((b) => ({ id: b.id, min: b.bbox.min, max: b.bbox.max, p: b.mesh.pos, t: b.mesh.idx }));
  return (o, d, skip) => {
    for (const b of B) {
      if (skip && skip.has(b.id)) continue; let t0 = 0, t1 = Infinity, miss = false;
      for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-9) { if (o[k] < b.min[k] || o[k] > b.max[k]) { miss = true; break; } continue; } let a = (b.min[k] - o[k]) / d[k], c = (b.max[k] - o[k]) / d[k]; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t1 < t0) { miss = true; break; } }
      if (miss) continue; const { p, t } = b;
      for (let i = 0; i < t.length; i += 3) {
        const A = t[i] * 3, C = t[i + 1] * 3, D = t[i + 2] * 3, e1x = p[C] - p[A], e1y = p[C + 1] - p[A + 1], e1z = p[C + 2] - p[A + 2], e2x = p[D] - p[A], e2y = p[D + 1] - p[A + 1], e2z = p[D + 2] - p[A + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
        const sx = o[0] - p[A], sy = o[1] - p[A + 1], sz = o[2] - p[A + 2], u = (sx * px + sy * py + sz * pz) / det; if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
        if ((e2x * qx + e2y * qy + e2z * qz) / det > 1) return true;
      }
    }
    return false;
  };
}
/** All that casts a shadow here: the building and the neighbours of its site. */
export const casters = (model, bodies) => [...bodies, ...(model.land?.neighbours || []).map(massMesh)];
/** Hours of direct sun on each outside window over one day: nine points on the glass, every `step` minutes. The building shades itself, and so do the neighbours of its site. */
export function sunHours(model, bodies, date, step = 10) {
  const day = daylight(date, model.doc.site) || { rise: 0, set: 0 }, hit = shadower(casters(model, bodies)), out = [];
  const glass = model.items.flatMap((o) => { // windows, sliding doors, and each room's stretch of a glass wall
    if ((o.type === 'window' || o.type === 'door' && o.kind === 'sliding') && o.out) return [{ ...o, room: (o.rooms.find(Boolean) || {}).name }];
    if (o.type === 'wall' && o.kind === 'curtain') return [...o.rooms].map(([r, k]) => { const a = o.path.at(o.len * k.s0).p, b = o.path.at(o.len * k.s1).p, q = o.path.at(o.len * (k.s0 + k.s1) / 2), w = Math.hypot(b[0] - a[0], b[1] - a[1]); return { id: o.id, lv: o.lv, c: q.p, u: q.u, n: q.n, out: k.out, w: o.path.arc ? w * 0.5 : w, h: o.h, z0: o.z0, room: r.name }; }); return []; });
  for (const o of glass) {
    const n = [o.n[0] * o.out, o.n[1] * o.out], u = o.u, skip = new Set([o.id]); let hours = 0;
    for (let h = day.rise + step / 120; h < day.set; h += step / 60) {
      const v = sunVector(sunAt(date, h, model.doc.site), model.doc.site.north); if (v[2] <= 0 || v[0] * n[0] + v[1] * n[1] <= 0) continue; let lit = 0;
      for (const i of [-0.35, 0, 0.35]) for (const j of [0.15, 0.5, 0.85]) if (!hit([o.c[0] + u[0] * o.w * i + n[0] * 8, o.c[1] + u[1] * o.w * i + n[1] * 8, o.z0 + o.h * j], v, skip)) lit++;
      hours += lit / 9 * step / 60;
    }
    out.push({ id: o.id, room: o.room || '', level: o.lv.name, hours, pane: { n: [n[0], n[1], 0], at: [-0.35, 0, 0.35].flatMap((i) => [0.15, 0.5, 0.85].map((j) => [o.c[0] + u[0] * o.w * i + n[0] * 8, o.c[1] + u[1] * o.w * i + n[1] * 8, o.z0 + o.h * j])) } }); // pane: which way the glass faces and nine points on it, for the light of the night
  }
  return out;
}
