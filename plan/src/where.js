// Where on earth: which side traffic keeps, and reading a place out of a link or a pair of numbers.
import { inRing } from './geo.js';

/**
 * Where traffic keeps left. Outlines are flat lists of latitude, longitude, drawn close to land borders (a few km at the towns that face
 * each other) and loosely over water. It is a starting guess the user can change. Boxes are [south, west, north, east], for islands.
 */
const LAND = [
  // Britain and Ireland; the Channel Islands
  [49.8, -6.7, 50.0, -3.5, 50.3, 0.3, 50.85, 1.2, 51.1, 1.5, 51.5, 1.7, 52.6, 2.1, 54, 1, 58, -1, 61, -0.5, 61, -2, 59.2, -7, 58.2, -9.5, 54, -11, 51, -11], [49.1, -2.75, 49.8, -2.75, 49.8, -2.05, 49.35, -1.98, 49.1, -1.97],
  // Pakistan, India, Nepal, Bhutan, Bangladesh, Sri Lanka, the Maldives, the Andamans
  [24.5, 61.4, 25.17, 61.61, 26.2, 61.9, 26.35, 62.2, 26.65, 63.2, 27.2, 63.2, 27.25, 62.8, 28.2, 62.75, 28.65, 62.55, 29.4, 61.35, 29.86, 60.9, 29.4, 62.5, 29.45, 64.1, 29.55, 65.0, 29.95, 66.3, 30.95, 66.38, 31.25, 66.8, 31.6, 67.7, 31.8, 68.5, 31.65, 69.2, 32.5, 69.3, 33.1, 69.5, 33.3, 70.2, 33.7, 70.2, 33.95, 69.9, 34.05, 70.4, 34.1, 71.07, 34.8, 71.15, 35.2, 71.55, 36.4, 71.25, 36.9, 73, 37.05, 74.6, 36.9, 75.2, 36, 76, 35.5, 77.8, 34.6, 78.3, 33.9, 78.8, 32.6, 79.3, 31.9, 78.75, 31.3, 78.9, 30.4, 80.2, 30.25, 81.1, 30.4, 81.4, 29.9, 82.3, 29.2, 83.6, 28.95, 84.2, 28.55, 84.9, 28.3, 85.4, 27.98, 85.95, 27.95, 86.3, 28.05, 86.9, 27.85, 87.9, 28.1, 88.5, 27.9, 88.8, 27.3, 88.78, 27.3, 88.95, 27.9, 89.3, 28.2, 90.3, 28.05, 91.3, 27.8, 91.65, 27.75, 92.2, 28.2, 93.2, 29, 94.5, 29.3, 95.5, 29.4, 96.2, 28.3, 97.35, 27.7, 97, 27.1, 96.2, 26.7, 95.2, 25.6, 94.65, 24.6, 94.5, 24.23, 94.29, 23.9, 94.15, 24, 93.4, 23, 93.35, 22, 92.95, 21.4, 92.55, 20.9, 92.33, 20.5, 92.35, 14.2, 93.6, 6.4, 94.3, 5.5, 80.6, -1.2, 73.6, -1.2, 72.5, 8, 71.5, 20, 66],
  // Thailand, Malaysia, Singapore, Brunei, Indonesia, Timor-Leste, New Guinea, the Solomons, Australia, New Zealand
  [6.3, 94.8, 6.5, 97.5, 8, 97.5, 9.6, 98.2, 9.97, 98.6, 10.8, 98.85, 11.8, 99.45, 13, 99.15, 14.2, 98.7, 15.3, 98.3, 16.4, 98.6, 16.7, 98.53, 17.8, 97.75, 18.5, 97.45, 19.6, 97.8, 19.75, 98.4, 20.1, 99, 20.15, 99.5, 20.44, 99.88, 20.4, 100.1, 20.26, 100.41, 20.1, 100.55, 19.55, 100.6, 19.55, 101.25, 18.4, 101.1, 17.6, 101, 17.9, 101.65, 18.1, 102.1, 17.96, 102.45, 17.92, 102.62, 17.885, 102.76, 18.3, 103.3, 18.375, 103.65, 18.2, 104, 17.4, 104.805, 16.55, 104.74, 15.9, 105.35, 15.65, 105.6, 15.3, 105.5, 14.9, 105.55, 14.35, 105.2, 14.4, 104, 14.4, 103, 14.1, 102.9, 13.7, 102.56, 13.3, 102.35, 12.9, 102.47, 12.3, 102.75, 11.65, 102.92, 11.5, 102.7, 9.5, 102.3, 8, 103.5, 5.5, 108.5, 7.6, 116.6, 7.4, 117.4, 6.2, 118.5, 5.2, 119.35, 4, 119.5, 4.3, 122, 4.9, 125, 5.2, 127.2, 2.5, 131, 1, 141, 0.2, 150, -3.5, 157, -5, 163, -9, 169, -12.6, 169, -12.6, 160, -17.5, 157, -27, 160, -27, 169, -32, 180, -48, 180, -53, 165, -48, 140, -40, 112, -20, 111, -12, 104, -12.5, 96, 0, 94.5],
  // Hong Kong; Macau
  [22.15, 113.82, 22.42, 113.87, 22.475, 113.97, 22.505, 114.03, 22.532, 114.1, 22.55, 114.17, 22.545, 114.23, 22.5, 114.45, 22.15, 114.45], [22.1, 113.55, 22.18, 113.53, 22.214, 113.53, 22.214, 113.6, 22.1, 113.6],
  // Japan
  [23.7, 122.7, 25.9, 122.9, 29, 128, 32, 128, 34.15, 129, 34.75, 129.25, 34.9, 129.8, 36, 131.2, 38, 134, 41, 138.5, 45.6, 140.7, 45.65, 142.1, 44.4, 145.3, 43.7, 145.4, 43.35, 145.9, 42.5, 146, 35, 142.5, 24, 142.9, 23.7, 131],
  // Kenya, Uganda, Tanzania, Zambia, Malawi, Mozambique, Zimbabwe, Botswana, Namibia, South Africa, Lesotho, Eswatini
  [-17.25, 11.5, -17.38, 14.2, -17.38, 18.4, -17.89, 19.7, -18, 21.4, -17.6, 23.3, -16.2, 22, -13, 22, -13, 24, -11, 24.1, -11.35, 24.6, -11.6, 25.3, -11.7, 26, -11.95, 26.7, -12.28, 27.3, -12.28, 27.85, -12.42, 28.15, -12.42, 28.34, -12.85, 28.62, -13.4, 29, -13.45, 29.7, -12.15, 29.8, -12.3, 29.3, -11.9, 28.6, -11, 28.5, -10.3, 28.64, -9.3, 28.6, -8.5, 28.9, -8.2, 30.75, -6.5, 29.6, -4.6, 29.4, -4.45, 29.7, -4.4, 30, -4, 30.4, -3.4, 30.6, -3, 30.75, -2.7, 30.47, -2.35, 30.6, -2.3, 30.83, -1.5, 30.84, -1.07, 30.47, -1.43, 30.05, -1.35, 29.6, -1, 29.57, -0.4, 29.6, 0.9, 29.95, 1.5, 30.8, 2.2, 31.3, 2.6, 30.78, 3.55, 30.85, 3.7, 31.6, 3.55, 31.95, 3.75, 33, 4.2, 34, 4.6, 35.5, 4.6, 36, 4.45, 36.9, 3.6, 38, 3.5, 39.4, 4.2, 40.8, 3.95, 41.9, 2.9, 41, -1.7, 41.5, -1.9, 42, -5, 41, -10.5, 41, -16, 41.2, -25, 36, -35, 32, -40, 20, -30, 12],
  // the Bahamas, the Turks and Caicos; Guyana and Suriname
  [27.5, -79.5, 25, -79.5, 23.5, -79.2, 22, -76.2, 20.7, -74, 20.9, -70.8, 24, -73, 27.5, -76], [8.55, -59.95, 8, -60, 7.1, -60.6, 6.1, -61.3, 5.2, -60.7, 4.5, -60.1, 3.4, -59.82, 1.8, -59.7, 1.3, -58.5, 1.9, -56.5, 2.4, -54.8, 3.6, -54.1, 5, -54.45, 5.6, -54.04, 6.5, -54, 8.9, -58.5],
].map((f) => { const r = []; for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]); return r; });
const ISLES = [
  [35.7, 14.1, 36.1, 14.6], [34.5, 32.2, 35.75, 34.65], [-20.6, 57.2, -19.5, 63.6], [-10.5, 46, -3.5, 56.5], [-41, -15, -7, -5], // Malta, Cyprus, Mauritius, the Seychelles, Saint Helena
  [17.6, -78.5, 18.6, -76], [19.2, -81.5, 19.8, -79.6], [17.6, -65.12, 18.8, -64.2], [18.14, -63.5, 18.65, -62.9], [16.65, -62.87, 17.43, -62.1], [16.9, -62, 17.75, -61.6], [15.2, -61.5, 15.65, -61.2], [11.95, -61.85, 14.12, -59.4], [10.03, -61.95, 11.4, -60.45], [32.1, -65, 32.5, -64.5], [-52.6, -61.6, -50.9, -57.5], // Jamaica to Trinidad, Bermuda, the Falklands
  [-3, 172.5, 4, 177], [-0.7, 166.7, -0.3, 167.1], [-11, 176, -5, 180], [-21.5, 176.5, -12, 180], [-21, -180, -15.5, -178], [-23, -176.5, -15.5, -173.5], [-14.1, -172.9, -13.3, -171.4], [-9.7, -172.7, -8.4, -171], [-19.3, -170.1, -18.8, -169.7], [-22.2, -166, -8.8, -157.2], [1.5, -160.6, 5, -157], [-25.2, -130.9, -23.8, -124.6], [-44.6, -177.2, -43.5, -175.7], // the Pacific
];

const inBox = (la, lo) => ([s, w, n, e]) => la >= s && la <= n && lo >= w && lo <= e, of = (s) => ({ preset: 'lanes', fits: true, place: s }), near = (preset, place, why) => ({ preset, fits: false, place, why });
/** Which of Plan's two sets of drivers to start with, the first line that holds the place. fits: made for traffic like that; if not, why says what is missing. Boxes are [south, west, north, east], a number is an outline of LAND. */
const DRIVERS = [
  [[2], { preset: 'mixed', fits: true, place: 'South Asia' }],
  [[0, 1, [49, -11, 61, 1.8]], of('Britain and Ireland')], [[6], of('Japan')], [[[-44, 112, -10.5, 154], [-48, 165.5, -34, 179.5]], of('Australia and New Zealand')], [[[1.15, 103.55, 1.48, 104.1]], of('Singapore')], [[[22.1, 113.5, 22.56, 114.5]], of('Hong Kong and Macau')],
  [[[-35.2, 16.4, -22, 33]], near('lanes', 'southern Africa', 'it has no minibus taxis')],
  [[3, [5.5, 92, 24.5, 109.5], [4.5, 116.8, 19.5, 127], [21.8, 119.9, 25.4, 122.1]], near('mixed', 'South-East Asia', 'it has more auto-rickshaws and fewer two-wheelers than most cities there')],
  [[[33, 124.5, 38.7, 131.9]], of('Korea')], [[[18, 73, 54, 135.1]], near('lanes', 'China and its neighbours', 'it has no electric two-wheelers')],
  [[[19, -17.5, 35.95, 34], [35.9, -2.2, 37.6, 11.6], [-35, -18, 19, 52]], near('lanes', 'Africa', 'it has few minibuses and motorcycles')],
  [[[34, -25, 72, 45], [62, -25, 67, -13]], of('Europe')], [[[32.6, -170, 84, -52], [24.4, -106.5, 32.6, -79.5], [18.8, -161, 22.3, -154]], of('the United States and Canada')],
  [[[-56, -118, 32.6, -34]], near('lanes', 'Latin America and the Caribbean', 'it has few buses and motorcycles')], [[[12, 34, 42, 63]], near('lanes', 'western Asia', 'it was made for European and North American streets')],
];
/** One line on the drivers an area opens with; says so when neither set is made for the place. */
export function driversNote(lat, lon) { const d = driversFor(lat, lon), nm = d.preset === 'mixed' ? 'Mixed, Indian city' : 'Keeps lanes', set = 'You can change it under Traffic.'; return d.fits ? `Drivers are set to “${nm}”, as in ${d.place}. ${set}` : `Plan has no set of drivers made for ${d.place || 'this part of the world'}. It uses “${nm}”: ${d.why}. ${set}`; }
export const driversFor = (lat, lon) => (DRIVERS.find(([where]) => where.some((w) => (typeof w === 'number' ? inRing([lat, lon], LAND[w]) : inBox(lat, lon)(w)))) || [0, near('lanes', '', 'it was made for European and North American streets')])[1];
export const keepsLeft = (lat, lon) => ISLES.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e) || LAND.some((r) => inRing([lat, lon], r));

/** A map link or two numbers to { at: [latitude, longitude], swapped }, or null. Links give latitude first. Of two bare numbers the first is the latitude unless only the other order fits. */
export function readPlace(text) {
  let t = String(text).trim(); if (/%[0-9a-f]{2}/i.test(t)) try { t = decodeURIComponent(t); } catch { /* not an address after all */ } const fits = (la, lo) => Math.abs(la) <= 84 && Math.abs(lo) <= 180;
  const link = t.match(/#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/) || t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/); if (link) return fits(+link[1], +link[2]) ? { at: [+link[1], +link[2]], swapped: false } : null;
  const pin = t.match(/[?&]mlat=(-?\d+(?:\.\d+)?)&(?:amp;)?mlon=(-?\d+(?:\.\d+)?)/); if (pin) return fits(+pin[1], +pin[2]) ? { at: [+pin[1], +pin[2]], swapped: false } : null;
  const D = '(\\d{1,3})\\s*[°º]\\s*(\\d{1,2}(?:\\.\\d+)?)\\s*[\'′’]\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:["″”]|\'\'|’’))?\\s*([NSEW])', dms = t.match(new RegExp(`${D}[\\s,;/+]*${D}`, 'i')); // 17°25'26.0"N 78°26'53.9"E, as maps write it under a pin
  if (dms) { const deg = (k) => (+dms[k] + dms[k + 1] / 60 + (dms[k + 2] || 0) / 3600) * (/[SW]/i.test(dms[k + 3]) ? -1 : 1), a = [deg(1), dms[4].toUpperCase()], b = [deg(5), dms[8].toUpperCase()], ns = [a, b].filter((q) => /[NS]/.test(q[1])), ew = [a, b].filter((q) => /[EW]/.test(q[1])); return ns.length === 1 && ew.length === 1 && dms[2] < 60 && dms[6] < 60 && fits(ns[0][0], ew[0][0]) ? { at: [ns[0][0], ew[0][0]].map((v) => Math.round(v * 1e6) / 1e6), swapped: false } : null; }
  const N = '(-?\\d{1,3}(?:\\.\\d+)?)\\s*°?\\s*([NSEW]?)', all = t.match(new RegExp(`^\\(?${N}[\\s,;/]+${N}\\)?$`, 'i')), m = all || t.match(/(?<![\d.])(-?\d{1,3}\.\d+)()\s*[, ]\s*(-?\d{1,3}\.\d+)()(?![\d.])/); if (!m) return null;
  const [p, q] = [m[2].toUpperCase(), m[4].toUpperCase()], a = +m[1] * (/[SW]/.test(p) ? -1 : 1), b = +m[3] * (/[SW]/.test(q) ? -1 : 1), told = /[EW]/.test(p) || /[NS]/.test(q);
  if (!told && fits(a, b)) return { at: [a, b], swapped: false }; return !/[NS]/.test(p) && !/[EW]/.test(q) && fits(b, a) ? { at: [b, a], swapped: !told } : null;
}
/** What to say when no place could be read from what was typed. */
export const placeHelp = (text) => (/(maps\.app\.goo\.gl|goo\.gl\/maps|\bosm\.org\/go\/|openstreetmap\.org\/go\/)/i.test(String(text)) ? 'That is a short link, and Plan cannot follow it. Open it, then copy the full address from the browser, or the two numbers of the place.' : 'Paste a map link or coordinates, like 17.4239, 78.4483.');
