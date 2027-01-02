// Several holes that belong together, as a sentence says them: "4 holes, 80 x 60 mm apart", "a VESA 75 x 75 hole pattern", "a 3 x 3 grid of 4 mm holes, 10 mm apart", "screw holes in the corners", "5 mm from the edges".
// Two sizes said this way are distances between holes and never the size of an opening. readSpread() takes them out of the sentence before its sizes are read; placeSpread() works out where the holes go on a face. Pure.
import { N } from './word-lengths.js';

const MM = '(?:\\s*mm)?', BY = '\\s*(?:x|by|×|and)\\s*', HOLES = '(?:holes|hole (?:patterns?|grid|pairs?)|screw pattern|mount(?:ing)? pattern|bolt pattern)', PITCH = '(?:apart|spacing|pitch|cent(?:re|er)s?|between(?: them| the holes)?|(?:cent(?:re|er)|hole) (?:distances?|spacing))';
const GRID = '(?:hole |screw |mounting |mount |bolt |rectangular |square |regular )*(?:patterns?|grid|array|matrix|raster)', NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const CORNERS = /\b(?:one )?(?:in|at|near|on|by|into|to) (?:all |each |every |both |the |its |four |4 |of )*corners?(?: of (?:the |this |my )?(?:lid|cap|cover|base|box|case|bottom|top|face|board|plate))?\b/;
/** { rest, corners, inset, cols, rows, dx, dy, ask } | null. `rest` is the sentence without it; dx, dy: mm between the holes, first along the length. ask: it is a pattern, and its distances were not said. */
export function readSpread(t0) {
  if (!new RegExp(`\\b${HOLES}\\b|\\bholes? (?:in|at) (?:each|every|all|the four|the 4)\\b|\\bvesa\\b`).test(t0) || /\b(?:vents?|ventilation|air ?holes|windows?|slots?|cut-?outs?)\b/.test(t0)) return null;
  let t = t0, m; const out = {}, cut = (q) => { t = t.replace(q[0], ' '); return q; }, done = () => ({ rest: t.replace(new RegExp(`\\b(?:in|on|of|as|with|for|at)?\\s*(?:an?|the)?\\s*${GRID}\\b(?: of)?|\\b(?:in|as) an? (?:rectangle|square)\\b(?: of)?|\\bvesa\\b|\\bapart\\b|\\bmounting\\b|\\bevenly\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim() || 'hole', ...out });
  const four = /\b(?:4|four)\b/.test(t0);
  if ((m = new RegExp(`${N}${MM}\\s+(?:in\\s+|away\\s+)?(?:from|off)\\s+(?:each |every |all |the |its |both |of )*(?:corners?|edges?|sides?|walls?)\\b`).exec(t)) && (four || /corner/.test(t0))) { cut(m); out.inset = +m[1]; out.corners = true; if ((m = CORNERS.exec(t))) cut(m); return done(); }
  if ((m = CORNERS.exec(t)) && /s\b|\b(?:each|every)\b/.test(m[0].replace(/\b(?:of|its)\b/g, ' '))) { cut(m); out.corners = true; return done(); }
  if ((m = new RegExp(`(?<![\\w.])(\\d{1,2})${BY}(\\d{1,2})\\s+${GRID}\\b`).exec(t) || new RegExp(`\\b${GRID}\\s+of\\s+(\\d{1,2})${BY}(\\d{1,2})\\b(?!\\s*mm)`).exec(t)) && +m[1] <= 12 && +m[2] <= 12) { // "a 3 x 3 grid": how many, and the distance is said apart from it
    cut(m); out.cols = +m[1]; out.rows = +m[2]; if (/\bholes\b/.test(m[0]) && !/\bholes?\b/.test(t)) t += ' holes';
    if ((m = new RegExp(`${N}${MM}${BY}${N}${MM}\\s*${PITCH}\\b`).exec(t))) { cut(m); out.dx = +m[1]; out.dy = +m[2]; } else if ((m = new RegExp(`${N}${MM}\\s*${PITCH}\\b|\\b(?:spaced|${PITCH})\\s+(?:by |at |of )?${N}${MM}`).exec(t))) { cut(m); out.dx = out.dy = +(m[1] || m[2]); } return done();
  }
  const strong = new RegExp(`\\b(?:${GRID}|${PITCH}|rectangle|square of|vesa|spaced)\\b`).test(t0), sized = new RegExp(`${N}${MM}${BY}${N}${MM}\\s+(?:[a-z-]+\\s+){0,2}?holes?\\b(?!\\s+(?:patterns?|grid|spacing|cent))`).exec(t), pair = new RegExp(`${N}${MM}${BY}${N}${MM}`).exec(t);
  const far = new RegExp(`${N}${MM}${BY}${N}${MM}\\s*(?:hole |screw )?(?:${PITCH}|${GRID})\\b`).exec(t) || (!sized && (strong || /\b(?:mounting|mount|screw|bolt|fixing)\b|\bm\d\b/.test(t0)) ? pair : null) || (sized && strong && !new RegExp(`${N}${MM}\\s*${PITCH}\\b`).test(t.replace(sized[0], ' ')) ? pair : null);
  if (far) { cut(far); const n = /\b(\d+|two|three|four|five|six|seven|eight)\s+(?:(?:\d+(?:\.\d+)?\s*mm|m\d(?:\.5)?|[a-z-]+)\s+){0,3}?holes\b/.exec(t), c = n && (NUM[n[1]] || +n[1]); if (c && c !== 4 && !new RegExp(`^${n[1]}\\s*mm`).test(n[0])) out.ask = `two distances are for four holes. For ${c} of them say how they stand, like "a 3 x 2 grid of 4 mm holes, ${far[1]} x ${far[2]} mm apart".`; out.cols = out.rows = 2; out.dx = +far[1]; out.dy = +far[2]; return done(); }
  if ((m = /\bvesa\s*(?:mis-?d\s*)?(\d{2,3})\b/.exec(t))) { cut(m); out.cols = out.rows = 2; out.dx = out.dy = +m[1]; return done(); }
  if (new RegExp(`\\b${GRID}\\b|\\bvesa\\b`).test(t0) || /\bmounting holes\b/.test(t0) && !/\b(?:\d+|two|three|four|five|six)\s+(?:[\w.]+\s+){0,3}?mounting holes\b|\bapart\b/.test(t0)) { out.ask = 'how far apart are they? Say it like "add 4 holes of 4 mm, 80 x 60 mm apart here", or "add 4 holes of 4 mm in the corners here".'; return done(); }
  return null;
}
/**
 * The place of the first hole and the steps to the others: { first, d1, d2, cols, rows, dx, dy, inset, turned, size } or { no }. `face` { lo, hi } the flat of the body across the axes `along` (length first),
 * `body` { min, max } the whole of it, `at` the spot that was pointed at, dia the widest part of a hole, name: what the face is called.
 */
export function placeSpread(q, { along: [i, j], face, body, at, dia, name }) {
  const r2 = (v) => Math.round(v * 100) / 100, S = (v) => String(r2(v)), full = [i, j].map((k) => body.max[k] - body.min[k]), mid = [i, j].map((k) => (body.max[k] + body.min[k]) / 2), keep = dia / 2 + 1.2, c = [...at]; let { cols = 2, rows = 2, dx, dy, inset } = q, turned = false;
  if (q.corners) {
    const own = Math.max(6, dia / 2 + 4.5, ...[i, j].map((k) => Math.max(face.lo[k] - body.min[k], body.max[k] - face.hi[k]) + dia / 2 + 0.6)); inset = inset ?? r2(own);
    if (inset < keep) return { no: `${S(inset)} mm from the edge leaves no plastic round a ${S(dia)} mm hole. ${S(Math.ceil(keep * 2) / 2)} mm or more does.` };
    [dx, dy] = full.map((v) => r2(v - 2 * inset)); if (Math.min(dx, dy) < dia + 1.2) return { no: `there is no room for four holes ${S(inset)} mm from the edges of the ${name}, which is ${full.map(S).join(' by ')} mm.` }; c[i] = mid[0]; c[j] = mid[1];
  } else {
    dx = dx ?? r2(dia * 2.5); dy = dy ?? dx; if (cols > 1 && dx < dia + 0.8 || rows > 1 && dy < dia + 0.8) return { no: `holes of ${S(dia)} mm run into each other ${S(Math.min(dx, dy))} mm apart.` };
    const span = () => [(cols - 1) * dx, (rows - 1) * dy], room = [i, j].map((k) => Math.min(body.max[k] - keep, Math.max(face.hi[k] - dia / 2, body.min[k])) - Math.max(body.min[k] + keep, Math.min(face.lo[k] + dia / 2, body.max[k]))), fits = () => span().every((v, k) => v <= room[k] + 1e-6);
    if (!fits()) { [cols, rows, dx, dy] = [rows, cols, dy, dx]; turned = true; } if (!fits()) return { no: `holes ${S(span()[1])} by ${S(span()[0])} mm apart do not fit on the ${name}, which is ${full.map(S).join(' by ')} mm.` };
    [i, j].forEach((k, n) => { const half = span()[n] / 2, air = Math.max(0, Math.min(2, (room[n] - 2 * half) / 2)), lo = Math.max(body.min[k] + keep, face.lo[k] + dia / 2) + air, hi = Math.min(body.max[k] - keep, face.hi[k] - dia / 2) - air; c[k] = Math.min(hi - half, Math.max(lo + half, at[k])); });
  }
  const first = [...c], d1 = [0, 0, 0], d2 = [0, 0, 0]; first[i] -= (cols - 1) * dx / 2; first[j] -= (rows - 1) * dy / 2; d1[i] = dx; d2[j] = dy;
  return { first, d1, d2, cols, rows, dx, dy, inset, turned, moved: q.corners ? 0 : r2(Math.hypot(c[i] - at[i], c[j] - at[j])), spots: Array.from({ length: cols * rows }, (_, n) => first.map((v, k) => v + d1[k] * (n % cols) + d2[k] * Math.floor(n / cols))) };
}
/** The sentence that makes the same holes at a spot that is pointed at. */
export function saySpread(q, dia) {
  const S = (v) => String(Math.round(v * 100) / 100), n = (q.cols || 2) * (q.rows || 2);
  if (q.corners) return `add 4 holes of ${S(dia)} mm in the corners here${q.inset != null ? `, ${S(q.inset)} mm from the edges` : ''}`;
  return n === 4 && q.dx ? `add 4 holes of ${S(dia)} mm, ${S(q.dx)} x ${S(q.dy)} mm apart here` : `add a ${q.cols} x ${q.rows} grid of ${S(dia)} mm holes here${q.dx ? `, ${S(q.dx)} x ${S(q.dy)} mm apart` : ''}`;
}
