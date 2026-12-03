// "Keep a region of the original case": the section of the Objects pane that adds, shows and edits keep_from features (src/keep-region.js).
// Mounted by one line in pcb-ui.js (renderKeepRegions). Select a solid of the old case in the assembly list, press "Keep a region...", set
// the box (numbers, or drag it with the move gizmo), see it in the viewport, press "Keep it". Everything goes through applyOps, so it is undoable.
import { applyOps, clone } from './model.js';
import { orientOf, orientBox } from './assembly.js';
import { resolveParts } from './keep-region.js';

const AXES = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'];
const r1 = (v) => Math.round(v * 10) / 10;
const boxOfFeature = (f) => { const b = [f.min[0], f.max[0], f.min[1], f.max[1], f.min[2], f.max[2]].map(Number); return b.every(Number.isFinite) ? b : null; };

const ovl = (a0, a1, b0, b1) => [Math.max(a0, b0), Math.min(a1, b1)];
const partBox = (asset, i) => { const o = orientBox(asset.parts[i].bbox, orientOf(asset)); return [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]]; };

/**
 * A sensible first box for a first-time user, in the enclosure frame (after the asset's orientation). `ctx` = { shell: {min,max}, wall } is the
 * new shell (its outer box and wall thickness) when there is one. A part under 30 mm in every direction is kept whole. A bigger one is cut to the
 * wall band of the new shell: where it meets the shell, as deep as the wall plus 1 mm of overlap. Without a shell it is the part's own box capped
 * at 30 mm per side around its centre.
 */
export function defaultKeepBox(asset, i, ctx) {
  const pb = partBox(asset, i), size = [pb[1] - pb[0], pb[3] - pb[2], pb[5] - pb[4]];
  if (Math.max(...size) < 30) return pb.map(r1);
  const sh = ctx && ctx.shell && ctx.shell.min && ctx.shell.max ? ctx.shell : null, wall = ctx && Number.isFinite(+ctx.wall) && +ctx.wall > 0 ? +ctx.wall : 2, band = wall + 1;
  const out = pb.slice();
  if (sh) {
    // clip to the new shell with 1 mm of overlap, then thin the axis along which the part meets a wall to the wall band
    let best = null;
    for (let k = 0; k < 3; k++) {
      const [lo, hi] = ovl(pb[2 * k], pb[2 * k + 1], sh.min[k] - 1, sh.max[k] + 1);
      if (lo < hi) { out[2 * k] = lo; out[2 * k + 1] = hi; } else { out[2 * k] = pb[2 * k]; out[2 * k + 1] = pb[2 * k + 1]; }
      // how far the part's outer end is from this shell face: the face it is closest to is where it is mounted
      for (const [side, face] of [[0, sh.min[k]], [1, sh.max[k]]]) { const d = Math.abs((side ? pb[2 * k + 1] : pb[2 * k]) - face); if (best === null || d < best.d) best = { k, side, face, d }; }
    }
    if (best) {
      const k = best.k;
      if (best.side === 0) { out[2 * k] = Math.min(Math.max(pb[2 * k], best.face - 1), out[2 * k + 1]); out[2 * k + 1] = Math.min(out[2 * k + 1], best.face + band); }
      else { out[2 * k + 1] = Math.max(Math.min(pb[2 * k + 1], best.face + 1), out[2 * k]); out[2 * k] = Math.max(out[2 * k], best.face - band); }
    }
  } else for (let k = 0; k < 3; k++) { const c = (pb[2 * k] + pb[2 * k + 1]) / 2, hh = Math.min(15, size[k] / 2); out[2 * k] = c - hh; out[2 * k + 1] = c + hh; }
  return out.map(r1);
}

/** The two one-tap presets: 'whole' keeps the part's whole box; 'end' keeps a quarter (at most 20 mm) of its longest direction at the end nearer a wall of the new shell. */
export function presetKeepBox(asset, i, kind, ctx) {
  const pb = partBox(asset, i);
  if (kind === 'whole') return pb.map(r1);
  const size = [pb[1] - pb[0], pb[3] - pb[2], pb[5] - pb[4]], k = size.indexOf(Math.max(...size)), len = Math.min(20, Math.max(size[k] / 4, Math.min(size[k], 5)));
  const sh = ctx && ctx.shell && ctx.shell.min && ctx.shell.max ? ctx.shell : null;
  const dMin = sh ? Math.abs(pb[2 * k] - sh.min[k]) : 1, dMax = sh ? Math.abs(pb[2 * k + 1] - sh.max[k]) : 0, out = pb.slice();
  if (dMin < dMax) out[2 * k + 1] = pb[2 * k] + len; else out[2 * k] = pb[2 * k + 1] - len;
  return out.map(r1);
}

/** The new shell, for the default box: its outer box and the wall thickness, read from the build and the enclosure feature. */
function shellContext(S) {
  const b = ((S.result && S.result.bodies) || []).find((x) => x.name === 'Shell' && !x.ghost && x.bbox), enc = (S.project.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
  return b ? { shell: { min: b.bbox.min, max: b.bbox.max }, wall: enc ? Number(enc.wall) : 2 } : null;
}

export function renderKeepRegions(box, host) {
  const { h, S, commit, blip, say, view, tip } = host;
  const P = S.project;
  const aid = S.asmSel && P.assets[S.asmSel.id]?.kind === 'assembly' ? S.asmSel.id : Object.keys(P.assets || {}).filter((k) => P.assets[k]?.kind === 'assembly').pop();
  const a = aid && P.assets[aid];
  const keeps = (P.features || []).filter((f) => f.type === 'keep_from');
  const draft = S.keepDraft && P.assets[S.keepDraft.asset] ? S.keepDraft : null;
  if (S.keepDraft && !draft) S.keepDraft = null;
  const show = () => { if (view && view.setKeepBoxes) view.setKeepBoxes([...keeps.filter((f) => !f.suppressed).map((f) => ({ box: boxOfFeature(f), kind: 'kept' })), ...(draft ? [{ box: draft.box, kind: 'draft' }] : [])].filter((x) => x.box)); };
  show();
  if (!a && !keeps.length) return;
  const [ib, it] = tip ? tip('Keep a region of the old case in the new shell: a mounting clamp, bosses or a rail interface. Pick the solid in the list above, press Keep a region, set the box (enclosure frame: x length, y up, z width) and press Keep it. Only the old case inside the box is kept; the parts still get their room. The result is locked so the AI cannot change it; unlock it to edit.') : [null, null];
  box.append(h('div', { class: 'sub keephd' }, 'Keep a region of the original case')); if (it) box.append(it);
  let tipRow = false; const withTip = (row) => { if (ib && !tipRow) { row.append(ib); tipRow = true; } return row; };

  const boxFields = (b, onChange, disabled) => h('div', { class: 'chips keepbox' }, AXES.map((nm, k) => h('label', { class: 'tag', style: 'display:inline-flex;gap:3px;align-items:center' }, nm,
    h('input', { type: 'number', step: '0.5', value: String(r1(b[k])), disabled: !!disabled, 'aria-label': `Keep box ${nm} (mm)`, 'data-keep': nm, style: 'width:62px', onchange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) { b[k] = v; onChange(b); } } }))));

  for (const f of keeps) {
    const b = boxOfFeature(f); if (!b) continue;
    const upd = (nb) => { const np = clone(S.project), g = np.features.find((x) => x.id === f.id); g.min = [nb[0], nb[2], nb[4]].map(String); g.max = [nb[1], nb[3], nb[5]].map(String); commit(np); blip(500); };
    box.append(h('div', { class: 'row keeprow' + (f.locked ? ' locked' : ''), 'data-keep-feature': f.id }, h('span', { class: 'ico' }, '▣'), h('span', { class: 'nm', title: `${f.name}\n${f.part}` }, f.name), h('span', { class: 'tag ref' }, 'kept from ' + f.part),
      h('button', { class: 'g' + (f.locked ? ' on lk' : ''), type: 'button', title: f.locked ? 'Unlock (the box can then be edited)' : 'Lock', onclick: () => { const np = clone(S.project); np.features.find((x) => x.id === f.id).locked = !f.locked; commit(np); blip(400); } }, f.locked ? '⊠' : '□'),
      h('button', { class: 'g', type: 'button', title: 'Remove', disabled: !!f.locked, onclick: () => { const np = clone(S.project); np.features.splice(np.features.findIndex((x) => x.id === f.id), 1); commit(np); blip(200, 0.08); } }, '×')));
    box.append(boxFields([...b], upd, f.locked));
  }
  if (!a) return;

  if (!draft) {
    const caseIdx = a.parts.map((p, i) => (p.tag === 'case' ? i : -1)).filter((i) => i >= 0);
    const pick = () => (S.asmSel && S.asmSel.id === aid ? S.asmSel.i : caseIdx[0]); // read when pressed: a click on a row does not redraw this section
    box.append(withTip(h('div', { class: 'chips asmctl' }, h('button', { class: 'chip', type: 'button', 'data-act': 'keep-region', disabled: !a.parts.length,
      title: 'Keep a region of the solid selected in the list above (or of the part tagged original case)',
      onclick: () => { const i = pick(); if (i == null) { say('Select the solid of the old case in the list above first.'); return; } S.keepDraft = { asset: aid, part: i, box: defaultKeepBox(a, i, shellContext(S)), gizmo: false }; blip(700); host.renderPanes(); } }, 'Keep a region…'))));
    return;
  }

  // the draft: which solid, the box, optional gizmo, keep / cancel
  const a2 = P.assets[draft.asset];
  const sync = () => { show(); if (draft.gizmo && view && view.attachGizmo) attach(); };
  const attach = () => {
    const c = [(draft.box[0] + draft.box[1]) / 2, (draft.box[2] + draft.box[3]) / 2, (draft.box[4] + draft.box[5]) / 2], half = [(draft.box[1] - draft.box[0]) / 2, (draft.box[3] - draft.box[2]) / 2, (draft.box[5] - draft.box[4]) / 2];
    view.attachGizmo(c, [0, 0, 0], 'translate', { t: 0.5, r: 5 }, { change: (p) => { draft.box = [p.pos[0] - half[0], p.pos[0] + half[0], p.pos[1] - half[1], p.pos[1] + half[1], p.pos[2] - half[2], p.pos[2] + half[2]].map(r1); show(); },
      end: () => { host.renderPanes(); } });
  };
  const partSel = h('select', { 'aria-label': 'Solid of the original case to keep a region of', 'data-keep-part': '', onchange: (e) => { draft.part = +e.target.value; draft.box = defaultKeepBox(a2, draft.part, shellContext(S)); host.renderPanes(); } },
    a2.parts.map((p, i) => h('option', { value: i, selected: draft.part === i }, `${p.name}${p.tag === 'case' ? ' (original case)' : ''}`)));
  box.append(withTip(h('div', { class: 'chips asmctl' }, h('span', { class: 'tag' }, 'solid'), partSel)));
  const ctx = shellContext(S), pbx = partBox(a2, draft.part), SIDE = ['left', 'right', 'bottom', 'top', 'back', 'front'];
  const setBox = (nb) => { draft.box = nb; host.renderPanes(); show(); };
  const [pi, pt] = tip ? tip('The box is the part of the old case that is kept. Drag a slider to move one side of the box; the cyan box in the 3D view follows. The numbers below are the precise way. The first box is the part where it meets the new wall, plus 1 mm of overlap.') : [null, null];
  box.append(h('div', { class: 'chips keeppresets' },
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-whole', onclick: () => setBox(presetKeepBox(a2, draft.part, 'whole', ctx)) }, 'Keep the whole part'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-end', onclick: () => setBox(presetKeepBox(a2, draft.part, 'end', ctx)) }, 'Keep just the clamp end'), pi), ...(pt ? [pt] : []));
  const sliders = h('div', { class: 'keepsliders' }, AXES.map((nm, k) => {
    const ax = k >> 1, lo = Math.floor(pbx[2 * ax] - 10), hi = Math.ceil(pbx[2 * ax + 1] + 10), readout = h('span', { class: 'tag' }, String(r1(draft.box[k])));
    const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: '0.5', value: String(r1(draft.box[k])), 'data-keep-slider': nm, 'aria-label': `Move the ${SIDE[k]} side of the kept box (${nm})`,
      oninput: (e) => { let v = Number(e.target.value); const other = draft.box[k ^ 1]; if (k % 2 === 0) v = Math.min(v, other); else v = Math.max(v, other); draft.box[k] = v; readout.textContent = String(r1(v)); const num = box.querySelector(`[data-keep=${nm}]`); if (num) num.value = String(r1(v)); show(); } });
    return h('label', { class: 'keepsl' }, h('span', { class: 'lb' }, `${SIDE[k]} (${nm})`), inp, readout);
  }));
  box.append(sliders);
  box.append(boxFields(draft.box, () => { show(); }));
  const keepIt = () => {
    try {
      if (view && view.detachGizmo) view.detachGizmo();
      const op = { op: 'keep_from', asset: draft.asset, part: a2.parts[draft.part].name, box: draft.box };
      resolveParts(a2, op.part);
      const np = applyOps(S.project, [op], { actor: 'user' }).project;
      S.keepDraft = null; commit(np); blip(900); say(`Kept the region of ${op.part}. It is locked; unlock it in the list to move the box.`);
    } catch (e) { say(String(e.message || e)); blip(180, 0.08); }
  };
  box.append(h('div', { class: 'chips' },
    h('button', { class: 'chip tg' + (draft.gizmo ? ' on' : ''), type: 'button', 'aria-pressed': String(!!draft.gizmo), 'data-act': 'keep-gizmo', title: 'Drag the box in the view with the move gizmo',
      onclick: () => { draft.gizmo = !draft.gizmo; if (draft.gizmo && view && view.attachGizmo) attach(); else if (view && view.detachGizmo) view.detachGizmo(); blip(620); host.renderPanes(); } }, 'move in view'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-apply', onclick: keepIt }, 'Keep it'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-cancel', onclick: () => { if (view && view.detachGizmo) view.detachGizmo(); S.keepDraft = null; blip(300); host.renderPanes(); } }, 'cancel')));
  if (draft.gizmo && view && view.attachGizmo) sync();
}
