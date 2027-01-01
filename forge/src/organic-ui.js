// UI of the organic toolkit, kept in one small module so menu and inspector rework elsewhere merges easily:
//   ORGANIC_ADD            the registry of Add-menu entries (blocks and recipes)
//   mountOrganicMenu       appends them to the Add select as two groups
//   organicAdd             handles a chosen entry
//   openRecipes            the recipe chooser (a sheet)
//   organicInspector       ring table, path table, primitive table and the twist / taper / bulge sliders
import { unitWord, showValue, readValue } from './fields.js';
import { TABLE_UNITS } from '../../packages/core/src/field-units.js';
import { RECIPES, RECIPE_IDS } from '../../packages/core/src/organic-ai.js';
import { toolGap } from '../../packages/core/src/kernel-tools.js';
import { ORGANIC_TYPES } from '../../packages/core/src/organic-types.js';

export const ORGANIC_ADD = [
  ...['skin', 'ribbon', 'blend', 'warp'].map((t) => ({ id: 'org:' + t, group: 'Organic', label: `${ORGANIC_TYPES[t].icon} ${ORGANIC_TYPES[t].label}`, type: t })),
  { id: 'org:recipes', group: 'Organic', label: '✦ Recipes…', chooser: true },
  ...RECIPE_IDS.map((id) => ({ id: 'org:r:' + id, group: 'Recipes', label: RECIPES[id].label, recipe: id })),
];
export const isOrganicEntry = (v) => typeof v === 'string' && v.startsWith('org:');

export function mountOrganicMenu(sel, h) {
  for (const g of ['Organic', 'Recipes']) {
    const og = h('optgroup', { label: g, 'data-organic': g });
    for (const e of ORGANIC_ADD.filter((x) => x.group === g)) og.append(h('option', { value: e.id }, e.label));
    sel.append(og);
  }
}

/** Handle an Add-menu choice. ctx: { S, clone, commit, defaultFeature, applyOps, say, blip, showSheet, bodies, bodyLocked, h }. Returns true when handled. */
export function organicAdd(value, ctx) {
  if (!isOrganicEntry(value)) return false;
  const e = ORGANIC_ADD.find((x) => x.id === value); if (!e) return true;
  const gap = toolGap(ctx.S.project, e.type || 'skin'); if (gap && gap.why) { ctx.say(`${e.label.replace(/^[^\w]+/, '')}: ${gap.why.toLowerCase()}. Nothing was changed.`); ctx.blip(150, 0.1); return true; }
  if (e.chooser) { openRecipes(ctx); return true; }
  try {
    if (e.recipe) {
      const r = ctx.applyOps(ctx.S.project, [{ op: 'design_organic', recipe: e.recipe }], { actor: 'user' });
      ctx.S.sel = r.project.features[r.project.features.length - 1].id; ctx.commit(r.project); ctx.blip(900); ctx.showSheet('insp'); ctx.say(r.log.filter((l) => l[0] === '(' ).join(' ') || `${RECIPES[e.recipe].label} added.`);
      return true;
    }
    const np = ctx.clone(ctx.S.project);
    let body;
    if (e.type === 'warp') {
      body = ctx.S.selBody || (ctx.bodies.find((b) => !ctx.bodyLocked(np, b)) || null);
      if (!body) { ctx.say('Add a body first: a warp deforms a body.'); return true; }
    } else {
      const used = new Set([...Object.keys(np.bodies || {}), ...np.features.map((f) => f.body)]);
      body = ORGANIC_TYPES[e.type].label; for (let i = 2; used.has(body); i++) body = `${ORGANIC_TYPES[e.type].label} ${i}`;
    }
    const f = ctx.defaultFeature(e.type, { body });
    np.features.push(f); ctx.S.sel = f.id; ctx.commit(np); ctx.blip(900); ctx.showSheet('insp');
  } catch (err) { ctx.say(String(err.message || err)); }
  return true;
}

/** The recipe chooser: a sheet with one button per recipe. */
export function openRecipes(ctx) {
  const { h } = ctx;
  let dlg = document.getElementById('orgdlg');
  if (dlg) dlg.remove();
  const pick = (id) => { dlg.close(); organicAdd('org:r:' + id, ctx); };
  dlg = h('dialog', { id: 'orgdlg', class: 'sheet kdlg', 'aria-labelledby': 'org-title' },
    h('h2', { id: 'org-title' }, 'Recipes'),
    h('div', { class: 'orgrec' }, RECIPE_IDS.map((id) => h('button', { type: 'button', class: 'opt', 'data-recipe': id, onclick: () => pick(id) },
      h('span', { class: 'kt' }, RECIPES[id].label), h('span', { class: 'ks' }, `${RECIPES[id].kind} · ${RECIPES[id].size.join('×')} mm`), h('span', { class: 'orgd' }, RECIPES[id].desc)))),
    h('div', { class: 'dact' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')));
  document.body.append(dlg); dlg.showModal();
}

const numOrExpr = (v) => { const s = String(v).trim(); return s !== '' && Number.isFinite(Number(s)) ? Number(s) : s; };

/** Sliders for twist, taper and bulge are only offered when the field still has the simple form the slider writes. */
const SLIDERS = [
  { k: 'twist', label: 'twist', min: -360, max: 360, step: 5, unit: '°', read: (e) => { const m = /^\s*(-?\d+(?:\.\d+)?)\*t\s*$/.exec(e); return m ? +m[1] : null; }, write: (v) => `${v}*t` },
  { k: 'taper', label: 'taper', min: 0.1, max: 2, step: 0.05, unit: '×', read: (e) => { const m = /^\s*1\+\((-?\d+(?:\.\d+)?)-1\)\*t\s*$/.exec(e); return m ? +m[1] : null; }, write: (v) => `1+(${v}-1)*t` },
  { k: 'bulge', label: 'bulge', min: -0.4, max: 0.4, step: 0.01, unit: '', read: (e) => { const m = /^\s*(-?\d+(?:\.\d+)?)\*sin\(180\*t\)\s*$/.exec(e); return m ? +m[1] : null; }, write: (v) => `${v}*sin(180*t)` },
];

/** Append the organic editors for feature f to the inspector box. ctx: { h, tipToggle, ops(opsArray), locked, set(k, v) }. */
export function organicInspector(box, f, ctx) {
  const { h, locked } = ctx;
  if (!ORGANIC_TYPES[f.type]) return;
  const len = unitWord('mm'), cell = (val, onchange, w = 54, key = '', unit = '') => h('input', { value: String(showValue(val, unit)), spellcheck: 'false', disabled: locked, class: 'tc', style: `width:${w}px`, 'data-c': key, onchange: (e) => onchange(numOrExpr(readValue(e.target.value, unit))) });
  const table = (title, tip, head, rows, extra) => {
    const [tb, tt] = ctx.tipToggle(tip);
    box.append(h('div', { class: 'sub org-sub' }, title, tb), tt);
    box.append(h('div', { class: 'orgtab', 'data-org': f.type }, h('div', { class: 'orgrow orghead' }, head.map((x) => h('span', {}, x))), rows));
    if (extra) box.append(extra);
  };
  if (f.type === 'skin') {
    const [tb, tt] = ctx.tipToggle('Sliders write simple twist, taper and bulge expressions. Edit the field for anything else.');
    box.append(h('div', { class: 'sub org-sub' }, 'Shape', tb), tt);
    for (const s of SLIDERS) {
      const cur = s.read(String(f[s.k]));
      const out = h('span', { class: 'rv' }, cur == null ? 'custom' : `${cur}${s.unit}`);
      const inp = h('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: cur ?? (s.k === 'taper' ? 1 : 0), disabled: locked || cur == null, 'data-slider': s.k,
        oninput: (e) => { out.textContent = `${e.target.value}${s.unit}`; }, onchange: (e) => ctx.set(s.k, s.write(+e.target.value)) });
      box.append(h('div', { class: 'fld org-slide' }, h('label', {}, h('span', { class: 'lb' }, s.label)), inp, out));
    }
    const rings = f.sections.rings;
    const keys = ['t', 'rx', 'ry', 'exp', 'poly', 'rot', 'scale'];
    table('Rings', `t runs 0 to 1; rx and ry are in ${len}, rot in degrees.`, ['#', ...keys, ''],
      rings.map((r, i) => h('div', { class: 'orgrow', 'data-ring': i },
        h('span', { class: 'ix' }, String(i)),
        ...keys.map((k) => cell(r[k], (v) => ctx.ops([{ op: 'set_section', feature: f.id, index: i, set: { [k]: v } }]), 48, k, TABLE_UNITS.ring[k])),
        h('span', { class: 'rowacts' },
          h('button', { type: 'button', class: 'mini', title: 'Add a ring after this one', disabled: locked || i >= rings.length - 1, 'data-act': 'ring-add', onclick: () => ctx.ops([{ op: 'set_section', feature: f.id, index: i, action: 'insert' }]) }, '+'),
          h('button', { type: 'button', class: 'mini', title: 'Remove this ring', disabled: locked || i === 0 || i === rings.length - 1, 'data-act': 'ring-del', onclick: () => ctx.ops([{ op: 'set_section', feature: f.id, index: i, action: 'remove' }]) }, '−')))));
  } else if (f.type === 'ribbon') {
    const pts = f.path.pts;
    table('Path points', `Spline control points (${len}). The ribbon follows them in order.`, ['#', 'x', 'y', 'z', ''],
      pts.map((p, i) => h('div', { class: 'orgrow', 'data-pt': i },
        h('span', { class: 'ix' }, String(i)),
        ...[0, 1, 2].map((k) => cell(p[k], (v) => { const q = p.slice(); q[k] = v; ctx.ops([{ op: 'set_path_point', feature: f.id, index: i, point: q }]); }, 62, 'xyz'[k], TABLE_UNITS.path)),
        h('span', { class: 'rowacts' },
          h('button', { type: 'button', class: 'mini', title: 'Add a point after this one', disabled: locked || i >= pts.length - 1, 'data-act': 'pt-add', onclick: () => ctx.ops([{ op: 'set_path_point', feature: f.id, index: i, action: 'insert' }]) }, '+'),
          h('button', { type: 'button', class: 'mini', title: 'Remove this point', disabled: locked || pts.length <= 2, 'data-act': 'pt-del', onclick: () => ctx.ops([{ op: 'set_path_point', feature: f.id, index: i, action: 'remove' }]) }, '−')))));
  } else if (f.type === 'blend') {
    const list = f.prims.list;
    const desc = (p) => (p.t === 'sphere' ? ['c', 'r'] : p.t === 'capsule' ? ['a', 'b', 'r'] : ['c', 'size', 'r']);
    const addBtn = h('div', { class: 'orgadd' }, ['sphere', 'capsule', 'rbox'].map((t) => h('button', { type: 'button', class: 'mini wide', disabled: locked, 'data-act': 'prim-add-' + t,
      onclick: () => ctx.ops([{ op: 'set_blend_primitive', action: 'insert', feature: f.id, primitive: t === 'sphere' ? { t, c: [0, 0, 20], r: 12 } : t === 'capsule' ? { t, a: [0, 0, 10], b: [30, 0, 10], r: 8 } : { t, c: [0, 0, 10], size: [30, 20, 12], r: 5 } }]) }, '+ ' + t)));
    table('Primitives', 'Shapes fused by smooth union. add joins, sub carves. r is the radius; all sizes are ' + len + '.', ['#', 'kind', 'mode', 'values', ''],
      list.map((p, i) => h('div', { class: 'orgrow prim', 'data-prim': i },
        h('span', { class: 'ix' }, String(i)), h('span', {}, p.t),
        h('select', { disabled: locked, 'data-c': 'mode', onchange: (e) => ctx.ops([{ op: 'set_blend_primitive', feature: f.id, index: i, primitive: { mode: e.target.value } }]) }, ['add', 'sub'].map((m) => h('option', { value: m, selected: p.mode === m }, m))),
        h('span', { class: 'pv' }, desc(p).map((k) => Array.isArray(p[k])
          ? h('span', { class: 'v3' }, p[k].map((v, a) => cell(v, (nv) => { const q = p[k].slice(); q[a] = nv; ctx.ops([{ op: 'set_blend_primitive', feature: f.id, index: i, primitive: { [k]: q } }]); }, 44, k + 'xyz'[a], TABLE_UNITS.prim[k])))
          : cell(p[k], (v) => ctx.ops([{ op: 'set_blend_primitive', feature: f.id, index: i, primitive: { [k]: v } }]), 44, k, TABLE_UNITS.prim[k]))),
        h('span', { class: 'rowacts' }, h('button', { type: 'button', class: 'mini', title: 'Remove this primitive', disabled: locked || list.length <= 1, 'data-act': 'prim-del', onclick: () => ctx.ops([{ op: 'set_blend_primitive', feature: f.id, index: i, action: 'remove' }]) }, '−')))), addBtn);
  }
}

/** CSS for the organic tables (phone-first: rows wrap; inputs stay tappable). Injected once. */
export function organicStyle() {
  return `.orgtab{display:flex;flex-direction:column;gap:4px;margin:4px 0 8px;overflow-x:auto}
.orgrow{display:flex;align-items:center;gap:4px;min-width:max-content}
.orghead{font-family:var(--mono);text-transform:uppercase;letter-spacing:.08em;font-size:var(--t-1);color:var(--dim)}.orghead span{width:48px}.orghead span:first-child{width:16px}
.orgrow .ix{width:16px;font-family:var(--mono);font-size:var(--t-1);color:var(--dim)}
.orgrow input.tc{padding:5px 4px;font-size:var(--t-2);text-align:right;min-height:30px}
.orgrow .rowacts{display:flex;gap:3px}.orgrow .mini{min-width:30px;min-height:30px;border-radius:var(--item-r);background:var(--glass2);color:var(--ink)}.orgrow .mini:disabled{opacity:.35}
.orgrow.prim{flex-wrap:wrap;min-width:0}.orgrow .pv{display:flex;flex-wrap:wrap;gap:4px}.orgrow .v3{display:inline-flex;gap:2px}
.orgadd{display:flex;gap:6px;flex-wrap:wrap}.orgadd .mini.wide{padding:6px 10px;min-height:34px;border-radius:var(--item-r);background:var(--glass2);color:var(--ink);font-family:var(--mono);font-size:var(--t-1);text-transform:uppercase;letter-spacing:.08em}
.org-slide input[type=range]{flex:1;min-width:120px}.org-sub{display:flex;align-items:center;gap:6px}
.orgrec{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.orgrec .opt{flex-direction:column;align-items:flex-start;gap:4px;min-height:96px}.orgrec .orgd{font-size:var(--t-2);color:var(--dim);line-height:1.4}
@media(max-width:520px){.orgrec{grid-template-columns:1fr}}`;
}
