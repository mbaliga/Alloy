// Standard views and the quick-cycle logic (pure, no DOM, no three.js), shared by the viewport, the dock and the tests.
export const VIEW_DIRS = {
  iso: [0.5, -0.7, 0.55], top: [0, -0.0001, 1], bottom: [0, -0.0001, -1],
  front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0],
};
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
