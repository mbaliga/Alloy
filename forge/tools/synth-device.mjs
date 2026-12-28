// A synthetic look-alike of a DEVICE assembly, built in code for the tests (never a real or owner-supplied model): a flex-like thin plate whose
// bounding box "wraps" tiny parts that sit in its thickness, a second smaller plate, a tiny thin speck, a battery block, a switch near one side,
// four pogo-pin-like pins pointing out of one end, two magnets, a bolt and a nut, many tiny parts with generic translator-style and part-number
// names, and a five-solid old case (two hollow halves, a clamp, a rod and a boss). Built z-up, then turned to a y-up frame like many CAD exports.
//
//   syntheticDevice(R, { smalls = 40, turned = true, deepStick = false, magnetsFlush = false }) -> [{ shape, name }]   (226 solids with smalls = 170)
// deepStick adds, under the board, four pogo pins pointing down (tips 4 mm below it), two magnets beside them (2 mm below it, Inside) and a slide switch
// that reaches 10 mm below it: a long Sticks-out part on the pins' side (round 15 Q9). magnetsFlush (with deepStick) makes the two magnets reach the
// pins' tip plane (4 mm below the board), so Inside parts hold the face out past the tips, as in a charging dock's pogo pins between two magnets (round 19 Q9).
//   syntheticDeviceStep(R, opts) -> Uint8Array (STEP bytes)
// Frame before turning: x = length, y = width, z = up. The pins point to -x, the switch to +y.
const box = (R, x, y, z, at) => R.makeBaseBox(x, y, z).translate(...at); // centred in x and y, z from at[2]

export function syntheticDevice(R, { smalls = 40, turned = true, deepStick = false, magnetsFlush = false } = {}) {
  const P = [];
  const add = (name, shape) => P.push({ name, shape });
  // the plates: the first is the board in all but name; its box holds the tiny parts below
  add('OPEN_CASCADE_STEP_TRANSLATOR-1', box(R, 32, 19, 1.7, [0, 0, 0]));
  add('FLEXPART_2', box(R, 21, 14.5, 0.9, [-2, 0, 2]));
  add('THERMAL_TAB', box(R, 0.8, 1.2, 0.1, [10, 6, 1]));        // the speck that used to be picked as the board
  // the old case: two hollow halves, a clamp, a rod and a boss (z from -8 to 24)
  const outer = box(R, 62, 40, 32, [0, 0, -8]), inner = box(R, 58, 36, 28, [0, 0, -6]), shell = outer.cut(inner), split = box(R, 80, 60, 20, [0, 0, 8]);
  add('OLD_CASING', shell.cut(split));
  add('OLD_CASING_B', shell.intersect(split));
  add('OLD_CASE_CLAMP', box(R, 40, 6, 20, [0, 17, -4]).cut(box(R, 36, 4, 16, [0, 17, -2])));
  add('CASE', box(R, 4, 4, 24, [25, 14, -6]));
  add('CASE_BOSS', box(R, 5, 5, 8, [-24, -14, -6]).cut(box(R, 2, 2, 8, [-24, -14, -6])));
  // what is inside
  add('BATTERY', box(R, 30, 12, 6, [4, 0, 2.2]));
  add('SWITCH', box(R, 7, 9, 8, [-3, 11, 1.8]));
  ['PIN', 'PIN1', 'PIN2', 'PIN3'].forEach((n, i) => add(n, box(R, 5, 1.4, 1.4, [-18.5, -4.5 + i * 3, 0.5])));
  if (deepStick) {
    [-1.8, -0.6, 0.6, 1.8].forEach((y, i) => add(`POGO_PIN${i + 1}`, box(R, 1, 1, 4, [-12, y, -4])));
    const mh = magnetsFlush ? 4 : 2; add('BASE_MAGNET1', box(R, 3, 3, mh, [-12, -6.5, -mh])); add('BASE_MAGNET2', box(R, 3, 3, mh, [-12, 6.5, -mh]));
    add('SLIDE_SWITCH', box(R, 6, 4, 10, [6, 5, -10]));
  }
  add('MAGNET1', box(R, 3, 3, 2.4, [-10, -4, 2.2])); add('MAGNET2', box(R, 3, 3, 2.4, [-10, 4, 2.2]));
  add('M3_ALLEN_BOLT', box(R, 17, 5.5, 5.5, [12, -3, 8.4])); add('M3_NUT', box(R, 5.4, 5.4, 2.4, [17, 3, 8.4]));
  add('BODY-7777', box(R, 11, 6, 5, [4, -1, 6]));
  // tiny parts: some sit in the thickness of the plate (its box wraps them), the rest stand on it; generic names, repeated part numbers
  for (let i = 0; i < smalls; i++) {
    const col = i % 12, row = Math.floor(i / 12) % 8, lay = Math.floor(i / 96);
    const x = -13 + col * 2.3, y = -7.5 + row * 2.1, z = i % 5 === 0 ? 0.4 : 1.8 + lay * 1.3;
    const name = i % 3 === 0 ? `OPEN_CASCADE_STEP_TRANSLATOR-${i + 2}` : i % 3 === 1 ? `8500000_${i + 2}` : `BODY-${5000 + i}`;
    add(name, box(R, 1.6, 1, 1.2, [x, y, z]));
  }
  if (!turned) return P;
  return P.map((p) => ({ name: p.name, shape: p.shape.rotate(90, [0, 0, 0], [1, 0, 0]).rotate(90, [0, 0, 0], [0, 0, 1]) })); // a y-up file turned about two axes, so nothing sits where the app wants it
}
export async function syntheticDeviceStep(R, opts) {
  const w = process.stdout.write; process.stdout.write = () => true;
  try { return new Uint8Array(await R.exportSTEP(syntheticDevice(R, opts)).arrayBuffer()); } finally { process.stdout.write = w; }
}
/** The same device without the B-rep kernel or a STEP file: the meshes of its boxes from Manifold, read as an assembly. For tests on the stand-in kernel. */
export function syntheticDeviceAsset({ Manifold }, fromMeshes, opts) {
  const S = (m) => ({ m, translate: (x, y, z) => S(m.translate([x, y, z])), cut: (b) => S(m.subtract(b.m)), intersect: (b) => S(m.intersect(b.m)), rotate: (deg, c, axis) => S(m.rotate(axis.map((v) => v * deg))) });
  const R = { makeBaseBox: (x, y, z) => S(Manifold.cube([x, y, z]).translate([-x / 2, -y / 2, 0])) };
  return fromMeshes(syntheticDevice(R, opts).map(({ name, shape }) => { const g = shape.m.getMesh(); return { name, attributes: { position: { array: g.vertProperties } }, index: { array: g.triVerts } }; }), null, 'device').asset;
}
