// Map grids, there and back. A file's numbers become latitude and longitude on WGS 84, the earth GPS and OpenStreetMap use.
// Methods and constants are the EPSG register's (IOGP Guidance Note 7-2): 9807 Transverse Mercator, 9801/9802 Lambert conic, 9602/9603
// geocentric shift. Checked against the register's own worked examples and against PROJ in test/crs.test.mjs.
import { FileError } from './err.js';

const RAD = Math.PI / 180, WGS = { a: 6378137, rf: 298.257223563 };
/** Everest 1830 (1975 Definition) and the one published shift for Kalianpur 1975 (EPSG 1156). It is good to 22 m and no better. */
const EVEREST = { a: 6377299.151, rf: 300.8017255, shift: [295, 736, 257], err: 22 };

// India's state grids on WGS 84. Lambert: latitude and longitude of origin, two standard parallels. Transverse Mercator: the scale instead.
const d = (deg, min = 0) => deg + min / 60;
const STATES = {
  7756: ['Andhra Pradesh and Telangana', 16.25543298, 80.875, 13.75, 18.75], 7757: ['Arunachal Pradesh', 28.00157897, 94.5, 27, 29], 7758: ['Assam', 26.00257703, 92.75, d(24, 40), d(27, 20)],
  7759: ['Bihar', 25.87725247, 85.875, 24.625, 27.125], 7760: ['Delhi', 28.62510126, 77, 28.375, 28.875], 7761: ['Gujarat', 22.37807121, 71.375, d(20, 47.5), d(23, 57.5)], 7762: ['Haryana', 29.25226266, 76, d(28, 5), d(30, 25)],
  7763: ['Himachal Pradesh', 31.75183497, 77.375, 30.75, 32.75], 7764: ['Jammu and Kashmir', 34.75570874, 76.5, d(33, 5), d(36, 25)], 7765: ['Jharkhand', 23.62652682, 85.625, d(22, 32.5), d(24, 42.5)],
  7766: ['Madhya Pradesh', 24.00529821, 78.375, 22, 26], 7767: ['Maharashtra', 18.88015774, 76.75, 16.625, 21.125], 7768: ['Manipur', 24.75060911, 94, d(24, 5), d(25, 25)], 7769: ['Meghalaya', 25.62524747, 91.375, d(25, 12.5), d(26, 2.5)],
  7770: ['Nagaland', 26.12581974, 94.375, 25.375, 26.875], 7771: ['India Northeast', 25.63452135, 93.5, d(23, 2.5), d(28, 12.5)], 7772: ['Orissa', 20.25305174, 84.375, d(18, 35), d(21, 55)], 7773: ['Punjab', 31.00178226, 75.375, 30, 32],
  7774: ['Rajasthan', 26.88505546, 73.875, d(24, 17.5), d(29, 27.5)], 7775: ['Uttar Pradesh', 27.13270823, 80.875, 24.875, 29.375], 7776: ['Uttaranchal', 30.0017132, 79.375, 29, 31],
};
const STATES_TM = {
  7777: ['Andaman and Nicobar', 10.25, 93.25, 0.9999428], 7778: ['Chhattisgarh', 21, 82.25, 0.9998332], 7779: ['Goa', 15.375, 74, 0.9999913], 7780: ['Karnataka', 15.125, 76.375, 0.9998012], 7781: ['Kerala', 10.5, 76, 0.9999177],
  7782: ['Lakshadweep', 10, 73.125, 0.9999536], 7783: ['Mizoram', 23.125, 92.75, 0.9999821], 7784: ['Sikkim', 27.625, 88.5, 0.9999926], 7785: ['Tamil Nadu', 10.875, 78.375, 0.9997942], 7786: ['Tripura', 23.75, 91.75, 0.9999822], 7787: ['West Bengal', 24.375, 87.875, 0.9998584],
};
const ZONES = { 24378: ['I', 32.5, 68], 24379: ['IIa', 26, 74], 24380: ['IIb', 26, 90], 24381: ['IIIa', 19, 80], 24383: ['IVa', 12, 80] };

const utm = (zone, south, code, more = {}) => ({ code, name: `${more.shift ? 'Kalianpur 1975' : 'WGS 84'} / UTM ${zone}${south ? 'S' : 'N'}`, kind: 'tm', ...WGS, lat0: 0, lon0: zone * 6 - 183, k: 0.9996, fe: 500000, fn: south ? 1e7 : 0, ...more });
/** The grid behind an EPSG code, or null when Plan does not know it. */
export function fromEpsg(code) {
  code = Number(code); if (code === 4326 || code === 4979) return { code: 4326, name: 'Latitude and longitude, WGS 84', kind: 'geo', ...WGS };
  if (code === 4146) return { code, name: 'Latitude and longitude, Kalianpur 1975', kind: 'geo', ...EVEREST };
  if (code === 3857 || code === 900913 || code === 3785) return { code: 3857, name: 'Web Mercator', kind: 'web', ...WGS };
  if (code > 32600 && code <= 32660) return utm(code - 32600, false, code); if (code > 32700 && code <= 32760) return utm(code - 32700, true, code);
  if (code >= 24342 && code <= 24347) return utm(code - 24300, false, code, EVEREST);
  if (code === 7755) return { code, name: 'WGS 84 / India NSF LCC', kind: 'lcc2', ...WGS, lat0: 24, lon0: 80, sp1: 12.472955, sp2: 35 + 10 / 60 + 22.096 / 3600, fe: 4e6, fn: 4e6 };
  if (STATES[code]) { const [n, lat0, lon0, sp1, sp2] = STATES[code]; return { code, name: `WGS 84 / ${n}`, kind: 'lcc2', ...WGS, lat0, lon0, sp1, sp2, fe: 1e6, fn: 1e6 }; }
  if (STATES_TM[code]) { const [n, lat0, lon0, k] = STATES_TM[code]; return { code, name: `WGS 84 / ${n}`, kind: 'tm', ...WGS, lat0, lon0, k, fe: 1e6, fn: 1e6 }; }
  if (ZONES[code]) { const [n, lat0, lon0] = ZONES[code]; return { code, name: `Kalianpur 1975 / India zone ${n}`, kind: 'lcc1', ...EVEREST, lat0, lon0, k: 0.99878641, fe: 2743195.5, fn: 914398.5 }; }
  return null;
}
/** The grids a survey of this place is likely to be in, the likeliest first. */
export function likelyGrids(lat, lon) {
  const z = Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1)), south = lat < 0, base = south ? 32700 : 32600, out = [base + z], edge = (lon + 180) / 6 - (z - 1); if (edge < 0.25 && z > 1) out.push(base + z - 1); if (edge > 0.75 && z < 60) out.push(base + z + 1);
  if (lat > 6 && lat < 37.5 && lon > 68 && lon < 97.5) {
    const near = (t) => Object.entries(t).map(([c, v]) => [Number(c), Math.hypot(v[1] - lat, v[2] - lon)]).sort((a, b) => a[1] - b[1]), all = near({ ...STATES, ...STATES_TM }).filter((q) => q[1] < 6).slice(0, 6).map((q) => q[0]);
    out.push(...all, 7755); if (z >= 42 && z <= 47) out.push(24300 + z); out.push(lat < 15 ? 24383 : lat < 21 ? 24381 : lat < 28 ? (lon < 82 ? 24379 : 24380) : 24378);
  }
  out.push(3857); return [...new Set(out)].map(fromEpsg).filter(Boolean);
}

/** Turns a grid's numbers into WGS 84 degrees and back: { to(lat, lon) -> [e, n], from(e, n) -> [lat, lon] }. */
export function grid(g) {
  const u = g.unit || 1, P = KIND[g.kind](g), S = g.shift ? shifter(g) : null;
  return {
    to(lat, lon) { if (S) [lat, lon] = S.out(lat, lon); const [e, n] = P.to(lat, lon); return g.kind === 'geo' ? [e, n] : [e / u, n / u]; },
    from(e, n) { const q = g.kind === 'geo' ? P.from(e, n) : P.from(e * u, n * u); return S ? S.back(...q) : q; },
  };
}
const ecc = (g) => { const f = g.rf ? 1 / g.rf : 0; return { f, e2: f * (2 - f), e: Math.sqrt(f * (2 - f)) }; };
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const KIND = {
  geo: () => ({ to: (lat, lon) => [lon, lat], from: (x, y) => [y, x] }),
  web: ({ a }) => ({ to: (lat, lon) => [a * lon * RAD, a * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))], from: (x, y) => [(2 * Math.atan(Math.exp(y / a)) - Math.PI / 2) / RAD, x / a / RAD] }),
  /** Krüger's series to the fourth power: under a millimetre within ten degrees of the middle line. */
  tm(g) {
    const { f, e } = ecc(g), n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, B = (g.a / (1 + n)) * (1 + n2 / 4 + n4 / 64);
    const h = [n / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4, (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4, (61 / 240) * n3 - (103 / 140) * n4, (49561 / 161280) * n4];
    const hi = [n / 2 - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4, (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4, (17 / 480) * n3 - (37 / 840) * n4, (4397 / 161280) * n4];
    const iso = (p) => Math.asinh(Math.tan(p)) - e * Math.atanh(e * Math.sin(p)), arc = (lat) => { const b = Math.atan(Math.sinh(iso(lat * RAD))); let x = b; h.forEach((c, i) => { x += c * Math.sin(2 * (i + 1) * b); }); return B * x; }, M0 = g.lat0 ? arc(g.lat0) : 0;
    return {
      to(lat, lon) { const Q = iso(lat * RAD), b = Math.atan(Math.sinh(Q)), dl = wrap(lon - g.lon0) * RAD, eta0 = Math.atanh(Math.cos(b) * Math.sin(dl)), xi0 = Math.asin(Math.max(-1, Math.min(1, Math.sin(b) * Math.cosh(eta0)))); let xi = xi0, eta = eta0; h.forEach((c, i) => { const m = 2 * (i + 1); xi += c * Math.sin(m * xi0) * Math.cosh(m * eta0); eta += c * Math.cos(m * xi0) * Math.sinh(m * eta0); }); return [g.fe + g.k * B * eta, g.fn + g.k * (B * xi - M0)]; },
      from(E, N) { const eta = (E - g.fe) / (B * g.k), xi = (N - g.fn + g.k * M0) / (B * g.k); let xi0 = xi, eta0 = eta; hi.forEach((c, i) => { const m = 2 * (i + 1); xi0 -= c * Math.sin(m * xi) * Math.cosh(m * eta); eta0 -= c * Math.cos(m * xi) * Math.sinh(m * eta); }); const b = Math.asin(Math.sin(xi0) / Math.cosh(eta0)), Q0 = Math.asinh(Math.tan(b)); let Q = Q0; for (let i = 0; i < 8; i++) Q = Q0 + e * Math.atanh(e * Math.tanh(Q)); return [Math.atan(Math.sinh(Q)) / RAD, wrap(g.lon0 + Math.asin(Math.max(-1, Math.min(1, Math.tanh(eta0) / Math.cos(b)))) / RAD)]; },
    };
  },
  lcc1: (g) => cone(g), lcc2: (g) => cone(g),
};
function cone(g) {
  const { e, e2 } = ecc(g), T = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2), M = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2), p0 = g.lat0 * RAD; let n, F, rF;
  if (g.kind === 'lcc1') { n = Math.sin(p0); F = M(p0) / (n * T(p0) ** n); rF = g.a * F * T(p0) ** n * g.k; } else { const p1 = g.sp1 * RAD, p2 = g.sp2 * RAD; n = Math.abs(p1 - p2) < 1e-10 ? Math.sin(p1) : (Math.log(M(p1)) - Math.log(M(p2))) / (Math.log(T(p1)) - Math.log(T(p2))); F = M(p1) / (n * T(p1) ** n); rF = g.a * F * T(p0) ** n; }
  const k = g.kind === 'lcc1' ? g.k : g.k || 1; if (g.kind === 'lcc2') rF *= k;
  return {
    to(lat, lon) { const r = g.a * F * T(lat * RAD) ** n * k, th = n * wrap(lon - g.lon0) * RAD; return [g.fe + r * Math.sin(th), g.fn + rF - r * Math.cos(th)]; },
    from(E, N) { const x = E - g.fe, y = rF - (N - g.fn), s = Math.sign(n), r = s * Math.hypot(x, y), t = (r / (g.a * F * k)) ** (1 / n), th = Math.atan2(s * x, s * y); let p = Math.PI / 2 - 2 * Math.atan(t); for (let i = 0; i < 10; i++) p = Math.PI / 2 - 2 * Math.atan(t * ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2)); return [p / RAD, wrap(th / n / RAD + g.lon0)]; },
  };
}
/** Between a grid's own earth and WGS 84, through the centre of the earth. Three numbers move it; seven also turn and scale it. */
function shifter(g) {
  const xyz = (q, lat, lon) => { const { e2 } = ecc(q), p = lat * RAD, l = lon * RAD, N = q.a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); return [N * Math.cos(p) * Math.cos(l), N * Math.cos(p) * Math.sin(l), N * (1 - e2) * Math.sin(p)]; };
  const geo = (q, [X, Y, Z]) => { const { e2 } = ecc(q), r = Math.hypot(X, Y); let p = Math.atan2(Z, r * (1 - e2)); for (let i = 0; i < 8; i++) { const N = q.a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); p = Math.atan2(Z + e2 * N * Math.sin(p), r); } return [p / RAD, Math.atan2(Y, X) / RAD]; };
  const [dx, dy, dz, rx = 0, ry = 0, rz = 0, s = 0] = g.shift, as = RAD / 3600, [a, b, c] = [rx * as, ry * as, rz * as], m = 1 + s * 1e-6; // position vector turns, as WKT's TOWGS84 has them
  const go = ([X, Y, Z]) => [m * (X - c * Y + b * Z) + dx, m * (c * X + Y - a * Z) + dy, m * (-b * X + a * Y + Z) + dz], undo = ([X, Y, Z]) => { const x = (X - dx) / m, y = (Y - dy) / m, z = (Z - dz) / m; return [x + c * y - b * z, -c * x + y + a * z, b * x - a * y + z]; };
  return { back: (lat, lon) => geo(WGS, go(xyz(g, lat, lon))), out: (lat, lon) => geo(g, undo(xyz(WGS, lat, lon))) };
}

/** Reads a coordinate system written as text, as in a shapefile's .prj. Throws a sentence when Plan cannot use it. */
export function fromWkt(text) {
  const t = String(text).trim().slice(0, 20000), own = /AUTHORITY\s*\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]\s*\]\s*$/i.exec(t) || /ID\s*\[\s*"EPSG"\s*,\s*(\d+)\s*\]\s*\]\s*$/i.exec(t), E = own && fromEpsg(own[1]); if (E) return E; if (/^\s*(?:EPSG:)?(\d{4,6})\s*$/i.test(t)) return fromEpsg(t.match(/\d+/)[0]);
  const W = wkt(t); if (!W) throw new FileError('The file says which map grid it uses, but not in a way Plan can read.');
  const all = (n, name, out = []) => { if (n.k === name) out.push(n); for (const c of n.v) if (c?.k) all(c, name, out); return out; }, one = (...names) => { for (const n of names) { const f = all(W, n)[0]; if (f) return f; } return null; };
  const root = one('PROJCS', 'PROJCRS', 'PROJECTEDCRS'), geog = one('GEOGCS', 'GEOGCRS', 'GEODCRS', 'BASEGEOGCRS', 'BASEGEODCRS'), name = String((root || geog || W).v[0] || 'unnamed').replace(/_/g, ' '), sph = one('SPHEROID', 'ELLIPSOID'), dat = one('DATUM', 'ENSEMBLE'); if (!sph && !geog) throw new FileError('The file has a grid of its own that says nothing about where on earth it is.');
  const a = Number(sph?.v[1]) || WGS.a, rf = Number(sph?.v[2]) || 0, ell = { a, rf }, dn = String(dat?.v[0] || '').toLowerCase(), tw = one('TOWGS84'); let shift = null, err = 0; const like84 = Math.abs(a - WGS.a) < 1 && Math.abs(rf - WGS.rf) < 0.01;
  if (tw && tw.v.slice(0, 7).some((v) => Number(v))) { shift = tw.v.slice(0, 7).map(Number); err = 10; } else if (/kalianpur.?1975/.test(dn) || Math.abs(a - EVEREST.a) < 0.01) { shift = EVEREST.shift; err = EVEREST.err; } else if (!like84) throw new FileError(`This file uses ${name}, measured from an older earth model. Plan does not know how it sits against GPS. Ask for the file in WGS 84.`);
  if (!root) return { name, kind: 'geo', ...ell, ...(shift ? { shift, err } : {}) };
  const guess = /WGS[ _]?(?:19)?84.*UTM[ _]*zone[ _]*(\d+)[ _]*([NS])/i.exec(String(root.v[0])); if (guess && like84) return utm(+guess[1], /s/i.test(guess[2]), (/s/i.test(guess[2]) ? 32700 : 32600) + +guess[1]);
  const how = String(one('PROJECTION', 'METHOD')?.v[0] || '').toLowerCase().replace(/[^a-z0-9]+/g, '_'), par = {}; for (const p of all(root, 'PARAMETER')) par[String(p.v[0]).toLowerCase().replace(/[^a-z0-9]+/g, '_')] = Number(p.v[1]);
  const pick = (d0, ...k) => { for (const q of k) if (Number.isFinite(par[q])) return par[q]; return d0; }, U = root.v.filter((q) => q?.k === 'UNIT' || q?.k === 'LENGTHUNIT').at(-1) || all(root, 'LENGTHUNIT')[0], unit = Number(U?.v[1]) || 1, fe = pick(0, 'false_easting', 'easting_at_false_origin') * unit, fn = pick(0, 'false_northing', 'northing_at_false_origin') * unit;
  const base = { name, ...ell, unit: unit === 1 ? undefined : unit, fe, fn, lat0: pick(0, 'latitude_of_origin', 'latitude_of_center', 'latitude_of_natural_origin', 'latitude_of_false_origin'), lon0: pick(0, 'central_meridian', 'longitude_of_center', 'longitude_of_natural_origin', 'longitude_of_false_origin'), k: pick(1, 'scale_factor', 'scale_factor_at_natural_origin'), ...(shift ? { shift, err } : {}) };
  if (/mercator_auxiliary|popular_visualisation|pseudo_mercator/.test(how + name.toLowerCase().replace(/[^a-z0-9]+/g, '_'))) return fromEpsg(3857); if (/transverse_mercator|gauss_kruger/.test(how)) return { ...base, kind: 'tm' };
  if (/lambert_con/.test(how)) { const sp1 = pick(NaN, 'standard_parallel_1', 'latitude_of_1st_standard_parallel'), sp2 = pick(NaN, 'standard_parallel_2', 'latitude_of_2nd_standard_parallel'); return Number.isFinite(sp2) ? { ...base, kind: 'lcc2', sp1, sp2 } : { ...base, kind: 'lcc1', lat0: base.lat0 || sp1 }; }
  throw new FileError(`This file uses the grid ${name}, which Plan does not know. Ask for it in WGS 84, UTM or latitude and longitude.`);
}
/** WKT as a tree: { k: KEYWORD, v: [text | number | node] }. */
function wkt(s) {
  let i = 0, deep = 0; const ws = () => { while (/\s/.test(s[i] || '')) i++; };
  const node = () => { ws(); const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i, i + 64)); if (!m) return null; i += m[0].length; ws(); if (s[i] !== '[' && s[i] !== '(') return m[0]; if (++deep > 30) return null; i++; const v = []; for (;;) { ws(); if (i >= s.length) return null; if (s[i] === ']' || s[i] === ')') { i++; break; } if (s[i] === ',') { i++; continue; } if (s[i] === '"') { const e = s.indexOf('"', i + 1); if (e < 0) return null; v.push(s.slice(i + 1, e)); i = e + 1; continue; } const q = /^[-+0-9.eE]+/.exec(s.slice(i, i + 40)); if (q) { v.push(Number(q[0])); i += q[0].length; continue; } const n = node(); if (n == null) return null; v.push(n); } deep--; return { k: m[0].toUpperCase(), v }; };
  const r = node(); return r?.k ? r : null;
}
