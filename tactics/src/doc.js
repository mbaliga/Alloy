// The plan: marks, closed roads and movements for each area, with undo. Kept on the device and nowhere else.
const copy = (o) => JSON.parse(JSON.stringify(o)), KEY = 'alloy.tactics.1';
export const empty = () => ({ format: 'alloy-tactics', version: 1, places: {}, calls: [] });
export class Doc {
  constructor(store) { this.store = store; this.d = empty(); this.back = []; this.fore = []; this.on = () => {}; this.had = new Set(); try { const s = store && JSON.parse(store.getItem(KEY)); if (s?.format === 'alloy-tactics') { this.d = s; this.had = new Set(Object.keys(s.places)); } } catch { /* start fresh */ } }
  at(id) { return (this.d.places[id] ||= { marks: [], moves: [], shut: [] }); }
  /** Every change goes through here: it can be undone, and it is saved. */
  act(name, f) { this.back.push([name, copy(this.d)]); if (this.back.length > 60) this.back.shift(); this.fore = []; f(this.d); this.keep(); this.on(name); }
  undo() { const b = this.back.pop(); if (!b) return null; this.fore.push([b[0], copy(this.d)]); this.d = b[1]; this.keep(); this.on(b[0]); return b[0]; }
  redo() { const b = this.fore.pop(); if (!b) return null; this.back.push([b[0], copy(this.d)]); this.d = b[1]; this.keep(); this.on(b[0]); return b[0]; }
  keep() { try { this.store?.setItem(KEY, JSON.stringify(this.d)); } catch { /* full or not allowed: the plan lives until the page closes */ } }
  text() { return JSON.stringify(this.d); }
  open(t) { const o = JSON.parse(t); if (o?.format !== 'alloy-tactics' || typeof o.places !== 'object') throw new Error('That is not a Tactics plan'); this.act('Open a plan', () => { this.d = { ...empty(), ...o }; }); }
}
let n = Date.now() % 1e6; export const newId = () => (++n).toString(36);
