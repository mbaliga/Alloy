// Standard views and the quick-cycle logic (pure, no DOM, no three.js), shared by the viewport, the dock and the tests.
// The directions are the drawing's own: x right, y back, z up. sides.js turns them into the model's, where a case made round a board has y up.
import { toModel, SIDE_AXES } from '../../packages/core/src/sides.js';
export const VIEW_DIRS = {
  iso: [0.5, -0.7, 0.55], top: [0, -0.0001, 1], bottom: [0, -0.0001, -1],
  front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0],
};
/** Where the camera stands for a view, as a direction in the model. */
export const viewDirIn = (name, frame) => toModel(VIEW_DIRS[name] || VIEW_DIRS.iso, frame);
/** The two view names of a model axis: { pos: 'top', neg: 'bottom' } for y of a case. */
export const axisViews = (axis, frame) => { const at = (d) => Object.keys(SIDE_AXES[frame]).find((k) => SIDE_AXES[frame][k] === d); return { pos: at('+' + axis), neg: at('-' + axis) }; };
export const VIEWS = [
  { id: 'iso', label: 'Iso', icon: 'box', key: '1' }, { id: 'top', label: 'Top', icon: 'panel-top', key: '2' },
  { id: 'bottom', label: 'Bottom', icon: 'panel-bottom', key: '3' }, { id: 'front', label: 'Front', icon: 'square', key: '4' },
  { id: 'back', label: 'Back', icon: 'square-dashed', key: '5' }, { id: 'left', label: 'Left', icon: 'panel-left', key: '6' },
  { id: 'right', label: 'Right', icon: 'panel-right', key: '7' },
];
// Clicking the face of the split button walks these, then wraps.
export const CYCLE = ['iso', 'top', 'front', 'right'];
export const nextView = (cur) => { const i = CYCLE.indexOf(cur); return CYCLE[i < 0 ? 0 : (i + 1) % CYCLE.length]; };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
// Name the view a camera direction (target -> camera) is looking from; 'custom' when the user has orbited away (more than ~3 degrees).
export function classifyView(dir, tolDeg = 3) {
  const d = norm(dir), cos = Math.cos((tolDeg * Math.PI) / 180);
  for (const [name, v] of Object.entries(VIEW_DIRS)) { const n = norm(v); if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] >= cos) return name; }
  return 'custom';
}
// Azimuth and elevation (degrees) of a camera direction, for the little view cube (front = 0 azimuth, +x side = 90).
export function dirAngles(dir) { const d = norm(dir); return { az: (Math.atan2(d[0], -d[1]) * 180) / Math.PI, el: (Math.asin(Math.max(-1, Math.min(1, d[2]))) * 180) / Math.PI }; }
export const viewLabel = (id) => (VIEWS.find((v) => v.id === id) || { label: 'Custom' }).label;
/** How far, in px, a point on the screen has to move to stand in a band ({ left, right, top, bottom }): [0, 0] when it does already. Upright it goes to the band's middle, sideways just inside. */
export function shiftInto(p, band) {
  const dy = p.y >= band.top && p.y <= band.bottom ? 0 : (band.top + band.bottom) / 2 - p.y, dx = p.x < band.left ? band.left - p.x : p.x > band.right ? band.right - p.x : 0;
  return [dx, dy];
}
