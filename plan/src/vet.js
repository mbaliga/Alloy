// Checks a plan before it is opened. A plan file can come from anyone, so every id, number and choice in it has to be what Plan itself would
// have written; only names and notes are free text, and the page escapes those where it shows them.
import { CLASSES, TURNS } from './osm.js';
import { USES } from './zoning.js';
import { PRESETS, TYPES, MOODS } from './sim.js';
import { readHeights } from './ground.js';

const ID = /^[\w.:~@ -]{1,160}$/, LINK = /^[\w.:~@, <>|-]{1,400}$/, OPS = new Set(['set_street', 'set_block', 'add_street', 'remove_street', 'set_junction', 'add_plot', 'update_plot', 'remove_plot', 'remove_building', 'add_place', 'remove_place']);
const bad = (what) => { throw Object.assign(new Error(`This plan file is damaged: ${what}.`), { what }); }, obj = (v, what) => (v && typeof v === 'object' && !Array.isArray(v) ? v : bad(`${what} is missing`)), list = (v, what) => (Array.isArray(v) ? v : bad(`${what} is missing`));
const num = (v, what) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e9 ? v : bad(`${what} is not a number`)), id = (v, what, re = ID) => (typeof v === 'string' && re.test(v) && v !== '__proto__' ? v : bad(`${what} has a wrong id`)), text = (v, what) => (typeof v === 'string' && v.length <= 600 ? v : bad(`${what} has a wrong name`)), one = (v, of, what) => (typeof v === 'string' && Object.hasOwn(of, v) ? v : bad(`${what} is of no known kind`));
const line = (v, min, what) => { if (list(v, what).length < min) bad(`${what} has too few points`); for (const p of v) { if (!Array.isArray(p) || p.length !== 2) bad(`${what} has a wrong point`); num(p[0], what); num(p[1], what); } }, ids = (v, what) => list(v, what).forEach((q) => id(q, what));
const SIGNS = Object.fromEntries(Object.keys(TURNS).map((k) => [k, 1])), PHASING = { paired: 1, split: 1 }, KINDS = { transit: 1, school: 1, health: 1, food: 1, park: 1 }, JUNCTION = { signal: 1, priority: 1, allway: 1, roundabout: 1 };
const NUMS = new Set(['f', 'b', 'speed', 'laneW', 'foot', 'cycle', 'levels', 'h', 'x', 'y', 'far', 'cover', 'setback', 'floorH', 'maxH', 'homeSize', 'perHome', 'officeJob', 'shopJob', 'carsPerHome', 'slot', 'offset', 'radius', 'minutes', 'n', 'sec', 'level', 'drive', 'free', 'informed', 'pace']);
/** One record: its lists and choices are checked by name, and anything else in it has to be a number, a yes or no, or a plain word. */
function record(o, what, must = []) {
  obj(o, what); for (const k of must) if (o[k] == null) bad(`${what} has no ${k}`);
  for (const [k, v] of Object.entries(o)) {
    if (v == null) continue; if (k === 'name') text(v, what); else if (NUMS.has(k)) num(v, `${k} of ${what}`); else if (k === 'pts') line(v, 2, what); else if (k === 'ring' && Array.isArray(v)) line(v, 3, what); else if (k === 'line') line(v, 2, what); else if (k === 'holes') list(v, what).forEach((h) => line(h, 3, what)); else if (k === 'nodes' || k === 'ids') ids(v, what); else if (k === 'green') list(v, what).forEach((g) => num(g, what));
    else if (k === 'cls') one(v, CLASSES, what); else if (k === 'phasing') one(v, PHASING, what); else if (k === 'set') record(v, what); else if (k === 'park') { if (typeof v !== 'boolean') num(v, what); } else if (typeof v === 'object') bad(`${what} has something in it that does not belong`); else if (typeof v === 'string') id(v, what); else if (typeof v === 'number') num(v, what);
  }
  return o;
}
const op = (o) => { if (!OPS.has(o?.op)) bad('an option has a step Plan does not know'); record(o, 'a step', { set_street: ['ids', 'set'], set_block: o.on ? ['ids', 'x', 'y'] : ['ids'], add_street: ['id', 'pts', 'cls', 'f', 'b', 'speed', 'laneW'], set_junction: ['at'], add_plot: ['id', 'ring'], update_plot: ['id', 'set'], add_place: ['id', 'kind', 'x', 'y'] }[o.op] || ['id']); if (o.op === 'set_junction' && o.type != null) one(o.type, JUNCTION, 'a junction'); if (o.op === 'add_place') one(o.kind, KINDS, 'a place'); for (const s of [o, o.set || {}]) if (s.use != null) one(s.use, USES, 'a plot'); };
const shares = (o, of, what) => { for (const [k, v] of Object.entries(obj(o, what))) { one(k, of, what); if (num(v, what) < 0) bad(`${what} has a number under nought`); } };
const drivers = (d) => { obj(d, 'the drivers'); delete d.label; if (d.preset !== 'own') one(d.preset, PRESETS, 'the drivers'); for (const [k, of] of [['mix', TYPES], ['moods', MOODS]]) { shares(d[k], of, 'the drivers'); if (!Object.values(d[k]).some((v) => v > 0)) d[k] = { ...(PRESETS[d.preset] || PRESETS.lanes)[k] }; /* nobody at all on the road: older versions could save that */ } for (const k of ['free', 'informed']) num(d[k], 'the drivers'); if (d.pace != null) num(d.pace, 'the drivers'); };
/** Inside a tuning: numbers, with ids only where Plan puts them. */
const tuned = (v, k) => { if (v == null || typeof v === 'boolean') return; if (typeof v === 'number') return void num(v, 'the tuning'); if (typeof v === 'string') return void (['at', 'ats', 'id', 'road', 'node', 'key', 'from', 'ways'].includes(k) ? id(v, 'the tuning', LINK) : bad('the tuning has a wrong value')); for (const [q, w] of Object.entries(v)) { if (!Array.isArray(v)) id(q, 'the tuning', LINK); tuned(w, Array.isArray(v) ? k : q); } };

/** The heights under a plan: free ones and surveys, each checked as a file with heights is. */
const heights = (g) => { const one = (r, what) => { try { const out = { ...readHeights(obj(r, what)), ...(r.cell == null ? {} : { cell: num(r.cell, what) }) }; return Object.assign(Object.fromEntries(Object.keys(r).filter((k) => k in out).map((k) => [k, out[k]])), out); } catch (e) { return bad(`${what} cannot be read${e.what ? '' : ` (${e.message.replace(/\.$/, '')})`}`); } }, seen = new Set(), surveys = list(g.surveys || [], 'the list of surveys').map((r) => one(r, 'a survey')); for (const s of surveys) { if (seen.has(s.id)) bad('two surveys have one id'); seen.add(s.id); } return { ...(g.free ? { free: one(g.free, 'the ground') } : {}), ...(g.surveys ? { surveys } : {}) }; };

/** Returns the plan with what older files lack filled in, or throws saying what is wrong with it. */
export function vet(p) {
  const b = obj(p.base, 'the map'); text(b.name ?? '', 'the map'); if (list(b.origin, 'the map').length !== 2 || list(b.box, 'the map').length !== 4) bad('the map has no place'); [...b.origin, ...b.box].forEach((v) => num(v, 'the map'));
  if (b.city != null) text(b.city, 'the map'); if (b.outline != null) line(b.outline, 3, 'the region'); if (b.ground != null) b.ground = heights(obj(b.ground, 'the ground')); for (const w of b.walks || []) if (Array.isArray(w?.nodes)) w.nodes = w.nodes.map((q) => (typeof q === 'string' ? q.replace('<', '~').replace('>', '~~') : q)); // how cut paths were named at first
  for (const r of b.roads) { record(r, 'a street', ['id', 'cls', 'f', 'b', 'speed', 'laneW', 'nodes', 'pts']); if (r.nodes.length !== r.pts.length) bad('a street has a wrong point'); } b.rails = b.rails || []; b.signals = b.signals || [];
  for (const [k, what, must] of [['walks', 'a path', ['nodes', 'pts']], ['buildings', 'a building', ['id', 'ring', 'levels', 'h']], ['areas', 'an area', ['id', 'kind']], ['places', 'a place', ['id', 'kind', 'x', 'y']], ['rails', 'a railway', ['pts']]]) for (const r of list(b[k], what)) record(r, what, must); for (const a of b.areas) if (!a.ring && !a.line) bad('an area has no outline'); ids(b.signals, 'the map');
  if (b.turns) for (const t of list(b.turns, 'the turns')) { record(t, 'a turn', ['id', 'kind', 'from', 'via', 'to']); one(t.kind, SIGNS, 'a turn'); }
  if (b.signs) for (const t of list(b.signs, 'the signs')) { record(t, 'a sign', ['at', 'kind']); one(t.kind, { stop: 1, give_way: 1 }, 'a sign'); if (t.dir != null) one(t.dir, { forward: 1, backward: 1 }, 'a sign'); }
  for (const k of ['blocks', 'minis']) ids((b[k] = b[k] || []), 'the map'); const s = obj(b.source, 'the source of the map'); for (const k of ['from', 'credit', 'licence', 'date']) if (s[k] != null) text(s[k], 'the source of the map'); if (s.more) ids(s.more, 'the source of the map'); for (const v of Object.values(obj(b.quality, 'the map'))) if (v != null) num(v, 'the map'); if (b.earth != null) id(b.earth, 'the map');
  return vetSteps(p);
}
/** The same for all but the map: run on every change too, so that nothing goes into a plan that it could not be opened with again. */
export function vetSteps(p) {
  text(p.name ?? '', 'the plan');
  const seen = new Set(); for (const o of p.options) { id(obj(o, 'an option').id, 'an option'); text(o.name, 'an option'); if (seen.has(o.id)) bad('two options have one id'); seen.add(o.id); list(o.ops, 'an option').forEach(op); if (o.id === 'today' && o.ops.some((q) => !['set_street', 'set_junction', 'set_block'].includes(q.op))) bad('Today has a step in it that belongs to an option'); } if (!seen.has('today')) bad('it has no Today'); if (!seen.has(p.active)) p.active = 'today';
  p.locks = p.locks || []; ids(p.locks, 'the locks'); obj(p.settings, 'the settings'); one(p.settings.phasing, PHASING, 'the settings'); if (p.settings.like != null) one(p.settings.like, PRESETS, 'the settings'); drivers(p.drivers);
  const t = obj(p.traffic, 'the traffic'); one(t.peak, { am: 1, pm: 1 }, 'the traffic'); num(t.level ?? 1, 'the traffic'); if (t.drive != null) num(t.drive, 'the traffic'); t.gates = t.gates || {}; counted(t, p.counts || {});
  if (t.other != null) { const o = obj(t.other, 'the traffic'); one(o.peak, { am: 1, pm: 1 }, 'the traffic'); if (o.peak === t.peak) bad('the counts of the other peak are of this one'); obj(o.gates, 'the counts of the other peak'); counted(o, obj(o.counts, 'the counts of the other peak')); if (o.fit) shares(o.mix, TYPES, 'the tuning'); if (o.pace != null) num(o.pace, 'the tuning'); }
  return p;
}
/** What was counted for one peak, t: its ways in and its tuning, counts: its junctions. */
function counted(t, counts) {
  for (const [k, g] of Object.entries(t.gates)) { id(k, 'a count'); if (obj(g, 'a count').in == null && g.out == null) bad('a count is missing'); for (const q of ['in', 'out']) if (g[q] != null) num(g[q], 'a count'); }
  if (t.fit) { const { was, tuned: set, ...rest } = obj(t.fit, 'the tuning'); obj(rest.cut, 'the tuning'); list(rest.turns, 'the tuning'); obj(rest.report, 'the tuning'); tuned(rest); for (const d of [was, set]) if (d) drivers(d); }
  for (const [k, c] of Object.entries(counts)) {
    id(k, 'a count'); num(obj(c, 'a count').minutes, 'a count'); if (c.when != null) text(c.when, 'a count'); for (const [q, n] of Object.entries(obj(c.turns, 'a count'))) { id(q, 'a count', LINK); shares(n, TYPES, 'a count'); } for (const [q, n] of Object.entries(c.queue || (c.queue = {}))) { id(q, 'a count', LINK); num(n, 'a count'); }
    if (c.green) list(c.green, 'a count').forEach((g) => num(g, 'a count')); if (c.phasing != null) one(c.phasing, PHASING, 'a count'); if (c.flow) { id(obj(c.flow, 'a count').from, 'a count', LINK); num(c.flow.n, 'a count'); num(c.flow.sec, 'a count'); }
  }
}
