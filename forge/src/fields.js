// How a field's value is shown and read. The document holds millimetres and degrees; a person sees and types lengths in the unit they picked (units.js). A plain number is
// converted, an expression never is (its names are millimetres), an explicit suffix ("1.5in", "90 deg") always wins. Angles are always in degrees. Pure, Node-testable.
import { getUnits, toUnit, fromUnit, parseLen, parseAng, fmtLen } from './units.js';
import { paramLabel } from '../../packages/core/src/labels.js';
import { paramUnitIn } from '../../packages/core/src/field-units.js';
import { fieldsFor } from '../../packages/core/src/model.js';

export const isPlain = (e) => /^\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*$/.test(String(e));
const LEN_SUFFIX = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:mm|cm|m|in|ft|"|')\s*$/i, ANG_SUFFIX = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:deg|°|rad)\s*$/i;
/** The word for a field's unit as it is shown now: 'in' for a length in inches, 'deg' for an angle, '' for a plain number. */
export const unitWord = (unit) => (unit === 'mm' ? getUnits().len : unit === 'deg' ? 'deg' : '');
/** The stored value as it goes into its box. */
export const showValue = (v, unit) => (unit === 'mm' && getUnits().len !== 'mm' && v !== '' && v != null && isPlain(v) ? String(+toUnit(+v).toFixed(5)) : v ?? '');
/** What was typed, as it is stored. `unit` undefined = not known (a new parameter): only a suffix converts. */
export function readValue(text, unit) {
  const t = String(text ?? '');
  if ((unit === 'mm' || unit === undefined) && LEN_SUFFIX.test(t)) return String(+parseLen(t).toFixed(6));
  if ((unit === 'deg' || unit === undefined) && ANG_SUFFIX.test(t)) return String(+parseAng(t).toFixed(6));
  if (unit === 'mm' && getUnits().len !== 'mm' && isPlain(t)) return String(+fromUnit(+t).toFixed(6));
  return t;
}
/** "= 25.4" beside an expression, in the unit of the field. */
export const showResult = (v, unit) => (!Number.isFinite(v) ? '= ?' : unit === 'mm' && getUnits().len !== 'mm' ? '= ' + fmtLen(v, { dec: Math.max(3, getUnits().dec) }) : `= ${+v.toFixed(3)}`);
/** The unit of a parameter: the known names of the wizard, else from the fields it is used in. */
export const paramUnit = (P, name) => { const w = paramLabel(name); return w.known ? w.unit : paramUnitIn(P, name, fieldsFor); };
/** Millimetres <-> a number box in the picked unit, for the dialogs. */
export const showMm = (mm, dp = 4) => +toUnit(+mm).toFixed(dp);
export const readMm = (text) => (String(text).trim() === '' ? NaN : parseLen(text));
