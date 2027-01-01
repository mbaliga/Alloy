// Boards that differ the way real files do, made in code for tests (never a real or owner-supplied model): which plugs they have and where, holes that are round, long,
// plated or only vias, a board that lies turned or away from the origin, inches, clear space. Each says what is true of it, so a test can ask Forge for the same answer.
//
//   STEP_BOARDS  { name: { parts, holes, mouths, inside, vias } }   stepProject(wasm, name) -> the project right after a STEP import
//   IDF_BOARDS   { name: { ... } }                                  idfFiles(name) -> { emn, emp }, idfProject(wasm, name) -> the project right after an IDF import
//
// mouths: { part: side } in the file's own frame: the side its plug goes in from. inside: parts that must stay behind a closed wall. holes: [x, y, across] of the screw holes.
import { assemblyFromMeshes, previewCache } from '../../packages/core/src/assembly.js';
import { emptyProject } from '../../packages/core/src/model.js';
import { guessOrient, guessTags, applyGuess } from '../../packages/core/src/assembly-design.js';
import { readIdf, buildIdfProject } from '../src/ecad/idf.js';

const T = 1.6;
export const STEP_BOARDS = {
  'plugs that hang over, end at the edge and sit back': {
    size: [-40, 40, -25, 25], holes: [[-36, 21, 3.2], [36, 21, 3.2]], vias: [[0, 0, 0.3], [5, 12, 0.6], [-20, 3, 1.0]],
    parts: { USB_C_Receptacle: [-30, -21, -26.2, -19, T, 4.8], HDMI_A_Kycon: [-10, 5, -25, -14, T, 7.5], RJ45_Amphenol: [15, 31, -25, -4, T, 15], Micro_USB_B: [36, 40, -8, -0.5, T, 4.2], ESP32: [-10, 8, 0, 20, T, 4.7] },
    mouths: { USB_C_Receptacle: '-y', HDMI_A_Kycon: '-y', RJ45_Amphenol: '-y', Micro_USB_B: '+x' }, inside: ['ESP32'],
  },
  'a barrel jack beside a tall capacitor, a heat sink and a chip at the edge': {
    size: [-40, 40, -25, 25], holes: [[-36, -21, 2.7], [36, 21, 2.7], [-36, 21, 2.7], [36, -21, 2.7]], vias: [],
    parts: { BarrelJack_Horizontal: [-40, -26, 5, 14, T, 12.6], C1_Electrolytic: [10, 20, -5, 5, T, 14], HeatSink: [-12, 4, -6, 10, T, 16], ESP32_WROOM: [22, 40.5, -9, 9, T, 4.8], Jack_3_5mm_Audio: [-24, -17, 13.5, 27.5, T, 6.6] },
    mouths: { BarrelJack_Horizontal: '-x', Jack_3_5mm_Audio: '+y' }, inside: ['C1_Electrolytic', 'HeatSink', 'ESP32_WROOM'],
  },
  'plugs set back from the edge, a card slot and an aerial socket': {
    size: [0, 60, 0, 40], holes: [[4, 4, 3.2, 6], [56, 36, 3.2, 6]], vias: [[30, 20, 0.4]], // two long holes
    parts: { USB_C_GCT: [20, 29, 3, 10.5, T, 4.8], microSD_Hirose: [45.5, 58, 12, 26, T, 3.4], SMA_Edge: [26, 32.5, 38, 49, -2, 4.5], JST_PH_Battery: [10, 16, 18, 24, T, 7.6], Shield_CAN: [34, 44, 8, 30, T, 4] },
    mouths: { USB_C_GCT: '-y', microSD_Hirose: '+x', SMA_Edge: '+y' }, inside: ['Shield_CAN', 'JST_PH_Battery'],
  },
  'a plug, a button and a light, parts by place name only': {
    size: [-30, 30, -15, 15], holes: [[-26, -11, 2.2], [26, 11, 2.2]], vias: [[0, -10, 0.5], [2, -10, 1.02]],
    parts: { J1: [-12, -3, -15.6, -8, T, 4.8], SW1: [8, 14, -3, 3, T, 6.6], LED1: [20, 21.6, -14.6, -13.8, T, 2.4], U3: [-20, -10, -2, 10, T, 14], C7: [16, 24, 6, 14.5, T, 11] },
    mouths: { J1: '-y' }, sticks: ['SW1', 'LED1'], inside: ['U3', 'C7'],
  },
  'stands on its long edge, away from the origin': {
    size: [-40, 40, -25, 25], holes: [[-36, 21, 3.2], [36, 21, 3.2]], vias: [[0, 0, 0.3]], place: (p) => [p[0] + 210, 14 - p[2], p[1] - 95],
    parts: { USB_C_Receptacle: [-30, -21, -26.2, -19, T, 4.8], HDMI_A_Kycon: [-10, 5, -25, -14, T, 7.5], Transformer: [10, 30, -4, 16, T, 17] },
    mouths: { USB_C_Receptacle: '-y', HDMI_A_Kycon: '-y' }, inside: ['Transformer'],
  },
};

const DIR = { '-x': [-1, 0, 0], '+x': [1, 0, 0], '-y': [0, -1, 0], '+y': [0, 1, 0] };
const meshOf = (m, name, place) => {
  const r = m.getMesh(), n = r.numProp, V = r.vertProperties, pos = new Float32Array(V.length / n * 3);
  for (let i = 0, j = 0; i < V.length; i += n, j += 3) { const q = place([V[i], V[i + 1], V[i + 2]]); pos.set(q, j); }
  return { name, attributes: { position: { array: pos } }, index: { array: new Uint32Array(r.triVerts) } };
};
/** The project a STEP import of this board makes (forge/src/main.js doImportAssembly): turned, tagged, no enclosure yet. */
export function stepProject(wasm, name, id = 'a1') {
  const { Manifold, CrossSection } = wasm, B = STEP_BOARDS[name], place = B.place || ((p) => p), [x0, x1, y0, y1] = B.size;
  let plate = CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]);
  for (const [x, y, d, len] of [...B.holes, ...B.vias]) { const c = CrossSection.circle(d / 2, 24); plate = plate.subtract(len ? CrossSection.hull([c.translate([x - (len - d) / 2, y]), c.translate([x + (len - d) / 2, y])]) : c.translate([x, y])); }
  const box = (b) => Manifold.cube([b[1] - b[0], b[3] - b[2], b[5] - b[4]]).translate([b[0], b[2], b[4]]);
  const { asset, preview } = assemblyFromMeshes([meshOf(plate.extrude(T), 'PCB', place), ...Object.entries(B.parts).map(([n, b]) => meshOf(box(b), n, place))], null, name);
  asset.orient = guessOrient(asset); applyGuess(asset, guessTags(asset)); previewCache.put(id, asset, preview);
  const P = emptyProject(); P.name = name; P.assets[id] = asset; return P;
}
/** The way a side of the file's board points in the file's frame, after the board was laid the way it is (place). */
export const sideVector = (name, side) => { const B = STEP_BOARDS[name], p = B.place || ((q) => q), o = p([0, 0, 0]); return p(DIR[side]).map((v, i) => v - o[i]); };

// ── IDF: a board outline, a drill table, a library and where its parts stand
const L = { USB_C_RECEPTACLE: ['TYPE-C-31-M-12', 3.2, 9, 7.5], MICRO_USB_B: ['105017-0001', 2.6, 7.5, 5], HDMI_A: ['10029449', 5.5, 15, 11], LED_0603: ['GREEN', 0.8, 1.6, 0.8], SW_TACT_6X6: ['B3F', 5, 6, 6], QFN48: ['STM32', 1, 7, 7], CP_RADIAL_D8: ['100uF', 12, 8, 8], RJ45_JACK: ['RJHSE-5380', 13.4, 16, 16] };
export const IDF_BOARDS = {
  'five things to reach, in mm': {
    unit: 'MM', size: [60, 30], holes: [[3, 27, 3.2, 'MTG'], [57, 27, 3.2, 'MTG'], [57, 3, 3.2, 'MTG'], [30, 12, 0.3, 'VIA'], [20, 12, 1, 'PIN']], keepouts: [],
    parts: { J1: ['USB_C_RECEPTACLE', 10, 2.25], J2: ['MICRO_USB_B', 25, 2.5], J3: ['HDMI_A', 42, 5.5], D1: ['LED_0603', 8, 26], SW1: ['SW_TACT_6X6', 30, 20], U1: ['QFN48', 45, 20], C1: ['CP_RADIAL_D8', 18, 20] },
    mouths: { J1: '-y', J2: '-y', J3: '-y' }, sticks: ['D1', 'SW1'], inside: ['U1', 'C1'],
  },
  'inches as THOU, with clear space over one end': {
    unit: 'THOU', size: [80, 50], holes: [[4, 4, 3.2, 'MTG'], [76, 46, 3.2, 'MTG'], [40, 25, 0.4, 'VIA']], keepouts: [['TOP', 14, [2, 30, 12, 44]], ['BOTTOM', 4, [60, 2, 78, 12]]],
    parts: { J1: ['RJ45_JACK', 20, 7.5], J2: ['USB_C_RECEPTACLE', 77, 25, 90], U1: ['QFN48', 50, 30], C1: ['CP_RADIAL_D8', 60, 40] },
    mouths: { J1: '-y', J2: '+x' }, inside: ['U1', 'C1'],
  },
};
/** The .emn and .emp text of one of them. */
export function idfFiles(name) {
  const B = IDF_BOARDS[name], k = B.unit === 'THOU' ? 1 / 0.0254 : 1, u = (v) => +(v * k).toFixed(4), ring = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => `0 ${u(x)} ${u(y)} 0`).join('\n');
  const used = [...new Set(Object.values(B.parts).map((p) => p[0]))], head = (what) => `.HEADER\n${what} 3.0 "test" 2026/01/10.00:00:00 1\n`;
  const emp = `${head('LIBRARY_FILE')}.END_HEADER\n` + used.map((g) => { const [part, h, w, d] = L[g]; return `.ELECTRICAL\n"${g}" "${part}" ${B.unit} ${u(h)}\n${ring(-w / 2, -d / 2, w / 2, d / 2)}\n.END_ELECTRICAL\n`; }).join('');
  const emn = `${head('BOARD_FILE')}"${name}" ${B.unit}\n.END_HEADER\n.BOARD_OUTLINE ECAD\n${u(T)}\n${ring(0, 0, ...B.size)}\n.END_BOARD_OUTLINE\n`
    + `.DRILLED_HOLES\n${B.holes.map(([x, y, d, type]) => `${u(d)} ${u(x)} ${u(y)} ${type === 'VIA' || type === 'PIN' ? 'PTH' : 'NPTH'} BOARD ${type} ECAD`).join('\n')}\n.END_DRILLED_HOLES\n`
    + B.keepouts.map(([side, h, r]) => `.PLACE_KEEPOUT ECAD\n${side} ${u(h)}\n${ring(...r)}\n.END_PLACE_KEEPOUT\n`).join('')
    + `.PLACEMENT\n${Object.entries(B.parts).map(([ref, [g, x, y, rot = 0]]) => `"${g}" "${L[g][0]}" ${ref}\n${u(x)} ${u(y)} 0 ${rot} TOP PLACED`).join('\n')}\n.END_PLACEMENT\n`;
  return { emn, emp };
}
/** The project an IDF import of this board makes. */
export async function idfProject(wasm, name, id = 'a1') { const { emn, emp } = idfFiles(name), r = await buildIdfProject(readIdf(emn, emp), wasm, id); previewCache.put(id, r.asset, r.preview); return r.project; }
