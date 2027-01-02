// Every change passes one gate: what was open, held or reached before it is so after it, or the card says what was lost. In words, by a model and by hand; on a plain box and on every kind of case.
//   node --test test_change_gate.mjs        SEQUENCES=300 node --test test_change_gate.mjs   for a longer run, SEED=7 for another one
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { applyOps } from '../packages/core/src/model.js'; import { fieldValue } from '../packages/core/src/expr.js'; import { caseScrews } from '../packages/core/src/clamshell-design.js';
import { starterProject } from './src/starter.js'; import { gateText, lostBetween, takeStock } from './src/change-gate.js'; import { reshapes } from './src/focus-run.js';
import { wordPage, wasm, reach } from './tools/word-page.mjs'; import { idfProject, IDF_BOARDS } from './tools/varied-boards.mjs'; import { boardProject } from './tools/synth-boards.mjs';

const step = (p, re) => p.S.project.features.find((f) => re.test(f.name)), at = (P, f) => f.pos.map((v) => fieldValue(P, v, NaN));
/** Seen from outside along its own axis, is this hole open through its wall? */
function seenOpen(P, R, f) { const k = 'xyz'.indexOf(f.dir[1]), s = f.dir[0] === '+' ? 1 : -1, o = at(P, f), d = [0, 0, 0]; o[k] -= 30 * s; d[k] = s; return reach(R, o, d) > 30 + Math.min(fieldValue(P, f.depth, 0) || 5, 6) - 0.3; }
const box = async () => { const p = await wordPage(); await p.say('box 100 x 60 x 30 mm'); return p; };

test('a hole, vents, a slot and a boss on a plain box go with its walls: still open, still on the face', async () => {
  const p = await box(); p.tap('Base', '-y', { x: 20, z: 14 }); await p.say('add a 6 mm hole here'); p.tap('Base', '+x', { y: 0, z: 14 }); await p.say('add vents here'); p.tap('Base', '-y', { x: -25, z: 14 }); await p.say('add a boss here'); p.tap('Lid', '+z', { x: 10, y: 5 }); await p.say('add a 5 mm hole here'); p.tap();
  for (const t of ['make the walls 3 mm', 'make it 10 mm wider', 'make it 10 mm longer', 'make the floor 4 mm', 'make it 10 mm taller', 'make the walls 1.6 mm', 'make the lid 3 mm', 'make it 90 x 70 x 34 mm']) {
    const c = await p.say(t), P = p.S.project, R = p.S.result; assert.equal(c.problem, false, `${t}: ${c.all}`); assert.equal(c.unused, '', t); assert.deepEqual(p.fails(), [], t);
    for (const f of P.features.filter((x) => x.type === 'hole')) assert.equal(seenOpen(P, R, f), true, `${t}: ${f.name} on ${f.body}`);
    const stock = takeStock(P, R), vents = step(p, /^Vents here/), b = R.bodies.find((x) => x.name === 'Base'), boss = at(P, step(p, /^Boss here/)); assert.match(stock.steps.get(vents.id).ways, /^o+i*[oi]*$/, t); assert.ok(Math.abs(boss[1] + 0.4 * -1 - (b.bbox.min[1] + 4)) < 1 && boss[1] < b.bbox.min[1] + 4.6, `${t}: the boss stands on the wall`);
  }
  assert.match((await p.say('make the walls 2 mm')).text, /Moved with the box: /);
});
test('a hole that cannot follow is said on the card, and a locked one stays where it is', async () => {
  const p = await box(); p.tap('Base', '-y', { x: 40, z: 22 }); await p.say('add a 6 mm hole here'); p.tap(); const low = await p.say('make it 16 mm high'); assert.match(low.unused, /Hole here/); assert.equal(low.problem, true);
  const q = await box(); q.tap('Base', '-y', { x: 20, z: 14 }); await q.say('add a 6 mm hole here'); q.tap(); const f = step(q, /^Hole here/), was = f.pos.join(); f.locked = true; const c = await q.say('make it 20 mm wider'); assert.equal(step(q, /^Hole here/).pos.join(), was); assert.match(c.all, /Hole here/);
});
test('a model that takes something away and does not say so is corrected on the card', async () => {
  const p = await box(); p.tap('Base', '-y', { x: 20, z: 14 }); await p.say('add a 6 mm hole here'); p.tap(); const c = await p.model([{ op: 'remove_feature', id: step(p, /^Hole here/).id }]); assert.match(c.all, /"Hole here \(6 mm\)" is gone\./);
  const q = await wordPage(applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project); const d = await q.model([{ op: 'remove_feature', id: step(q, /^Vents$/).id }]); assert.match(d.all, /"Vents" is gone\./);
});
test('the gate by itself: nothing to say for no change, a step a person deletes is no loss, screws that go are counted', () => {
  const P = applyOps(starterProject(), [{ op: 'design_enclosure', architecture: 'clamshell' }], { actor: 'user' }).project, R = { bodies: [], status: {} }, a = takeStock(P, R); assert.deepEqual(lostBetween(a, takeStock(P, R)), []); assert.ok(a.screws >= 2);
  const Q = structuredClone(P), v = Q.features.find((f) => f.name === 'Vents'); Q.features = Q.features.filter((f) => f !== v); const b = takeStock(Q, R); assert.match(lostBetween(a, b).join(' '), /vent/i); assert.deepEqual(lostBetween(a, b, { ops: [{ op: 'remove_feature', id: v.id }] }), []);
  assert.match(lostBetween(a, { ...a, screws: 1 }).join(' '), /^One screw holds the case now/); assert.equal(gateText(a, { project: P, result: R }).lost, '');
  for (const op of ['move_part', 'rotate_part', 'set_param', 'set_enclosure_stations', 'move_feature']) assert.equal(reshapes(P, [{ op }]), true, op);
});
test('a change by hand is held against the design before it too, and Undo is not', () => {
  const m = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.match(m, /function gateByHand\(\)[\s\S]{0,700}gateText\(b\.was, S, \{ hand: true/); assert.match(m, /takeStock\(/); for (const f of ['undo', 'redo']) assert.match(new RegExp(`function ${f}\\(\\)[^\\n]*`).exec(m)[0], /byHand = null|turnTo\(/, f); assert.ok((m.match(/gateByHand\(\)/g) || []).length >= 2);
});

// ───────── random changes, one after another: an own look at the design, which knows nothing of the gate
let seed = +process.env.SEED || 1; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, pick = (a) => a[Math.floor(rnd() * a.length)];
const CASE = ['2 mm walls', '1.2 mm walls', '3 mm walls', 'thinner walls', '5 mm wider', '10 mm longer', '3 mm narrower', '4 mm taller', '2 mm lower', 'roomy', 'compact', 'super compact', 'round the corners', 'corner radius 6 mm', 'bigger corners', 'make it petg', 'honeycomb pattern', 'm3 screws', 'move the board up 2 mm', 'start over', 'redesign', 'make it organic', '0.5 mm clearance', 'write "HI" on the left', 'rugged', 'one piece', 'snap-fit', 'sliding lid', 'two halves'];
const BOX = ['2 mm walls', '1.2 mm walls', '3 mm walls', 'thinner walls', '5 mm wider', '20 mm longer', '20 mm shorter', '10 mm narrower', 'make it 15 mm high', 'make it 40 mm high', '3 mm floor', 'make the lid 3 mm', 'corner radius 6 mm', 'sharper corners', 'bigger corners', 'make it 80 x 50 x 20 mm', '100 x 60 x 30 mm inside', 'make it lighter'];
const HERE = ['add a 5 mm hole here', 'add a 12 mm hole here', 'add 3 m3 holes here', 'add a countersunk m3 hole here', 'add vents here', 'add a boss here', 'add a 20 x 8 mm slot here', 'thicker here', 'engrave "OK" here', 'add a rib here', 'add a 6 x 4 mm rectangular hole here'];
function look(p) {
  const P = p.S.project, R = p.S.result, e = P.features.find((f) => f.type === 'enclosure' && !f.suppressed), steps = new Map(P.features.filter((f) => !f.auto && !f.row && !/ lip notch$/.test(f.name || '') && f.type !== 'enclosure').map((f) => [f.id, { name: f.name, off: !!f.suppressed, open: /^(?:hole|rect_hole|slot_hole)$/.test(f.type) && f.op === 'cut' && !f.suppressed ? seenOpen(P, R, f) : null }]));
  return { steps, fails: new Set(p.fails()), dead: Object.values(R.status || {}).filter((s) => s.ok === false).length, arch: e ? e.architecture || 'sleeve' : '', screws: e ? caseScrews(P).reduce((n, s) => n + s.count, 0) : 0, opens: ((P.pcb || {}).cutouts || []).filter((c) => /^port: /.test(c.name || '')).map((c) => c.name) };
}
/** A spot on a face that can be seen from outside, or null. */
function spot(p) { const b = pick(p.S.result.bodies.filter((x) => !x.ghost)), face = pick(['+x', '-x', '+y', '-y', '+z', '-z']), k = 'xyz'.indexOf(face[1]), o = [0, 1, 2].map((i) => b.bbox.min[i] + (b.bbox.max[i] - b.bbox.min[i]) * (0.2 + 0.6 * rnd())), n = face[0] === '+' ? 1 : -1, d = [0, 0, 0]; o[k] = (n > 0 ? b.bbox.max : b.bbox.min)[k] + 30 * n; d[k] = -n; if (Math.abs(reach({ bodies: [b] }, o, d) - 30) > 0.05 || reach(p.S.result, o, d) < 29.9) return null; o[k] -= 30 * n; p.tap(b.name, face, { x: o[0], y: o[1], z: o[2] }); return `${b.name} ${face}`; }
async function walk(p, words, n) {
  const path = []; let changes = 0;
  for (let i = 0; i < n; i++) {
    p.tap(); const on = rnd() < 0.45 && spot(p), t = on ? pick(HERE) : pick(words), a = look(p), before = JSON.stringify(p.S.project.features) + JSON.stringify(p.S.project.params), c = await p.say(t), b = look(p); path.push(on ? `[${on}] ${t}` : t); const where = `${path.join(' > ')}\n   card: ${c.all}`;
    assert.doesNotMatch(c.text, /undefined|NaN|\[object|Could not read that/, where); if (before === JSON.stringify(p.S.project.features) + JSON.stringify(p.S.project.params)) continue; changes++;
    const fresh = [...b.fails].filter((l) => !a.fails.has(l)); if (fresh.length || b.dead > a.dead) assert.ok(c.problem || c.unused || /fails the exact check/.test(c.all), `a check broke and the card does not say so: ${fresh}\n   ${where}`);
    for (const [id, f] of a.steps) { const g = b.steps.get(id); if (f.off || /replaces the earlier/.test(c.text)) continue; if (!g || g.off) assert.ok(c.all.includes(f.name), `"${f.name}" went without a word\n   ${where}`); else if (f.open && !g.open) assert.ok(c.all.includes(f.name) || /\d more/.test(c.all), `"${f.name}" was closed without a word\n   ${where}`); }
    if (a.arch && a.arch === b.arch && b.screws < a.screws) assert.match(c.all, /screw/i, where); const shut = a.opens.filter((x) => !b.opens.includes(x)); if (shut.length) assert.match(c.all, /opening/, where);
  }
  return changes;
}
const MANY = +process.env.SEQUENCES || 0;
test('random changes to a plain box lose nothing in silence', async () => { let n = 0; for (let i = 0; i < (MANY || 30); i++) n += await walk(await box(), BOX, 5); assert.ok(n > (MANY || 30) * 2, `${n} changes were made`); });
test('random changes to a case of every kind, on boards of several makes, lose nothing in silence', async () => {
  const BOARDS = [() => starterProject(), () => idfProject(wasm, Object.keys(IDF_BOARDS)[0]), () => idfProject(wasm, Object.keys(IDF_BOARDS)[1]), () => boardProject('small sensor board (40 x 24, low parts)'), () => boardProject('large board (100 x 60) with a tall capacitor'), () => boardProject('connectors on the rear edge (60 x 28)')], KINDS = ['sleeve', 'snap', 'slide', 'clamshell']; let n = 0;
  for (let i = 0; i < (MANY || 12); i++) { const P = await BOARDS[i % BOARDS.length](), asset = Object.keys(P.assets)[0], architecture = KINDS[(i + Math.floor(i / 6)) % 4]; let Q; try { Q = applyOps(P, [{ op: 'design_enclosure', asset, architecture }], { actor: 'user' }).project; } catch (e) { assert.match(String(e.message), /[a-z]/); continue; } n += await walk(await wordPage(Q), CASE, 4); }
  assert.ok(n > (MANY || 12), `${n} changes were made`);
});
