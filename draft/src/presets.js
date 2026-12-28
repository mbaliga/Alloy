// Frame presets: paper, icons and the common screen and social sizes. Sizes are stored in millimetres like everything else; a
// preset in pixels is converted with 96 px to the inch, as the browser does.
import { UNITS } from './units.js';

const mm = (w, h) => ({ w, h, unit: 'mm' }), inch = (w, h) => ({ w: w * UNITS.in, h: h * UNITS.in, unit: 'in' }), px = (w, h) => ({ w: w * UNITS.px, h: h * UNITS.px, unit: 'px' });

/** Groups in the order the picker shows them. ISO 216 sizes, US paper sizes, square icon sizes and screen and social sizes. */
export const PRESETS = [
  { group: 'Paper', items: [
    { id: 'a0', name: 'A0', ...mm(841, 1189) }, { id: 'a1', name: 'A1', ...mm(594, 841) }, { id: 'a2', name: 'A2', ...mm(420, 594) },
    { id: 'a3', name: 'A3', ...mm(297, 420) }, { id: 'a4', name: 'A4', ...mm(210, 297) }, { id: 'a5', name: 'A5', ...mm(148, 210) }, { id: 'a6', name: 'A6', ...mm(105, 148) },
    { id: 'letter', name: 'Letter', ...inch(8.5, 11) }, { id: 'legal', name: 'Legal', ...inch(8.5, 14) }, { id: 'tabloid', name: 'Tabloid', ...inch(11, 17) },
  ] },
  { group: 'Icons', items: [16, 24, 32, 48, 64, 128, 256, 512].map((s) => ({ id: `icon${s}`, name: `Icon ${s}`, ...px(s, s) })) },
  { group: 'Screens and social', items: [
    { id: 'phone', name: 'Phone', ...px(390, 844) }, { id: 'tablet', name: 'Tablet', ...px(834, 1194) }, { id: 'desktop', name: 'Desktop', ...px(1440, 1024) },
    { id: 'ig-post', name: 'Instagram post', ...px(1080, 1080) }, { id: 'ig-story', name: 'Instagram story', ...px(1080, 1920) },
    { id: 'yt-thumb', name: 'YouTube thumbnail', ...px(1280, 720) }, { id: 'x-post', name: 'X post', ...px(1600, 900) }, { id: 'li-post', name: 'LinkedIn post', ...px(1200, 627) },
  ] },
];
export const PRESET = Object.fromEntries(PRESETS.flatMap((g) => g.items).map((p) => [p.id, Object.freeze(p)]));
/** The same preset turned on its side. */
export const landscape = (p) => ({ ...p, w: Math.max(p.w, p.h), h: Math.min(p.w, p.h) });
