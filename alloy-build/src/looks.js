// The shapes a part can take, as small pictures: shown beside a picked part and in the menu at the cursor, tried on the part itself.
// Each is { field, label, opts: [[value, name, picture]] }; a picture is a path on a 28 x 22 grid, seen from above unless it only makes sense from the side.
const pic = (d, more = '') => `<svg class="look" viewBox="0 0 28 22" aria-hidden="true"><path d="${d}"/>${more}</svg>`, fill = (d) => `<path class="fill" d="${d}"/>`;
const TREADS = 'M3 8H25V14H3zM7 8v6M11 8v6M15 8v6M19 8v6', L = 'M3 13H25V3H19V19H3zM7 13v6M11 13v6M15 13v6M19 13v6M19 9h6M19 6h6';
export const LOOKS = {
  stair: [{ field: 'kind', label: 'Shape', opts: [['straight', 'Straight', pic(TREADS)], ['corner', 'L-shaped', pic(L)], ['dogleg', 'Dog-leg', pic('M4 4H24V18H4zM19 4V18M4 11H19M8 4v14M12 4v14M16 4v14')], ['well', 'U-shaped', pic('M3 2H25V20H3V15H19V7H3zM7 2v5M11 2v5M15 2v5M7 15v5M11 15v5M15 15v5M19 11h6')]] }, { field: 'turn', label: 'Goes', show: (e) => e.kind !== 'straight', opts: [['left', 'Left', pic('M22 19V9H8M12 5L8 9l4 4')], ['right', 'Right', pic('M6 19V9H20M16 5l4 4-4 4')]] }],
  door: [{ field: 'kind', label: 'Kind', opts: [['swing', 'Swing', pic('M2 18h5M21 18h5M7 18V4A14 14 0 0 1 21 18')], ['double', 'Double', pic('M2 18h3M23 18h3M5 18V9A9 9 0 0 1 14 18A9 9 0 0 1 23 9V18')], ['sliding', 'Sliding', pic('M2 13h6M20 13h6M7 11H20M10 15H24M10 7h8M15 4l3 3-3 3')], ['opening', 'No leaf', pic('M2 9v5h5V9zM21 9v5h5V9z', fill('M2 9v5h5V9zM21 9v5h5V9z'))]] }],
  wall: [{ field: 'kind', label: 'Kind', opts: [['solid', 'Solid', pic('M3 8H25V14H3z', fill('M3 8H25V14H3z'))], ['curtain', 'Glass', pic('M3 9H25V13H3zM10 7v8M18 7v8')]] }],
  roof: [{ field: 'kind', label: 'Shape', opts: [['flat', 'Flat', pic('M3 9H25V13H3zM5 13v6M23 13v6')], ['gable', 'Gable', pic('M2 13L14 4L26 13M5 11v8h18v-8')], ['hip', 'Hip', pic('M2 14L9 5H19L26 14zM9 5L5 14M19 5l4 9M5 14v5h18v-5')], ['shed', 'Shed', pic('M2 13L26 4M5 12v7h18V5')]] }],
  column: [{ field: 'shape', label: 'Shape', opts: [['rect', 'Square', pic('M8 5H20V17H8z')], ['round', 'Round', pic('M14 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14')]] }],
  railing: [{ field: 'kind', label: 'Kind', opts: [['bars', 'Bars', pic('M2 5H26M2 18H26M5 5v13M9 5v13M14 5v13M19 5v13M23 5v13')], ['glass', 'Glass', pic('M2 5H26M4 8H12V18H4zM16 8H24V18H16z')], ['cable', 'Wires', pic('M2 5H26M4 5v13M24 5v13M4 9h20M4 13h20M4 17h20')]] }],
  volume: [{ field: 'mode', label: 'Kind', opts: [['add', 'Solid', pic('M6 7l8-4 8 4v8l-8 4-8-4zM6 7l8 4 8-4M14 11v8')], ['cut', 'Cut-out', pic('M3 3H25V19H3zM10 8H18V14H10z')]] }],
  dormer: [{ field: 'kind', label: 'Shape', opts: [['gable', 'Gable', pic('M7 10L14 4L21 10M9 9v9h10V9')], ['shed', 'Shed', pic('M7 6L22 9M9 7v11h11V9')]] }],
};
export const looksOf = (e) => (LOOKS[e?.type] || []).filter((l) => !l.show || l.show(e));
