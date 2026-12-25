// What a column of measurements is: its plain name, its unit, and for the twelve tests of an Indian Soil Health Card what counts as low and high.
// Limits: ICAR-Indian Institute of Soil Science, e-Magazine 4(1), page 12. Other institutes draw the lines a little differently
// (Tamil Nadu 240 and 480 for nitrogen, CRIDA 11 and 25 for phosphorus), so the person can change them.
const LMH = ['Low', 'Medium', 'High'], S = (key, label, unit, re, cuts, words) => ({ key, label, unit, re, ...(cuts ? { cuts, words } : {}) });
export const SOIL = [
  S('ph', 'pH', '', /^(soil )?ph( value| level| h2o| water)?$/, [6.5, 7], ['Acidic', 'Neutral', 'Alkaline']), S('ec', 'Salinity (EC)', 'dS/m', /^(soil )?(ec|e c|electrical conductivity|elec cond|salinity)( ds m| e?c)?$/, [4], ['Normal', 'Saline']),
  S('oc', 'Organic carbon', '%', /^(soil )?(oc|o c|soc|org c|org carbon|organic carbon|organic c)$/, [0.5, 0.75], LMH), S('om', 'Organic matter', '%', /^(om|som|organic matter|humus)$/),
  S('n', 'Nitrogen', 'kg/ha', /^((available|avail|av) )?(n|nitrogen|nitro)( available)?$/, [280, 560], LMH), S('p', 'Phosphorus', 'kg/ha', /^((available|avail|av|olsen) )?(p|phosphorus|phosphorous)( available)?$/, [10, 25], LMH), S('k', 'Potassium', 'kg/ha', /^((available|avail|av) )?(k|potassium)( available)?$/, [120, 280], LMH),
  S('p2o5', 'Phosphate (P₂O₅)', 'kg/ha', /^((available|avail) )?(p2o5|phosphate)$/), S('k2o', 'Potash (K₂O)', 'kg/ha', /^((available|avail) )?(k2o|potash)$/),
  ...[['s', 'Sulphur', /^((available|avail) )?(s|sulphur|sulfur)$/, 10], ['zn', 'Zinc', /^((available|avail|dtpa) )?(zn|zinc)$/, 0.6], ['fe', 'Iron', /^((available|avail|dtpa) )?(fe|iron)$/, 4.5], ['cu', 'Copper', /^((available|avail|dtpa) )?(cu|copper)$/, 0.2], ['mn', 'Manganese', /^((available|avail|dtpa) )?(mn|manganese)$/, 2], ['b', 'Boron', /^((available|avail) )?(b|bo|boron)$/, 0.5]].map(([k, l, re, c]) => S(k, l, 'mg/kg', re, [c], ['Deficient', 'Enough'])),
  S('sand', 'Sand', '%', /^sand$/), S('silt', 'Silt', '%', /^silt$/), S('clay', 'Clay', '%', /^clay$/), S('texture', 'Soil texture', '', /^(soil )?(texture|type|textural class|texture class)$/), S('cec', 'Cation exchange capacity', 'cmol/kg', /^cec$/), S('caco3', 'Lime (CaCO₃)', '%', /^(caco3|calcium carbonate|lime)$/),
  S('sbc', 'Safe bearing capacity', '', /^(sbc|safe bearing capacity|bearing capacity|allowable bearing (capacity|pressure))$/), S('gwt', 'Depth to groundwater', 'm', /^(gwt|gwl|water table|ground ?water (table|level|depth)|depth to (ground ?)?water)$/),
];
const UNIT = [[/%|percent(age)?|\bpct\b/, '%'], [/kg\s*(\/|per|_)?\s*(ha\b|hectare)/, 'kg/ha'], [/\bppm\b|mg\s*(\/|per)?\s*kg/, 'mg/kg'], [/\bds\s*(\/|per)?\s*(m\b|met(re|er))|mmhos?\s*\/?\s*cm|\bms\s*\/\s*cm/, 'dS/m'], [/[µu]s\s*\/?\s*cm/, 'µS/cm'], [/cmol|meq/, 'cmol/kg'], [/kn\s*\/?\s*m\s*(2|²)|\bkpa\b/, 'kN/m²'], [/\bt\s*\/?\s*(m\s*(2|²)|sqm)/, 't/m²'], [/g\s*\/\s*kg/, 'g/kg'], [/g\s*\/\s*cc|g\s*\/\s*cm/, 'g/cm³'], [/\bmm\b/, 'mm'], [/\bcm\b/, 'cm'], [/\b(m|met(re|er)s?)\b/, 'm']];
/** { key, label, unit, said (does the file give the unit), cuts, words } for the name of a column. */
export function fieldOf(name) {
  const raw = String(name).toLowerCase().replace(/_/g, ' '), inside = [...raw.matchAll(/[([](.*?)[)\]]/g)].map((m) => m[1]).join(' '), tail = raw.replace(/[([].*?[)\]]/g, ' '), UW = /\b(kg per hectare|kg per ha|kg ha|percentage|percent|pct|ppm|mg per kg|mg kg|ds per metre|ds per meter|ds m|us cm|kn m2|t m2|kg\/ha|mg\/kg|ds\/m|%)|%/g;
  const said = UNIT.find(([re]) => re.test(inside)) || UNIT.find(([re]) => re.test((tail.match(UW) || []).join(' '))) || (inside ? null : UNIT.find(([re], i) => i > 8 && re.test(tail.trim().split(' ').slice(1).join(' ')))), unit = said?.[1], key = tail.replace(UW, ' ').replace(/[^a-z0-9]+/g, ' ').trim(), k = SOIL.find((s) => s.re.test(key));
  if (!k) return { key: null, label: tidy(unit && !inside ? String(name).replace(/_/g, ' ').replace(new RegExp(UW.source, 'gi'), ' ').replace(/\s+/g, ' ').trim() || name : name), unit: unit || (inside && inside.length < 14 && !/^[\d:.\s]+$/.test(inside) ? /[([](.*?)[)\]]/.exec(String(name))[1].trim() : ''), said: !!unit };
  const same = !unit || unit === k.unit || (k.unit === '' && !unit); let { cuts, words } = k; if (k.key === 'ec' && unit === 'µS/cm') cuts = cuts.map((c) => c * 1000); else if (k.key === 'oc' && unit === 'g/kg') cuts = cuts.map((c) => c * 10); else if (!same) cuts = words = undefined; return { key: k.key, label: k.label, unit: unit || k.unit, said: !!unit || (!k.unit && k.key !== 'sbc'), ...(cuts ? { cuts, words } : {}) };
}
const tidy = (n) => { const t = String(n).replace(/[([][^)\]]*[)\]]\s*$/, '').replace(/_+/g, ' ').trim() || String(n); return t.length > 3 && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t[0].toUpperCase() + t.slice(1); };
const DULL = /^(id|fid|oid|objectid|gid|sl ?no|s ?no|sr ?no|serial( no| number)?|no|number|pt|point|point ?(id|no|number|name)|name|sample( ?(id|no|number|name|code))?|code|card ?no|description|desc|note|notes|remarks?|date|sample date|date of .*|time|farmer.*|village|mandal|district|state|folder|shape (leng(th)?|area)|begin|end|timestamp|tessellate|extrude|visibility|draworder|icon|layer|column \d+)$/;
/**
 * The columns of a set of places: [{ k (its name in the file), label, unit, said, type: 'number' | 'kind' | 'text', cuts, words, dull }].
 * `dull` columns are kept and shown when a place is tapped, but are never what the map is coloured by at first.
 */
export function describe(features, order = null) {
  const keys = order || [...features.reduce((s, f) => { for (const k in f.p) s.add(k); return s; }, new Set())], out = [], seen = new Set();
  for (const k of keys.slice(0, 200)) { let n = 0, full = 0; const kinds = new Set(), rows = new Set(); for (const f of features) { if (f.p === undefined || rows.has(f.p)) continue; rows.add(f.p); const v = f.p[k]; if (v == null || v === '') continue; full++; if (typeof v === 'number') n++; else if (/^(bdl|nd|n\/a|na|nil|-|--|trace|tr|<\s*[\d.]+)$/i.test(String(v))) n += 0.99; if (kinds.size <= 60) kinds.add(String(v)); } if (!full) continue;
    const q = fieldOf(k), type = n >= full * 0.8 ? 'number' : kinds.size <= 24 || (kinds.size < full * 0.5 && kinds.size <= 60) ? 'kind' : 'text', flat = kinds.size < 2 && full > 1; if (type !== 'number') { delete q.cuts; delete q.words; q.unit = ''; } const twin = seen.has(q.label); seen.add(q.label); out.push({ k, ...q, ...(twin ? { label: String(k) } : {}), type, ...(q.key ? {} : DULL.test(k.toLowerCase().replace(/[_.]+/g, ' ').trim()) || type === 'text' || flat ? { dull: true } : {}) }); }
  return out;
}
/** What to colour by at first: a known soil test, else a measured number, else a kind. */
export const firstField = (F) => (F.find((f) => f.key && f.type === 'number') || F.find((f) => f.key) || F.find((f) => !f.dull && f.type === 'number') || F.find((f) => !f.dull && f.type === 'kind') || null)?.k ?? null;
/** Which of its words a value earns: { i, word }. A value on a line is in the middle class when there is one. */
export const rate = (f, v) => { if (!f.cuts || !Number.isFinite(v)) return null; let i = 0; while (i < f.cuts.length && (i ? v > f.cuts[i] : v >= f.cuts[i])) i++; return { i, word: f.words[i] }; };
