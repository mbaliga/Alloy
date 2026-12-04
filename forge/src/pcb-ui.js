// DOM for the OCCT kernel and the PCB workflow: kernel indicator text, the "PCB parts" and "Assembly" sections of the
// Objects pane (tagging), and the Check pane (scorecard). Same style as the rest of the editor: rows, tags, chips, tips.
import { TAGS, setTag, setTagMany, setOrient, pcbFromTags } from './pcb-tags.js';
import { baseName, groupsOf } from './assembly.js';
import { originalCase } from './assembly-design.js';
import { clone, applyOps, COMPONENT_STIFFNESS } from './model.js';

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
  if (comps.length || (P.pcb && P.pcb.keep && P.pcb.keep.length)) {
    const [mb, mt] = host.tip ? host.tip('Mass (g) is the weight of the part. Strength applies it as a lumped mass: the part\'s inertia under a recoil or drop load is spread over the faces it bears on, which also fixes "parts on the board have no mass". The fatigue analysis uses the same stress. Stiffness class is optional (rigid, compliant, flexible): Modes and vibration uses it: rigid is lumped on the faces the part bears on, compliant and flexible put the part on a cradle spring (placeholder stiffness) so it can rattle; a part with no class is treated as rigid and flagged. Changes are typed ops: validated, lock-checked, undoable.') : [];
    box.append(h('div', { class: 'sub' }, 'PCB parts', mb, h('span', { class: 'tag', style: 'margin-left:auto' }, `${comps.length} keep-outs`)));
    if (mt) box.append(mt);
    const setPart = (name, patch) => {
      try { const c0 = clone(S.project.pcb.components.find((x) => x.name === name)); const nc = { ...c0, ...patch }; for (const k of Object.keys(patch)) if (patch[k] == null) delete nc[k]; commit(applyOps(S.project, [{ op: 'set_pcb_component', component: nc }], { actor: 'user' }).project); blip(520); }
      catch (e) { say('✕ ' + e.message); blip(200, 0.08); host.renderPanes && host.renderPanes(); }
    };
    comps.forEach((c, i) => {
      const flags = [c.role, c.emitter ? 'emitter' : null, c.insert ? 'in:' + c.insert : null, c.exposed ? 'exposed' : null].filter(Boolean).join(' · ');
      box.append(h('div', { class: 'row' + (c.locked ? ' locked' : '') },
        h('span', { class: 'ico' }, c.kind === 'cylinder' ? '◯' : '▭'), h('span', { class: 'nm' }, c.name), h('span', { class: 'tag ref' }, flags),
        h('button', { class: 'g' + (c.locked ? ' on lk' : ''), title: c.locked ? 'Unlock' : 'Lock', onclick: () => { const np = clone(S.project); np.pcb.components[i].locked = !c.locked; commit(np); blip(400); } }, c.locked ? '⊠' : '□'),
        h('button', { class: 'g', title: 'Remove', disabled: !!c.locked, onclick: () => { const np = clone(S.project); np.pcb.components.splice(i, 1); commit(np); blip(200, 0.08); } }, '×')));
      if ((c.role || 'component') === 'component' || c.role === 'board') box.append(h('div', { class: 'xrow partmass', 'data-part-mass': c.name, style: 'margin:0 0 4px 26px' },
        h('span', { class: 'tag' }, 'mass'),
        h('input', { type: 'number', step: 'any', min: '0', value: c.mass_g == null ? '' : c.mass_g, placeholder: 'g', 'aria-label': `Mass of ${c.name} in grams`, style: 'width:72px;min-width:72px;flex:0 0 72px;min-height:36px', disabled: !!c.locked,
          onchange: (e) => { const v = e.target.value.trim(); if (v === '') setPart(c.name, { mass_g: null }); else { const x = parseFloat(v); if (Number.isFinite(x)) setPart(c.name, { mass_g: x }); else host.renderPanes && host.renderPanes(); } } }),
        h('span', { class: 'tag' }, 'g'),
        h('select', { 'aria-label': `Stiffness class of ${c.name}`, style: 'min-height:36px', disabled: !!c.locked, onchange: (e) => setPart(c.name, { stiffness: e.target.value || null }) },
          [['', 'stiffness: not set'], ...COMPONENT_STIFFNESS.map((k) => [k, k])].map(([v, t]) => h('option', { value: v, selected: (c.stiffness || '') === v }, t)))));
    });
    for (const k of P.pcb.keep || []) box.append(h('div', { class: 'row' }, h('span', { class: 'ico' }, '⌖'), h('span', { class: 'nm' }, k.name), h('span', { class: 'tag' }, 'keep original')));
  }
  for (const [id, a] of Object.entries(P.assets || {})) if (a && a.kind === 'assembly') renderAssembly(box, host, id, a);
}

const TAG_LABEL = Object.fromEntries(TAGS);
const dims = (p) => [0, 1, 2].map((k) => (p.bbox.max[k] - p.bbox.min[k]).toFixed(1)).join('×');

// One imported assembly: header, view controls (show, untagged only, orientation), legend, filter, and a row per solid. Rows and
// the viewport are linked: hover or focus a row to light its solid, click a solid to select its row.
function renderAssembly(box, host, id, a) {
  const { h, S, commit, blip, view, tip, syncAssemblies } = host;
  const v = S.asmView[id] || (S.asmView[id] = { hidden: false, onlyUntagged: false });
  const nTagged = a.parts.filter((p) => p.tag).length;
  box.append(h('div', { class: 'sub asmhd' }, h('span', { class: 'asmname', title: a.name }, `Assembly: ${a.name}`), h('span', { class: 'tag asmcount' }, `${a.parts.length} solids`)));
  const [ib, it] = tip ? tip('Tag each solid. Orient the assembly first: x = length (front at −x), y = up, z = width. Each turn button rotates it 90° about that axis; the keep-outs use the same orientation. Hover a row to light its solid; click a solid in the view to find its row. ×N tags every solid with the same name the same way.') : [null, null];
  const tog = (key, label, title) => h('button', { class: 'chip tg' + (v[key] ? ' on' : ''), type: 'button', 'aria-pressed': String(!!v[key]), title, 'data-act': key,
    onclick: () => { v[key] = !v[key]; syncAssemblies(); host.renderPanes(); blip(620); } }, label);
  const turnB = (axis) => h('button', { class: 'chip turn', type: 'button', 'data-turn': axis, title: `Turn 90° about ${axis}`, 'aria-label': `Turn the assembly 90 degrees about ${axis}`,
    onclick: () => { commit(setOrient(S.project, id, axis)); blip(760); } }, '↻' + axis.toUpperCase());
  const turned = Array.isArray(a.orient) && a.orient.some((x, i) => x !== [1, 0, 0, 0, 1, 0, 0, 0, 1][i]);
  box.append(h('div', { class: 'chips asmctl' },
    h('button', { class: 'chip tg' + (v.hidden ? '' : ' on'), type: 'button', 'aria-pressed': String(!v.hidden), 'data-act': 'show', title: v.hidden ? 'Show the assembly' : 'Hide the assembly',
      onclick: () => { v.hidden = !v.hidden; syncAssemblies(); host.renderPanes(); blip(620); } }, v.hidden ? 'hidden' : 'shown'),
    tog('onlyUntagged', 'untagged only', 'Show only the solids not tagged yet, in the view and the list'), ib));
  if (it) box.append(it);
  box.append(designPanel(host, id, a));
  box.append(h('div', { class: 'chips asmctl' }, h('span', { class: 'tag' }, 'orient'), turnB('x'), turnB('y'), turnB('z'),
    h('button', { class: 'chip turn', type: 'button', 'data-turn': 'reset', disabled: !turned, title: 'Back to the orientation in the file', onclick: () => { commit(setOrient(S.project, id, null)); blip(500); } }, 'reset')));
  const st = S.asmPrev[id];
  if (st === 'missing') box.append(h('div', { class: 'asmmiss' }, h('span', {}, 'No preview: the STEP data was dropped to fit browser storage.'),
    h('button', { class: 'chip', type: 'button', id: 'asm-reimport', onclick: () => host.reimport && host.reimport(id) }, 're-import to preview')));
  else if (st === 'loading') box.append(h('div', { class: 'hint' }, 'Loading preview…'));
  else if (st && st.startsWith('error')) box.append(h('div', { class: 'errbox' }, 'Preview: ' + st.slice(7)));
  box.append(h('div', { class: 'legend asmlegend' }, ['board', 'component', 'keepout', 'keep', ''].map((t) => h('span', {}, h('i', { class: 'sw t-' + (t || 'none') }), t ? TAG_LABEL[t] : 'untagged')),
    h('span', { class: 'tag', style: 'margin-left:auto' }, `${nTagged}/${a.parts.length} tagged`)));
  const list = h('div', { class: 'asmlist', 'data-asm': id });
  if (a.parts.length >= 4) {
    const inp = h('input', { type: 'search', class: 'asmfilter', placeholder: 'Filter parts', 'aria-label': 'Filter parts by name', value: S.asmFilter || '', spellcheck: 'false',
      oninput: (e) => { S.asmFilter = e.target.value; fillList(list, host, id, a); } });
    inp.addEventListener('keydown', (e) => e.stopPropagation()); // typing here never triggers editor shortcuts
    box.append(inp);
  }
  fillList(list, host, id, a);
  box.append(list);
  box.append(h('div', { class: 'chips', style: 'margin-top:8px' },
    h('button', { class: 'chip', disabled: !nTagged, id: 'gen-keepouts', onclick: () => {
      try { const r = pcbFromTags(S.project, id); commit(r.project); blip(980); host.say(`Generated ${r.components} keep-out${r.components === 1 ? '' : 's'}${r.keeps ? ` and ${r.keeps} kept region${r.keeps === 1 ? '' : 's'}` : ''} from the tagged solids${r.addedFeature ? '; added a PCB enclosure feature on the OCCT kernel' : ''}.`); }
      catch (e) { host.say('✕ ' + e.message); }
    } }, 'generate keep-outs from boxes')));
}

// "Design enclosure": orient, tag, fit and generate in one press, with the space around the parts, the style/pattern and the board heat.
// The same op the prompt uses ("design an enclosure around my board"), so the two always agree.
function designPanel(host, id, a) {
  const { h, S } = host;
  const d = S.asmDesign || (S.asmDesign = { style: 'monolith', clearance: '1', wall: '1.6', power: '' });
  const field = (label, el) => h('label', {}, label, el);
  const style = h('select', { id: 'd-style', 'aria-label': 'Style', onchange: (e) => { d.style = e.target.value; } }, [['monolith', 'plain'], ['bullet', 'tapered'], ['cell', 'cell pattern']].map(([v, t]) => h('option', { value: v, selected: d.style === v }, t)));
  const num = (key, idn, lb, step, min) => h('input', { id: idn, type: 'number', step, min, value: d[key], 'aria-label': lb, oninput: (e) => { d[key] = e.target.value; } });
  const has = (S.project.features || []).some((f) => f.type === 'enclosure');
  const oc = originalCase(a), shell = S.result && S.result.bodies.find((b) => b.name === 'Shell');
  let cmp = null;
  if (oc && shell) {
    const cap = S.result.bodies.find((b) => b.name === 'Cap'), env = shell.bbox.max.map((v, i) => v - shell.bbox.min[i]), plastic = shell.volume + (cap ? cap.volume : 0);
    const vo = oc.envelope_mm.reduce((x, y) => x * y, 1), vn = env.reduce((x, y) => x * y, 1), pct = (n, o) => (o ? Math.round((n / o - 1) * 100) : 0);
    const sign = (n) => (n > 0 ? '+' : '') + n + '%';
    cmp = h('div', { class: 'asmcmp', id: 'asm-compare' }, h('div', { class: 'tag' }, 'compared with the original case'),
      h('div', {}, h('span', {}, 'envelope'), h('b', {}, `${oc.envelope_mm.join(' × ')} → ${env.map((v) => v.toFixed(1)).join(' × ')} mm`), h('em', {}, sign(pct(vn, vo)) + ' volume')),
      oc.plastic_mm3 ? h('div', {}, h('span', {}, 'plastic'), h('b', {}, `${(oc.plastic_mm3 / 1000).toFixed(1)} → ${(plastic / 1000).toFixed(1)} cm³`), h('em', {}, sign(pct(plastic, oc.plastic_mm3)))) : null);
  }
  return h('div', { class: 'asmdesign', id: 'asm-design' }, cmp,
    h('div', { class: 'dgrid' }, field('style', style), field('space around parts, mm', num('clearance', 'd-clr', 'Space around the parts in millimetres', '0.1', '0')),
      field('wall, mm', num('wall', 'd-wall', 'Wall thickness in millimetres', '0.1', '0.8')), field('board heat, W', num('power', 'd-power', 'Board heat in watts', '0.1', '0'))),
    h('div', { class: 'chips' }, h('button', { class: 'chip on', id: 'design-enc', type: 'button', title: 'Orients the board, tags the parts that matter, and generates a fitted enclosure. Undoable. Or ask in the prompt.',
      onclick: () => host.design(id, { style: d.style, clearance: +d.clearance, wall: +d.wall, ...(d.power !== '' ? { power_W: +d.power } : {}) }) }, has ? 'redesign enclosure' : 'design enclosure')));
}

function fillList(list, host, id, a) {
  const { h, S, commit, blip, view, syncAssemblies } = host;
  list.textContent = '';
  const v = S.asmView[id] || {}, q = (S.asmFilter || '').trim().toLowerCase();
  const groups = groupsOf(a.parts);
  let shown = 0;
  a.parts.forEach((p, i) => {
    if (q && !p.name.toLowerCase().includes(q)) return;
    if (v.onlyUntagged && p.tag) return;
    shown++;
    const base = baseName(p.name), grp = groups.get(base) || [i];
    const sel = h('select', { 'aria-label': `Tag for ${p.name}`, title: 'Role of this solid', 'data-part': i, class: p.tag ? '' : 'untagged',
      onchange: (e) => { commit(setTag(S.project, id, i, e.target.value)); blip(700); } },
      TAGS.map(([val, t]) => h('option', { value: val, selected: (p.tag || '') === val }, t)));
    const isSel = S.asmSel && S.asmSel.id === id && S.asmSel.i === i;
    const row = h('div', { class: 'row asmrow' + (isSel ? ' sel' : ''), tabindex: '0', 'data-asm': id, 'data-part': i, title: `${p.name}\n${dims(p)} mm · ${p.tris} triangles`,
      onmouseenter: () => view.hoverPart(id, i), onmouseleave: () => view.hoverPart(null, null),
      onfocusin: () => view.hoverPart(id, i), onfocusout: () => view.hoverPart(null, null),
      onclick: (e) => {
        if (e.target.closest('select,button')) return;
        S.asmSel = isSel ? null : { id, i }; syncAssemblies(); blip(740);
        list.querySelectorAll('.asmrow.sel').forEach((r) => r.classList.remove('sel')); if (S.asmSel) row.classList.add('sel');
      } },
      h('i', { class: 'sw t-' + (p.tag || 'none'), 'aria-hidden': 'true' }),
      h('span', { class: 'nm', title: p.name }, p.name),
      h('span', { class: 'tag dims', title: 'Size in mm (x × y × z, in the file frame)' }, dims(p)), sel);
    if (grp.length > 1) row.append(h('button', { class: 'g many', type: 'button', 'data-many': i, title: `Tag all ${grp.length} "${base}" as ${p.tag ? TAG_LABEL[p.tag] : 'untagged'}`, 'aria-label': `Tag all ${grp.length} ${base} the same as this one`,
      onclick: () => { commit(setTagMany(S.project, id, grp, p.tag || '')); blip(900); host.say(`Tagged ${grp.length} × ${base} as ${p.tag ? TAG_LABEL[p.tag] : 'untagged'}.`); } }, '×' + grp.length));
    list.append(row);
  });
  if (!shown) list.append(h('div', { class: 'empty' }, q ? 'No part matches the filter' : 'Every solid is tagged'));
}

export function renderCheckPane(box, host) {
  const { h, S } = host;
  box.textContent = '';
  const c = S.card;
  const kern = S.project.settings.kernel === 'occt' ? 'OCCT B-rep checks (exact)' : 'Manifold mesh checks (estimates)';
  box.append(h('div', { class: 'sub' }, 'Checks', h('span', { class: 'tag', style: 'margin-left:auto' }, kern)));
  box.append(h('div', { class: 'chips' }, h('button', { class: 'chip', id: 'run-checks', onclick: () => host.runCheck(true) }, c && c.busy ? 'checking…' : 'run checks')));
  if (!c || (!c.res && !c.error)) { box.append(h('div', { class: 'empty' }, c && c.busy ? 'Checking…' : 'No results yet')); return; }
  if (c.error) { box.append(h('div', { class: 'errbox' }, c.error)); return; }
  const res = c.res;
  box.append(h('div', { class: 'facts', id: 'card-verdict' }, h('div', {}, h('span', {}, 'verdict'), h('b', { class: res.passed ? 'okv' : 'warn' }, res.passed ? 'all checks pass' : `${res.failed.length} failing`))));
  for (const k of res.checks) {
    box.append(h('div', { class: 'row crow ' + (k.pass ? 'pass' : 'fail'), title: k.detail },
      h('span', { class: 'ico', style: `color:${k.pass ? '#8ff0c4' : 'var(--bad, #ff7b7b)'}` }, k.pass ? '✓' : '✕'),
      h('span', { class: 'nm' }, k.label || k.check), h('span', { class: 'tag' }, k.detail)));
  }
  const m = res.metrics || {};
  const rows = Object.entries(METRIC_LABEL).filter(([key]) => m[key] != null);
  if (m.envelope_mm) rows.push(['envelope_mm', ['envelope', 'mm']]);
  if (rows.length) {
    box.append(h('div', { class: 'sub' }, 'Metrics'));
    box.append(h('div', { class: 'facts', id: 'card-metrics' }, rows.map(([key, [lb, u]]) => h('div', {}, h('span', {}, lb), Array.isArray(m[key]) ? m[key].join(' × ') + ' ' + u : `${m[key]} ${u}`))));
  }
}
