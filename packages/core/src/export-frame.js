// Where an exported part stands. A case is designed round a board that Forge laid flat and turned, but the file goes next to the board in another CAD program, so STEP, STL
// and OBJ files are written where the board file has the board. The print plate (3MF) lays each part down for printing instead.
import { orientOf, apply3, isIdentity, mul3 } from './assembly.js';
import { asUsed, closedMoves } from './box-lid.js';
const T = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const IDF_AXES = [1, 0, 0, 0, 0, 1, 0, -1, 0]; // an IDF board is drawn z up; idf.js lays it y up

/** The turn from the design to the board file: { m: 9 integers, name } or null when the design stands as its file does, or was not made round a board. */
export function exportFrame(P) {
  const id = Object.keys((P && P.assets) || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop(); if (!id) return null;
  const a = P.assets[id], axes = a.axes || (P.pcb && P.pcb.board && Array.isArray(P.pcb.board.placements) ? IDF_AXES : null), m = T(axes ? mul3(orientOf(a), axes) : orientOf(a));
  return isIdentity(m) ? null : { m, name: String(a.name || 'board') };
}
/** Bodies as the file holds them: the meshes turned, everything else as it is. */
export function inFrame(bodies, frame) {
  if (!frame) return bodies;
  return bodies.map((b) => {
    const p = b.mesh.pos, pos = new (p.constructor === Float64Array ? Float64Array : Float32Array)(p.length);
    for (let i = 0; i < p.length; i += 3) { const q = apply3(frame.m, [p[i], p[i + 1], p[i + 2]]); pos[i] = q[0]; pos[i + 1] = q[1]; pos[i + 2] = q[2]; }
    return { ...b, mesh: { ...b.mesh, pos } };
  });
}
/** The bodies of a STEP, STL or OBJ file: a lid that is drawn above its box is on it (box-lid.js), and everything stands where the board file has the board. */
export const filedBodies = (P, build, only = '') => inFrame(((build && asUsed(P, build).bodies) || []).filter((b) => !b.ghost && (!only || b.name === only)), exportFrame(P));
/** How far each body moves for that, for the exact STEP: { body: [dx, dy, dz] }, or null. */
export const filedMoves = (P) => { const m = closedMoves(P); return m.size ? Object.fromEntries(m) : null; };
/** Is the design a case of several parts, or a box with its lid? Its parts go side by side into the one STL of all of them, or the print could not be opened. */
export const laidForPrint = (P) => !!filedMoves(P) || ((P && P.features) || []).some((f) => f.type === 'enclosure' && !f.suppressed);
const LAID = 'STL (all bodies) and 3MF lay the parts side by side for printing.';
/** One line for the export menu and the report; '' when there is nothing to say. */
export const frameText = (P) => { const f = exportFrame(P), laid = laidForPrint(P); return filedMoves(P) ? `STEP and OBJ files have the lid on. ${LAID}` : f ? (laid ? `STEP and OBJ files, and the STL of one part, stand where the board file "${f.name}" has the board. ${LAID}` : `STEP, STL and OBJ files stand where the board file "${f.name}" has the board. The 3MF lays each part down for printing.`) : laid ? `STEP and OBJ files hold the case closed. ${LAID}` : ''; };
