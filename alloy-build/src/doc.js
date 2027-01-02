// The building document: typed, versioned JSON in millimetres. Nothing edits geometry directly. The tools, the panels and the model all
// send the ops in applyOps below, which validate, respect locks and return a new document (so every step can be undone).
import { makeScope, checkSyntax, ExprError } from '../../packages/core/src/expr.js';
import { ccw, tidy, area, crossesItself, dist, len, sub, add, unit, left, along, dot, cross, meet, onSegment, mul, rot, inside } from './geom.js';
import { pathOf } from './path.js';
import { zoneAt } from './sun.js';
import { pinNames, wallMarks, followNames, relearnNames, carryNames, wallsRound, openSides } from './names.js';
import { splitWall, cutWall, trimWalls, healWalls, joinWalls as joinTwo, slice } from './edits.js';
import { landOp, LAND_OPS } from './land.js';
import { misnamed } from './cities.js';
import { readSite } from '../../packages/site/src/index.js';

export const APP = 'alloy-build', VERSION = 3;
export const clone = (d) => JSON.parse(JSON.stringify(d));
export class OpError extends Error {}
const fail = (m) => { throw new OpError(m); };
/** What is wrong with a formula, in plain words. */
export function plainExpr(e) {
  const m = String(e.message), q = /"([^]*)"/.exec(m)?.[1], name = /"([^"]*)"/.exec(m)?.[1]; if (/no parameter called|^unknown parameter/.test(m)) return `There is no parameter called "${name}"${/: did you mean "[^"]*"\?$/.exec(m)?.[0] || ''}`; if (/cycle|from itself/.test(m)) return `"${name}" depends on itself`;
  if (/no function called|^unknown function/.test(m)) return `There is no function called "${name ?? m.slice(17)}"`; if (/finite|come to a number/.test(m)) return `"${q}" does not come out as a number`; return q ? `"${/ in "([^]*)"$/.exec(m)?.[1] ?? q}" is not a size or a formula` : 'A size cannot be blank here';
}

const N = (def, tip, more = {}) => ({ kind: 'num', def, tip, ...more });
const E = (opts, def, tip) => ({ kind: 'enum', opts, def, tip });
export const MATERIALS = {
  plaster: { label: 'Plastered masonry', color: '#e9e6df', hatch: [[45, 1.6]] },
  brick: { label: 'Brick', color: '#c08a72', hatch: [[45, 1.1]] },
  concrete: { label: 'Concrete', color: '#c4c8c9', hatch: [[45, 0.9], [135, 2.7]] },
  stone: { label: 'Stone', color: '#b9b0a0', hatch: [[30, 1.8], [120, 3.2]] },
  timber: { label: 'Timber', color: '#c3a27c', hatch: [[0, 0.8]] },
  tile: { label: 'Roof tile', color: '#b5745a', hatch: [[45, 1.3]] },
  metal: { label: 'Metal', color: '#9aa7ad', hatch: [[135, 0.6]] },
  glass: { label: 'Glass', color: '#a9cbd6', hatch: [] },
  render: { label: 'Render or plaster', color: '#e9e6df', hatch: [[45, 0.5]] },
  block: { label: 'Lightweight block', color: '#d5d6d2', hatch: [[45, 1.4], [135, 1.4]] },
  insulation: { label: 'Insulation', color: '#e8d9a0', hatch: [[60, 0.9], [120, 0.9]] },
  board: { label: 'Board', color: '#dfd8cc', hatch: [] },
  air: { label: 'Air gap', color: '#ffffff', hatch: [] },
};
/** Ready wall build-ups, outside first. A document copies the ones it uses, so they can be changed there. */
export const BUILDS = {
  brick: { name: 'Plastered brick', layers: [['render', 15], ['brick', 230], ['render', 12]] },
  block: { name: 'Plastered block', layers: [['render', 15], ['block', 200], ['render', 12]] },
  cavity: { name: 'Insulated cavity', layers: [['brick', 110], ['air', 50], ['insulation', 50], ['block', 100], ['render', 12]] },
  timber: { name: 'Timber frame', layers: [['timber', 20], ['air', 25], ['board', 12], ['insulation', 140], ['board', 13]] },
  concrete: { name: 'Insulated concrete', layers: [['render', 10], ['insulation', 60], ['concrete', 160], ['render', 10]] },
  partition: { name: 'Stud partition', layers: [['board', 13], ['insulation', 70], ['board', 13]] },
};
const MAT = (def) => ({ kind: 'enum', opts: Object.keys(MATERIALS), def, tip: 'What it is made of. Sets the colour, the hatch and the IFC material' });

/** Every kind of element and its fields. Sizes take a number in mm or a formula using the document's parameters. */
export const TYPES = {
  wall: { label: 'Wall', pre: 'w', desc: 'A wall along its centre line from a to b, straight or curved, upright or leaning, solid or glass', fields: {
    level: { kind: 'level' }, a: { kind: 'pt' }, b: { kind: 'pt' },
    kind: { ...E(['solid', 'curtain'], 'solid', 'curtain = a glass wall in a frame'), also: ['gap', 'open'] },
    build: { kind: 'build', tip: 'A wall type made of layers. It then sets the thickness and the materials. Blank = one material', show: (e) => e.kind !== 'curtain' },
    t: N(230, 'Thickness', { show: (e) => !e.build }), h: N('', 'Height. Blank = up to the next floor', { opt: true }), h2: N('', 'Height at the far end (b), for a sloping top. Blank = level', { opt: true, show: (e) => !e.bow }),
    bow: N(0, 'How far the middle bows out from a straight line, to the left when positive. 0 = straight', { any: true }), lean: N(0, 'Leans to its left by this many degrees. 0 = upright', { any: true, unit: '°', show: (e) => !e.bow }),
    bay: N(1200, 'Frame spacing of a glass wall', { show: (e) => e.kind === 'curtain' }), row: N(0, 'Height between cross bars of a glass wall. 0 = none', { zero: true, show: (e) => e.kind === 'curtain' }),
    flip: E(['no', 'yes'], 'no', 'yes = the first layer goes on the other side'), out: { ...E(['', 'left', 'right'], '', 'The side its first layer faces. Alloy keeps it: the open air, as last seen'), own: true }, base: N(0, 'Starts this far above the floor', { any: true }), mat: MAT('plaster') } },
  door: { label: 'Door', pre: 'd', host: true, desc: 'A door in a wall', fields: {
    wall: { kind: 'wall' }, at: N(0, 'Centre, measured along the wall from its start'), w: N(900, 'Width'), h: N(2100, 'Height'),
    kind: E(['swing', 'double', 'sliding', 'opening'], 'swing', 'opening = no door leaf'), hinge: E(['start', 'end'], 'start', 'Which end of the wall the hinge is nearer to'), side: E(['left', 'right'], 'left', 'Which side of the wall it opens to, looking from the wall\'s start'), mat: MAT('timber') } },
  window: { label: 'Window', pre: 'n', host: true, desc: 'A window in a wall', fields: {
    wall: { kind: 'wall' }, at: N(0, 'Centre, measured along the wall from its start'), w: N(1500, 'Width'), h: N(1200, 'Height'), sill: N(900, 'Sill above the floor', { zero: true }), mat: MAT('metal') } },
  slab: { label: 'Floor', pre: 's', desc: 'A floor. Its top is the level it belongs to', fields: {
    level: { kind: 'level' }, pts: { kind: 'pts', auto: true, tip: 'Blank = follows the outside of the walls' }, t: N(150, 'Thickness'), drop: N(0, 'Lowers the floor', { any: true }), mat: MAT('concrete') } },
  roof: { label: 'Roof', pre: 'r', desc: 'A roof on top of a level\'s walls', fields: {
    level: { kind: 'level', tip: 'The level whose walls carry it' }, pts: { kind: 'pts', auto: true, tip: 'Blank = follows the outside of the walls' },
    kind: E(['flat', 'gable', 'hip', 'shed'], 'gable'), pitch: N(25, 'Slope in degrees', { unit: '°', show: (e) => e.kind !== 'flat' }), overhang: N(500, 'Past the outside of the walls', { zero: true }), t: N(150, 'Thickness'),
    parapet: N(0, 'Parapet above a flat roof. 0 = none', { zero: true, show: (e) => e.kind === 'flat' }),
    dir: N('', 'Direction of the ridge (gable) or of the fall (shed), in degrees from +X. Blank = along the longer side', { opt: true, any: true, unit: '°', show: (e) => e.kind === 'gable' || e.kind === 'shed' }), mat: MAT('tile') } },
  stair: { label: 'Stair', pre: 't', desc: 'A stair up to the next level. It cuts its own opening in the floor above', fields: {
    level: { kind: 'level' }, at: { kind: 'pt', tip: 'Middle of the first riser' }, dir: N(0, 'Direction of climb in degrees from +X', { any: true, unit: '°' }), w: N(1000, 'Width of a flight'),
    kind: E(['straight', 'corner', 'dogleg', 'well'], 'straight', 'corner = two flights with a quarter landing (L-shaped), dogleg = two flights back to back with a half landing, well = three flights round an open well (U-shaped)'), turn: { ...E(['left', 'right'], 'left', 'Which way it turns, going up'), show: (e) => e.kind !== 'straight' },
    first: N('', 'Risers before the first landing. Blank = shared evenly', { opt: true, unit: '×', show: (e) => e.kind !== 'straight' }), middle: N('', 'Risers in the middle flight. Blank = a short one', { opt: true, unit: '×', show: (e) => e.kind === 'well' }), tread: N(270, 'Going'), riser: N(175, 'Largest riser. The real one divides the height evenly'), rail: E(['none', 'left', 'right', 'both'], 'none', 'Which sides have a railing, going up'), mat: MAT('concrete') } },
  column: { label: 'Column', pre: 'c', desc: 'A column', fields: {
    level: { kind: 'level' }, at: { kind: 'pt' }, w: N(300, 'Width'), d: N(300, 'Depth'), shape: E(['rect', 'round'], 'rect'), dir: N(0, 'Turned by, in degrees', { any: true, unit: '°' }), h: N('', 'Height. Blank = up to the next floor', { opt: true }), mat: MAT('concrete') } },
  volume: { label: 'Volume', pre: 'v', desc: 'A free shape with an outline and a height, or one that cuts everything it touches', fields: {
    level: { kind: 'level' }, pts: { kind: 'pts' }, z: N(0, 'Bottom above the level', { any: true }), h: N(3000, 'Height'), mode: E(['add', 'cut'], 'add', 'cut = carves it out of everything it touches'), mat: MAT('plaster') } },
  railing: { label: 'Railing', pre: 'g', desc: 'A railing along a line, or round the opening a stair makes in the floor above', fields: {
    level: { kind: 'level' }, pts: { kind: 'path', tip: 'Its line, two or more points' }, around: { kind: 'stair', tip: 'A stair id: the railing follows the open sides of its opening on the level above, and needs no pts' },
    h: N(1100, 'Height'), kind: E(['bars', 'glass', 'cable'], 'bars'), base: N(0, 'Starts this far above the floor', { any: true }), mat: MAT('metal') } },
  dormer: { label: 'Dormer', pre: 'y', desc: 'A dormer on a pitched roof, facing down the slope', fields: {
    roof: { kind: 'roof' }, at: { kind: 'pt', tip: 'Middle of its front on plan' }, w: N(1800, 'Width'), h: N(1500, 'Height of its front above the roof'),
    kind: E(['gable', 'shed'], 'gable'), pitch: N(30, 'Slope of its own roof in degrees', { unit: '°', show: (e) => e.kind === 'gable' }), win: E(['yes', 'no'], 'yes', 'A window in its front'), mat: MAT('plaster') } },
  repeat: { label: 'Repeat', pre: 'x', desc: 'Live copies of other elements at a regular step. Change the original and every copy follows', fields: {
    ids: { kind: 'ids', tip: 'The elements to repeat. Doors and windows of a repeated wall come along' }, n: N(3, 'How many in all, with the original', { unit: '×' }), dx: N(0, 'Step to the right', { any: true }), dy: N(0, 'Step up the plan', { any: true }),
    n2: N(1, 'Rows, for a grid', { unit: '×' }), dx2: N(0, 'Row step to the right', { any: true }), dy2: N(0, 'Row step up the plan', { any: true }), turn: N(0, 'Each copy turned by this many degrees more', { any: true, unit: '°' }), about: { kind: 'ptopt', tip: 'The point it turns about' } } },
};

/** Where a building is in feet and inches, a new part starts at a size people there use: an 8" wall, a 3'-0" × 6'-8" door. In mm. */
const IN = 25.4, FEET = { wall: { t: 8 * IN, bay: 48 * IN }, door: { w: 36 * IN, h: 80 * IN }, window: { w: 60 * IN, h: 48 * IN, sill: 36 * IN }, slab: { t: 6 * IN }, roof: { overhang: 18 * IN, t: 6 * IN }, stair: { w: 42 * IN, tread: 11 * IN, riser: 7 * IN }, column: { w: 12 * IN, d: 12 * IN }, volume: { h: 120 * IN }, railing: { h: 42 * IN }, dormer: { w: 72 * IN, h: 60 * IN } };
/** What a field of a new part starts at in a building of these units. */
export const defOf = (type, k, units) => (units === 'ft' && FEET[type]?.[k]) || TYPES[type].fields[k].def;
/** The other usual sizes: a wall inside, a glass wall, floor to floor. */
export const usualOf = (units) => (units === 'ft' ? { inner: 4.5 * IN, glass: 4 * IN, storey: 120 * IN } : { inner: 115, glass: 100, storey: 3000 });
/** What a part is called where nobody gave it a name: w3 is Wall 3. */
export const plainName = (type, id) => { const n = /^[a-z]+(\d+)$/i.exec(id || ''); return `${type === 'wall' && /^e\d/.test(id) ? 'Open side' : TYPES[type]?.label || 'Part'}${n ? ` ${n[1]}` : /~/.test(id || '') ? ' copy' : ` ${id}`}`; };
export const partName = (e) => e.name || plainName(e.type, e.id);
/** Inside a sentence: wall 3, or the name somebody gave it. */
export const inLine = (e) => e.name || plainName(e.type, e.id).replace(/^\w/, (c) => c.toLowerCase());
/** Said when a new longitude brings its own clock along. */
export const zoneWords = (site) => `Hours from UTC are now ${site.tz}, by the longitude and without summer time. Change them if the clocks there differ`;
/** A building's own id. It never changes, so what is exported keeps its ids whatever the building is called. */
export const newUid = () => [...globalThis.crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
export function emptyDoc(name = 'Untitled') {
  return {
    app: APP, v: VERSION, uid: newUid(), name, units: 'm', params: [],
    site: { place: 'Hyderabad', lat: 17.385, lon: 78.487, tz: 5.5, north: 0, ground: 0 }, // ground: height of the ground outside, against level 0
    levels: [{ id: 'L0', name: 'Ground', elev: 0, height: 3000 }],
    elements: [], rooms: [], builds: [], underlays: [], land: null, targets: { habitable: 9.5, kitchen: 5, glazing: 0.1 },
  };
}
/** What a file must hold for anything to be drawn from it. Refused here, before it takes the place of another building. */
function sound(d) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v), at = (v) => Array.isArray(v) && v.length === 2 && v.every(num), known = new Set(), obj = (x) => x && typeof x === 'object';
  for (const l of d.levels) { if (!obj(l) || !l.id || !num(l.elev)) fail(`Level "${l?.name || l?.id || '?'}" has no height above the ground in the file`); known.add(l.id); l.name = String(l.name || l.id); if (!(num(l.height) && l.height > 0)) l.height = 3000; }
  for (const l of sortedLevels(d)) l.name = ownName(d.levels.filter((x) => x !== l && x.elev < l.elev), l.name);
  for (const r of d.rooms) { const n = r?.name || r?.id || '?'; if (!obj(r) || !at(r.at)) fail(`The room "${n}" has no position in the file`); if (r.walls && !Array.isArray(r.walls)) delete r.walls; r.name = String(r.name ?? ''); if (!USES.includes(r.use)) r.use = 'other'; }
  for (const p of d.params) if (!obj(p) || !/^[A-Za-z_]\w*$/.test(p.name || '') || p.expr == null) fail(`The parameter "${p?.name || '?'}" in the file has no name or no size`); else p.expr = String(p.expr);
  for (const b of d.builds) { if (!obj(b) || !b.id || !Array.isArray(b.layers) || !b.layers.length || !b.layers.every((l) => MATERIALS[l?.mat] && num(l.t) && l.t > 0)) fail(`The wall type "${b?.name || b?.id || '?'}" in the file has no sound layers`); b.name = String(b.name || b.id); }
  for (const u of d.underlays) { if (!obj(u) || !u.id) fail('A drawing in the file has no id'); if (!known.has(u.level)) u.level = d.levels[0].id; if (!at(u.at)) u.at = [0, 0]; if (!(num(u.scale) && u.scale > 0)) u.scale = 1; if (!num(u.turn)) u.turn = 0; if (!num(u.fade)) u.fade = 0.5; if (!Array.isArray(u.off)) u.off = []; }
  const fix = (o, was) => { for (const k of Object.keys(was)) if (typeof was[k] === 'number' && !num(o[k])) o[k] = was[k]; }, e = emptyDoc(); fix(d.site, e.site); fix(d.targets, e.targets); if (!['m', 'mm', 'ft'].includes(d.units)) d.units = 'm'; for (const x of d.elements) if (!obj(x) || x.id == null) fail('A part in the file has no id');
}
/** The night sky a site has until somebody sets it: a usual haze for Hyderabad, between its clear and its hazy season (Kaskaoutis et al. 2009: 0.46 and 0.65), and the sky of a city. Not a reading. */
export const SKY_START = { haze: 0.45, mag: 18.5 };
/** Any saved file brought up to this version, or a plain error. Never changes its input. */
export function migrate(d) { try { return upToDate(d); } catch (e) { if (e instanceof ExprError) fail(`${plainExpr(e).replace(/: did you mean.*/, '')}, and the file uses it`); throw e; } }
function upToDate(d) {
  if (!d || typeof d !== 'object' || d.app !== APP) fail('This is not an Alloy Build file');
  if (!(d.v <= VERSION)) fail('This file was made by a newer Alloy Build');
  const e = emptyDoc(), out = { ...e, ...clone(d) }, at0 = d.site || {};
  if (d.land) try { out.land = readSite(d.land); } catch (e) { fail(e.message); }
  const T = out.land?.terrain[0], by = T && !out.land.frame && /, moved by (-?[\d.]+), (-?[\d.]+), (-?[\d.]+) m$/.exec(T.source); if (by) { T.source = T.source.slice(0, by.index); out.land.frame = { epsg: 0, e: -by[1] || 0, n: -by[2] || 0, north: 0, height: -by[3] || 0, datum: '', unread: true }; } // where the survey went, from when that was only said in words
  out.uid = String(d.uid || d.name || 'Untitled'); // a file from before had only its name: what was exported under it keeps its ids
  out.site = { ...e.site, ...at0 }; if (at0.sure == null && ['lat', 'lon'].some((k) => Number.isFinite(at0[k]) && at0[k] !== e.site[k])) out.site.sure = true; /* a file from before with a place of its own */ if (misnamed(out.site)) delete out.site.sure; /* or with a name that was never where its sun is */ out.targets = { ...e.targets, ...(d.targets || {}) };
  if (!Array.isArray(out.levels) || !out.levels.length) out.levels = e.levels;
  for (const k of ['elements', 'rooms', 'params', 'builds', 'underlays']) if (!Array.isArray(out[k])) out[k] = [];
  sound(out);
  const known = new Set(out.levels.map((l) => l.id)), walls = new Set();
  out.elements = out.elements.map((x) => { if (!TYPES[x?.type]) fail(`Unknown element type "${x?.type}" in the file`); return { ...normal(out, x, true), id: String(x.id), ...(x.locked ? { locked: true } : {}), ...(x.name ? { name: String(x.name) } : {}), ...(x.group ? { group: String(x.group) } : {}), ...(x.mark ? { mark: String(x.mark) } : {}) }; });
  for (const x of out.elements) { if (x.type === 'wall') walls.add(x.id); if (x.level != null && !known.has(x.level)) fail(`Element ${x.id} is on a level that is not in the file`); }
  for (const x of out.elements) if (TYPES[x.type].host && !walls.has(x.wall)) fail(`${TYPES[x.type].label} ${x.id} has no wall`);
  for (const x of out.elements) if (x.type === 'dormer' && !out.elements.some((y) => y.id === x.roof && y.type === 'roof')) fail(`Dormer ${x.id} has no roof`);
  out.rooms = out.rooms.map((r) => { if (r.id) retire(out, r.id); return r; }).map((r) => (r.id ? r : { ...r, id: nextRoom(out) })); remark(out);
  trueHeights(out); faceOut(out); out.v = VERSION; return out;
}

/**
 * A line with no wall on it where a room ends all the same: a wall stood there, and the floor, the roof and the area go on to it. 'gap' until the person has said
 * whether they stay, then 'open'. It moves and is copied with the walls round it like a wall, and is never built, drawn or counted as one.
 */
export const isOpen = (e) => e.type === 'wall' && (e.kind === 'gap' || e.kind === 'open');
const isWall = (e) => e.type === 'wall' && !isOpen(e);
export const byId = (d, id) => d.elements.find((e) => e.id === id);
export const levelOf = (d, id) => d.levels.find((l) => l.id === id);
export const sortedLevels = (d) => [...d.levels].sort((a, b) => a.elev - b.elev);
export const nextLevel = (d, id) => { const s = sortedLevels(d), i = s.findIndex((l) => l.id === id); return s[i + 1] || null; };
/** The ground floor: the levels are counted from it. */
export const groundLevel = (d) => { const s = sortedLevels(d); return s[groundAt(s)]; };
/** Floor to floor: up to the next level when there is one. */
export const storeyOf = (d, l) => { const up = nextLevel(d, l.id); return up ? Math.round((up.elev - l.elev) * 1e4) / 1e4 : l.height; };
/** The usual name of a level by where it stands, counted from the ground floor. */
const usualName = (i) => (i < 0 ? `Basement${i < -1 ? ` ${-i}` : ''}` : ['Ground', 'First', 'Second'][i] || `Level ${i}`);
/** Which of the levels, lowest first, is the ground floor: the one that says so, or the one nearest to 0. */
const groundAt = (s) => { const i = s.findIndex((l) => /^ground\b/i.test(l.name)); return i >= 0 ? i : s.reduce((a, l, j) => (Math.abs(l.elev) < Math.abs(s[a].elev) - 0.5 ? j : a), 0); };
const taken = (levels, name) => levels.some((l) => l.name.trim().toLowerCase() === name.trim().toLowerCase());
/** A name no other level has: a number goes behind one that is in use. */
const ownName = (levels, name) => { let n = 1, out = name; while (taken(levels, out)) out = `${name.slice(0, 56)} ${++n}`; return out; };
/**
 * Puts a level in and returns it. where: 'top', 'above' the level `of`, or 'below' the lowest. The levels over a new one go up by its height; between two
 * basements the ones under it go down instead, so the ground floor stays where it is. Levels that carry the usual name of their place take that of the new one.
 */
function addLevel(d, { where = 'top', of, elev, height, name }) {
  const s = sortedLevels(d), zero = groundAt(s), i = where === 'below' ? -1 : where === 'above' ? s.indexOf(of) : s.length - 1, from = s[Math.max(0, i)], tall = height ?? storeyOf(d, from); let z = elev, pos = null;
  if (z == null) {
    const mid = i >= 0 && i < s.length - 1, down = mid && i < zero; pos = where === 'below' ? -1 - zero : i + 1 - zero - (down ? 1 : 0); z = where === 'below' ? from.elev - tall : down ? s[i + 1].elev - tall : from.elev + storeyOf(d, from);
    if (mid) { const move = down ? s.slice(0, i + 1) : s.slice(i + 1).reverse(), step = down ? -1 : 1; for (const l of move) { const at = s.indexOf(l) - zero; l.elev += step * tall; if (l.name === usualName(at) && !taken(d.levels, usualName(at + step))) l.name = usualName(at + step); } }
  }
  if (d.levels.some((l) => Math.abs(l.elev - z) < 1)) fail('There is already a level at that height'); const at = s.filter((l) => l.elev < z).length; if (pos == null) pos = at < s.length && at > 0 ? null : at - zero - (at ? 0 : 1);
  let n = Math.max(s.length, (d.last?.L || 0) + 1); while (d.levels.some((l) => l.id === 'L' + n)) n++; let called = name && ownName(d.levels, String(name).trim().slice(0, 60)); if (!called && pos == null) called = ownName(d.levels, 'Mezzanine'); while (!called) { if (!taken(d.levels, usualName(pos))) called = usualName(pos); else pos += pos < 0 ? -1 : 1; }
  const l = { id: 'L' + n, name: called, elev: Math.round(z * 1e4) / 1e4, height: tall }; d.levels.push(l); retire(d, l.id); return l;
}
/** Before a level goes: the levels that have the usual name of their place. Returns what gives them that of their new one, once `gone` is out and, with `lower`, the ones over it have come down. Where the ground floor goes and nothing comes down to its place, the names stay. */
function usualNames(d) {
  const s = sortedLevels(d), zero = groundAt(s), own = new Set(s.filter((l, i) => l.name === usualName(i - zero))); return (gone, lower) => {
    const i = s.indexOf(gone); if (i === zero && !(lower && i < s.length - 1)) return; const left = sortedLevels(d), z = i < zero ? zero - 1 : zero; for (const l of [...left.slice(z), ...left.slice(0, z).reverse()]) { const n = usualName(left.indexOf(l) - z); if (own.has(l) && !taken(d.levels, n)) l.name = n; } };
}
/** The height a level carries is always the one that is there: only the top level has one of its own. */
const trueHeights = (d) => { for (const l of d.levels) l.height = storeyOf(d, l); };
/** What removing a level does to the others: { by: its height, below, tall: the height the level below then has, above: [levels] }. */
export function levelGone(d, id) { const l = levelOf(d, id), s = sortedLevels(d), i = s.indexOf(l), above = s.slice(i + 1), below = s[i - 1] || null; return { by: storeyOf(d, l), below, above, tall: below && above.length ? above[0].elev - below.elev : below?.height }; }
export const scopeOf = (d) => makeScope(d.params);
/** Numeric value of a field (a formula is evaluated); undefined for a blank optional one. */
export function val(d, e, k, sc = scopeOf(d)) {
  const v = e[k]; if (v === '' || v == null) return undefined;
  return typeof v === 'number' ? v : sc.ev(v);
}

/** The build-up of a wall ({ id, name, layers: [{ mat, t }] }) or null, its thickness, and the line it runs along. */
export const buildOf = (d, e) => (e.build && e.kind !== 'curtain' ? d.builds.find((b) => b.id === e.build) || null : null);
export const wallT = (d, e, sc) => { const b = buildOf(d, e); return b ? b.layers.reduce((s, l) => s + l.t, 0) : val(d, e, 't', sc); };
export const wallPath = (d, e, sc) => pathOf(e.a, e.b, e.bow ? val(d, e, 'bow', sc) : 0);

/** An id nothing here has had before: `last` remembers the highest number given out, so a new window never takes the name of a removed one and versions compare truly. */
function nextId(d, pre) { let n = (d.last?.[pre] || 0) + 1; const used = new Set(d.elements.map((e) => e.id)); while (used.has(pre + n)) n++; d.last = { ...d.last, [pre]: n }; return pre + n; }
const P = (v, k) => { if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) fail(`${k} must be [x, y] in millimetres`); if (v.some((x) => Math.abs(x) >= 1e7)) fail('That is 10 km or more from the plan’s zero point. Keep the building nearer to it'); return [Math.round(v[0] * 100) / 100, Math.round(v[1] * 100) / 100]; };
function outline(v, k) {
  if (!Array.isArray(v) || v.length < 3 || v.length > 400) fail(`${k} needs 3 or more [x, y] points`);
  const p = tidy(ccw(v.map((q) => P(q, k)))); if (p.length < 3 || area(p) < 100) fail(`${k} encloses no area`);
  if (crossesItself(p)) fail(`${k} crosses itself`);
  return p;
}
/** An id that is leaving, or was given by hand: its number counts as used. */
function retire(d, id) { const m = /^([A-Za-z]+)(\d{1,6})$/.exec(id); if (m && +m[2] > (d.last?.[m[1]] || 0)) d.last = { ...d.last, [m[1]]: +m[2] }; }
const nextRoom = (d) => { const n = (d.last?.m || 0) + 1; d.last = { ...d.last, m: n }; return 'm' + n; };

/** The window in the front of a dormer of this size, or null when there is no room for one. */
export const paneOf = (w, h) => (w - 360 > 200 && h - 330 > 200 ? { w: w - 360, h: h - 330, sill: 180 } : null);
const listed = (d, e, sc) => (e.type === 'dormer' ? (e.win === 'yes' && paneOf(val(d, e, 'w', sc), val(d, e, 'h', sc)) ? 'window' : null) : e.type); // which list a part is in
const MARKS = { door: 'D', window: 'W' }, sizeOf = (d, e, sc) => (e.type === 'dormer' ? ['w', 'h'].map((k) => Math.round(paneOf(val(d, e, 'w', sc), val(d, e, 'h', sc))[k])).join('|') + '|dormer' : [val(d, e, 'w', sc), val(d, e, 'h', sc), e.type === 'window' ? val(d, e, 'sill', sc) : e.kind].map((v) => (typeof v === 'number' ? Math.round(v) : v ?? 0)).join('|'));
/**
 * Doors and windows of one size share a mark (D1, W3). A mark belongs to its size for good: a new size gets the next number, a mark that is
 * gone is not given out again, and when every opening of a mark takes one new size, the mark goes with them. `was` is the building before.
 */
function remark(d, was = null) {
  for (const [type, pre] of Object.entries(MARKS)) {
    const groups = new Map(), sc = scopeOf(d), got = new Map(), used = new Set(), give = (k, m) => { got.set(k, m); used.add(m); };
    for (const e of d.elements) if (listed(d, e, sc) === type) { if (e.mark) retire(d, e.mark); const k = sizeOf(d, e, sc); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); } if (!groups.size) continue;
    if (was) { const s0 = scopeOf(was); for (const e of was.elements) if (listed(was, e, s0) === type && e.mark && !used.has(e.mark)) { const k = sizeOf(was, e, s0); if (groups.has(k) && !got.has(k)) give(k, e.mark); } }
    for (const [k, l] of groups) if (!got.has(k)) { const m = l.map((e) => e.mark).find((x) => x && !used.has(x)); if (m) give(k, m); }
    const left = [...groups].filter(([k]) => !got.has(k)); if (!was) left.sort((a, b) => b[1].length - a[1].length); // a file from before: the most used size first, as its lists had it
    for (const [k] of left) { const n = (d.last?.[pre] || 0) + 1; d.last = { ...d.last, [pre]: n }; give(k, pre + n); }
    for (const [k, l] of groups) for (const e of l) if (e.mark !== got.get(k)) e.mark = got.get(k);
  }
}
/** A wall is a kilometre long at most, and a glass one has a frame that can be drawn. One that was so already stays. */
function tooLong(d, e, was, sc) {
  const L = dist(e.a, e.b), grid = (x, l, s) => { const n = l / Math.max(1, val(d, x, 'bay', s)), up = val(d, x, 'row', s); return n * (1 + (up > 0 ? (x.h ? val(d, x, 'h', s) : 3000) / up : 0)); }; if (L > 1e6 && !(was && dist(was.a, was.b) >= L - 1)) fail('A wall can be a kilometre long at most');
  if (e.kind !== 'curtain') return; const n = grid(e, L, sc); if (n <= 400) return; let old = 0; try { old = was?.kind === 'curtain' ? grid(was, dist(was.a, was.b), sc) : 0; } catch (_) { /* it had a parameter that is gone */ } if (n > old + 1) fail(`A glass wall ${Math.round(L)} mm long needs a wider frame. Make it ${Math.ceil(L * (1 + (val(d, e, 'row', sc) > 0 ? 3000 / val(d, e, 'row', sc) : 0)) / 400 / 100) * 100} mm or more, or the wall shorter`);
}
const tooBowed = (L) => `This wall can bow out by ${Math.floor(L / 2)} mm at most, a half circle`;
/** Checked and completed fields of an element. With `lenient`, unknown keys are dropped instead of refused. */
function normal(d, e, lenient = false) {
  const T = TYPES[e.type] || fail(`Unknown element type "${e.type}". Use one of ${Object.keys(TYPES).join(', ')}`), out = { type: e.type }, sc = scopeOf(d);
  for (const k of Object.keys(e)) if (!(k in T.fields) && !['type', 'id', 'name', 'locked', 'group', 'mark'].includes(k) && !lenient) fail(`${T.label} has no field "${k}". It has ${Object.keys(T.fields).join(', ')}`);
  for (const [k, f] of Object.entries(T.fields)) {
    let v = e[k];
    if (f.kind === 'num') {
      if (v == null || v === '') { out[k] = e.type === 'wall' && k === 't' && e.kind === 'curtain' ? usualOf(d.units).glass : lenient ? f.def : defOf(e.type, k, d.units); continue; }
      if (typeof v === 'string') { const s = v.trim(); checkSyntax(s); v = /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s; }
      const x = typeof v === 'number' ? v : sc.ev(v);
      if (!Number.isFinite(x)) fail(`${T.label} ${k} is not a number`);
      if (!f.any && (f.zero ? x < 0 : x <= 0) && k !== 'at') fail(`${T.label} ${k} must be ${f.zero ? '0 or more' : 'more than 0'}`);
      if (!lenient && (e.type === 'door' || e.type === 'window') && (k === 'w' || k === 'h') && x < 100) fail(`A ${T.label.toLowerCase()} is at least 100 mm ${k === 'w' ? 'wide' : 'high'}`);
      if (Math.abs(x) > 1e6) fail(`${T.label} ${k} is over a kilometre`);
      if (e.type === 'roof' && k === 'pitch' && x > 75) fail('Roof pitch must be 75° or less');
      if (k === 'lean' && Math.abs(x) > 40) fail('A wall can lean 40° at most');
      if (e.type === 'repeat' && (k === 'n' || k === 'n2') && (x > 200 || Math.round(x) !== x)) fail('A repeat has a whole number of copies, 200 at most');
      out[k] = v;
    } else if (f.kind === 'enum') {
      v = v ?? f.def; if (!f.opts.includes(v) && !f.also?.includes(v)) fail(`${T.label} ${k} must be one of ${f.opts.join(', ')}`); out[k] = v;
    } else if (f.kind === 'pt') { if (v == null) fail(`${T.label} needs ${k}`); out[k] = P(v, k); }
    else if (f.kind === 'pts') { out[k] = v == null || v === '' || v === 'auto' ? (f.auto ? null : fail(`${T.label} needs pts`)) : outline(v, k); }
    else if (f.kind === 'level') { v = v ?? sortedLevels(d)[0].id; const l = d.levels.find((x) => x.id === v || x.name === v); if (!l) fail(`There is no level "${v}"`); out[k] = l.id; }
    else if (f.kind === 'wall' || f.kind === 'roof') { out[k] = String(v ?? ''); }
    else if (f.kind === 'stair') { out[k] = v ? String(v) : ''; }
    else if (f.kind === 'ptopt') { out[k] = v == null || v === '' ? null : P(v, k); }
    else if (f.kind === 'path') { if (v == null || v === '') { out[k] = null; continue; } if (!Array.isArray(v) || v.length < 2 || v.length > 200) fail(`${k} needs 2 or more [x, y] points`); out[k] = v.map((q) => P(q, k)).filter((q, i, a) => !i || dist(q, a[i - 1]) > 5); if (out[k].length < 2) fail(`${T.label} needs two different points`); }
    else if (f.kind === 'ids') { const l = [...new Set([].concat(v ?? []).map(String))]; if (!l.length) fail(`${T.label} needs ids`); out[k] = l; }
    else if (f.kind === 'build') { v = v || ''; if (v && !d.builds.some((b) => b.id === v)) { if (lenient) v = ''; else fail(`There is no wall type "${v}". There are ${[...d.builds.map((b) => b.id), ...Object.keys(BUILDS)].join(', ')}`); } out[k] = v; }
  }
  if (e.type === 'wall') { const L = dist(out.a, out.b), bow = out.bow ? sc.ev(out.bow) : 0; if (Math.abs(bow) > L / 2 + 0.5) { if (lenient) out.bow = Math.sign(bow) * Math.floor(L / 2); else fail(tooBowed(L)); } if (Math.abs(bow) >= 1 && (out.lean || out.h2 !== '')) { if (lenient) { out.lean = 0; out.h2 = ''; } else fail('A curved wall cannot lean or have a sloping top yet'); } }
  if (e.type === 'railing' && !out.pts && !out.around) fail('A railing needs pts, or around with the id of a stair');
  if (e.type === 'repeat') { const v = (k) => sc.ev(out[k]); if (v('n') * v('n2') > 400) fail('A repeat makes 400 copies at most'); if (v('n') > 1 && !v('dx') && !v('dy') && !v('turn')) fail('A repeat needs a step: dx, dy or turn'); if (v('n2') > 1 && !v('dx2') && !v('dy2')) fail('Rows need a step: dx2 or dy2'); }
  if (e.type === 'wall' && dist(out.a, out.b) < 10) fail('A wall needs two different points');
  return out;
}
/** Two openings in one wall that take some of the same place. */
function overlap(d, e, o, sc) { const z = (x) => { const s = x.type === 'window' ? val(d, x, 'sill', sc) : 0; return [s, s + val(d, x, 'h', sc)]; }, [p, q] = z(e), [r, s] = z(o); return Math.abs(val(d, e, 'at', sc) - val(d, o, 'at', sc)) < (val(d, e, 'w', sc) + val(d, o, 'w', sc)) / 2 - 1 && p < s && r < q; }
/** Openings must sit inside their wall and clear of each other. */
function checkHosted(d, e, sc = scopeOf(d)) {
  const w = byId(d, e.wall); if (!w || !isWall(w)) fail(`${TYPES[e.type].label} needs a wall: there is no wall "${e.wall}"`);
  const line = wallPath(d, w, sc), L = line.len, at = val(d, e, 'at', sc), W = val(d, e, 'w', sc), what = TYPES[e.type].label.toLowerCase();
  if (line.arc && W > line.arc.r) fail(`A ${Math.round(W)} mm ${what} is too wide for the curve of ${w.id}. The most is ${Math.floor(line.arc.r)} mm`);
  if (W > L - 20) fail(`A ${Math.round(W)} mm ${what} does not fit in ${w.id}, which is ${Math.round(L)} mm long`);
  if (at - W / 2 < -1 || at + W / 2 > L + 1) fail(`The ${what} would run off the end of ${w.id} (${Math.round(L)} mm long). Its centre can be ${Math.ceil(W / 2)} mm to ${Math.floor(L - W / 2)} mm from its start`);
  for (const o of d.elements) if (o !== e && o.id !== e.id && o.wall === e.wall && TYPES[o.type].host && overlap(d, e, o, sc)) fail(`The ${what} would overlap ${o.id} in ${w.id}`);
}

/** The stretches of p-q that no wall of the level runs along yet, so a room drawn against another shares its wall. */
function uncovered(d, lv, p, q) {
  const L = dist(p, q); if (L < 10) return []; const u = unit(sub(q, p)), iv = [];
  for (const w of d.elements) if (isWall(w) && w.level === lv && !w.bow) { const n = left(u), a = sub(w.a, p), b = sub(w.b, p); if (Math.abs(dot(a, n)) < 2 && Math.abs(dot(b, n)) < 2) iv.push([dot(a, u), dot(b, u)].sort((x, y) => x - y)); }
  iv.sort((x, y) => x[0] - y[0]); const out = []; let t = 0; for (const [s, e] of [...iv, [L, L]]) { if (s - t > 50) out.push([along(p, u, t), along(p, u, Math.min(s, L))]); t = Math.max(t, e); if (t >= L) break; }
  return out;
}
/** A stretch cut where it runs across walls that are there, so it meets them from both sides instead of going through. */
function parted(d, lv, p, q) {
  const u = unit(sub(q, p)), L = dist(p, q), at = []; for (const w of d.elements) if (isWall(w) && w.level === lv && !w.bow) { const v = sub(w.b, w.a); if (Math.abs(cross(u, unit(v))) < 0.09) continue; const x = meet(p, u, w.a, v), T = wallT(d, w); if (!x) continue; const s = dot(sub(x, p), u), k = onSegment(x, w.a, w.b); if (k.d < 1 && s > T && s < L - T && dist(x, w.a) > T && dist(x, w.b) > T) at.push(s); }
  const cuts = [0, ...at.sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1] > 20), L]; return cuts.slice(1).map((s, i) => [along(p, u, cuts[i]), along(p, u, s)]);
}
/** The wall itself and the walls that continue it in the same line: they move together. */
function wallRun(d, w) {
  const run = new Set([w]), q = [w];
  while (q.length) { const x = q.pop(); for (const y of d.elements) if (y.type === 'wall' && y.level === x.level && !run.has(y) && !y.bow && Math.abs(cross(unit(sub(x.b, x.a)), unit(sub(y.b, y.a)))) < 0.002 && [x.a, x.b].some((p) => dist(p, y.a) < 2 || dist(p, y.b) < 2)) { run.add(y); q.push(y); } }
  return run;
}
/** The open sides that go along when these parts are moved, turned or copied: those that only meet walls that do. */
export function ridingAlong(d, list) {
  const E = d.elements.filter((e) => isOpen(e) && !list.includes(e)); if (!E.length) return []; const on = new Set(list), sc = scopeOf(d), meets = (e, x) => x !== e && x.level === e.level && ['a', 'b'].some((k) => wallPath(d, x, sc).near(e[k]).d < wallT(d, x, sc) / 2 + 2 || [x.a, x.b].some((p) => wallPath(d, e, sc).near(p).d < 2));
  const out = []; for (const e of E) { if (out.includes(e)) continue; const run = [e]; for (let i = 0; i < run.length; i++) for (const x of E) if (!run.includes(x) && (meets(run[i], x) || meets(x, run[i]))) run.push(x); const W = d.elements.filter((x) => isWall(x) && run.some((r) => meets(r, x))); if (W.length && W.every((w) => on.has(w))) out.push(...run); } return out;
}
/** Move a wall sideways by d mm (to its left when positive). Walls joined to it stretch along their own line; its openings ride along. */
function pushWall(d, w, by, touch) {
  if (w.bow) return bendWall(d, w, val(d, w, 'bow') + by, touch);
  const u = unit(sub(w.b, w.a)), n = left(u), run = wallRun(d, w), o = along(w.a, n, by), done = new Map();
  const slide = (p, others, out = 0) => { // the new place of a point on the wall's line. out: the way the wall ends there, 1 = along u, -1 = against it: it runs on to the last of the walls it meets
    const hits = others.flatMap((x) => { const q = x.bow ? null : meet(o, u, x.a, unit(sub(x.b, x.a))); return q && dist(q, p) < Math.abs(by) * 6 + 1 ? [q] : []; });
    return !hits.length ? along(p, n, by) : out ? hits.reduce((a, b) => (dot(sub(b, a), u) * out > 0 ? b : a)) : hits[0];
  };
  const others = d.elements.filter((x) => x.type === 'wall' && x.level === w.level && !run.has(x));
  const at = (x, p) => dist(x.a, p) < 2 || dist(x.b, p) < 2;
  const plan = [];
  for (const r of run) for (const k of ['a', 'b']) { const j = others.filter((x) => at(x, r[k])); const host = j.length ? j : others.filter((x) => !x.bow && onSegment(r[k], x.a, x.b).d < 2); const on = [...run].some((x) => x !== r && at(x, r[k])), away = dot(sub(r[k], r[k === 'a' ? 'b' : 'a']), u) > 0 ? 1 : -1; plan.push([r, k, slide(r[k], host, on ? 0 : away)]); }
  for (const x of others) for (const k of ['a', 'b']) for (const r of run) { const s = onSegment(x[k], r.a, r.b); if (s.d < 2) { plan.push([x, k, slide(x[k], [x])]); break; } }
  for (const [x, k, p] of plan) { touch(x); keepOpenings(d, x, done); x[k] = P(p, k); }
  for (const x of done.keys()) if (!isOpen(x) && dist(x.a, x.b) < 50) fail(`That would close ${x.id} up. Move it less`);
  for (const [x, was] of done) if (!isOpen(x) && dot(sub(x.b, x.a), sub(was.b, was.a)) < 0) fail(`That would push ${w.id} through ${x.id}`);
  settleOpenings(d, done);
}
/** Change how far a wall bows out. Its ends stay, walls that end on it follow the curve, its openings keep their share of its length. */
function bendWall(d, w, bow, touch) {
  const old = wallPath(d, w), L = dist(w.a, w.b); if (Math.abs(bow) > L / 2) bow = Math.sign(bow) * L / 2; if (Math.abs(bow) < 1) bow = 0; const now = pathOf(w.a, w.b, bow), done = new Map();
  for (const x of d.elements) if (x.type === 'wall' && x !== w && x.level === w.level) for (const k of ['a', 'b']) { const q = old.near(x[k]); if (q.d > 3 || q.s < 3 || q.s > old.len - 3) continue; touch(x); keepOpenings(d, x, done); const p = now.meet(x[k], sub(x.b, x.a)) || now.at(q.s / old.len * now.len).p; x[k] = P(p, k); if (dist(x.a, x.b) < 50) fail(`That would close ${x.id} up. Move it less`); }
  touch(w); w.bow = Math.round(bow * 100) / 100; const sc = scopeOf(d);
  for (const o of d.elements) if (o.wall === w.id && TYPES[o.type].host) { const W = val(d, o, 'w', sc); o.at = Math.round(Math.max(W / 2, Math.min(now.len - W / 2, val(d, o, 'at', sc) / old.len * now.len)) * 10) / 10; }
  settleOpenings(d, done);
}
const keepOpenings = (d, w, done) => { if (!done.has(w)) done.set(w, { a: w.a, b: w.b }); };
/** After walls changed ends: openings keep their place in the building, not their distance along the wall. */
function settleOpenings(d, done) {
  const sc = scopeOf(d);
  for (const [w, was] of done) for (const o of d.elements) if (o.wall === w.id && TYPES[o.type].host) {
    if (w.bow) { const k = pathOf(was.a, was.b, val(d, w, 'bow', sc)).len, now = wallPath(d, w, sc).len, W = val(d, o, 'w', sc); if (W > now - 20) fail(`${o.id} would no longer fit in ${w.id}`); o.at = Math.round(Math.max(W / 2, Math.min(now - W / 2, val(d, o, 'at', sc) / k * now)) * 10) / 10; continue; }
    const u0 = unit(sub(was.b, was.a)), p = along(was.a, u0, val(d, o, 'at', sc)), u = unit(sub(w.b, w.a)), L = dist(w.a, w.b), W = val(d, o, 'w', sc);
    if (W > L - 20) fail(`${o.id} would no longer fit in ${w.id}`);
    o.at = Math.round(Math.max(W / 2, Math.min(L - W / 2, dot(sub(p, w.a), u))) * 10) / 10;
  }
}

/** Faces a push can name, per element type. */
export const FACES = {
  wall: 'left, right (moves the wall, or bends it more when it is curved), top (height), bottom, start, end (length)', door: 'start, end (width), top (height)', window: 'start, end (width), top (height), bottom (sill)',
  slab: 'top, bottom, edge:N', roof: 'eave, top (thickness), edge:N', stair: 'left, right (width)', column: 'top, x, y', volume: 'top, bottom, edge:N', railing: 'top (height)', dormer: 'left, right (width), front (moves it), top (height)',
};
/** Walls on other levels that stand in line with this one. */
function stacked(d, w) {
  const u = unit(sub(w.b, w.a)), n = left(u), L = dist(w.a, w.b), run = new Set();
  return d.elements.filter((x) => { if (x.type !== 'wall' || x.level === w.level || run.has(x)) return false; if (w.bow || x.bow) return !!w.bow && !!x.bow && (dist(x.a, w.a) < 2 && dist(x.b, w.b) < 2 && Math.abs(val(d, x, 'bow') - val(d, w, 'bow')) < 2); const a = sub(x.a, w.a), b = sub(x.b, w.a), p = [dot(a, u), dot(b, u)].sort((m, q) => m - q); const ok = Math.abs(dot(a, n)) < 2 && Math.abs(dot(b, n)) < 2 && Math.min(L, p[1]) - Math.max(0, p[0]) > Math.min(L, p[1] - p[0]) / 2; if (ok) wallRun(d, x).forEach((y) => run.add(y)); return ok; });
}
function push(d, e, face, by, touch, stack) {
  const sc = scopeOf(d), v = (k) => val(d, e, k, sc), R = (x) => Math.round(x * 100) / 100, bad = () => fail(`${TYPES[e.type].label} has no face "${face}". It has ${FACES[e.type]}`);
  if (!Number.isFinite(by)) fail('push needs a distance in mm');
  const edge = /^edge:(\d+)$/.exec(face || '');
  if (edge && ['slab', 'roof', 'volume'].includes(e.type)) {
    if (!e.pts) fail(`${e.id} follows the walls. Push a wall, or give the ${TYPES[e.type].label.toLowerCase()} its own outline first`);
    const n = e.pts.length, i = +edge[1]; if (i >= n) bad();
    const p = e.pts[i], q = e.pts[(i + 1) % n], u = unit(sub(q, p)), o = along(p, left(u), -by), prev = e.pts[(i + n - 1) % n], next = e.pts[(i + 2) % n];
    const np = meet(o, u, prev, unit(sub(p, prev))), nq = meet(o, u, q, unit(sub(next, q)));
    const pts = e.pts.map((x) => [...x]); pts[i] = np || along(p, left(u), -by); pts[(i + 1) % n] = nq || along(q, left(u), -by);
    if (!(area(pts) > 100) || dot(sub(pts[(i + 1) % n], pts[i]), u) <= 0) fail('That would push the edge through the other side');
    e.pts = outline(pts, 'pts'); return;
  }
  const size = (k, x, min = 10) => { if (x < min) fail(`${k} would be ${Math.round(x)} mm. The least is ${min}`); return R(x); };
  switch (e.type) {
    case 'wall': {
      if (face === 'left' || face === 'right') {
        const s = face === 'left' ? by : -by, u = unit(sub(e.b, e.a)), more = stack ? stacked(d, e).map((x) => [x, dot(unit(sub(x.b, x.a)), u) > 0 ? s : -s]) : [];
        pushWall(d, e, s, touch); for (const [x, k] of more) pushWall(d, x, k, touch); return;
      }
      if (face === 'top') { if (e.h2 !== '') e.h2 = size('Height', v('h2') + by, 0); e.h = size('Height', (v('h') ?? wallHeight(d, e, sc)) + by, 50); return; }
      if (face === 'bottom') { const h = v('h') ?? wallHeight(d, e, sc); e.base = R(v('base') - by); e.h = size('Height', h + by, 50); return; }
      if (face === 'start' || face === 'end') {
        if (e.bow) fail(`Move the end of ${e.id} instead: it is curved`); const k = face === 'start' ? 'a' : 'b', u = unit(face === 'start' ? sub(e.a, e.b) : sub(e.b, e.a)), done = new Map();
        if (dist(e.a, e.b) + by < 50) fail('That would close the wall up'); keepOpenings(d, e, done); e[k] = P(along(e[k], u, by), k); return settleOpenings(d, done);
      }
      return bad();
    }
    case 'door': case 'window': {
      if (face === 'top') { e.h = size('Height', v('h') + by, 100); return; }
      if (face === 'bottom' && e.type === 'window') { const s = v('sill') - by; if (s < 0) fail('The sill is already at the floor'); e.h = size('Height', v('h') + by, 100); e.sill = R(s); return; }
      if (face === 'start' || face === 'end') { e.w = size('Width', v('w') + by, 200); e.at = R(v('at') + (face === 'end' ? by : -by) / 2); return; }
      return bad();
    }
    case 'slab': if (face === 'bottom') { e.t = size('Thickness', v('t') + by); return; } if (face === 'top') { e.drop = R(v('drop') - by); e.t = size('Thickness', v('t') + by); return; } return bad();
    case 'roof': if (face === 'eave') { e.overhang = size('Overhang', v('overhang') + by, 0); return; } if (face === 'top') { e.t = size('Thickness', v('t') + by); return; } return bad();
    case 'stair': if (face === 'left' || face === 'right') { e.w = size('Width', v('w') + by * 2, 500); return; } return bad();
    case 'column': if (face === 'top') { e.h = size('Height', (v('h') ?? wallHeight(d, e, sc)) + by, 50); return; } if (face === 'x') { e.w = size('Width', v('w') + by * 2, 50); return; } if (face === 'y') { e.d = size('Depth', v('d') + by * 2, 50); return; } return bad();
    case 'railing': if (face === 'top') { e.h = size('Height', v('h') + by, 100); return; } return bad();
    case 'dormer': if (face === 'left' || face === 'right') { e.w = size('Width', v('w') + by * 2, 500); return; } if (face === 'top') { e.h = size('Height', v('h') + by, 300); return; } return bad();
    case 'volume': if (face === 'top') { e.h = size('Height', v('h') + by); return; } if (face === 'bottom') { e.h = size('Height', v('h') + by); e.z = R(v('z') - by); return; } return bad();
  }
  return bad();
}
/**
 * What lies over a wall or column, where the level above has a floor: { by: how far under that level it stops, cut: ids of floors that reach into it }.
 * A floor with an outline of its own may leave a part of the wall free. Where a wall of the level above stands on that part, this one runs up to
 * meet it, and the floor is cut out of it where it does lie over it, so that no slot is left between the two.
 */
export function floorOver(d, e, sc = scopeOf(d)) {
  const l = levelOf(d, e.level), up = nextLevel(d, l.id), none = { by: 0, cut: [] }; if (!up) return none; let S = d.elements.filter((x) => x.type === 'slab' && x.level === up.id); if (!S.length) S = d.elements.filter((x) => x.type === 'roof' && x.kind === 'flat' && x.level === l.id).slice(0, 1); if (!S.length) return none; // a flat roof with a level above is that level's floor: its top is the level
  const deep = (s) => val(d, s, 't', sc) + (s.type === 'slab' ? val(d, s, 'drop', sc) : 0); if (S.some((s) => !s.pts)) return { by: deep(S[0]), cut: [] };
  const wall = e.type === 'wall', path = wall && wallPath(d, e, sc), h = wall ? wallT(d, e, sc) / 2 : 0, N = wall ? 24 : 1, by = new Set(), hit = (p) => S.filter((s) => inside(p, s.pts) || s.pts.some((q, i) => onSegment(p, q, s.pts[(i + 1) % s.pts.length]).d < 1)), above = d.elements.filter((x) => x.level === up.id && (isWall(x) || x.type === 'column')).map((x) => (x.type === 'wall' ? { path: wallPath(d, x, sc), r: wallT(d, x, sc) / 2 } : { at: x.at, r: Math.min(val(d, x, 'w', sc), val(d, x, 'd', sc)) / 2 })); let free = false;
  for (let i = 0; i < N && !free; i++) for (const k of wall ? [-1, 0, 1] : [0]) { const q = wall ? path.at((i + 0.5) / N * path.len) : { p: e.at, n: [0, 0] }, p = along(q.p, q.n, k * Math.max(0, h - 10)), on = hit(p); on.forEach((s) => by.add(s)); if (!on.length && above.some((x) => (x.path ? x.path.near(p).d : dist(x.at, p)) < x.r + 1)) { free = true; break; } }
  if (!by.size && !free) return { by: deep(S[0]), cut: [] }; const low = free ? 0 : Math.min(...[...by].map(deep)); return { by: low, cut: S.filter((s) => deep(s) > low + 0.5).map((s) => s.id) };
}
/** Height of a wall or column that has none of its own: to the underside of the floor or flat roof above, or the level's height. */
export function wallHeight(d, e, sc = scopeOf(d)) { const l = levelOf(d, e.level), up = nextLevel(d, e.level); return (up ? up.elev - l.elev : l.height) - floorOver(d, e, sc).by - (e.base ? val(d, e, 'base', sc) : 0); }

/** Locks hold against changes from a distance too: a parameter, or the height of a level. */
function keepLocked(was, d) {
  const a = scopeOf(was), b = scopeOf(d), lev = (x, e) => levelOf(x, e.level ?? byId(x, e.wall)?.level); let n;
  for (const e of was.elements) if (e.locked && (n = byId(d, e.id))?.locked) {
    const p = lev(was, e), q = lev(d, n), tall = e.type === 'stair' || (['wall', 'column'].includes(e.type) && e.h === '' && n.h === ''), off = (x, y) => Math.abs((x ?? 0) - (y ?? 0)) > 1e-6;
    if (Object.entries(TYPES[e.type].fields).some(([k, f]) => f.kind === 'num' && typeof e[k] === 'string' && e[k] === n[k] && off(val(was, e, k, a), val(d, n, k, b))) || (p && q && p.id === q.id && (off(p.elev, q.elev) || (tall && off(storeyOf(was, p), storeyOf(d, q)))))) fail(`${e.name || e.id} is locked, and this would change it. Unlock it first`);
  }
}
/** Ops that can put walls up, move them or take them away. */
const WALLS = new Set(['add', 'add_walls', 'set', 'remove', 'move', 'move_corner', 'push', 'copy', 'explode', 'set_param', 'copy_level', 'paste', 'turn', 'split_wall', 'cut_wall', 'trim_walls', 'heal_walls', 'join_walls', 'slice']), MOVES = new Set(['set', 'move', 'move_corner', 'push', 'set_param', 'turn', 'join_walls']), CUTS = new Set(['split_wall', 'cut_wall', 'trim_walls', 'heal_walls', 'join_walls', 'slice']);

/**
 * Apply ops to a copy. Returns { doc, log, ids, changed } (ids = elements added; changed is false when a model's ops leave everything as it was). Throws OpError with a plain message; then nothing has changed.
 * actor 'user' may lock and unlock; anyone else ('ai') may not.
 */
export function applyOps(doc, ops, more) { try { return runOps(doc, ops, more); } catch (e) { if (e instanceof ExprError) fail(plainExpr(e)); throw e; } }
/** A building as text, without what is only kept to help: the count of ids given out, and the walls a name knows. The site, which may hold a large survey, is compared by itself. */
const asKept = ({ last, land, ...d }) => JSON.stringify({ ...d, rooms: d.rooms.map(({ walls, ...r }) => r).sort((a, b) => (a.id < b.id ? -1 : 1)) });
function runOps(doc, ops, { actor = 'ai' } = {}) {
  const d = clone({ ...doc, land: null }), log = [], ids = []; d.land = doc.land ?? null; // the site is only ever replaced whole, so a survey of thousands of points is worked out once and not at every step
  if (!Array.isArray(ops)) fail('ops must be a list');
  const touch = (e) => { if (e.locked) fail(`${e.name || e.id} is locked. Unlock it first`); };
  const need = (id) => byId(d, id) || d.elements.find((e) => e.name && e.name === id) || fail(`There is no element "${id}"`);
  /** Elements an op names, by id, by name, or by the name of a group (all its members). */
  const pick = (o) => { const l = [...new Set([].concat(o.ids ?? o.id ?? []).flatMap((id) => { const g = d.elements.filter((e) => e.group === id); return g.length && !byId(d, id) ? g : [need(id)]; }))]; if (!l.length) fail(`${o.op} needs the ids of the parts it is for`); return ['move', 'turn', 'copy'].includes(o.op) ? [...l, ...ridingAlong(d, l)] : l; };
  const called = (list) => list.filter((e) => !isOpen(e)).map((e) => e.name || e.id).join(', ');
  const wantBuild = (v) => { if (v && !d.builds.some((b) => b.id === v)) { const n = d.builds.find((b) => b.name === v), k = Object.keys(BUILDS).find((x) => x === v || BUILDS[x].name === v); if (n) return n.id; if (k) { d.builds.push({ id: k, name: BUILDS[k].name, layers: BUILDS[k].layers.map(([mat, t]) => ({ mat, t })) }); return k; } } return v; };
  const say = (s) => log.push(s);
  const put = (spec) => {
    if (spec.type === 'roof' && spec.kind === 'flat' && spec.mat == null) spec = { ...spec, mat: 'concrete' }; if (spec.type === 'wall' && spec.build) spec = { ...spec, build: wantBuild(spec.build) };
    const n = normal(d, spec), e = { id: spec.id && !byId(d, spec.id) ? String(spec.id) : nextId(d, isOpen(n) ? 'e' : TYPES[n.type].pre), ...n };
    if (!/^[\w-]{1,40}$/.test(e.id)) fail('An id is letters, digits, - and _'); retire(d, e.id);
    if (spec.name) e.name = String(spec.name).slice(0, 80);
    if (spec.group) e.group = String(spec.group).slice(0, 60);
    if (e.type === 'dormer') { const r = need(e.roof); if (r.type !== 'roof') fail('A dormer needs a roof'); touch(r); e.roof = r.id; } if (e.around) { const t = need(e.around); if (t.type !== 'stair') fail('around takes the id of a stair'); e.around = t.id; const up = nextLevel(d, t.level); if (up) e.level = up.id; } if (e.type === 'repeat') { repeatable(d, e, need); e.ids = [...new Set([...e.ids, ...ridingAlong(d, e.ids.map(need)).map((x) => x.id)])]; }
    if (TYPES[e.type].host) { const w = d.elements.find((x) => x.type === 'wall' && (x.id === e.wall || x.name === e.wall)); if (w) { touch(w); e.wall = w.id; } checkHosted(d, e); }
    d.elements.push(e); ids.push(e.id); return e;
  };
  const drop = (e) => { // an element takes what stands on it along
    touch(e); for (const o of d.elements.filter((x) => x.wall === e.id || x.roof === e.id || (x.around && x.around === e.id))) { touch(o); retire(d, o.id); d.elements.splice(d.elements.indexOf(o), 1); } retire(d, e.id); d.elements.splice(d.elements.indexOf(e), 1);
    for (const x of d.elements.filter((y) => y.type === 'repeat' && y.ids.some((i) => !byId(d, i)))) { x.ids = x.ids.filter((i) => byId(d, i)); if (!x.ids.length) { retire(d, x.id); d.elements.splice(d.elements.indexOf(x), 1); } }
  };
  /** A floor for a level that stands on another one, where it has none and no flat roof below is one. What add_level and copy_level do with `floor`: for the new level, or for the one that comes to stand on it. */
  const floorIn = (l) => { const s = sortedLevels(d), i = s.indexOf(l), has = (f) => d.elements.some(f); if (i < 1 || has((e) => e.type === 'slab' && e.level === l.id) || has((e) => e.type === 'roof' && e.kind === 'flat' && e.level === s[i - 1].id) || !has((e) => e.type === 'wall' && s.slice(0, i + 1).some((x) => x.id === e.level))) return; say(`Added floor ${put({ type: 'slab', level: l.id }).id}`); };
  /** The name a room at this point has already. */
  const inRoom = (lv, at) => { const w = wallsRound(d, lv, at)?.join(), all = w ? d.rooms.filter((r) => r.level === lv && wallsRound(d, lv, r.at)?.join() === w) : []; return all.find((r) => r.walls?.join() === w) || all[0]; };
  const level = (ref) => d.levels.find((l) => l.id === ref) || d.levels.find((l) => l.name === ref) || fail(`There is no level "${ref}"`), place = (w = 'top') => (['top', 'above', 'below'].includes(w) ? w : fail('where is top, above or below')), storey = (h) => (!(h > 0) ? fail('A level needs a height') : h > 1e6 ? fail('A level can be a kilometre tall at most') : h), high = (z) => (Math.abs(z) > 1e6 ? fail('A level can be a kilometre up or down at most') : z);
  const mm = (v, k) => { const x = typeof v === 'string' ? scopeOf(d).ev(v) : v; if (!Number.isFinite(x)) fail(`${k} must be a number`); return x; };
  faceOut(d); const plain = () => (actor === 'user' ? '' : asKept(d)), start = plain(), sameLand = (l) => l === d.land || JSON.stringify(l) === JSON.stringify(d.land); let is = start; // what a model did is compared, so that a step without effect is not told as a change
  const said = { gone: [], moved: [] }, tell = (s) => { say(s + (said.gone.length ? `. ${said.gone.join(', ')} went with it` : '') + (said.moved.length ? `. ${said.moved.join(', ')} moved clear` : '')); said.gone = []; said.moved = []; };
  const kit = { d, put, drop, touch, fail, clone, said, val: (e, k) => val(d, e, k), path: (e) => wallPath(d, e), settle: (m) => settleOpenings(d, m), within: (x, y) => runsIn(d, x, y) }, wallOf = (id) => { const w = need(id); if (w.type !== 'wall') fail(`${w.id} is not a wall`); return w; }, ring = (v) => outline(v, 'pts');
  for (const op of ops) {
    if (!op || typeof op !== 'object') fail('An op must be an object'); const told = log.length, land = d.land; if (WALLS.has(op.op)) pinNames(d); const was = d.rooms.length && MOVES.has(op.op) ? wallMarks(d) : null;
    switch (op.op) {
      case 'add': { const { op: _, ...spec } = op; const e = put(spec); say(`Added ${TYPES[e.type].label.toLowerCase()} ${e.id}`); break; }
      case 'add_walls': { // a chain of walls through points
        const pts = Array.isArray(op.pts) ? op.pts.map((p) => P(p, 'pts')) : fail('add_walls needs pts'); if (pts.length < 2) fail('add_walls needs two or more points');
        const list = op.closed ? [...pts, pts[0]] : pts, made = [];
        const { op: _, pts: _p, closed: _c, id: _i, t, ...rest } = op, each = Array.isArray(t); if (each && t.length !== list.length - 1) fail('t is one thickness, or a list with one for each side'); const lv = op.level == null ? sortedLevels(d)[0] : level(op.level);
        for (let i = 0; i + 1 < list.length; i++) for (const [a, b] of uncovered(d, lv.id, list[i], list[i + 1]).flatMap((x) => parted(d, lv.id, ...x))) made.push(put({ ...rest, ...(t == null ? {} : { t: each ? t[i] : t }), level: lv.id, type: 'wall', a, b }).id);
        say(!made.length ? 'There are walls there already' : made.length > 1 ? `Added ${made.length} walls` : `Added wall ${made[0]}`); break;
      }
      case 'set': {
        const e = need(op.id); touch(e); const set = op.set || {};
        if ('type' in set || 'id' in set) fail('The type and id of an element cannot change'); if (isWall(e) && ['gap', 'open'].includes(set.kind)) fail(`Remove ${e.name || e.id} to leave that side open`);
        if ('name' in set) { if (set.name) e.name = String(set.name).slice(0, 80); else delete e.name; }
        const { name, ...rest } = set; const before = { a: e.a, b: e.b }; if (rest.build) rest.build = wantBuild(rest.build); if (e.type === 'roof' && rest.kind && rest.mat == null && (rest.kind === 'flat') !== (e.kind === 'flat')) { if (rest.kind === 'flat' && e.mat === 'tile') rest.mat = 'concrete'; if (e.kind === 'flat' && e.mat === 'concrete') rest.mat = 'tile'; } if (e.type === 'wall' && rest.kind === 'curtain' && e.kind !== 'curtain' && rest.t == null) rest.t = usualOf(d.units).glass; if (e.type === 'wall' && rest.kind === 'solid' && e.kind === 'curtain' && rest.t == null) rest.t = defOf('wall', 't', d.units);
        if (e.type === 'wall' && rest.bow != null && Object.keys(rest).length === 1) { const b = normal(d, { ...e, ...rest }).bow; bendWall(d, e, typeof b === 'number' ? b : scopeOf(d).ev(b), touch); e.bow = b; say(`Bent ${e.name || e.id}`); break; }
        const n = normal(d, { ...e, ...rest }); Object.assign(e, n);
        if (e.type === 'wall' && (rest.a || rest.b)) settleOpenings(d, new Map([[e, before]]));
        if (e.type === 'repeat') repeatable(d, e, need);
        if (TYPES[e.type].host) checkHosted(d, e);
        say(isOpen(e) && set.kind ? 'Kept the floor and the roof where a wall is gone' : `Changed ${e.name || e.id}: ${Object.keys(set).join(', ')}`); break;
      }
      case 'remove': { const list = pick(op), gaps = list.every(isOpen); for (const e of list) if (d.elements.includes(e)) drop(e); say(gaps ? 'Took the floor and the roof away where a wall is gone' : `Removed ${list.map((e) => e.name || e.id).join(', ')}`); break; }
      case 'clear': { for (const e of d.elements) touch(e); for (const x of [...d.elements, ...d.levels]) retire(d, x.id); d.elements = []; d.rooms = []; d.levels = sortedLevels(d).slice(0, 1); say('Cleared the building'); break; }
      case 'move': { // shift whole elements; walls not in the list keep their corners
        const by = P(op.by, 'by'), list = pick(op), sc = scopeOf(d);
        for (const e of list) {
          touch(e); const w = e.wall && byId(d, e.wall);
          if (w) { if (list.includes(w)) continue; { const line = wallPath(d, w, sc), at = val(d, e, 'at', sc); e.at = Math.round((at + dot(by, line.at(at).u)) * 10) / 10; } checkHosted(d, e); continue; }
          for (const k of ['a', 'b', 'at']) if (Array.isArray(e[k])) e[k] = P(add(e[k], by), k);
          if (e.pts) e.pts = e.pts.map((p) => P(add(p, by), 'pts')); else if ('pts' in e) { if (list.length > 1) continue; fail(e.around ? `${e.id} follows its stair` : `${e.id} follows the walls. Move the walls instead`); }
        }
        carryNames(d, list.map((e) => e.id), by); say(`Moved ${called(list)}`); break;
      }
      case 'move_corner': { // every wall end at a point goes to another
        const from = P(op.from, 'from'), to = P(op.to, 'to'), l = level(op.level), done = new Map();
        for (const e of d.elements) if (e.type === 'wall' && e.level === l.id) for (const k of ['a', 'b']) if (dist(e[k], from) < 5) { touch(e); keepOpenings(d, e, done); e[k] = to; }
        if (!done.size) fail('No wall ends at that point'); for (const w of done.keys()) if (!isOpen(w) && dist(w.a, w.b) < 50) fail(`That would close ${w.id} up`);
        settleOpenings(d, done); say('Moved a corner'); break;
      }
      case 'split_wall': { const w = wallOf(op.id), n = splitWall(kit, w, mm(op.at, 'at')); say(`Cut ${w.name || w.id} in two. The new part is ${n.id}`); break; }
      case 'cut_wall': { const w = wallOf(op.id), name = w.name || w.id; cutWall(kit, w, mm(op.from, 'from'), mm(op.to, 'to')); tell(`Took a stretch out of ${name}`); break; }
      case 'trim_walls': { const l = level(op.level ?? sortedLevels(d)[0].id), n = trimWalls(kit, l.id, ring(op.pts), { only: op.only, not: op.not }); if (n) tell('Trimmed the walls inside an outline'); break; }
      case 'heal_walls': { const l = level(op.level ?? sortedLevels(d)[0].id); healWalls(kit, op.ids || d.elements.filter((e) => e.type === 'wall' && e.level === l.id).map((e) => e.id)); break; }
      case 'join_walls': { const [x, y] = [].concat(op.ids || []).map(wallOf); if (!y || x === y) fail('Joining takes two walls'); joinTwo(kit, x, y); say(`Joined ${x.name || x.id} and ${y.name || y.id}`); break; }
      case 'slice': { const l = level(op.level ?? sortedLevels(d)[0].id), made = slice(kit, l.id, P(op.a, 'a'), P(op.b, 'b')); say(`Sliced. The new parts are ${made.join(', ')}`); break; }
      case 'push': { const e = need(op.id); touch(e); push(d, e, String(op.face), mm(op.by, 'by'), touch, op.stack === true); if (TYPES[e.type].host) checkHosted(d, e); say(`Pushed ${e.name || e.id} ${op.face} by ${Math.round(op.by)} mm`); break; }
      case 'lock': { if (actor !== 'user') fail('Only the person can lock or unlock'); const e = need(op.id); if (op.locked) e.locked = true; else delete e.locked; say(`${op.locked ? 'Locked' : 'Unlocked'} ${e.name || e.id}`); break; }
      case 'group': { const list = pick(op); if (list.length < 2) fail('A group needs two or more elements'); let n = 1; while (d.elements.some((e) => e.group === 'Group ' + n)) n++; const name = String(op.name || 'Group ' + n).trim().slice(0, 60); if (byId(d, name)) fail(`"${name}" is the id of an element`); for (const e of list) { touch(e); e.group = name; } say(`Grouped ${list.length} parts as ${name}`); break; }
      case 'ungroup': { const list = pick(op); for (const e of list) { touch(e); delete e.group; } say('Ungrouped'); break; }
      case 'copy': { // plain copies, moved, turned or mirrored. For copies that follow the original, add a repeat. as: { id: fields } that differ in the copy of that part, skip: openings left out
        const list = pick(op), sc = scopeOf(d), by = op.by ? P(op.by, 'by') : [0, 0], times = op.times == null ? 1 : mm(op.times, 'times'), deg = op.turn == null ? 0 : mm(op.turn, 'turn'), about = op.about ? P(op.about, 'about') : middleOf(d, list), flip = op.mirror; if (!(times >= 1 && times <= 200)) fail('times is 1 to 200'); if (flip != null && flip !== 'x' && flip !== 'y') fail('mirror is x or y'); const lv = op.level != null ? level(op.level).id : null;
        if (!flip && !deg && !by[0] && !by[1] && !lv) fail('A copy needs by, turn, mirror or level'); const at0 = ids.length, named = [...d.rooms];
        for (let i = 1; i <= times; i++) { const T = spin({ by: mul(by, i), deg: deg * i, about, flip: flip && i % 2 ? flip : null }), made = cloneAll(d, list, T, sc), map = new Map(), there = new Map(); let g = null; for (const [src, spec] of made) { if (op.skip?.includes(src.id)) continue; if (spec.wallOf) { const h = map.get(spec.wallOf); if (!h) continue; spec.wall = h; delete spec.wallOf; } if (lv && 'level' in spec) spec.level = lv; if (op.as && Object.hasOwn(op.as, src.id)) Object.assign(spec, op.as[src.id]); if (src.group) { if (!g) g = nextGroup(d, src.group); spec.group = g; } if (spec.type === 'wall') { const x = d.elements.find((x) => sameWall(x, spec) || runsIn(d, x, spec)); if (x) { there.set(src.id, x.id); continue; } } map.set(src.id, put(spec).id); } nameCopies(d, named, map, there, T.map, lv); }
        if (ids.length === at0) fail('Those parts stand there already'); const count = list.filter((e) => !isOpen(e)).length; say(`Copied ${count} ${count > 1 ? 'parts' : 'part'}${times > 1 ? ` ${times} times` : ''}`); break;
      }
      case 'paste': { // parts that were copied or cut, from here or from another building
        const list = Array.isArray(op.parts) ? op.parts : fail('There is nothing to paste'), by = op.by ? P(op.by, 'by') : [0, 0], lv = op.level != null ? level(op.level).id : null, map = new Map(), there = new Map(), at0 = ids.length, host = (x) => (TYPES[x?.type]?.host ? 1 : 0);
        for (const b of op.builds || []) if (!d.builds.some((x) => x.id === b.id)) d.builds.push(clone(b));
        for (const x of [...list].sort((a, b) => host(a) - host(b))) { const { id, locked, group, mark, ...c } = clone(x || {}); if (c.type === 'repeat' || c.type === 'dormer' || c.around || ('pts' in c && !c.pts)) continue; for (const k of ['a', 'b', 'at']) if (Array.isArray(c[k])) c[k] = add(c[k], by); if (Array.isArray(c.pts)) c.pts = c.pts.map((p) => add(p, by)); if (c.level != null) c.level = lv ?? (d.levels.some((l) => l.id === c.level) ? c.level : sortedLevels(d)[0].id); if (host(c)) { if (map.has(c.wall)) c.wall = map.get(c.wall); else if (op.wall) { c.wall = op.wall; c.at = mm(op.at, 'at'); } } if (c.type === 'wall') { const y = d.elements.find((y) => sameWall(y, c)); if (y) { there.set(id, y.id); continue; } } map.set(id, put(c).id); }
        nameCopies(d, (Array.isArray(op.rooms) ? op.rooms : []).filter((t) => t && Array.isArray(t.walls) && USES.includes(t.use)).map((t) => ({ name: String(t.name || '').slice(0, 60), use: t.use, walls: t.walls, at: P(t.at, 'at'), level: d.levels.some((l) => l.id === t.level) ? t.level : sortedLevels(d)[0].id })), map, there, (p) => add(p, by), lv);
        if (ids.length === at0) fail('There is nothing to paste here'); say(`Pasted ${ids.length - at0} ${ids.length - at0 > 1 ? 'parts' : 'part'}`); break;
      }
      case 'turn': { // the parts themselves turned or mirrored where they stand; they keep their names, ids and openings
        const list = pick(op), deg = op.turn == null ? 0 : mm(op.turn, 'turn'), flip = op.mirror, sc = scopeOf(d); if (flip != null && flip !== 'x' && flip !== 'y') fail('mirror is x or y'); if (!deg && !flip) fail('turn needs turn or mirror'); const about = op.about ? P(op.about, 'about') : middleOf(d, list).map((v) => Math.round(v * 100) / 100), made = cloneAll(d, list.filter((e) => !TYPES[e.type].host), spin({ deg, about, flip }), sc); if (!made.length) fail('These parts cannot be turned this way');
        for (const [e, spec] of made) { touch(e); const { wallOf, type, level: _l, ...rest } = spec; for (const [k, v] of Object.entries(rest)) if (k in TYPES[e.type].fields && k !== 'wall') e[k] = Array.isArray(v) && v.every(Number.isFinite) ? P(v, k) : v; Object.assign(e, normal(d, e, true)); } say(`${flip ? 'Mirrored' : 'Turned'} ${called(list)}`); break;
      }
      case 'explode': { const e = need(op.id); if (e.type !== 'repeat') fail('Only a repeat can be turned into parts'); touch(e); const all = copiesOf(d, e); retire(d, e.id); d.elements.splice(d.elements.indexOf(e), 1); const map = new Map(); for (const c of all) { const { id, of, ...spec } = c.e; if (map.has(spec.wall)) spec.wall = map.get(spec.wall); map.set(id, put(spec).id); } for (const t of d.rooms) if (t.walls) t.walls = t.walls.map((i) => map.get(i) || i).sort(); say(`Turned ${e.id} into ${all.length} parts`); break; }
      case 'set_build': { // a wall type: layers from the outside in
        const L = (Array.isArray(op.layers) ? op.layers : fail('A wall type needs layers')).map((l) => { const [mat, t] = Array.isArray(l) ? l : [l.mat, l.t], x = mm(t, 'A layer thickness'); if (!MATERIALS[mat]) fail(`A layer is made of one of ${Object.keys(MATERIALS).join(', ')}`); if (!(x > 0)) fail('A layer needs a thickness'); return { mat, t: x }; }); if (!L.length || L.length > 12) fail('A wall type has 1 to 12 layers'); if (L.every((l) => l.mat === 'air')) fail('A wall cannot be only air');
        const name = String(op.name || 'Wall type').slice(0, 60), old = d.builds.find((b) => b.id === op.id); if (old) { for (const e of d.elements) if (e.build === old.id) touch(e); Object.assign(old, { name: op.name ? name : old.name, layers: L }); } else { let id = op.id || 'b1', n = 1; if (!/^[\w-]{1,40}$/.test(id)) fail('An id is letters, digits, - and _'); while (!op.id && d.builds.some((b) => b.id === id)) id = 'b' + (++n); d.builds.push({ id, name, layers: L }); } say(`${old ? 'Changed' : 'Added'} wall type ${op.name || old?.name || name}`); break; }
      case 'remove_build': { if (!d.builds.some((b) => b.id === op.id)) fail(`There is no wall type "${op.id}"`); if (d.elements.some((e) => e.build === op.id)) fail('That wall type is still used'); d.builds = d.builds.filter((b) => b.id !== op.id); say('Removed a wall type'); break; }
      case 'add_underlay': { const l = level(op.level ?? sortedLevels(d)[0].id), k = op.kind === 'dxf' ? 'dxf' : 'image', scale = op.scale == null ? 1 : mm(op.scale, 'scale'); if (!(scale > 0)) fail('scale must be more than 0'); if (!/^[\w-]{1,80}$/.test(op.asset || '')) fail('An underlay needs its file'); let n = 1; while (d.underlays.some((u) => u.id === 'u' + n)) n++; d.underlays.push({ id: 'u' + n, kind: k, asset: op.asset, name: String(op.name || 'Plan').slice(0, 80), level: l.id, at: op.at ? P(op.at, 'at') : [0, 0], scale, turn: 0, fade: k === 'dxf' ? 0.85 : 0.5, off: [], hidden: false }); say('Placed a drawing to trace'); break; }
      case 'set_underlay': { const u = d.underlays.find((x) => x.id === op.id) || fail('There is no such drawing'); if (op.level != null) u.level = level(op.level).id; if (op.at) u.at = P(op.at, 'at'); if (op.scale != null) { const x = mm(op.scale, 'scale'); if (!(x > 0)) fail('scale must be more than 0'); u.scale = x; } if (op.turn != null) u.turn = mm(op.turn, 'turn'); if (op.fade != null) u.fade = Math.max(0.05, Math.min(1, mm(op.fade, 'fade'))); if (op.hidden != null) u.hidden = !!op.hidden; if (op.off) u.off = [].concat(op.off).map(String); if (op.name) u.name = String(op.name).slice(0, 80); say(`Changed ${u.name}`); break; }
      case 'remove_underlay': { if (!d.underlays.some((x) => x.id === op.id)) fail('There is no such drawing'); d.underlays = d.underlays.filter((x) => x.id !== op.id); say('Removed the drawing'); break; }
      case 'add_level': {
        const height = op.height == null ? undefined : mm(op.height, 'height'); if (height != null) storey(height);
        const l = addLevel(d, { where: place(op.where), of: op.of == null ? sortedLevels(d).at(-1) : level(op.of), elev: op.elev == null ? undefined : high(mm(op.elev, 'elev')), height, name: op.name }); say(`Added level ${l.name}`); if (op.floor) floorIn(op.where === 'below' ? sortedLevels(d)[1] : l); break;
      }
      case 'set_level': { // a new height lifts the levels above, and the lowest level takes them all along
        const l = level(op.id); if (op.name != null) { const n = String(op.name).trim().slice(0, 60); if (!n) fail('A level needs a name'); if (taken(d.levels.filter((x) => x !== l), n)) fail(`There is a level called ${n} already`); l.name = n; }
        if (op.elev != null) { const z = high(mm(op.elev, 'elev')); if (d.levels.some((x) => x !== l && Math.abs(x.elev - z) < 1)) fail('There is already a level at that height'); const s = sortedLevels(d), i = s.indexOf(l), under = s[i - 1], over = s[i + 1], by = z - l.elev;
          if (!under) for (const x of s) x.elev += by; // the lowest one takes the building along
          else { if (z < under.elev) fail(`${l.name} is above ${under.name}, which is at ${Math.round(under.elev)} mm. It has to stay above it`); if (over && z > over.elev) fail(`${l.name} is below ${over.name}, which is at ${Math.round(over.elev)} mm. Move ${over.name} first, or make ${under.name} taller, which lifts them all`); l.elev = z; } }
        if (op.height != null) { const h = storey(mm(op.height, 'height')); const by = h - storeyOf(d, l); for (const x of d.levels) if (x.elev > l.elev) x.elev += by; l.height = h; }
        say(`Changed level ${l.name}`); break;
      }
      case 'remove_level': { // the levels above stay where they are, or with `lower` come down by its height
        const l = level(op.id), gone = levelGone(d, l.id), called = usualNames(d); if (d.levels.length === 1) fail('A building needs one level'); for (const e of d.elements.filter((x) => x.level === l.id)) if (d.elements.includes(e)) drop(e); retire(d, l.id); d.levels = d.levels.filter((x) => x !== l); d.rooms = d.rooms.filter((r) => r.level !== l.id); const under = d.underlays.filter((u) => u.level === l.id), home = gone.below || gone.above[0]; for (const u of under) u.level = home.id; if (op.lower) for (const x of d.levels) if (x.elev > l.elev) x.elev -= gone.by; called(l, !!op.lower); const up = !op.lower && gone.above.length; say(`Removed level ${l.name}${op.lower && gone.above.length ? '. The levels above came down' : up && gone.below ? `. ${gone.below.name} is now ${Math.round(gone.tall)} mm tall` : ''}${under.length ? `. ${under.map((u) => u.name).join(' and ')}, traced there, ${under.length > 1 ? 'are' : 'is'} now on ${home.name}` : ''}`); break; }
      case 'copy_level': { // the walls, openings, floor, columns, stairs and repeats of one level onto another (a new one above when `to` is blank). skip: openings that stay behind, solid: glass walls whose copy is a solid one
        const f = level(op.from), where = op.to == null && (op.where || !nextLevel(d, f.id)) ? place(op.where) : null, top = sortedLevels(d).at(-1), to = where ? addLevel(d, { where, of: f, name: op.name, height: storeyOf(d, f) }) : op.to == null ? nextLevel(d, f.id) : level(op.to);
        const groups = new Map(), regroup = (c) => { if (!c.group) return c; if (!groups.has(c.group)) groups.set(c.group, nextGroup(d, c.group, [...groups.values()])); return { ...c, group: groups.get(c.group) }; };
        const map = new Map(), src = d.elements.filter((e) => e.level === f.id && !['roof', 'railing'].includes(e.type) && !(e.type === 'stair' && !nextLevel(d, to.id)));
        if (d.elements.some((e) => e.level === to.id && e.type === 'wall')) fail(`${to.name} already has walls. Clear it first`);
        for (const e of src) { if (e.type === 'slab' && d.elements.some((x) => x.type === 'slab' && x.level === to.id)) continue; const { id, locked, ...c } = clone(e); if (op.solid?.includes(id)) Object.assign(c, { kind: 'solid', t: defOf('wall', 't', d.units) }); map.set(id, put({ ...regroup(c), level: to.id }).id); }
        for (const e of d.elements.filter((x) => TYPES[x.type].host && map.has(x.wall) && !op.skip?.includes(x.id))) { const { id, locked, ...c } = clone(e); map.set(id, put({ ...regroup(c), wall: map.get(e.wall) }).id); }
        for (const e of d.elements.filter((x) => x.type === 'repeat' && x.ids.some((i) => map.has(i)))) { const { id, locked, ...c } = clone(e); map.set(id, put({ ...regroup(c), ids: e.ids.filter((i) => map.has(i)).map((i) => map.get(i)) }).id); }
        const up = (i) => { const [a, b] = i.split('~'), [x, ...n] = (b || '').split('.'); return b ? `${map.get(a)}~${[map.get(x), ...n].join('.')}` : map.get(a) || i; };
        for (const r of d.rooms.filter((x) => x.level === f.id)) d.rooms.push({ ...r, ...(r.walls ? { walls: r.walls.map(up).sort() } : {}), id: nextRoom(d), level: to.id });
        if (where !== 'below') for (const r of d.elements.filter((x) => x.type === 'roof' && x.level === (where === 'top' ? top : f).id)) { touch(r); r.level = to.id; } // the roof goes up with the building
        say(`Copied ${f.name} to ${to.name}`); if (op.floor) floorIn(where === 'below' ? sortedLevels(d)[1] : to); break;
      }
      case 'name_room': {
        const l = level(op.level ?? sortedLevels(d)[0].id), at = P(op.at, 'at'), name = String(op.name || '').trim().slice(0, 60); if (!name) fail('A room needs a name');
        if (!(op.sure && actor === 'user') && !wallsRound(d, l.id, at)) fail(`There is no room at ${at.map(Math.round).join(', ')} on ${l.name}. A room is a space with walls all round it`); // sure: the point comes from a room that was found
        const old = op.instead ? d.rooms.find((r) => r.level === l.id && (r.id === op.instead || dist(r.at, op.instead) < 1)) : inRoom(l.id, at); if (old) d.rooms = d.rooms.filter((r) => r !== old); // the same room under another name
        const use = op.use ?? useAs(old, name); if (!USES.includes(use)) fail(`A room's use is one of ${USES.join(', ')}`);
        d.rooms.push({ id: old?.id || nextRoom(d), level: l.id, at, name, use }); say(`Named a room ${name}`); break;
      }
      case 'set_param': { if (!/^[A-Za-z_]\w*$/.test(op.name || '')) fail('A parameter name is letters, digits and _'); const expr = String(op.expr); checkSyntax(expr); const p = d.params.find((x) => x.name === op.name); if (p) p.expr = expr; else d.params.push({ name: op.name, expr }); makeScope(d.params).get(op.name); for (const e of d.elements) normal(d, e, true); say(`${op.name} = ${expr}`); break; }
      case 'remove_param': { if (!d.params.some((p) => p.name === op.name)) fail(`There is no parameter called "${op.name}"`); d.params = d.params.filter((p) => p.name !== op.name); try { for (const e of d.elements) normal(d, e, true); const s = makeScope(d.params); for (const p of d.params) s.get(p.name); } catch (x) { fail(`${op.name} is still used`); } say(`Removed ${op.name}`); break; }
      case 'set_site': { const s = d.site, lon0 = s.lon; for (const [k, lo, hi] of [['lat', -90, 90], ['lon', -180, 180], ['tz', -12, 14], ['north', -360, 360], ['ground', -1e6, 1e6]]) if (op[k] != null) { const x = mm(op[k], k); if (x < lo || x > hi) fail(k === 'ground' ? 'The ground outside is a kilometre up or down at most' : `${{ lat: 'The latitude', lon: 'The longitude', tz: 'Hours from UTC', north: 'North' }[k]} must be ${lo} to ${hi}`); s[k] = x; } if (op.place != null) s.place = String(op.place).slice(0, 80); if (s.sure && op.place != null && op.lat == null && op.lon == null && misnamed(s)) delete s.sure; /* another place, still at the spot of the first */ if (actor === 'user' ? op.sure === true || op.lat != null || op.lon != null : false) s.sure = true; else if (op.lat != null || op.lon != null) delete s.sure; /* only a person can say where the building is */ const far = op.tz == null && Math.abs(s.lon - lon0) > 2 && Math.abs(s.tz - s.lon / 15) > 0.75; if (far) s.tz = zoneAt(s.lon); say(`Changed the site${far ? `. ${zoneWords(s)}` : ''}`); break; }
      case 'set_sky': { // the air over the site, and the lamps round it: a reading of the sky overhead, or a city nearby
        const s = d.site, take = (k, to, lo, hi, what) => { if (op[k] == null) return false; const x = Number(op[k]); if (!Number.isFinite(x) || x < lo || x > hi) fail(`${what} must be ${lo} to ${hi}`); s[to] = x; return true; };
        take('haze', 'haze', 0, 2, 'Haze'); if (take('mag', 'skyMag', 14, 22, 'The sky overhead')) { s.skyMagAt = s.haze ?? SKY_START.haze; for (const k of ['town', 'townKm', 'townDir']) delete s[k]; }
        if (take('people', 'town', 100, 5e7, 'The people of the city')) { s.townKm = s.townKm ?? 0; s.townDir = s.townDir ?? 0; } if (op.km != null || op.dir != null) { if (!s.town) fail('Say how many people the city has first'); take('km', 'townKm', 0, 200, 'The way to the city, in km,'); take('dir', 'townDir', -360, 360, 'The direction of the city'); } say('Changed the air and city light'); break;
      }
      case 'set_section': { // where a section is cut: across the plan for A, along it for B. null: where it shows most
        if (op.which !== 'long' && op.which !== 'cross') fail('which is long or cross'); const at = op.at == null || op.at === '' ? null : P([mm(op.at, 'at'), 0], 'at')[0], { [op.which]: _was, ...rest } = d.sections || {}; d.sections = at == null ? rest : { ...rest, [op.which]: at }; if (!Object.keys(d.sections).length) delete d.sections; say(`Section ${op.which === 'long' ? 'A' : 'B'} is cut ${at == null ? 'where it shows most' : 'where you said'}`); break; }
      case 'set_targets': { for (const k of ['habitable', 'kitchen', 'glazing']) if (op[k] != null) { const x = mm(op[k], k), what = { habitable: 'The smallest habitable room', kitchen: 'The smallest kitchen', glazing: 'The least window area' }[k]; if (x < 0 || (k === 'glazing' && x > 1)) fail(`${what} must be ${k === 'glazing' ? '0 to 100 % of the floor' : '0 or more'}`); d.targets[k] = x; } say('Changed the room targets'); break; }
      case 'set_project': { if (op.name != null) d.name = String(op.name).slice(0, 80) || 'Untitled'; if (op.units != null) { if (!['m', 'mm', 'ft'].includes(op.units)) fail('units is m, mm or ft'); const was = usualOf(d.units).storey, now = usualOf(op.units).storey; d.units = op.units; if (!d.elements.length && d.levels.length === 1 && d.levels[0].height === was) d.levels[0].height = now; /* an empty building takes the usual storey of its units */ } say('Changed the project'); break; }
      default: if (LAND_OPS.includes(op.op)) { say(landOp(d, op, { P, mm, fail, actor })); break; } fail(`Unknown op "${op.op}"`);
    }
    if (was) followNames(d, was); if (CUTS.has(op.op) && d.rooms.length) relearnNames(d);
    if (actor !== 'user') { const now = plain(); if (now === is && sameLand(land)) log[told] = `${op.op}${op.id || op.name ? ` ${op.id || op.name}` : ''}: it was so already, nothing changed`; is = now; }
  }
  trueHeights(d); if (ops.length) faceOut(d); keepLocked(doc, d);
  const sc = scopeOf(d); for (const e of d.elements) if (TYPES[e.type].host) checkHosted(d, e, sc);
  if (d.elements.some((e) => e.type === 'dormer' && !d.elements.some((x) => x.id === e.roof))) fail('A dormer lost its roof');
  for (const e of d.elements) if (e.type === 'wall' && e.bow) { const L = dist(e.a, e.b); if (Math.abs(val(d, e, 'bow', sc)) > L / 2 + 0.5) fail(`${e.name || e.id} would be too short for its curve. ${tooBowed(L)}`); } // its ends came closer, or a parameter changed
  const was = new Map(doc.elements.map((e) => [e.id, e])); for (const e of d.elements) if (e.type === 'wall') tooLong(d, e, was.get(e.id), sc);
  remark(d, doc);
  return { doc: d, log, ids, changed: actor === 'user' || asKept(d) !== start || !sameLand(doc.land ?? null) };
}

// ── copies: one way to clone parts, used by copy, by repeats and when a repeat is turned into parts
const flipNum = (v) => (typeof v === 'number' ? -v + 0 : v === '' ? '' : `-(${v})`), turnNum = (v, deg) => (v === '' || v == null ? v : typeof v === 'number' ? Math.round((v + deg) * 1e4) / 1e4 : deg ? `(${v})+${deg}` : v), swap = { left: 'right', right: 'left', start: 'end', end: 'start', no: 'yes', yes: 'no' };
/** A move, turn and mirror: { map(point), deg, flip }. mirror 'x' swaps left and right, 'y' swaps up and down, both through `about`. */
export function spin({ by = [0, 0], deg = 0, about = [0, 0], flip = null }) {
  return { deg, flip, map: (p) => { const q = flip === 'x' ? [2 * about[0] - p[0], p[1]] : flip === 'y' ? [p[0], 2 * about[1] - p[1]] : p; return add(rot(q, deg, about), by); }, dir: (v) => { const a = flip ? turnNum(flipNum(v), flip === 'x' ? 180 : 0) : v; return turnNum(a, deg); } };
}
function middleOf(d, list) { const p = list.flatMap((e) => [e.a, e.b, Array.isArray(e.at) ? e.at : null, ...(e.pts || [])].filter(Boolean)); if (!p.length) return [0, 0]; const x = p.map((q) => q[0]), y = p.map((q) => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; }
/** A free name for the copy of a group. */
function nextGroup(d, name, taken = []) { const b = name.replace(/ \d+$/, ''); let n = 2; while (d.elements.some((e) => e.group === `${b} ${n}`) || taken.includes(`${b} ${n}`)) n++; return `${b} ${n}`; }
/** Layered walls remember which side faces the open air, so that building against that side, or copying them mirrored, does not turn them round. */
function faceOut(d) {
  const W = d.elements.filter((e) => e.type === 'wall' && e.build && e.kind !== 'curtain'); if (!W.length) return; const sc = scopeOf(d), seen = new Map();
  for (const e of W) { if (e.locked && e.out) continue; const open = openSides(d, e, sc, seen); if (open.length === 1) e.out = open[0] > 0 ? 'left' : 'right'; }
}
/** Rooms whose walls were all copied keep their names and uses in the copy. map: each wall's copy, there: the wall that stood there already in place of one. */
function nameCopies(d, rooms, map, there, at, lv) {
  for (const t of rooms) { const walls = t.walls?.length && t.walls.every((i) => map.has(i) || there.has(i)) && t.walls.some((i) => map.has(i)) && [...new Set(t.walls.map((i) => map.get(i) ?? there.get(i)))].sort(), level = lv ?? t.level; if (walls && wallsRound(d, level, at(t.at)) && !d.rooms.some((r) => r.level === level && r.walls?.join() === walls.join())) d.rooms.push({ ...t, id: nextRoom(d), level, at: at(t.at), walls }); }
}
const sameWall = (x, y) => x.type === 'wall' && isOpen(x) === isOpen(y) && x.level === y.level && (x.bow || 0) === (y.bow || 0) && (dist(x.a, y.a) < 3 && dist(x.b, y.b) < 3 || !x.bow && dist(x.a, y.b) < 3 && dist(x.b, y.a) < 3);
/** Whether a wall as high lies all along y already, and on past it, or is so much thicker that y would vanish in it. */
const runsIn = (d, x, y) => isWall(x) && !isOpen(y) && x.level === y.level && !x.bow && !y.bow && x.h === y.h && [y.a, y.b].every((p) => onSegment(p, x.a, x.b).d < Math.max(3, (wallT(d, x) - wallT(d, y)) / 2 + 1)) && Math.abs(cross(unit(sub(x.b, x.a)), unit(sub(y.b, y.a)))) < 0.01;
/** Specs of the clones of `list` under a spin, walls first: [[source, spec]]. An opening whose wall is cloned too names it in wallOf; one whose wall stays slides along it. */
export function cloneAll(d, list, T, sc = scopeOf(d)) {
  const set = new Set(list), src = [...list, ...d.elements.filter((e) => TYPES[e.type].host && !set.has(e) && list.some((w) => w.id === e.wall))], out = [];
  for (const e of src.sort((a, b) => (TYPES[a.type].host ? 1 : 0) - (TYPES[b.type].host ? 1 : 0))) {
    const { id, locked, group, ...c } = clone(e); if (e.type === 'repeat' || ('pts' in e && !e.pts)) continue;
    if (TYPES[e.type].host) {
      if (list.some((w) => w.id === e.wall)) { c.wallOf = e.wall; if (T.flip && e.type === 'door') c.side = swap[c.side]; }
      else { const w = byId(d, e.wall), line = wallPath(d, w, sc), q = line.at(val(d, e, 'at', sc)), r = line.near(T.map(q.p)); if (r.d > 50) continue; c.at = Math.round(r.s * 10) / 10; if (T.flip && e.type === 'door') c.hinge = swap[c.hinge]; }
    } else {
      for (const k of ['a', 'b', 'at']) if (Array.isArray(c[k])) c[k] = T.map(c[k]); if (c.pts) c.pts = c.pts.map(T.map); if ('dir' in c && c.dir !== '') c.dir = T.dir(c.dir);
      if (T.flip) { if (e.type === 'wall') { c.bow = flipNum(c.bow); c.lean = flipNum(c.lean); if (c.build) c.out = swap[c.out || 'right']; } if (e.type === 'stair') { c.turn = swap[c.turn]; if (swap[c.rail]) c.rail = swap[c.rail]; } }
    }
    out.push([e, c]);
  }
  return out;
}
function repeatable(d, e, need) { e.ids = e.ids.map((i) => { const x = need(i); if (x.type === 'repeat') fail('A repeat cannot repeat another one'); if ('pts' in x && !x.pts) fail(`${x.id} follows the walls and cannot be repeated`); return x.id; }); if (d.elements.some((x) => x !== e && x.id !== e.id && x.type === 'repeat' && x.ids.some((i) => e.ids.includes(i)))) fail('One of these is in another repeat already'); }
/** The live copies a repeat stands for: [{ e: element with its own id and `of`, the source's id }]. Copies that would fall on a wall that is there already, off their wall or over another opening are left out; `left` on the list says how many openings that took. `more` = copies other repeats made. */
export function copiesOf(d, rep, sc = scopeOf(d), more = []) {
  const v = (k) => val(d, rep, k, sc), list = rep.ids.map((i) => byId(d, i)).filter(Boolean), out = [], n = v('n'), n2 = v('n2'), about = rep.about || middleOf(d, list), walls = d.elements.filter((x) => x.type === 'wall'), taken = [...d.elements.filter((x) => TYPES[x.type].host), ...more.filter((x) => TYPES[x.type].host)], loose = list.filter((x) => TYPES[x.type].host && !rep.ids.includes(x.wall)).length; out.left = 0;
  for (let j = 0; j < n2; j++) for (let i = 0; i < n; i++) { if (!i && !j) continue; const map = new Map(); let made = 0;
    for (const [src, c] of cloneAll(d, list, spin({ by: [v('dx') * i + v('dx2') * j, v('dy') * i + v('dy2') * j], deg: v('turn') * i, about }), sc)) {
      if (c.wallOf) { const h = map.get(c.wallOf); if (!h) continue; c.wall = h; delete c.wallOf; } if (src.type === 'wall') { if (walls.some((x) => sameWall(x, c))) continue; walls.push(c); }
      const id = `${src.id}~${rep.id}.${j * n + i}`; map.set(src.id, id); const e = { id, of: src.id, ...c }; if (TYPES[c.type].host && !map.has(src.wall)) { const w = byId(d, c.wall), W = val(d, c, 'w', sc), L = wallPath(d, w, sc).len; if (c.at - W / 2 < -1 || c.at + W / 2 > L + 1 || taken.some((o) => o.wall === c.wall && overlap(d, e, o, sc))) continue; made++; taken.push(e); } out.push({ e });
    } out.left += loose - made; }
  return out;
}
/** 'open' is no floor area: a void over a room below, or a space open to the sky. */
export const USES = ['habitable', 'kitchen', 'wet', 'other', 'open'];
const useSaid = (n) => (/\b(court ?yard|void|light ?well|air ?shaft|open to (the )?(sky|below))\b/i.test(n) ? 'open' : /stair|upstairs|landing|entrance|pantry|store|closet/i.test(n) ? 'other' : /kitchen/i.test(n) ? 'kitchen' : /bath|toilet|wc|wash|powder|utility|shower|\bloos?\b|rest ?room|cloak ?room|lavatory/i.test(n) ? 'wet' : /bed|living|dining|study|family|office|guest|hall\b|lounge|\bmaster\b|nursery|\b(kid|child)|drawing ?room/i.test(n) ? 'habitable' : null);
export const guessUse = (n) => useSaid(n) || 'other';
/** The use of a room that gets another name. It is guessed from the name until the room has one; from then on it stays, whoever chose it. was: { name, use }, or nothing for a room with no name yet. */
export const useAs = (was, name) => (!was || (was.use === 'other' && !useSaid(was.name)) ? useSaid(name) || was?.use || 'other' : was.use);
/** What a new name says of the use of its room where that is something else than it is, or null. */
export const useOffered = (use, name) => { const u = useSaid(name); return u && u !== use ? u : null; };
