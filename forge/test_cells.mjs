// The cell pattern of a case: it is really in the walls, whatever the size of the board and however the case is put together, it never opens the wall, and a case that asked for it
// and has none does not pass. Runs on the stand-in kernel (tools/standin). Run: node --test test_cells.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, fieldsFor } from '../packages/core/src/model.js';
import { projectFromParts, boardProject, BOARDS } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { cellDepth, CELL_WALL } from '../packages/core/templates/pcb-enclosure/cells.js';

const S = standInSession(), run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const board = (L, W, high = 17) => projectFromParts([['BOARD', [0, L, 0, W, 0, 1.6]], ['USB_C', [-1, 6.5, W / 2 - 4.5, W / 2 + 4.5, 1.6, 4.8]], ['RELAY', [L * 0.6, L * 0.6 + 12, W * 0.3, W * 0.3 + 10, 1.6, high]]], 'b', 'a1', [[4, 4, 3.2], [L - 4, 4, 3.2], [4, W - 4, 3.2], [L - 4, W - 4, 3.2]]);
/** Volume, holes through the walls (from Euler's formula) and the rows of a build. */
async function look(P) {
  const b = await S.build(P), c = S.check(b.id, {}); let volume = 0, holes = 0;
  for (const { mesh: m, volume: v } of b.bodies) {
    volume += v; const id = new Map(), at = [], E = new Set(); let F = 0;
    for (let i = 0; i < m.pos.length / 3; i++) { const k = [0, 1, 2].map((q) => Math.round(m.pos[i * 3 + q] * 1e4)).join(); if (!id.has(k)) id.set(k, id.size); at[i] = id.get(k); }
    for (let t = 0; t < m.idx.length; t += 3) { const a = [0, 1, 2].map((q) => at[m.idx[t + q]]); if (a[0] === a[1] || a[1] === a[2] || a[0] === a[2]) continue; F++; for (let q = 0; q < 3; q++) E.add([a[q], a[(q + 1) % 3]].sort((x, y) => x - y).join()); }
    holes += (2 - (id.size - E.size + F)) / 2;
  }
  S.dispose(b.id); return { volume, holes, row: c.checks.find((r) => /cell pattern/.test(r.label)), passed: c.passed, warnings: b.warnings || [] };
}
const enc = (P) => P.features.find((f) => f.type === 'enclosure'), set = (P, s) => run(P, { op: 'update_feature', id: enc(P).id, set: s });

test('a case that asks for cells has them, for every size of board and every way it opens', async () => {
  const cases = [...[[60, 40], [100, 80], [160, 140]].map(([l, w]) => [`${l} x ${w}`, () => board(l, w)])];
  for (const [name, make] of cases) for (const architecture of ['sleeve', 'clamshell', 'snap', 'slide']) {
    const plain = await look(run(make(), { op: 'design_enclosure', architecture })), cells = await look(run(make(), { op: 'design_enclosure', architecture, style: 'cell' }));
    assert.ok(plain.volume - cells.volume > 300, `${name} ${architecture}: ${(plain.volume - cells.volume).toFixed(1)} mm³ recessed`); assert.equal(cells.row && cells.row.pass, true, `${name} ${architecture}`); assert.equal(plain.row, undefined);
  }
  for (const make of [...Object.keys(BOARDS).slice(0, 4).map((n) => () => boardProject(n))]) { const c = await look(run(make(), { op: 'design_enclosure', style: 'cell' })); const p = await look(run(make(), { op: 'design_enclosure' })); assert.equal(c.row.pass, p.volume - c.volume > 0.5); if (!c.row.pass) assert.equal(c.passed, false); }
});
test('no depth opens the wall: at least 0.6 mm stays, and the row says how deep the cells are', async () => {
  for (const architecture of ['sleeve', 'clamshell', 'slide']) {
    const P = run(board(70, 45), { op: 'design_enclosure', style: 'cell', architecture }), wall = +enc(P).wall, base = await look(P);
    for (const textureDepth of ['0.3', '1', '1.2', '1.6', '3', '50']) {
      const a = await look(set(P, { textureDepth })); assert.equal(a.holes, base.holes, `${architecture} ${textureDepth}: a hole in the wall`);
      const d = Math.min(+textureDepth, Math.round((wall - CELL_WALL) * 100) / 100); assert.match(a.row.detail, new RegExp(`^cells ${d} mm deep, ${Math.round((wall - d) * 100) / 100} mm of wall left`)); if (d < +textureDepth) assert.ok(a.warnings.some((w) => /cells are .* deep, not/.test(w)), `${architecture} ${textureDepth}: said`);
    }
  }
  assert.deepEqual(cellDepth({ wall: 1.6, texture: { depth: 1.6 } }), { asked: 1.6, depth: 1, held: true }); assert.equal(cellDepth({ wall: 0.6, texture: {} }).depth, 0); assert.match(fieldsFor('enclosure').find((f) => f.k === 'textureDepth').tip, /0\.6 mm of wall always stays/);
});
test('a pattern that cannot be made is said and fails; cells never run into each other; a section made narrower by hand keeps its pattern', async () => {
  const P = run(board(70, 45), { op: 'design_enclosure', style: 'cell' });
  for (const [s, why] of [[{ textureDensity: '5' }, /too small/], [{ textureDensity: '5000' }, /too small/], [{ textureGap: '40' }, /too small/], [{ textureDepth: '-1' }, /depth is 0/], [{ textureDepth: '0' }, /depth is 0/]]) { const a = await look(set(P, s)); assert.equal(a.row.pass, false, JSON.stringify(s)); assert.equal(a.passed, false); assert.match(a.row.detail, why); assert.ok(a.warnings.some((w) => /no cell pattern/.test(w))); }
  const base = await look(P); for (const textureGap of ['0', '-2', '0.4']) { const a = await look(set(P, { textureGap })); assert.equal(a.holes, base.holes, `gap ${textureGap}`); assert.equal(a.row.pass, true); }
});
