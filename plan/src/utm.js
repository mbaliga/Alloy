// UTM on the WGS 84 earth, there and back (Krüger's series to the fourth order, good to a millimetre inside a zone). Surveyors hand over
// eastings and northings in it; EPSG calls the zones 32601 to 32660 north of the equator and 32701 to 32760 south of it.
const A = 6378137, F = 1 / 298.257223563, N = F / (2 - F), K0 = 0.9996, RAD = Math.PI / 180, R = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const TO = [N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3 + (41 / 180) * N ** 4, (13 / 48) * N ** 2 - (3 / 5) * N ** 3 + (557 / 1440) * N ** 4, (61 / 240) * N ** 3 - (103 / 140) * N ** 4, (49561 / 161280) * N ** 4];
const BACK = [N / 2 - (2 / 3) * N ** 2 + (37 / 96) * N ** 3 - (1 / 360) * N ** 4, (1 / 48) * N ** 2 + (1 / 15) * N ** 3 - (437 / 1440) * N ** 4, (17 / 480) * N ** 3 - (37 / 840) * N ** 4, (4397 / 161280) * N ** 4];
const LAT = [2 * N - (2 / 3) * N ** 2 - 2 * N ** 3 + (116 / 45) * N ** 4, (7 / 3) * N ** 2 - (8 / 5) * N ** 3 - (227 / 45) * N ** 4, (56 / 15) * N ** 3 - (136 / 35) * N ** 4, (4279 / 630) * N ** 4], E = Math.sqrt(F * (2 - F));
const sum = (c, x, y, s) => c.reduce((a, v, i) => { const k = 2 * (i + 1); return [a[0] + s * v * Math.sin(k * x) * Math.cosh(k * y), a[1] + s * v * Math.cos(k * x) * Math.sinh(k * y)]; }, [x, y]);

export const zoneOf = (lon) => ((Math.floor((lon + 180) / 6) % 60) + 60) % 60 + 1;
export const epsgOf = (zone, south) => (south ? 32700 : 32600) + zone;
const middle = (zone) => zone * 6 - 183;
/** [easting, northing] of a latitude and longitude. */
export function toUtm(lat, lon, zone = zoneOf(lon), south = lat < 0) {
  const f = lat * RAD, d = (lon - middle(zone)) * RAD, t = Math.sinh(Math.atanh(Math.sin(f)) - E * Math.atanh(E * Math.sin(f))), [xi, eta] = sum(TO, Math.atan2(t, Math.cos(d)), Math.atanh(Math.sin(d) / Math.hypot(1, t)), 1);
  return [500000 + K0 * R * eta, (south ? 1e7 : 0) + K0 * R * xi];
}
/** [latitude, longitude] of an easting and northing. */
export function fromUtm(east, north, zone, south) {
  const [xi, eta] = sum(BACK, (north - (south ? 1e7 : 0)) / (K0 * R), (east - 500000) / (K0 * R), -1), c = Math.asin(Math.sin(xi) / Math.cosh(eta));
  return [LAT.reduce((a, v, i) => a + v * Math.sin(2 * (i + 1) * c), c) / RAD, middle(zone) + Math.atan2(Math.sinh(eta), Math.cos(xi)) / RAD];
}
