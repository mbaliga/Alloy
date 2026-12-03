// Honest next steps after a reply. An analysis result used to end the conversation: the card said "done in 0.8 s" and nothing else, though the
// heat result knew the vents were too small. This module (pure where it can be, tested headless in test_next_steps.mjs) turns a result into
// the one action that improves it and a short strip of chips; the reply card and the top of the Analyze pane both show it.
// Every action is a typed op or an existing prompt: nothing here edits geometry directly.

const val = (r, m) => { const x = ((r && r.summary) || []).find((s) => s.metric === m); return x && Number.isFinite(x.value) ? x.value : null; };

/** How short the vents are. { installed, needed, short, missing } in mm², or null when the result does not say. */
export function ventShortfall(r) {
  const installed = val(r, 'vent_area_installed'), needed = val(r, 'vent_area_needed');
  if (installed === null || needed === null) return null;
  return { installed, needed, short: needed > installed * 1.02, missing: Math.max(0, needed - installed) };
}

/** The current number of slots in the auto vent row of the enclosure and the number that would reach the needed area (at most 12, the design limit). */
export function ventTarget(project, r) {
  const sf = ventShortfall(r); if (!sf || !sf.short) return null;
  const row = (project.features || []).find((f) => f.type === 'slot' && /^Vents/.test(f.name || '') && f.auto);
  const cur = row ? Math.max(1, parseInt(row.patN, 10) || 1) : 0;
  const per = cur && sf.installed > 0 ? sf.installed / (cur * 2) : 0; // area of one slot (top and bottom rows)
  const want = cur && per ? Math.min(12, Math.max(cur + 1, Math.ceil(sf.needed / (per * 2)))) : Math.min(12, 8);
  return { cur, want, atLimit: cur >= 12, ...sf };
}

/**
 * The strip of next steps after an analysis. `act` = { addVents(n), refine(), send(text), point(), analyze(kind) }.
 * Heat that says the vents are short offers "Add vents" and "Make cooler" first; every strip ends with "Make smaller" and "Point at a part".
 */
export function afterRunStrip({ h, project, result, kind, act }) {
  const chips = [];
  const chip = (label, tip, fn, extra) => h('button', { class: 'chip', type: 'button', title: tip, 'data-label': label, ...extra, onclick: fn }, label);
  const t = ventTarget(project, result);
  if (kind === 'thermal' || kind === 'thermal3d') {
    if (t) {
      if (!t.atLimit && t.cur) chips.push(chip('Add vents', `Vent area is ${Math.round(t.installed)} mm² and about ${Math.round(t.needed)} mm² is needed: go from ${t.cur} to ${t.want} slots in each row (one Undo takes it back)`, () => act.addVents(t.want), { 'data-act': 'add-vents' }));
      chips.push(chip('Make cooler', 'Let the model iterate against the checks until the hottest part is under its limit, then approve', () => act.refine(), { 'data-act': 'refine' }));
    }
    if (kind === 'thermal') chips.push(chip('See it in 3D', 'Heat is a quick estimate; Heat 3D is slower and more detailed', () => act.analyze('thermal3d'), { 'data-an': 'thermal3d' }));
    chips.push(chip('Airflow', 'Air flow through the vents and around the board', () => act.analyze('airflow'), { 'data-an': 'airflow' }));
  } else chips.push(chip('Heat', 'Heat: a quick estimate of the enclosure temperature with the board heat', () => act.analyze('thermal'), { 'data-an': 'thermal' }));
  chips.push(chip('Make smaller', 'Re-design it as small as it can be, with thin walls', () => act.send('Make it as small as it can be: compact, thin walls.'), { 'data-act': 'smaller' }));
  chips.push(chip('Point at a part', 'Pick a part in the view, then say what to change about it', () => act.point(), { 'data-act': 'point' }));
  if (act.more) chips.push(chip('More analyses', 'Heat, Heat 3D, Airflow and Strength: pick one and it switches on', () => act.more(), { 'data-act': 'more' }));
  const note = kind === 'thermal' ? [h('span', { class: 'ns-note', 'data-note': 'heat-vs-3d' }, 'Heat is a quick estimate; Heat 3D is slower and more detailed.')] : [];
  return h('div', { class: 'nextstrip', 'data-coach': '1', 'data-after': kind || '' }, h('span', { class: 'tag' }, 'next'), ...chips, ...note);
}

/** After an edit (a reply with Undo and no steps of its own): look again, point at something else, make it smaller. */
export function afterEditStrip({ h, act, hasEnclosure }) {
  if (!hasEnclosure) return null;
  const chip = (label, tip, fn, extra) => h('button', { class: 'chip', type: 'button', title: tip, 'data-label': label, ...extra, onclick: fn }, label);
  return h('div', { class: 'nextstrip', 'data-coach': '1', 'data-after': 'edit' }, h('span', { class: 'tag' }, 'next'),
    chip('Heat again', 'Run the heat estimate again on the edited design', () => act.analyze('thermal'), { 'data-an': 'thermal' }),
    chip('Point at a part', 'Pick a part in the view, then say what to change about it', () => act.point(), { 'data-act': 'point' }),
    chip('Make smaller', 'Re-design it as small as it can be, with thin walls', () => act.send('Make it as small as it can be: compact, thin walls.'), { 'data-act': 'smaller' }),
    act.more ? chip('More analyses', 'Heat, Heat 3D, Airflow and Strength: pick one and it switches on', () => act.more(), { 'data-act': 'more' }) : null);
}
