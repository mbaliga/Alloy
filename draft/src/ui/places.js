// Where things go on the screen, so that nothing lies on anything else: the part the bars and the open cards leave free, the lane between the
// cards, a place beside the selection, and how far the page has to move to bring it into view. Boxes are { left, top, right, bottom } in
// pixels of the window. No DOM.

/** What is left of `screen` beside the boxes standing at its four sides. */
export function freeArea(screen, { left = [], top = [], right = [], bottom = [] }) {
  const near = (list, k, from) => list.reduce((a, b) => Math.max(a, b[k]), from), far = (list, k, from) => list.reduce((a, b) => Math.min(a, b[k]), from);
  return { left: near(left, 'right', screen.left), top: near(top, 'bottom', screen.top), right: far(right, 'left', screen.right), bottom: far(bottom, 'top', screen.bottom) };
}

/** How far from the left and right edge of a window `width` wide a bar may reach: about the middle while there are `want` pixels there, else all of the free part. */
export function lane(free, width, { gap = 8, want = 420 } = {}) {
  const left = free.left + gap, right = free.right - gap, half = Math.min(width / 2 - left, right - width / 2);
  return half * 2 >= want ? { left: width / 2 - half, right: width / 2 - half } : { left, right: width - right };
}

/** How far to move `box` so that it lies inside `free`, or null when it is too large to. */
export function moveInto(box, free, pad = 12) {
  const along = (a, b, lo, hi) => (b - a > hi - lo ? null : a < lo ? lo - a : b > hi ? hi - b : 0);
  const dx = along(box.left, box.right, free.left + pad, free.right - pad), dy = along(box.top, box.bottom, free.top + pad, free.bottom - pad); return dx === null || dy === null ? null : { dx, dy };
}

export const meet = (a, b, pad = 0) => a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad;
/**
 * The top left corner for a row of choices `w` by `h` beside the selection: above it, or else below it, clear of the boxes in `avoid` (sizes,
 * notes) and inside `free`. When nothing else is left it stands at the top of the free part.
 */
export function beside(sel, { w, h }, free, avoid = [], { up = 26, down = 34, gap = 8 } = {}) {
  const lo = free.top + gap, hi = free.bottom - gap - h, x = Math.max(free.left + gap, Math.min((sel.left + sel.right - w) / 2, free.right - gap - w)), at = (y) => ({ left: x, top: y, right: x + w, bottom: y + h }), over = { ...sel, top: sel.top - gap, bottom: sel.bottom + gap };
  const near = avoid.filter((b) => b.left < x + w && b.right > x), ys = [sel.top - up - h, ...near.map((b) => b.top - gap - h), sel.bottom + down, ...near.map((b) => b.bottom + gap)], far = (y) => (y + h <= sel.top ? sel.top - y - h : y - sel.bottom + 60);
  const good = ys.filter((y) => y >= lo && y <= hi && !meet(at(y), over) && !near.some((b) => meet(at(y), b))).sort((a, b) => far(a) - far(b)); return { x, y: good.length ? good[0] : Math.max(lo, Math.min(sel.top - up - h, hi)) };
}
/** The top left corner for a card `w` by `h` at a side of `box`: right of it, left, below or above, whichever first has room inside `free`; null when none has. */
export function aside(box, { w, h }, free, gap = 12) {
  const hold = (v, lo, hi) => Math.max(lo, Math.min(v, hi)), x = hold(box.left, free.left + gap, free.right - gap - w), y = hold(box.top, free.top + gap, free.bottom - gap - h);
  return [{ x: box.right + gap, y }, { x: box.left - gap - w, y }, { x, y: box.bottom + gap }, { x, y: box.top - gap - h }].find((p) => p.x >= free.left + gap && p.y >= free.top + gap && p.x + w <= free.right - gap && p.y + h <= free.bottom - gap) || null;
}
