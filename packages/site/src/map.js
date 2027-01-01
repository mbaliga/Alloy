// Where a site is on the earth. A site is drawn in its own metres, x to the right and y up the page. `frame` says where that sheet lies on a
// map: a named grid (EPSG code), the place of the sheet's 0,0 on it, the turn from map north, and the height its 0 stands for.

const RAD = Math.PI / 180, A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), E = Math.sqrt(E2), N3 = F / (2 - F), K0 = 0.9996;
// Krüger's series to the third power of n: under a millimetre within a UTM zone (Karney 2011, equations 35 and 36, cut short)
const RA = A / (1 + N3) * (1 + N3 ** 2 / 4 + N3 ** 4 / 64), AL = [N3 / 2 - 2 * N3 ** 2 / 3 + 5 * N3 ** 3 / 16, 13 * N3 ** 2 / 48 - 3 * N3 ** 3 / 5, 61 * N3 ** 3 / 240], BE = [N3 / 2 - 2 * N3 ** 2 / 3 + 37 * N3 ** 3 / 96, N3 ** 2 / 48 + N3 ** 3 / 15, 17 * N3 ** 3 / 480];

/** The grids we can calculate: WGS 84 / UTM, north (326zz) and south (327zz). Null for any other code. */
export function utmOf(epsg) { const h = Math.floor(epsg / 100), zone = epsg % 100; return (h === 326 || h === 327) && zone >= 1 && zone <= 60 ? { zone, south: h === 327, lon0: zone * 6 - 183 } : null; }
export const epsgAt = (lat, lon) => (lat < 0 ? 32700 : 32600) + Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1));

/** Latitude and longitude to [easting, northing] in metres. */
export function toGrid(epsg, lat, lon) {
  const u = utmOf(epsg); if (!u) return null; const s = Math.sin(lat * RAD), t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s)), l = (lon - u.lon0) * RAD, x = Math.atan2(t, Math.cos(l)), y = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l))); let xi = x, eta = y;
  AL.forEach((a, i) => { const j = 2 * (i + 1); xi += a * Math.sin(j * x) * Math.cosh(j * y); eta += a * Math.cos(j * x) * Math.sinh(j * y); }); return [500000 + K0 * RA * eta, (u.south ? 1e7 : 0) + K0 * RA * xi];
}
/** [easting, northing] to [latitude, longitude]. */
export function fromGrid(epsg, e, n) {
  const u = utmOf(epsg); if (!u) return null; const xi = (n - (u.south ? 1e7 : 0)) / (K0 * RA), eta = (e - 500000) / (K0 * RA); let x = xi, y = eta;
  BE.forEach((b, i) => { const j = 2 * (i + 1); x -= b * Math.sin(j * xi) * Math.cosh(j * eta); y -= b * Math.cos(j * xi) * Math.sinh(j * eta); });
  const t0 = Math.sin(x) / Math.hypot(Math.sinh(y), Math.cos(x)); let t = t0; // the latitude whose conformal one this is, by Newton's method
  for (let i = 0; i < 6; i++) { const g = Math.hypot(1, t), sg = Math.sinh(E * Math.atanh(E * t / g)), t1 = t * Math.hypot(1, sg) - sg * g, d = (t0 - t1) / Math.hypot(1, t1) * (1 + (1 - E2) * t * t) / ((1 - E2) * g); t += d; if (Math.abs(d) < 1e-14) break; }
  return [Math.atan(t) / RAD, u.lon0 + Math.atan2(Math.sinh(y), Math.cos(x)) / RAD];
}

/** A point of the sheet on the map grid, and back. `north` is where map north lies on the sheet, in degrees clockwise from straight up. */
export function toMap(frame, [x, y]) { const a = frame.north * RAD, c = Math.cos(a), s = Math.sin(a); return [frame.e + x * c - y * s, frame.n + x * s + y * c]; }
export function toSheet(frame, [e, n]) { const a = frame.north * RAD, c = Math.cos(a), s = Math.sin(a), u = e - frame.e, v = n - frame.n; return [u * c + v * s, -u * s + v * c]; }
/** A frame for a sheet whose 0,0 is at a latitude and longitude. `north` is true north on the sheet; the grid's own north differs a little, and that is allowed for. */
export function frameAt(lat, lon, { north = 0, height = 0, datum = '', epsg = epsgAt(lat, lon) } = {}) {
  const [e, n] = toGrid(epsg, lat, lon), [e2, n2] = toGrid(epsg, lat + 0.001, lon), turn = Math.atan2(e2 - e, n2 - n) / RAD; return { epsg, e, n, north: north - turn, height, datum };
}
