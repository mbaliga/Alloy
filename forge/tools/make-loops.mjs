// Writes the ASoC loops (forge/loops/asoc-*.loop.json) and brings the base loop in line with Forge's step kinds, using the shared designer core
// (src/loop/designer.js), so they are valid by construction.
//   node tools/make-loops.mjs        (run again after changing a recipe here; the JSON files are what ships)
import fs from 'node:fs';
import base from '../loops/enclosure-design.loop.json' with { type: 'json' };
import { FORGE_KINDS, validateLoop, toDefinition, setDefaults } from '../src/loop-library.js';

const BRAND = 'A System of Cells: calm and organic; a Voronoi cell skin of even density that is also the structure; rounded corners; every port clean and open; nothing decorative that does no work.';
const DESIGNER = (extra) => 'You are the designer in an iterate-until-the-checks-pass loop. Goal: ${goal}. Direction for this attempt: ${hint}. Style brief: ${styleBrief}. '
  + 'Prefer the design_enclosure op for a board that is already imported or tagged (one op sets style, wall, clearance, texture density, heat and vents); adjust the enclosure feature or add slot cuts for details. ' + extra
  + ' Return the usual JSON object of typed ops. Fix every failed check and finding from the previous round before anything else. Never touch locked features, parameters or bodies.';
const step = (kind, id, x, y, over = {}) => ({ id, kind, name: over.name || FORGE_KINDS.get(kind).label, prompt: over.prompt ?? '', x, y });
const W = (from, to, label = '', cond = '') => ({ from, to, label, cond });
const FINISH = 'hardPassed && reviewsOk && (skipped || score >= threshold)';
const REVIEW = (q) => 'Review the built design. ' + q + ' Goal: ${goal}. Reply with JSON only: {"score": number (0 to 10), "notes": [short, specific strings the designer can act on]}.';

/** A definition from steps and wires, starting from the base loop's non-graph fields. */
function make(file, id, name, objective, steps, wires, defaults) {
  const def = JSON.parse(JSON.stringify(base));
  def.loopId = id; def.name = name; def.objective = objective; def.semanticVersion = '1.0.0';
  def.provenance = { sourceLocation: 'alloy/forge/loops/' + file, projectRevision: 'n/a', initiatingPrincipal: 'user:local', brand: 'asoc' };
  def.nodes = []; def.edges = []; def.gateways = [];
  const out = toDefinition({ def, steps, wires, kinds: FORGE_KINDS });
  // ids fixed by the kinds keep the base loop's own explanation text where it has one
  setDefaults(out, defaults);
  const v = validateLoop(out); if (!v.ok) throw new Error(file + ': ' + v.errors.join('; '));
  fs.writeFileSync(new URL('../loops/' + file, import.meta.url), JSON.stringify(out, null, 2) + '\n');
  console.log('wrote', file, v.warnings.length ? `(${v.warnings.length} warnings)` : '');
  return out;
}
const FULL = (r) => {
  const steps = [step('start', 'start', 40, 150), step('designer', 'designer', 150, 120, { prompt: r.designer }), step('build', 'build', 330, 120), step('check', 'check', 500, 120)];
  const wires = [W('start', 'designer'), W('designer', 'build', 'ops'), W('build', 'check')];
  let prev = 'check', x = 670;
  for (const q of r.list) { steps.push(step('review', q.id, x, 120, { name: q.name, prompt: q.prompt })); wires.push(W(prev, q.id)); prev = q.id; x += 170; }
  steps.push(step('critic', 'critic', x, 120, { prompt: base.nodes.find((n) => n.nodeId === 'critic').config.systemPrompt }), step('approve', 'approve', x, 270), step('export', 'export', x - 170, 270), step('end', 'end', x - 340, 285));
  wires.push(W(prev, 'critic'), W('critic', 'approve', 'finish', FINISH), W('critic', 'designer', 'iterate'), W('approve', 'export', 'approved', 'decision == "approved"'), W('approve', 'designer', 'rework'), W('export', 'end'));
  return { steps, wires };
};
const BASE_PROMPT = (id) => base.nodes.find((n) => n.nodeId === id).config.systemPrompt;

// the general loop, rebuilt on the kinds so its nodes carry their capabilities too
{
  const steps = [step('start', 'start', 40, 150), step('designer', 'designer', 150, 120, { prompt: BASE_PROMPT('designer') }), step('build', 'build', 340, 120), step('check', 'check', 530, 120), step('critic', 'critic', 720, 120, { prompt: BASE_PROMPT('critic') }), step('approve', 'approve', 720, 270), step('export', 'export', 530, 270), step('end', 'end', 340, 285)];
  const wires = [W('start', 'designer'), W('designer', 'build', 'ops'), W('build', 'check'), W('check', 'critic'), W('critic', 'approve', 'finish', 'hardPassed && (skipped || score >= threshold)'), W('critic', 'designer', 'iterate'), W('approve', 'export', 'approved', 'decision == "approved"'), W('approve', 'designer', 'rework'), W('export', 'end')];
  const def = JSON.parse(JSON.stringify(base)); def.nodes = []; def.edges = []; def.gateways = [];
  const out = toDefinition({ def, steps, wires, kinds: FORGE_KINDS }); out.budgets = base.budgets; out.provenance = base.provenance; out.objective = base.objective; out.name = 'Enclosure design';
  const v = validateLoop(out); if (!v.ok) throw new Error('base: ' + v.errors.join('; '));
  fs.writeFileSync(new URL('../loops/enclosure-design.loop.json', import.meta.url), JSON.stringify(out, null, 2) + '\n'); console.log('wrote enclosure-design.loop.json');
}
{
  const f = FULL({ designer: DESIGNER('Use style "cell": the cell texture is the skin of the enclosure (textureDensity about 1, textureDepth and textureGap left at their defaults unless a check fails), the wall at least 1.6 mm, ports open, vents folded into the cell pattern. Do not add decoration.'),
    list: [{ id: 'review', name: 'Cell reviewer', prompt: REVIEW('Judge it as a cell-structure external enclosure: is the Voronoi cell skin even and calm, are the corners rounded, are the ports clean, is the form one coherent object rather than a box with a pattern on it?') }] });
  make('asoc-cell-enclosure.loop.json', 'asoc.cell-enclosure', 'Cell-structure external enclosure', 'Design the external enclosure of a board in the A System of Cells language: a Voronoi cell skin that is also the structure, rounded, ports open, vents folded into the cells. A cell reviewer and a style critic score it before you approve.',
    f.steps, f.wires, { goal: 'Design a cell-structure external enclosure around the imported board: a Voronoi cell skin, rounded, every port open, the cells doing the venting.', styleBrief: BRAND, threshold: 7, hint: 'Balanced: a sensible, conventional design.', maxRounds: 4 });
}
{
  const f = FULL({ designer: DESIGNER('Use style "cell" and make it as small as it can be: clearance 0.2 to 0.4 mm, wall 1.2 mm, the cell texture sparser (textureDensity 0.7 to 1) so the walls stay printable. Check every connector still clears the opening.'),
    list: [{ id: 'review', name: 'Size reviewer', prompt: REVIEW('Is it as compact as it can be while every check passes? Name any wasted volume (air gaps, thick walls, unused corners) and any part that nearly collides.') }] });
  make('asoc-cell-compact.loop.json', 'asoc.cell-compact', 'Compact cell enclosure', 'The smallest cell-structure enclosure that still passes every check: tight clearance, thin walls, a sparser cell skin.',
    f.steps, f.wires, { goal: 'Make the cell-structure enclosure more compact: the smallest footprint and height that keeps every check passing.', styleBrief: BRAND, threshold: 7, hint: 'Compact: the smallest footprint that still clears the reference parts and passes every check.', maxRounds: 5 });
}
{
  const f = FULL({ designer: DESIGNER('Cooling first: size and place vents from the board heat (a row low for intake and a row high for exhaust, the cell pattern open where it helps), keep air paths clear of parts, then everything else. Run the heat analysis if it is switched on and read its vent area needed.'),
    list: [{ id: 'review', name: 'Thermal reviewer', prompt: REVIEW('Will it run cool? Look at the vent rows, the air paths past the hottest part and any analysis rows in the metrics. Say how many mm² of vent are missing, if any.') }] });
  make('asoc-cooling-first.loop.json', 'asoc.cooling-first', 'Cooling-first cell enclosure', 'A cell-structure enclosure designed around heat: vent rows low and high, clear air paths, and a thermal reviewer, with the analysis checks you switched on gating the result.',
    f.steps, f.wires, { goal: 'Design the enclosure so the hottest part stays under its limit: vents first, then the cell skin.', styleBrief: BRAND, threshold: 7, hint: 'Cooling and ports first: ventilation and port cut-outs get priority, then everything else.', maxRounds: 5 });
}
{
  const f = FULL({ designer: DESIGNER('Rugged: wall 3 mm or more, generous clearance (1 mm), screw bosses and ribs where they help, corner radii, cell texture kept shallow so the walls stay thick.'),
    list: [{ id: 'review', name: 'Strength reviewer', prompt: REVIEW('Would it survive a drop onto a hard floor? Look at the thinnest walls, the unsupported spans and the fastener bosses.') }] });
  make('asoc-rugged.loop.json', 'asoc.rugged', 'Rugged cell enclosure', 'A tough cell-structure enclosure: thick walls, bosses and ribs, a shallow cell skin, and a strength reviewer.',
    f.steps, f.wires, { goal: 'Make the enclosure rugged enough for a one metre drop onto a hard floor.', styleBrief: BRAND, threshold: 7, hint: 'Maximise robustness: generous walls, corner radii, screw bosses and ribs where they help.', maxRounds: 4 });
}
{
  const steps = [step('start', 'start', 40, 150), step('designer', 'designer', 150, 120, { prompt: DESIGNER('One quick pass: use design_enclosure with style "cell" and sensible defaults, then stop as soon as the checks pass.') }), step('build', 'build', 330, 120), step('check', 'check', 500, 120), step('export', 'export', 670, 120), step('end', 'end', 840, 135)];
  const wires = [W('start', 'designer'), W('designer', 'build', 'ops'), W('build', 'check'), W('check', 'export', 'pass', 'passed'), W('check', 'designer', 'fix'), W('export', 'end')];
  make('asoc-quick-pass.loop.json', 'asoc.quick-pass', 'Quick cell pass', 'The shortest loop: design, build, check, apply. No critic and no approval step; for a first look or a demo.',
    steps, wires, { goal: 'Design a cell-structure enclosure around the imported board.', styleBrief: '', threshold: 7, hint: 'none', maxRounds: 2 });
}
