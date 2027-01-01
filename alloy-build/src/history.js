// What the shared version history (packages/history) needs to know of a building: which files it becomes, what its parts are, how to say
// what changed, and what has to hold after two branches come together. A design here is a saved file: the document with its traced drawings.
import { rows, lines, line, same } from '../../packages/history/src/doc.js';
import { APP, VERSION, TYPES, migrate, applyOps, newUid, sortedLevels, storeyOf } from './doc.js';
import { dist, sub, inside, bounds } from './geom.js';
import { mergeEnd, mergeAt, joinUp } from './together.js';
import { emptySite } from '../../packages/site/src/index.js';

const FILES = { levels: 'levels.json', elements: 'elements.json', rooms: 'rooms.json', params: 'parameters.json', builds: 'wall-types.json', underlays: 'drawings.json' }, made = new WeakMap(), once = (a) => { let t = made.get(a); if (!t) made.set(a, (t = line(a) + '\n')); return t; };
const OWN = new RegExp(`^(building\\.json|${Object.values(FILES).join('|').replace(/\./g, '\\.')}|site\\.json|neighbours\\.json|(drawings|ground)/[\\w-]+\\.json)$`);
const NAME = { t: 'thickness', h: 'height', h2: 'height at the end', base: 'height above the floor', mat: 'material', w: 'width', d: 'depth', kind: 'kind', build: 'wall type', at: 'place', a: 'start', b: 'end', pts: 'outline', dir: 'direction', side: 'side it opens to', hinge: 'hinge', sill: 'sill', drop: 'drop', pitch: 'pitch', overhang: 'overhang', tread: 'going', riser: 'riser', bow: 'curve', lean: 'lean', n: 'number of copies', row: 'cross bars', bay: 'frame spacing', flip: 'side of its layers', out: 'side that faces out', rail: 'railing', win: 'window', level: 'level', name: 'name', mark: 'mark', locked: 'lock', group: 'group', elev: 'level', height: 'floor to floor', layers: 'layers', use: 'use', expr: 'value', units: 'units', scale: 'scale', turn: 'turn', first: 'risers to the landing', middle: 'risers in the middle', dx: 'step right', dy: 'step up', place: 'place', lat: 'latitude', lon: 'longitude', north: 'north', habitable: 'smallest habitable room', kitchen: 'smallest kitchen', glazing: 'least window area' };
Object.assign(NAME, { haze: 'haze in the air', skyMag: 'night sky overhead', skyMagAt: 'haze when the night sky was read', town: 'people in the city nearby', townKm: 'way to the city, km', townDir: 'direction of the city' });
const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite), num = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v), show = (v) => (v === undefined || v === '' || v === null ? 'auto' : v === true ? 'on' : isPt(v) ? `${num(v[0])}, ${num(v[1])}` : typeof v === 'object' ? 'changed' : String(num(v)));
const nameOf = (e) => (e.name && e.name !== e.id ? `${e.name} (${e.id})` : `${TYPES[e.type].label} ${e.id}`), levelId = (d, e) => e.level || levelOfHost(d, e), levelOfHost = (d, e) => d.elements.find((x) => x.id === (e.wall || e.roof || e.ids?.[0]))?.level, levelName = (d, e) => d.levels.find((l) => l.id === levelId(d, e))?.name || 'Building';
/** A step as the history says it: “Wall w1: thickness”, where the building's own log has “Changed w1: t”. */
export function plainStep(text, d) { const m = /^Changed (.+): ([\w, ]+)$/.exec(text), e = m && d.elements.find((x) => x.name === m[1] || x.id === m[1]); return e ? `${nameOf(e)}: ${m[2].split(', ').map((k) => NAME[k] || k).join(', ')}` : text; }
/** Two people may name one room: its name stands at the same place on the same level. */
const sameRoom = (a, b) => a.level === b.level && dist(a.at, b.at) < 500;
/** The one step every point of an element took, or null when it changed shape. */
function shift(a, b) { const P = (e) => [...['a', 'b', 'at'].map((k) => e[k]).filter(isPt), ...(e.pts || [])], p = P(a), q = P(b); if (!p.length || p.length !== q.length) return null; const v = sub(q[0], p[0]); return (v[0] || v[1]) && p.every((x, i) => dist(sub(q[i], x), v) < 0.5) ? v : null; }

/** Levels as they come together: each stands on the one below it (`above`) and is as tall as its storey. Only one, the one nearest to 0, says how high it is, so a storey made taller on one side lifts what the other side put over it. */
const storeys = (d) => { const s = sortedLevels(d), zero = s.reduce((a, l) => (Math.abs(l.elev) < Math.abs(a.elev) - 0.5 ? l : a), s[0]); return s.map((l, i) => { const { elev, ...x } = l; return { ...x, height: storeyOf(d, l), above: s[i - 1]?.id || '', ...(l === zero ? { elev } : {}) }; }); };
/** And back: the order is ours, with what only theirs has after the level it stands on there, and the heights follow from the storeys. */
function restack(levels, ours, theirs) {
  const by = new Map(levels.map((l) => [l.id, l])), own = ours ? sortedLevels(ours).map((l) => l.id) : [], T = theirs ? sortedLevels(theirs).map((l) => l.id) : [], order = own.filter((id) => by.has(id)); let wait = levels.filter((l) => !own.includes(l.id));
  for (let left = -1; wait.length && wait.length !== left;) { left = wait.length; wait = wait.filter((l) => { let on = l.above ?? T[T.indexOf(l.id) - 1] ?? ''; while (on && !by.has(on)) on = T[T.indexOf(on) - 1] || ''; if (on && !order.includes(on)) return true; let i = on ? order.indexOf(on) + 1 : 0; while (on && i < order.length && !T.includes(order[i])) i++; order.splice(i, 0, l.id); return false; }); }
  const all = [...order, ...wait.map((l) => l.id)].map((id) => by.get(id)), was = ours?.levels || [], fixed = all.filter((l) => l.elev != null), zero = fixed.find((l) => was.some((x) => x.id === l.id)) || fixed[0] || all.find((l) => was.some((x) => x.id === l.id)) || all[0], k = all.indexOf(zero), at = []; if (!zero) return [];
  at[k] = zero.elev ?? was.find((x) => x.id === zero.id)?.elev ?? 0; for (let i = k + 1; i < all.length; i++) at[i] = at[i - 1] + all[i - 1].height; for (let i = k - 1; i >= 0; i--) at[i] = at[i + 1] - all[i].height;
  return all.map(({ above, elev, ...l }, i) => ({ ...l, elev: Math.round(at[i] * 1e4) / 1e4 }));
}
/** One part of a side under another id, and everything that names it. */
function rekey(T, id, to) {
  const x = T.elements.get(id); T.elements.delete(id); T.elements.set(to, { ...x, id: to }); const on = ['wall', 'roof', 'around'], ids = (l) => l.map((i) => (i === id ? to : i));
  for (const [k, e] of T.elements) if (on.some((f) => e[f] === id) || e.ids?.includes(id)) T.elements.set(k, { ...e, ...Object.fromEntries(on.filter((f) => e[f] === id).map((f) => [f, to])), ...(e.ids ? { ids: ids(e.ids) } : {}) });
  for (const [k, r] of T.rooms) if (r.walls?.includes(id)) T.rooms.set(k, { ...r, walls: ids(r.walls).sort() }); return to;
}
/** Two floors, or two roofs, that lie over the same part of a level. One that follows the walls lies over all of it. */
function sameGround(a, b) { if (!a.pts || !b.pts) return true; const mid = (p) => { const x = bounds(p); return [(x.min[0] + x.max[0]) / 2, (x.min[1] + x.max[1]) / 2]; }; return inside(mid(a.pts), b.pts) || inside(mid(b.pts), a.pts); }
const KEPT = ['above', 'out']; // what Alloy works out by itself: no news to anyone

// ── the site: its settings and plot in one file, a neighbour to a line, and each survey in a file of its own with a point to a line
const laid = new WeakMap(), groundText = (t) => { let x = laid.get(t); if (!x) { const { points, ...o } = t; laid.set(t, (x = `{"about": ${line(o)},\n"points": ${rows(points)}}\n`)); } return x; };
/** The site as things that are compared and brought together one by one: a setback is not the survey, and one neighbour is not another. */
function landSets(l) { const one = (x) => new Map(x ? [['', x]] : []), by = (a) => new Map((a || []).map((x) => [x.id, x])); if (!l) return { land: one(), plot: one(), neighbours: by(), ground: by() }; const { format, v, terrain, plot, neighbours, ...rest } = l; return { land: one(rest), plot: one(plot && (({ limits, ...p }) => ({ ...p, ...limits }))(plot)), neighbours: by(neighbours), ground: by(terrain) }; }
function landFrom(m, notes) {
  const rest = m.land.get(''), p = m.plot.get(''), neighbours = [...m.neighbours.values()], terrain = [...m.ground.values()]; if (!rest && !p && !neighbours.length && !terrain.length) return null; let plot = null;
  if (p) { const { setbacks, height, coverage, far, rules, ...o } = p, fits = !setbacks || setbacks.length === o.outline.length; if (!fits) notes.push('The setbacks are not kept, because the plot has another number of sides now'); plot = { ...o, limits: { setbacks: fits ? setbacks : null, height, coverage, far, rules } }; }
  return { ...emptySite(), ...rest, plot, neighbours, terrain };
}
const metres = (v) => (v == null ? 'none' : Array.isArray(v) ? v.map((x) => num(x)).join(', ') : String(num(v))), PLOT = { setbacks: 'setbacks', height: 'height limit', coverage: 'coverage limit', far: 'floor space ratio limit', outline: 'corners', rules: 'rules', name: 'name', source: 'source' }, SITE = { frame: 'place on the map', links: 'connections at the plot line', water: 'water', name: 'name', credits: 'credits' }, SIDE = { outline: 'outline', base: 'base', height: 'height', name: 'name', source: 'source' };
const sideName = (n) => (n.name ? `Neighbour ${n.name} (${n.id})` : `Neighbour ${n.id}`), groundSaid = (t) => `ground from ${t.points.length} points, grade ${t.grade}`;

export const buildHistory = {
  id: APP, name: 'Alloy Build', version: VERSION,
  /** Said before a building goes to a repository anyone can read. */
  openNote: (d) => (d.underlays?.length ? 'The drawings you traced are in it too.' : ''),
  owns: (p) => OWN.test(p), titleOf: (d) => d.name, 
  /** Only a clone gets another title. It is another building from then on, so what it exports has ids of its own. */
  withTitle: (d, name) => ({ ...d, name, uid: newUid() }),
  toFiles({ assets = {}, ...d }) {
    const { app, v, land, ...rest } = d, m = new Map(), one = { ...rest }; for (const k of Object.keys(FILES)) delete one[k]; m.set('building.json', lines(one)); for (const [k, f] of Object.entries(FILES)) m.set(f, rows(d[k] || []));
    if (land) { const { neighbours, terrain, ...site } = land; m.set('site.json', lines(site)); m.set('neighbours.json', rows(neighbours)); for (const t of terrain) m.set(`ground/${t.id}.json`, groundText(t)); }
    for (const u of d.underlays || []) if (assets[u.asset]) m.set(`drawings/${u.asset}.json`, once(assets[u.asset])); return m;
  },
  fromFiles(m, version) { const get = (f, x) => (m.has(f) ? JSON.parse(m.get(f)) : x), d = { ...get('building.json', {}), app: APP, v: version }; for (const [k, f] of Object.entries(FILES)) d[k] = get(f, []); if (m.has('site.json')) d.land = { ...get('site.json'), neighbours: get('neighbours.json', []), terrain: [...m.keys()].filter((f) => f.startsWith('ground/')).sort().map((f) => { const g = get(f); return { ...g.about, points: g.points }; }) }; const out = migrate(d), assets = {}; for (const u of out.underlays) { const a = get(`drawings/${u.asset}.json`); if (a) assets[u.asset] = a; } return { ...out, assets }; },

  sets: { project: { fields: { last: ({ ours, theirs }) => { const o = { ...theirs }; for (const k in ours) o[k] = Math.max(ours[k], o[k] || 0); return o; } } }, rooms: { fields: { at: ({ ours }) => ours, walls: ({ ours }) => ours } }, elements: { fields: { a: mergeEnd, b: mergeEnd, at: mergeAt, mark: ({ ours }) => ours, out: ({ ours }) => ours } }, levels: { fields: { above: ({ ours }) => ours } }, assets: { whole: true }, ground: { whole: true } }, // a room's point and walls follow the walls and a mark its sizes, by themselves
  model({ assets = {}, ...d }) {
    const by = (l, k = 'id') => new Map(l.map((x) => [x[k], x])), { app, v, site, targets, levels, elements, rooms, params, builds, underlays, land, ...project } = d, one = (x) => new Map([['', x]]), used = new Set(underlays.map((u) => u.asset));
    return { project: one(project), site: one(site), targets: one(targets), levels: by(storeys(d)), params: by(params, 'name'), builds: by(builds), elements: by(elements), rooms: by(rooms), underlays: by(underlays), ...landSets(land), assets: new Map(Object.entries(assets).filter(([k]) => used.has(k))) };
  },
  /** Back from parts to a building. What something still stands in or on comes back rather than leaving it in the air. */
  design(m, ours, theirs, sides) {
    const list = (k) => (k === 'rooms' ? [...m[k].values()].filter((r, i, l) => !l.slice(0, i).some((q) => sameRoom(q, r) && q.name === r.name)) : [...m[k].values()]), one = (k) => m[k].get(''), notes = [], d = { app: APP, v: VERSION, ...one('project'), site: one('site'), targets: one('targets'), levels: list('levels'), params: list('params'), builds: list('builds'), elements: list('elements'), rooms: list('rooms'), underlays: list('underlays') }; d.land = landFrom(m, notes);
    const from = (set, id) => ours?.[set].find((x) => x.id === id) || theirs?.[set].find((x) => x.id === id), keep = (id, who) => { if (d.elements.some((x) => x.id === id)) return true; const e = from('elements', id); if (!e) return false; d.elements.push(e); notes.push(`${nameOf(e)} stays, because ${nameOf(who)} needs it`); return true; };
    for (let i = 0; i < d.elements.length; i++) { const e = d.elements[i]; for (const k of ['wall', 'roof', 'around']) if (e[k] && !keep(e[k], e)) { d.elements.splice(i--, 1); break; } if (e.type === 'repeat') { const ids = e.ids.filter((x) => d.elements.some((y) => y.id === x)); if (!ids.length) { d.elements.splice(i--, 1); continue; } if (ids.length < e.ids.length) d.elements[i] = { ...e, ids }; } }
    for (const e of [...d.elements, ...d.underlays, ...d.rooms]) if (e.level && !d.levels.some((l) => l.id === e.level)) { const l = from('levels', e.level); if (l) { const { elev, ...x } = l; d.levels.push(x); notes.push(`Level ${l.name} stays, because there is something on it`); } } for (const e of d.elements) if (e.build && !d.builds.some((b) => b.id === e.build)) { const b = from('builds', e.build); if (b) d.builds.push(b); }
    d.levels = restack(d.levels, ours, theirs); if (sides) { d.rooms = d.rooms.map((r) => ({ ...r })); notes.push(...joinUp(d, sides, nameOf)); } return { design: { ...migrate(d), assets: Object.fromEntries(m.assets) }, notes };
  },
  check({ assets, ...d }) { applyOps(d, [], { actor: 'user' }); return []; },
  /** A level has one roof, and one floor in one place. When both sides added one, they are two answers to one question. */
  twin(T, set, id, ours, base, renamed) {
    if (set !== 'elements') return null; const t = T.elements.get(id); if (!['slab', 'roof'].includes(t.type)) return null; const o = [...ours.elements.values()].find((e) => e.type === t.type && e.level === t.level && !base.elements.has(e.id) && sameGround(e, t)); if (!o) return null;
    if (o.id !== id) { if (T.elements.has(o.id)) { const to = this.rename(T, set, o.id, ours, base); if (to) renamed.push([set, o.id, to]); } rekey(T, id, o.id); } return o.id;
  },
  rename(T, set, id, ours, base) {
    const free = (pre) => { let n = 1 + Math.max(0, ...[T, ours].map((m) => m.project.get('').last?.[pre] || 0)); const has = (k) => [T, ours, base].some((m) => m[set]?.has(k)); while (has(pre + n)) n++; return pre + n; }, put = (s, f) => { for (const [k, x] of T[s]) { const y = f(x); if (y !== x) T[s].set(k, y); } }, swap = (to) => { const x = T[set].get(id); T[set].delete(id); T[set].set(to, { ...x, id: to }); return to; };
    if (set === 'elements') { const o = ours.elements.get(id), t = T.elements.get(id); if (o.type !== t.type && o.type === undefined) return null; return rekey(T, id, free(TYPES[t.type].pre)); }
    if (set === 'levels') { const high = (m) => restack([...m.levels.values()].map((l) => ({ ...l }))).find((l) => l.id === id).elev; if (Math.abs(high(ours) - high(T)) < 1) return null; const to = free('L'), L = [...T.levels.values()]; T.levels.clear(); for (const l of L) T.levels.set(l.id === id ? to : l.id, { ...l, ...(l.id === id ? { id: to } : {}), ...(l.above === id ? { above: to } : {}) }); for (const s of ['elements', 'underlays', 'rooms']) put(s, (e) => (e.level === id ? { ...e, level: to } : e)); return to; }
    if (set === 'rooms') return sameRoom(ours.rooms.get(id), T.rooms.get(id)) ? null : swap(free('m'));
    if (set === 'builds') { const to = swap(free('b')); put('elements', (e) => (e.build === id ? { ...e, build: to } : e)); return to; } if (set === 'underlays') return swap(free('u')); if (set === 'neighbours') return swap(free('by')); return null;
  },

  describe(c, A, B) {
    if (c.kind === 'changed') { const keys = c.keys.filter((k) => !KEPT.includes(k)); if (!keys.length) return null; c = { ...c, keys }; }
    const x = c.b || c.a, D = c.kind === 'removed' ? A : B, t = (group, text, ids) => ({ group, text, ids }), say = (e, k) => `${NAME[k] || k} ${show(c.a[k])} to ${show(c.b[k])}`;
    switch (c.set) {
      case 'elements': {
        const g = levelName(D, x), n = nameOf(x), host = x.wall ? ` in ${x.wall}` : ''; if (c.kind !== 'changed') return t(g, `${n} ${c.kind}${c.kind === 'added' ? host : ''}`, [x.id]); const v = shift(c.a, c.b), bits = [], left = c.keys.filter((k) => !(v && ['a', 'b', 'at', 'pts'].includes(k)));
        if (v) bits.push(`moved ${Math.round(Math.hypot(...v))}`); else if (left.includes('a') || left.includes('b')) { const l0 = dist(c.a.a, c.a.b), l1 = dist(c.b.a, c.b.b); bits.push(Math.abs(l0 - l1) > 1 ? `length ${Math.round(l0)} to ${Math.round(l1)}` : 'an end moved'); } else if (left.includes('pts')) bits.push('outline changed');
        for (const k of left) if (!['a', 'b', 'pts', 'locked', 'group'].includes(k)) bits.push(k === 'name' ? 'renamed' : say(x, k)); if (left.includes('locked')) bits.push(c.b.locked ? 'locked' : 'unlocked'); if (left.includes('group')) bits.push(c.b.group ? `in ${c.b.group}` : 'ungrouped'); return t(g, `${n}: ${bits.join(', ')}`, [x.id]);
      }
      case 'levels': return t('Levels', c.kind === 'changed' ? `${x.name}: ${c.keys.map((k) => (k === 'name' ? `renamed from ${c.a.name}` : say(x, k))).join(', ')}` : `${x.name} ${c.kind}`);
      case 'rooms': return c.kind === 'changed' ? (c.keys.some((k) => k === 'use' || k === 'name') ? t('Rooms', `${x.name}: ${[c.keys.includes('name') && `renamed from ${c.a.name}`, c.keys.includes('use') && say(x, 'use')].filter(Boolean).join(', ')}`) : null) : t('Rooms', `${x.name} ${c.kind === 'added' ? 'named' : 'taken away'}`); case 'params': return t('Sizes', c.kind === 'changed' ? `${x.name}: ${c.a.expr} to ${c.b.expr}` : `${x.name} ${c.kind}`);
      case 'builds': return t('Wall types', c.kind === 'changed' ? `${x.name} changed` : `${x.name} ${c.kind}`); case 'underlays': return t('Drawings', `${x.name} ${c.kind}`); case 'assets': return null;
      case 'plot': return c.kind === 'changed' ? c.keys.filter((k) => k !== 'id').map((k) => t('Site', `Plot: ${PLOT[k] || k} ${['outline', 'rules'].includes(k) ? 'changed' : `${metres(c.a[k])} to ${metres(c.b[k])}`}`)) : t('Site', `Plot ${c.kind === 'added' ? 'drawn' : 'removed'}`);
      case 'neighbours': return t('Site', `${sideName(x)}${c.kind === 'changed' ? `: ${c.keys.map((k) => (k === 'outline' ? 'outline changed' : `${SIDE[k] || k} ${metres(c.a[k])} to ${metres(c.b[k])}`)).join(', ')}` : ` ${c.kind}`}`);
      case 'ground': return t('Site', c.kind === 'changed' ? `Ground changed: ${groundSaid(c.a)}, to ${groundSaid(c.b)}` : `${groundSaid(x)} ${c.kind === 'added' ? 'laid' : 'removed'}`.replace(/^./, (s) => s.toUpperCase()));
      case 'land': return c.kind === 'changed' ? c.keys.map((k) => t('Site', `Site: ${SITE[k] || k} changed`)) : null;
      default: return c.keys.filter((k) => k !== 'last').map((k) => t('Building', k === 'name' ? `Renamed from ${c.a.name}` : `${NAME[k] || k}: ${show(c.a[k])} to ${show(c.b[k])}`.replace(/^./, (s) => s.toUpperCase())));
    }
  },
  clash(c, O, T) {
    if (c.moved) { const ids = [c.id, ...(c.also || [])], by = (v) => `Moved by ${show(v)}`; return { text: ids.length > 1 ? `Where ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} end` : `${nameOf(c.thing)}, where it ends`, ours: by(c.moved[0]), theirs: by(c.moved[1]), ids }; }
    if (c.twin) { const say = (e) => (e.type === 'roof' ? `${e.kind[0].toUpperCase()}${e.kind.slice(1)}${e.kind === 'flat' ? '' : `, ${e.pitch}°`}` : `${show(e.t)} thick${e.pts ? ', its own outline' : ''}`); return { text: `The ${c.ours.type === 'roof' ? 'roof' : 'floor'} on ${levelName(O, c.ours)}: both added one, and only one can stay`, ours: say(c.ours), theirs: say(c.theirs), ids: [c.id] }; }
    if (['land', 'plot', 'neighbours', 'ground'].includes(c.set)) { const x = c.thing || c.ours || c.theirs, what = c.set === 'plot' ? 'Plot' : c.set === 'neighbours' ? sideName(x) : c.set === 'ground' ? 'The ground' : 'Site', say = (v) => (v === undefined ? 'Removed' : c.set === 'ground' ? groundSaid(v) : c.field && (v === null || typeof v !== 'object' || (Array.isArray(v) && !v.some((y) => typeof y === 'object'))) ? metres(v) : 'Changed'); return { text: c.field ? `${what}, ${{ ...SITE, ...SIDE, ...(c.set === 'plot' ? PLOT : {}) }[c.field] || c.field}` : what, ours: say(c.ours), theirs: say(c.theirs), ids: [] }; }
    const e = c.thing || c.ours || c.theirs, what = c.set === 'elements' ? nameOf(e) : c.set === 'levels' ? `Level ${e.name}` : e?.name || { project: 'Building', site: 'Site', targets: 'Targets' }[c.set] || c.set; if (c.field) return { text: `${what}, ${NAME[c.field] || c.field}`, ours: show(c.ours), theirs: show(c.theirs), ids: [c.id] };
    return { text: what, ours: c.ours === undefined ? 'Removed' : 'Changed', theirs: c.theirs === undefined ? 'Removed' : 'Changed', ids: [c.id] };
  },
};
