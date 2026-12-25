// Rules that hold for every board, not only for the example Forge opens with (headless): a set of made-up boards (tools/varied-boards.mjs), read as a STEP or an IDF import
// reads them, designed in all four kinds of case and judged on the stand-in kernel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advises } from '../packages/core/src/labels.js';
import Module from 'manifold-3d';
import { applyOps } from '../packages/core/src/model.js';
import { apply3, orientOf } from '../packages/core/src/assembly.js';
import { mountingHoles } from '../packages/core/src/clamshell-design.js';
import { reachOf, boardSide } from '../packages/core/src/device.js';
import { plateHoles } from '../packages/core/src/board-holes.js';
import { localPlan } from './src/local-prompt.js';
import { STEP_BOARDS, IDF_BOARDS, stepProject, idfProject, sideVector } from './tools/varied-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup();
const KINDS = ['sleeve', 'clamshell', 'snap', 'slide'];
const design = (P, architecture, more = {}) => applyOps(P, [{ op: 'design_enclosure', architecture, ...more }], { actor: 'user' });
const dirName = (v) => { const a = v.findIndex((x) => Math.abs(x) > 0.5); return (v[a] > 0 ? '+' : '-') + 'xyz'[a]; };
const S = standInSession();
async function judged(P, o = {}) { const b = await S.build(P), c = S.check(b.id, o); S.dispose(b.id); return { c, err: Object.values(b.status).filter((s) => s.ok === false).map((s) => s.error), bad: c.checks.filter((x) => !x.pass && !advises(x)).map((x) => `${x.label}: ${x.detail}`) }; }
const openRow = (c) => c.checks.find((x) => /has an opening through the wall/.test(x.label));

const cases = [...Object.keys(STEP_BOARDS).map((n) => ({ n, B: STEP_BOARDS[n], make: async () => stepProject(wasm, n), side: (s) => sideVector(n, s) })),
  ...Object.keys(IDF_BOARDS).map((n) => ({ n: 'IDF: ' + n, B: IDF_BOARDS[n], idf: true, make: () => idfProject(wasm, n), side: (s) => ({ '-x': [-1, 0, 0], '+x': [1, 0, 0], '-y': [0, 0, 1], '+y': [0, 0, -1] })[s] }))];

for (const { n, B, idf, make, side } of cases) for (const arch of KINDS) {
  test(`${n}, ${arch}: every plug opens on its own side, nothing kept inside opens, the names and the screw holes are the file's`, async () => {
    const P0 = await make(), r = design(P0, arch), P = r.project, a = Object.values(P.assets)[0], M = orientOf(a), comp = (x) => P.pcb.components.find((c) => c.name === x);
    for (const [part, s] of Object.entries(B.mouths)) {
      const c = comp(part), want = dirName(apply3(M, side(s))); assert.ok(c, part + ' has room of its own');
      assert.equal(c.opening, want, `${part} opens on ${want}`); assert.equal(P.pcb.cutouts.filter((x) => x.name === 'port: ' + part).length, 1, `${part} has one opening`);
      assert.equal(a.parts[c.part].role, 'sticks', `${part} is listed as sticking out`);
    }
    for (const part of B.inside) { assert.equal(comp(part).opening, undefined, `${part} has no opening`); assert.equal(a.parts[comp(part).part].role, 'inside'); }
    if (arch !== 'slide') for (const part of B.sticks || []) assert.ok(comp(part).opening, `${part} is reached`);
    assert.equal(P.pcb.cutouts.some((c) => /keep-out/i.test(c.name)), false, 'clear space makes no hole');
    const holes = mountingHoles(P, Object.keys(P.assets)[0]).holes; assert.deepEqual(holes.map((h) => h.d).sort(), B.holes.filter((h) => !idf || h[3] === 'MTG').map((h) => h[2]).sort(), 'every screw hole, and no via');
    if (arch === 'clamshell') assert.ok(!r.log.some((l) => /has no mounting holes/.test(l)), r.log.join('|'));
    const { c, err, bad } = await judged(P); assert.deepEqual(err, []); assert.deepEqual(bad, []);
    assert.ok(openRow(c).pass, openRow(c).detail);
  });
}

test('a plug at the edge without an opening is named by the scorecard, and one a person marked Inside is listed, not failed', async () => {
  const P = design(stepProject(wasm, 'plugs that hang over, end at the edge and sit back'), 'sleeve').project, Q = structuredClone(P);
  Q.pcb.cutouts = Q.pcb.cutouts.filter((c) => c.name !== 'port: HDMI_A_Kycon'); delete Q.pcb.components.find((c) => c.name === 'HDMI_A_Kycon').opening;
  const row = openRow((await judged(Q)).c); assert.equal(row.pass, false); assert.match(row.detail, /no opening: HDMI_A_Kycon at the board's edge/);
  const i = P.assets.a1.parts.findIndex((p) => p.name === 'HDMI_A_Kycon'), R = applyOps(P, [{ op: 'set_part_role', asset: 'a1', part: i, role: 'inside' }, { op: 'design_enclosure' }], { actor: 'user' }).project;
  const said = openRow((await judged(R)).c); assert.ok(said.pass, said.detail); assert.match(said.detail, /marked Inside: HDMI_A_Kycon/);
});

test('names decide only where they can: a chip for a plug is no plug, a plug in the middle of the board opens nothing, a cut corner of the board goes by the way the plug faces', () => {
  const board = { min: [-40, 0, -25], max: [40, 1.6, 25] }, at = (name, x0, x1, z0, z1, y1 = 5, what) => ({ name, what, bbox: { min: [x0, 1.6, z0], max: [x1, y1, z1] } });
  for (const n of ['USB_Hub_IC', 'HDMI_ESD_Array', 'Ethernet_PHY', 'ESP32_WROOM', 'C12', 'R4', 'CAP_TALL', 'U7']) assert.equal(reachOf(at(n, 30, 40, -5, 5), board).sticks, false, n);
  for (const n of ['HDMI_A', 'RJ45', 'BarrelJack_Horizontal', 'DC_BARREL', 'MicroUSB', 'SMA', 'JST_XH', 'microSD', 'Screw_Terminal_01x02', 'TerminalBlock_Phoenix', 'AudioJack3', 'Conn_01x04', 'DisplayPort', 'J4', 'CN1']) assert.deepEqual(Object.keys(reachOf(at(n, 30, 40, -5, 5), board)), ['sticks', 'mouth'], n);
  assert.equal(reachOf(at('JST_XH', -5, 5, -5, 5), board).sticks, false); assert.equal(reachOf(at('BODY-12', 30, 40.7, -5, 5), board).sticks, true); assert.equal(reachOf(at('J9', 30, 40, -5, 5, 5, 'HDMI_A'), board).mouth, 'wide');
  assert.equal(boardSide([25, 40, 0, 6, 14, 25], [-40, 40, 0, 2, -25, 25]).d, '+z'); assert.equal(boardSide([26, 40, 0, 6, 16, 25], [-40, 40, 0, 2, -25, 25], true).d, '+x');
});

test('a design from before a plug was known by its name gets its opening when it is made again, and a part tagged by hand too', () => {
  const P = stepProject(wasm, 'plugs that hang over, end at the edge and sit back'), h = P.assets.a1.parts.find((p) => p.name === 'HDMI_A_Kycon'); h.role = 'inside';
  assert.equal(design(P, 'sleeve').project.pcb.components.find((c) => c.name === 'HDMI_A_Kycon').opening, '+z');
  delete h.role; h.tag = 'component'; assert.equal(design(P, 'sleeve').project.pcb.components.find((c) => c.name === 'HDMI_A_Kycon').opening, '+z');
});

test('what the library calls a part finds it: "make the HDMI opening bigger" on a board that calls it J3', async () => {
  const P = design(await idfProject(wasm, 'five things to reach, in mm'), 'sleeve').project;
  for (const [t, name] of [['make the HDMI opening bigger', 'J3'], ['make the micro usb opening bigger', 'J2'], ['make the J1 opening bigger', 'J1']]) { const p = localPlan(t, P, {}); assert.equal(p.ops[0].op, 'set_port', p.say); assert.equal(p.ops[0].part, name); }
});

test('the holes of a board read before they were kept come from its preview; a countersink counts by its narrow end, a blind hole and a square one do not', () => {
  const P = stepProject(wasm, 'a plug, a button and a light, parts by place name only'); for (const p of P.assets.a1.parts) delete p.holes;
  assert.equal(mountingHoles(design(P, 'clamshell').project, 'a1').holes.length, 2);
  const { Manifold } = wasm, m = Manifold.cube([40, 20, 1.6]).subtract(Manifold.cylinder(1.8, 1.6, 2.6, 24).translate([5, 10, -0.1])).subtract(Manifold.cylinder(1, 1.6, 1.6, 24).translate([20, 10, 1])).subtract(Manifold.cube([3, 3, 4]).translate([30, 10, -1])).getMesh();
  assert.deepEqual(plateHoles(m.vertProperties, m.triVerts).map((h) => [h.center[0], h.center[1], Math.round(h.diameter * 10) / 10]), [[5, 10, 3.3]]);
});
