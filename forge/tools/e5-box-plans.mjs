// E5: the station tables design_enclosure gives in box mode for the synthetic boards and the starter, as JSON on stdout. The fixture
// fixtures/e5-box-plans.json was made with this script from origin/main before E5 (`node tools/e5-box-plans.mjs <forge dir of that tree>`);
// The two boards with a connector at an edge that had no opening then (the HDMI, the ones that hang over) were made again when they got theirs.
// So were the four compact plans of the starter: its card socket ends exactly at the wall, which counts as in it at every level now, as it did at level 0.
// And so were the board whose connectors hang over its edges (the case now goes round them, so the board can slide in) and the caps' lists of plugs, which now
// name every part that keeps a way in from the rear.
// test_shapes.mjs checks that the plans are still the same, number for number, when no part has an outline.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = pathToFileURL(resolve(process.argv[2] || '.')).href;
const { BOARDS, boardProject } = await import(root + '/tools/synth-boards.mjs');
const { applyOps } = await import(root + '/../packages/core/src/model.js');
const { starterProject } = await import(root + '/src/starter.js');
export const out = {};
const cases = [...Object.keys(BOARDS).map((n) => [n, () => boardProject(n)]), ['starter', () => starterProject('a1')]];
for (const [name, mk] of cases) for (const level of [0, 1, 2]) for (const screws of [false, true]) for (const style of ['monolith', 'bullet']) {
  const P = applyOps(mk(), [{ op: 'design_enclosure', asset: 'a1', compact: level, screws, style }], { actor: 'user' }).project;
  const f = P.features.find((x) => x.type === 'enclosure');
  out[`${name}|${level}|${screws}|${style}`] = { stations: f.spec.stations, yBottom: f.spec.yBottom, xFront: f.spec.xFront, cap: f.spec.cap };
}
if (process.argv[1] && process.argv[1].endsWith('e5-box-plans.mjs')) process.stdout.write(JSON.stringify(out));
