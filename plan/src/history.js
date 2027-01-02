// What the shared version history (packages/history) needs to know of a plan: which files it becomes, what its parts are, and how to say
// what changed. The map is kept apart from the plan in files of its own, so a version costs only what you changed.
import { rows, lines, line, same } from '../../packages/history/src/doc.js';
import { applyOps, readProject, resolve, optionOf, FORMAT, VERSION } from './doc.js';

const LISTS = ['roads', 'walks', 'buildings', 'areas', 'places', 'rails'], made = new WeakMap(), once = (list) => { let t = made.get(list); if (!t) made.set(list, (t = rows(list))); return t; };
const OWN = /^(plan\.json|counts\.json|options\/[^/]+\.json|map\/(map|roads|walks|buildings|areas|places|rails)\.json|map\/LICENCE\.txt)$/;
const freeId = (pre, ...maps) => { let i = 1; while (maps.some((m) => m?.has(pre + i))) i++; return pre + i; };
/** Steps with the ids of the things they add changed, wherever later steps name them. */
function renamedOps(ops, map) { if (!map.size) return ops; const f = (s) => { if (typeof s !== 'string') return s; if (map.has(s)) return map.get(s); const m = /^(j?)([a-z]+\d+)([:x~].*)$/.exec(s); return m && map.has(m[2]) ? m[1] + map.get(m[2]) + m[3] : s; }; return ops.map((o) => ({ ...o, ...(o.id ? { id: f(o.id) } : {}), ...(o.ids ? { ids: o.ids.map(f) } : {}), ...(o.at ? { at: f(o.at) } : {}), ...(o.main ? { main: f(o.main) } : {}) })); }
/** What a run of steps leaves set: thing and field, with the last value. What is taken out counts as set to nothing. */
function sets(ops) {
  const m = new Map(), put = (kind, id, o) => { for (const [k, v] of Object.entries(o)) m.set(`${kind} ${id} ${k}`, { kind, id, k, v }); };
  for (const o of ops) { if (o.op === 'set_street') for (const id of o.ids) put('street', id, o.set); else if (o.op === 'set_block') for (const id of o.ids) put('street', id, { bollards: !!o.on }); else if (o.op === 'set_junction') put('junction', o.at, Object.fromEntries(['type', 'main', 'green', 'cycle', 'phasing', 'offset'].filter((k) => k in o).map((k) => [k, o[k]]))); else if (o.op === 'update_plot') put('plot', o.id, o.set); else if (/^remove_/.test(o.op)) put(o.op.slice(7), o.id, { gone: true }); }
  return m;
}
/** The first thing two runs of steps leave in two different states, in words, or ''. */
function differs(ours, theirs, model) {
  const A = sets(ours), B = sets(theirs), roads = new Map([...(model.lists?.get('roads') || []), ...ours.filter((o) => o.op === 'add_street')].map((q) => [q.id, q])), of = (e) => (e.kind === 'street' ? roads.get(e.id)?.name || 'a street' : e.kind === 'junction' ? 'the junction at ' + ([...new Set([...roads.values()].filter((q) => q.nodes?.includes(e.id)).map((q) => q.name).filter(Boolean))].slice(0, 2).join(' / ') || 'a new street') : `a ${e.kind}`);
  for (const [k, e] of B) { if (e.k === 'gone') { if ([...A.values()].some((q) => q.kind === e.kind && q.id === e.id && q.k !== 'gone')) return `${of(e)} was changed in one and taken out in the other`; continue; } const mine = A.get(k); if (mine && !same(mine.v, e.v)) return `${of(e)} is set differently`; }
  return '';
}
/** What was counted in each of the two busy hours, whichever is on: switching between them changes no count. */
const HOURS = ['am', 'pm'], hours = ({ traffic: { peak, gates, fit, other }, counts }) => [{ peak, gates, fit, counts }, ...(other ? [other] : [])].map((h) => ({ gates: {}, counts: {}, ...Object.fromEntries(Object.entries(h).filter(([, v]) => v != null)) })), both = (p, k) => new Map(hours(p).flatMap((h) => Object.entries(h[k]).map(([id, v]) => [`${h.peak} ${id}`, v])));
const starts = (a, b) => b.length >= a.length && a.every((x, i) => same(x, b[i]));
/** The same back from the parts: what belongs to the hour that is on, and the rest beside it. */
function counted(m) {
  const { am, pm, kept, ...traffic } = m.traffic.get(''), fits = { am, pm }, of = (k, peak) => Object.fromEntries([...m[k]].filter(([id]) => id.startsWith(peak + ' ')).map(([id, v]) => [id.slice(3), v])), peak = traffic.peak, off = HOURS.find((h) => h !== peak), other = { peak: off, gates: of('gates', off), counts: of('counts', off) }, fit = fits[off], mix = kept || fit?.tuned;
  if (fit && mix) Object.assign(other, { fit, mix: mix.mix, ...(mix.pace == null ? {} : { pace: mix.pace }) }); return { traffic: { ...traffic, gates: of('gates', peak), ...(fits[peak] ? { fit: fits[peak] } : {}), ...(other.fit || Object.keys(other.gates).length + Object.keys(other.counts).length ? { other } : {}) }, counts: of('counts', peak) };
}
const PLACE = { settings: 'Settings', drivers: 'Drivers', traffic: 'Traffic', gates: 'Traffic', counts: 'Counts', map: 'Map', buildings: 'Map', project: 'Plan', locks: 'Locks' };

/** Where a corner is on the streets of a view. */
const spot = (v, at) => { for (const r of v.source) { const i = r.nodes.indexOf(at); if (i >= 0) return r.pts[i]; } return null; }, near = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
/** The junction step, for the corner that stands where it was meant, or null when there is none there. */
function moved(op, at, p, id) { if (!at) return op; const v = resolve(p, id); if (near(spot(v, op.at), at)) return op; for (const r of v.source) { const i = r.pts.findIndex((q) => near(q, at)); if (i >= 0) return { ...op, at: r.nodes[i] }; } return null; }

export const planHistory = {
  id: FORMAT, name: 'Alloy Plan', version: VERSION,
  owns: (p) => OWN.test(p), titleOf: (p) => p.name, withTitle: (p, name) => ({ ...p, name }),
  /** Said before a plan goes to a repository anyone can read. */
  openNote: (p) => (p.base.source?.licence ? `The street data in it is ${p.base.source.credit || 'from others'}, ${p.base.source.licence}. Publishing it means passing it on under that licence, with the credit. Both are written into the repository.` : ''),
  /** Which option is on screen is not part of the plan, so looking at another one makes no version. */
  toFiles(p) {
    const { format, version, base, options, active, counts = {}, ...rest } = p, m = new Map(), { source } = base; m.set('plan.json', lines({ ...rest, order: options.map((o) => o.id) })); m.set('counts.json', lines(counts));
    for (const o of options) m.set(`options/${o.id}.json`, `{"id":${line(o.id)},"name":${line(o.name)},"ops":${rows(o.ops).trim()}}\n`);
    m.set('map/map.json', lines(Object.fromEntries(Object.entries(base).filter(([k]) => !LISTS.includes(k))))); for (const k of LISTS) if (base[k]) m.set(`map/${k}.json`, once(base[k]));
    if (source?.licence) m.set('map/LICENCE.txt', `The street data in this folder: ${source.credit || ''}\nLicence: ${source.licence}. Anyone you give it to may use it under the same licence.\n`); return m;
  },
  fromFiles(m, version) {
    const get = (f, d) => (m.has(f) ? JSON.parse(m.get(f)) : d), { order = [], ...rest } = get('plan.json', {}), base = get('map/map.json', {}); for (const k of LISTS) { const v = get(`map/${k}.json`); if (v) base[k] = v; }
    const all = [...m.keys()].filter((f) => f.startsWith('options/')).map((f) => get(f)), options = [...order.map((id) => all.find((o) => o.id === id)).filter(Boolean), ...all.filter((o) => !order.includes(o.id))]; const p = { format: FORMAT, version, ...rest, counts: get('counts.json', {}), base, options, active: options.at(-1)?.id }; return readProject(JSON.stringify(p));
  },

  sets: {
    drivers: { whole: true }, gates: { whole: true }, counts: { whole: true }, lists: { whole: true }, buildings: { whole: true, many: true },
    options: { fields: {
      /** The same option worked on in both: steps that only add up go one after the other. Where both set the same thing differently, or took steps back, theirs is kept beside yours, as an option to compare. */
      ops({ base = [], ours, theirs, out, model, thing, notes }) {
        const now = [...ours], used = new Set(model.ours.options ? [...model.ours.options.values()].flatMap((o) => o.ops.map((q) => q.id)) : []); let clash = '';
        if (starts(base, ours) && starts(base, theirs)) {
          const add = theirs.slice(base.length), map = new Map(); for (const o of add) if (/^add_/.test(o.op) && ours.some((q) => /^add_/.test(q.op) && q.id === o.id)) { const pre = o.id.replace(/\d+$/, ''); let i = 1; while (used.has(pre + i) || add.some((q) => q.id === pre + i) || [...map.values()].includes(pre + i)) i++; map.set(o.id, pre + i); }
          const mine = ours.slice(base.length), new_ = renamedOps(add, map); clash = differs(mine, new_, model.ours); if (!clash) return [...now, ...new_];
        }
        const id = freeId('o', out.options, model.ours.options, model.theirs.options); out.options.set(id, { name: `${thing.name}, theirs`.slice(0, 40), ops: theirs }); notes.push(`${thing.name} was changed in two ways that do not add up${clash ? `: ${clash}` : ''}. Theirs is kept beside it as "${thing.name}, theirs"`); return ours;
      },
    } },
  },
  model(p) {
    const { base, traffic: { gates, fit, other, ...traffic } } = p, tuning = Object.fromEntries(hours(p).filter((h) => h.fit).map((h) => [h.peak, h.fit])), { buildings = [], ...b } = base, lists = Object.fromEntries(Object.entries(b).filter(([k]) => LISTS.includes(k))), one = (v) => new Map([['', v]]), { format, version, base: _b, options, active, counts, locks, settings, drivers, traffic: _t, ...project } = p; if (other?.fit) tuning.kept = { mix: other.mix, ...(other.pace == null ? {} : { pace: other.pace }) };
    return { project: one(project), settings: one(settings), drivers: one(drivers), traffic: one({ ...traffic, ...tuning }), gates: both(p, 'gates'), counts: both(p, 'counts'), locks: new Map((locks || []).map((id) => [id, id])), options: new Map(options.map((o) => [o.id, { name: o.name, ops: o.ops }])), map: one(Object.fromEntries(Object.entries(b).filter(([k]) => !LISTS.includes(k)))), lists: new Map(Object.entries(lists)), buildings: new Map(buildings.map((q) => [q.id, q])) };
  },
  /** Back from parts to a plan. Every option's steps are run again on the map, and a step that no longer holds is left out and named. */
  design(m, like, theirs) {
    const one = (k) => m[k].get(''), notes = [], obj = (k) => Object.fromEntries(m[k]), p = { format: FORMAT, version: VERSION, ...one('project'), settings: one('settings'), drivers: one('drivers'), ...counted(m), locks: [...m.locks.keys()], base: { ...one('map'), ...obj('lists'), buildings: [...m.buildings.values()] }, options: [...m.options].map(([id, o]) => ({ id, ...o })), active: 'today' };
    const place = (o) => { const i = like?.options.findIndex((q) => q.id === o.id) ?? -1; return o.id === 'today' ? -1 : i < 0 ? 999 : i; }; p.options.sort((a, b) => place(a) - place(b)); // yours first and in your order
    for (const o of p.options) {
      const was = like?.options.find((q) => q.id === o.id), fixed = !same(optionOf(like || p, 'today')?.ops, p.options[0].ops); if (was && same(was.ops, o.ops) && !(fixed && o.id !== 'today')) continue; const today = o.id === 'today';
      let q = { ...p, locks: [], options: today ? [{ ...o, ops: [] }] : [p.options[0], { ...o, ops: [] }], active: o.id }; const err = new Set(), other = theirs && optionOf(theirs, o.id), k = was && starts(was.ops, o.ops) ? was.ops.length : 0, n = o.ops.length - k, from = k && other && other.ops.length >= n ? other.ops.slice(other.ops.length - n) : null, there = from && resolve(theirs, o.id);
      o.ops.forEach((op, i) => {
        let s = op; if (from && i >= k && op.op === 'set_junction') { s = moved(op, spot(there, from[i - k].at), q, o.id); if (!s) { err.add('A junction is not where it was.'); return; } } // corners are numbered in the order streets cross, so with yours there too the same number can be another corner
        const r = applyOps(q, [today ? { ...s, fix: true } : s]); q = r.project; for (const e of r.errors) err.add(e);
      });
      o.ops = optionOf(q, o.id).ops; for (const e of err) notes.push(`${o.name}: a step was left out. ${e}`);
    }
    p.active = p.options.some((o) => o.id === like?.active) ? like.active : p.options.at(-1).id; return { design: p, notes };
  },
  rename(T, set, id, ours, base) { if (set !== 'options') return null; const o = T.options.get(id), to = freeId('o', T.options, ours.options, base.options), taken = new Set([...ours.options.values()].map((q) => q.name)); T.options.delete(id); let name = o.name; for (let i = 2; taken.has(name); i++) name = `${o.name} ${i}`.slice(0, 40); T.options.set(to, { ...o, name }); return to; },

  describe(c, A, B) {
    const group = PLACE[c.set] || 'Plan', t = (text, ids) => ({ group, text, ids }), pc = (v) => `${Math.round(v * 100)} %`, share = (v) => (v == null ? 'the usual share' : pc(v));
    if (c.many) return t(`${c.count.toLocaleString('en')} ${c.count > 1 ? 'buildings' : 'building'} ${c.kind}`);
    switch (c.set) {
      case 'options': {
        const name = (c.b || c.a).name, of = (text, ids) => ({ group: name, text, ids }); if (c.kind === 'removed') return of(`${name} removed`); const was = c.a?.ops || []; let k = 0; while (k < was.length && k < c.b.ops.length && same(was[k], c.b.ops[k])) k++;
        const say = (p, ops, n) => { const q = { ...p, locks: [], options: p.options.filter((o) => o.id === 'today' || o.id === c.id).map((o) => (o.id === c.id ? { ...o, ops: ops.slice(0, n) } : o)), active: c.id }; // the others may use the same ids
          let cur = q; return ops.slice(n).map((op) => { const r = applyOps(cur, [c.id === 'today' ? { ...op, fix: true } : op]); cur = r.project; return { text: r.log.at(-1) || r.errors[0] || op.op, ids: op.ids || (op.id ? [op.id] : op.at ? [op.at] : []) }; }); };
        return [c.kind === 'added' && of(`${name} added`), c.a && c.a.name !== name && of(`Renamed from ${c.a.name}`), ...(c.a ? say(A, c.a.ops, k).map((s) => ({ ...of(`Taken back: ${s.text}`, s.ids), kind: 'removed' })) : []), ...say(B, c.b.ops, k).map((s) => ({ ...of(s.text, s.ids), kind: 'added' }))].filter(Boolean);
      }
      case 'traffic': return c.keys.filter((k) => k !== 'kept').map((k) => t(k === 'level' ? `Traffic ${pc(c.a.level)} to ${pc(c.b.level)}` : k === 'peak' ? (c.b.peak === 'am' ? 'Morning peak' : 'Evening peak') : k === 'drive' ? `Trips by vehicle ${share(c.a.drive)} to ${share(c.b.drive)}` : HOURS.includes(k) ? (!c.b[k] ? 'The tuning taken out' : c.a[k] ? 'Tuned to the count again' : 'Tuned to a count') : 'Traffic changed'));
      case 'gates': return t('Traffic at an edge of the area changed'); case 'counts': return t(c.kind === 'removed' ? 'A count removed' : c.kind === 'added' ? 'A junction count added' : 'A junction count changed', [c.id.slice(3)]); case 'drivers': return t('Drivers changed');
      case 'settings': return c.keys.map((k) => t(k === 'left' ? (c.b.left ? 'Traffic keeps left' : 'Traffic keeps right') : k === 'phasing' ? 'Signals changed' : 'A setting changed')); case 'project': return c.keys.includes('name') ? t(`Renamed from ${c.a.name}`) : null; case 'locks': return t(c.kind === 'removed' ? 'Unlocked a thing' : 'Locked a thing', [String(c.id)]); case 'map': return null; case 'lists': return t(`The map's ${c.id} changed`);
      default: return null;
    }
  },
  clash(c) {
    const show = (v) => (v === undefined ? 'Removed' : v && typeof v === 'object' ? (v.name || 'Changed') : typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v)), WORD = { level: 'traffic level', peak: 'peak hour', am: 'tuning, morning peak', pm: 'tuning, evening peak', kept: 'drivers of the tuning', left: 'side of the road', phasing: 'signals', name: 'name' };
    if (c.set === 'traffic' && (c.field === 'level' || c.field === 'drive')) { const pc = (v) => (v == null ? 'The usual' : `${Math.round(v * 100)} %`); return { text: c.field === 'level' ? 'Traffic level' : 'Trips made by vehicle', ours: pc(c.ours), theirs: pc(c.theirs) }; } const name = c.set === 'options' ? `${(c.thing || c.ours || c.theirs).name}${c.field ? ' ' + (WORD[c.field] || c.field) : ''}` : c.field ? `${PLACE[c.set]}: ${WORD[c.field] || c.field}` : { gates: 'Traffic at an edge of the area', counts: 'A junction count', drivers: 'Drivers' }[c.set] || PLACE[c.set] || c.set;
    return { text: name, ours: c.ours === undefined ? 'Removed' : c.field ? show(c.ours) : 'Yours', theirs: c.theirs === undefined ? 'Removed' : c.field ? show(c.theirs) : 'Theirs' };
  },
};
