// What an undo step costs. The steps work on a light copy of the drawing: new lists and new layers, with the points, fills and strokes of the old
// ones, which no step writes into. Afterwards every layer that came out as it went in is put back as the same object, so that two versions of a
// drawing of thousands of layers share all but the few that changed. No DOM.
const layer = (n) => (n.children ? { ...n, children: n.children.map(layer) } : { ...n });
const each = (list) => list.map((x) => ({ ...x }));
/** A copy of the drawing a step may change, sharing the values inside its layers. */
export const lightCopy = (doc) => ({ ...doc, grid: { ...doc.grid }, ...(doc.params ? { params: each(doc.params) } : {}), pages: doc.pages.map((p) => ({ ...p, guides: each(p.guides), nodes: p.nodes.map(layer), ...(p.constraints ? { constraints: each(p.constraints) } : {}) })) });

const same = (a, b) => { const k = Object.keys(a); if (k.length !== Object.keys(b).length) return false; for (const q of k) if (a[q] !== b[q]) return false; return true; };
/** The list `now` with what is unchanged since `was` taken from it; `was` itself when everything is. */
function list(was, now, one) {
  let all = was.length === now.length, find = null; const out = now.map((b, i) => { let a = was[i]; if (!a || a.id !== b.id) { find ||= new Map(was.map((x) => [x.id, x])); a = find.get(b.id); } const r = a ? one(a, b) : b; if (r !== was[i]) all = false; return r; }); return all ? was : out;
}
const plain = (a, b) => (same(a, b) ? a : b), node = (a, b) => { if (b.children && a.children) b.children = list(a.children, b.children, node); return same(a, b) ? a : b; };
const page = (a, b) => { b.nodes = list(a.nodes, b.nodes, node); b.guides = list(a.guides, b.guides, plain); if (a.constraints && b.constraints) b.constraints = list(a.constraints, b.constraints, plain); return same(a, b) ? a : b; };
/** The changed drawing with every page, layer, guide and constraint that is as it was in `was` taken from there. */
export function reshare(was, now) { if (was === now) return now; now.pages = list(was.pages, now.pages, page); if (same(was.grid, now.grid)) now.grid = was.grid; return now; }

const weight = (n) => 160 + 16 * Object.keys(n).length + (n.anchors ? n.anchors.length * 90 : 0) + (n.rings ? n.rings.reduce((s, r) => s + r.length * 90, 0) : 0) + (n.text ? n.text.length * 2 : 0);
/** About how many bytes keeping `was` takes once the drawing has become `now`: the layers only it has, and its lists. */
export function costOf(was, now) {
  let sum = 400; const has = new Set(), mark = (l) => { for (const n of l) { has.add(n); if (n.children) mark(n.children); } }, add = (l) => { sum += l.length * 8; for (const n of l) if (!has.has(n)) { sum += weight(n); if (n.children) add(n.children); } };
  for (const p of was.pages) { const q = now.pages.find((x) => x.id === p.id); if (p === q) continue; if (q) mark(q.nodes); add(p.nodes); sum += ((p.guides || []).length + (p.constraints || []).length) * 120; } return sum;
}
/** Where an undo did its work: the page of `now` that came back or differs from `was`, or null when that is page `on`, or none. */
export function pageChanged(was, now, on = null) { const moved = now.pages.filter((q) => was.pages.find((x) => x.id === q.id) !== q); return !moved.length || moved.some((q) => q.id === on) ? null : moved[0].id; }
