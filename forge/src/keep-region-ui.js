// "Keep a region of the original case": the section of the Objects pane that adds, shows and edits keep_from features (src/keep-region.js).
// Mounted by one line in pcb-ui.js (renderKeepRegions). Select a solid of the old case in the assembly list, press "Keep a region...", set
// the box (numbers, or drag it with the move gizmo), see it in the viewport, press "Keep it". Everything goes through applyOps, so it is undoable.
import { unitWord, showMm, readMm } from './fields.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { applyOps, clone } from '../../packages/core/src/model.js';
import { orientOf, orientBox, apply3, previewCache } from '../../packages/core/src/assembly.js';
import { resolveParts } from '../../packages/core/src/keep-region.js';

const AXES = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'];
const r1 = (v) => Math.round(v * 10) / 10, r3 = (v) => Math.round(v * 1000) / 1000;
// The draft's controls are kept across redraws of the Layers pane: a build that lands while a person drags a slider (or a test measures a button) redraws the
// pane, and rebuilding the controls then would detach the very slider or button in use. The same draft (same version: bumped by every change that is not made
// live by the controls themselves) re-attaches the same elements; anything else builds them again.
const draftDom = new WeakMap();
const boxOfFeature = (f) => { const b = [f.min[0], f.max[0], f.min[1], f.max[1], f.min[2], f.max[2]].map(Number); return b.every(Number.isFinite) ? b : null; };

const ovl = (a0, a1, b0, b1) => [Math.max(a0, b0), Math.min(a1, b1)];
const partBox = (asset, i) => { const o = orientBox(asset.parts[i].bbox, orientOf(asset)); return [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]]; };

/**
 * A sensible first box for a first-time user, in the case axes (after the asset's orientation). `ctx` = { shell: {min,max}, wall } is the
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

/**
 * Which end of the part's longest direction holds the clamp-like feature, from the preview mesh: the surface that stands off the part's main
 * level along its thinnest direction (hooks, lips, posts) is summed by area on each half of the longest direction. The end with clearly more
 * of it (over 10 % of the total) is the clamp end: { k, side } (side 0 = low end, 1 = high end). Null when there is no mesh or no clear end
 * (a feature in the middle, or the same on both ends), and the caller falls back to the end nearer the new shell.
 */
export function clampEnd(asset, i, preview) {
  const pt = preview && preview.parts && preview.parts[i];
  if (!pt || !pt.tn) return null;
  const m = orientOf(asset), pb = partBox(asset, i), size = [pb[1] - pb[0], pb[3] - pb[2], pb[5] - pb[4]];
  const k = size.indexOf(Math.max(...size)), th = size.indexOf(Math.min(...size));
  if (k === th) return null;
  const tris = [], v = (n) => apply3(m, [preview.pos[3 * n], preview.pos[3 * n + 1], preview.pos[3 * n + 2]]);
  for (let t = pt.t0; t < pt.t0 + pt.tn; t++) {
    const a = v(preview.idx[3 * t]), b = v(preview.idx[3 * t + 1]), c = v(preview.idx[3 * t + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    if (area > 0) tris.push({ area, th: (a[th] + b[th] + c[th]) / 3, k: (a[k] + b[k] + c[k]) / 3 });
  }
  if (!tris.length) return null;
  const total = tris.reduce((s, x) => s + x.area, 0), byTh = tris.slice().sort((x, y) => x.th - y.th);
  let acc = 0, med = byTh[0].th; for (const x of byTh) { acc += x.area; if (acc >= total / 2) { med = x.th; break; } }
  const mid = (pb[2 * k] + pb[2 * k + 1]) / 2, off = 0.3 * size[th], sum = [0, 0];
  for (const x of tris) if (Math.abs(x.th - med) > off) sum[x.k < mid ? 0 : 1] += x.area;
  const tot = sum[0] + sum[1];
  if (!(tot > 0) || Math.abs(sum[0] - sum[1]) < 0.1 * tot) return null;
  return { k, side: sum[1] > sum[0] ? 1 : 0 };
}

/**
 * The clamp-like feature itself, in the case axes: the surface that stands off the part's main slab along its thinnest direction (a hook, lip or
 * post), wherever it sits (an end, the middle, an edge). The slab is bounded by the lowest and highest levels carrying a real share of the part's
 * flat faces facing along that direction; what lies beyond one of them, on the side with more area (over 1 % of the part's surface), is the
 * stand-off. Returns { box: [x0,x1,y0,y1,z0,z1] (its extent, no margin), th, dir (+1 above the slab, -1 below), base (the slab level it stands on) }
 * or null (no mesh, no stand-off, or one spread over most of the part, which is not a clamp but the shape of the part).
 */
export function clampFeature(asset, i, preview) {
  const pt = preview && preview.parts && preview.parts[i];
  if (!pt || !pt.tn) return null;
  const m = orientOf(asset), pb = partBox(asset, i), size = [pb[1] - pb[0], pb[3] - pb[2], pb[5] - pb[4]];
  const k = size.indexOf(Math.max(...size)), th = size.indexOf(Math.min(...size));
  if (k === th) return null;
  const v = (n) => apply3(m, [preview.pos[3 * n], preview.pos[3 * n + 1], preview.pos[3 * n + 2]]);
  const tris = [], flat = new Map();
  for (let t = pt.t0; t < pt.t0 + pt.tn; t++) {
    const P3 = [v(preview.idx[3 * t]), v(preview.idx[3 * t + 1]), v(preview.idx[3 * t + 2])], [a, b, c] = P3;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], nv = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const area = Math.hypot(...nv) / 2; if (!(area > 0)) continue;
    const lvl = (a[th] + b[th] + c[th]) / 3; tris.push({ area, lvl, P3 });
    if (Math.abs(nv[th]) / (2 * area) > 0.98 && Math.abs(a[th] - b[th]) < 1e-6 && Math.abs(a[th] - c[th]) < 1e-6) { const key = Math.round(lvl * 20) / 20; flat.set(key, (flat.get(key) || 0) + area); }
  }
  if (!flat.size) return null;
  const total = tris.reduce((s, x) => s + x.area, 0), big = Math.max(...flat.values()), main = [...flat].filter(([, ar]) => ar >= 0.1 * big).map(([l]) => l);
  const lo = Math.min(...main), hi = Math.max(...main), eps = 0.25;
  const above = tris.filter((x) => x.lvl > hi + eps), below = tris.filter((x) => x.lvl < lo - eps), sum = (xs) => xs.reduce((s, x) => s + x.area, 0);
  const dir = sum(above) >= sum(below) ? 1 : -1, sel = dir > 0 ? above : below;
  if (!(sum(sel) > 0.01 * total)) return null;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const x of sel) for (const p of x.P3) for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], p[q]); mx[q] = Math.max(mx[q], p[q]); }
  const ext = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
  if (ext[k] > 0.6 * size[k]) return null; // spread along most of the part: the part's shape, not a clamp
  return { box: [mn[0], mx[0], mn[1], mx[1], mn[2], mx[2]], th, dir, base: dir > 0 ? hi : lo };
}

/**
 * The box around that stand-off for the "Keep just the clamp end" chip: its extent plus 1 mm sideways and 0.5 mm beyond its tip, grown back
 * through the slab by the wall plus 1 mm so it overlaps the new wall and fuses to it (never past the part's own box).
 */
export function clampBox(asset, i, preview, wall) {
  const f = clampFeature(asset, i, preview); if (!f) return null;
  const pb = partBox(asset, i), band = (Number.isFinite(+wall) && +wall > 0 ? +wall : 2) + 1, out = f.box.slice();
  for (let q = 0; q < 3; q++) { const d = q === f.th ? 0.5 : 1; out[2 * q] -= d; out[2 * q + 1] += d; }
  const t = f.th; if (f.dir > 0) out[2 * t] = f.base - band; else out[2 * t + 1] = f.base + band;
  for (let q = 0; q < 3; q++) { out[2 * q] = Math.max(out[2 * q], pb[2 * q]); out[2 * q + 1] = Math.min(out[2 * q + 1], pb[2 * q + 1]); }
  return out.map(r1);
}

/** The two one-tap presets: 'whole' keeps the part's whole box; 'end' keeps a box around the clamp-like stand-off wherever it sits (clampBox), else a quarter (at most 20 mm) of its longest direction at the clamp end (see clampEnd; without a mesh, the end nearer a wall of the new shell). */
export function presetKeepBox(asset, i, kind, ctx, preview) {
  const pb = partBox(asset, i);
  if (kind === 'whole') return pb.map(r1);
  const cb = clampBox(asset, i, preview, ctx && ctx.wall); if (cb) return cb;
  const size = [pb[1] - pb[0], pb[3] - pb[2], pb[5] - pb[4]], k = size.indexOf(Math.max(...size)), len = Math.min(20, Math.max(size[k] / 4, Math.min(size[k], 5)));
  const sh = ctx && ctx.shell && ctx.shell.min && ctx.shell.max ? ctx.shell : null, ce = clampEnd(asset, i, preview);
  const dMin = sh ? Math.abs(pb[2 * k] - sh.min[k]) : 1, dMax = sh ? Math.abs(pb[2 * k + 1] - sh.max[k]) : 0, out = pb.slice();
  const low = ce ? ce.side === 0 : dMin < dMax;
  if (low) out[2 * k + 1] = pb[2 * k] + len; else out[2 * k] = pb[2 * k + 1] - len;
  return out.map(r1);
}

/** The new shell, for the default box: its outer box and the wall thickness, read from the build and the enclosure feature. */
function shellContext(S) {
  const enc = (S.project.features || []).find((f) => f.type === 'enclosure' && !f.suppressed), b = ((S.result && S.result.bodies) || []).find((x) => x.name === ((enc && enc.body) || 'Shell') && !x.ghost && x.bbox);
  return b ? { shell: { min: b.bbox.min, max: b.bbox.max }, wall: enc ? fieldValue(S.project, enc.wall, 1.6) : 2 } : null;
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
  const [ib, it] = tip ? tip('Keep part of the old case, such as a clamp or rail. Pick a solid, set the box, press Keep it; the result stays locked.') : [null, null];
  box.append(h('div', { class: 'sub keephd' }, 'Keep a region of the original case')); if (it) box.append(it);
  let tipRow = false; const withTip = (row) => { if (ib && !tipRow) { row.append(ib); tipRow = true; } return row; };

  const boxFields = (b, onChange, disabled) => h('div', { class: 'chips keepbox' }, AXES.map((nm, k) => h('label', { class: 'tag', style: 'display:inline-flex;gap:3px;align-items:center' }, nm,
    h('input', { type: 'number', step: 'any', value: String(showMm(r1(b[k]))), disabled: !!disabled, 'aria-label': `Keep box ${nm} (${unitWord('mm')})`, 'data-keep': nm, style: 'width:62px', onchange: (e) => { const v = readMm(e.target.value); if (Number.isFinite(v)) { b[k] = r3(v); onChange(b); } } }))));

  for (const f of keeps) {
    const b = boxOfFeature(f); if (!b) continue;
    const upd = (nb) => { const np = clone(S.project), g = np.features.find((x) => x.id === f.id); g.min = [nb[0], nb[2], nb[4]].map(String); g.max = [nb[1], nb[3], nb[5]].map(String); commit(np); blip(500); };
    box.append(h('div', { class: 'row keeprow' + (f.locked ? ' locked' : ''), 'data-keep-feature': f.id }, h('span', { class: 'ico' }, '▣'), h('span', { class: 'nm', title: `${f.name}\n${f.part}` }, f.name), h('span', { class: 'tag ref' }, 'kept from ' + f.part),
      h('button', { class: 'g' + (f.locked ? ' on lk' : ''), type: 'button', title: f.locked ? 'Unlock to edit' : 'Lock', onclick: () => { const np = clone(S.project); np.features.find((x) => x.id === f.id).locked = !f.locked; commit(np); blip(400); } }, f.locked ? '⊠' : '□'),
      h('button', { class: 'g', type: 'button', title: 'Remove', disabled: !!f.locked, onclick: () => { const np = clone(S.project); np.features.splice(np.features.findIndex((x) => x.id === f.id), 1); commit(np); blip(200, 0.08); } }, '×')));
    box.append(boxFields([...b], upd, f.locked));
  }
  if (!a) return;

  if (!draft) {
    const caseIdx = a.parts.map((p, i) => (p.tag === 'case' ? i : -1)).filter((i) => i >= 0);
    const pick = () => (S.asmSel && S.asmSel.id === aid ? S.asmSel.i : caseIdx[0]); // read when pressed: a click on a row does not redraw this section
    box.append(withTip(h('div', { class: 'chips asmctl' }, h('button', { class: 'chip', type: 'button', 'data-act': 'keep-region', disabled: !a.parts.length,
      title: 'Keep part of the selected solid',
      onclick: () => { const i = pick(); if (i == null) { say('Select the solid of the old case in the list above first.'); return; } S.keepDraft = { asset: aid, part: i, box: defaultKeepBox(a, i, shellContext(S)), gizmo: false }; blip(700); host.renderPanes(); } }, 'Keep a region…'))));
    return;
  }

  // the draft: which solid, the box, optional gizmo, keep / cancel
  const a2 = P.assets[draft.asset];
  const sig = [draft.v || 0, aid, a2.parts.length, keeps.map((f) => f.id + (f.locked ? 'L' : '') + (f.suppressed ? 'S' : '')).join(',')].join('|'), kept = draftDom.get(draft);
  if (kept && kept.sig === sig && kept.asset === a2) { // the same draft: the same elements (their handlers read S at the time of the press)
    if (it && kept.it) it.replaceWith(kept.it);
    box.append(...kept.nodes); if (draft.gizmo && view && view.attachGizmo) kept.sync();
    return;
  }
  const draftFrom = box.lastChild; // everything appended after this is the draft's controls: gone the moment it is kept
  const bump = () => { draft.v = (draft.v || 0) + 1; };
  const sync = () => { show(); if (draft.gizmo && view && view.attachGizmo) attach(); };
  const attach = () => {
    const c = [(draft.box[0] + draft.box[1]) / 2, (draft.box[2] + draft.box[3]) / 2, (draft.box[4] + draft.box[5]) / 2], half = [(draft.box[1] - draft.box[0]) / 2, (draft.box[3] - draft.box[2]) / 2, (draft.box[5] - draft.box[4]) / 2];
    view.attachGizmo(c, [0, 0, 0], 'translate', { t: 0.5, r: 5 }, { change: (p) => { draft.box = [p.pos[0] - half[0], p.pos[0] + half[0], p.pos[1] - half[1], p.pos[1] + half[1], p.pos[2] - half[2], p.pos[2] + half[2]].map(r1); show(); },
      end: () => { host.renderPanes(); } });
  };
  const partSel = h('select', { 'aria-label': 'Solid to keep from', 'data-keep-part': '', onchange: (e) => { draft.part = +e.target.value; draft.box = defaultKeepBox(a2, draft.part, shellContext(S)); bump(); host.renderPanes(); } },
    a2.parts.map((p, i) => h('option', { value: i, selected: draft.part === i }, `${p.name}${p.tag === 'case' ? ' (original case)' : ''}`)));
  box.append(withTip(h('div', { class: 'chips asmctl' }, h('span', { class: 'tag' }, 'solid'), partSel)));
  const pbx = partBox(a2, draft.part), SIDE = ['left', 'right', 'bottom', 'top', 'back', 'front'];
  const preset = (kind) => presetKeepBox(a2, draft.part, kind, shellContext(S), previewCache.get(draft.asset, a2)); // read when pressed: the shell may have been rebuilt since
  const setBox = (nb) => { draft.box = nb; bump(); host.renderPanes(); show(); };
  const [pi, pt] = tip ? tip('The box is the part of the old case that is kept. Drag a slider to move a side; the cyan box follows.') : [null, null];
  box.append(h('div', { class: 'chips keeppresets' },
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-whole', onclick: () => setBox(preset('whole')) }, 'Keep the whole part'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-end', onclick: () => setBox(preset('end')) }, 'Keep just the clamp end'), pi), ...(pt ? [pt] : []));
  // each side: a slider and its number box (type it for an exact value). The row is a div, not a label, so a tap on the number box never moves the slider (r17).
  const sliders = h('div', { class: 'keepsliders' }, AXES.map((nm, k) => {
    const ax = k >> 1, lo = Math.floor(pbx[2 * ax] - 10), hi = Math.ceil(pbx[2 * ax + 1] + 10);
    const clampSide = (v) => { const other = draft.box[k ^ 1]; return k % 2 === 0 ? Math.min(v, other) : Math.max(v, other); };
    const num = h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: String(showMm(r1(draft.box[k]))), 'aria-label': `Keep box ${nm} (${unitWord('mm')})`, 'data-keep': nm,
      onchange: (e) => { const v = r3(readMm(e.target.value)); if (!Number.isFinite(v)) { e.target.value = String(showMm(r1(draft.box[k]))); return; } draft.box[k] = v; e.target.value = String(showMm(v)); inp.value = String(r1(v)); show(); } });
    const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: '0.1', value: String(r1(draft.box[k])), 'data-keep-slider': nm, 'aria-label': `Move ${SIDE[k]} side (${nm})`,
      oninput: (e) => { const v = clampSide(Number(e.target.value)); draft.box[k] = v; num.value = String(showMm(r1(v))); show(); } });
    return h('div', { class: 'keepsl' }, h('span', { class: 'lb' }, `${SIDE[k]} (${nm})`), inp, num);
  }));
  box.append(sliders);
  const keepIt = () => {
    try {
      if (view && view.detachGizmo) view.detachGizmo();
      const op = { op: 'keep_from', asset: draft.asset, part: a2.parts[draft.part].name, box: draft.box };
      resolveParts(a2, op.part);
      const np = applyOps(S.project, [op], { actor: 'user' }).project;
      S.keepDraft = null; draftDom.delete(draft); for (const n of nodes) n.remove(); commit(np); blip(900); say(`Kept the region of ${op.part}. It is locked; unlock it in the list to move the box.`);
    } catch (e) { say(String(e.message || e)); blip(180, 0.08); }
  };
  box.append(h('div', { class: 'chips' },
    h('button', { class: 'chip tg' + (draft.gizmo ? ' on' : ''), type: 'button', 'aria-pressed': String(!!draft.gizmo), 'data-act': 'keep-gizmo', title: 'Drag the box in the view',
      onclick: () => { draft.gizmo = !draft.gizmo; bump(); if (draft.gizmo && view && view.attachGizmo) attach(); else if (view && view.detachGizmo) view.detachGizmo(); blip(620); host.renderPanes(); } }, 'move in view'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-apply', onclick: keepIt }, 'Keep it'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'keep-cancel', onclick: () => { if (view && view.detachGizmo) view.detachGizmo(); S.keepDraft = null; blip(300); host.renderPanes(); } }, 'cancel')));
  const nodes = []; for (let n = draftFrom ? draftFrom.nextSibling : box.firstChild; n; n = n.nextSibling) nodes.push(n);
  draftDom.set(draft, { sig, asset: a2, nodes, it, sync });
  if (draft.gizmo && view && view.attachGizmo) sync();
}
