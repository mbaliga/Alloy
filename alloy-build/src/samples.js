// Starting points. Each is a list of ops, so a sample goes through the same checks as anything a person or a model does.
import { emptyDoc, applyOps } from './doc.js';

/** A made-up hillside round the two-storey house, in millimetres: level where the house stands, rising behind it to a knoll, a dip to the west. */
function hillside() {
  const pts = []; for (let x = -26; x <= 38; x += 2) for (let y = -24; y <= 36; y += 2) {
    const d = Math.hypot(Math.max(0, -x - 1.5, x - 12.5), Math.max(0, -y - 1.5, y - 10.9)), k = Math.min(1, d / 7), z = 0.07 * (y - 4) + 2.2 * Math.exp(-((x - 26) ** 2 + (y - 26) ** 2) / 160) - 1.7 * Math.exp(-((x + 15) ** 2 + (y - 14) ** 2) / 45);
    pts.push([x * 1000, y * 1000, Math.round(1000 * z * k * k * (3 - 2 * k)) - 150]);
  } return pts;
}

export const SAMPLES = {
  house: { label: 'Two-storey house', name: 'Two-storey house', ops: [
    { op: 'add_walls', closed: true, pts: [[0, 0], [11000, 0], [11000, 5200], [6200, 5200], [6200, 9400], [0, 9400]] }, // w1..w6
    { op: 'add', type: 'wall', a: [4400, 0], b: [4400, 5200], t: 115 }, { op: 'add', type: 'wall', a: [0, 5200], b: [6200, 5200], t: 115 }, // w7 w8
    { op: 'add', type: 'wall', a: [4400, 2400], b: [0, 2400], t: 115 }, // w9
    { op: 'add', type: 'slab' },
    { op: 'add', type: 'door', wall: 'w1', at: 8800, w: 1100, side: 'left', hinge: 'end' }, { op: 'add', type: 'window', wall: 'w1', at: 6500, w: 2100, h: 1500, sill: 600 },
    { op: 'add', type: 'window', wall: 'w2', at: 2600, w: 2400, h: 1500, sill: 600 }, { op: 'add', type: 'door', wall: 'w3', at: 2400, w: 2700, h: 2300, kind: 'sliding' },
    { op: 'add', type: 'window', wall: 'w1', at: 1500, w: 700, h: 700, sill: 1400 }, { op: 'add', type: 'window', wall: 'w6', at: 5600, w: 1500, h: 1100, sill: 1000 },
    { op: 'add', type: 'window', wall: 'w6', at: 2200, w: 1800, h: 1300 }, { op: 'add', type: 'window', wall: 'w5', at: 3100, w: 1800, h: 1300 }, { op: 'add', type: 'window', wall: 'w4', at: 2900, w: 1500, h: 1300 },
    { op: 'add', type: 'door', wall: 'w7', at: 1200, w: 800, hinge: 'start', side: 'left' }, { op: 'add', type: 'door', wall: 'w7', at: 3800, w: 1200, kind: 'opening' }, { op: 'add', type: 'door', wall: 'w8', at: 5300, w: 900, hinge: 'end', side: 'left' },
    { op: 'name_room', at: [8000, 2600], name: 'Living' }, { op: 'name_room', at: [2200, 1200], name: 'Bath' }, { op: 'name_room', at: [2200, 3800], name: 'Kitchen' }, { op: 'name_room', at: [3000, 7300], name: 'Bedroom' },
    { op: 'copy_level', from: 'L0', name: 'First' }, { op: 'remove', ids: ['d6', 'd7'] }, { op: 'add', type: 'window', wall: 'w10', at: 8800, w: 1500, h: 1500, sill: 600 }, { op: 'add', type: 'window', wall: 'w12', at: 2400, w: 1800, h: 1300 },
    { op: 'add', type: 'stair', level: 'L0', at: [5000, 4100], dir: 0, w: 900, kind: 'dogleg', turn: 'right', tread: 260 },
    { op: 'add', type: 'roof', level: 'L1', kind: 'gable', pitch: 28, overhang: 600 },
    { op: 'set_project', name: 'Two-storey house' },
  ] },
  studio: { label: 'One-room studio', name: 'Studio', ops: [
    { op: 'add_walls', closed: true, pts: [[0, 0], [6000, 0], [6000, 4200], [0, 4200]] }, { op: 'add', type: 'wall', a: [4300, 0], b: [4300, 1900], t: 115 }, { op: 'add', type: 'wall', a: [4300, 1900], b: [6000, 1900], t: 115 },
    { op: 'add', type: 'slab' }, { op: 'add', type: 'roof', kind: 'flat', overhang: 0, parapet: 900, mat: 'concrete' },
    { op: 'add', type: 'door', wall: 'w1', at: 3400, w: 1000 }, { op: 'add', type: 'window', wall: 'w1', at: 1400, w: 1800, h: 1500, sill: 600 }, { op: 'add', type: 'window', wall: 'w3', at: 3000, w: 2400, h: 1300 }, { op: 'add', type: 'window', wall: 'w2', at: 950, w: 600, h: 600, sill: 1500 }, { op: 'add', type: 'door', wall: 'w5', at: 800, w: 750, hinge: 'start', side: 'right' },
    { op: 'name_room', at: [2000, 2500], name: 'Living' }, { op: 'name_room', at: [5200, 900], name: 'Bath' }, { op: 'set_project', name: 'Studio' },
  ] },
};
SAMPLES.slope = { label: 'House on a slope', name: 'House on a slope', ops: [...SAMPLES.house.ops, { op: 'set_ground', grade: 'A', points: hillside(), source: 'a made-up survey' }, { op: 'set_project', name: 'House on a slope' }] };
export function sample(key) { const s = SAMPLES[key]; return applyOps(emptyDoc(s.name), s.ops, { actor: 'user' }).doc; }
