// The city search. It runs on a list kept with the app, so what someone types is sent nowhere.
/** Letters without accents, in lower case, so that "Sao Paulo" finds São Paulo. */
export const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[øö]/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ı/g, 'i').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const lands = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null, landOf = (cc) => { try { return (cc && lands?.of(cc)) || cc || ''; } catch { return cc; } };

/** Old and short names that the map leaves out, by country and name. They go to the largest place so called. */
const ALSO = {
  IN: { Chennai: 'Madras', Prayagraj: 'Allahabad', Visakhapatnam: 'Vizag|Waltair', Thiruvananthapuram: 'Trivandrum', Vadodara: 'Baroda', Kochi: 'Cochin', Pune: 'Poona', Mysuru: 'Mysore', Mangaluru: 'Mangalore', Kozhikode: 'Calicut', Gurugram: 'Gurgaon', Puducherry: 'Pondicherry', Tiruchirappalli: 'Trichy', Varanasi: 'Benares|Banaras', Thoothukudi: 'Tuticorin', Belagavi: 'Belgaum', Hubballi: 'Hubli', Kollam: 'Quilon', Alappuzha: 'Alleppey', Thrissur: 'Trichur', Kalaburagi: 'Gulbarga', Shivamogga: 'Shimoga', Ballari: 'Bellary', Vijayapura: 'Bijapur', Tumakuru: 'Tumkur', Coimbatore: 'Kovai', Shimla: 'Simla', Kanpur: 'Cawnpore' },
  VN: { 'Ho Chi Minh City': 'Saigon|HCMC' }, US: { 'New York': 'NYC|New York City', 'Los Angeles': 'LA', 'San Francisco': 'SF', Washington: 'Washington DC|DC' }, MM: { Yangon: 'Rangoon' }, CN: { Beijing: 'Peking', Guangzhou: 'Canton' }, BD: { Dhaka: 'Dacca', Chattogram: 'Chittagong' }, UA: { Kyiv: 'Kiev' }, RU: { 'Saint Petersburg': 'Leningrad|St Petersburg' }, MY: { 'Kuala Lumpur': 'KL' }, TR: { Istanbul: 'Constantinople', 'İstanbul': 'Constantinople' }, KZ: { Almaty: 'Alma-Ata' },
};
/** The list as text to an index, the largest places first. */
export function readCities(text) {
  const lines = text.split('\n'), regions = lines[1].split('|'), list = [], given = new Set();
  for (let i = 2; i < lines.length; i++) { const q = lines[i].split('\t'); if (q.length < 7) continue; const more = ALSO[q[2]], also = more && Object.hasOwn(more, q[0]) && !given.has(q[2] + q[0]) ? more[q[0]].split('|') : []; given.add(q[2] + q[0]); const keys = [q[0], ...(q[1] ? q[1].split('|') : []), ...also].map(fold); list.push({ name: q[0], keys, cc: q[2], region: q[3] === '' ? '' : regions[+q[3]], at: [+q[4], +q[5]], people: q[6] ? +q[6] * 100 : 0 }); }
  return list;
}
export const whereIs = (c) => [c.region && fold(c.region) !== fold(c.name) ? c.region : '', landOf(c.cc)].filter(Boolean).join(', ');

/**
 * The best matches for what was typed: "hyd", "bangalore", "hyderabad pakistan", "paris, texas". The first words name the place; words that
 * are left may name its region or country. A slip of one letter is forgiven when nothing else fits.
 */
export function findCities(list, typed, max = 7) {
  const words = fold(typed).split(' ').filter(Boolean); if (!words.length) return []; const out = [];
  const place = (c, w) => { const r = fold(c.region || ''), l = fold(landOf(c.cc)), cc = c.cc.toLowerCase(); return w.every((q) => q === cc || r.split(' ').some((x) => x.startsWith(q)) || l.split(' ').some((x) => x.startsWith(q)) || (q === 'uk' && cc === 'gb') || (q === 'usa' && cc === 'us')); };
  const size = (c) => Math.log10(c.people + 300);
  for (const c of list) {
    let best = 0; for (let n = words.length; n > 0 && !best; n--) { const q = words.slice(0, n).join(' '), rest = words.slice(n); for (const k of c.keys) { const s = k === q ? 3 : k.startsWith(q) ? 1.6 : n === words.length && q.length > 2 && k.includes(' ' + q) ? 0.6 : 0; if (s > best && (!rest.length || place(c, rest))) best = s; } }
    if (best) out.push([best * 1.2 + size(c), c]);
  }
  if (!out.length && words.join('').length > 3) { const q = words.join(' '); for (const c of list) if (c.people >= 2e4 && c.keys.some((k) => Math.abs(k.length - q.length) < 2 && slip(k, q))) out.push([size(c), c]); }
  return out.sort((a, b) => b[0] - a[0]).slice(0, max).map((q) => q[1]);
}
/** Is one a single letter (added, missing, changed or swapped) from the other? */
function slip(a, b) { let i = 0; while (i < a.length && a[i] === b[i]) i++; const x = a.slice(i), y = b.slice(i); return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)); }
