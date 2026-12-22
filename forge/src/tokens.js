// The shared Alloy tokens (packages/tokens, MIT): the machines Forge checks against and the theme it draws with.
// Forge keeps no bed size, material density or theme colour of its own: everything below is read from the JSON at build time
// (esbuild inlines the import) or at import time under Node. test_tokens.mjs fails if a literal copy reappears in forge/src or
// index.src.html. Pure black and white (and their alpha shades) are neutrals, not tokens.
import machines from '../../packages/tokens/machines.json' with { type: 'json' };
import theme from '../../packages/tokens/theme.json' with { type: 'json' };

export const MACHINES = machines;
export const THEME = theme;

/** The default machine (the bed the print-volume checks use when a project names none). */
export const MACHINE = machines.machines.find((m) => m.id === machines.default_machine);
if (!MACHINE) throw new Error(`packages/tokens/machines.json: default_machine "${machines.default_machine}" is not in machines`);

/** A fresh [x, y, z] build volume in mm (callers may keep or change the array). */
export const bedSize = (m = MACHINE) => [m.bed_x_mm, m.bed_y_mm, m.build_z_mm];
/** A fresh [x, y] plate in mm. */
export const plateSize = (m = MACHINE) => [m.bed_x_mm, m.bed_y_mm];
/** Short name of the default machine, for check labels. */
export const BED_NAME = MACHINE.short_name;

/** Filament density by material id, g/cm³ (from the Slicer's A1 mini profiles; see machines.json "source"). */
export const DENSITY = Object.freeze(Object.fromEntries(machines.materials.map((m) => [m.id, m.density_g_cm3])));
/** Density of the default material (PLA), the weight Forge reports when a project sets none. */
export const DEFAULT_DENSITY = DENSITY[machines.default_material];
if (!Number.isFinite(DEFAULT_DENSITY)) throw new Error(`packages/tokens/machines.json: default_material "${machines.default_material}" has no density`);

// ── colours
const HEX = /^#[0-9a-f]{6}$/i;
/** '#rrggbb' to a three.js number. */
export const num = (hex) => { if (!HEX.test(hex)) throw new Error(`not a #rrggbb token: ${hex}`); return parseInt(hex.slice(1), 16); };
/** '#rrggbb' to "r,g,b": the value of each -rgb twin, for alpha shades in CSS. */
export const rgbOf = (hex) => { const n = num(hex); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };

/** UI role colours of one theme ('dark' | 'light'). */
export const ui = (name = 'dark') => theme.ui[name === 'light' ? 'light' : 'dark'];
/** A fixed palette colour by name (throws on an unknown name, so a typo cannot fall back to nothing). */
export const pal = (name) => { const v = theme.palette[name]; if (!v) throw new Error(`unknown palette token: ${name}`); return v; };
/** Viewport tokens. */
export const VIEWPORT = theme.viewport;

/** The CSS custom properties: every UI role on :root (dark) and body.light, and every palette colour on :root, each hex token with
 *  an -rgb twin for alpha shades. build.mjs puts this where index.src.html says /*@alloy-tokens*\/. */
export function themeCss(t = theme) {
  const decl = (k, v) => `--${k}:${v};` + (HEX.test(v) ? `--${k}-rgb:${rgbOf(v)};` : '');
  const roles = (o) => Object.entries(o).map(([k, v]) => decl(k, v)).join('');
  const palette = Object.entries(t.palette).map(([k, v]) => decl('pal-' + k, v)).join('');
  return `:root{${roles(t.ui.dark)}${palette}}body.light{${roles(t.ui.light)}}`;
}

/** The <meta name="theme-color"> pair (browser chrome colour per colour scheme). */
export const themeMeta = (t = theme) =>
  `<meta name="theme-color" content="${t.ui.dark.ground}" media="(prefers-color-scheme: dark)">\n<meta name="theme-color" content="${t.ui.light.ground}" media="(prefers-color-scheme: light)">`;

/** index.src.html with the tokens put in (build.mjs; tests that read the page CSS use this too). */
export function withTokens(html, t = theme) {
  if (!html.includes('/*@alloy-tokens*/') || !html.includes('<!--@alloy-theme-meta-->')) throw new Error('index.src.html: token markers missing');
  return html.replace('/*@alloy-tokens*/', () => themeCss(t)).replace('<!--@alloy-theme-meta-->', () => themeMeta(t));
}

/** The web app manifest with the ground colour put in (brand/manifest.webmanifest carries no colour; the key order is kept). */
export function manifestWithTokens(m, t = theme) {
  const out = {}, ground = t.ui.dark.ground;
  for (const [k, v] of Object.entries(m)) { if (k === 'background_color' || k === 'theme_color') continue; out[k] = v; if (k === 'display') { out.background_color = ground; out.theme_color = ground; } }
  if (!('background_color' in out)) { out.background_color = ground; out.theme_color = ground; }
  return out;
}
