// The Plan document. The map as imported is never changed: an option is a list of typed ops over it, so options can be compared, undone
// and shared apart from the OpenStreetMap data underneath. The steps of Today are corrections of that map: they hold in every option. The UI, the rules and an AI model all change a plan through applyOps.
import { hyp, nearest, cross, area, dedupe, bounds, centroid, simple } from './geo.js';
import { CLASSES, kindOf } from './osm.js';
import { USES, PLOT_DEFAULTS, plotFacts, firstSetback } from './zoning.js';
import { PRESETS } from './sim.js';
import { hourOf } from './demand.js';
import { buildNetwork } from './network.js';
import { armsOf, cleanCount, FIT, fitHelp } from './count.js';
import { newBuildings, withBuildings, SOURCES } from './footprints.js';
import { parkGone } from './land.js';
import { driversFor } from './where.js';
import { vet, vetSteps } from './vet.js';
import { headingOf, twins, mateOf, inLine } from './street.js';
import { wayOf } from './place.js';
import { GROUND_OPS } from './ground.js';
import { setShares } from './shares.js';
import { blocksOn, spotFor, setBlock, makeWay, pushOut } from './blocks.js';

export const FORMAT = 'alloy-plan', VERSION = 1;
const usual = (s) => ((s.like ?? (s.left ? 'mixed' : 'lanes')) === 'mixed' ? { preset: 'mixed', phasing: 'split' } : { preset: 'lanes', phasing: 'paired' }); // what Plan starts with: by the side of the road, unless the place says otherwise (settings.like)
const driversOf = (preset) => ({ preset, ...structuredClone(PRESETS[preset]), label: undefined });
export function newProject(base, name) {
  const { preset } = driversFor(...base.origin), s = { left: base.left, ...(preset === (base.left ? 'mixed' : 'lanes') ? {} : { like: preset }) }, u = usual(s);
  return { format: FORMAT, version: VERSION, name: name || base.name, base, settings: { left: s.left, phasing: u.phasing, ...(s.like ? { like: s.like } : {}) }, drivers: driversOf(u.preset), traffic: { level: 1, peak: 'pm', gates: {} }, options: [{ id: 'today', name: 'Today', ops: [] }], active: 'today', locks: [] };
}
export function readProject(text) {
  let p; try { p = JSON.parse(text); } catch { throw new SyntaxError('This plan file is damaged or cut short, so it cannot be opened.'); } if (p?.format !== FORMAT) throw new Error('This is not an Alloy Plan file.'); if (p.version > VERSION) throw new Error('This plan was made with a newer version of Alloy Plan.');
  if (!p.base?.roads || !Array.isArray(p.options) || !p.options.length) throw new Error('This plan file is damaged: its map or its options are missing.'); return toldApart(vet(p));
}
export const optionOf = (p, id = p.active) => p.options.find((o) => o.id === id);

const n = (v, lo, hi, what) => { const x = Number(v); if (!Number.isFinite(x) || x < lo || x > hi) throw new Error(`${what} has to be between ${lo} and ${hi}.`); return x; };
const pt = (q) => { if (!Array.isArray(q) || q.length !== 2 || !q.every(Number.isFinite)) throw new Error('A point is [x, y] in metres.'); return [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]; };
/** The outline of a plot: closed once, one way round, big enough and never across itself, because an outline that crosses itself has no true area. */
const outline = (pts) => { if (!Array.isArray(pts)) throw new Error('A plot needs three corners or more and at least 30 m².'); const ring = dedupe(pts.map(pt)); if (ring.length < 3) throw new Error('A plot needs three corners or more and at least 30 m².'); if (!simple(ring)) throw new Error('The outline of a plot cannot cross itself.'); if (Math.abs(area(ring)) < 30) throw new Error('A plot needs three corners or more and at least 30 m².'); return area(ring) < 0 ? ring.reverse() : ring; };
const NEAR = 200, NETS = new WeakMap();
/** The streets within reach of one corner: all that decides what the junction there is. */
const around = (roads, at) => { const r = roads.find((q) => q.nodes.includes(at)); if (!r) return roads; const [x, y] = r.pts[r.nodes.indexOf(at)]; return roads.filter((q) => nearest(q.pts, x, y).d < NEAR); };
/** What the network needs to know of a plan besides its streets. */
export const netOpts = (v) => ({ left: v.left, signals: v.signals, signs: v.signs, control: v.control, phasing: v.phasing, turns: v.turns, blocks: v.blocks, box: v.box });
/** The new roundabout that took in a corner, whichever of the corners of the crossing it is asked by. */
export const roundAt = (v, at) => v.rounds?.find((r) => r.at === at || r.nodes?.includes(at));
/** The junction at a corner as the drivers would find it, or undefined: also where a new roundabout has taken its place. */
function junctionAt(v, at) { if (roundAt(v, at)) return undefined; let m = NETS.get(v); if (!m) NETS.set(v, (m = new Map())); if (!m.has(at)) m.set(at, buildNetwork(around(v.roads, at), netOpts(v)).byKey.get(at)); return m.get(at); }
/** Every corner a junction is known by: its own, and those of the crossing it is part of. What is set, locked or corrected at one of them holds for all. */
export const cornersOf = (view, net, at) => { const r = roundAt(view, at), j = net?.byKey.get(at); return [...new Set([r?.at, j?.setAt, ...(r?.nodes || []), ...(j?.nodes || []), ...(j?.crossing || []), at].filter((q) => q != null))]; };
/** The count that was made at a junction, found by any of its corners: closing up or correcting a crossing can change the one it goes by. */
export const countKey = (p, j) => (j ? [j.key, ...j.nodes].find((n) => p.counts?.[n]) ?? null : null);
const named = (v, most) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most).trim();
/** The names of a plan's options are told apart whatever the case: a comparison, a file and the history know an option by its name. */
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A name no other option has: with a number behind it when one does. */
function ownName(options, name, most = 40) { let out = name; for (let i = 2; options.some((o) => sameName(o.name, out)); i++) { const no = ` ${i}`; out = name.slice(0, most - no.length).trim() + no; } return out; }
/** The next letter that is free: Option A, Option B. */
function nextLetter(options) { for (let i = 1; i <= 26; i++) { const name = `Option ${String.fromCharCode(64 + i)}`; if (!options.some((o) => sameName(o.name, name))) return name; } return ownName(options, 'Option'); }
/** Options that came in with one name, from a file made before names were kept apart or from two plans brought together, get a number. */
function toldApart(p) { const seen = []; let any = false; const options = p.options.map((o) => { const name = ownName(seen, String(o.name ?? 'Option')); seen.push({ name }); if (name === o.name) return o; any = true; return { ...o, name }; }); return any ? { ...p, options } : p; }
const JTYPES = ['signal', 'priority', 'allway', 'roundabout'];
const STREET = { f: [0, 6, 'Lanes'], b: [0, 6, 'Lanes'], speed: [5, 120, 'The speed limit'], laneW: [2.2, 5, 'Lane width'], foot: [0, 12, 'Footpath width'], cycle: [0, 5, 'Cycle track width'], park: [0, 6, 'Parking width'] };
export const PLACES = { transit: 'Transit stop', school: 'School', health: 'Health care', food: 'Food shop', park: 'Park' };

/** Checks one op against the plan it will change and returns it cleaned. Throws with a plain reason. */
function clean(op, view, project) {
  const locked = (id) => { if (project.locks.includes(id)) throw new Error('That is locked. Unlock it first.'); };
  const roads = view.source || view.roads; // as drawn: a roundabout takes the junction in its middle out of view.roads
  const newId = (k) => { const used = idsIn(view, project); if (op.id == null) { let i = 1; while (used.has(k + i)) i++; return k + i; } const id = String(op.id); if (used.has(id)) throw new Error(`There is a "${id.slice(0, 40)}" already. Leave the id out for something new.`); return id; };
  const street = (id) => { const r = roads.find((q) => q.id === id); if (!r) throw new Error('No such street in this plan.'); locked(id); return r; };
  switch (op.op) {
    case 'set_street': {
      const ids = [...new Set(op.ids || [op.id])]; if (!ids.length) throw new Error('Say which street.'); const set = {};
      for (const [k, v] of Object.entries(op.set || {})) { if (STREET[k]) { set[k] = n(v, ...STREET[k]); if (k === 'f' || k === 'b') set[k] = Math.round(set[k]); } else if (k === 'closed') set.closed = !!v; else if (k === 'name') set.name = String(v).slice(0, 80); else if (k === 'cls') { if (!CLASSES[v]) throw new Error('No such kind of street.'); set.cls = v; } else throw new Error(`A street has no "${k}" to set.`); }
      if (!Object.keys(set).length) throw new Error('Nothing to change.');
      for (const id of ids) { const r = street(id); if ((set.f ?? r.f) + (set.b ?? r.b) < 1) throw new Error('A street needs at least one lane. Close it instead.'); }
      return { op: 'set_street', ids, set };
    }
    case 'add_street': {
      const pts = (op.pts || []).map(pt); if (pts.length < 2) throw new Error('A street needs two points or more.'); let L = 0; for (let i = 1; i < pts.length; i++) L += hyp(pts[i - 1], pts[i]); if (L < 8) throw new Error('That street is too short.');
      const cls = CLASSES[op.cls] ? op.cls : 'residential', C = CLASSES[cls];
      return { op: 'add_street', id: newId('s'), pts, cls, name: String(op.name || '').slice(0, 80), f: Math.round(n(op.f ?? C.lanes, 0, 6, 'Lanes')), b: Math.round(n(op.b ?? C.lanes, 0, 6, 'Lanes')), speed: n(op.speed ?? C.speed, 5, 120, 'The speed limit'), laneW: n(op.laneW ?? C.laneW, 2.2, 5, 'Lane width'), ...(op.over ? { over: true } : {}) };
    }
    case 'remove_street': { const r = street(op.id); if (!r.added) throw new Error('That street is on the map today. Close it to cars instead.'); return { op: 'remove_street', id: op.id }; }
    case 'set_junction': {
      const asked = String(op.at); if (!roads.some((r) => r.nodes.includes(asked))) throw new Error('No junction there.');
      const now = junctionAt(view, asked), round = roundAt(view, asked), at = round ? round.at : now?.setAt ?? now?.crossing[0] ?? asked; for (const k of new Set([asked, at, ...(now?.nodes || []), ...(now?.crossing || []), ...(round?.nodes || [])])) locked('j' + k); // one crossing, whichever of its corners it is asked by
      const o = { op: 'set_junction', at }; if (op.type !== undefined) { if (op.type !== null && !JTYPES.includes(op.type)) throw new Error(`A junction is one of ${JTYPES.join(', ')}.`); o.type = op.type; }
      if (op.cycle !== undefined) o.cycle = n(op.cycle, 30, 240, 'The cycle'); if (op.green != null) { if (!Array.isArray(op.green)) throw new Error('Green times are a list, one for each phase.'); o.green = op.green.map((g) => n(g, 5, 200, 'Green time')); } if (op.phasing !== undefined) { if (!['paired', 'split'].includes(op.phasing)) throw new Error('Phasing is paired or split.'); o.phasing = op.phasing; } if (op.offset !== undefined) o.offset = n(op.offset, -240, 240, 'The offset');
      if (op.main !== undefined) { o.main = op.main === null ? null : String(op.main); if (o.main !== null) { const near = new Set(now?.crossing || round?.nodes || [at]); if (!roads.some((r) => r.id === o.main && r.nodes.some((q) => near.has(q)))) throw new Error('That street does not come to this junction.'); } }
      return effect(o, view);
    }
    case 'set_block': {
      const ids = [...new Set(op.ids || [op.id])]; for (const id of ids) street(id); if (!ids.length) throw new Error('Say which street.'); if (op.on) return { op: 'set_block', ...spotFor(view, ids, op.x == null || op.y == null ? null : pt([Number(op.x), Number(op.y)])), on: true };
      const at = new Set(blocksOn(view, ids)), has = (r) => r.nodes.some((n) => at.has(n)); if (!at.size) throw new Error('There are no bollards or gate on that street.'); for (const r of roads) if (has(r)) locked(r.id); return { op: 'set_block', ids: ids.filter((id) => has(street(id))), on: false };
    }
    case 'add_plot': { const ring = outline(op.ring), set = plotSet(op), first = set.setback === undefined && set.use !== 'park' ? firstSetback(ring, set.cover) : PLOT_DEFAULTS.setback; return { op: 'add_plot', id: newId('p'), ring, ...set, ...(first < PLOT_DEFAULTS.setback ? { setback: first } : {}) }; }
    case 'update_plot': { if (!view.plots.some((p) => p.id === op.id)) throw new Error('No such plot.'); locked(op.id); const set = plotSet(op.set || {}, true); if (op.set?.ring) set.ring = outline(op.set.ring); if (!Object.keys(set).length) throw new Error('Nothing to change.'); return { op: 'update_plot', id: op.id, set }; }
    case 'remove_plot': if (!view.plots.some((p) => p.id === op.id)) throw new Error('No such plot.'); locked(op.id); return { op: 'remove_plot', id: op.id };
    case 'remove_building': if (!view.buildings.some((b) => b.id === op.id)) throw new Error('No such building.'); locked(op.id); return { op: 'remove_building', id: op.id };
    case 'add_place': if (!PLACES[op.kind]) throw new Error(`A place is one of ${Object.keys(PLACES).join(', ')}.`); { const [x, y] = pt([Number(op.x), Number(op.y)]); return { op: 'add_place', id: newId('k'), kind: op.kind, name: String(op.name || PLACES[op.kind]).slice(0, 80), x, y }; }
    case 'remove_place': if (/^(park|school):/.test(op.id)) throw new Error('That belongs to a plot. Change the use of the plot instead.'); if (!view.places.some((p) => p.id === op.id)) throw new Error('No such place.'); return { op: 'remove_place', id: op.id };
    default: throw new Error(`Plan has no "${op.op}" step.`);
  }
}
function plotSet(o, partial) {
  const s = {}, P = { far: [0.05, 25, 'Floor space ratio'], cover: [0.02, 1, 'Coverage'], setback: [0, 40, 'Setback'], floorH: [2.4, 8, 'Floor height'], maxH: [0, 400, 'Height limit'], homeSize: [15, 600, 'Home size'], perHome: [1, 12, 'People per home'], carsPerHome: [0, 5, 'Cars per home'] };
  if (o.use !== undefined) { if (!USES[o.use]) throw new Error(`A plot is one of ${Object.keys(USES).join(', ')}.`); s.use = o.use; } else if (!partial) s.use = PLOT_DEFAULTS.use;
  for (const k in P) if (o[k] !== undefined) s[k] = n(o[k], ...P[k]); if (o.name !== undefined) s.name = String(o.name).slice(0, 80); return s;
}
/** Every id that is in use or ever was. One that was taken out is not given out again: junctions, locks and steps may still name it. */
function idsIn(view, project) {
  const used = new Set([...(view.source || view.roads), ...view.plots, ...view.places, ...view.buildings].map((q) => q.id)), add = (v) => { used.add(v); used.add(v.replace(/^j(?=[a-z]\d)/, '').replace(/^([a-z]\d+)[:x~].*$/, '$1')); };
  for (const o of project.options) for (const q of o.ops) for (const v of [q.id, q.at, ...(q.ids || [])]) if (v != null) add(String(v)); for (const id of project.locks) add(String(id)); return used;
}
const LOST = 5; // seconds of amber and all-red after each green, as in network.js
/** Greens in the same proportion that come to `sum` seconds in all, none under 7. */
function shareOut(greens, sum) { const s = greens.reduce((a, b) => a + b, 0), g = greens.map((v) => Math.max(7, Math.round((v * sum) / s))); for (let d = sum - g.reduce((a, b) => a + b, 0); d; d -= Math.sign(d)) { const i = g.reduce((m, v, k) => (v > g[m] ? k : m), 0); g[i] += Math.sign(d); } return g; }
/** Looks at what a junction step comes to on the streets as they are, and refuses one that would change nothing. */
function effect(o, view) {
  if (o.main !== undefined && o.type === undefined && !['priority', undefined].includes(junctionAt(view, o.at)?.control)) throw new Error('One street goes first only where there is give way. Choose Give way first.');
  if (o.type === null) { if (!view.set.has(o.at)) throw new Error('This junction is as it was already.'); return { op: o.op, at: o.at, type: null }; }
  const see = () => { const v = { ...view, roads: around(view.source, o.at), rounds: undefined, control: structuredClone(view.control) }; setJunction(v, o); cutRounds(v); return [v, junctionAt(v, o.at)]; }; let [v, j] = see(); const few = 'Fewer than three streets that are open to cars meet there.';
  if (o.type === 'roundabout') { if (!roundAt(v, o.at)) throw new Error(few); } else if (o.type && j?.control !== o.type) throw new Error(j?.control === 'roundabout' ? 'Plan cannot change a roundabout that is on the map yet.' : few);
  if (o.main !== undefined) { if (j?.control !== 'priority') throw new Error('One street goes first only where there is give way. Choose Give way first.'); const was = view.control[o.at]?.main ?? null; if (o.main === null ? was === null : was === o.main || (junctionAt(view, o.at)?.main?.by === 'you' && junctionAt(view, o.at).main.id === j.main?.id)) throw new Error(o.main === null ? 'Plan picks the main road here already.' : 'That is the main road there already.'); if (o.main !== null && j.main?.by !== 'you') throw new Error('No traffic comes in from that street, so it cannot go first.'); return o; }
  if (o.cycle === undefined && !o.green && !o.phasing && o.offset === undefined) { if (roundAt(view, o.at) ? o.type === 'roundabout' : junctionAt(view, o.at)?.control === o.type) throw new Error('That is how the junction is already.'); return o; } if (j?.control !== 'signal') throw new Error('There are no signals at this junction. Put signals there first.');
  const k = j.plan.phases.length; if (o.green && o.green.length !== k) throw new Error(`This junction has ${k} phase${k === 1 ? '' : 's'}, so it takes ${k} green time${k === 1 ? '' : 's'}.`);
  if (o.cycle !== undefined) { const min = k * (7 + LOST); if (o.cycle < min) throw new Error(`With ${k} phases the whole round takes ${min} s or more.`); o.green = shareOut(o.green || j.plan.phases.map((p) => p.green), Math.round(o.cycle) - k * LOST); o.cycle = Math.round(o.cycle); }
  return o;
}
/** Puts one junction step into the view. What was seen on the street (a count) is what a junction goes back to. */
function setJunction(v, op) { const { op: _, at, ...rest } = op, was = v.control[at] || {}; if (rest.phasing && !rest.green) delete was.green; if (rest.main === null) { delete was.main; delete rest.main; } if (rest.type === null) { if (v.seen[at]) v.control[at] = { ...v.seen[at] }; else delete v.control[at]; } else v.control[at] = { ...was, ...rest }; }
const cutRounds = (v) => { for (const [at, c] of Object.entries(v.control)) if (c.type === 'roundabout') cutRoundabout(v, at); };

/** Ops that hold for every option, so that options are always compared on the same day with the same drivers. */
const SHARED = {
  set_traffic(p, op, by) { const t = p.traffic; if (op.gate !== undefined && by !== 'user') throw new Error('Only you can put in a count.'); if (op.level !== undefined) t.level = n(op.level, 0, 5, 'The traffic level'); let turned = ''; if (op.peak !== undefined) { if (!['am', 'pm'].includes(op.peak)) throw new Error('The peak is am or pm.'); turned = turnTo(p, op.peak); } if (op.drive !== undefined) t.drive = n(op.drive, 0, 1.5, 'The share of trips by vehicle'); if (op.gate !== undefined) { const k = String(op.gate); if (op.in === null) delete t.gates[k]; else { if (op.in === undefined && op.out === undefined) throw new Error('Say how many come in or go out.'); t.gates[k] = { ...t.gates[k], ...(op.in !== undefined ? { in: n(op.in, 0, 12000, 'A count') } : {}), ...(op.out !== undefined ? { out: n(op.out, 0, 12000, 'A count') } : {}) }; } } return op.drive !== undefined ? `${Math.round(t.drive * 100)} % of trips by vehicle` : op.level !== undefined ? `All traffic at ${Math.round(t.level * 100)} %` : op.peak ? `${op.peak === 'am' ? 'Morning peak' : 'Evening peak'}${turned}` : 'Count set'; },
  set_drivers(p, op) { const d = p.drivers; if (op.preset) { if (!PRESETS[op.preset]) throw new Error('No such set of drivers.'); p.drivers = { ...driversOf(op.preset), set: true }; return PRESETS[op.preset].label; } for (const k of ['mix', 'moods']) if (op[k]) { const set = {}; for (const q in op[k]) { if (!Object.hasOwn(PRESETS.mixed[k], q)) throw new Error(`No drivers called "${q}".`); set[q] = n(op[k][q], 0, 1, 'A share'); } const now = setShares(d[k], set, PRESETS[usual(p.settings).preset][k]); if (!now) throw new Error(k === 'mix' ? 'At least one kind of vehicle has to be on the road.' : 'At least one kind of driver has to be on the road.'); d[k] = now; } for (const k of ['free', 'informed']) if (op[k] !== undefined) d[k] = n(op[k], 0, 1, 'A share'); d.preset = 'own'; return 'Drivers changed'; },
  set_setting(p, op) { if (op.key === 'left') { const was = usual(p.settings), now = usual({ ...p.settings, left: !!op.value }); p.settings.left = !!op.value; if (!p.drivers.set && p.drivers.preset === was.preset) p.drivers = driversOf(now.preset); if (!p.settings.phasingSet && p.settings.phasing === was.phasing) p.settings.phasing = now.phasing; return op.value ? 'Traffic keeps left' : 'Traffic keeps right'; } if (op.key === 'phasing') { if (!['paired', 'split'].includes(op.value)) throw new Error('Phasing is paired or split.'); p.settings.phasing = op.value; p.settings.phasingSet = true; return 'Signals changed'; } throw new Error('No such setting.'); },
  set_count(p, op) {
    let at = String(op.at); if (op.count === null) { delete p.counts[at]; if (tunedAt(p).includes(at)) untune(p); return 'Count removed'; }
    const v = resolve({ ...p, counts: {} }, 'today'), j = buildNetwork(v.roads, netOpts(v)).byKey.get(at); if (!j) throw new Error('No junction there today.'); at = countKey(p, j) ?? at;
    p.counts[at] = cleanCount(op.count, armsOf({ side: v.left ? 1 : -1 }, j)); return 'Count kept';
  },
  add_buildings(p, op) { const list = newBuildings(p.base, op.found || [], `${op.source || 'file'}-${p.base.buildings.length}-`); if (!list.length) throw new Error('The map already has every building in that file.'); p.base = withBuildings(p.base, list, SOURCES[op.source] ? op.source : null); return `${list.length.toLocaleString('en')} building${list.length === 1 ? '' : 's'} added`; },
  set_fit(p, op) { if (op.fit === null) { untune(p); return 'Back to the guess'; } if (!p.counts[op.fit?.at]) throw new Error('There is no count to tune to.'); if (p.traffic.fit) untune(p); const was = structuredClone(p.drivers); p.drivers = { ...p.drivers, mix: structuredClone(op.drivers.mix), pace: op.drivers.pace, preset: 'own' }; p.traffic.fit = { ...structuredClone(op.fit), was, tuned: structuredClone(p.drivers) }; const fits = op.fit.report?.share ?? 1, to = tunedAt(p).length > 1 ? `Tuned to ${tunedAt(p).length} counts` : 'Tuned to the count'; return fits < FIT ? `${to}, but only ${Math.floor(fits * 100)} % of turns fit. ${fitHelp(tunedAt(p).map((k) => p.counts[k]).find((c) => c?.phasing && !c.green) || p.counts[op.fit.at])}` : to; },
  add_option(p, op) { const from = optionOf(p, op.from || p.active); let i = 1; while (p.options.some((o) => o.id === 'o' + i)) i++; const id = 'o' + i; p.options.push({ id, name: named(op.name, 40) ? ownName(p.options, named(op.name, 40)) : nextLetter(p.options), ops: structuredClone((from?.id !== 'today' && from?.ops) || []) }); p.active = id; return `${p.options[p.options.length - 1].name} started`; },
  rename_option(p, op) { const o = optionOf(p, op.id); if (!o || o.id === 'today') throw new Error('Today keeps its name.'); const name = named(op.name, 40); if (!name) throw new Error('An option needs a name.'); if (p.options.some((q) => q.id !== o.id && sameName(q.name, name))) throw new Error(sameName(name, 'Today') ? 'Today is the streets as they are now. Pick another name.' : `There is an option called ${name} already. Pick another name.`); o.name = name; return 'Renamed'; },
  rename_plan(p, op) { const name = named(op.name, 80); if (!name) throw new Error('A plan needs a name.'); p.name = name; return `Renamed to ${name}`; },
  remove_option(p, op) { if (op.id === 'today') throw new Error('Today stays, so there is always something to compare with.'); const i = p.options.findIndex((o) => o.id === op.id); if (i < 0) throw new Error('No such option.'); const [o] = p.options.splice(i, 1); if (p.active === o.id) p.active = p.options[Math.max(0, i - 1)].id; return `${o.name} removed`; },
  show_option(p, op) { if (!optionOf(p, op.id)) throw new Error('No such option.'); p.active = op.id; return ''; },
  /** Takes the corrections of a street or a junction out again. */
  back_to_map(p, op) {
    const t = optionOf(p, 'today'), ids = op.at == null ? op.ids || [op.id] : [], v = op.at == null ? null : resolve(p, 'today'), at = v ? cornersOf(v, buildNetwork(v.roads, netOpts(v)), String(op.at)) : [], touched = t.ops.some((q) => (op.at == null ? q.ids?.some((id) => ids.includes(id)) : at.includes(q.at))); if (!touched) throw new Error('Nothing was corrected there.'); for (const id of ids.length ? ids : at.map((q) => 'j' + q)) if (p.locks.includes(id)) throw new Error('That is locked. Unlock it first.');
    t.ops = t.ops.map((q) => (q.ids ? { ...q, ids: q.ids.filter((id) => !ids.includes(id)) } : q)).filter((q) => (q.ids ? q.ids.length : op.at == null || !at.includes(q.at))); lanesLeft(p); return "Back to the map";
  },
  ...GROUND_OPS,
  lock(p, op) { if (!p.locks.includes(op.id)) p.locks.push(op.id); return 'Locked'; },
  unlock(p, op) { p.locks = p.locks.filter((q) => q !== op.id); return 'Unlocked'; },
};
/** The junctions whose counts the traffic is tuned to. */
export const tunedAt = (p) => { const f = p.traffic.fit; return f ? f.ats || [f.at] : []; };
/** Takes the tuning out again: the trips, and whatever of the drivers it set and nobody has changed since. */
function untune(p) {
  const { was, tuned } = p.traffic.fit || {}; delete p.traffic.fit; const d = { ...p.drivers }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b); if (!was || !tuned) { delete d.pace; if (d.preset === 'own') d.mix = structuredClone(PRESETS[usual(p.settings).preset].mix); p.drivers = d; return; } // tuned before the drivers of before were kept
  let all = true; for (const k of ['mix', 'moods', 'free', 'informed', 'pace']) if (same(d[k], tuned[k])) { if (was[k] === undefined) delete d[k]; else d[k] = structuredClone(was[k]); } else all = false; p.drivers = all ? structuredClone(was) : d;
}
/**
 * The other busy hour. A count is of one of the two, and turns and ways in run mostly the other way round in the other, so the counts, and the
 * tuning with the drivers it set, stay with the hour they were made in: traffic.other holds those of the hour that is not on. Says what became of them.
 */
function turnTo(p, peak) {
  const t = p.traffic, was = t.other, d = p.drivers, any = (gates, counts) => Object.keys(gates).length + Object.keys(counts).length > 0, own = any(t.gates, p.counts) || t.fit; if (t.peak === peak) return '';
  const keep = own && { peak: t.peak, gates: t.gates, counts: p.counts, ...(t.fit ? { fit: t.fit, mix: d.mix, ...(d.pace == null ? {} : { pace: d.pace }) } : {}) }; if (t.fit) untune(p);
  t.peak = peak; t.gates = { ...was?.gates }; p.counts = { ...was?.counts }; if (keep) t.other = keep; else delete t.other;
  if (was?.fit) { const now = p.drivers, as = (q) => ({ ...structuredClone(now), mix: structuredClone(q.mix), ...(q.pace == null ? {} : { pace: q.pace }), preset: 'own' }); p.drivers = as(was); t.fit = { ...was.fit, was: structuredClone(now), tuned: as(was.fit.tuned || was) }; }
  return any(t.gates, p.counts) ? ', with your counts' : keep ? `, without your counts of the ${hourOf(keep.peak)}` : '';
}
/** Steps that may correct the map itself: what a street or a junction is really like. Anything new or taken away belongs to an option. */
export const FIXES = new Set(['set_street', 'set_junction', 'set_block']);
/** A correction holds under every option, so it must not leave a street there with no lane at all. */
function lanesLeft(p) { for (const o of p.options) { const r = resolve(p, o.id).source.find((q) => q.f + q.b < 1); if (r) throw new Error(`That would leave ${r.name || 'a street'} with no lane in ${o.name}.`); } }
/** Only the user may do these. A count is a fact about a street, so no model may write one. */
const USER_ONLY = new Set(['rename_plan', 'back_to_map', 'lock', 'unlock', 'remove_option', 'set_count', 'set_fit', 'add_buildings', 'add_ground', 'remove_ground']);

/** Applies ops to a copy of the project. Changes to streets and plots go into the open option; on Today a new option is started first, unless the person says it corrects the map (fix: true), which then holds in Today and every option. whole: all of them or, when one fails, none. */
export function applyOps(project, ops, { by = 'user', whole = false } = {}) {
  const copy = (q) => ({ ...q, settings: { ...q.settings }, drivers: { ...q.drivers }, traffic: { ...q.traffic, gates: { ...q.traffic.gates } }, counts: { ...q.counts }, options: q.options.map((o) => ({ ...o, ops: [...o.ops] })), locks: [...q.locks] });
  let p = copy(project), view = null, changed = false; const log = [], errors = [];
  for (const op of ops) {
    const was = copy(p), said = log.length; // a step that fails, or that the file could not be opened with again, leaves nothing behind
    try {
      if (!op || typeof op.op !== 'string') throw new Error('That is not a step.');
      if (by !== 'user' && USER_ONLY.has(op.op)) throw new Error('Only you can do that.');
      if (Object.hasOwn(SHARED, op.op)) { const m = SHARED[op.op](p, op, by); vetSteps(p); if (m) log.push(m); view = null; changed = true; continue; }
      if (op.fix && by === 'user' && p.active === 'today') { if (!FIXES.has(op.op)) throw new Error('Only a street or a junction that is on the map can be corrected.'); const v = resolve(p), c = clean(op, v, p); optionOf(p).ops.push(c); lanesLeft(p); vetSteps(p); log.push(`${say(c, v)}, corrected on the map`); view = null; changed = true; continue; }
      if (p.active === 'today') { clean(op, view || (view = resolve(p)), p); log.push(SHARED.add_option(p, {})); view = null; }
      const o = optionOf(p), c = clean(op, view || (view = resolve(p)), p); o.ops.push(c); vetSteps(p); log.push(say(c, view)); view = null; changed = true;
    } catch (e) { p = was; view = null; log.length = said; errors.push(e.what ? `Plan cannot keep that: ${e.what}.` : e.message); }
  }
  if (whole && errors.length) return { project, log: [], errors, changed: false };
  return { project: changed ? p : project, log, errors, changed };
}
/** ", towards the north-east": which way a one-way street goes. along: the way its first piece is drawn. */
export function wayText(pieces, along) { if (!pieces.length) return ''; const [x, y] = headingOf(pieces); return Math.hypot(x, y) < 1 ? '' : `, towards the ${wayOf(along ? x : -x, along ? y : -y)}`; }
/** What the lanes of a street come to, both sides of a divided road together: "4 lanes, 2 each way", "3 lanes, one-way, towards the north". One side by itself has its lanes only. pieces: the street as it is now, the piece that is asked about first. */
export function lanesText(pieces) {
  const r = pieces[0], mate = mateOf(r, pieces), s = inLine(pieces); let up = 0, down = 0; for (const q of mate ? [r, mate] : [r]) { const on = s.get(q.id) > 0; up += on ? q.f : q.b; down += on ? q.b : q.f; }
  const n = up + down, l = `${n} lane${n === 1 ? '' : 's'}`; return up && down ? `${l}, ${up === down ? `${up} each way` : `${up} one way and ${down} the other`}` : r.half && !mate && !r.b ? l : `${l}, one-way${wayText(pieces, up > 0)}`;
}
/** What a step sets on a plot, in words: "10 floors, ratio 4". p: the plot as it was. */
function plotSays(s, p = {}) {
  const d = (v) => +Number(v).toFixed(2), t = [], has = (q) => { try { return plotFacts(q).floors; } catch { return 0; } }, now = { ...p, ...s }, n = p.ring && ['far', 'cover', 'setback', 'maxH', 'floorH', 'use'].some((k) => k in s) ? has(now) : 0;
  if (s.use) t.push(USES[s.use].label.toLowerCase()); if (n && ('far' in s || 'cover' in s || 'maxH' in s || n !== has(p))) t.push(`${n} floor${n === 1 ? '' : 's'}`); if ('far' in s) t.push(`ratio ${d(s.far)}`); if ('cover' in s) t.push(`coverage ${d(s.cover * 100)} %`); if ('setback' in s) t.push(s.setback ? `setback ${d(s.setback)} m` : 'no setback'); if ('maxH' in s) t.push(s.maxH ? `height limit ${d(s.maxH)} m` : 'no height limit'); if (s.ring) t.push('a new outline'); if ('name' in s) t.push(s.name ? `renamed to ${s.name}` : 'name taken off'); return t.join(', ') || 'changed';
}
function say(o, view) {
  const nm = (id) => { const r = (view.source || view.roads).find((q) => q.id === id); return r?.name || (r ? kindOf(r) : 'Street'); };
  const all = (ids) => { const l = [...new Set(ids.map(nm))]; if (l.length > 2) return `${l[0]} and ${l.length - 1} more streets`; const P = view.source?.filter((r) => ids.includes(r.id)) || []; return `${l.join(' and ')}${l.length === 1 && P.length && P.every((r) => r.half && !mateOf(r, P)) ? wayText(P, true).replace('towards', 'the side to') : ''}`; }; // every street it changes, not only the first
  switch (o.op) {
    case 'set_street': {
      const s = o.set, who = all(o.ids), t = []; if ('closed' in s) t.push(s.closed ? 'closed to cars' : 'open to cars'); 
      if ('f' in s || 'b' in s) { // each street by itself: two that are made one-way need not go the same way
        const by = new Map(); for (const id of o.ids) { const r = view.source?.find((q) => q.id === id); if (!r) continue; const k = r.name || id, l = by.get(k), q = { ...r, ...s, turned: !r.f || !r.b }; if (l) l.push(q); else by.set(k, [q]); } // one that was one-way is said to go both ways
        const l = [...by.values()], came = new Set(l.map((P) => (P[0].f && P[0].b && !P[0].half && !P[0].turned ? `${P[0].f + P[0].b} lanes` : lanesText(P)))); if (came.size > 1 && l.length < 4) return l.map((P) => say({ ...o, ids: P.map((r) => r.id) }, view)).join('. '); t.push(came.size > 1 ? (s.f && s.b ? 'more or fewer lanes' : 'one-way') : [...came][0]);
      }
      if ('speed' in s) t.push(`${s.speed} km/h`); if ('laneW' in s) t.push(`lanes ${s.laneW} m`); if ('foot' in s) t.push(`footpaths ${s.foot} m`); if ('cycle' in s) t.push(s.cycle ? `cycle tracks ${s.cycle} m` : 'no cycle tracks'); if ('park' in s) t.push(s.park ? `parking ${s.park} m` : 'no parking'); if ('cls' in s) t.push(CLASSES[s.cls].label.toLowerCase()); if ('name' in s) t.push(s.name ? `renamed to ${s.name}` : 'name taken off'); return `${who}: ${t.join(', ')}`;
    }
    case 'set_block': return `${all(o.ids)}: bollards ${o.on ? 'put in' : 'taken out'}`;
    case 'add_street': return `${o.name || CLASSES[o.cls].label} added`; case 'remove_street': return 'Street removed';
    case 'set_junction': if (o.main !== undefined) return o.main === null ? 'Give way at the junction by the usual rule' : `${nm(o.main)} is the main road at the junction`; return { signal: 'Signals', priority: 'Give way', allway: 'All give way', roundabout: 'Roundabout' }[o.type] ? `${{ signal: 'Signals', priority: 'Give way', allway: 'All give way', roundabout: 'Roundabout' }[o.type]} at the junction` : o.type === null ? 'Junction back as it was' : `Signals: ${[o.cycle !== undefined ? `${o.cycle} s round` : o.green && `green ${o.green.join(', ')} s`, o.phasing && (o.phasing === 'split' ? 'one road at a time' : 'facing roads together'), o.offset !== undefined && `start ${o.offset} s later`].filter(Boolean).join(', ') || 'changed'}`;
    case 'add_plot': return `${USES[o.use].label} plot added`; case 'update_plot': { const p = view.plots?.find((q) => q.id === o.id); return `${p?.name || 'Plot'}: ${plotSays(o.set, p)}`; } case 'remove_plot': return 'Plot removed'; case 'remove_building': return 'Building removed'; case 'add_place': return `${o.name} added`; case 'remove_place': return 'Place removed';
  }
  return '';
}

/** The plan as it stands in one option: the map, the corrections kept under Today, then that option's own steps. */
export function resolve(project, id = project.active) {
  const b = project.base, o = optionOf(project, id), T = twins(b.roads), v = { roads: b.roads.map((r) => (T.has(r.id) ? { ...r, half: T.get(r.id) } : { ...r })), walks: b.walks, buildings: b.buildings, areas: b.areas, places: b.places, rails: b.rails || [], signals: b.signals, signs: b.signs || [], turns: b.turns || [], blocks: b.blocks || [], control: {}, seen: {}, set: new Set(), plots: [], left: project.settings.left, mph: !!b.mph, phasing: project.settings.phasing, box: b.box, origin: b.origin, outline: b.outline || null, touched: new Set(), fixed: new Set() }, fixes = optionOf(project, 'today')?.ops || [];
  for (const [at, c] of Object.entries(project.counts || {})) if (c.green || c.phasing) v.seen[at] = { ...(c.green ? { type: 'signal', green: c.green } : {}), ...(c.phasing ? { phasing: c.phasing } : {}) }; // signal times seen on the street hold in every option until one changes them
  for (const at in v.seen) v.control[at] = { ...v.seen[at] };
  const rebase = () => { // from here on the corrected map is what there is: a junction goes back to it, and only what an option does is marked as changed
    for (const id of v.touched) v.fixed.add(id); for (const at of v.set) v.fixed.add('j' + at); v.touched.clear(); if (o?.id === 'today') return; for (const at of v.set) v.seen[at] = structuredClone(v.control[at]); v.set.clear(); for (const r of v.roads) delete r.two;
  };
  let left = fixes.length; for (const op of [...fixes, ...(o && o.id !== 'today' ? o.ops : [])]) {
    const fix = left-- > 0;
    switch (op.op) {
      case 'set_street': for (const r of v.roads) if (op.ids.includes(r.id)) { if (r.f && r.b) r.two = [r.f, r.b]; Object.assign(r, op.set); if (fix && ('f' in op.set || 'b' in op.set)) delete r.gl, delete r.shared; v.touched.add(r.id); if (r.cls && !('laneW' in op.set) && 'cls' in op.set) r.laneW = CLASSES[r.cls].laneW; } break;
      case 'set_block': setBlock(v, op); for (const id of op.ids) if (v.roads.some((r) => r.id === id)) v.touched.add(id); break;
      case 'add_street': addStreet(v, op); v.touched.add(op.id); break;
      case 'remove_street': dropStreet(v, op.id); break;
      case 'set_junction': setJunction(v, op); if (op.type === null) v.set.delete(op.at); else v.set.add(op.at); break;
      case 'add_plot': { const { op: _, ...p } = op; v.plots.push({ ...PLOT_DEFAULTS, ...p }); break; }
      case 'update_plot': v.plots = v.plots.map((p) => (p.id === op.id ? { ...p, ...op.set } : p)); break;
      case 'remove_plot': v.plots = v.plots.filter((p) => p.id !== op.id); break;
      case 'remove_building': v.buildings = v.buildings.filter((q) => q.id !== op.id); break;
      case 'add_place': v.places = [...v.places, { id: op.id, kind: op.kind, name: op.name, x: op.x, y: op.y, added: true }]; break;
      case 'remove_place': v.places = v.places.filter((q) => q.id !== op.id); break;
    }
    if (left === 0) rebase();
  }
  if (v.plots.length) { const gone = v.plots.map((p) => ({ ring: p.ring, b: bounds(p.ring) })); v.buildings = v.buildings.filter((q) => { const c = centroid(q.ring); return !gone.some((g) => c[0] > g.b[0] && c[0] < g.b[2] && c[1] > g.b[1] && c[1] < g.b[3] && insideRing(c, g.ring)); }); }
  for (const p of v.plots) if (p.use === 'park' || p.use === 'school') { const c = centroid(p.ring); v.places = [...v.places, { id: `${p.use}:${p.id}`, kind: p.use, name: p.name || `New ${p.use}`, x: c[0], y: c[1], ring: p.ring, added: true }]; } // what stands on a plot can be walked to, from any side of it
  if (v.plots.length) v.places = v.places.filter((q) => q.added || q.kind !== 'park' || !q.ring || !parkGone(q.ring, v.plots)); // a park that is mostly built on is no longer one to walk to
  v.source = v.roads; // the streets as drawn, before roundabouts are cut into them
  cutRounds(v);
  return v;
}
const insideRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

/** Takes a street out, with the corners it put into the streets it met and what was set at a junction that is now none. */
function dropStreet(v, id) {
  const gone = v.roads.find((r) => r.id === id); if (!gone) return; v.roads = v.roads.filter((r) => r !== gone);
  const mine = (n) => n.startsWith(id + ':') || n.startsWith(id + 'x'), ways = new Map(); for (const r of v.roads) r.nodes.forEach((n, i) => ways.set(n, (ways.get(n) || 0) + (i === 0 || i === r.nodes.length - 1 ? 1 : 2)));
  for (const r of v.roads) { const keep = r.nodes.map((n, i) => !(mine(n) && ways.get(n) === 2 && i > 0 && i < r.nodes.length - 1 && nearest([r.pts[i - 1], r.pts[i + 1]], ...r.pts[i]).d < 0.05)); if (keep.includes(false)) { r.nodes = r.nodes.filter((_, i) => keep[i]); r.pts = r.pts.filter((_, i) => keep[i]); } }
  v.walks = v.walks.map((w) => { if (!w.nodes.some(mine)) return w; const keep = w.nodes.map((n, i) => !(mine(n) && i > 0 && i < w.nodes.length - 1 && !ways.has(n) && nearest([w.pts[i - 1], w.pts[i + 1]], ...w.pts[i]).d < 0.05)); return { ...w, nodes: w.nodes.filter((_, i) => keep[i]), pts: w.pts.filter((_, i) => keep[i]) }; });
  const left = new Set(v.roads.flatMap((r) => r.nodes)); v.blocks = v.blocks.filter((n) => left.has(n)); for (const at of Object.keys(v.control)) if (!v.seen[at] && (!left.has(at) || (gone.nodes.includes(at) && ways.get(at) < 3))) { delete v.control[at]; v.set.delete(at); }
}
const SNAP = 9;
/** Puts a new street on the map: its ends join what they touch, and where it crosses another street there is a junction (unless it goes over). */
function addStreet(v, op) {
  const held = v.roads.flatMap((r) => r.nodes); let own = op.id; for (let k = 2; held.some((n) => n.startsWith(own + ':') || n.startsWith(own + 'x')); k++) own = `${op.id}.${k}`; // older plans could give an id out twice
  const pts = op.pts.map((p) => [...p]), ids = pts.map((_, i) => `${own}:${i}`);
  const flat = v.roads.filter((r) => !r.bridge && !r.tunnel);
  const join = (r, k, p, id) => { const e = r.nodes; if (hyp(r.pts[k], p) < 0.5) return e[k]; if (hyp(r.pts[k + 1], p) < 0.5) return e[k + 1]; r.nodes = [...e.slice(0, k + 1), id, ...e.slice(k + 1)]; r.pts = [...r.pts.slice(0, k + 1), [p[0], p[1]], ...r.pts.slice(k + 1)]; return id; };
  pts.forEach((p, i) => {
    let best = null; for (const r of flat) { r.pts.forEach((q, k) => { const d = hyp(p, q); if (d < SNAP && (!best || d < best.d - 0.01)) best = { d: d * 0.6, r, k, node: true, q }; }); const q = nearest(r.pts, p[0], p[1]); if (q.d < SNAP && (!best || q.d < best.d)) best = { d: q.d, r, at: q }; }
    if (!best) { for (const w of v.walks) if (!w.over) w.pts.forEach((q, k) => { const d = hyp(p, q); if (d < SNAP && (!best || d < best.d)) best = { d, q, id: w.nodes[k] }; }); if (best && !ids.includes(best.id)) { pts[i] = [...best.q]; ids[i] = best.id; } return; } // no street here, but a path that can lead on to it
    if (best.node) { pts[i] = [...best.q]; ids[i] = best.r.nodes[best.k]; } else { const s = best.at.s; let acc = 0, k = 0; for (; k < best.r.pts.length - 2; k++) { const L = hyp(best.r.pts[k], best.r.pts[k + 1]); if (acc + L >= s) break; acc += L; } pts[i] = [best.at.x, best.at.y]; ids[i] = join(best.r, k, pts[i], ids[i]); }
  });
  if (!op.over) for (let i = 1, tag = 0; i < pts.length; i++) {
    let hit = null; for (const r of flat) for (let k = 1; k < r.pts.length; k++) { const h = cross(pts[i - 1], pts[i], r.pts[k - 1], r.pts[k]); if (h && h[0] > 0.001 && h[0] < 0.999 && (!hit || h[0] < hit.t)) hit = { t: h[0], r, k: k - 1 }; }
    if (!hit) continue;
    const a = pts[i - 1], c = pts[i], p = [a[0] + (c[0] - a[0]) * hit.t, a[1] + (c[1] - a[1]) * hit.t], id = join(hit.r, hit.k, p, `${own}x${tag++}`);
    const near = hit.r.nodes.indexOf(id); const at = hit.r.pts[near]; if (hyp(at, a) < 0.6 || hyp(at, c) < 0.6) continue;
    pts.splice(i, 0, [...at]); ids.splice(i, 0, id); if (pts.length > 400) break;
  }
  const P = [], I = []; pts.forEach((p, i) => { if (!i || ids[i] !== I[I.length - 1]) { P.push(p); I.push(ids[i]); } });
  if (!op.over) joinWalks(v, own, P, I);
  if (P.length > 1) for (const n of new Set(I)) if (v.blocks.includes(n)) makeWay(v, n);
  if (P.length > 1) v.roads.push({ id: op.id, cls: op.cls, name: op.name, f: op.f, b: op.b, speed: op.speed, laneW: op.laneW, nodes: I, pts: P, added: true, ...(op.over ? { bridge: true } : {}) });
}
/** Where a new street crosses the footpaths, people can step from one to the other: both get the same corner there. */
function joinWalks(v, own, P, I) {
  let tag = 0; v.walks = v.walks.map((w) => {
    if (w.over) return w; let nodes = null, pts = null; const add = (k, id, p) => { if (!nodes) { nodes = [...w.nodes]; pts = w.pts.map((q) => [...q]); } nodes.splice(k, 0, id); pts.splice(k, 0, [...p]); };
    for (let k = (nodes || w.nodes).length - 1; k > 0; k--) {
      const a = w.pts[k - 1], c = w.pts[k], hits = []; for (let i = 1; i < P.length; i++) { const h = cross(a, c, P[i - 1], P[i]); if (h) hits.push(h[0]); } hits.sort((p, q) => q - p); // from the far end back, so that places in the path stay right
      for (const t of hits) {
        const p = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], same = I.find((_, n) => hyp(P[n], p) < 0.6), mine = hyp(p, a) < 0.6 ? w.nodes[k - 1] : hyp(p, c) < 0.6 ? w.nodes[k] : null; if ((mine && I.includes(mine)) || (same && (nodes || w.nodes).includes(same))) continue;
        const id = same || mine || `${own}xw${tag++}`; if (!same) { let i = 1; while (i < P.length - 1 && nearest([P[i - 1], P[i]], ...p).d > 0.01) i++; P.splice(i, 0, p); I.splice(i, 0, id); } if (id !== mine) add(k, id, p);
      }
    }
    return nodes ? { ...w, nodes, pts } : w;
  });
}
/** All corners of the crossing at `at`, with where they are, whatever controls it. */
function crossingAt(v, at) {
  const near = around(v.roads, at), r = near.find((q) => q.nodes.includes(at)), p = r?.pts[r.nodes.indexOf(at)]; if (!p) return null; const { [at]: _, ...control } = v.control, j = buildNetwork(near, { ...netOpts(v), control }).byKey.get(at);
  return j ? { nodes: j.crossing, pts: j.corners } : { nodes: [at], pts: [p] };
}
/** A path or a closed street that ran to a corner the ring took away now ends at the ring, and goes on from its other side. Returns the pieces. */
function mend(w, gone, ring) {
  const out = []; let nodes = [], pts = []; const to = (p) => { let b = 0; ring.pts.forEach((q, i) => { if (hyp(q, p) < hyp(ring.pts[b], p)) b = i; }); return b; }, put = (i) => { if (nodes[nodes.length - 1] !== ring.nodes[i]) { nodes.push(ring.nodes[i]); pts.push(ring.pts[i]); } }, end = () => { if (nodes.length > 1) out.push({ ...w, nodes, pts }); nodes = []; pts = []; };
  for (let i = 0; i < w.nodes.length; i++) { if (!gone.has(w.nodes[i])) { nodes.push(w.nodes[i]); pts.push(w.pts[i]); continue; } if (i > 0 && !gone.has(w.nodes[i - 1])) put(to(w.pts[i - 1])); end(); let k = i; while (k + 1 < w.nodes.length && gone.has(w.nodes[k + 1])) k++; if (k + 1 < w.nodes.length) put(to(w.pts[k + 1])); i = k; }
  end(); return out;
}
/** Replaces what is inside a circle round a crossing, all its corners together, with a one-way ring. */
function cutRoundabout(v, at) {
  const X = crossingAt(v, at); if (!X) return; const C = X.pts.length > 1 ? [0, 1].map((k) => Math.round((X.pts.reduce((s, p) => s + p[k], 0) / X.pts.length) * 100) / 100) : X.pts[0], far = Math.max(...X.pts.map((p) => hyp(p, C)));
  let R = Math.max(12, Math.min(26, v.control[at].radius || 14), Math.min(32, far > 1 ? far + 4 : 0)); while (v.roads.some((r) => r.pts.some((p) => Math.abs(hyp(p, C) - R) < 0.05))) R += 0.1; // a corner right on the ring would be neither in it nor out of it
  const out = [], cuts = [], gone = new Set(), was = [v.roads, v.source, v.blocks]; let top = null, tag = 0, arms = 0; pushOut(v, C, R, X.nodes);
  for (const r of v.roads) {
    if (!r.bridge && !r.tunnel && r.closed) r.pts.forEach((p, i) => { if (i) arms += circleHits(r.pts[i - 1], p, C, R).length; });
    if (r.bridge || r.tunnel || r.closed || nearest(r.pts, C[0], C[1]).d > R - 0.5) { out.push(r); continue; }
    if (!top || CLASSES[r.cls].rank > CLASSES[top.cls].rank) top = r;
    let run = [], ids = []; const flush = (e1) => { if (run.length > 1) out.push({ ...r, nodes: ids, pts: run, edge0: ids[0] === r.nodes[0] ? r.edge0 : false, edge1: e1 ? r.edge1 : false }); run = []; ids = []; };
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i], q = r.pts[i + 1], inn = hyp(p, C) < R; if (!inn) { run.push(p); ids.push(r.nodes[i]); } else gone.add(r.nodes[i]); if (!q) break;
      for (const t of circleHits(p, q, C, R)) { const x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], id = `${at}~${tag++}`; run.push(x); ids.push(id); cuts.push({ id, x, a: Math.atan2(x[1] - C[1], x[0] - C[0]) }); const m = Math.min(1, t + 0.001), z = [p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m]; if (hyp(z, C) < R) flush(false); }
    }
    flush(true);
  }
  if (cuts.length < 2 || cuts.length + arms < 3) { [v.roads, v.source, v.blocks] = was; return; } // two ways are a bend, not a junction; a closed arm still counts
  cuts.sort((a, b) => (v.left ? b.a - a.a : a.a - b.a)); // traffic on the left goes round clockwise
  const nodes = [], pts = []; const dir = v.left ? -1 : 1;
  cuts.forEach((c, i) => { nodes.push(c.id); pts.push(c.x); const e = cuts[(i + 1) % cuts.length]; let d = dir * (e.a - c.a); if (d <= 0) d += 2 * Math.PI; const k = Math.max(1, Math.round(d / 0.35)); for (let q = 1; q < k; q++) { const a = c.a + (dir * d * q) / k; nodes.push(`${at}~${i}.${q}`); pts.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); } });
  nodes.push(nodes[0]); pts.push(pts[0]);
  const ring = { nodes, pts }, whole = out.flatMap((r) => (r.closed && !r.bridge && !r.tunnel && r.nodes.some((n) => gone.has(n)) ? mend(r, gone, ring).map((q) => ({ ...q, edge0: q.nodes[0] === r.nodes[0] && r.edge0, edge1: q.nodes[q.nodes.length - 1] === r.nodes[r.nodes.length - 1] && r.edge1 })) : [r])); out.length = 0; out.push(...whole);
  v.walks = v.walks.flatMap((w) => (w.nodes.some((n) => gone.has(n)) ? mend(w, gone, ring) : [w]));
  out.push({ id: 'ring:' + at, cls: top.cls, name: 'Roundabout', f: 1, b: 0, speed: 25, laneW: 5, nodes, pts, round: true, added: true, ring: at });
  v.roads = out; v.rounds = [...(v.rounds || []), { at, nodes: X.nodes, x: C[0], y: C[1], r: R }];
}
function circleHits(p, q, c, R) { const dx = q[0] - p[0], dy = q[1] - p[1], fx = p[0] - c[0], fy = p[1] - c[1], a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), k = fx * fx + fy * fy - R * R, D = b * b - 4 * a * k; if (D <= 0 || a < 1e-9) return []; const s = Math.sqrt(D); return [(-b - s) / (2 * a), (-b + s) / (2 * a)].filter((t) => t > 0 && t < 1); }
