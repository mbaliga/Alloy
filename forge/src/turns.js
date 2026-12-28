// Turns that follow each other. Angles are the kernel's: X, then Y, then Z, about the axes of the model, in degrees. Two turns do not add up number by number
// (Z 90 then X 90 is not X 90, Y 0, Z 90), so a second one is worked out as the turn it makes together with the first.
import { eulerZYX, mul3 } from '../../packages/core/src/assembly.js';
const D = 180 / Math.PI, clean = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };
/** The X, Y, Z angles of a rotation matrix (9 numbers, row by row). */
export function anglesOf(m) {
  const s = Math.max(-1, Math.min(1, -m[6])), y = Math.asin(s);
  const [x, z] = Math.abs(s) < 1 - 1e-9 ? [Math.atan2(m[7], m[8]), Math.atan2(m[3], m[0])] : [Math.atan2(s > 0 ? m[1] : -m[1], m[4]), 0]; // Y straight up or down: X and Z turn about the same axis
  return [x, y, z].map((v) => clean(v * D));
}
/** The one turn that is `then` after `first`. */
export const turnThen = (first, then) => anglesOf(mul3(eulerZYX(then), eulerZYX(first)));
/** The turn that takes a body standing at `from` to `to`. */
export const turnFrom = (from, to) => { const m = eulerZYX(from); return anglesOf(mul3(eulerZYX(to), [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])); };
/**
 * The angles of a rotate step after another turn: written back into each field's own expression where the turn is about the axis it already turns about, as plain numbers
 * where it is not. null when a field holds an expression that a turn about another axis would have to throw away: that turn is a step of its own.
 */
export function addTurn(exprs, now, turn, write) {
  const on = (v) => [0, 1, 2].filter((i) => Math.abs(v[i]) > 1e-9), a = on(now), b = on(turn);
  if (!b.length) return exprs.slice();
  if (b.length === 1 && a.every((i) => i === b[0])) return exprs.map((e, i) => (i === b[0] ? write(e, now[i], now[i] + turn[i]) : e));
  return exprs.every((e) => /^\s*-?\d*\.?\d+\s*$/.test(String(e))) ? turnThen(now, turn).map(String) : null;
}
