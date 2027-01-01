// How a field's value is shown and read. The document holds millimetres and degrees; a person sees and types lengths in the unit they picked (units.js). A number, a fraction
// or a sum of numbers is converted ("1/2", "1.5 + 0.25"); an expression with a name in it is not (names are millimetres), but for the lengths in it that say their unit
// ("wall + 1/8 in"). An explicit suffix ("1.5in", "3/8 in", "90 deg") always wins. Angles are always in degrees. Pure, Node-testable.
import { getUnits, toUnit, parseLen, parseAng, fmtLen, readLength, lengthsToMm } from './units.js';
import { fieldNumbers } from '../../packages/core/src/numbers.js';
import { paramLabel } from '../../packages/core/src/labels.js';
import { paramUnitIn } from '../../packages/core/src/field-units.js';
import { fieldsFor } from '../../packages/core/src/model.js';

export const isPlain = (e) => /^\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*$/.test(String(e));
const ANG_SUFFIX = /(?:deg|°|rad)\s*$/i, NAMES = /[A-Za-z_]\w*/;
/** The word for a field's unit as it is shown now: 'in' for a length in inches, 'deg' for an angle, '' for a plain number. */
export const unitWord = (unit) => (unit === 'mm' ? getUnits().len : unit === 'deg' ? 'deg' : '');
/** The stored value as it goes into its box. */
export const showValue = (v, unit) => (unit === 'mm' && getUnits().len !== 'mm' && v !== '' && v != null && isPlain(v) ? String(+toUnit(+v).toFixed(5)) : v ?? '');
/** What was typed, as it is stored. `unit` undefined = not known (a new parameter): only a suffix converts. */
export function readValue(text, unit) {
  const n = fieldNumbers(text), t = n.ask ? String(text ?? '') : n.text; // "2,5" is 2.5; one that can be read two ways is refused by whoever stores it, with the question (numberTrouble)
  if (unit === 'mm' || unit === undefined) {
    const r = readLength(t); if (r) return r.said || (unit === 'mm' && getUnits().len !== 'mm') ? String(+r.mm.toFixed(6)) : t; // in millimetres an expression stays as it was typed
    const q = lengthsToMm(t); if (q !== t && NAMES.test(q)) return q; // "1 in 2" has no name left in it: refused by whoever reads it, not guessed
  }
  if ((unit === 'deg' || unit === undefined) && ANG_SUFFIX.test(t)) { const a = parseAng(t); if (Number.isFinite(a)) return String(+a.toFixed(6)); }
  return t;
}
/** Why a number that was typed cannot be read one way only ("1,500"), with what to write, or ''. */
export const numberTrouble = (text) => fieldNumbers(text).ask || '';
/** What to say of an expression typed while another unit is picked: a plain number added to a name counts as millimetres, as the name does. '' when there is none. */
export const mmHint = (text, unit) => (unit === 'mm' && getUnits().len !== 'mm' && NAMES.test(text) && /(?:[+-]\s*[\d.]+(?![\d.\s]*\*)|(?:^|[(,])\s*[\d.]+\s*[+-])/.test(text) ? `Names are in mm, so a plain number added to one is too. Write "0.1 ${getUnits().len}" for ${getUnits().len}.` : '');
/** "= 25.4" beside an expression, in the unit of the field. */
export const showResult = (v, unit) => (!Number.isFinite(v) ? '= ?' : unit === 'mm' && getUnits().len !== 'mm' ? '= ' + fmtLen(v, { dec: Math.max(3, getUnits().dec) }) : `= ${+v.toFixed(3)}`);
/** The unit of a parameter: the known names of the wizard, else from the fields it is used in, else what was picked when it was added. */
export const paramUnit = (P, name) => { const w = paramLabel(name), p = ((P && P.params) || []).find((x) => x.name === name); return w.known ? w.unit : paramUnitIn(P, name, fieldsFor) || (p && ['mm', 'deg'].includes(p.unit) ? p.unit : ''); };
/** What a new parameter most likely is, by its name: 'mm', 'deg' or '' (a count, a factor). The person sees it beside the box and can pick another. */
export const newParamUnit = (name) => { const w = paramLabel(String(name || '')); return w.known ? w.unit : /^(?:n|k|num\w*|count\w*|\w*count|qty|rows?|cols?|columns?|teeth|sides|copies|factor|ratio|scale|n_\w+|n[A-Z]\w*)$/.test(name) ? '' : /angle|^ang|deg|tilt|twist|rot(?:ation)?$|turn/i.test(name) ? 'deg' : 'mm'; };
/** Millimetres <-> a number box in the picked unit, for the dialogs. */
export const showMm = (mm, dp = 4) => +toUnit(+mm).toFixed(dp);
export const readMm = (text) => (String(text).trim() === '' ? NaN : parseLen(text));
/** What a box for a length is in the page: a number box in millimetres; with another unit picked a text box, since a number box refuses "3/8" and "1 1/2". */
export const lengthBox = () => (getUnits().len === 'mm' ? { type: 'number', step: 'any', inputmode: 'decimal' } : { type: 'text', spellcheck: 'false', autocomplete: 'off' });
