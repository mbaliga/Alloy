// The states undo goes back to. A project with an imported board carries its STEP file, several megabytes of text, and a hundred whole copies of
// that is what a phone runs out of memory on. Long strings are kept once here and a snapshot only names them. Pure, no DOM.
const LONG = 4096, KEY = '\u0000long';

export function createSnapshots() {
  let held = new Map(), byId = new Map(), n = 0; // text -> id, id -> text
  const hold = (t) => { let id = held.get(t); if (!id) { id = ++n; held.set(t, id); byId.set(id, t); } return id; };
  return {
    pack: (P) => JSON.stringify(P, (_, v) => (typeof v === 'string' && v.length > LONG ? { [KEY]: hold(v) } : v)),
    unpack: (s) => JSON.parse(s, (_, v) => (v && typeof v === 'object' && v[KEY] !== undefined ? byId.get(v[KEY]) : v)),
    /** Lets go of the long strings that no snapshot in these lists names any more. */
    trim(...lists) { if (!byId.size) return; const used = new Set(); for (const s of lists.flat()) for (const m of s.matchAll(/\{"\\u0000long":(\d+)\}/g)) used.add(+m[1]); for (const [id, t] of byId) if (!used.has(id)) { byId.delete(id); held.delete(t); } },
    get size() { return byId.size; },
  };
}
