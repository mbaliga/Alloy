// What the shared version history (packages/history) needs to know of a plan: which files it becomes, what its parts are, and how to say
// what changed. The map is kept apart from the plan in files of its own, so a version costs only what you changed.
import { rows, lines, line, same } from '../../packages/history/src/doc.js';
import { applyOps, readProject, optionOf, FORMAT, VERSION } from './doc.js';

const texts = new WeakMap(), kept = (d) => { let t = texts.get(d); if (!t) texts.set(d, (t = lines(d))); return t; };
const LISTS = ['roads', 'walks', 'buildings', 'areas', 'places', 'rails'], made = new WeakMap(), once = (list) => { let t = made.get(list); if (!t) made.set(list, (t = rows(list))); return t; };
const OWN = /^(plan\.json|counts\.json|options\/[^/]+\.json|map\/(map|roads|walks|buildings|areas|places|rails)\.json|map\/LICENCE\.txt|layers\.json|layers\/layer\d+\.json)$/;
const freeId = (pre, ...maps) => { let i = 1; while (maps.some((m) => m?.has(pre + i))) i++; return pre + i; };
/** Steps with the ids of the things they add changed, wherever later steps name them. */
function renamedOps(ops, map) { if (!map.size) return ops; const f = (s) => { if (typeof s !== 'string') return s; if (map.has(s)) return map.get(s); const m = /^(j?)([a-z]+\d+)([:x~].*)$/.exec(s); return m && map.has(m[2]) ? m[1] + map.get(m[2]) + m[3] : s; }; return ops.map((o) => ({ ...o, ...(o.id ? { id: f(o.id) } : {}), ...(o.ids ? { ids: o.ids.map(f) } : {}), ...(o.at ? { at: f(o.at) } : {}) })); }
const starts = (a, b) => b.length >= a.length && a.every((x, i) => same(x, b[i]));
const PLACE = { settings: 'Settings', drivers: 'Drivers', traffic: 'Traffic', gates: 'Traffic', counts: 'Counts', map: 'Map', buildings: 'Map', project: 'Plan', locks: 'Locks', layers: 'Layers' };

export const planHistory = {
  id: FORMAT, name: 'Alloy Plan', version: VERSION,
  owns: (p) => OWN.test(p), titleOf: (p) => p.name, withTitle: (p, name) => ({ ...p, name }),
  /** Said before a plan goes to a repository anyone can read. */
  openNote: (p) => ((p.base.source?.licence ? `The street data in it is ${p.base.source.credit || 'from others'}, ${p.base.source.licence}. Publishing it means passing it on under that licence, with the credit. Both are written into the repository.` : '') + (p.layers?.length ? ` It also holds what you brought in yourself: ${p.layers.map((l) => l.name).join(', ')}. A survey or a soil report may be private.` : '')),
  /** Which option is on screen is not part of the plan, so looking at another one makes no version. */
  toFiles(p) {
    const { format, version, base, options, active, counts = {}, layers = [], ...rest } = p, m = new Map(), { source } = base; m.set('plan.json', lines({ ...rest, order: options.map((o) => o.id) })); m.set('counts.json', lines(counts));
    for (const o of options) m.set(`options/${o.id}.json`, `{"id":${line(o.id)},"name":${line(o.name)},"ops":${rows(o.ops).trim()}}\n`);
    m.set('map/map.json', lines(Object.fromEntries(Object.entries(base).filter(([k]) => !LISTS.includes(k))))); for (const k of LISTS) if (base[k]) m.set(`map/${k}.json`, once(base[k]));
    if (layers.length) { m.set('layers.json', rows(layers.map(({ data, ...l }) => l))); for (const l of layers) m.set(`layers/${l.id}.json`, kept(l.data)); } // the order is the order on the map; what a layer holds is a file of its own, so fading one costs a line
    if (source?.licence) m.set('map/LICENCE.txt', `The street data in this folder: ${source.credit || ''}\nLicence: ${source.licence}. Anyone you give it to may use it under the same licence.\n`); return m;
  },
  fromFiles(m, version) {
    const get = (f, d) => (m.has(f) ? JSON.parse(m.get(f)) : d), { order = [], ...rest } = get('plan.json', {}), base = get('map/map.json', {}); for (const k of LISTS) { const v = get(`map/${k}.json`); if (v) base[k] = v; }
    const all = [...m.keys()].filter((f) => f.startsWith('options/')).map((f) => get(f)), options = [...order.map((id) => all.find((o) => o.id === id)).filter(Boolean), ...all.filter((o) => !order.includes(o.id))]; const p = { format: FORMAT, version, ...rest, counts: get('counts.json', {}), base, options, active: options.at(-1)?.id, ...(m.has('layers.json') ? { layers: get('layers.json').map((l) => ({ ...l, data: get(`layers/${l.id}.json`) })) } : {}) }; return readProject(JSON.stringify(p));
  },

  sets: {
    drivers: { whole: true }, gates: { whole: true }, counts: { whole: true }, lists: { whole: true }, buildings: { whole: true, many: true },
    options: { fields: {
      /** The same option worked on in both: steps that only add up go one after the other. Otherwise theirs is kept beside yours, as an option to compare. */
      ops({ base = [], ours, theirs, out, model, thing, notes }) {
        const now = [...ours], used = new Set(model.ours.options ? [...model.ours.options.values()].flatMap((o) => o.ops.map((q) => q.id)) : []);
        if (starts(base, ours) && starts(base, theirs)) { const add = theirs.slice(base.length), map = new Map(); for (const o of add) if (/^add_/.test(o.op) && ours.some((q) => /^add_/.test(q.op) && q.id === o.id)) { const pre = o.id.replace(/\d+$/, ''); let i = 1; while (used.has(pre + i) || add.some((q) => q.id === pre + i) || [...map.values()].includes(pre + i)) i++; map.set(o.id, pre + i); } return [...now, ...renamedOps(add, map)]; }
        const id = freeId('o', out.options, model.ours.options, model.theirs.options); out.options.set(id, { name: `${thing.name}, theirs`.slice(0, 40), ops: theirs }); notes.push(`${thing.name} was changed in two ways that do not add up. Theirs is kept beside it as "${thing.name}, theirs"`); return ours;
      },
    } },
  },
  model(p) {
    const { base, traffic: { gates = {}, ...traffic } } = p, { buildings = [], ...b } = base, lists = Object.fromEntries(Object.entries(b).filter(([k]) => LISTS.includes(k))), one = (v) => new Map([['', v]]), { format, version, base: _b, options, active, counts, locks, settings, drivers, traffic: _t, layers, ...project } = p;
    return { project: one(project), settings: one(settings), drivers: one(drivers), traffic: one(traffic), gates: new Map(Object.entries(gates)), counts: new Map(Object.entries(counts || {})), locks: new Map((locks || []).map((id) => [id, id])), options: new Map(options.map((o) => [o.id, { name: o.name, ops: o.ops }])), map: one(Object.fromEntries(Object.entries(b).filter(([k]) => !LISTS.includes(k)))), lists: new Map(Object.entries(lists)), buildings: new Map(buildings.map((q) => [q.id, q])), layers: new Map((layers || []).map(({ id, ...l }) => [id, l])) };
  },
  /** Back from parts to a plan. Every option's steps are run again on the map, and a step that no longer holds is left out and named. */
  design(m, like) {
    const one = (k) => m[k].get(''), notes = [], obj = (k) => Object.fromEntries(m[k]), p = { format: FORMAT, version: VERSION, ...one('project'), settings: one('settings'), drivers: one('drivers'), traffic: { ...one('traffic'), gates: obj('gates') }, counts: obj('counts'), locks: [...m.locks.keys()], base: { ...one('map'), ...obj('lists'), buildings: [...m.buildings.values()] }, options: [...m.options].map(([id, o]) => ({ id, ...o })), active: 'today', ...(m.layers?.size ? { layers: [...m.layers].map(([id, l]) => ({ id, ...l })) } : {}) };
    for (const o of p.options) { const was = like?.options.find((q) => q.id === o.id); if (o.id === 'today' || (was && same(was.ops, o.ops))) continue; const r = applyOps({ ...p, locks: [], options: [p.options[0], { ...o, ops: [] }], active: o.id }, o.ops); o.ops = optionOf(r.project, o.id).ops; for (const e of new Set(r.errors)) notes.push(`${o.name}: a step was left out. ${e}`); }
    p.active = p.options.some((o) => o.id === like?.active) ? like.active : p.options.at(-1).id; return { design: p, notes };
  },
  rename(T, set, id, ours, base) { if (set === 'layers') { const l = T.layers.get(id), to = freeId('layer', T.layers, ours.layers, base.layers); T.layers.delete(id); T.layers.set(to, l); return to; } if (set !== 'options') return null; const o = T.options.get(id), to = freeId('o', T.options, ours.options, base.options), taken = new Set([...ours.options.values()].map((q) => q.name)); T.options.delete(id); let name = o.name; for (let i = 2; taken.has(name); i++) name = `${o.name} ${i}`.slice(0, 40); T.options.set(to, { ...o, name }); return to; },

  describe(c, A, B) {
    const group = PLACE[c.set] || 'Plan', t = (text, ids) => ({ group, text, ids }), pc = (v) => `${Math.round(v * 100)} %`;
    if (c.many) return t(`${c.count.toLocaleString('en')} ${c.count > 1 ? 'buildings' : 'building'} ${c.kind}`);
    switch (c.set) {
      case 'options': {
        const name = (c.b || c.a).name, of = (text, ids) => ({ group: name, text, ids }); if (c.kind === 'removed') return of(`${name} removed`); const was = c.a?.ops || []; let k = 0; while (k < was.length && k < c.b.ops.length && same(was[k], c.b.ops[k])) k++;
        const say = (p, ops, n) => { const q = { ...p, locks: [], options: p.options.map((o) => (o.id === c.id ? { ...o, ops: ops.slice(0, n) } : o)), active: c.id }; let cur = q; return ops.slice(n).map((op) => { const r = applyOps(cur, [op]); cur = r.project; return { text: r.log.at(-1) || r.errors[0] || op.op, ids: op.ids || (op.id ? [op.id] : op.at ? [op.at] : []) }; }); };
        return [c.kind === 'added' && of(`${name} added`), c.a && c.a.name !== name && of(`Renamed from ${c.a.name}`), ...(c.a ? say(A, c.a.ops, k).map((s) => ({ ...of(`Taken back: ${s.text}`, s.ids), kind: 'removed' })) : []), ...say(B, c.b.ops, k).map((s) => ({ ...of(s.text, s.ids), kind: 'added' }))].filter(Boolean);
      }
      case 'traffic': return c.keys.map((k) => t(k === 'level' ? `Traffic ${pc(c.a.level)} to ${pc(c.b.level)}` : k === 'peak' ? (c.b.peak === 'am' ? 'Morning peak' : 'Evening peak') : 'Tuned to another count'));
      case 'gates': return t('Traffic at an edge of the area changed'); case 'counts': return t(c.kind === 'removed' ? 'A count removed' : c.kind === 'added' ? 'A junction count added' : 'A junction count changed', [c.id]); case 'drivers': return t('Drivers changed');
      case 'settings': return c.keys.map((k) => t(k === 'left' ? (c.b.left ? 'Traffic keeps left' : 'Traffic keeps right') : k === 'phasing' ? 'Signals changed' : 'A setting changed')); case 'project': return c.keys.includes('name') ? t(`Renamed from ${c.a.name}`) : null; case 'locks': return t(c.kind === 'removed' ? 'Unlocked a thing' : 'Locked a thing', [String(c.id)]); case 'map': return null; case 'lists': return t(`The map's ${c.id} changed`);
      case 'layers': { const n = (c.b || c.a).name; return t(c.kind === 'added' ? `${n} added` : c.kind === 'removed' ? `${n} removed` : c.keys.includes('data') || c.keys.includes('place') ? `${n} placed or changed` : c.keys.includes('on') ? `${n} ${c.b.on ? 'shown' : 'hidden'}` : c.keys.includes('name') ? `${c.a.name} is now ${n}` : `${n}: how it looks`); }
      default: return null;
    }
  },
  clash(c) {
    const show = (v) => (v === undefined ? 'Removed' : v && typeof v === 'object' ? (v.name || 'Changed') : typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v)), WORD = { level: 'traffic level', peak: 'peak hour', fit: 'tuning', left: 'side of the road', phasing: 'signals', name: 'name' };
    if (c.set === 'traffic' && c.field === 'level') return { text: 'Traffic level', ours: `${Math.round(c.ours * 100)} %`, theirs: `${Math.round(c.theirs * 100)} %` }; const name = c.set === 'options' ? `${(c.thing || c.ours || c.theirs).name}${c.field ? ' ' + (WORD[c.field] || c.field) : ''}` : c.field ? `${PLACE[c.set]}: ${WORD[c.field] || c.field}` : { gates: 'Traffic at an edge of the area', counts: 'A junction count', drivers: 'Drivers' }[c.set] || PLACE[c.set] || c.set;
    return { text: name, ours: c.ours === undefined ? 'Removed' : c.field ? show(c.ours) : 'Yours', theirs: c.theirs === undefined ? 'Removed' : c.field ? show(c.theirs) : 'Theirs' };
  },
};
