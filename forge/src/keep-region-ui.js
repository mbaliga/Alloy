// "Keep a region of the original case": the section of the Objects pane that adds, shows and edits keep_from features (src/keep-region.js).
// Mounted by one line in pcb-ui.js (renderKeepRegions). Select a solid of the old case in the assembly list, press "Keep a region...", set
// the box (numbers, or drag it with the move gizmo), see it in the viewport, press "Keep it". Everything goes through applyOps, so it is undoable.
import { applyOps, clone } from './model.js';
import { orientOf, orientBox } from './assembly.js';
import { resolveParts } from './keep-region.js';

const AXES = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'];
const r1 = (v) => Math.round(v * 10) / 10;
const boxOfFeature = (f) => { const b = [f.min[0], f.max[0], f.min[1], f.max[1], f.min[2], f.max[2]].map(Number); return b.every(Number.isFinite) ? b : null; };

/** A sensible first box: a 20 x 6 x 20 mm slab on top of the solid (enclosure frame, after the asset's orientation). */
export function defaultKeepBox(asset, i) {
  const o = orientBox(asset.parts[i].bbox, orientOf(asset)), cx = (o.min[0] + o.max[0]) / 2, cz = (o.min[2] + o.max[2]) / 2;
  const hx = Math.min(10, (o.max[0] - o.min[0]) / 2), hz = Math.min(10, (o.max[2] - o.min[2]) / 2);
  return [cx - hx, cx + hx, o.max[1] - 6, o.max[1], cz - hz, cz + hz].map(r1);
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
      onclick: () => { const i = pick(); if (i == null) { say('Select the solid of the old case in the list above first.'); return; } S.keepDraft = { asset: aid, part: i, box: defaultKeepBox(a, i), gizmo: false }; blip(700); host.renderPanes(); } }, 'Keep a region…'))));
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
  const partSel = h('select', { 'aria-label': 'Solid of the original case to keep a region of', 'data-keep-part': '', onchange: (e) => { draft.part = +e.target.value; draft.box = defaultKeepBox(a2, draft.part); host.renderPanes(); } },
    a2.parts.map((p, i) => h('option', { value: i, selected: draft.part === i }, `${p.name}${p.tag === 'case' ? ' (original case)' : ''}`)));
  box.append(withTip(h('div', { class: 'chips asmctl' }, h('span', { class: 'tag' }, 'solid'), partSel)));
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
