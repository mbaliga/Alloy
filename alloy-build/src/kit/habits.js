// What a person tends to do, counted on this device and nowhere else. It learns three things: which value somebody settles on for a kind of
// part, which action follows which, and what they choose when something is offered. No network, no model: counts and a few plain rules.
// It imports nothing from Alloy. The app gives it a store and the words; it never touches the design.
//
//   const habits = createHabits({ get, set });      // get() -> saved object or null, set(object)
//   habits.settled('door', { w: 800, kind: 'swing' })   the values a new part ended up with
//   habits.usual('door', 'w')                        -> 800 once that is a habit, else undefined
//   habits.did('door', after)                        an action was used, `after` the one before
//   habits.rank(['window', 'door'], after)           -> the same list, likeliest first; order kept where nothing is known
//   habits.chose('overlap', 'join')                  an offer was answered
//   habits.lines()                                   -> what it has learned, each { id, about, field, value, seen, fixed }
const LAST = 5, ENOUGH = 3, KEEP = 24; // a value is a habit when it was settled on 3 times of the last 5

export function createHabits({ get, set, on = true }) {
  const blank = () => ({ v: 1, on, values: {}, pairs: {}, count: {}, offers: {}, fixed: {}, off: {} }), ok = (x) => x && x.v === 1 && typeof x.values === 'object'; let H = blank(); try { const x = get(); if (ok(x)) H = { ...blank(), ...x }; } catch (_) { /* start fresh */ }
  const save = () => { try { set(H); } catch (_) { /* not kept */ } }, bump = (o, k) => { o[k] = (o[k] || 0) + 1; const all = Object.keys(o); if (o[k] > 60 || all.length > 60) for (const x of all) { o[x] = o[x] / 2; if (o[x] < 0.4) delete o[x]; } }; // old habits fade
  const most = (list) => { const l = list.slice(-LAST), n = new Map(); for (const x of l) { const k = JSON.stringify(x); n.set(k, (n.get(k) || 0) + 1); } const [k, c] = [...n].sort((a, b) => b[1] - a[1])[0] || []; return c >= ENOUGH ? { value: JSON.parse(k), seen: c, of: l.length } : null; };
  const key = (about, field) => `${about}.${field}`;
  function learned(about, field) { const k = key(about, field); if (H.off[k]) return null; if (k in H.fixed) return { value: H.fixed[k], fixed: true }; const l = H.values[about]?.[field]; return l ? most(l) : null; }
  return {
    get on() { return H.on; }, set on(v) { H.on = !!v; save(); },
    settled(about, values) { if (!H.on) return; const t = (H.values[about] = H.values[about] || {}); for (const [f, v] of Object.entries(values)) { if (v === undefined || typeof v === 'object') continue; const l = (t[f] = t[f] || []); l.push(v); if (l.length > KEEP) l.shift(); } save(); },
    usual(about, field) { return H.on ? learned(about, field)?.value : undefined; },
    did(action, after) { if (!H.on) return; bump(H.count, action); if (after) bump((H.pairs[after] = H.pairs[after] || {}), action); save(); },
    /** How likely each action is now. What followed the last action counts most, then what is used a lot. */
    score(action, after) { if (!H.on) return 0; const p = (after && H.pairs[after]?.[action]) || 0, all = Object.values(H.count).reduce((a, b) => a + b, 0) || 1; return (p >= 2 ? p : 0) + ((H.count[action] || 0) >= 3 ? (H.count[action] || 0) / all : 0); },
    rank(list, after, id = (x) => x) { return list.map((x, i) => [x, this.score(id(x), after), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]); },
    chose(offer, choice) { if (!H.on) return; const l = (H.offers[offer] = H.offers[offer] || []); l.push(choice); if (l.length > KEEP) l.shift(); save(); },
    /** The choice somebody always makes in an offer, or null. */
    likes(offer) { if (!H.on || H.off['offer.' + offer]) return null; return most(H.offers[offer] || [])?.value ?? null; },
    lines() {
      const out = []; for (const [about, f] of Object.entries(H.values)) for (const field of Object.keys(f)) { const x = learned(about, field); if (x) out.push({ id: key(about, field), about, field, ...x }); }
      for (const [k, value] of Object.entries(H.fixed)) if (!out.some((x) => x.id === k)) { const i = k.indexOf('.'); out.push({ id: k, about: k.slice(0, i), field: k.slice(i + 1), value, fixed: true }); }
      for (const o of Object.keys(H.offers)) { const v = this.likes(o); if (v != null) out.push({ id: 'offer.' + o, about: 'offer', field: o, value: v }); }
      for (const [a, f] of Object.entries(H.pairs)) { const [b, n] = Object.entries(f).sort((x, y) => y[1] - x[1])[0] || []; if (n >= 4) out.push({ id: `next.${a}`, about: 'next', field: a, value: b, seen: Math.round(n) }); } return out;
    },
    /** Set a line by hand: it stays until it is changed or forgotten, whatever is counted after. */
    fix(id, value) { delete H.off[id]; H.fixed[id] = value; save(); },
    forget(id) { delete H.fixed[id]; const i = id.indexOf('.'), a = id.slice(0, i), f = id.slice(i + 1); if (a === 'offer') delete H.offers[f]; else if (a === 'next') delete H.pairs[f]; else if (H.values[a]) { delete H.values[a][f]; if (!Object.keys(H.values[a]).length) delete H.values[a]; } save(); },
    clear() { const was = H.on; H = blank(); H.on = was; save(); },
  };
}
