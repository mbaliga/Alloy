// The starter board Forge opens with: a Raspberry Pi Zero 2 W as separate solids (board, SoC, two micro-USB ports, mini HDMI, GPIO
// header footprint), built in code so nothing is downloaded and no vendor model is copied. The board outline, the connector positions
// and the 65 x 30 mm size are the facts from Raspberry Pi's published mechanical drawing (templates/pi-zero-2w/SOURCE.md); the part
// heights, the SoC size and position and the power are ASSUMPTIONS and say so. z is up, as in most ECAD exports.
import { assemblyFromMeshes, previewCache } from './assembly.js';
import { emptyProject } from './model.js';
import { guessOrient, guessTags } from './assembly-design.js';

export const STARTER = {
  id: 'starter',
  name: 'Raspberry Pi Zero 2 W',
  power_W: 1.5, // assumed typical load; the board is rated for about 1 to 2 W
  note: 'Outline and ports from the official mechanical drawing; part heights, the chip and the power are assumptions.',
  prompts: [
    'Design a fitted enclosure around this board: compact, with a honeycomb pattern and vents over the chip.',
    'Make a rugged enclosure with thick walls and a cell pattern.',
    'A thin enclosure, as small as it can be, with ports open.',
  ],
};
// [name, [x0, x1, y0, y1, z0, z1]] in mm
const PARTS = [
  ['BOARD', [-32.5, 32.5, -15, 15, 0, 1.6]],
  ['RP3A0 SoC (assumed size and place)', [-8, 4, -5, 7, 1.6, 2.9]],
  ['MINI_HDMI', [-25.7, -14.5, -15, -8.5, 1.6, 4.8]],
  ['USB_DATA', [5.15, 12.65, -15, -9, 1.6, 4.6]],
  ['USB_POWER', [17.75, 25.25, -15, -9, 1.6, 4.6]],
  ['GPIO_HEADER (footprint)', [-25.4, 25.4, 7.7, 12.8, 1.6, 10.1]],
];
const FACES = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]; // outward, counter-clockwise
function boxMesh([x0, x1, y0, y1, z0, z1], name) {
  const c = []; for (let i = 0; i < 8; i++) c.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0);
  const idx = []; for (const [a, b, d, e] of FACES) idx.push(a, b, d, a, d, e);
  return { name, attributes: { position: { array: new Float32Array(c) } }, index: { array: new Uint32Array(idx) } };
}
export const starterMeshes = () => PARTS.map(([n, b]) => boxMesh(b, n));

/** The starter as { asset, preview } (the same pair a STEP import yields), without reading any file. */
export function starterAssembly() {
  const meshes = starterMeshes();
  const { asset, preview } = assemblyFromMeshes(meshes, null, STARTER.name);
  asset.starter = true; asset.power_W = STARTER.power_W;
  return { asset, preview };
}

/**
 * The project Forge opens with on a first visit: the board alone (no enclosure yet), tagged and turned flat, with its assumed heat on
 * the analysis conditions so the heat and airflow analyses have something to say as soon as an enclosure exists. Seeds the preview cache.
 */
export function starterProject(id = 'asm-starter') {
  const { asset, preview } = starterAssembly();
  asset.orient = guessOrient(asset);
  const g = guessTags(asset); asset.parts.forEach((p, i) => { p.tag = g.tags[i]; });
  asset.guess = { board: g.board >= 0, components: g.components, cases: g.cases };
  previewCache.put(id, asset, preview);
  const P = emptyProject(); P.name = 'Pi Zero enclosure'; P.assets[id] = asset;
  return P;
}
/** Re-seed the cache for a saved starter (nothing to read: it is built in code). */
export function ensureStarterPreview(id, asset) { if (asset && asset.starter && !previewCache.get(id, asset)) previewCache.put(id, asset, starterAssembly().preview); }
