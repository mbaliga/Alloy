// DOM for the OCCT kernel and the PCB workflow: kernel indicator text, the "PCB parts" and "Assembly" sections of the
// Objects pane (tagging), and the Check pane (scorecard). Same style as the rest of the editor: rows, tags, chips, tips.
import { unitWord, showMm, readMm } from './fields.js';
import { formNow, formOp } from './enclosure-form.js';
import { TAGS, setTag, setTagMany, setOrient, pcbFromTags } from '../../packages/core/src/pcb-tags.js';
import { renderParts } from './parts-panel.js';
import { live } from '../../packages/core/src/part-ops.js';
import { originalCase } from '../../packages/core/src/assembly-design.js';
import { clone, applyOps, COMPONENT_STIFFNESS } from '../../packages/core/src/model.js';
import { renderKeepRegions } from './keep-region-ui.js';
import { hasLibrary, libraryEntries, partTypeOf, requirementText } from '../../packages/core/src/part-types.js'; // E7
import { shapesMode, realOffer } from '../../packages/core/src/part-shapes.js'; // E5
import { pcbPartsTitle, flagLabel, insertLabel, tagLabel, detailLabel, checkLabel, ASM_WORDS, roleLabel } from '../../packages/core/src/labels.js';

export const KSTATE = {
  idle: 'ready on demand', loading: 'loading B-rep kernel (first use, ~22 MB)…', building: 'building…', ready: 'ready', error: 'kernel error',
};

const METRIC_LABEL = {
  plastic_cm3: ['plastic', 'cm³'], shell_cm3: ['shell', 'cm³'], cap_cm3: ['cap', 'cm³'], mass_pla_g: ['PLA', 'g'], mass_petg_g: ['PETG', 'g'],
  overhang_share_pct: ['overhang > 45°', '%'], vs_original_plastic_pct: ['vs original', '%'], min_wall_sampled_mm: ['min wall (sampled)', 'mm'],
};

export function renderPcbSection(box, host) {
  const { h, S, commit, blip, say } = host;
  const P = S.project;
  const comps = (P.pcb && P.pcb.components) || [];
  for (const [id, a] of Object.entries(P.assets || {})) if (a && a.kind === 'assembly') renderAssembly(box, host, id, a); // the parts of an imported assembly come first
  if (comps.length || (P.pcb && P.pcb.keep && P.pcb.keep.length)) {
    const PT = pcbPartsTitle(comps.length);
    const [mb, mt] = host.tip ? host.tip('Mass (g) loads the part onto its bearing faces. Stiffness class and shock limit (g) are optional: Modes and Shock use them.') : [];
    box.append(h('div', { class: 'sub' }, PT.title, mb, h('span', { class: 'tag', style: 'margin-left:auto', title: PT.tip }, PT.count)));
    if (mt) box.append(mt);
    const setPart = (name, patch) => {
      try { const c0 = clone(S.project.pcb.components.find((x) => x.name === name)); const nc = { ...c0, ...patch }; for (const k of Object.keys(patch)) if (patch[k] == null) delete nc[k]; commit(applyOps(S.project, [{ op: 'set_pcb_component', component: nc }], { actor: 'user' }).project); blip(520); }
      catch (e) { say('✕ ' + e.message); blip(200, 0.08); host.renderPanes && host.renderPanes(); }
    };
    comps.forEach((c, i) => {
      const flags = [c.role ? flagLabel(c.role) : null, c.emitter ? flagLabel('emitter') : null, c.insert ? insertLabel(c.insert) : null, c.exposed ? flagLabel('exposed') : null].filter(Boolean).join(' · ');
      box.append(h('div', { class: 'row' + (c.locked ? ' locked' : '') },
        h('span', { class: 'ico' }, c.kind === 'cylinder' ? '◯' : '▭'), h('span', { class: 'nm' }, c.name), h('span', { class: 'tag ref' }, flags),
        h('button', { class: 'g' + (c.locked ? ' on lk' : ''), title: c.locked ? 'Unlock' : 'Lock', onclick: () => { const np = clone(S.project); np.pcb.components[i].locked = !c.locked; commit(np); blip(400); } }, c.locked ? '⊠' : '□'),
        h('button', { class: 'g', title: 'Remove', disabled: !!c.locked, onclick: () => { try { commit(applyOps(S.project, [{ op: 'remove_pcb_component', name: c.name }], { actor: 'user' }).project); blip(200, 0.08); } catch (e) { say('✕ ' + String(e.message || e)); } } }, '×')));
      if ((c.role || 'component') === 'component' || c.role === 'board') box.append(h('div', { class: 'xrow partmass', 'data-part-mass': c.name, style: 'margin:0 0 4px 26px' },
        h('span', { class: 'tag' }, 'mass'),
        h('input', { type: 'number', step: 'any', min: '0', value: c.mass_g == null ? '' : c.mass_g, placeholder: 'g', 'aria-label': `Mass of ${c.name} in grams`, style: 'width:72px;min-width:72px;flex:0 0 72px;min-height:36px', disabled: !!c.locked,
          onchange: (e) => { const v = e.target.value.trim(); if (v === '') setPart(c.name, { mass_g: null }); else { const x = parseFloat(v); if (Number.isFinite(x)) setPart(c.name, { mass_g: x }); else host.renderPanes && host.renderPanes(); } } }),
        h('span', { class: 'tag' }, 'g'),
        h('select', { 'aria-label': `Stiffness class of ${c.name}`, style: 'min-height:36px', disabled: !!c.locked, onchange: (e) => setPart(c.name, { stiffness: e.target.value || null }) },
          [['', 'stiffness: not set'], ...COMPONENT_STIFFNESS.map((k) => [k, k])].map(([v, t]) => h('option', { value: v, selected: (c.stiffness || '') === v }, t))),
        h('span', { class: 'tag', title: 'Rated shock in g (datasheet)' }, 'shock limit'),
        h('input', { type: 'number', step: 'any', min: '0', value: c.shock_limit_g == null ? '' : c.shock_limit_g, placeholder: 'g', 'aria-label': `Shock limit of ${c.name} in g`, style: 'width:72px;min-width:72px;flex:0 0 72px;min-height:36px', disabled: !!c.locked,
          onchange: (e) => { const v = e.target.value.trim(); if (v === '') setPart(c.name, { shock_limit_g: null }); else { const x = parseFloat(v); if (Number.isFinite(x)) setPart(c.name, { shock_limit_g: x }); else host.renderPanes && host.renderPanes(); } } }),
        h('span', { class: 'tag' }, 'g')));
      if ((c.role || 'component') === 'component' && hasLibrary()) box.append(...typeRow(host, c)); // E7: what the part is (a component library entry)
    });
    for (const k of P.pcb.keep || []) box.append(h('div', { class: 'row' }, h('span', { class: 'ico' }, '⌖'), h('span', { class: 'nm' }, k.name), h('span', { class: 'tag ref', title: tagLabel('keep').tip }, tagLabel('keep').text)));
  }
  renderKeepRegions(box, host);
}

// E7: one select per part, the entries of the installed component libraries. The same op the prompt uses ("tag J1 as USB-C"):
// validated, lock-checked, one undoable step. The requirement it makes is in the i tip; the Check pane verifies it.
function typeRow(host, c) {
  const { h, S, commit, blip, say } = host;
  const pt = partTypeOf(S.project.pcb, c.name);
  const req = pt ? `Needs ${requirementText(c, pt, S.project.pcb)}. ${pt.quality === 'typical' ? 'Typical values, not one maker\'s drawing.' : ''}` : 'Tag the part with what it is (USB-C, a tactile switch, a coin cell...). The tag makes requirements the checks verify: an opening that passes the plug, room to press a switch, room for a pouch to swell.';
  const [ib, it] = host.tip ? host.tip(req) : [null, null];
  const set = (v) => {
    try { commit(applyOps(S.project, [{ op: 'set_part_type', part: c.name, type: v || null }], { actor: 'user' }).project); blip(520); }
    catch (e) { say('✕ ' + e.message); blip(200, 0.08); host.renderPanes && host.renderPanes(); }
  };
  return [h('div', { class: 'xrow parttype', 'data-part-type': c.name, style: 'margin:0 0 4px 26px' },
    h('span', { class: 'tag' }, 'type'),
    h('select', { 'aria-label': `What ${c.name} is`, style: 'min-height:36px', disabled: !!c.locked, onchange: (e) => set(e.target.value) },
      [['', 'not set'], ...libraryEntries().map((e) => [e.id, e.label])].map(([v, t]) => h('option', { value: v, selected: ((pt && pt.type) || '') === v }, t))),
    ib), it].filter(Boolean);
}

const TAG_LABEL = Object.fromEntries(TAGS);
const dims = (p) => [0, 1, 2].map((k) => (p.bbox.max[k] - p.bbox.min[k]).toFixed(1)).join('×');

// One imported assembly: header, view controls (show, untagged only, orientation), legend, filter, and a row per solid. Rows and
// the viewport are linked: hover or focus a row to light its solid, click a solid to select its row.
function renderAssembly(box, host, id, a) {
  const { h, S, commit, blip, view, tip, syncAssemblies } = host;
  const v = S.asmView[id] || (S.asmView[id] = { hidden: false, onlyUntagged: false });
  box.append(h('div', { class: 'sub asmhd' }, h('span', { class: 'asmname', title: a.name }, `Assembly: ${a.name}`), h('span', { class: 'tag asmcount' }, `${a.parts.filter(live).length} solids`)));
  const [ib, it] = tip ? tip('Orient the assembly first: x = length, y = up, z = width. Then tag each solid; ×N tags all with the same name.') : [null, null];
  const tog = (key, label, title) => h('button', { class: 'chip tg' + (v[key] ? ' on' : ''), type: 'button', 'aria-pressed': String(!!v[key]), title, 'data-act': key,
    onclick: () => { v[key] = !v[key]; syncAssemblies(); host.renderPanes(); blip(620); } }, label);
  const turnB = (axis) => h('button', { class: 'chip turn', type: 'button', 'data-turn': axis, title: `Turn 90° about the ${ASM_WORDS.axes[axis]} (${axis})`, 'aria-label': `Turn 90° about ${axis}`,
    onclick: () => { commit(setOrient(S.project, id, axis)); blip(760); } }, '↻ ' + ASM_WORDS.axes[axis]);
  const turnTip = tip ? tip(ASM_WORDS.turn[1]) : [null, null];
  const turned = Array.isArray(a.orient) && a.orient.some((x, i) => x !== [1, 0, 0, 0, 1, 0, 0, 0, 1][i]);
  box.append(h('div', { class: 'chips asmctl' },
    h('button', { class: 'chip tg' + (v.hidden ? '' : ' on'), type: 'button', 'aria-pressed': String(!v.hidden), 'data-act': 'show', title: v.hidden ? 'Show the assembly' : 'Hide the assembly',
      onclick: () => { v.hidden = !v.hidden; syncAssemblies(); host.renderPanes(); blip(620); } }, v.hidden ? 'hidden' : 'shown'),
    tog('onlyUntagged', ASM_WORDS.onlyUntagged[0], ASM_WORDS.onlyUntagged[1]), ib,
    h('button', { class: 'chip', type: 'button', id: 'asm-replace', title: 'Read a newer board file', onclick: () => host.reimport && host.reimport(id) }, 'Replace board file')));
  if (it) box.append(it);
  box.append(h('div', { class: 'chips asmctl' }, h('span', { class: 'tag' }, ASM_WORDS.turn[0]), turnB('x'), turnB('y'), turnB('z'), turnTip[0],
    h('button', { class: 'chip turn', type: 'button', 'data-turn': 'reset', disabled: !turned, title: 'Back to the file orientation', onclick: () => { commit(setOrient(S.project, id, null)); blip(500); } }, 'reset')));
  if (turnTip[1]) box.append(turnTip[1]);
  box.append(...shapesRow(host, id, a)); // E5: keep-outs from boxes or from the parts' real shapes
  const st = S.asmPrev[id];
  if (st === 'missing') box.append(h('div', { class: 'asmmiss' }, h('span', {}, 'No preview: the STEP data was dropped to fit browser storage.'),
    h('button', { class: 'chip', type: 'button', id: 'asm-reimport', onclick: () => host.reimport && host.reimport(id) }, 're-import to preview')));
  else if (st === 'loading') box.append(h('div', { class: 'hint' }, 'Loading preview…'));
  else if (st && st.startsWith('error')) box.append(h('div', { class: 'errbox' }, 'Preview: ' + st.slice(7)));
  // the parts come first (src/parts-panel.js); the enclosure design form sits below them in a disclosure, open until there is an enclosure
  renderParts(box, host, id, a);
  const nTagged = a.parts.filter((p) => p.tag && !p.deleted).length, hasEnc = S.project.features.some((f) => f.type === 'enclosure');
  const det = h('details', { class: 'asmdet', id: 'asm-det', ...((S.asmDesignOpen == null ? !hasEnc : S.asmDesignOpen) ? { open: '' } : {}), ontoggle: (e) => { S.asmDesignOpen = e.target.open; } }, h('summary', {}, 'Design enclosure'));
  det.append(designPanel(host, id, a));
  det.append(h('div', { class: 'chips', style: 'margin-top:8px' },
    h('button', { class: 'chip', disabled: !nTagged, id: 'gen-keepouts', onclick: () => {
      try { const r = pcbFromTags(S.project, id); commit(r.project); blip(980); host.say(`Generated ${r.components} keep-out${r.components === 1 ? '' : 's'}${r.keeps ? ` and ${r.keeps} kept region${r.keeps === 1 ? '' : 's'}` : ''} from the tagged solids${r.addedFeature ? '; added a PCB enclosure feature on the OCCT kernel' : ''}.`); }
      catch (e) { host.say('✕ ' + e.message); }
    } , title: 'Keep-outs from tagged parts, then enclosure' }, 'Fit the case')));
  box.append(det);
}

// E5: PART SHAPES  BOX | REAL. The same op the prompt uses (set_part_shapes): validated, one undoable step; the enclosure is fitted again with the
// same settings. A file over 8 MB or 400 solids is not offered real shapes until asked: the reason is shown, and a tap on REAL is the asking.
function shapesRow(host, id, a) {
  const { h, S, commit, blip } = host;
  const mode = shapesMode(S.project.pcb), off = realOffer(a);
  const [ib, it] = host.tip ? host.tip(`Box: every part is kept out by its box (fast, the default). Real: each part is kept out by its outline seen along the length, grown by the space around it, and the interference and wall checks measure the part's own solid. Real can make a smaller case around round, tilted or turned parts; the Check rows say what each one measured (shape, outline or box).`) : [null, null];
  const set = (m) => {
    if (m === mode) return;
    try { commit(applyOps(S.project, [{ op: 'set_part_shapes', mode: m }], { actor: 'user' }).project); blip(m === 'real' ? 820 : 520); host.say && host.say(m === 'real' ? 'Part shapes: real. Keep-outs follow each part\'s outline; the checks measure the parts\' own solids.' : 'Part shapes: boxes.'); }
    catch (e) { host.say && host.say('✕ ' + e.message); blip(200, 0.08); }
  };
  const chip = (m, label) => h('button', { class: 'chip tg' + (mode === m ? ' on' : ''), type: 'button', 'aria-pressed': String(mode === m), 'data-part-shapes': m, title: m === 'real' ? 'Keep-outs and checks from the parts\' real shapes' : 'Keep-outs from the parts\' boxes', onclick: () => set(m) }, label);
  const out = [h('div', { class: 'chips asmctl', id: 'part-shapes', 'data-mode': mode }, h('span', { class: 'tag' }, 'part shapes'), chip('box', 'box'), chip('real', 'real'), ib)];
  if (it) out.push(it);
  if (!off.ok && mode === 'box' && a.stepB64) out.push(h('div', { class: 'hint', id: 'part-shapes-why' }, `Real shapes are not offered for this file: ${off.why}. Tap real to use them anyway.`));
  return out;
}

// "Design enclosure": orient, tag, fit and generate in one press, with the space around the parts, the style/pattern and the board heat.
// The same op the prompt uses ("design an enclosure around my board"), so the two always agree.
function designPanel(host, id, a) {
  const { h, S } = host;
  if (!S.asmDesign || S.asmDesign.id !== id) S.asmDesign = { id, typed: {} };
  const typed = S.asmDesign.typed, d = formNow(S.project, typed); // the enclosure's own values, under what was typed (enclosure-form.js)
  const field = (label, el) => h('label', {}, label, el);
  const dtip = host.tip ? host.tip(`${ASM_WORDS.space[0]}: ${ASM_WORDS.space[1]} ${ASM_WORDS.wall[0]}: ${ASM_WORDS.wall[1]} ${ASM_WORDS.heat[0]}: ${ASM_WORDS.heat[1]}`) : null;
  const style = h('select', { id: 'd-style', 'aria-label': 'Style', onchange: (e) => { typed.style = e.target.value; } }, [['monolith', 'plain'], ['bullet', 'tapered'], ['cell', 'cell pattern'], ['organic', 'organic']].map(([v, t]) => h('option', { value: v, selected: d.style === v }, t)));
  const num = (key, idn, lb, step, min) => h('input', { id: idn, type: 'number', step, min, value: d[key], 'aria-label': lb, oninput: (e) => { typed[key] = e.target.value; } }), un = unitWord('mm'), inUnit = (w) => w.replace('mm', un);
  const mmBox = (key, idn, lb, min) => h('input', { id: idn, type: 'number', step: 'any', min: showMm(min), value: d[key] === '' ? '' : showMm(d[key]), 'aria-label': `${lb}, ${un}`, oninput: (e) => { const v = readMm(e.target.value); typed[key] = Number.isFinite(v) ? String(v) : ''; } }); // kept in mm, shown and typed in the picked unit
  const has = (S.project.features || []).some((f) => f.type === 'enclosure');
  const oc = originalCase(a), ef = (S.project.features || []).find((f) => f.type === 'enclosure') || {}, shell = S.result && S.result.bodies.find((b) => b.name === (ef.body || 'Shell'));
  let cmp = null;
  if (oc && shell) {
    const cap = S.result.bodies.find((b) => b.name === (ef.capBody || 'Cap')), env = shell.bbox.max.map((v, i) => v - shell.bbox.min[i]), plastic = shell.volume + (cap ? cap.volume : 0);
    const vo = oc.envelope_mm.reduce((x, y) => x * y, 1), vn = env.reduce((x, y) => x * y, 1), pct = (n, o) => (o ? Math.round((n / o - 1) * 100) : 0);
    const sign = (n) => (n > 0 ? '+' : '') + n + '%';
    cmp = h('div', { class: 'asmcmp', id: 'asm-compare' }, h('div', { class: 'tag' }, 'compared with the original case'),
      h('div', {}, h('span', {}, 'envelope'), h('b', {}, `${oc.envelope_mm.join(' × ')} → ${env.map((v) => v.toFixed(1)).join(' × ')} mm`), h('em', {}, sign(pct(vn, vo)) + ' volume')),
      oc.plastic_mm3 ? h('div', {}, h('span', {}, 'plastic'), h('b', {}, `${(oc.plastic_mm3 / 1000).toFixed(1)} → ${(plastic / 1000).toFixed(1)} cm³`), h('em', {}, sign(pct(plastic, oc.plastic_mm3)))) : null);
  }
  return h('div', { class: 'asmdesign', id: 'asm-design' }, cmp,
    h('div', { class: 'dgrid' }, field(ASM_WORDS.style[0], style), field(inUnit(ASM_WORDS.space[0]), mmBox('clearance', 'd-clr', 'Space around the parts', 0)),
      field(inUnit(ASM_WORDS.wall[0]), mmBox('wall', 'd-wall', 'Wall thickness', 0.8)), field(ASM_WORDS.heat[0], num('power', 'd-power', 'Board heat in watts', '0.1', '0'))),
    dtip ? dtip[1] : null,
    h('div', { class: 'chips' }, dtip ? dtip[0] : null, h('button', { class: 'chip on', id: 'design-enc', type: 'button', title: 'Orient, tag and fit; undoable',
      onclick: () => host.design(id, formOp(S.project, typed)) }, has ? 'redesign enclosure' : 'design enclosure')));
}

const isNotRun = (k) => !k.pass && /not run yet/i.test(k.detail || '');
const verdictText = (res) => { const bad = res.checks.filter((k) => !k.pass && !isNotRun(k)).length, nr = res.checks.filter(isNotRun).length; return bad ? `${bad} failing${nr ? `, ${nr} not run yet` : ''}` : nr ? `incomplete: ${nr} not run yet` : 'all checks pass'; };

export function renderCheckPane(box, host) {
  const { h, S } = host;
  box.textContent = '';
  const c = S.card;
  const kern = S.project.settings.kernel === 'occt' ? 'Exact checks' : 'Quick checks (estimates)', kernTip = S.project.settings.kernel === 'occt' ? 'OCCT B-rep checks (exact)' : 'Manifold mesh checks (estimates)';
  box.append(h('div', { class: 'sub' }, 'Checks', h('span', { class: 'tag', title: kernTip, style: 'margin-left:auto' }, kern)));
  box.append(h('div', { class: 'chips' }, h('button', { class: 'chip', id: 'run-checks', onclick: () => host.runCheck(true) }, c && c.busy ? 'checking…' : 'run checks')));
  if (!c || (!c.res && !c.error)) { box.append(h('div', { class: 'empty' }, c && c.busy ? 'Checking…' : 'No results yet')); return; }
  if (c.error) { box.append(h('div', { class: 'errbox' }, c.error)); return; }
  const res = c.res;
  box.append(h('div', { class: 'facts', id: 'card-verdict' }, h('div', {}, h('span', {}, 'verdict'), h('b', { class: res.passed && !res.checks.some(isNotRun) ? 'okv' : 'warn' }, verdictText(res)))));
  for (const k of res.checks) {
    const nr = isNotRun(k);
    box.append(h('div', { class: 'row crow ' + (k.pass ? 'pass' : nr ? 'notrun' : 'fail'), title: k.detail },
      h('span', { class: 'ico', style: `color:${k.pass ? 'var(--pal-mint)' : nr ? 'var(--faint)' : 'var(--bad, var(--pal-salmon))'}` }, k.pass ? '✓' : nr ? '○' : '✕'),
      h('span', { class: 'nm' }, checkLabel(k.label || k.check, k.pass)), h('span', { class: 'tag' }, nr ? 'Not run yet. One tap to run it.' : detailLabel(k.detail)),
      nr ? h('button', { class: 'chip on run-it', type: 'button', onclick: () => host.runCheck(true) }, 'run it') : null));
  }
  const m = res.metrics || {};
  const rows = Object.entries(METRIC_LABEL).filter(([key]) => m[key] != null);
  if (m.envelope_mm) rows.push(['envelope_mm', ['envelope', 'mm']]);
  if (rows.length) {
    box.append(h('div', { class: 'sub' }, 'Metrics'));
    box.append(h('div', { class: 'facts', id: 'card-metrics' }, rows.map(([key, [lb, u]]) => h('div', {}, h('span', {}, lb), Array.isArray(m[key]) ? m[key].join(' × ') + ' ' + u : `${m[key]} ${u}`))));
  }
}
