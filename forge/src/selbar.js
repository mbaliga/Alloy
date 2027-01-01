// Universal selection actions: the same list drives the selection bar, the right-click / long-press
// menu and the keyboard, in every mode (Select, Pick, Measure). Every action is an undoable commit.
import { clone, defaultFeature, featureLocked, bodyLocked } from '../../packages/core/src/model.js';
import { shapersOf, lockBroken, putStep } from '../../packages/core/src/recipe.js';
import { bodyFieldOf, madeBy, renameBodyIn } from '../../packages/core/src/bodies.js';
import { keyLabel } from './shortcuts.js';
import { paramNameTrouble } from '../../packages/core/src/expr.js';

const OFFSET = 5; // mm: duplicates and pastes land beside the original, not inside it

// Shift a feature's position expression by dx along x, keeping the expression readable.
function nudge(f, dx, writeDelta, ev) {
  if (!Array.isArray(f.pos)) return;
  try { const x = ev(f.pos[0]); f.pos = [writeDelta(f.pos[0], x, x + dx), f.pos[1], f.pos[2]]; } catch (_) {}
}

export function uniqueBody(project, result, base) {
  const taken = new Set([...(result?.bodies || []), ...(result?.refs || [])].map((b) => b.name));
  (project.features || []).forEach((f) => { taken.add(f.body); if (f.other) taken.add(f.other); });
  const stem = String(base).replace(/\s*\d+$/, '') || 'Body';
  for (let i = 2; ; i++) if (!taken.has(stem + i)) return stem + i;
}

/** The body an imported file makes: its name in its own letters, up to 60 characters, and never the name of a body that is there already (two bodies of one name are joined into one). */
export function importedBody(project, result, name) {
  const taken = new Set([...[...(result?.bodies || []), ...(result?.refs || [])].map((b) => b.name), ...Object.keys(project.bodies || {})]);
  for (const f of project.features || []) for (const k of ['body', 'capBody', 'other', 'into']) if (f[k]) taken.add(f[k]);
  const base = [...String(name || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '')].slice(0, 56).join('') || 'Import';
  let to = base; for (let i = 2; taken.has(to); i++) to = `${base}_${i}`; return to;
}

/** Why a change may not be made: it would change something the user locked. '' when it may. */
export function lockRefusal(before, after) { const lost = lockBroken(before, after); return lost ? `${lost[0].toUpperCase() + lost.slice(1)} is locked, and this would change it. Unlock it first.` : ''; }
/** The body shown alone, or null: a name nothing in the model has any more hides nothing. */
export const soloOf = (S) => (S.solo && [...((S.result && S.result.bodies) || []), ...((S.result && S.result.refs) || [])].some((b) => b.name === S.solo) ? S.solo : null);
/** Why a new parameter cannot be called this, or ''. */
export function badParamName(P, name) { const no = paramNameTrouble(name) || (P.params.some((p) => p.name === name) ? `there is a parameter "${name}" already` : ''); return no && no[0].toUpperCase() + no.slice(1) + '.'; }

/** The step another body comes from when it has none of its own: a split's other half, the cap of a case, a mirrored copy, a combined result. */
export const madeByStep = (project, name) => project.features.find((f) => !f.suppressed && madeBy(f).includes(name));
// Features built into a body.
export const bodyFeatures = (project, name) => project.features.filter((f) => f.body === name);
/** The steps a copy of a body replays: its own, the all-bodies ones that reach it, and those of the bodies it is combined or mirrored from. Drawings are shared, not copied. */
export function bodyHistory(project, name) {
  const all = shapersOf(project, name, { sketches: false }).map((i) => project.features[i]);
  const used = new Set([name]); // the bodies that end up in it; a step that only makes some other body out of one of them is not part of it
  for (let i = all.length; i--;) { const f = all[i]; if (madeBy(f).some((b) => used.has(b)) || f.type === 'combine' && used.has(bodyFieldOf(f, 'body'))) { used.add(bodyFieldOf(f, 'body')); if (f.tool) used.add(f.tool); } }
  return all.filter((f) => f.body === '*' || used.has(bodyFieldOf(f, 'body')));
}

// Where a copy goes: beside the original (+x, -x, +y, -y, in that order), the first spot that stays on the
// print plate and clear of every other body; +x if nothing fits.
export function placeBeside(bbox, others = [], pv = null) {
  const w = bbox.max.map((v, i) => v - bbox.min[i]);
  const cands = [[w[0] + OFFSET, 0], [-(w[0] + OFFSET), 0], [0, w[1] + OFFSET], [0, -(w[1] + OFFSET)]];
  const onPlate = (mn, mx) => !pv || (mn[0] >= -pv[0] / 2 && mx[0] <= pv[0] / 2 && mn[1] >= -pv[1] / 2 && mx[1] <= pv[1] / 2);
  const clear = (mn, mx) => others.every((o) => mx[0] <= o.min[0] || mn[0] >= o.max[0] || mx[1] <= o.min[1] || mn[1] >= o.max[1] || mx[2] <= o.min[2] || mn[2] >= o.max[2]);
  for (const [dx, dy] of cands) {
    const mn = [bbox.min[0] + dx, bbox.min[1] + dy, bbox.min[2]], mx = [bbox.max[0] + dx, bbox.max[1] + dy, bbox.max[2]];
    if (onPlate(mn, mx) && clear(mn, mx)) return [dx, dy, 0];
  }
  return [w[0] + OFFSET, 0, 0];
}

// Copy a body as `to`, moved by `shift` (a number = along x, or [dx, dy, dz]): its history again, with names of their own for the bodies it is made from.
export function copyBodyInto(np, name, to, shift, writeDelta, ev) {
  const d = Array.isArray(shift) ? shift : [shift + OFFSET, 0, 0], src = bodyHistory(np, name); if (!src.length) return null;
  const own = (f) => f.body === '*' ? [] : [bodyFieldOf(f, 'body'), ...madeBy(f)].filter(Boolean), alive = new Set(), fs = [];
  for (const f of src) { // an all-bodies step reaches the bodies that are there when it runs: the copy gets it once for each
    for (const b of f.body === '*' ? alive : [null]) { const g = clone(f); g.id = defaultFeature('box').id; g.locked = false; if (b) { g.body = b; g.name = `${f.name} (${to})`; } else if (!g.body) g.body = bodyFieldOf(f, 'body'); fs.push(g); }
    for (const b of own(f)) alive.add(b); if (f.type === 'combine' && f.keepTool !== 'yes') { alive.delete(f.tool); if (f.result && f.result !== f.body) alive.delete(f.body); alive.add(f.result || f.body); }
  }
  const tmp = { features: fs, bodies: {} }, now = new Map(), taken = new Set([...np.features.flatMap(own), ...Object.keys(np.bodies || {}), ...fs.flatMap(own), to]);
  for (const b of new Set(fs.flatMap(own))) {
    let n = b === name ? to : `${b}_${to}`; if (b !== name) for (let i = 2; taken.has(n); i++) n = `${b}_${to}_${i}`;
    taken.add(n); now.set(b, n); renameBodyIn(tmp, b, n);
  }
  for (const b of [...[...alive].filter((x) => x !== name).map((x) => now.get(x)), to]) fs.push(defaultFeature('transform', { name: 'Move ' + b, body: b, mode: 'move', offset: d.map((v) => String(+(+v).toFixed(2))) })); // a half or a cap that comes with it moves along
  np.features.push(...fs);
  const m = np.bodies?.[name]; if (m) { np.bodies[to] = { ...m, locked: false, hidden: false }; }
  return fs;
}

/**
 * ctx: { S, commit, refreshSel, setGizmo, view, say, blip, writeDelta, ev, doExport, meta }
 * Returns [{ id, label, key, title, run, disabled, on }] for the current selection. Empty when nothing is
 * selected and the clipboard is empty.
 */
export function selectionActions(ctx) {
  const { S } = ctx;
  const P = S.project;
  const f = S.sel ? P.features.find((x) => x.id === S.sel) : null;
  const bodyName = f ? (f.body === '*' ? null : f.body) : S.selBody;
  const bres = bodyName ? [...(S.result?.bodies || []), ...(S.result?.refs || [])].find((b) => b.name === bodyName) : null;
  const ghost = !!bres?.ghost;
  const A = [];
  const add = (a) => A.push(a);

  if (f) {
    const lk = featureLocked(P, f);
    add({ id: 'move', label: 'Move', key: keyLabel('move'), on: S.gizmo === 'translate', disabled: lk, title: lk ? 'Locked: unlock to move' : 'Move (a feature without a position moves its body)', run: () => ctx.setGizmo('translate') });
    add({ id: 'rotate', label: 'Rotate', key: keyLabel('rotate'), on: S.gizmo === 'rotate', disabled: lk, title: lk ? 'Locked: unlock to rotate' : 'Rotate (a feature without a rotation rotates its body)', run: () => ctx.setGizmo('rotate') });
    const held = f.body !== '*' && bodyLocked(P, f.body); // one more step on a locked body would change it
    add({ id: 'dup', label: 'Duplicate', key: keyLabel('dup'), disabled: held, title: held ? `Body ${f.body} is locked` : '', run: () => dupFeature(ctx, f) });
    add({ id: 'copy', label: 'Copy', key: keyLabel('copy'), run: () => { S.clip = { kind: 'feature', items: [clone(f)] }; ctx.say(`Copied ${f.name}.`); ctx.blip(760); ctx.refreshBar(); } });
    if (S.clip) add({ id: 'paste', label: 'Paste', key: keyLabel('paste'), run: () => paste(ctx) });
    add({ id: 'hide', label: f.suppressed ? 'Show' : 'Hide', key: keyLabel('hide'), title: f.suppressed ? 'Unsuppress this feature' : 'Suppress this feature (it stays in the history)', disabled: lk, run: () => setF(ctx, f, { suppressed: !f.suppressed }) });
    add({ id: 'lock', label: f.locked ? 'Unlock' : 'Lock', key: keyLabel('lock'), on: !!f.locked, run: () => setF(ctx, f, { locked: !f.locked }) });
    if (bres) add({ id: 'frame', label: 'Frame', key: keyLabel('frame'), run: () => { ctx.view.fit(bres.bbox); ctx.blip(620); } });
    add({ id: 'del', label: 'Delete', key: keyLabel('del'), danger: true, disabled: lk, run: () => delFeature(ctx, f) });
  } else if (bodyName && bres) {
    const m = (P.bodies || {})[bodyName] || {};
    const lk = bodyLocked(P, bodyName);
    const from = madeByStep(P, bodyName), whole = !from || from.type === 'combine'; // a half, a cap or a mirrored copy has no steps of its own to copy; a combined body is copied with what it is made from
    const kind = from && ({ split: 'split', mirror_body: 'mirror', combine: 'combine step', enclosure: 'case' }[from.type] || 'step'), why = from ? `From the ${kind} "${from.name}"` : '';
    add({ id: 'move', label: 'Move', key: keyLabel('move'), on: S.gizmo === 'translate', disabled: lk || ghost, title: lk ? 'Locked: unlock to move' : ghost ? 'Reference only' : 'Move', run: () => ctx.setGizmo('translate') });
    add({ id: 'rotate', label: 'Rotate', key: keyLabel('rotate'), on: S.gizmo === 'rotate', disabled: lk || ghost, title: lk ? 'Locked: unlock to rotate' : ghost ? 'Reference only' : 'Rotate', run: () => ctx.setGizmo('rotate') });
    add({ id: 'dup', label: 'Duplicate', key: keyLabel('dup'), disabled: ghost || !whole, title: whole ? '' : `${why}: duplicate the body it comes from`, run: () => dupBody(ctx, bodyName, bres) });
    add({ id: 'copy', label: 'Copy', key: keyLabel('copy'), disabled: ghost || !whole, title: whole ? '' : `${why}: copy the body it comes from`, run: () => { S.clip = { kind: 'body', name: bodyName, bbox: clone(bres.bbox), items: bodyHistory(P, bodyName).map(clone), meta: clone(m) }; ctx.say(`Copied body ${bodyName}.`); ctx.blip(760); ctx.refreshBar(); } });
    if (S.clip) add({ id: 'paste', label: 'Paste', key: keyLabel('paste'), run: () => paste(ctx) });
    add({ id: 'hide', label: m.hidden ? 'Show' : 'Hide', key: keyLabel('hide'), run: () => ctx.setBodyMeta(bodyName, { hidden: !m.hidden }) });
    add({ id: 'solo', label: 'Isolate', key: keyLabel('solo'), on: soloOf(S) === bodyName, disabled: ghost, run: () => { S.solo = S.solo === bodyName ? null : bodyName; ctx.refreshSel(); ctx.blip(560); } });
    add({ id: 'lock', label: m.locked ? 'Unlock' : 'Lock', key: keyLabel('lock'), on: !!m.locked, run: () => ctx.setBodyMeta(bodyName, { locked: !m.locked }) });
    add({ id: 'frame', label: 'Frame', key: keyLabel('frame'), run: () => { ctx.view.fit(bres.bbox); ctx.blip(620); } });
    if (!ghost) add({ id: 'stl', label: 'Export STL', menuOnly: true, title: 'Export this body as STL', run: () => ctx.doExport('stl', bodyName) });
    add({ id: 'del', label: 'Delete', key: keyLabel('del'), danger: true, disabled: lk || ghost || !!from, title: from ? `${why}: delete that ${kind}` : '', run: () => delBody(ctx, bodyName) });
  } else if (S.clip) {
    add({ id: 'paste', label: 'Paste', key: keyLabel('paste'), run: () => paste(ctx) });
  }
  return A;
}

/** Says why and returns true when a change would reach something locked. */
function refused(ctx, np) { const why = lockRefusal(ctx.S.project, np); if (why) { ctx.say(why); ctx.blip(150, 0.1); } return !!why; }
function setF(ctx, f, patch) {
  const np = clone(ctx.S.project); Object.assign(np.features.find((x) => x.id === f.id), patch); if (!('locked' in patch) && refused(ctx, np)) return; ctx.commit(np); ctx.blip(640);
}
function dupFeature(ctx, f) {
  const { S } = ctx;
  const np = clone(S.project); const i = np.features.findIndex((x) => x.id === f.id);
  const g = clone(f); g.id = defaultFeature('box').id; g.name = f.name + ' copy'; g.locked = false;
  nudge(g, OFFSET, ctx.writeDelta, ctx.ev);
  putStep(np, g, i + 1); if (refused(ctx, np)) return;
  S.sel = g.id; ctx.commit(np); ctx.blip(800);
}
async function delFeature(ctx, f) {
  const { S } = ctx;
  if (ctx.confirm && !(await ctx.confirm({ title: 'Delete step', dontAsk: 'delete', lose: [`"${f.name}" (${f.type}${f.body === '*' ? ', all bodies' : ', body ' + f.body}) and its settings`], note: 'Undo brings it back.' }))) return; // headless callers pass no confirm
  const np = clone(S.project); np.features = np.features.filter((x) => x.id !== f.id); if (refused(ctx, np)) return; S.sel = null; ctx.commit(np); ctx.blip(200, 0.08);
}
function dupBody(ctx, name, bres) {
  const { S } = ctx;
  const np = clone(S.project); const to = uniqueBody(np, S.result, name);
  if (!copyBodyInto(np, name, to, placeFor(ctx, bres.bbox), ctx.writeDelta, ctx.ev)) return ctx.say('Nothing to duplicate.');
  S.sel = null; S.selBody = to; ctx.commit(np); ctx.blip(800);
}
function placeFor(ctx, bbox) {
  const R = ctx.S.result; const others = (R?.bodies || []).filter((b) => !b.noPlate).map((b) => b.bbox);
  return placeBeside(bbox, others, ctx.S.project.settings?.printVolume);
}
async function delBody(ctx, name) {
  const { S } = ctx;
  const fs = bodyFeatures(S.project, name);
  if (ctx.confirm && !(await ctx.confirm({ title: 'Delete body', dontAsk: 'delete', lose: [`Body "${name}"`, `Its ${fs.length} step${fs.length === 1 ? '' : 's'}: ${fs.slice(0, 5).map((x) => x.name).join(', ')}${fs.length > 5 ? ` and ${fs.length - 5} more` : ''}`], note: 'Undo brings it back.' }))) return;
  const np = clone(S.project);
  np.features = np.features.filter((f) => f.body !== name);
  if (np.bodies) delete np.bodies[name];
  if (refused(ctx, np)) return;
  if (S.solo === name) S.solo = null;
  S.selBody = null; S.sel = null; ctx.commit(np); ctx.blip(200, 0.08);
}
function paste(ctx) {
  const { S } = ctx; const c = S.clip; if (!c) return;
  const np = clone(S.project);
  if (c.kind === 'feature') {
    const target = S.selBody && !bodyLocked(np, S.selBody) ? S.selBody : null;
    const made = c.items.map((src) => {
      const g = clone(src); g.id = defaultFeature('box').id; g.locked = false;
      if (target && g.body !== '*') g.body = target; else nudge(g, OFFSET, ctx.writeDelta, ctx.ev);
      return g;
    });
    if (made.some((g) => g.body !== '*' && bodyLocked(np, g.body))) return ctx.say(`Body ${made[0].body} is locked.`);
    for (const g of made) putStep(np, g); if (refused(ctx, np)) return; S.sel = made[made.length - 1].id;
  } else {
    // paste a body: rebuild its features under a fresh name, beside the original
    const to = uniqueBody(np, S.result, c.name);
    const tmp = { ...np, features: c.items.map(clone), bodies: { [c.name]: c.meta } };
    const fs = copyBodyInto(tmp, c.name, to, placeFor(ctx, c.bbox), ctx.writeDelta, ctx.ev); if (!fs) return;
    np.features.push(...fs); np.bodies = { ...(np.bodies || {}), [to]: { ...(c.meta || {}), locked: false, hidden: false } };
    S.sel = null; S.selBody = to;
  }
  ctx.commit(np); ctx.blip(820);
}

// ── rendering: the bar (above the prompt) and the context menu (at the pointer)
export function renderSelBar(box, actions, label, h, onClose) {
  box.textContent = '';
  if (!actions.length) { box.hidden = true; return; }
  box.hidden = false;
  if (label) box.append(h('span', { class: 'slabel' }, label));
  for (const a of actions.filter((x) => !x.menuOnly)) box.append(h('button', { class: 'sb' + (a.on ? ' on' : '') + (a.danger ? ' danger' : ''), disabled: !!a.disabled, title: (a.title || a.label) + (a.key ? ` (${a.key})` : ''), 'aria-pressed': a.on === undefined || a.id === 'lock' ? null : String(!!a.on), 'data-act': a.id, onclick: (e) => { e.stopPropagation(); a.run(); } }, a.label));
  box.append(h('button', { class: 'sb x', title: 'Deselect (Esc)', onclick: (e) => { e.stopPropagation(); onClose(); } }, '✕'));
}

export function openCtxMenu(menu, actions, x, y, h) {
  menu.textContent = '';
  if (!actions.length) { menu.hidden = true; return; }
  for (const a of actions) menu.append(h('button', { class: a.danger ? 'danger' : '', disabled: !!a.disabled, 'data-act': a.id, onclick: (e) => { e.stopPropagation(); menu.hidden = true; a.run(); } }, h('span', {}, a.label), a.key ? h('kbd', {}, a.key) : null));
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}
