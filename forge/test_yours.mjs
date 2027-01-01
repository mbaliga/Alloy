// What a person set stays when Forge makes a thing again. packages/core/src/yours.js is the one list of both kinds of fields; here every field that a design writes, that an op takes or
// that a panel sets has to be in it, and every field on the person's side has to come through each way of making the thing again. A new field that is not listed fails the first test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, defaultFeature, fieldsFor, emptyPcb, migrate, newId } from '../packages/core/src/model.js';
import { YOURS, unlisted, carryAssembly } from '../packages/core/src/yours.js';
import { designEnclosure, readAgain } from '../packages/core/src/assembly-design.js';
import { pcbFromTags, setOrient } from '../packages/core/src/pcb-tags.js';
import { starterProject } from './src/starter.js';
import { setCaseField } from './src/case-fields.js';

const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, ASM = 'asm-starter', clone = (x) => JSON.parse(JSON.stringify(x));
const design = (o = {}, P = starterProject()) => run(P, { op: 'design_enclosure', ...o });
const enc = (P) => P.features.find((f) => f.type === 'enclosure'), comp = (P, n) => P.pcb.components.find((c) => c.name === n), at = (P, n) => comp(P, n).part;
const WAYS = [{}, { compact: 1 }, { compact: 2, style: 'cell' }, { architecture: 'clamshell' }, { architecture: 'snap' }, { architecture: 'slide' }, { style: 'organic' }, { style: 'bullet' }, { screws: false, fastener: 'M3' }, { vents: false }];
const DESIGNS = WAYS.map((o) => design(o));
const src = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

test('every field a design writes, an op takes or a panel sets is in the list, on one side only', () => {
  const missing = new Set(), see = (what, o) => { for (const k of Object.keys(o || {})) if (unlisted(what, k)) missing.add(`${what}.${k}`); };
  for (const P of DESIGNS) {
    see('pcb', P.pcb); P.pcb.components.forEach((c) => see('component', c)); see('assembly', P.assets[ASM]); P.assets[ASM].parts.forEach((p) => see('part', p));
    see('enclosure', enc(P)); see('spec', enc(P).spec); P.features.filter((f) => f.row).forEach((f) => see('row', f));
  }
  see('pcb', emptyPcb()); see('enclosure', Object.fromEntries(fieldsFor('enclosure').map((f) => [f.k, 1]))); see('row', defaultFeature('slot'));
  const words = (what, text, re) => { let n = 0; for (const m of text.matchAll(re)) { n++; if (unlisted(what, m[1])) missing.add(`${what}.${m[1]}`); } assert.ok(n > 1, `the source still reads as this test expects (${what})`); };
  const model = src('../packages/core/src/model.js'), check = model.slice(model.indexOf('export function validateComponent'), model.indexOf('Stiffness class of a part on the board'));
  words('component', check, /(?<!\.)\bc\.(\w+)/g); words('component', src('./src/pcb-ui.js'), /setPart\(c\.name, \{ (\w+):/g); words('component', src('../packages/core/src/assembly-design.js'), /\bcp\.(\w+) = /g);
  words('part', src('../packages/core/src/part-ops.js'), /\bp\.(\w+) = /g); words('part', src('../packages/core/src/device.js'), /\bp\.(\w+) = /g); words('pcb', src('../packages/core/src/part-overrides.js'), /pcb\.(\w+)\[/g);
  words('spec', src('../packages/core/src/assembly-design.js'), /\bspec\.(\w+) = /g);
  assert.deepEqual([...missing], [], 'say in packages/core/src/yours.js whose field it is');
  for (const [what, l] of Object.entries(YOURS)) { assert.deepEqual(l.yours.filter((k) => l.made.includes(k)), [], what); assert.equal(new Set(l.yours).size, l.yours.length); }
  assert.ok(unlisted('component', 'colour'), 'a new field is not listed by itself');
});

const HEADER = design().pcb.components.find((c) => /HEADER/.test(c.name)).name, BOARD = design().pcb.components.find((c) => c.role === 'board').name;
/** One value for each field of a part's keep-out that is the person's. */
const SET = { mass_g: 12, stiffness: 'compliant', shock_limit_g: 800, locked: true, clearance: 'loose', sensitive: true, emitter: { direction: [0, 1, 0], beamR: 2, reach: 9 }, edgeSlot: { y: [0, 2], depth: 1 }, exposed: { dir: '+y', label: 'pins' }, paddle: { shrink: 0.2, label: 'p' } };
const AGAIN = {
  'a thicker wall': (P) => setCaseField(P, enc(P).id, 'wall', '2').project, 'a wall in words': (P) => run(P, { op: 'design_enclosure', wall: 2.4 }), 'a compact case': (P) => run(P, { op: 'design_enclosure', compact: 2 }),
  'a clamshell': (P) => run(P, { op: 'design_enclosure', architecture: 'clamshell' }), 'a snap-fit': (P) => run(P, { op: 'design_enclosure', architecture: 'snap' }), 'a sliding lid': (P) => run(P, { op: 'design_enclosure', architecture: 'slide' }),
  'an organic body': (P) => run(P, { op: 'design_enclosure', style: 'organic' }), 'a parameter for the wall': (P) => run(P, { op: 'update_feature', id: enc(P).id, set: { wall: 'skin' } }, { op: 'set_param', name: 'skin', expr: '2.2' }),
  'part shapes': (P) => run(P, { op: 'set_part_shapes', mode: 'real' }, { op: 'set_part_shapes', mode: 'box' }), 'the parts guessed again': (P) => run(P, { op: 'design_enclosure', retag: true }),
  'keep-outs from the tags': (P) => pcbFromTags(P, ASM).project, 'the file read again': (P) => run(readAgain(P, ASM, fresh(P)).project, { op: 'design_enclosure' }), 'the board turned': (P) => pcbFromTags(setOrient(setOrient(P, ASM, 'y'), ASM, 'y', -1), ASM).project,
  'a cap': (P) => setCaseField(P, enc(P).id, 'cap', 'push-fit').project, 'no vents': (P) => run(P, { op: 'design_enclosure', vents: false }),
};
/** The board as its file gives it: nothing set yet. */
function fresh(P) { const a = clone(starterProject().assets[ASM]); a.parts = a.parts.map(({ i, name, tris, bbox, vol, key }) => ({ i, name, tris, bbox, vol, key, tag: '' })); delete a.orient; delete a.guess; a.stepB64 = 'bmV3'; delete a.starter; void P; return a; }

test('what was set on a part stays, whichever way its keep-out is made again', () => {
  assert.deepEqual(YOURS.component.yours.filter((k) => !(k in SET) && k !== 'set'), [], 'each field is tried');
  const P0 = run(design(), { op: 'set_param', name: 'skin', expr: '1.6' }, { op: 'set_pcb_component', component: { ...comp(design(), HEADER), ...SET } }, { op: 'set_pcb_component', component: { ...comp(design(), BOARD), mass_g: 9 } });
  for (const [how, again] of Object.entries(AGAIN)) {
    const Q = again(P0); assert.notEqual(Q, P0); const c = comp(Q, HEADER); assert.ok(c, how);
    for (const [k, v] of Object.entries(SET)) assert.deepEqual(c[k], v, `${how}: ${k}`);
    assert.equal(comp(Q, BOARD).mass_g, 9, how);
  }
});

test('a size, a cradle or a wall given to a keep-out by hand stays, moves with the part, and goes when the board is turned', () => {
  const P0 = design(), c0 = comp(P0, HEADER), box = c0.box.map((v, i) => (i === 3 ? v + 2 : v)), P = run(P0, { op: 'set_pcb_component', component: { ...c0, box, cradle: { t: 2, rear: true }, wall: null } });
  const c = comp(run(P, { op: 'design_enclosure', wall: 2 }), HEADER); assert.deepEqual(c.box, box); assert.deepEqual(c.cradle, { t: 2, rear: true }); assert.ok(!c.wall);
  assert.deepEqual([c.source, c.part], [c0.source, c0.part]);
  const { source, part, ...loose } = c0; const L = run(P0, { op: 'set_pcb_component', component: { ...loose, mass_g: 5 } }); assert.deepEqual([comp(L, HEADER).source, comp(L, HEADER).part], [source, part], 'it stays bound to its solid'); assert.equal(run(L, { op: 'design_enclosure' }).pcb.components.length, P0.pcb.components.length);
  const M = run(P, { op: 'move_part', part: c.part, dy: 1 }, { op: 'design_enclosure' }); assert.deepEqual(comp(M, HEADER).box, box.map((v, i) => (i === 2 || i === 3 ? v + 1 : v)));
  assert.equal(comp(setOrient(P, ASM, 'x'), HEADER).set, undefined);
});

test('a keep-out that was taken out stays out, and what was on it comes back with the part', () => {
  const P = run(design(), { op: 'set_pcb_component', component: { ...comp(design(), HEADER), mass_g: 7 } }), i = at(P, HEADER), Q = run(P, { op: 'remove_pcb_component', name: HEADER });
  assert.ok(!comp(Q, HEADER)); for (const o of [{}, { wall: 2 }, { architecture: 'clamshell' }]) assert.ok(!comp(run(Q, { op: 'design_enclosure', ...o }), HEADER));
  assert.equal(Q.assets[ASM].parts[i].role, 'out'); assert.ok(!Q.pcb.kept.some((k) => k.part === i)); assert.ok(Q.pcb.stale);
  assert.equal(comp(run(Q, { op: 'set_part_role', part: i, role: 'inside' }, { op: 'design_enclosure' }), HEADER).mass_g, 7);
  assert.equal(comp(run(P, { op: 'delete_part', part: i }, { op: 'restore_part', part: i }, { op: 'design_enclosure' }), HEADER).mass_g, 7);
  const L = run(P, { op: 'set_pcb_component', component: { ...comp(P, HEADER), locked: true } }); assert.throws(() => run(L, { op: 'remove_pcb_component', name: HEADER }), /locked/); assert.throws(() => run(L, { op: 'set_part_role', part: i, role: 'out' }), /locked/);
  assert.equal(run(L, { op: 'design_enclosure', retag: true }).assets[ASM].parts[i].tag, 'component');
  const G = run(P, { op: 'set_part_role', part: i, role: 'sticks', face: '+y' }, { op: 'design_enclosure', retag: true }).assets[ASM].parts[i]; assert.deepEqual([G.role, G.roleSet, G.face], ['sticks', true, '+y'], 'guessing the parts again leaves a role that was said');
  const O = run(Q, { op: 'design_enclosure', retag: true }); assert.ok(!comp(O, HEADER)); assert.equal(O.pcb.components.filter((c) => c.role === 'board').length, 1);
});

test('two parts of one name keep their own openings, room and heat when one of them goes', () => {
  const S = starterProject(), ps = S.assets[ASM].parts, live = ps.map((p, i) => i).filter((i) => ps[i].tag !== 'board').slice(0, 2); for (const i of live) ps[i].name = 'R1';
  const P = run(S, { op: 'design_enclosure' }, { op: 'set_part_clearance', part: 'R1 2', mm: 1.5 }), Q = run(P, { op: 'delete_part', part: live[0] }, { op: 'design_enclosure' });
  const c = Q.pcb.components.find((x) => x.part === live[1]); assert.equal(c.name, 'R1 2'); assert.equal(Q.pcb.partClearance[c.name], 1.5);
});

test('a part with a mass of its own is never merged into a group of small parts', () => {
  const S = starterProject(), a = S.assets[ASM], one = a.parts.find((p) => p.tag !== 'board'); for (let k = 0; k < 80; k++) { const x = -20 + (k % 20) * 2, z = -10 + Math.floor(k / 20) * 4; a.parts.push({ ...clone(one), i: a.parts.length, name: `C${k}`, key: `C${k}#0`, tag: 'component', role: 'inside', bbox: { min: [x, 1.6, z], max: [x + 0.8, 2.2, z + 0.6] } }); }
  const P = design({ orient: 'keep' }, S), g = P.pcb.components.find((c) => c.members); assert.ok(g, 'the small ones are grouped');
  a.parts[g.members[0]].setup = { mass_g: 3 }; const Q = design({ orient: 'keep' }, S); assert.equal(Q.pcb.components.find((c) => c.part === g.members[0]).mass_g, 3); assert.ok(!Q.pcb.components.some((c) => c.members && c.members.includes(g.members[0])));
  const R = run(Q, { op: 'design_enclosure' }); assert.equal(R.pcb.components.find((c) => c.part === g.members[0]).mass_g, 3);
});

/** One value for each field of the enclosure step that is the person's. */
const STEP = { name: 'My case', body: 'Base', capBody: 'Lid', style: 'cell', wall: '2.2', clearance: '0.6', fastener: 'M3', textureDensity: '1.3', textureDepth: '0.5', textureGap: '1.4', textureSeed: '3', suppressed: false, fit: 'normal', stylePack: { label: 'x', values: { radiusScale: 1 } } };
test('what was set on the enclosure step stays through a refit', () => {
  assert.deepEqual(YOURS.enclosure.yours.filter((k) => !(k in STEP) && !['id', 'op', 'architecture', 'cap', 'locked'].includes(k)), [], 'each field is tried (the way it closes and its cap have tests of their own; a locked one is never refitted)');
  const P = design(), f = enc(P), id = f.id; for (const x of P.features) if (x.body === 'Shell' && x !== f) x.body = 'Base'; Object.assign(f, STEP);
  for (const o of [{}, { vents: 4 }, { power_W: 3 }]) { const g = enc(run(P, { op: 'design_enclosure', ...o })); assert.equal(g.id, id); for (const [k, v] of Object.entries(STEP)) assert.deepEqual(k === 'stylePack' ? g[k].values : g[k], k === 'stylePack' ? v.values : v, `${JSON.stringify(o)}: ${k}`); }
  const deep = enc(run(P, { op: 'design_enclosure', compact: 2 }, { op: 'design_enclosure', compact: 0 })); assert.equal(deep.textureDepth, '0.5', 'the depth of the pattern comes back from a compact case');
  const noScrews = enc(run(P, { op: 'design_enclosure', screws: false }, { op: 'design_enclosure', wall: 2 }, { op: 'design_enclosure', screws: true })); assert.equal(noScrews.fastener, 'M3', 'and so does the size of the screws');
});

test('what was changed on a row of vents stays through a refit', () => {
  const v0 = (P, k = 'top') => P.features.find((f) => f.row === k), P0 = design();
  const TRY = { name: 'Air', suppressed: true, locked: true, op: 'add', body: 'Cap', length: '12', width: '3', h: '9', anchor: 'bottom', pos: null, rot: ['-90', '90', '10'], mirror: 'z', pat: 'grid', patN: '4', patD: ['5', '0', '1'], patN2: '2', patD2: ['0', '0', '7'], patAxis: 'x', patAngle: '90', patCenter: ['1', '0', '0'] };
  assert.deepEqual(YOURS.row.yours.filter((k) => !(k in TRY) && k !== 'id'), [], 'each field is tried');
  for (const [k, v] of Object.entries(TRY)) {
    if (k === 'pos') { const P = clone(P0), f = v0(P); f.pos[2] = String(+f.pos[2] + 2); assert.equal(+v0(run(P, { op: 'design_enclosure', wall: 2 })).pos[2], +f.pos[2]); continue; }
    const P = clone(P0); v0(P)[k] = v; const g = v0(run(P, { op: 'design_enclosure', style: 'cell' })); assert.deepEqual(g[k], v, k); assert.equal(g.id, v0(P0).id);
  }
  assert.equal(v0(run(P0, { op: 'design_enclosure', architecture: 'clamshell' })).body, 'Cap', 'a row nobody moved goes to the lid of a two-part case');
});

/** One value for each field of a solid that is the person's. */
const ON_PART = { name: 'renamed', tag: 'component', role: 'sticks', roleSet: true, face: '+y', hidden: true, deleted: true, offset: [1, 2, 3], rot: [0, 90, 0], locked: true, setup: { mass_g: 2 } };
test('a board whose file is read again keeps everything that was set on it', () => {
  assert.deepEqual(YOURS.part.yours.filter((k) => !(k in ON_PART) && !['raw', 'comp', 'ncomp'].includes(k)), [], 'each field is tried');
  const P = design(), i = at(P, HEADER); Object.assign(P.assets[ASM].parts[i], ON_PART); P.assets[ASM].name = 'My board'; P.assets[ASM].stepB64 = ''; P.assets[ASM].stepDropped = true;
  const r = readAgain(P, ASM, fresh(P)), a = r.project.assets[ASM]; for (const [k, v] of Object.entries(ON_PART)) assert.deepEqual(a.parts[i][k], v, k);
  assert.deepEqual([a.name, a.orient, a.guess, a.power_W, a.stepB64, a.stepDropped], ['My board', P.assets[ASM].orient, P.assets[ASM].guess, P.assets[ASM].power_W, 'bmV3', undefined]); assert.match(r.said, /as it was/); assert.deepEqual(r.project.pcb, P.pcb);
});

test('a split solid stays split when the file is read again', () => {
  const P = design(), a = P.assets[ASM], n = a.parts.length, [x] = a.parts.splice(2, 1); a.parts.forEach((p, k) => { p.raw = k < 2 ? k : k + 1; }); const { key, ...bare } = x; void key;
  a.parts.splice(2, 0, { ...bare, name: 'left', raw: 2, comp: 0, ncomp: 2 }, { ...bare, name: 'right', raw: 2, comp: 1, ncomp: 2, hidden: true }); a.parts.forEach((p, k) => { p.i = k; });
  const c = carryAssembly(a, fresh(P)); assert.equal(c.same, true); assert.equal(c.asset.parts.length, n + 1); assert.deepEqual(c.asset.parts.map((p) => p.name), a.parts.map((p) => p.name)); assert.equal(c.asset.parts[3].hidden, true);
});

test('another version of the file: the solids it shares keep what was set, the others are named, and the case is out of date', () => {
  const P = run(design(), { op: 'set_pcb_component', component: { ...comp(design(), HEADER), mass_g: 12 } }), f = fresh(P), [gone] = f.parts.splice(1, 1); f.parts.push({ ...clone(f.parts[2]), name: 'NEW', key: 'NEW#0' }); f.parts.forEach((p, k) => { p.i = k; });
  const r = readAgain(P, ASM, f), Q = r.project; assert.match(r.said, /1 solid is gone, 1 is new/); assert.ok(Q.pcb.stale.parts.includes('NEW') && Q.pcb.stale.parts.includes(gone.name));
  assert.equal(comp(Q, HEADER).mass_g, 12); assert.equal(Q.assets[ASM].parts[comp(Q, HEADER).part].name, P.assets[ASM].parts[comp(P, HEADER).part].name, 'numbers follow the solids'); for (const c of Q.pcb.components) if (typeof c.part === 'number') assert.equal(Q.assets[ASM].parts[c.part].tag !== '', true);
  assert.equal(Q.assets[ASM].parts.at(-1).tag, 'component'); assert.ok(designEnclosure(Q, ASM, {}).project);
  const none = fresh(P); none.parts.forEach((p, k) => { p.name = p.key = `Z${k}`; }); assert.match(readAgain(P, ASM, none).said, /another board/); assert.ok(readAgain(P, ASM, none).project.assets[ASM].parts.some((p) => p.tag));
  const shifted = fresh(P); shifted.parts[1].bbox.max[0] += 1; assert.match(readAgain(P, ASM, shifted).said, /1 has another place or size/);
});

test('steps never share an id: new ones are long and random, and a file that holds a repeated one is put right when it opens', () => {
  const ids = new Set(); for (let i = 0; i < 5000; i++) ids.add(newId()); assert.equal(ids.size, 5000); assert.ok([...ids][0].length >= 12);
  const P = design(), n = P.features.length; for (const k of [1, 2, 3]) P.features.push(defaultFeature('box', { name: `Rib ${k}`, id: k < 3 ? 'f1a' : undefined })); P.features.push({ type: 'box', name: 'no id' });
  const Q = migrate(P), list = Q.features.map((f) => f.id); assert.equal(new Set(list).size, list.length); assert.equal(list.every((x) => typeof x === 'string' && x), true);
  assert.equal(Q.features[n].id, 'f1a', 'the first keeps it: everything that looks it up finds that one'); assert.deepEqual(Q.features.slice(0, n), P.features.slice(0, n)); assert.deepEqual(migrate(Q).features, Q.features);
  const R = run(Q, { op: 'update_feature', id: Q.features[n + 1].id, set: { size: ['9', '9', '9'] } }); assert.deepEqual(R.features.slice(n, n + 2).map((f) => f.size[0] === '9'), [false, true]);
});
