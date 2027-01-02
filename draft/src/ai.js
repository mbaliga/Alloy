// Draft's AI: the words a model is given, the drawing as it sees it, and how its answer becomes typed steps. The model never edits the
// drawing itself: it returns ops, which go through the same checks, locks and constraints as a person's, as one undoable change.
// The call to the model is packages/core/src/models.js (bring your own key; the key stays in the browser and goes only to the provider
// the person picked). Agents outside the browser use the same ops through draft's MCP tools (src/mcp-tools.mjs). No DOM.
import { act, exprUnits } from './doc.js';
import { OpError } from '../../packages/doc/src/index.js';
import { extractJSON } from '../../packages/core/src/models.js';
import { walk, isLocked } from './scene.js';
import { textBox } from './shapes.js';

/** The ops a model or an agent may use, in the words they read. */
export const OPS_REFERENCE = /* copy-audit:keep model prompt */ `Coordinates are millimetres, x to the right and y DOWN, as in SVG. Every op that touches layers names its page.
Colours are "#rrggbb". A fill is {"color","opacity"} or null; a stroke is {"color","width","opacity","cap":"butt|round|square","join":"miter|round|bevel","line":"solid|dashed|centre","dash":[on,off]?} or null.
Path points are {"x","y"} with optional curve handles "ix","iy" (coming in) and "ox","oy" (going out).

Layers:
 {"op":"add_shape","page":P,"kind":"rect","x","y","w","h","radius"?,"fill"?,"stroke"?,"name"?,"parent"?:frameId}
 {"op":"add_shape","page":P,"kind":"ellipse","x","y","w","h","fill"?,"stroke"?}
 {"op":"add_shape","page":P,"kind":"path","anchors":[points],"closed":true|false,"fill"?,"stroke"?} (only a closed path takes a fill)
 {"op":"add_shape","page":P,"kind":"text","x","y","w","h","text","size":mm,"font":"sans|serif|mono","weight":400|700,"align":"left|center|right","fill"?}
 {"op":"add_frame","page":P,"x","y","w","h" | "preset":"a4|a3|letter|...","name"?,"parent"?}
 {"op":"set_box","page":P,"id","x","y","w","h"}   {"op":"move_nodes","page":P,"ids":[...],"dx","dy"}
 {"op":"set_boxes","page":P,"boxes":[{"id","x","y","w","h"},...]}
 {"op":"set_style","page":P,"ids":[layers or groups],"fill"?,"stroke"?,"radius"?,"part"?:true} (with "part":true a fill or stroke may hold only what changes, and layers without one are left alone)   {"op":"set_path","page":P,"id","anchors","closed"}
 {"op":"set_text","page":P,"id","text"?,"size"?,"font"?,"weight"?,"align"?,"w","h"}   {"op":"rename_node","page":P,"id","name"}
 {"op":"duplicate_nodes","page":P,"ids","dx","dy"}   {"op":"remove_nodes","page":P,"ids"}   {"op":"group_nodes","page":P,"ids","name"?}   {"op":"ungroup","page":P,"id"}
 {"op":"combine","page":P,"ids":[two or more shapes],"how":"union|subtract|intersect|exclude"}   {"op":"offset","page":P,"id","by":mm (out +, in -)}   {"op":"join_paths","page":P,"ids"} (lines and open paths that meet end to end, as one outline; combine takes closed shapes only)   {"op":"take_apart","page":P,"id":path with holes} (the outside and each hole as layers of their own)
 {"op":"turn_nodes","page":P,"ids","by":degrees counterclockwise,"about"?:[x,y]}   {"op":"mirror_nodes","page":P,"ids","axis":"x (left and right swap)|y (top and bottom swap)","about"?:[x,y]}
 {"op":"to_path","page":P,"ids"} (a rectangle or an ellipse as a path, to edit its points or trim it)
 {"op":"trim","page":P,"id":path,"at":[x,y]}   {"op":"fillet","page":P,"id":path,"index":point,"radius":mm}
 {"op":"show_nodes","page":P,"ids","hidden":true|false}   {"op":"reorder_node","page":P,"id","parent":frameId|null,"index"}
Parameters, constraints and dimensions:
 {"op":"set_param","name","expr"}   {"op":"remove_param","name"}   (an expression may use parameters, + - * / ^, sin cos tan sqrt min max round abs; a bare number that is a length is in the drawing's unit, or in expressionUnits when the drawing shows one; 5mm or 2in may be written too)
 {"op":"add_constraint","page":P,"type":T,"refs":[...],"value"?|"expr"?,"axis"?:"x|y","diameter"?:true,"dim"?:{"off":mm}}
   T: coincident, parallel, perpendicular, equal, horizontal, vertical, tangent, distance, angle, radius, fixed. Refs name points and sides:
   "<id>:nw|ne|se|sw" a rectangle's or frame's corner, "<id>~n|e|s|w" its side; "<id>:<i>" a path's i-th point, "<id>~<i>" its straight side from point i;
   "<id>:c" an ellipse's centre; "<id>" a circle; "<id>~o<k>" and "<id>:o<k>" a round hole of a path and its centre (k counts its holes from 1), to be measured only: take_apart makes it a circle that takes a size. distance: two points, or a point and a side (axis x or y for across or down only); angle: two sides, measured inside the corner where they meet; radius: a circle.
   A distance, angle or radius with "dim" is drawn as a dimension; it drives the drawing unless "driving":false.
 {"op":"set_constraint","page":P,"id","value"?|"expr"?,"driving"?}   {"op":"remove_constraints","page":P,"ids"}
Drawing: {"op":"set_units","units":"mm|cm|in|pt|px"}   {"op":"add_page","name"?}   {"op":"add_guide","page":P,"axis":"x|y","pos"}

A layer made in this same reply is named by giving its op "as":"label" and writing "$label" wherever its id goes later, also inside refs ("$plate:ne").`;

export function systemPrompt() {
  return /* copy-audit:keep model prompt */ `You are the drafting assistant inside Alloy Draft, a precise 2D drawing tool. You change the person's drawing by returning typed steps; you never describe a change without making it.

${OPS_REFERENCE}

Work like a careful draftsperson: put new layers where they make sense next to what is there, keep sizes exact, prefer a dimension or a parameter when the person asks for a size that should stay, and name new layers plainly. When the person gives numbers without a unit, they mean the drawing's unit: convert to millimetres for coordinates and "value", but write "expr" in the drawing's unit. Change only what was asked. Locked layers cannot be changed: say so instead of trying.

Reply with ONE JSON object and nothing else:
{"explanation":"one or two plain sentences on what you changed","ops":[ ... ]}
If the request is a question, or cannot be done, answer in "explanation" with "ops":[] .`;
}

const r3 = (v) => Math.round(v * 1000) / 1000;
/** The drawing as the model sees it: the page, its layers (points of long paths cut short), parameters, constraints and the selection. */
export function summary(doc, pageId, sel = [], { limit = 40000 } = {}) {
  const pg = doc.pages.find((p) => p.id === pageId) || doc.pages[0];
  const style = (n) => ({ ...(n.fill ? { fill: n.fill.color + (n.fill.opacity < 1 ? ` ${r3(n.fill.opacity)}` : '') } : {}), ...(n.stroke ? { stroke: `${n.stroke.color} ${r3(n.stroke.width)}mm` } : {}) });
  const layer = (n, pts) => {
    const o = { id: n.id, type: n.type, name: n.name };
    if (n.hidden) o.hidden = true; if (n.locked) o.locked = true;
    if (n.type === 'path') { o.closed = !!n.closed; o.points = n.anchors.length; if (pts) o.anchors = n.anchors.slice(0, pts).map((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, r3(v)]))); if (n.rings) o.holes = n.rings.length; }
    else if (n.type !== 'group') Object.assign(o, { x: r3(n.x), y: r3(n.y), w: r3(n.w), h: r3(n.h) });
    if (n.radius) o.radius = r3(n.radius); if (n.type === 'text') Object.assign(o, { text: n.text.slice(0, 400), size: r3(n.size), font: n.font, weight: n.weight, align: n.align });
    if (n.type !== 'group' && n.type !== 'frame') Object.assign(o, style(n)); else if (n.fill) o.fill = n.fill.color;
    if (n.children) o.children = n.children.map((k) => layer(k, pts));
    return o;
  };
  const make = (pts) => JSON.stringify({ units: doc.units, page: { id: pg.id, name: pg.name }, pages: doc.pages.map((p) => ({ id: p.id, name: p.name })), parameters: doc.params || [], ...(exprUnits(doc) !== doc.units ? { expressionUnits: exprUnits(doc) } : {}),
    constraints: (pg.constraints || []).map((c) => ({ id: c.id, type: c.type, refs: c.refs, ...(c.value !== undefined ? { value: r3(c.value) } : {}), ...(c.expr ? { expr: c.expr } : {}), ...(c.driving === false ? { driving: false } : {}) })),
    selection: sel, layers: pg.nodes.map((n) => layer(n, pts)) });
  for (const pts of [60, 12, 0]) { const s = make(pts); if (s.length <= limit) return s; }
  const s = make(0); return s.length <= limit ? s : s.slice(0, limit) + ' …(cut short: the drawing is too large to show whole)';
}

/**
 * Apply a model's or an agent's ops to `doc`, in order, as one change: "as" labels name new layers for later ops ("$label"), and a
 * page left out is filled with `page`. Returns { doc, log, steps, said } (`said`: what had to give way for it, as in act()); throws an OpError naming the step that was refused, for the model to
 * put right; its `plain` is the same without the step, for the person to read.
 */
export function applyPlan(doc, ops, { page, actor }) {
  if (!Array.isArray(ops)) throw new OpError('The steps have to be a list.');
  if (ops.length > 2000) throw new OpError('That is more than 2,000 steps for one change.');
  const labels = new Map(), sub = (v) => (typeof v === 'string' ? v.replace(/\$([A-Za-z_][\w-]*)/g, (m, k) => (labels.has(k) ? labels.get(k) : m)) : Array.isArray(v) ? v.map(sub) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x)])) : v);
  let cur = doc; const log = [], steps = [], said = [];
  ops.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') throw Object.assign(new OpError(`Step ${i + 1} is not a step.`, { index: i }), { plain: 'One of the steps could not be read.' });
    const { as, ...rest } = raw, op = sub(rest);
    if (op.page === undefined && !['set_param', 'remove_param', 'set_units', 'add_page', 'rename_drawing', 'rename_page', 'remove_page', 'move_guide', 'remove_guide', 'lock_guide', 'unlock_guide'].includes(op.op)) op.page = page;
    let r; try { r = act(cur, [op], actor); } catch (e) { if (e instanceof OpError) throw Object.assign(new OpError(`Step ${i + 1} (${op.op}): ${e.message}`, { index: i, op: op.op }), { plain: e.message }); throw e; }
    cur = r.doc; log.push(...r.log); steps.push(...r.steps); said.push(...r.said);
    if (as) { const id = r.steps[0] && r.steps[0].op.id; if (!id) throw Object.assign(new OpError(`Step ${i + 1} (${op.op}) makes nothing to label "${as}".`, { index: i }), { plain: 'One of the steps did not fit this drawing.' }); labels.set(String(as), id); }
  });
  return { doc: cur, log, steps, said };
}
/** What applyPlan returned, with every text it made or changed given the room its words take: a model cannot measure letters, so the box it gives them is a guess. measure(n)(line) is a line's width in millimetres. */
export function fitPlan(was, r, measure, actor) {
  const old = new Set(was.pages.flatMap((p) => [...walk(p.nodes)].map(({ node }) => node))), ops = r.doc.pages.flatMap((p) => [...walk(p.nodes)].map(({ node: n }) => n).filter((n) => n.type === 'text' && !old.has(n) && !isLocked(p, n.id)).map((n) => ({ n, b: textBox(n.text, n.size, measure(n)) })).filter(({ n, b }) => Math.abs(b.w - n.w) > 1e-6 || Math.abs(b.h - n.h) > 1e-6).map(({ n, b }) => ({ op: 'set_text', page: p.id, id: n.id, w: b.w, h: b.h })));
  return ops.length ? { ...r, doc: act(r.doc, ops, actor).doc } : r;
}

/** Tokens an answer may take: a drawing of some hundred layers in one go. */
const ROOM = 16000;
/**
 * One request: ask the model, apply what it returns with `apply(ops)` (which reads the drawing as it is when the answer comes), and
 * send a refusal back to the model to fix, up to `retries` times. `call(cfg, messages, signal, system)` is models.js callModel.
 * An answer that ran out of room is not asked for again, as it would again: it throws with `cut` set.
 * Returns { plan, result } where result is what apply returned (null when the plan has no steps).
 */
export async function askModel({ cfg, prompt, doc, page, sel = [], history = [], apply, call, signal, retries = 2 }) {
  const msgs = [...history, { role: 'user', content: `THE DRAWING:\n${summary(doc, page, sel)}\n\nREQUEST: ${prompt}` }];
  let last = null; const meta = { maxTokens: ROOM };
  for (let i = 0; i <= retries; i++) {
    const text = await call(cfg, msgs, signal, systemPrompt(), meta); if (meta.cut) throw Object.assign(new Error('The answer ran out of room.'), { cut: true });
    let plan;
    try {
      plan = extractJSON(text); if (!Array.isArray(plan.ops)) plan.ops = [];
      if (typeof plan.explanation !== 'string') plan.explanation = '';
      return { plan, result: plan.ops.length ? apply(plan.ops) : null, text };
    } catch (e) {
      if ((signal && signal.aborted) || e.over) throw e; // `over`: nothing the model could put right
      last = e; msgs.push({ role: 'assistant', content: text }, { role: 'user', content: `That was refused: ${e.message}\nFix it and return the corrected JSON object only.` });
    }
  }
  throw last;
}

