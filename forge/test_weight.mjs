// What a body weighs follows the material it was given; the project's density stands in when it has none, and is then called assumed.
//   node --test test_weight.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { allMaterials } from '../packages/core/src/analysis/materials.js';
import { assumedText, densityOf, densityText, massOf, weightOf } from '../packages/core/src/weight.js';
import { sizeFacts } from './src/export-ui.js';
import { describeHit } from './src/measure-hover.js';
import { buildReportHtml, spaceAssumptions } from './src/report-html.js';

const bbox = { min: [0, 0, 0], max: [20, 20, 25] }, bodies = [{ name: 'Tray', volume: 10000, bbox }, { name: 'Lid', volume: 10000, bbox }];
const metal = [...allMaterials(emptyProject()).values()].find((m) => m.properties.rho.value > 2500), rho = metal.properties.rho.value / 1000;
const project = () => {
  const two = ['Tray', 'Lid'].map((body) => ({ op: 'add_feature', feature: { type: 'box', name: body, body, size: ['20', '20', '25'] } }));
  const P = applyOps(emptyProject(), two, { actor: 'user' }).project; P.settings.density = 1.24;
  return applyOps(P, [{ op: 'set_body_material', body: 'Tray', material: metal.id }], { actor: 'user' }).project;
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);

test('density: the assigned material, else the project setting, said to be assumed', () => {
  const P = project();
  assert.deepEqual(densityOf(P, 'Tray'), { density: rho, material: metal.name, assumed: false }); assert.deepEqual(densityOf(P, 'Lid'), { density: 1.24, material: null, assumed: true });
  near(massOf(P, 'Tray', 10000), 10 * rho); near(massOf(P, 'Lid', 10000), 12.4);
  assert.equal(densityText(P, ['Lid']), '1.24 g/cm³, assumed: no material is set'); assert.equal(densityText(P, ['Tray']), `${metal.name}, ${rho} g/cm³`);
  assert.equal(assumedText(P, ['Tray', 'Lid']), 'The weight of Lid assumes 1.24 g/cm³: no material is set'); assert.equal(assumedText(P, ['Tray']), '');
  const w = weightOf(P, bodies); near(w.grams, 10 * rho + 12.4); near(w.density, (rho + 1.24) / 2); assert.ok(w.assumed);
});
test('export and report: each body and the total use their own density, and the page says which', () => {
  const P = project(), size = sizeFacts({ project: P, result: { bodies } }, null);
  near(size.bodies[0].mass_g, 10 * rho); near(size.bodies[1].mass_g, 12.4); near(size.mass_g, 10 * rho + 12.4);
  const html = buildReportHtml({ name: 'x', kernel: 'manifold', images: [], card: null, size, heat: [], analyses: [], warnings: [] });
  assert.ok(html.includes(metal.name) && /Lid: 1\.24 g\/cm³, assumed/.test(html), 'the report names both densities'); assert.doesNotMatch(html, /density in the project settings/);
  assert.match(spaceAssumptions({ enclosure: { density: rho, density_text: densityText(P, ['Tray']) }, cavity: { volume_mm3: {}, note: '' } })[0], new RegExp(metal.name.replace(/[()+.]/g, '\\$&')));
});
test('pointing at a body: its weight uses its material', () => {
  const P = project(), row = (name) => describeHit({ project: P, result: { bodies }, hit: { point: [1, 1, 1], body: name }, density: 1.24 }).rows.find((r) => r[0] === 'Mass (estimate)')[1];
  assert.ok(row('Tray').startsWith(`${(10 * rho).toFixed(1)} g`) && row('Tray').includes(metal.name), row('Tray')); assert.equal(row('Lid'), '12.4 g at 1.24 g/cm³, assumed');
});
