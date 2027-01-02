// What counts as a tap on the 3D view, with a mouse, a finger or a pen. Pure: pointer events in, a verdict out (test_taps.mjs).
//   - a finger rolls a little on a tap, a pen less, a mouse not at all: each has its own slack
//   - a second finger makes it a pinch or a pan: no tap and no long press until every finger is up
//   - a pen beats a palm: while a pen touches the view a finger's contact is ignored, and a pen put down after the palm takes over
const SLACK = { mouse: 5, pen: 8, touch: 10 }, TAP_MS = 450;

export function createTaps({ now = () => performance.now() } = {}) {
  const on = new Map(); // pointerId -> 'touch' | 'pen'
  let start = null; // { id, type, x, y, t }
  const penOn = () => [...on.values()].includes('pen');
  const far = (e) => Math.hypot(e.clientX - start.x, e.clientY - start.y) > (SLACK[e.pointerType] || 5);
  return {
    /** True when this contact can become a tap or a long press; false when it ended one (a second finger); null when it is to be ignored (a palm). */
    down(e, busy = false) {
      if (e.pointerType !== 'mouse') {
        if (e.isPrimary) for (const [id, t] of on) if (t === e.pointerType) on.delete(id); // a first finger: older ones were lost (iOS takes a gesture over without telling the page)
        const pen = penOn(); on.set(e.pointerId, e.pointerType);
        if (e.pointerType === 'touch' && pen) return null;
        if (e.pointerType === 'touch' && on.size > 1) { start = null; return false; }
      }
      start = busy ? null : { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, t: now() };
      return !!start;
    },
    /** True when the contact moved too far to be a tap: it is a drag now. */
    move(e) { return !!start && e.pointerId === start.id && far(e); },
    /** True when this release is a tap. */
    up(e, busy = false) {
      on.delete(e.pointerId);
      if (!start || start.id !== e.pointerId) return false;
      const ok = !busy && !far(e) && now() - start.t <= TAP_MS; start = null; return ok;
    },
    /** The long press took it, or the system did. */
    drop(e) { if (e) { on.delete(e.pointerId); if (start && start.id !== e.pointerId) return; } start = null; },
    get start() { return start; },
  };
}

/**
 * One press and what it set off. A finger on the 3D view opens a sheet or the menu while it is still down; the browser then sends the mouse events and the click of that same press to
 * whatever lies under the finger by now. Those are strays. And a menu opened by a press is not closed by the click that ends it: only a later press closes it. No clock is involved,
 * because a slow device can take a second between the two.
 */
export function createPress() {
  let type = '', onView = false, open = false;
  return {
    down(t, view) { type = t; onView = !!view; open = false; },
    /** A menu was opened by the press (or key) that is going on. */
    opened() { open = true; },
    /** True while the press that opened the menu has not been followed by another. */
    fresh: () => open,
    /** True for a mouse event or click of a finger's (or a pen's) press on the view that lands on something else. */
    stray: (view) => (type === 'touch' || type === 'pen') && onView && !view,
  };
}
