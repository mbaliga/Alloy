// The prompt bar's model turn: the user's own model and key (packages/core/src/ai.js), our instructions, typed ops back. The model never
// touches geometry. A refused op goes back to it once or twice with the reason; nothing changes until every op is accepted.
import { callModel, extractJSON, explainModelError } from '../../packages/core/src/models.js';
import { TYPES, FACES, USES, MATERIALS, BUILDS } from './doc.js';
import { compass } from './resolve.js';
import { mul, mid } from './geom.js';
import { rooms as roomRows } from './schedule.js';
import { sizesIn } from './typed.js';
import { plotRows, plotRule } from './land.js';

export function systemPrompt() {
  const types = Object.entries(TYPES).map(([k, T]) => `- ${k}: ${T.desc}. Fields: ${Object.entries(T.fields).filter(([, d]) => !d.own).map(([f, d]) => `${f}${d.kind === 'enum' ? ` (${d.opts.join('|')})` : d.kind === 'pt' ? ' [x,y]' : d.kind === 'pts' || d.kind === 'path' ? ' [[x,y],...]' : d.kind === 'ptopt' ? ' [x,y] or blank' : d.kind === 'ids' ? ' [ids]' : d.kind === 'build' ? ' (wall type id)' : ['level', 'wall', 'roof', 'stair'].includes(d.kind) ? ` (${d.kind} id)` : ` =${d.def === '' ? 'auto' : d.def}`}${d.tip && d.kind !== 'enum' ? ` ${d.tip}` : d.tip ? ` ${d.tip}` : ''}`).join('; ')}`).join('\n');
  return `You are the modelling assistant inside Alloy Build, an architecture app. You change the user's building by returning typed operations. On the page a part without a name is called by its kind and the number of its id: w3 is Wall 3, n2 is Window 2. Call parts by those names in what you say, never by an id. You are working for an architect: use correct terms and be brief.

UNITS AND AXES: every length is in MILLIMETRES. People write feet and inches as 12'-6" (12 feet 6 inches, 3810 mm; the hyphen takes nothing away) and fractions as 6 1/2" (165.1 mm). Plan x is to the right, y is up the page, z is up. North is +y unless site.north says otherwise. Angles are degrees from +x, counter-clockwise.
A wall runs along its CENTRE LINE from a to b. Its left side is on the left when you walk from a to b. Go round a building counter-clockwise, so that "left" is inside and "right" is outside.
Walls whose ends share a point join by themselves. A wall that ends on another wall makes a tee: end it on the other wall's centre line. Draw each wall once: rooms next to each other share a wall.
Rooms are found from closed walls. Never add a room; name it with name_room at a point inside.
A slab or roof without pts follows the walls of its level, also when they move. Prefer that.
A wall with a bow is an arc through its two ends: bow is how far its middle stands off the straight line, to the left when positive, half the distance between the ends at most. Openings on it are measured along the curve. Curved walls cannot lean or slope.
Wall types: ${Object.entries(BUILDS).map(([k, b]) => `${k} (${b.name}, ${b.layers.reduce((s, l) => s + l[1], 0)} mm)`).join(', ')}, and those in "builds" of the state. A wall with a build has the thickness of its layers, the first layer outside; when that comes out inside, set flip.
A kind "curtain" wall is glass in a frame: do not put windows in it, a door is fine.
A dormer needs a pitched roof with room between its front and the ridge: try h 900 on a small roof.
Prefer a repeat to many equal parts in a row (columns, windows, whole units), so one change reaches all. Elements it makes have ids like n1~x1.2 and cannot be changed by themselves.
Any numeric field may be a formula in quotes using the document's parameters.

ELEMENTS
${types}

OPERATIONS
{"op":"add","type":"window","wall":"w1","at":2400,"w":1800,"h":1300,"sill":900,"id":"optional","name":"optional"}
{"op":"add_walls","level":"L0","pts":[[0,0],[8000,0],[8000,6000],[0,6000]],"closed":true,"t":230}   a chain of walls. Stretches where a wall already runs are skipped. "t" can be a list, one for each side in order: for a room beside another, outer for the sides outdoors and inner for one between rooms. Ids follow on: the first new wall gets the next w number
{"op":"set","id":"w1","set":{"t":300}}
{"op":"push","id":"w1","face":"right","by":600}   moves one face by mm, outward when positive. Walls joined to it stretch, openings stay put, floors and roofs follow. Add "stack":true to move the walls in line on the other levels too. Faces: ${Object.entries(FACES).map(([k, v]) => `${k}: ${v}`).join('. ')}
{"op":"move","ids":["c1"],"by":[dx,dy]}  {"op":"move_corner","level":"L0","from":[x,y],"to":[x,y]}  {"op":"remove","ids":["w3"]}   removing a wall removes its doors and windows
{"op":"name_room","level":"L0","at":[x,y],"name":"Kitchen","use":"${USES.join('|')}"}   the point must be inside a closed room. "open" is a void or a courtyard: no floor area, and windows onto a courtyard look outside. To make one, cut the floor or the roof there with a volume of mode "cut"
{"op":"add_level","name":"First","height":3000}  {"op":"set_level","id":"L0","height":3300}   a new height lifts the levels above; "elev" on the lowest level raises the whole building  {"op":"copy_level","from":"L0","name":"First"}   copy_level puts the walls, openings, floor, columns and room names on the level above (made if missing) and lifts the roof. A door to the outside would lead nowhere up there: remove it. Both take "where": "top", "above" (a new level straight over "from", or over "of" for add_level, and those over it go up) or "below" (a basement under them all). "floor":true on both gives the new level a floor where it would have none. Every level has a name of its own
{"op":"remove_level","id":"L1","lower":true}   removes a level and what is on it; "lower" brings the levels above down by its height, without it the level below gets that much taller
{"op":"copy","ids":["w1","w2"],"by":[dx,dy],"times":1}   also "turn":degrees with "about":[x,y], "mirror":"x" (swaps left and right) or "y" through "about", or "level":"L1". The doors and windows of a copied wall come along
{"op":"group","ids":[...],"name":"Unit A"}  {"op":"ungroup","ids":["Unit A"]}   the name of a group can be used in ids of move, copy, remove and repeat
{"op":"set_build","id":"cavity","name":"Insulated cavity","layers":[["brick",110],["air",50],["insulation",80],["block",100],["render",12]]}   changes or adds a wall type, thicknesses in mm  {"op":"explode","id":"x1"}   turns a repeat into separate parts
{"op":"turn","ids":["c1","c2"],"turn":90,"about":[x,y]}   turns or, with "mirror":"x" or "y", mirrors parts where they stand  {"op":"split_wall","id":"w1","at":2400}   two walls that meet at that distance  {"op":"cut_wall","id":"w1","from":1000,"to":2500}   takes that stretch out, with the openings in it  {"op":"join_walls","ids":["w1","w2"]}   one wall when they are in line, otherwise a corner  {"op":"slice","level":"L0","a":[x,y],"b":[x,y]}   cuts every wall and volume the line crosses  {"op":"trim_walls","level":"L0","pts":[[x,y],...],"only":["w5"],"not":["w1"]}   takes away the walls inside an outline of centre lines: this is how two overlapping rooms become one
{"op":"clear"}   empties the building, to design a new one
{"op":"set_param","name":"bay","expr":"3600"}  {"op":"set_site","lat":17.4,"lon":78.5,"tz":5.5,"north":0,"ground":-600}   ground is the height of the ground outside: with a floor at 0, -600 gives a 600 mm plinth  {"op":"set_sky","haze":0.45,"mag":18.5}   the night sky over the site: haze is its optical depth (0.05 mountain air, 0.45 city haze, 1.2 smog), mag how bright the sky is overhead with no moon (17.5 middle of a big city, 22 no lamps); or "people","km","dir" of a city nearby instead of mag  {"op":"set_project","name":"House"}  {"op":"set_section","which":"long","at":4000}   where section A (long, at a y of the plan) or B (cross, at an x) is cut; null puts it where it shows most
{"op":"set_plot","pts":[[0,0],[12000,0],[12000,18000],[0,18000]],"setbacks":[3000,1500,1500,1500],"height":10000,"coverage":0.6,"far":2}   the plot and its limits. Setback i is for the side from corner i to the next. The state shows what the building uses under "plot": the least distance to each side, and the part that reaches furthest. Keep inside it  {"op":"add_neighbour","pts":[...],"h":9000}   a building next door: it shades and is never counted

Ops run in order, each on the result of the one before. If any is refused, none is kept. An id you leave out is the next number after the highest one ever used for that kind, in "last_ids" of the state (walls w, doors d, windows n, floors s, roofs r, stairs t, columns c, volumes v, railings g, dormers y, repeats x; levels L). Give ids of your own ("id":"study-door") when a later op needs them.
A "corner" stair turns 90° at a quarter landing as deep as a flight is wide; a "well" stair does so twice, round an open well as long as its middle flight. A dog-leg stair: at is the middle of the first riser of the first flight; the landing is as deep as a flight is wide; the second flight comes back beside the first, 100 mm away, on the side of turn. A stair cuts its own opening in the floor above.
A size the user gives for a room is the clear size inside the walls, unless they say otherwise. Do not build against a window without moving it or saying so.
"mark" on a door or window (W3) is its line in the schedule and is given by the app: one mark for each size.

BEFORE YOU ANSWER, CHECK: every opening fits: at - w/2 >= 0 and at + w/2 <= the wall's length, and openings in one wall do not overlap. Every room has a door. Living rooms, bedrooms and kitchens have a window in an outside wall. New outer walls are closed. Coordinates are in mm, so a 4 m room is 4000.
Sizes when none are given: outer walls 230, inner walls 115, storey 3000, doors 900 x 2100 (bath 750), habitable rooms 9.5 m² or more, stairs 900 wide or more. When units_shown is ft, use round feet and inches instead: outer walls 203.2 (8"), inner 114.3, storey 3048 (10'), doors 914.4 x 2032 (3'-0" x 6'-8"), windows 1524 x 1219.2 with a sill at 914.4, stairs 1066.8 wide.
Elements with "locked": true must not change. If the request needs that, return no ops and say which one to unlock.
If a step would leave everything as it is, leave it out, and never say a change was made that is not in ops.
If the request is a question, return "ops": [] and answer it from CURRENT STATE. Never state that anything meets a code or is structurally safe.

REPLY with ONE JSON object and nothing else:
{"explanation":"one or two plain sentences on what you did and what you assumed","ops":[...]}
Material ids: ${Object.keys(MATERIALS).join(', ')}.`;
}
export function context(model, selection) {
  const d = model.doc, r = Math.round;
  return { name: d.name, units_shown: d.units, site: d.site, params: d.params, levels: d.levels, last_ids: d.last || {}, ...(d.builds.length ? { builds: d.builds.map((b) => ({ id: b.id, name: b.name, layers: b.layers.map((l) => [l.mat, l.t]) })) } : {}), ...(d.underlays.length ? { drawings_to_trace: d.underlays.map((u) => ({ name: u.name, level: u.level })) } : {}),
    elements: d.elements.filter((e) => model.byId.has(e.id)).map((e) => { const o = model.byId.get(e.id), x = {}; for (const [k, v] of Object.entries(e)) if (v !== '' && v !== TYPES[e.type].fields[k]?.def && !TYPES[e.type].fields[k]?.own) x[k] = v; if (e.type === 'wall') { x.length = r(o.len); if (o.build) x.thickness = r(o.t); if (o.outer.length) x.faces = compass(mul(o.n, o.outer[0]), d.site.north); } return x; }),
    rooms: roomRows(model).map((q) => ({ name: q.name, level: q.level, use: q.use, area_m2: Number(q.area.toFixed(1)), at: q.room.at.map(r), box: [0, 1].map((k) => [r(Math.min(...q.room.poly.map((p) => p[k]))), r(Math.max(...q.room.poly.map((p) => p[k])))]), openings: q.room.openings.map((o) => o.id), ...(q.open ? { open: q.open } : {}), notes: q.flags })),
    ...(model.land?.plot ? { plot: { outline: model.land.plot.outline, build_inside: model.land.plot.may, ...(({ rows, unsure }) => ({ uses: rows.map((x) => ({ ...x, value: Math.round(x.value * 1000) / 1000 })), measured_as: plotRule(d.units), ...(unsure.length ? { in_no_figure: unsure } : {}) }))(plotRows(model)) } } : {}), ...(model.land?.neighbours.length ? { neighbours: model.land.neighbours.map((n) => ({ id: n.id, outline: n.outline, height: n.z1 - n.z0 })) } : {}), ...(model.land?.surface ? { ground_at_corners: (model.levels[0].outline || model.land.plot?.outline || []).slice(0, 12).map((p) => [...p.map(r), r(model.groundAt(p))]) } : {}),
    warnings: model.notes, selection: selection || null };
}
/** What is shown after a turn, [[text, class]]: the model's own words, and the plain fact when nothing changed, whatever those words say. */
export const replyLines = (r, changed) => [[r.explanation || (changed ? 'Done' : ''), ''], [changed ? '' : 'Nothing was changed', r.ops?.length ? 'warn' : 'dim']].filter(([t]) => t);
/** One turn. tryApply(ops) validates and builds (throws with a plain reason, one with `final` when asking again cannot help; { changed: false, log } when it all was so already). Returns { explanation, ops, result, turn }. */
export async function ask({ cfg, model, selection, prompt, history = [], tryApply, signal, retries = 2, call = callModel }) {
  const told = sizesIn(prompt), user = `CURRENT STATE (JSON):\n${JSON.stringify(context(model, selection))}\n\nREQUEST: ${prompt}${told.length ? `\n\nSIZES IN THE REQUEST, as the app reads them: ${told.map(([t, mm]) => `${t} = ${mm} mm`).join('; ')}` : ''}`, msgs = [...history, { role: 'user', content: user }], sys = systemPrompt(), meta = { maxTokens: 8192 }; let last;
  for (let i = 0; i <= retries; i++) {
    let text; try { text = await call(cfg, msgs, signal, sys, meta); } catch (e) { throw e?.name === 'AbortError' ? e : Object.assign(e, { service: true }); }
    try {
      let plan; try { plan = extractJSON(text); } catch (e) { throw Object.assign(e, { unread: true }); } if (plan.ops != null && !Array.isArray(plan.ops)) throw new Error('"ops" must be a list'); const ops = plan.ops || [], result = ops.length ? await tryApply(ops) : null, idle = result?.changed === false, explanation = String(plan.explanation || '').slice(0, 1200);
      if (idle && i < retries) throw new Error(`Every step was accepted, but none of them changes anything: ${(result.log || []).join('; ')}. Correct them, or return no ops and say that it is so already`);
      return { explanation, ops, result, turn: [{ role: 'user', content: 'REQUEST: ' + prompt }, { role: 'assistant', content: JSON.stringify({ explanation: idle ? 'Nothing was changed' : explanation, ops: idle ? [] : ops }) }] };
    }
    catch (e) { if (e.final) throw e; last = e; msgs.push({ role: 'assistant', content: text }, { role: 'user', content: `That was refused, and nothing changed: ${e.message}\nReturn the whole corrected JSON object.` }); }
  }
  throw Object.assign(new Error(`The model's changes were refused: ${last.message}`), { refused: last.message, unread: !!last.unread });
}
/** A turn that failed, as the page says it: { lead, more (to open), key: true when it is the key that is wrong }. The service's own words go under Details. */
export function fault(cfg, e) {
  const own = String(e?.message || 'Something went wrong'), clean = own.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300); if (e?.unread) return { lead: 'The answer could not be read as changes, so nothing was changed. Try again, or ask in other words', more: '' };
  if (e?.refused) return { lead: 'What came back does not fit the building, so nothing was changed', more: String(e.refused) }; if (!e?.service) return { lead: clean, more: '' };
  const said = explainModelError(cfg, e).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), plain = said.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*$/, '').replace(/\.$/, ''), key = / refused the (?:key|access code)/.test(said), bald = / said: /.test(plain);
  return { lead: bald ? `${plain.slice(0, plain.indexOf(' said: '))} did not answer as it should, so nothing was changed` : plain, more: clean && !plain.includes(clean) ? `It said: ${clean}` : '', key };
}
