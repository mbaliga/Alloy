// Synthetic boards for the compaction tests, built in code (never a real or owner-supplied model). Each board is a list of named boxes in the
// z-up frame most ECAD exports use: [name, [x0, x1, y0, y1, z0, z1]] with the board's top at z = 1.6. They differ in size, in the height of
// their parts, in where the connectors sit, and in parts that hang over an edge, so the compaction rules are tried on more than the starter.
import { assemblyFromMeshes, previewCache } from '../../packages/core/src/assembly.js';
import { emptyProject } from '../../packages/core/src/model.js';

const FACES = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
export function boxMesh([x0, x1, y0, y1, z0, z1], name) {
  const c = []; for (let i = 0; i < 8; i++) c.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0);
  const idx = []; for (const [a, b, d, e] of FACES) idx.push(a, b, d, a, d, e);
  return { name, attributes: { position: { array: new Float32Array(c) } }, index: { array: new Uint32Array(idx) } };
}
const centred = (L, W, T = 1.6) => ['BOARD', [-L / 2, L / 2, -W / 2, W / 2, 0, T]];

/** Name -> parts. Every board is centred on x = y = 0 (the enclosure's sections are symmetric about the centre line). */
export const BOARDS = {
  'pi zero like (65 x 30, header to 10 mm)': [centred(65, 30), ['SOC', [-8, 4, -5, 7, 1.6, 2.9]], ['HDMI', [-25.7, -14.5, -15, -8.5, 1.6, 4.8]], ['USB_A', [5.15, 12.65, -15, -9, 1.6, 4.6]], ['USB_B', [17.75, 25.25, -15, -9, 1.6, 4.6]], ['GPIO', [-25.4, 25.4, 7.7, 12.8, 1.6, 10.1]]],
  'small sensor board (40 x 24, low parts)': [centred(40, 24), ['NUT_1', [-16.75, -11.25, 3.25, 8.75, 1.6, 4]], ['NUT_2', [11.25, 16.75, -8.75, -3.25, 1.6, 4]], ['USB_C', [13.3, 20.7, -4.5, 4.5, 1.6, 4.8]]],
  'large board (100 x 60) with a tall capacitor': [centred(100, 60), ['CAP_TALL', [-30, -18, 10, 22, 1.6, 26]], ['HEADER', [-40, 40, -27, -22, 1.6, 12]], ['ETH', [38, 50, -8, 8, 1.6, 15]], ['SOC', [0, 14, -8, 6, 1.6, 4]]],
  'connectors hanging over the edges': [centred(50, 30), ['USB_OVER_FRONT', [-28.5, -19, -4, 4, 1.6, 4.4]], ['JACK_OVER_SIDE', [5, 15, 12, 17.5, 1.6, 12]], ['BUTTON', [0, 5, -3, 2, 1.6, 3.4]], ['SD_OVER_REAR', [20, 28.5, -6, 6, -1.4, 1.6]]],
  'tall header in the middle (50 x 20)': [centred(50, 20), ['HEADER_TALL', [-20, 20, -2.5, 2.5, 1.6, 13]], ['LED', [22, 24, 5, 7, 1.6, 4]], ['REG', [-24, -19, 5, 9, 1.6, 3.5]]],
  'square board, a part in each corner (45 x 45)': [centred(45, 45), ['C_NE', [14, 21, 14, 21, 1.6, 9]], ['C_NW', [-21, -14, 14, 21, 1.6, 6]], ['C_SE', [14, 21, -21, -14, 1.6, 12]], ['C_SW', [-21, -14, -21, -14, 1.6, 4]]],
  'connectors on the rear edge (60 x 28)': [centred(60, 28), ['USB_REAR_1', [27, 31.5, -10, -2, 1.6, 5.2]], ['USB_REAR_2', [27, 31.5, 2, 10, 1.6, 5.2]], ['CHIP', [-10, 2, -6, 6, 1.6, 3]], ['HEADER', [-28, 12, 11, 13.5, 1.6, 9.7]]],
  'board with its origin at a corner (off the centre line)': [['BOARD', [0, 60, 0, 30, 0, 1.6]], ['USB', [10, 18, 0, 8, 1.6, 4.6]], ['HEADER', [20, 50, 22, 27, 1.6, 9.7]]],
  'thin board, no tall parts (30 x 18)': [centred(30, 18), ['CHIP', [-6, 6, -5, 5, 1.6, 2.6]], ['PAD', [11, 14.5, -6, 6, 1.6, 2.2]]],
};

/**
 * Mounting holes of some of the boards (test data for the clamshell, milestone E3): [x, y, diameter] in the same z-up frame, through the
 * board (axis z). Placed clear of every part with room for a screw boss. The boards not listed have none, so the clamshell holds them with
 * edge clamps. A Pi Zero's 2.75 mm holes take M2.5, 3.2 mm take M3, 2.2 to 2.6 mm take M2.
 */
export const HOLES = {
  'pi zero like (65 x 30, header to 10 mm)': [[-29.5, -11.5, 2.75], [29.5, -11.5, 2.75], [-29.5, 11.5, 2.75], [29.5, 11.5, 2.75]],
  'small sensor board (40 x 24, low parts)': [[-17, -9, 2.2], [17, 9, 2.2]],
  'large board (100 x 60) with a tall capacitor': [[-46, -26, 3.2], [46, -26, 3.2], [-46, 26, 3.2], [46, 26, 3.2]],
  'tall header in the middle (50 x 20)': [[-22, -7, 2.2], [22, -7, 2.2]],
  'square board, a part in each corner (45 x 45)': [[0, -19.5, 2.4], [0, 19.5, 2.4], [-19.5, 0, 2.4], [19.5, 0, 2.4]],
  'connectors on the rear edge (60 x 28)': [[-26.5, -10.5, 2.4], [24, -10.5, 2.4], [24, 10.5, 2.4]],
};

/** A project holding a board given as parts, as an imported assembly (id 'a1'), untagged and unturned: design_enclosure orients and tags it.
 *  `holes` ([x, y, diameter] through the board's top at z = 1.6, see HOLES) are kept on the asset as its mounting holes. */
export function projectFromParts(parts, name, id = 'a1', holes = null) {
  const { asset, preview } = assemblyFromMeshes(parts.map(([n, b]) => boxMesh(b, n)), null, name);
  const board = parts.find(([n]) => n === 'BOARD');
  if (holes && holes.length) asset.holes = holes.map(([x, y, d], i) => ({ name: `H${i + 1}`, center: [x, y, board ? (board[1][4] + board[1][5]) / 2 : 0.8], axis: [0, 0, 1], diameter: d }));
  previewCache.put(id, asset, preview);
  const P = emptyProject(); P.name = name; P.assets[id] = asset;
  return P;
}

/** A project holding one of the boards as an imported assembly (id 'a1'), untagged and unturned: design_enclosure orients and tags it. */
export function boardProject(name, id = 'a1') {
  const parts = BOARDS[name]; if (!parts) throw new Error('no board ' + name);
  return projectFromParts(parts, name, id, HOLES[name]);
}
