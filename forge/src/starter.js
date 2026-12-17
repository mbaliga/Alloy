// The starter board Forge opens with: a Pi Zero-size dev board (the Raspberry Pi Zero 2 W form factor) as separate named solids, built in code so
// nothing is downloaded and no vendor model is copied: the board with its rounded corners and four mounting holes, the SoC, the mini HDMI and the
// two micro USB ports, the microSD socket, the camera (CSI) connector, a fitted 2 x 20 GPIO header and the RUN and TV test pads. Each is a part with
// its own name, role and keep-out, like an imported board, so the openings and the checks treat them as real parts. The 65 x 30 mm outline, the
// mounting hole positions, the connector centres and the header line are the facts from Raspberry Pi's published mechanical drawing
// (templates/pi-zero-2w/SOURCE.md); every part height, the chip, the microSD, camera connector and test pad places, the hole diameter, the corner
// radius and the power are ASSUMPTIONS and their names or SOURCE.md say so. z is up, as in most ECAD exports.
import { ShapeUtils, Vector2 } from 'three';
import { assemblyFromMeshes, previewCache } from './assembly.js';
import { emptyProject } from './model.js';
import { guessOrient, guessTags, applyGuess } from './assembly-design.js';

export const STARTER = {
  id: 'starter',
  name: 'Raspberry Pi Zero 2 W',
  power_W: 1.5, // assumed typical load; the board is rated for about 1 to 2 W
  note: 'Outline, holes, ports and header line from the official drawing; heights, chip, microSD, camera connector, test pads and power are assumed.',
  prompts: [
    'Design a fitted enclosure around this board: compact, honeycomb pattern, vents over the chip.',
    'Make a rugged enclosure with thick walls and a cell pattern.',
    'A thin enclosure, as small as it can be, with ports open.',
  ],
};
// The board: 65 x 30 x 1.6 mm, corners rounded (radius assumed 3 mm), four holes 3.5 mm in from each edge (58 x 23 mm apart), 2.75 mm across (assumed).
export const BOARD = { x: [-32.5, 32.5], y: [-15, 15], t: 1.6, r: 3, holes: [[-29, -11.5], [29, -11.5], [-29, 11.5], [29, 11.5]], holeD: 2.75 };
// [name, [x0, x1, y0, y1, z0, z1]] in mm, on the board's top (z = 1.6). The connectors sit on the y = -15 edge at the drawing's centres (12.4,
// 41.4 and 54 mm from the left end); the header is centred on the board's length, its centre line 3.5 mm from the long edge (in line with the holes).
// Assumed (not dimensioned on the drawing): the microSD push-push socket (11.5 x 11.5 x 1.4) at the left end, the 22-way 0.5 mm camera (CSI) connector
// (17 x 4.2 x 1.2) centred on the right end, the header fitted (2 x 20 at 2.54 mm, 8.5 mm tall: the board ships without one, so this is its keep-out),
// and the two-hole RUN and TV pads (bare copper, 0.1 mm).
const PARTS = [
  ['RP3A0 SoC (assumed size and place)', [-8, 4, -5, 7, 1.6, 2.9]],
  ['MINI_HDMI', [-25.7, -14.5, -15, -8.5, 1.6, 4.8]],
  ['USB_DATA', [5.15, 12.65, -15, -9, 1.6, 4.6]],
  ['USB_POWER', [17.75, 25.25, -15, -9, 1.6, 4.6]],
  ['MICRO_SD_SOCKET', [-32.5, -21, -4, 7.5, 1.6, 3.0]],
  ['CAMERA_CONNECTOR', [28.3, 32.5, -8.5, 8.5, 1.6, 2.8]],
  ['GPIO_HEADER (assumed height)', [-25.4, 25.4, 8.96, 14.04, 1.6, 10.1]],
  ['RUN_PADS', [24.5, 26.3, 3, 6.8, 1.6, 1.7]],
  ['TV_PADS', [-14, -12.2, -6.4, -2.6, 1.6, 1.7]],
];
const FACES = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]; // outward, counter-clockwise
function boxMesh([x0, x1, y0, y1, z0, z1], name) {
  const c = []; for (let i = 0; i < 8; i++) c.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0);
  const idx = []; for (const [a, b, d, e] of FACES) idx.push(a, b, d, a, d, e);
  return { name, attributes: { position: { array: new Float32Array(c) } }, index: { array: new Uint32Array(idx) } };
}
const area2 = (pts) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0);
/** The board as one closed mesh: the rounded outline extruded through its thickness, with the four mounting holes through it. */
export function boardMesh({ x: [x0, x1], y: [y0, y1], t, r, holes, holeD } = BOARD, name = 'BOARD') {
  const N = 8, M = 24, out = [];
  for (const [cx, cy, a0] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]]) // counter-clockwise
    for (let i = 0; i <= N; i++) { const a = ((a0 + (90 * i) / N) * Math.PI) / 180; out.push(new Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a))); }
  const rings = holes.map(([hx, hy]) => { const h = []; for (let i = 0; i < M; i++) { const a = (-2 * Math.PI * i) / M; h.push(new Vector2(hx + (holeD / 2) * Math.cos(a), hy + (holeD / 2) * Math.sin(a))); } return h; }); // clockwise
  const flat = [out, ...rings].flat(), n = flat.length, pos = [], idx = [];
  for (const z of [0, t]) for (const p of flat) pos.push(p.x, p.y, z);
  for (const [a, b, c] of ShapeUtils.triangulateShape(out, rings)) {
    const up = area2([flat[a], flat[b], flat[c]]) > 0; // top faces counter-clockwise seen from above, bottom faces the other way
    if (up) { idx.push(n + a, n + b, n + c, a, c, b); } else { idx.push(n + a, n + c, n + b, a, b, c); }
  }
  let base = 0;
  for (const loop of [out, ...rings]) { // walls: the outline faces out, a hole's wall faces into the hole (both follow the loop's own direction)
    for (let i = 0; i < loop.length; i++) { const a = base + i, b = base + ((i + 1) % loop.length); idx.push(a, b, n + b, a, n + b, n + a); }
    base += loop.length;
  }
  return { name, attributes: { position: { array: new Float32Array(pos) } }, index: { array: new Uint32Array(idx) } };
}
export const starterMeshes = () => [boardMesh(BOARD, 'BOARD'), ...PARTS.map(([n, b]) => boxMesh(b, n))];

/** The starter as { asset, preview } (the same pair a STEP import yields), without reading any file. */
export function starterAssembly() {
  const meshes = starterMeshes();
  const { asset, preview } = assemblyFromMeshes(meshes, null, STARTER.name);
  asset.starter = true; asset.power_W = STARTER.power_W;
  // the mounting holes, as an imported board carries them (the clamshell's bosses and the mounts use them)
  asset.holes = BOARD.holes.map(([x, y], i) => ({ name: `H${i + 1}`, center: [x, y, BOARD.t / 2], axis: [0, 0, 1], diameter: BOARD.holeD }));
  return { asset, preview };
}

/**
 * The project Forge opens with on a first visit: the board alone (no enclosure yet), tagged and turned flat, with its assumed heat on
 * the analysis conditions so the heat and airflow analyses have something to say as soon as an enclosure exists. Seeds the preview cache.
 */
export function starterProject(id = 'asm-starter') {
  const { asset, preview } = starterAssembly();
  asset.orient = guessOrient(asset);
  applyGuess(asset, guessTags(asset));
  previewCache.put(id, asset, preview);
  const P = emptyProject(); P.name = 'Pi Zero enclosure'; P.assets[id] = asset;
  return P;
}
/** Re-seed the cache for a saved starter (nothing to read: it is built in code). */
export function ensureStarterPreview(id, asset) { if (asset && asset.starter && !previewCache.get(id, asset)) previewCache.put(id, asset, starterAssembly().preview); }
