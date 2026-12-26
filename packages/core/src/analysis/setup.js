// Turns a project and a build into what an analysis receives: per-body material properties in SI, the loads and conditions, and
// the geometry (meshes in mm, per body). Anything assumed on the user's behalf becomes a warning that travels with the result.
import { materialOf, siProps, PROPS, allMaterials } from './materials.js';
import { validateConditions, defaultConditions } from './conditions.js';
import { jointBodies } from './durability.js';
import { resolveOrient } from '../print-orient.js';
import { asUsed, placesAsUsed, shutText } from '../box-lid.js';
import { withDefaults, assumedOf, ASSUMED_FOR } from './defaults.js';
import { syncVents } from '../vents.js';
import { caseBox, caseText, plainCase } from './case-box.js';

/** What each kind of condition is called in a sentence. */
export const UNUSED_NAME = { heat: 'Heat source', mount: 'Mount', contact: 'Thermal contact', load: 'Load', joint: 'Joint', preload: 'Bolt preload', fixed: 'Fixed temperature', fan: 'Fan' };
const clone = (v) => JSON.parse(JSON.stringify(v));
export const packMaterial = (m) => ({ id: m.id, name: m.name, cls: m.class, props: siProps(m), quality: Object.fromEntries(PROPS.map((p) => [p.k, m.properties[p.k].quality])), durability: m.durability ? clone(m.durability) : null });
/** Fastener metals every joint needs (the bolt, the nut, a sleeve, an insert) are always included. */
const JOINT_METALS = ['steel-carbon', 'stainless-304', 'brass-cuzn'];

/** What each analysis reads of the conditions (kinds of unusedConditions). An analysis that is not listed is taken to read them all. */
const READS = { 'thermal-estimate': ['heat'], 'thermal-3d': ['heat', 'contact'], airflow: ['heat'], structural: ['load', 'mount'], fatigue: ['load', 'mount', 'joint'], modal: ['mount'], shock: ['mount'], 'joint-creep': ['joint'], 'runner-structural': ['load', 'mount'], 'runner-thermal': ['heat', 'contact'], 'mass-properties': [], 'section-density': [] };
/**
 * The conditions and joints that cannot take part because the body or part they name is not in the design: [{ kind, id, why }], kind heat | mount | contact | load | joint.
 * A result made without one of them is not the answer to the question that was set, so its verdict never says the design holds (forge/src/analysis/verdict.js).
 */
export function unusedConditions(P, conditions, bodyList, analysis = null) {
  const have = new Set(bodyList), pcb = new Set(((P.pcb && P.pcb.components) || []).map((c) => c.name)), reads = READS[analysis], out = [];
  if (!have.size) return out;
  const add = (kind, id, body) => { if (body && !have.has(body) && (!reads || reads.includes(kind))) out.push({ kind, id, why: `there is no body "${body}" in the design` }); };
  for (const h of conditions.heat || []) { const t = h.target || {}; if (t.pcb != null) { if (!pcb.has(t.pcb) && (!reads || reads.includes('heat'))) out.push({ kind: 'heat', id: h.id, why: `there is no board part "${t.pcb}"` }); } else add('heat', h.id, t.body); }
  for (const m of conditions.mounts || []) add(m.kind === 'contact' ? 'contact' : 'mount', m.id, m.body);
  for (const l of conditions.loads || []) if (l.kind !== 'acceleration') add('load', l.id, l.body);
  for (const j of P.joints || []) add('joint', j.name || j.id, jointBodies(j).find((b) => !have.has(b)));
  return out;
}

export function resolveSetup(P, build, { analysis = null } = {}) {
  const shut = shutText(P, build); // a lid drawn above its box is analysed shut (box-lid.js asUsed): said with every result
  const warnings = [];
  const bodies = [];
  for (const b of (build && build.bodies) || []) {
    const { material, assumed, missing } = materialOf(P, b.name);
    if (assumed) warnings.push(`Body "${b.name}" has no material${missing ? ` ("${missing}" is not available)` : ''}; ${material.name} is assumed.`);
    bodies.push({
      name: b.name, assumed, material: { id: material.id, name: material.name, cls: material.class, props: siProps(material),
        quality: Object.fromEntries(PROPS.map((p) => [p.k, material.properties[p.k].quality])), durability: material.durability ? clone(material.durability) : null },
    });
  }
  const conditions = clone((P.analysis && P.analysis.conditions) || defaultConditions()); if (conditions.ambient) delete conditions.ambient.gravity_set; // who set it is not an input of a run
  try { validateConditions(conditions, P, { only: '' }); } catch (e) { warnings.push(`Conditions are not valid: ${e.message}`); }
  const unused = unusedConditions(P, conditions, bodies.map((b) => b.name), analysis);
  for (const u of unused) warnings.push(`${UNUSED_NAME[u.kind]} "${u.id}" is left out: ${u.why}.`);
  const total = conditions.heat.reduce((a, h) => a + h.power_W, 0);
  // joints (A6) and the materials they name: external parts, bolt metals; nothing is sent anywhere, this is the analysis input
  const joints = clone(P.joints || []), byId = {};
  placesAsUsed(P, build, conditions, joints);
  if (joints.length) {
    const all = allMaterials(P), want = new Set(JOINT_METALS);
    for (const j of joints) for (const c of j.clamps || []) if (c.external && c.material) want.add(c.material);
    for (const id of want) if (all.has(id)) byId[id] = packMaterial(all.get(id));
  }
  return { bodies, joints, materialsById: byId, conditions, pcb: clone((P && P.pcb) || {}), totalHeat_W: total, assumed: assumedOf(P), ...(unused.length ? { unused } : {}), ...(shut ? { shut } : {}), warnings, units: 'Quantities are SI (K, W, N, Pa, m/s, m/s²); positions are millimetres.' };
}

/** The analyses that need to know which way the layers lie. */
const LAYERS = new Set(['structural', 'fatigue', null]);

/** The analyses that treat the design as one hollow box: they get the case's own box and bodies as setup.case, when something else is in the design or stands out of it. */
const BOXED = new Set(['thermal-estimate', 'thermal-3d', 'airflow', null]);

/** The meshes of the bodies in a build (reference parts are left out: they are not part of the product). */
export function meshesOf(build) {
  return ((build && build.bodies) || []).map((b) => {
    const m = b.mesh || b.view;
    return { name: b.name, positions: Float32Array.from(m.pos), indices: Uint32Array.from(m.idx), bbox: JSON.parse(JSON.stringify(b.bbox)), volume_mm3: b.volume || 0, tris: b.tris || m.idx.length / 3 };
  });
}

/** `analysis`: the id of the analysis the input is for; what nothing was set for is then filled with the labelled assumed defaults it uses (analysis/defaults.js), so it gives a number. The saved project is not changed here. */
export function prepareInput(P0, build, { analysis = null } = {}) {
  const P = analysis ? withDefaults(P0, build, ASSUMED_FOR[analysis] || null).project : P0;
  const setup = resolveSetup(P, build, { analysis }), bodies = meshesOf(asUsed(P, build));
  if (LAYERS.has(analysis)) for (const b of setup.bodies) { // the way each body stands on the print bed, the same as on the print plate: tension pulls its layers apart along `up`
    const m = bodies.find((x) => x.name === b.name); if (!m || !m.indices.length) continue;
    const o = resolveOrient(P, b, { pos: m.positions, idx: m.indices }); b.print = { up: o.down.map((v) => (v ? -v : 0)), label: o.label, source: o.source };
  }
  if (BOXED.has(analysis)) { const c = caseBox(P, bodies); if (!plainCase(c)) { setup.case = c; if (analysis === 'thermal-estimate') setup.warnings.push(caseText(c)); } }
  const strip = clone({ ...P, assets: {} });
  try { syncVents(strip, build, { final: true }); } catch (_) { /* the list measured from the features stands */ } // the openings of the finished bodies: what fills a vent, or a skin left over it, counts in every analysis
  return { setup, bodies, project: strip };
}
