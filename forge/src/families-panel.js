// The families block of an imported assembly (top of the Layers panel): one plain line that says what the file holds, then one row per family of
// solids with ONE role set in a single tap: Inside, Sticks out, Old case, Leave out. A family opens one level down to its solids. Everything is
// a typed op (set_part_role): validated, locks enforced, undoable; the viewport tints follow the role.
import { undoLink } from './undo-link.js';
import { applyOps } from '../../packages/core/src/model.js';
import { familiesOf, summaryOf, ROLES, ROLE_LABEL, ROLE_TIP, roleOf } from '../../packages/core/src/device.js';
import { live } from '../../packages/core/src/part-ops.js';
import { tintFor } from '../../packages/core/src/assembly.js';
import { fmtLens, getUnits } from './units.js';
import { icon } from './icons.js';

export const FAMILIES_FROM = 12;    // an assembly with more solids than this gets the families block
export const LIST_COLLAPSE = 40;    // above this many solids the per-solid list sits behind a disclosure and is drawn on demand
export const FAMILY_ROWS = 60;      // families drawn before "show all"
export const SOLID_ROWS = 40;       // solids drawn inside an open family before "show more"
const ROLE_ORDER = ['inside', 'sticks', 'case', 'out'];
const dim = (v) => fmtLens(v, { sep: ' x ', dec: Math.max(1, getUnits().dec) });

const CSS = `
.famsum{margin:6px 0 4px;font-size:var(--t-4);line-height:1.35;color:var(--ink)}
.famnote{margin:4px 0;font-size:var(--t-3);color:var(--dim);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.famlist{display:flex;flex-direction:column;gap:6px;margin:6px 0}
.famrow{display:grid;grid-template-columns:12px minmax(0,1fr) auto;column-gap:8px;row-gap:6px;align-items:center;padding:8px 8px 8px 10px;border-radius:var(--item-r);background:var(--glass2)}
.famrow .sw{grid-column:1;grid-row:1}
.famrow .fnm{grid-column:2;grid-row:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--t-4)}
.famrow .fnm b{font-weight:600}.famrow .fnm span{color:var(--dim);font-size:var(--t-1);font-family:var(--mono);letter-spacing:.04em;margin-left:6px;text-transform:none}
.famrow .fexp{grid-column:3;grid-row:1}
.famroles{grid-column:1 / 4;grid-row:2;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
.famroles .chip{min-height:36px;padding:0 4px;justify-content:center;text-align:center;font-size:var(--t-3);line-height:1.1;white-space:normal}
.famroles .chip.on{background:var(--acc);color:var(--on-acc,var(--pal-chip-ink))}
.famrow .frole{grid-column:1 / 4;font-size:var(--t-2);color:var(--dim);font-family:var(--mono);text-transform:uppercase;letter-spacing:.06em}
.famsolids{grid-column:1 / 4;display:flex;flex-direction:column;gap:4px;margin-top:2px}
.famsolid{display:flex;align-items:center;gap:6px;min-height:36px;font-size:var(--t-4)}
.famsolid .nt{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.famsolid .tag{flex:none}
.famsolid select{flex:0 0 112px;width:112px;min-height:36px;box-sizing:border-box;font-size:var(--t-3);padding:0 6px}
@media(max-width:899px),(pointer:coarse){.famroles .chip,.famrow .fexp,.famsolid select,.famsolid{min-height:44px}.famrow .fexp{width:44px;height:44px}}
.famrow .fexp{width:32px;height:32px;border-radius:var(--item-r);border:0;background:transparent;color:var(--dim);display:grid;place-items:center;cursor:pointer;padding:0}
.famrow .fexp:hover{background:var(--panel);color:var(--ink)}
`;
function ensureCss() { if (typeof document === 'undefined' || document.getElementById('families-css')) return; const s = document.createElement('style'); s.id = 'families-css'; s.textContent = CSS; document.head.append(s); }

const swatchTint = (role, theme) => (role === 'board' ? tintFor('board', theme) : role === 'sticks' ? tintFor('keep', theme) : role === 'case' ? tintFor('case', theme) : role === 'out' ? tintFor('', theme) : tintFor('component', theme));

/**
 * Run set_part_role as the user: commit, or say why not. A role tap stays cheap on a big assembly: the family rows and the summary line are
 * updated in place (no re-render of the panel), and the viewport tints follow after the panel has painted. The build that the commit starts
 * redraws the panes when it lands, as for any edit.
 */
function setRole(host, id, arg, role) {
  try {
    const r = applyOps(host.S.project, [{ op: 'set_part_role', asset: id, ...arg, role }], { actor: 'user' });
    host.commit(r.project); host.blip && host.blip(780);
    if (!refreshFamilies(host, id)) host.renderPanes && host.renderPanes();
    const tint = () => host.syncAssemblies && host.syncAssemblies(false); // the tints only: the bodies are drawn again when the build lands
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(tint, 0)); else tint(); // after the paint of the rows
    const warn = r.log.filter((l) => /^!/.test(l)).map((l) => l.slice(2));
    host.say(`${r.log[0].replace(/^~ /, '')}.${warn.length ? ' ' + warn[0] + '.' : ''}`, host.h('div', { class: 'log' }, host.undo ? undoLink(host) : null));
    return r;
  } catch (e) { host.say('✕ ' + String(e.message || e)); host.blip && host.blip(200, 0.08); return null; }
}

/** The swatch style of a family row for its role. */
const swatchStyle = (role, theme) => `background:${role === 'case' || role === 'out' ? 'transparent' : swatchTint(role, theme)};${role === 'case' ? `border:2px dashed ${swatchTint('case', theme)}` : role === 'out' ? `border:1.5px solid ${swatchTint('', theme)}` : ''}`;

/**
 * Bring the drawn family rows in line with the project without drawing them again: the summary line, each row's role, chips, swatch and the
 * per-solid selects of an open family. False when the rows on screen are not this assembly's (the caller then draws the panel).
 */
export function refreshFamilies(host, id) {
  if (typeof document === 'undefined') return false;
  const a = host.S.project.assets && host.S.project.assets[id], list = document.getElementById('fam-list'), sum = document.getElementById('fam-summary');
  if (!a || !list || !sum || list.dataset.asm !== id) return false;
  const P = host.S.project, stale = !!(P.pcb && P.pcb.stale && P.features.some((f) => f.type === 'enclosure'));
  if (stale !== !!document.getElementById('parts-stale')) return false; // the "out of date" note comes or goes: the panel is drawn (once)
  const theme = host.S.theme || 'dark', fams = familiesOf(a), by = new Map(fams.map((f) => [f.key, f]));
  for (const row of list.querySelectorAll(':scope > .famrow')) {
    const f = by.get(row.dataset.fam); if (!f) return false;
    if (row.dataset.role !== f.role) {
      row.dataset.role = f.role;
      const sw = row.querySelector(':scope > .sw'); if (sw) sw.setAttribute('style', swatchStyle(f.role, theme));
      for (const c of row.querySelectorAll('[data-set-role]')) { const on = c.dataset.setRole === f.role; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); }
    }
    for (const el of row.querySelectorAll('[data-fsolid] select')) { const p = a.parts[+el.closest('[data-fsolid]').dataset.fsolid], r = p && (roleOf(p) || 'inside'); if (r && el.value !== r) el.value = r; }
  }
  sum.textContent = summaryOf(a);
  return true;
}

/** One family row (its role chips, and its solids when open). */
function famRow(host, id, a, f) {
  const { h, S } = host, open = S.famOpen || (S.famOpen = {}), theme = S.theme || 'dark';
  const isBoard = f.role === 'board', exp = !!open[f.key], role = f.role;
  const name = f.count > 1 ? `${f.count} × ${f.label}` : f.label;
  const row = h('div', { class: 'famrow' + (exp ? ' open' : ''), 'data-fam': f.key, 'data-role': role });
  // opening a family redraws that row only (a big assembly does not redraw the panel for it)
  const toggle = () => { open[f.key] = !exp; const fresh = familiesOf(host.S.project.assets[id] || a).find((x) => x.key === f.key); if (fresh && row.isConnected) row.replaceWith(famRow(host, id, host.S.project.assets[id] || a, fresh)); else host.renderPanes(); };
  row.append(h('i', { class: 'sw', style: swatchStyle(role, theme), 'aria-hidden': 'true' }),
    h('span', { class: 'fnm', title: `${name}: ${dim(f.size_mm)}` }, h('b', {}, name), h('span', {}, f.count > 1 ? `up to ${dim(f.size_mm)}` : dim(f.size_mm))),
    h('button', { class: 'fexp', type: 'button', 'data-fexp': f.key, 'aria-expanded': String(exp), 'aria-label': `${exp ? 'Hide' : 'Show'} the ${f.count} solid${f.count === 1 ? '' : 's'} of ${f.label}`, title: 'Per-solid roles', onclick: toggle }, icon(exp ? 'chevron-up' : 'chevron-down', 18)));
  if (isBoard) row.append(h('div', { class: 'frole', title: 'The board keeps this role' }, 'Board'));
  else row.append(h('div', { class: 'famroles', role: 'group', 'aria-label': `Role of ${name}` }, ROLE_ORDER.map((r) => h('button', { class: 'chip' + (role === r ? ' on' : ''), type: 'button', 'data-set-role': r, 'aria-pressed': String(role === r), title: ROLE_TIP[r], onclick: () => setRole(host, id, { family: f.key }, r) }, ROLE_LABEL[r]))));
  if (exp) {
    const box2 = h('div', { class: 'famsolids' }), lim = (S.famLimit && S.famLimit[f.key]) || SOLID_ROWS;
    for (const i of f.idx.slice(0, lim)) {
      const p = a.parts[i], r = roleOf(p) || 'inside';
      box2.append(h('div', { class: 'famsolid', 'data-fsolid': i }, h('span', { class: 'nt', title: p.name }, p.name),
        r === 'board' ? h('span', { class: 'tag' }, 'Board') : h('select', { 'aria-label': `Role of ${p.name}`, onchange: (e) => setRole(host, id, { part: i }, e.target.value) }, ROLE_ORDER.map((q) => h('option', { value: q, selected: r === q }, ROLE_LABEL[q])))));
    }
    if (f.idx.length > lim) box2.append(h('button', { class: 'chip', type: 'button', 'data-fmore': f.key, onclick: () => { (S.famLimit || (S.famLimit = {}))[f.key] = lim + SOLID_ROWS; host.renderPanes(); } }, `Show ${Math.min(SOLID_ROWS, f.idx.length - lim)} more`));
    row.append(box2);
  }
  return row;
}

/** Draw the summary line, the device note and the family rows into `box`. */
export function renderFamilies(box, host, id, a) {
  const { h, S } = host; ensureCss();
  box.append(h('div', { class: 'famsum', id: 'fam-summary', role: 'status' }, summaryOf(a)));
  const g = a.guess;
  if (g && g.device) {
    const [tb, tt] = host.tip ? host.tip('No plate stands out as the board, so the whole assembly is wrapped as a device. Tag one solid as the board to change that.') : [null, null];
    box.append(h('div', { class: 'famnote', id: 'fam-device' }, h('span', {}, 'No single board found: wrapping it as a device.'), tb), tt || null);
  }
  const fams = familiesOf(a), shown = S.famAll ? fams : fams.slice(0, FAMILY_ROWS);
  const list = h('div', { class: 'famlist', id: 'fam-list', 'data-asm': id });
  for (const f of shown) list.append(famRow(host, id, a, f));
  box.append(list);
  if (fams.length > shown.length) box.append(h('button', { class: 'chip', type: 'button', id: 'fam-all', onclick: () => { S.famAll = true; host.renderPanes(); } }, `Show all ${fams.length} families`));
}
