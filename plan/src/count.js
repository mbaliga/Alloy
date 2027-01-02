// A count made at a real junction: how many vehicles made each turn, of what kind, how long the greens are, how fast a queue leaves and how
// long the queues were. tune.js fits the drivers to it.
import { along } from './geo.js';
import { angleOf } from './network.js';
import { TYPES } from './sim.js';

const SIDES = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
const sideOf = (e, k) => SIDES[((Math.round(angleOf(k * e.ux, k * e.uy) / 45) % 8) + 8) % 8];
/** The ways into a junction and the turns from each, named so that a person standing there knows which is which. Nearest kerb first. */
export function armsOf(net, j) {
  return j.ins.filter((l) => l.conns.length).map((l) => {
    const side = sideOf(along(l.pts, l.cum, l.len), -1);
    const turns = [...l.conns].sort((p, q) => p.turn * net.side < q.turn * net.side ? 1 : -1).map((c) => ({ key: `${l.id}|${c.to.id}`, conn: c.i, kind: c.kind, way: c.kind === 'back' ? 'U-turn' : c.kind === 'through' ? 'straight on' : c.turn > 0 ? 'left' : 'right', to: c.to.name || '', off: sideOf(along(c.to.pts, c.to.cum, 0), 1) }));
    for (const t of turns) { const twin = turns.filter((q) => q.way === t.way), byName = t.to && twin.filter((q) => q.to === t.to).length === 1; t.say = twin.length < 2 ? t.way : `${t.way}, ${byName ? `into ${t.to}` : `to the ${t.off}`}`; } // two rights at one junction are told apart by where they go
    return { id: l.id, link: l.i, name: l.name || '', side, lanes: l.lanes, laneW: l.laneW, turns };
  }).sort((p, q) => (p.side < q.side ? -1 : 1));
}
export const sumOf = (o) => Object.values(o || {}).reduce((a, b) => a + (+b || 0), 0);
/** How far two hourly flows are apart: under 5 is the usual sign of a good fit (FHWA Traffic Analysis Toolbox, volume III). */
export const geh = (a, b) => (a + b > 0 ? Math.sqrt((2 * (a - b) ** 2) / (a + b)) : 0);

/** The share of turns that has to fit before a tuning says anything about the street: 85 % is the usual mark for a good model. */
export const FIT = 0.85;
/** What to do about a tuning that does not fit. c: the count it was made to. */
export const fitHelp = (c) => (c?.phasing && !c.green ? 'Put in the green times, then tune again.' : 'Check the count, and the lanes and signals of the junction on the map.');

/** Checks and cleans a count. arms: armsOf() of that junction today. */
export function cleanCount(c, arms) {
  const num = (v, lo, hi, what) => { const x = Number(v); if (!Number.isFinite(x) || x < lo || x > hi) throw new Error(`${what} has to be between ${lo} and ${hi}.`); return x; };
  const keys = new Set(arms.flatMap((a) => a.turns.map((t) => t.key))), ids = new Set(arms.map((a) => a.id)), out = { minutes: num(c.minutes ?? 15, 5, 240, 'The time counted'), when: String(c.when || '').slice(0, 60), turns: {}, queue: {} };
  for (const [k, t] of Object.entries(c.turns || {})) { if (!keys.has(k)) throw new Error('That turn is not at this junction.'); const o = {}; for (const [q, v] of Object.entries(t)) { if (!TYPES[q]) throw new Error(`No vehicles called "${q}".`); if (v !== '' && v != null && +v) o[q] = Math.round(num(v, 0, 20000, 'A count')); } if (sumOf(o)) out.turns[k] = o; }
  for (const [k, v] of Object.entries(c.queue || {})) if (ids.has(k) && v !== '' && v != null) out.queue[k] = num(v, 0, 2000, 'A queue');
  if (c.green?.some?.((g) => +g)) out.green = c.green.map((g) => num(g, 5, 200, 'Green time')); if (c.phasing) { if (!['paired', 'split'].includes(c.phasing)) throw new Error('Phasing is paired or split.'); out.phasing = c.phasing; }
  if (c.flow && ids.has(c.flow.from) && +c.flow.n && +c.flow.sec) out.flow = { from: c.flow.from, n: num(c.flow.n, 5, 5000, 'Vehicles leaving the queue'), sec: num(c.flow.sec, 10, 3600, 'Seconds of green') };
  return out;
}
