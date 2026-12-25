// What Build has learned, said in plain words, and how a line is changed. The counting itself is in kit/habits.js.
import { TYPES, BUILDS } from './doc.js';
import { LOOKS } from './looks.js';

const MANY = { wall: 'walls', door: 'doors', window: 'windows', stair: 'stairs', roof: 'roofs', column: 'columns', railing: 'railings', dormer: 'dormers', slab: 'floors' }, SAID = { overlap: 'When rooms overlap, you', gap: 'When a wall stops short, you', cross: 'When walls cross, you', stair: 'When a stair has nowhere to go, you', tight: 'When a door is tight to a corner, you', roof: 'When a roof is under a level, you' }, DOES = { join: 'join them', new: 'cut the old one', old: 'cut the new one', beside: 'put them side by side', leave: 'leave it', close: 'close the gap', cut: 'cut both', stop: 'stop at the other wall', copy: 'copy the level up', empty: 'add an empty level', flat: 'make the roof flat', clear: 'keep it clear of the corner', lift: 'lift the roof' };
const lookName = (t, f, v) => LOOKS[t]?.find((l) => l.field === f)?.opts.find((o) => o[0] === v)?.[1]?.toLowerCase();
/** One line: { id, text, edit: 'size' | null }. len writes a length, name says what an action is called. */
export function sayLine(l, { len, name }) {
  const m = MANY[l.about] || l.about, v = l.value; if (l.about === 'offer') return { id: l.id, text: `${SAID[l.field] || l.field} ${DOES[v] || v}` }; if (l.about === 'next') return { id: l.id, text: `After "${name(l.field)}" you often use "${name(v)}"` };
  if (typeof v === 'number' && l.field === 'pitch') return { id: l.id, text: `New roofs slope ${v}°` }; if (l.field === 'inner' || l.field === 'outer') return { id: l.id, text: `New ${l.field} walls are ${len(v)} thick`, edit: 'size' }; if (l.field === 'build') return { id: l.id, text: `New walls are ${BUILDS[v]?.name.toLowerCase() || v || 'one material'}` };
  if (typeof v === 'number') return { id: l.id, text: `New ${m} are ${len(v)} ${{ w: 'wide', h: 'high', sill: 'above the floor', t: 'thick', d: 'deep', tread: 'to a tread', overhang: 'past the walls' }[l.field] || l.field}`, edit: 'size' }; return { id: l.id, text: `New ${m} are ${lookName(l.about, l.field, v) || (l.field === 'turn' ? `turning ${v}` : v)}` };
}
/** The values worth learning from a part once somebody has moved on from it. */
export function valuesOf(o) {
  const e = o.src, F = { door: ['w', 'h', 'kind'], window: ['w', 'h', 'sill'], stair: ['kind', 'turn', 'w', 'tread'], roof: ['kind', 'pitch', 'overhang'], column: ['w', 'd', 'shape'], railing: ['kind'], dormer: ['kind'], slab: ['t'] }[e.type]; if (e.type === 'wall') return { build: e.build || '', ...(e.build || e.kind === 'curtain' ? {} : { [o.outer.length ? 'outer' : 'inner']: e.t }) };
  return F && TYPES[e.type] ? Object.fromEntries(F.filter((f) => typeof e[f] !== 'string' || TYPES[e.type].fields[f].kind === 'enum').map((f) => [f, e[f]])) : null; // a formula is about one project, not a habit
}
