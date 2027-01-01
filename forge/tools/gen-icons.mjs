// Regenerates src/icons.js from Lucide (ISC). Usage: node tools/gen-icons.mjs <path-to-lucide-static>/icons
// Lucide is not a dependency: the SVG bodies of the icons listed below are inlined (no icon font, no CDN).
import fs from 'fs';
const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/gen-icons.mjs <lucide-static/icons dir>'); process.exit(1); }
const NAMES = `plus file-plus layout-template import upload sun moon settings undo-2 redo-2 cpu mouse-pointer-2 crosshair ruler move rotate-3d magnet
box cuboid panel-top panel-bottom panel-left panel-right square square-dashed layers layers-2 keyboard circle-help chevron-down chevron-right chevron-up
grip-vertical ellipsis x arrow-up maximize copy trash-2 sparkles pencil slice scissors puzzle split hexagon circle circle-dot cone package container
cylinder file-box eye eye-off lock lock-open triangle-alert circuit-board rectangle-horizontal focus check sliders-horizontal circle-check repeat scan-search
flask-conical blocks zap chevron-left scaling arrow-right-left tornado spline triangle hard-drive hard-drive-download cloud-off`.split(/\s+/);
// Hyle glyphs (Apache-2.0, mbaliga/Hyle-Design-System src/components/icon/icons.ts): sharp, miter joins and flat caps. Where Hyle has the glyph it wins over Lucide.
const HYLE = {
  plus: '<path d="M12 4 V20 M4 12 H20"/>', check: '<path d="M4 12 L10 18 L20 6"/>', x: '<path d="M6 6 L18 18 M18 6 L6 18"/>',
  'chevron-down': '<path d="M4 8 L12 16 L20 8"/>', layers: '<path d="M12 3 L21 8 L12 13 L3 8 Z"/><path d="M3 13 L12 18 L21 13"/>',
  copy: '<path d="M9 9h11v11H9z"/><path d="M4 4h11v2 M4 4v11h2"/>',
  sun: '<path fill="currentColor" stroke="none" d="M9 9h6v6H9z"/><path d="M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2"/>',
  moon: '<path fill="currentColor" stroke="none" d="M20 14 A9 9 0 1 1 10 4 A7 7 0 0 0 20 14 Z"/>',
};
// Hand-drawn glyphs for the chrome (status bar, navigation bar, view toolkit); round caps, same 24 px grid.
const CUSTOM = {"stop": "<rect x=\"7\" y=\"7\" width=\"10\" height=\"10\" rx=\"2\" fill=\"currentColor\"/>", "orbit": "<ellipse cx=\"12\" cy=\"12\" rx=\"9.5\" ry=\"4\" transform=\"rotate(-35 12 12)\"/><circle cx=\"12\" cy=\"12\" r=\"2.2\"/>", "zoom": "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"M20.5 20.5l-4.8-4.8M8.5 11h5M11 8.5v5\"/>", "grid": "<path d=\"M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16\"/>", "home": "<path d=\"M3 11.5l9-8 9 8M5.5 10v10h4.5v-6h4v6h4.5V10\"/>", "volume": "<path d=\"M4 9.5v5h4l5 4V5.5l-5 4z\"/><path d=\"M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11\"/>", "image": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><circle cx=\"9\" cy=\"9\" r=\"2\"/><path d=\"M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21\"/>", "report": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M15 3v4h4\"/><path d=\"M9.5 17.5v-3M12.5 17.5v-6M15.5 17.5v-4\"/>", "volume-off": "<path d=\"M4 9.5v5h4l5 4V5.5l-5 4z\"/><path d=\"M17 9.5l4 5M21 9.5l-4 5\"/>"};
// Tool dock and menus (tools.js): hand-drawn on the same grid.
const TOOLS = {"tool-draw": "<rect x=\"3\" y=\"12\" width=\"8\" height=\"8\" rx=\"1.5\"/><circle cx=\"17\" cy=\"16.5\" r=\"4\"/><path d=\"M7 3.5 L11.2 10 H2.8 Z\"/><path d=\"M14 7 L19 2 L22 5 L17 10 Z\"/>", "tool-modify": "<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z\"/>", "hole": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\"/>", "rect-hole": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><rect x=\"7\" y=\"9\" width=\"10\" height=\"6\" rx=\"0.5\"/>", "slot-hole": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><rect x=\"6\" y=\"9.5\" width=\"12\" height=\"5\" rx=\"2.5\"/>", "cbore-hole": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><circle cx=\"12\" cy=\"12\" r=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"2.5\"/>", "csk-hole": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M6 8 H18 L14 17 H10 Z\"/>", "rib": "<path d=\"M3 20 H21\"/><path d=\"M10 20 V5 H14 V20\"/>", "vents": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M7 8 H17 M7 12 H17 M7 16 H17\"/>", "label": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M8 9 H16 M12 9 V17\"/>", "sphere": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><ellipse cx=\"12\" cy=\"12\" rx=\"9\" ry=\"3.5\"/>", "torus": "<ellipse cx=\"12\" cy=\"12\" rx=\"9.5\" ry=\"6\"/><ellipse cx=\"12\" cy=\"12\" rx=\"3.5\" ry=\"2\"/>", "extrude": "<rect x=\"4\" y=\"14\" width=\"16\" height=\"6\" rx=\"1\"/><path d=\"M12 12 V3 M8.5 6.5 L12 3 L15.5 6.5\"/>", "fillet": "<path d=\"M4 20 V12 A8 8 0 0 1 12 4 H20\"/><path d=\"M4 20 H20\"/>"};
const out = {};
for (const n of NAMES) {
  const f = `${dir}/${n}.svg`;
  if (!fs.existsSync(f)) throw new Error('missing icon ' + n);
  const s = fs.readFileSync(f, 'utf8');
  out[n] = s.slice(s.indexOf('>', s.indexOf('<svg')) + 1, s.lastIndexOf('</svg>')).replace(/\s*\n\s*/g, '').trim();
}
for (const [k, v] of Object.entries(TOOLS)) out[k] = v;
for (const [k, v] of Object.entries(CUSTOM)) out[k] = `<g stroke-linecap="round" stroke-linejoin="round">${v}</g>`;
for (const [k, v] of Object.entries(HYLE)) out[k] = `<g stroke-linecap="butt" stroke-linejoin="miter">${v}</g>`;
const body = Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
const src = `// Generated by tools/gen-icons.mjs from Lucide (ISC licence, https://lucide.dev), see THIRD_PARTY.md. Do not edit by hand.
// One icon set, inlined: 24x24 grid, 2px round stroke, currentColor.
export const ICONS = {
${body}
};

export function iconSvg(name, size = 18) {
  const b = ICONS[name]; if (b == null) throw new Error('unknown icon ' + name);
  return \`<svg class="ic" width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">\${b}</svg>\`;
}
// A DOM node for an icon (the fixed grid keeps every icon aligned).
export function icon(name, size = 18) {
  const t = document.createElement('template'); t.innerHTML = iconSvg(name, size); return t.content.firstChild;
}
`;
fs.writeFileSync(new URL('../src/icons.js', import.meta.url), src);
