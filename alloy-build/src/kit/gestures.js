// Taps on a canvas that a pointer listener alone does not tell apart: press and hold, two and three fingers tapped, double tap.
// Times are the events' own, so a page that is busy drawing does not turn a tap into something else. It only listens; the canvas keeps its own handling. Imports nothing.
const HOLD = 480, SLOP = 10, TAP = 320, TWICE = 340;

/** on: { hold(e) -> true when it took it, fingers(n), twice(e) }. Returns { held() } : true while a press is spoken for by a hold. */
export function createGestures(el, on, { later = setTimeout, never = clearTimeout } = {}) {
  const down = new Map(); let t = 0, held = false, most = 0, since = 0, still = true, last = null;
  el.addEventListener('pointerdown', (e) => {
    if (!down.size) { held = false; most = 0; since = e.timeStamp; still = true; } down.set(e.pointerId, [e.clientX, e.clientY]); most = Math.max(most, down.size); never(t); if (down.size > 1) return;
    if (e.pointerType !== 'mouse') t = later(() => { t = later(() => { if (down.size === 1 && still && on.hold?.(e)) held = true; }, 0); }, HOLD); // one turn more, so a second finger that waited behind a slow drawing is heard first
  }, true);
  el.addEventListener('pointermove', (e) => { const a = down.get(e.pointerId); if (a && Math.hypot(e.clientX - a[0], e.clientY - a[1]) > SLOP) { still = false; never(t); } }, true);
  const up = (e) => {
    if (!down.delete(e.pointerId)) return; never(t); if (down.size) return; const quick = still && e.timeStamp - since < TAP; if (e.type === 'pointercancel') { last = null; return; }
    if (most > 1) { last = null; if (quick && e.pointerType === 'touch') on.fingers?.(most); return; }
    if (!quick || held || e.button) { last = null; return; } if (last && e.timeStamp - last.t < TWICE && Math.hypot(e.clientX - last.x, e.clientY - last.y) < SLOP * 2.4) { last = null; on.twice?.(e); } else last = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  };
  // the click that ends a touch goes to whatever has come up under the finger by then: a press that began on the canvas presses nothing else
  let began = null; addEventListener('pointerdown', (e) => { began = e.target; }, true); addEventListener('click', (e) => { if (e.detail && began && el.contains(began) && !el.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); return { held: () => held };
}
