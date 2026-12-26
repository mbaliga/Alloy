// The Alloy Draft document and the only way it changes: typed ops on the shared document base (packages/doc), each checked, applied
// all or nothing, logged in a sentence and undoable. A model, the rules or the person all go through the same ops; locks hold for all.
//
// v1 of the format holds what the canvas needs: the unit, the grid and pages with their guides. Frames, layers and shapes come in the
// next Draft items and add to it; the file stays one JSON file with one guide per line, so a change to a guide is one line in git.
import { defineOps, applyOps, tryOps, newId, stringify, readFile } from '../../packages/doc/src/index.js';
import { isUnit, formatLength, UNIT_NAMES } from './units.js';

export const FORMAT = 'alloy-draft', VERSION = 1;
const FILE = { format: FORMAT, version: VERSION, name: 'Alloy Draft', thing: 'drawing' };
/** The largest coordinate a guide or grid may have: a kilometre either way. Beyond it a typo is likelier than a drawing. */
export const LIMIT = 1e6;
export const GRID_DEFAULT = Object.freeze({ size: 10, every: 5, show: true, snap: true });

export function newDoc({ name = 'Untitled', units = 'mm' } = {}) {
  const page = { id: newId('pg'), name: 'Page 1', guides: [] };
  return { format: FORMAT, version: VERSION, id: newId('d'), name, units, grid: { ...GRID_DEFAULT }, pages: [page] };
}

const pageOf = (doc, id) => { const p = doc.pages.find((q) => q.id === id); if (!p) throw new Error('That page is not in this drawing.'); return p; };
const guideOf = (doc, id) => { for (const p of doc.pages) { const g = p.guides.find((q) => q.id === id); if (g) return { page: p, guide: g }; } throw new Error('That guide is not in this drawing.'); };
const finite = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} has to be a number.`); if (Math.abs(v) > LIMIT) throw new Error(`${what} is more than a kilometre from the origin.`); return v; };
const axisOk = (a) => { if (a !== 'x' && a !== 'y') throw new Error('A guide runs down (x) or across (y).'); return a; };
const where = (doc, g) => `${g.axis === 'x' ? 'x' : 'y'} = ${formatLength(g.pos, doc.units, { withUnit: true })}`;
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
    apply(doc, op) { const p = { id: op.id, name: op.name, guides: [] }, i = op.after ? doc.pages.findIndex((q) => q.id === op.after) + 1 : doc.pages.length; doc.pages.splice(i, 0, p); },
    say: (op) => `${op.name} added`,
  },
  rename_page: {
    clean(op, doc) { pageOf(doc, op.id); const name = String(op.name ?? '').trim(); if (!name) throw new Error('A page needs a name.'); return { op: 'rename_page', id: op.id, name: name.slice(0, 80) }; },
    apply(doc, op) { pageOf(doc, op.id).name = op.name; },
    say: (op, doc) => `${pageOf(doc, op.id).name} renamed ${op.name}`,
  },
  remove_page: {
    clean(op, doc) { pageOf(doc, op.id); if (doc.pages.length < 2) throw new Error('A drawing keeps at least one page.'); if (pageOf(doc, op.id).guides.some((g) => g.locked)) throw new Error('This page has locked guides. Unlock them first.'); return { op: 'remove_page', id: op.id }; },
    apply(doc, op) { doc.pages = doc.pages.filter((p) => p.id !== op.id); },
    say: (op, doc) => `${pageOf(doc, op.id).name} removed`,
  },
  add_guide: {
    clean(op, doc, ctx) { pageOf(doc, op.page); return { op: 'add_guide', page: op.page, id: ctx.newId('g'), axis: axisOk(op.axis), pos: finite(op.pos, 'A guide position') }; },
    apply(doc, op) { pageOf(doc, op.page).guides.push({ id: op.id, axis: op.axis, pos: op.pos }); },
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
}, {
  locked: (doc, id) => doc.pages.some((p) => p.guides.some((g) => g.id === id && g.locked)),
  label: (doc, id) => { try { return guideWords(doc, guideOf(doc, id).guide); } catch (_) { return id; } },
});

/** Apply ops as `actor` ('person' from the UI). Returns { doc, steps, log } or throws an OpError with a plain message; `doc` is untouched. */
export const act = (doc, ops, actor = 'person') => applyOps(OPS, doc, ops, { actor });
export const tryAct = (doc, ops, actor = 'person') => tryOps(OPS, doc, ops, { actor });

/** The drawing as a file: stable key order, one guide per line. */
export const toFile = (doc) => stringify(doc, { lines: ['guides'] }) + '\n';

/** A drawing from a file, or an Error with a plain sentence. Missing pieces of an older or hand-made file are filled in. */
export function fromFile(text) {
  const d = readFile(text, FILE);
  if (!Array.isArray(d.pages) || !d.pages.length) throw new Error('This drawing is damaged: it has no pages.');
  if (!isUnit(d.units)) throw new Error(`This drawing is damaged: "${d.units}" is not a unit.`);
  for (const p of d.pages) {
    if (typeof p.id !== 'string') throw new Error('This drawing is damaged: a page has no id.');
    p.name = String(p.name || 'Page'); p.guides = Array.isArray(p.guides) ? p.guides : [];
    for (const g of p.guides) if (typeof g.id !== 'string' || (g.axis !== 'x' && g.axis !== 'y') || !Number.isFinite(g.pos)) throw new Error(`This drawing is damaged: guide ${g.id ?? '?'} is not a guide.`);
  }
  d.grid = { ...GRID_DEFAULT, ...(d.grid || {}) };
  return d;
}
