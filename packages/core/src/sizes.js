// Which sizes of a feature have to be above 0. A size of 0 gives the kernels an empty solid, and an empty solid joined to or cut from a body takes the
// whole body with it, so it is refused in words before anything is built. Both kernels ask here. 0 where it means something (a hole through
// everything, no rounding, no counterbore) is not in the list.
const NEED = {
  box: ['size'], cylinder: ['d', 'h'], sphere: ['d'], slot: ['length', 'width', 'h'], hole: ['d'], rect_hole: ['w', 'h'], slot_hole: ['length', 'width'],
  standoff: ['d', 'h'], shell_box: ['size', 'wall'], import: ['scale'],
};
const WORD = { size: 'size', d: 'diameter', d2: 'top diameter', h: 'height', w: 'width', length: 'length', width: 'width', wall: 'wall', floor: 'floor', scale: 'scale', cboreDepth: 'counterbore depth' };
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Throws, with the size and what it comes to, when a feature cannot make a solid. num: the evaluator of an expression in this project. */
export function checkSizes(f, num) {
  const no = (word, v, why = 'It has to be above 0') => { throw new Error(`The ${word} comes to ${r3(v)}${word === 'scale' ? '' : ' mm'}. ${why}`); };
  for (const k of NEED[f.type] || []) {
    if (Array.isArray(f[k])) f[k].forEach((e, i) => { const v = num(e); if (!(v > 0)) no(`${'XYZ'[i]} size`, v); });
    else { const v = num(f[k] ?? (k === 'scale' ? '1' : '0')); if (!(v > 0)) no(WORD[k], v); }
  }
  const low = (k) => { const v = num(f[k] || '0'); if (v < 0) no(WORD[k], v, 'It cannot be below 0'); };
  if (f.type === 'hole' && num(f.cboreD || '0') > num(f.d)) low('cboreDepth');
  if (f.type === 'cylinder' && f.d2 != null && f.d2 !== '') low('d2');
  if (f.type === 'shell_box') low('floor');
}
