// What the page says, in the words a person uses. The steps, the log and the model speak of parts by their ids and of sizes in millimetres; on the
// page a part has a name and a size has the building's unit. Pure.
import { TYPES, partName, inLine } from './doc.js';
import { fmtLen, fmtArea } from './drawings.js';

/** The fields of a part, in words. */
export const NAME = { t: 'thickness', h: 'height', h2: 'height at the end', base: 'height above the floor', mat: 'material', w: 'width', d: 'depth', kind: 'kind', build: 'wall type', at: 'place', a: 'start', b: 'end', pts: 'outline', dir: 'direction', side: 'side it opens to', hinge: 'hinge', sill: 'sill', drop: 'drop', pitch: 'pitch', overhang: 'overhang', tread: 'going', riser: 'riser', bow: 'curve', lean: 'lean', n: 'number of copies', row: 'cross bars', bay: 'frame spacing', flip: 'side of its layers', out: 'side that faces out', rail: 'railing', win: 'window', level: 'level', name: 'name', mark: 'mark', locked: 'lock', group: 'group', elev: 'level', height: 'floor to floor', layers: 'layers', use: 'use', expr: 'value', units: 'units', scale: 'scale', turn: 'turn', first: 'risers to the landing', middle: 'risers in the middle', dx: 'step right', dy: 'step up', place: 'place', lat: 'latitude', lon: 'longitude', north: 'north', habitable: 'smallest habitable room', kitchen: 'smallest kitchen', glazing: 'least window area', sections: 'where the sections are cut' };
Object.assign(NAME, { haze: 'haze in the air', skyMag: 'night sky overhead', skyMagAt: 'haze when the night sky was read', town: 'people in the city nearby', townKm: 'way to the city, km', townDir: 'direction of the city' });
/** A size with its unit. */
export const sizeWords = (mm, units = 'm') => (units === 'ft' ? fmtLen(mm, 'ft') : `${fmtLen(mm, units)} ${units}`);

const LABELS = Object.values(TYPES).map((t) => t.label).join('|'), ID = new RegExp(String.raw`(?:\b(${LABELS}|element|part) )?(?<![\w"~/.])([A-Za-z]\w*(?:~\w+\.\d+)?)\b(?!["/])`, 'gi');
const FIELD = new RegExp(`\\b(${LABELS}) (\\w+)(?= (?:must be|is not a number|is over))()`, 'g');
/** A message from the steps as it is shown: ids become names, millimetres and square metres become the building's units. */
export function inWords(text, doc) {
  const by = new Map(doc.elements.map((e) => [e.id, e]));
  const named = String(text).replace(ID, (all, label, id, at, s) => { const e = by.get(id) || by.get(id.split('~')[0]); if (!e || (!label && !/\d/.test(id))) return all; return at === 0 || /[.:?!]\s$/.test(s.slice(0, at)) ? partName(e) : inLine(e); });
  const said = named.replace(FIELD, (_, label, k, rest) => `${label} ${NAME[k] || k}${rest}`); if (doc.units === 'mm') return said;
  return said.replace(/(-?\d+(?:\.\d+)?) mm\b/g, (_, n) => sizeWords(Number(n), doc.units)).replace(/(\d+(?:\.\d+)?) m²/g, (all, n) => (doc.units === 'ft' ? fmtArea(Number(n), 'ft') : all));
}
/** What went, and the doors and windows that went with it. */
export const removedWords = (parts, openings) => `${parts.length > 1 ? `${parts.length} parts` : parts[0].name || TYPES[parts[0].type].label} removed${openings ? `, with ${openings} ${openings > 1 ? 'openings' : 'opening'}` : ''}`;
/** An answer as a card shows it: the first sentence, and the rest to open. */
export function firstWords(text, most = 150) {
  const t = String(text || '').trim(), m = /^[\s\S]*?(?:[.!?](?=\s|$)|\n|$)/.exec(t)[0].trim(); if (m.length <= most) return [m.replace(/\.$/, ''), t.slice(m.length).trim()];
  const cut = m.slice(0, most).replace(/\s+\S*$/, ''); return [cut + '…', t];
}
