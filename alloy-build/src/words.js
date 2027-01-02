// What the page says, in the words a person uses. The steps, the log and the model speak of parts by their ids and of sizes in millimetres; on the
// page a part has a name and a size has the building's unit. Pure.
import { TYPES, MATERIALS, partName, inLine } from './doc.js';
import { fmtLen, fmtArea } from './drawings.js';
import { showSize } from './size.js';

/** The fields of a part, in words. */
export const NAME = { t: 'thickness', h: 'height', h2: 'height at the end', base: 'height above the floor', mat: 'material', w: 'width', d: 'depth', kind: 'kind', build: 'wall type', at: 'place', a: 'start', b: 'end', pts: 'outline', dir: 'direction', side: 'side it opens to', hinge: 'hinge', sill: 'sill', drop: 'drop', pitch: 'pitch', overhang: 'overhang', tread: 'going', riser: 'riser', bow: 'curve', lean: 'lean', n: 'number of copies', row: 'cross bars', bay: 'frame spacing', flip: 'side of its layers', out: 'side that faces out', rail: 'railing', win: 'window', level: 'level', name: 'name', mark: 'mark', locked: 'lock', group: 'group', elev: 'level', height: 'floor to floor', layers: 'layers', use: 'use', expr: 'value', units: 'units', scale: 'scale', turn: 'turn', first: 'risers to the landing', middle: 'risers in the middle', dx: 'step right', dy: 'step up', place: 'place', lat: 'latitude', lon: 'longitude', north: 'north', habitable: 'smallest habitable room', kitchen: 'smallest kitchen', glazing: 'least window area', sections: 'where the sections are cut' };
Object.assign(NAME, { haze: 'haze in the air', skyMag: 'night sky overhead', skyMagAt: 'haze when the night sky was read', town: 'people in the city nearby', townKm: 'way to the city, km', townDir: 'direction of the city' });
/** A size with its unit. */
export const sizeWords = (mm, units = 'm') => (units === 'ft' ? fmtLen(mm, 'ft') : `${fmtLen(mm, units)} ${units}`);

/** The choices of a field, where the word for one is not its name. */
export const WORD = { dogleg: 'Dog-leg', corner: 'L-shaped', well: 'U-shaped', rect: 'Rectangular', add: 'Solid', cut: 'Cut-out', start: 'Start', opening: 'Opening only', curtain: 'Glass wall', solid: 'Solid', cable: 'Wires' };
const lower = (t) => t.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase()), round = (v) => String(Math.round(v * 100) / 100), degrees = new Set(['north', 'lat', 'lon', 'townDir']);
/** What a field of the building holds, as it is said: a size or an area in the building's units, a choice by its word, a level or a wall type by its name. set: 'elements' (then type), 'levels', 'site', 'targets', 'params' or another. */
export function valueWords(v, k, d, set, type) {
  if (v === undefined || v === null || v === '') return 'auto'; if (v === true) return 'on'; if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) return `${sizeWords(v[0], d.units)}, ${sizeWords(v[1], d.units)}`; if (typeof v === 'object') return 'changed';
  const f = set === 'elements' && TYPES[type]?.fields[k], size = (x) => (typeof x === 'number' ? sizeWords(x, d.units) : String(showSize(x, d)));
  if (f) { if (k === 'build') return d.builds?.find((b) => b.id === v)?.name || 'one material'; if (k === 'mat') return lower(MATERIALS[v]?.label || v); if (f.kind === 'level') return d.levels?.find((l) => l.id === v)?.name || v; if (f.kind === 'enum') return lower(WORD[v] || v); if (f.kind === 'num') return f.unit === '°' ? `${typeof v === 'number' ? round(v) : v}°` : f.unit ? String(v) : size(v); return String(v); }
  if (set === 'levels' ? k === 'elev' || k === 'height' : set === 'site' && k === 'ground') return size(v); if (set === 'targets') return k === 'glazing' ? `${round(v * 100)}%` : fmtArea(v, d.units); if (degrees.has(k)) return `${round(v)}°`; if (k === 'units') return { m: 'metres', mm: 'millimetres', ft: 'feet and inches' }[v] || v;
  if (set === 'params') { const n = Number(v); return Number.isFinite(n) ? (Math.abs(n) < 10 ? String(n) : size(n)) : String(v); } return typeof v === 'number' ? round(v) : String(v);
}
/** What a field was and what it is. Two sizes that read the same in the building's units are told apart in millimetres. */
export function changeWords(a, b, k, da, db, set, type) { const x = valueWords(a, k, da, set, type), y = valueWords(b, k, db, set, type); return x === y && typeof a === 'number' && typeof b === 'number' ? `${round(a)} mm to ${round(b)} mm` : `${x} to ${y}`; }
/** A step on the plan, in mm, as a distance and a way. */
export function wayWords([x, y], units) { const L = [[x, 'to the right', 'to the left'], [y, 'up the plan', 'down the plan']].filter(([v]) => Math.abs(v) >= 0.5).map(([v, more, less]) => `${sizeWords(Math.abs(v), units)} ${v > 0 ? more : less}`); return L.join(' and ') || 'by less than a millimetre'; }

const LABELS = Object.values(TYPES).map((t) => t.label).join('|'), ID = new RegExp(String.raw`(?:\b(${LABELS}|element|part) )?(?<![\w"~/.])([A-Za-z]\w*(?:~\w+\.\d+)?)\b(?!["/])`, 'gi');
const FIELD = new RegExp(`\\b(${LABELS}) (\\w+)(?= (?:must be|is not a number|is over))()`, 'g');
/** A message from the steps as it is shown: ids become names, millimetres and square metres become the building's units. */
export function inWords(text, doc) {
  const by = new Map(doc.elements.map((e) => [e.id, e]));
  const named = String(text).replace(ID, (all, label, id, at, s) => { const e = by.get(id) || by.get(id.split('~')[0]); if (!e || (!label && !/\d/.test(id))) return all; return at === 0 || /[.:?!]\s$/.test(s.slice(0, at)) ? partName(e) : inLine(e); });
  const said = named.replace(FIELD, (_, label, k, rest) => `${label} ${NAME[k] || k}${rest}`); if (doc.units === 'mm') return said;
  return said.replace(/(-?\d+(?:\.\d+)?) mm\b/g, (_, n) => sizeWords(Number(n), doc.units)).replace(/(\d+(?:\.\d+)?) m²/g, (all, n) => (doc.units === 'ft' ? fmtArea(Number(n), 'ft') : all));
}
/** What went, the doors and windows that went with it, and how many copies of it did. */
export const removedWords = (parts, openings, copies = 0) => `${copies && parts.every((o) => o.type === parts[0].type) ? `${parts.length + copies} ${TYPES[parts[0].type].label.toLowerCase()}s` : parts.length + copies > 1 ? `${parts.length + copies} parts` : parts.length > 1 ? `${parts.length} parts` : parts[0].name || TYPES[parts[0].type].label} removed${openings ? `, with ${openings} ${openings > 1 ? 'openings' : 'opening'}` : ''}`;
/** An answer as a card shows it: the first sentence, and the rest to open. */
export function firstWords(text, most = 150) {
  const t = String(text || '').trim(), m = /^[\s\S]*?(?:[.!?](?=\s|$)|\n|$)/.exec(t)[0].trim(); if (m.length <= most) return [m.replace(/\.$/, ''), t.slice(m.length).trim()];
  const cut = m.slice(0, most).replace(/\s+\S*$/, ''); return [cut + '…', t];
}
