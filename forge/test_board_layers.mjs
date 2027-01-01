// The copper, solder mask, silkscreen and paste of a board file are solids of their own: thin sheets on the faces of the board, or tracks in it. They are the board and never parts on it, so nothing is wrapped,
// kept clear, clamped, cooled or opened for them, whatever they are called. Pads and contacts on the board stay parts. Runs on tools/standin/kernel.mjs, a mesh stand-in for the B-rep kernel.
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { guessTags } from '../packages/core/src/assembly-design.js';
import { pcbFromTags, setTag } from '../packages/core/src/pcb-tags.js';
import { caseScrews } from '../packages/core/src/clamshell-design.js';
import { isLayer, familiesOf } from '../packages/core/src/device.js';
import { advises } from '../packages/core/src/labels.js';
import { gatherSubject } from './src/report-subject.js';
import { previewCache } from '../packages/core/src/assembly.js';
import { projectFromParts } from './tools/synth-boards.mjs'; import { standInSession } from './tools/standin/kernel.mjs';
import { starterProject } from './src/starter.js'; import { syntheticDeviceAsset } from './tools/synth-device.mjs'; import { assemblyFromMeshes } from '../packages/core/src/assembly.js'; import { applyGuess, guessOrient } from '../packages/core/src/assembly-design.js';
import Module from 'manifold-3d';

const BOARD = [0, 60, -40, 0, 0, 1.51], J1 = ['J1_USB_C_Receptacle', [25, 34, -7, 1.5, 1.6, 4.8]], U1 = ['U1_ESP32', [10, 28, -35, -15, 1.6, 4.7]], CORNERS = [[4, -4], [56, -4], [4, -36], [56, -36]].map(([x, y]) => [x, y, 3.2]);
const LAYERS = [[1, 59, -39, -1, 1.51, 1.545], [1, 59, -39, -1, -0.035, 0], [0, 60, -40, 0, 1.545, 1.555], [0, 60, -40, 0, -0.045, -0.035], [3, 50, -30, -3, 1.555, 1.565]];
const NAMES = { 'one name a kind': ['proj_copper', 'proj_copper', 'proj_soldermask', 'proj_soldermask', 'proj_silkscreen'], 'layer codes': ['F.Cu', 'B.Cu', 'F.Mask', 'B.Mask', 'F.SilkS'], 'words': ['Top Copper', 'Bottom Copper', 'Top Solder Resist', 'Bottom Solder Resist', 'Top Overlay'], 'no names': ['Solid', 'Solid 2', 'Body 3', 'Body 4', 'Part 5'] };
const make = (names, extra = []) => { const P = projectFromParts([['proj_PCB', BOARD], ...LAYERS.map((b, i) => [names[i], b]).slice(0, names.length), J1, U1, ...extra], 'layers', 'a1', null); P.assets.a1.holes = CORNERS.map(([x, y, d], i) => ({ name: `H${i + 1}`, center: [x, y, 0.8], axis: [0, 0, 1], diameter: d })); return P; };
const design = (P, architecture) => applyOps(P, [{ op: 'design_enclosure', architecture }], { actor: 'user' }).project;
const comps = (P) => P.pcb.components.map((c) => `${c.role} ${c.name}`).sort();

for (const [what, names] of Object.entries(NAMES)) test(`layers called by ${what} are the board on both faces, and the case holds the board as it does without them`, async () => {
  const S = standInSession();
  for (const how of ['clamshell', 'snap', 'sleeve']) {
    const P = design(make(names), how), bare = design(make([]), how), layers = P.assets.a1.parts.slice(1, 6); assert.ok(layers.every(isLayer), JSON.stringify(layers.map((p) => [p.name, p.tag, p.role])));
    assert.deepEqual(comps(P), comps(bare), how); const b = P.pcb.components.find((c) => c.role === 'board').box; assert.ok(Math.abs(b[3] - b[2] - 1.61) < 0.011, `the board is as thick as its layers make it: ${b[3] - b[2]}`);
    assert.deepEqual(caseScrews(P).map((s) => [s.size, s.count]), caseScrews(bare).map((s) => [s.size, s.count]), how); if (how === 'clamshell') assert.deepEqual(caseScrews(P).map((s) => [s.size, s.count]), [['M3', 4]], 'the holes of the board take the screws');
    const r = await S.build(P), rows = S.check(r.id, {}).checks.filter((c) => !c.pass && !advises(c)); assert.deepEqual([...Object.values(r.status).filter((s) => s.ok === false).map((s) => s.error), ...rows.map((c) => `${c.label}: ${c.detail}`)], [], `${what}, ${how}`); S.dispose(r.id);
  }
});
test('pads, contacts and small parts lying flat on the board stay parts', () => {
  const P = starterProject(), id = Object.keys(P.assets)[0], a = P.assets[id], g = guessTags(a); a.parts.forEach((p, i) => { if (/PADS/.test(p.name)) assert.equal(g.tags[i], 'component', p.name); }); assert.ok(!a.parts.some(isLayer), 'the starter board has no layers');
  const Q = design(make([], [['TOUCH_PAD', [40, 50, -30, -20, 1.51, 1.6]], ['U7', [40, 42, -12, -10, 1.51, 1.9]], ['Test point', [50, 51, -30, -29, 1.51, 1.55]]]), 'snap'); assert.ok(['TOUCH_PAD', 'U7', 'Test point'].every((n) => Q.pcb.components.some((c) => c.name === n || (c.members || []).length && c.members.some((m) => m === n || (m || {}).name === n)) || Q.assets.a1.parts.some((p) => p.name === n && p.tag === 'component')), comps(Q).join());
});
test('small parts with names that say nothing, lying in the thickness of the board or flat on it, are wrapped, every one of them', async () => {
  const wasm = await Module(); wasm.setup(); const a = syntheticDeviceAsset(wasm, assemblyFromMeshes, { smalls: 40 }); a.orient = guessOrient(a); const g = guessTags(a); applyGuess(a, g);
  assert.deepEqual(a.parts.filter(isLayer).map((p) => p.name), []); assert.equal(g.components, a.parts.length - 1 - g.cases, 'all but the board and the old case');
});
test('a layer that a saved design called a part is the board again; one that someone tagged stays what they said', () => {
  const old = make(NAMES.words); old.assets.a1.parts.forEach((p, i) => { p.tag = i ? 'component' : 'board'; if (i) p.role = 'inside'; });
  const P = pcbFromTags(old, 'a1').project || pcbFromTags(old, 'a1'); assert.ok(P.assets.a1.parts.slice(1, 6).every(isLayer)); assert.ok(!P.pcb.components.some((c) => /copper|resist|overlay/i.test(c.name)));
  const Q = pcbFromTags(setTag(P, 'a1', 1, 'component'), 'a1'), R = Q.project || Q; assert.ok(R.pcb.components.some((c) => /Top Copper/.test(c.name)), 'their own tag counts'); const again = pcbFromTags(R, 'a1'), T = again.project || again; assert.ok(T.pcb.components.some((c) => /Top Copper/.test(c.name)), 'and it keeps counting');
});
test('the lists and the space report count layers with the board', () => {
  const P = design(make(NAMES.words), 'sleeve'); for (const f of familiesOf(P.assets.a1)) if (/Copper|Resist|Overlay/.test(P.assets.a1.parts[f.idx[0]].name)) assert.equal(f.role, 'board', f.label);
  const sub = gatherSubject({ ...P, assets: { a1: { ...P.assets.a1, parts: P.assets.a1.parts.map((p, i) => (i === 7 ? { ...p, tag: 'case' } : p)) } } }, null, 'case', previewCache.get('a1', P.assets.a1)); assert.ok(sub.parts.filter((p) => /Copper|Resist|Overlay/.test(p.name)).every((p) => p.tag === 'board'), JSON.stringify(sub.parts.map((p) => [p.name, p.tag])));
});
