// The Alloy Draft document and the only way it changes: typed ops on the shared document base (packages/doc), each checked, applied
// all or nothing, logged in a sentence and undoable. A model, the rules or the person all go through the same ops; locks hold for all.
//
// v1 of the format holds what the canvas needs: the unit, the grid and pages with their guides. Frames, layers and shapes come in the
// next Draft items and add to it; the file stays one JSON file with one guide per line, so a change to a guide is one line in git.
import { defineOps, applyOps, tryOps, newId, stringify, readFile } from '../../packages/doc/src/index.js';
import { isUnit, formatLength, UNIT_NAMES } from './units.js';
import { find, walk, isLocked, boxOf, isEmpty } from './scene.js';
import { PRESET } from './presets.js';

export const FORMAT = 'alloy-draft', VERSION = 1;
const FILE = { format: FORMAT, version: VERSION, name: 'Alloy Draft', thing: 'drawing' };
/** The largest coordinate a guide or grid may have: a kilometre either way. Beyond it a typo is likelier than a drawing. */
export const LIMIT = 1e6;
export const GRID_DEFAULT = Object.freeze({ size: 10, every: 5, show: true, snap: true });

export function newDoc({ name = 'Untitled', units = 'mm' } = {}) {
  const page = { id: newId('pg'), name: 'Page 1', guides: [], nodes: [] };
  return { format: FORMAT, version: VERSION, id: newId('d'), name, units, grid: { ...GRID_DEFAULT }, pages: [page] };
}

const pageOf = (doc, id) => { const p = doc.pages.find((q) => q.id === id); if (!p) throw new Error('That page is not in this drawing.'); return p; };
const guideOf = (doc, id) => { for (const p of doc.pages) { const g = p.guides.find((q) => q.id === id); if (g) return { page: p, guide: g }; } throw new Error('That guide is not in this drawing.'); };
const finite = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} has to be a number.`); if (Math.abs(v) > LIMIT) throw new Error(`${what} is more than a kilometre from the origin.`); return v; };
const axisOk = (a) => { if (a !== 'x' && a !== 'y') throw new Error('A guide runs down (x) or across (y).'); return a; };
const where = (doc, g) => `${g.axis === 'x' ? 'x' : 'y'} = ${formatLength(g.pos, doc.units, { withUnit: true })}`;
export const TAGS = ['red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey'];
const idsOk = (p, ids) => { if (!Array.isArray(ids) || !ids.length) throw new Error('Pick at least one layer.'); for (const id of ids) if (!find(p, id)) throw new Error('That layer is not on this page.'); return [...new Set(ids)]; };
/** Drop ids whose ancestor is also listed: moving a frame already moves what is in it. */
const topOnly = (p, ids) => { const set = new Set(ids); return ids.filter((id) => { let f = find(p, id); while (f && f.parent) { if (set.has(f.parent.id)) return false; f = find(p, f.parent.id); } return true; }); };
const deep = (p, ids) => ids.flatMap((id) => { const f = find(p, id); return f ? [...walk([f.node])].map(({ node }) => node.id) : [id]; });
const namesOf = (p, ids) => { const n = ids.map((id) => (find(p, id) || { node: { name: id } }).node.name); return n.length <= 2 ? n.join(' and ') : `${n.length} layers`; };
const moveWords = (doc, dx, dy) => [dx ? `${formatLength(Math.abs(dx), doc.units, { withUnit: true })} ${dx > 0 ? 'right' : 'left'}` : '', dy ? `${formatLength(Math.abs(dy), doc.units, { withUnit: true })} ${dy > 0 ? 'down' : 'up'}` : ''].filter(Boolean).join(' and ');
const guideWords = (doc, g) => `The ${g.axis === 'x' ? 'vertical' : 'horizontal'} guide at ${where(doc, g)}`;

export const OPS = defineOps({
  set_units: {
    clean(op) { if (!isUnit(op.units)) throw new Error(`"${op.units}" is not a unit Draft knows. Use mm, cm, in, pt or px.`); return { op: 'set_units', units: op.units }; },
    apply(doc, op) { doc.units = op.units; },
    say: (op) => `Units set to ${UNIT_NAMES[op.units].toLowerCase()}`,
  },
  set_grid: {
    clean(op, doc) {
      const out = { op: 'set_grid' };
      if (op.size !== undefined) { finite(op.size, 'The grid size'); if (!(op.size > 0)) throw new Error('The grid size has to be more than zero.'); if (op.size < 0.001) throw new Error('The grid size has to be at least 0.001 mm.'); out.size = op.size; }
      if (op.every !== undefined) { if (!Number.isInteger(op.every) || op.every < 1 || op.every > 100) throw new Error('Major lines come every 1 to 100 cells.'); out.every = op.every; }
      for (const k of ['show', 'snap']) if (op[k] !== undefined) { if (typeof op[k] !== 'boolean') throw new Error(`Grid ${k} is on or off.`); out[k] = op[k]; }
      if (Object.keys(out).length === 1) throw new Error('Nothing to change on the grid.');
      return out;
    },
    apply(doc, op) { const { op: _, ...set } = op; doc.grid = { ...doc.grid, ...set }; },
    say(op, doc) {
      const p = [];
      if (op.size !== undefined) p.push(`size ${formatLength(op.size, doc.units, { withUnit: true })}`);
      if (op.every !== undefined) p.push(`a major line every ${op.every}`);
      if (op.show !== undefined) p.push(op.show ? 'shown' : 'hidden');
      if (op.snap !== undefined) p.push(op.snap ? 'snapping on' : 'snapping off');
      return `Grid: ${p.join(', ')}`;
    },
  },
  add_page: {
    clean(op, doc, ctx) { let n = 1; while (doc.pages.some((p) => p.name === `Page ${n}`)) n++; const name = String(op.name ?? '').trim() || `Page ${n}`; return { op: 'add_page', id: ctx.newId('pg'), name: name.slice(0, 80), after: op.after && doc.pages.some((p) => p.id === op.after) ? op.after : undefined }; },
    apply(doc, op) { const p = { id: op.id, name: op.name, guides: [], nodes: [] }, i = op.after ? doc.pages.findIndex((q) => q.id === op.after) + 1 : doc.pages.length; doc.pages.splice(i, 0, p); },
    say: (op) => `${op.name} added`,
  },
  rename_page: {
    clean(op, doc) { pageOf(doc, op.id); const name = String(op.name ?? '').trim(); if (!name) throw new Error('A page needs a name.'); return { op: 'rename_page', id: op.id, name: name.slice(0, 80) }; },
    apply(doc, op) { pageOf(doc, op.id).name = op.name; },
    say: (op, doc) => `${pageOf(doc, op.id).name} renamed ${op.name}`,
  },
  remove_page: {
    clean(op, doc) { pageOf(doc, op.id); if (doc.pages.length < 2) throw new Error('A drawing keeps at least one page.'); const p = pageOf(doc, op.id); if (p.guides.some((g) => g.locked) || [...walk(p.nodes)].some(({ node }) => node.locked)) throw new Error('This page has locked guides or layers. Unlock them first.'); return { op: 'remove_page', id: op.id }; },
    apply(doc, op) { doc.pages = doc.pages.filter((p) => p.id !== op.id); },
    say: (op, doc) => `${pageOf(doc, op.id).name} removed`,
  },
  add_guide: {
    clean(op, doc, ctx) { const p = pageOf(doc, op.page); if (op.frame !== undefined && !(find(p, op.frame) && find(p, op.frame).node.type === 'frame')) throw new Error('A guide can belong to a frame on its page, or to the page.'); return { op: 'add_guide', page: op.page, id: ctx.newId('g'), axis: axisOk(op.axis), pos: finite(op.pos, 'A guide position'), frame: op.frame }; },
    apply(doc, op) { const g = { id: op.id, axis: op.axis, pos: op.pos }; if (op.frame) g.frame = op.frame; pageOf(doc, op.page).guides.push(g); },
    say: (op, doc) => `${op.axis === 'x' ? 'Vertical' : 'Horizontal'} guide added at ${where(doc, op)}`,
  },
  move_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'move_guide', id: op.id, pos: finite(op.pos, 'A guide position') }; },
    apply(doc, op) { guideOf(doc, op.id).guide.pos = op.pos; },
    say: (op, doc) => `Guide moved to ${where(doc, { ...guideOf(doc, op.id).guide, pos: op.pos })}`,
    targets: (op) => [op.id],
  },
  remove_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'remove_guide', id: op.id }; },
    apply(doc, op) { const { page } = guideOf(doc, op.id); page.guides = page.guides.filter((g) => g.id !== op.id); },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} removed`,
    targets: (op) => [op.id],
  },
  lock_guide: {
    clean(op, doc) { guideOf(doc, op.id); return { op: 'lock_guide', id: op.id }; },
    apply(doc, op) { guideOf(doc, op.id).guide.locked = true; },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} locked`,
  },
  unlock_guide: { // only a person unlocks: a model or the rules cannot take a lock away to get past it
    by: ['person'],
    clean(op, doc) { guideOf(doc, op.id); return { op: 'unlock_guide', id: op.id }; },
    apply(doc, op) { delete guideOf(doc, op.id).guide.locked; },
    say: (op, doc) => `${guideWords(doc, guideOf(doc, op.id).guide)} unlocked`,
  },
  clear_guides: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (!p.guides.length) throw new Error('This page has no guides.'); return { op: 'clear_guides', page: op.page }; },
    apply(doc, op) { const p = pageOf(doc, op.page); p.guides = p.guides.filter((g) => g.locked); },
    say: (op, doc) => { const p = pageOf(doc, op.page), keep = p.guides.filter((g) => g.locked).length; return `Guides cleared from ${p.name}${keep ? `; ${keep} locked kept` : ''}`; },
  },

  add_frame: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), pre = op.preset !== undefined ? PRESET[op.preset] : null;
      if (op.preset !== undefined && !pre) throw new Error(`"${op.preset}" is not a frame size Draft knows.`);
      const w = finite(op.w ?? (pre && pre.w), 'A frame width'), h = finite(op.h ?? (pre && pre.h), 'A frame height');
      if (!(w > 0 && h > 0)) throw new Error('A frame needs a width and a height above zero.');
      if (op.parent !== undefined) { const f = find(p, op.parent); if (!f || f.node.type !== 'frame') throw new Error('A frame can go inside another frame, or on the page.'); if (isLocked(p, op.parent)) throw new Error(`${f.node.name} is locked. Unlock it first.`); }
      let n = 1; const names = new Set([...walk(p.nodes)].map(({ node }) => node.name)); while (names.has(`Frame ${n}`)) n++;
      const name = String(op.name ?? '').trim().slice(0, 80) || (pre ? pre.name : `Frame ${n}`);
      return { op: 'add_frame', page: op.page, id: ctx.newId('f'), name, x: finite(op.x ?? 0, 'A frame position'), y: finite(op.y ?? 0, 'A frame position'), w, h, preset: pre ? pre.id : undefined, parent: op.parent };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), n = { id: op.id, type: 'frame', name: op.name, x: op.x, y: op.y, w: op.w, h: op.h, children: [] }; if (op.preset) n.preset = op.preset; (op.parent ? find(p, op.parent).node.children : p.nodes).push(n); },
    say: (op, doc) => `${op.name} added, ${formatLength(op.w, doc.units, { withUnit: true })} by ${formatLength(op.h, doc.units, { withUnit: true })}`,
  },
  move_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page), ids = idsOk(p, op.ids); const dx = finite(op.dx, 'A move'), dy = finite(op.dy, 'A move'); if (!dx && !dy) throw new Error('Nothing to move.'); return { op: 'move_nodes', page: op.page, ids: topOnly(p, ids), dx, dy }; },
    apply(doc, op) {
      const p = pageOf(doc, op.page), moved = new Set();
      for (const id of op.ids) for (const { node } of walk([find(p, id).node])) { if (node.type === 'frame') { node.x += op.dx; node.y += op.dy; } moved.add(node.id); }
      for (const g of p.guides) if (g.frame && moved.has(g.frame)) g.pos += g.axis === 'x' ? op.dx : op.dy;
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} moved ${moveWords(doc, op.dx, op.dy)}`,
    targets: (op, doc) => deep(pageOf(doc, op.page), op.ids),
  },
  set_box: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f) throw new Error('That layer is not on this page.');
      const x = finite(op.x, 'A position'), y = finite(op.y, 'A position'), w = finite(op.w, 'A width'), h = finite(op.h, 'A height');
      if (!(w > 0 && h > 0)) throw new Error('A width and a height have to be above zero.');
      if (f.node.type === 'group' && isEmpty(boxOf(f.node))) throw new Error('An empty group has no size.');
      return { op: 'set_box', page: op.page, id: op.id, x, y, w, h };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), n = find(p, op.id).node, b = boxOf(n), sx = op.w / Math.max(b.x1 - b.x0, 1e-12), sy = op.h / Math.max(b.y1 - b.y0, 1e-12);
      if (n.type === 'frame') { // what is inside keeps its place against the frame's top left corner, as in Figma
        const dx = op.x - n.x, dy = op.y - n.y, moved = new Set([n.id]);
        for (const { node } of walk(n.children)) { moved.add(node.id); if (node.type === 'frame') { node.x += dx; node.y += dy; } }
        for (const g of p.guides) if (g.frame && moved.has(g.frame)) g.pos += g.axis === 'x' ? dx : dy;
        n.x = op.x; n.y = op.y; n.w = op.w; n.h = op.h; return;
      }
      for (const { node } of walk(n.children)) if (node.type === 'frame') { node.x = op.x + (node.x - b.x0) * sx; node.y = op.y + (node.y - b.y0) * sy; node.w *= sx; node.h *= sy; } // a group scales what is in it
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} set to ${formatLength(op.w, doc.units, { withUnit: true })} by ${formatLength(op.h, doc.units, { withUnit: true })} at ${formatLength(op.x, doc.units)}, ${formatLength(op.y, doc.units)}`,
    targets: (op, doc) => deep(pageOf(doc, op.page), [op.id]),
  },
  rename_node: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (!find(p, op.id)) throw new Error('That layer is not on this page.'); const name = String(op.name ?? '').trim(); if (!name) throw new Error('A layer needs a name.'); return { op: 'rename_node', page: op.page, id: op.id, name: name.slice(0, 80) }; },
    apply(doc, op) { find(pageOf(doc, op.page), op.id).node.name = op.name; },
    say: (op, doc) => `${find(pageOf(doc, op.page), op.id).node.name} renamed ${op.name}`,
    targets: (op) => [op.id],
  },
  show_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'show_nodes', page: op.page, ids: idsOk(p, op.ids), hidden: !!op.hidden }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) { const n = find(p, id).node; if (op.hidden) n.hidden = true; else delete n.hidden; } },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} ${op.hidden ? 'hidden' : 'shown'}`,
  },
  tag_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); if (op.tag !== null && !TAGS.includes(op.tag)) throw new Error(`A colour tag is one of ${TAGS.join(', ')}, or none.`); return { op: 'tag_nodes', page: op.page, ids: idsOk(p, op.ids), tag: op.tag }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) { const n = find(p, id).node; if (op.tag) n.tag = op.tag; else delete n.tag; } },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} ${op.tag ? `tagged ${op.tag}` : 'untagged'}`,
  },
  lock_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'lock_nodes', page: op.page, ids: idsOk(p, op.ids) }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) find(p, id).node.locked = true; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} locked`,
  },
  unlock_nodes: {
    by: ['person'],
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'unlock_nodes', page: op.page, ids: idsOk(p, op.ids) }; },
    apply(doc, op) { const p = pageOf(doc, op.page); for (const id of op.ids) delete find(p, id).node.locked; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} unlocked`,
  },
  remove_nodes: {
    clean(op, doc) { const p = pageOf(doc, op.page); return { op: 'remove_nodes', page: op.page, ids: topOnly(p, idsOk(p, op.ids)) }; },
    apply(doc, op) {
      const p = pageOf(doc, op.page), gone = new Set();
      for (const id of op.ids) { const f = find(p, id); if (!f) continue; for (const { node } of walk([f.node])) gone.add(node.id); f.list.splice(f.index, 1); }
      p.guides = p.guides.filter((g) => !(g.frame && gone.has(g.frame)));
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} deleted`,
    targets: (op, doc) => deep(pageOf(doc, op.page), op.ids),
  },
  reorder_node: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f) throw new Error('That layer is not on this page.');
      const parent = op.parent ?? null;
      if (parent !== null) { const t = find(p, parent); if (!t) throw new Error('That layer is not on this page.'); if ([...walk([f.node])].some(({ node }) => node.id === parent)) throw new Error('A layer cannot go inside itself.'); if (isLocked(p, parent)) throw new Error(`${t.node.name} is locked. Unlock it first.`); }
      const n = (parent === null ? p.nodes : find(p, parent).node.children).filter((x) => x.id !== op.id).length;
      if (!Number.isInteger(op.index) || op.index < 0 || op.index > n) throw new Error('That place in the layers list does not exist.');
      return { op: 'reorder_node', page: op.page, id: op.id, parent, index: op.index };
    },
    apply(doc, op) { const p = pageOf(doc, op.page), f = find(p, op.id); f.list.splice(f.index, 1); (op.parent === null ? p.nodes : find(p, op.parent).node.children).splice(op.index, 0, f.node); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} moved in the layers`,
    targets: (op) => [op.id],
  },
  group_nodes: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), parents = new Set(ids.map((id) => (find(p, id).parent || { id: null }).id));
      if (parents.size !== 1) throw new Error('Only layers side by side in one list can be grouped.');
      let n = 1; const names = new Set([...walk(p.nodes)].map(({ node }) => node.name)); while (names.has(`Group ${n}`)) n++;
      return { op: 'group_nodes', page: op.page, ids, id: ctx.newId('gr'), name: String(op.name ?? '').trim().slice(0, 80) || `Group ${n}` };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page), list = find(p, op.ids[0]).list, idx = Math.max(...op.ids.map((id) => list.findIndex((x) => x.id === id)));
      const kids = list.filter((x) => op.ids.includes(x.id)), g = { id: op.id, type: 'group', name: op.name, children: kids };
      list.splice(idx + 1, 0, g); for (let i = list.length - 1; i >= 0; i--) if (op.ids.includes(list[i].id)) list.splice(i, 1);
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} grouped as ${op.name}`,
    targets: (op, doc) => deep(pageOf(doc, op.page), op.ids),
  },
  ungroup: {
    clean(op, doc) { const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'group') throw new Error('Only a group can be ungrouped.'); return { op: 'ungroup', page: op.page, id: op.id }; },
    apply(doc, op) { const f = find(pageOf(doc, op.page), op.id); f.list.splice(f.index, 1, ...f.node.children); },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])} ungrouped`,
    targets: (op) => [op.id],
  },
  duplicate_nodes: {
    clean(op, doc, ctx) {
      const p = pageOf(doc, op.page), ids = topOnly(p, idsOk(p, op.ids)), dx = finite(op.dx ?? 0, 'A move'), dy = finite(op.dy ?? 0, 'A move'), map = {};
      for (const id of ids) for (const { node } of walk([find(p, id).node])) map[node.id] = ctx.newId(node.type === 'group' ? 'gr' : 'f');
      return { op: 'duplicate_nodes', page: op.page, ids, dx, dy, map };
    },
    apply(doc, op) {
      const p = pageOf(doc, op.page);
      const copy = (n) => { const c = { ...n, id: op.map[n.id], children: (n.children || []).map(copy) }; delete c.locked; if (c.type === 'frame') { c.x += op.dx; c.y += op.dy; } return c; };
      for (const id of op.ids) { const f = find(p, id); f.list.splice(find(p, id).index + 1, 0, copy(f.node)); }
      for (const g of [...p.guides]) if (g.frame && op.map[g.frame]) p.guides.push({ ...g, id: `${g.id}_${op.map[g.frame]}`, frame: op.map[g.frame], pos: g.pos + (g.axis === 'x' ? op.dx : op.dy), locked: undefined });
    },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), op.ids)} duplicated`,
  },
  set_layout_grids: {
    clean(op, doc) {
      const p = pageOf(doc, op.page), f = find(p, op.id); if (!f || f.node.type !== 'frame') throw new Error('Layout grids belong to a frame.');
      if (!Array.isArray(op.grids) || op.grids.length > 8) throw new Error('A frame takes up to 8 layout grids.');
      const grids = op.grids.map((g) => {
        if (!['columns', 'rows', 'square'].includes(g.kind)) throw new Error('A layout grid is columns, rows or square.');
        if (g.kind === 'square') { const size = finite(g.size, 'A grid size'); if (!(size > 0)) throw new Error('A grid size has to be above zero.'); return { kind: 'square', size }; }
        if (!Number.isInteger(g.count) || g.count < 1 || g.count > 100) throw new Error('A layout grid has 1 to 100 columns or rows.');
        const gutter = finite(g.gutter ?? 0, 'A gutter'), margin = finite(g.margin ?? 0, 'A margin'); if (gutter < 0 || margin < 0) throw new Error('Gutters and margins cannot be negative.');
        return { kind: g.kind, count: g.count, gutter, margin };
      });
      return { op: 'set_layout_grids', page: op.page, id: op.id, grids };
    },
    apply(doc, op) { const n = find(pageOf(doc, op.page), op.id).node; if (op.grids.length) n.grids = op.grids; else delete n.grids; },
    say: (op, doc) => `${namesOf(pageOf(doc, op.page), [op.id])}: ${op.grids.length ? op.grids.map((g) => (g.kind === 'square' ? `a ${formatLength(g.size, doc.units, { withUnit: true })} grid` : `${g.count} ${g.kind}`)).join(' and ') : 'no layout grid'}`,
    targets: (op) => [op.id],
  },
}, {
  locked: (doc, id) => doc.pages.some((p) => p.guides.some((g) => g.id === id && g.locked) || isLocked(p, id)),
  label: (doc, id) => { for (const p of doc.pages) { const f = find(p, id); if (f) return f.node.name; } try { return guideWords(doc, guideOf(doc, id).guide); } catch (_) { return id; } },
});

/** Apply ops as `actor` ('person' from the UI). Returns { doc, steps, log } or throws an OpError with a plain message; `doc` is untouched. */
export const act = (doc, ops, actor = 'person') => applyOps(OPS, doc, ops, { actor });
export const tryAct = (doc, ops, actor = 'person') => tryOps(OPS, doc, ops, { actor });

/** The drawing as a file: stable key order, one guide per line. */
export const toFile = (doc) => stringify(doc, { lines: ['guides', 'nodes'] }) + '\n';

/** A drawing from a file, or an Error with a plain sentence. Missing pieces of an older or hand-made file are filled in. */
export function fromFile(text) {
  const d = readFile(text, FILE);
  if (!Array.isArray(d.pages) || !d.pages.length) throw new Error('This drawing is damaged: it has no pages.');
  if (!isUnit(d.units)) throw new Error(`This drawing is damaged: "${d.units}" is not a unit.`);
  for (const p of d.pages) {
    if (typeof p.id !== 'string') throw new Error('This drawing is damaged: a page has no id.');
    p.name = String(p.name || 'Page'); p.guides = Array.isArray(p.guides) ? p.guides : []; p.nodes = Array.isArray(p.nodes) ? p.nodes : [];
    for (const { node } of walk(p.nodes)) { if (typeof node.id !== 'string' || !['frame', 'group'].includes(node.type)) throw new Error(`This drawing is damaged: layer ${node.id ?? '?'} is not a frame or a group.`); node.children = Array.isArray(node.children) ? node.children : []; if (node.type === 'frame' && ![node.x, node.y, node.w, node.h].every(Number.isFinite)) throw new Error(`This drawing is damaged: frame ${node.name || node.id} has no size.`); }
    for (const g of p.guides) if (typeof g.id !== 'string' || (g.axis !== 'x' && g.axis !== 'y') || !Number.isFinite(g.pos)) throw new Error(`This drawing is damaged: guide ${g.id ?? '?'} is not a guide.`);
  }
  d.grid = { ...GRID_DEFAULT, ...(d.grid || {}) };
  return d;
}
