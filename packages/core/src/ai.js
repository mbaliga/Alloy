// BYOK AI editing. The key stays in the browser and goes only to the provider endpoint the user chose.
import { TYPES, fieldsFor, projectForAI } from './model.js';
import { deviceModel } from './device-model.js';
import { acceptsImages, toProvider } from './model-images.js';
import { organicPrompt } from './organic-ai.js'; // ORGANIC
import { meaningPrompt } from './meaning-types.js'; // E7
import { templatesPrompt } from './ext/templates.js'; // E8: empty unless a template or style pack is installed

export const PROVIDERS = {
  claude: { label: 'Claude (built in)', base: '', model: '' },
  anthropic: { label: 'Anthropic', base: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' },
  alloy: { label: 'Alloy credits (access code)', base: '/api/claude', model: 'claude-sonnet-5-5' },
  openai: { label: 'OpenAI-compatible', base: 'https://api.openai.com/v1', model: 'gpt-4.1' },
  local: { label: 'Local server (Ollama, LM Studio, llama.cpp)', base: 'http://localhost:11434/v1', model: '' },
  device: { label: 'This device (built into iOS or Android)', base: '', model: '' },
  rules: { label: 'No model (words read by rules)', base: '', model: '' },
};

export function systemPrompt() {
  const types = Object.entries(TYPES).map(([t, T]) => {
    const fs = fieldsFor(t).filter((f) => !['name'].includes(f.k)).map((f) => {
      const d = f.kind === 'enum' ? f.opts.map((o) => `"${o}"`).join('|') : f.kind === 'vec3' ? '[e,e,e]' : f.kind === 'num' ? 'expr' : f.kind === 'json' ? 'object' : 'text';
      return `${f.k}:${d}${f.tip ? ` — ${f.tip}` : ''}`;
    });
    return `• ${t}: ${T.desc}\n    ${fs.join('\n    ')}`;
  }).join('\n');
  return /* copy-audit:keep model prompt */ `You are the design copilot inside Alloy Forge, a lightweight parametric CAD editor for electronics enclosures and small products. You edit the user's project by returning structured operations.

COORDINATES: millimetres, right-handed, Z up. Angles in degrees. Trig functions in expressions use degrees.
PARAMETERS: the project has named parameters (name = expression). Every numeric field of a feature is an EXPRESSION STRING that may use parameters, + - * / % ^, parentheses, pi, and sin cos tan sqrt abs min max round floor ceil pow hypot atan2. Prefer adding or editing parameters over hard-coding numbers so the model stays parametric.
BODIES: features build named bodies ("Base", "Lid", …). op "add" unions, "cut" subtracts, "intersect" intersects, "ref" is a ghost shown for reference only (e.g. a PCB). body "*" on a cut applies to every body. Features evaluate top to bottom; order matters.
GEOMETRY KERNEL: settings.kernel is "manifold" (mesh-based solids, no edge fillets on existing edges; fast) or "occt" (true B-rep, needed by the pcb enclosure feature, which is generated from the project's pcb block). Change it with set_setting key "kernel". On manifold: Round corners via the radius field of box / shell_box. Use pattern/mirror fields instead of duplicating features.

FEATURE TYPES (all numeric fields are expression strings or numbers):
${types}
Every feature also has: name, body, op, and (except hole/rect_hole/slot_hole/standoff/split) pos and rot; plus mirror, pat, patN, patD, patAxis, patAngle, patCenter.
MODELLING TOOLS: build from a profile like a CAD user. 1) add_feature a "sketch" (plane xy|xz|yz or onBody+onFace; quick shapes rect, rounded_rect, circle (w = diameter), ellipse, polygon, slot, or points/spline with a pts table [[x,y],[x,y,bulge],...]; closed:"open" makes a path). 2) add an "extrude" (dist, mode blind|symmetric|through, taper = draft degrees), "revolve" (axis v|u, angle), "sweep" (profile + path sketch) or "loft" (profiles "A|B|C", style ruled|smooth) that names the sketch in profile; op add|cut|intersect and body work as for any solid. The modelling types (sketch, extrude, revolve, sweep, loft) have no pos/rot: the sketch plane and offset place them. Then modify built bodies with typed features that name the body: "fillet" (edges all|vertical|top|bottom|face|point, radius, mode fillet|chamfer), "hollow" (wall, open +z|-z|...|none), "offset_body" (distance), "combine" (body = target, tool, mode union|subtract|intersect, keepTool), "mirror_body", "pattern_body" (linear|polar|grid), "align" (min|center|max|stack). fillet, hollow and offset_body need kernel "occt": add {"op":"set_setting","key":"kernel","value":"occt"} in the same reply. The mesh kernel refuses them, and extrude with taper is exact only for circles, rectangles and regular polygons. A feature whose sketch or body is missing reports a plain error: check project.features before referring to a name.
ORGANIC SHAPES: a flowing, building-like form (curved walls, soft ridges) is made with lofts through several sketches that change size, shape and rotation along an axis (style smooth), then fillets and a hollow; a hard-edged box is not what was asked.

RESPONSE FORMAT — reply with ONE JSON object and nothing else:
{"explanation":"one or two plain sentences on what you changed and why","ops":[ ... ]}
Ops:
 {"op":"set_param","name":"wall","expr":"2.4"}
 {"op":"remove_param","name":"x"}
 {"op":"add_feature","feature":{"type":"hole","name":"M3 screw","body":"Lid","d":"3.4","pos":["10","0","baseH+8"],"dir":"-z"},"index":optional}
 {"op":"update_feature","id":"<id or name>","set":{"d":"4","pos":["1","2","3"]}}
 {"op":"retype_feature","id":"<id or name>","type":"hole|rect_hole|slot_hole"}   (turn a hole into a rectangular hole or a slot, keeping place and depth; then update_feature sets its size)
 {"op":"remove_feature","id":"<id or name>"}
 {"op":"move_feature","id":"<id or name>","index":2}
 {"op":"set_setting","key":"detail","value":64}   (detail = circle segments, density = g/cm³; key "kernel" takes "manifold" or "occt")
 {"op":"set_pcb_component","component":{"name":"battery","kind":"box","box":[x0,x1,y0,y1,z0,z1],"insert":"rear","mass_g":40}}   (adds or replaces a keep-out in the pcb block; numbers only; optional mass_g in grams is a lumped mass the Structural and fatigue analyses apply on the faces the part bears on, optional stiffness "rigid"|"compliant"|"flexible", optional shock_limit_g = the part's rated shock in g from its datasheet: the Shock analysis compares the peak acceleration at the part with it)
 {"op":"set_body_material","body":"Base","material":"pla"}   (material ids: pla petg asa abs pa12 pa-gf pc al6061 fr4 copper air steel-carbon stainless-304 al7075 brass-cuzn, or a project material; null clears)
 {"op":"set_use","use":{"mode":"cycle","on_s":600,"off_s":1200}}   (how the device is used over time for the heat analyses; power_W is the power WHILE ON. use null or {"mode":"continuous"} = always on (the default); {"mode":"cycle","on_s","off_s"} = on then off, repeating (intervals, or once in a while: 30 s every 30 min = on_s 30, off_s 1770); {"mode":"once","on_s"} = one burst from cold. Seconds. A heat source can have its own: {"op":"set_use","source":"u1","use":{...}} (null = follow the global one). Add "assumed":true when you guessed the numbers instead of being told them. Heat then reports peak, average and the left-running bound)
 {"op":"set_condition","list":"heat","item":{"id":"u1","target":{"pcb":"battery"},"power_W":1.5}}   (analysis setup: lists heat | mounts | loads; mount kinds contact | fixed | slider, SI units: W, N, Pa, m/s^2; also remove_condition, set_ambient {ambient:{temperature_K,airspeed_ms,gravity}}, set_limit)
 {"op":"design_enclosure","style":"monolith|bullet|cell|organic","fit":"tight|normal","clearance":1.5,"wall":2,"textureDensity":1,"power_W":2,"orient":"auto","compact":0,"step":1,"screws":false,"architecture":"sleeve|clamshell|snap|slide"}   (PREFERRED for "design an enclosure around my board" or "my device": uses the imported assembly in project.assets, orients it, finds the board when there is one convincing plate (else wraps it as a device), and WRAPS EVERY SOLID that is not the old case and not left out (small neighbours are merged into cluster boxes, never dropped); parts that reach the envelope, or have the role sticks, get an opening through the wall; a sticks part protrudes (the body is sized from the other parts, its tip flush with or proud of the outer face unless an inside part holds the face out, which the reply says). fit tight = the compact level, normal = the stock one; use fit tight for "slimmer", "slim", "thin", "smaller", "tight". style organic = a smooth body whose cross-sections follow the actual parts, large corner radii, no flat boxy sides; use it for "organic", "smooth", "flowing", "rounded", "blobby". Read project.assets.*.families (key, label, count, role), wrapped, sticks_out, left_out, old_case_parts, kept_envelope_mm and old_case_mm before choosing, and say what was wrapped in one sentence with those numbers (never claim containment: the scorecard row "Every kept part is inside" is the judge and names any part outside). clearance = air gap around every part in mm; style cell adds a Voronoi pattern, textureDensity scales it; power_W = heat of the board for the thermal and airflow analyses. compact = how tight the shell hugs the parts: 0 normal, 1 compact (1.2 mm walls, 0.2 mm clearance, every wall at full thickness), 2 tightest the exact check allows (walls that hug a part are 1.05 mm); use 2 for "super compact", "as small as possible", "smallest", "minimal"; step 1 or -1 moves one level from the current enclosure ("even smaller", "tighter" = step 1; "roomier", "less compact" = step -1) and project.enclosure_fit tells the current level, the envelope it gives, the smallest this board allows and max_level_for_this_board, so at the maximum say it is already at the smallest and give those numbers instead of designing again; levels 1 and 2 have a push-fit cap (no screw bosses) unless screws is true, which costs about 1.5 mm of height; a tapered style (bullet) adds a snout of 12 mm (8 at level 1, 5 at level 2) so say so when it is asked with compact. Forge checks the result exactly, steps down a level if the check fails, and shows the envelope against the smallest this board allows: quote those numbers, never invent them. architecture = how the case comes apart: sleeve (default) is one shell the board slides into from the rear under a screwed cap; clamshell is two halves split at the board's top face with a lip and groove, screwed through the board's mounting holes into bosses in the lid (use it for "two-part case", "clamshell", "split case", "top and bottom halves", "screwed together"); a board with no mounting holes gets edge clamps at its corners and screws in the end margins (the case grows about 12 mm in length), and the log says which, so tell the user. A clamshell is always built at the normal size with walls of at least 1.6 mm (it ignores compact), and Forge raises the top when the screws need more depth: quote the log, never invent screw sizes. The checks add boss wall, screw engagement, lip clearance and board held rows. snap is the clamshell's two halves with no screws: cantilever snaps on the base clip over catches in the lid (use it for \"snap-fit\", \"snaps\", \"clips together\", \"tool-free\"); the board is held by edge clamps, the beams are sized from the base body's material (its allowable snap strain; PLA when none is set) and the case grows about 10 mm in length for them; the log gives the beams and the strain at assembly, an estimate, so quote it. slide is an open-top box whose lid slides in from the rear on rails along the side walls, stopped by the front wall and held by a detent (use it for \"slide lid\", \"sliding lid\", \"pencil box\"); it needs a plain or cell body (not bullet) and walls of at least 2 mm, and prints without support. Both are built at the normal size. The checks add snap engagement, snap strain (estimate), slide rails and lid travel rows. Every field is optional; then adjust with update_feature on the "enclosure" feature (style, architecture, wall, clearance, fastener, cap, textureDensity, textureDepth, textureGap, textureSeed) and set_pcb_component for single parts.)
 {"op":"remove_pcb_component","name":"battery"}
 {"op":"set_port","part":"USB_DATA","pad":0.8,"shift":[0,1,0],"remove":false}   (the opening through the wall for one connector of the designed enclosure: pad = mm larger than the part on every side (0 to 4), shift = [dx,dy,dz] mm, remove true closes it, reset true goes back to the default; kept when the enclosure is redesigned)
 {"op":"set_part_visible","part":"C12","visible":false}   (hide or show one part of the imported assembly in the view; part = its number in project.assets.*.largest[].i or its name; all:true shows every part; view only, nothing else changes)
 {"op":"set_part_role","family":"pin","role":"sticks"}   (one role for a whole family of solids (project.assets.*.families[].key or label) or one solid ("part": number, name or an array): inside = kept and wrapped, sticks = kept, wrapped and given an opening through the wall (pin tips, switch, connector), case = the old case (ghost, never wrapped), out = ignored; with role sticks, "face" ("+x" .. "-z") says the side its opening faces. The board keeps being the board; refused for a locked part; the enclosure is out of date until design_enclosure runs again)
 {"op":"set_part_shapes","mode":"real"}   (keep-outs from the parts' real shapes: each part's outline seen along the length instead of its box, and the interference and wall checks run on the part's own solid; "box" goes back to boxes, the fast default. The enclosure is fitted again with the same settings. Use it when a part is round, tilted or turned and its box wastes room)
 {"op":"delete_part","part":"U3"}   (removes one solid of the imported assembly: no longer drawn, tagged, fitted or analysed; its keep-out, opening and heat source go and the enclosure is flagged out of date until design_enclosure runs again; refused when the user locked the part; undoable)
 {"op":"move_part","part":"USB_C","dy":2}   (moves one part in mm in the enclosure frame, x = length, y = up, z = width: dx/dy/dz move it by that much, x/y/z set its offset from where the file has it, reset true puts it back; its keep-out and opening move with it and the enclosure is flagged out of date until design_enclosure runs again; refused when locked)
 {"op":"rename_part","part":"U3","name":"SoC"}
 {"op":"split_part","part":"BODY"}   (splits one solid made of several unconnected pieces into separate solids named "name 1..n"; refused with the reason when it is one connected solid)
 {"op":"set_part_clearance","part":"USB_DATA","mm":0.5}   (extra room around one part on top of the enclosure clearance, 0 to 5 mm; the shell steps out around it)
 {"op":"set_joint","joint":{"id":"J1","name":"clamp cross-bolt","where":[0,0,0],"axis":"+z","bolt":{"size":"M3","grade":"8.8","length_mm":16},"tightening":{"mode":"torque","method":"nut_factor","torque_Nm":0.9,"nut_factor":0.2},"mu_clamp":0.2,"thread_locker":false,"clamps":[{"body":"Shell","thickness_mm":6},{"external":"rail","material":"steel-carbon","thickness_mm":3}],"insert":"none"}}   (a bolted joint for the durability analysis; insert none | heat_set_brass | metal_sleeve | moulded_nut; also remove_joint {id}, set_duty {duty} for the duty profile)
${organicPrompt()}
${meaningPrompt()}${templatesPrompt() ? '\n' + templatesPrompt() : ''}
ANALYSIS: heat and airflow are built in. Set the conditions with ops (set_ambient {ambient:{temperature_K,airspeed_ms}}, set_condition heat items in W, set_limit {key:"xyz.mdhv.thermal-estimate:thermal-estimate:max-outer-temp",value:48}  (keys are <package id>:<analysis id>:<check id>; values in the check's unit, °C for the thermal limits max-component-temp and max-outer-temp), set_use for how the device is used over time (always on, on and off, now and then, one burst), set_body_material), then ask Forge to run an analysis by adding "run":"thermal", "run":"airflow" or "run":"cost" (what it costs to print, and how long that takes) next to "ops" in the reply. Never claim an analysis ran unless you set "run"; Forge runs it after your ops apply and shows the numbers itself, so do not invent results. Ambient temperature is in kelvin (25 C = 298.15), limits in °C.
KEEP A REGION OF THE OLD CASE: {"op":"keep_from","part":"CASE_TOP","box":[x0,x1,y0,y1,z0,z1],"body":"Shell","name":"Rail clamp"}. When project.assets holds an assembly with original_case, the new shell can keep a piece of the old case: the named solid (part = its name or index from assets.*.largest, or an array of them) is cut to the box (millimetres, enclosure frame: x length, y up, z width, the same frame as the sizes and positions in assets.*.largest) and joined to the body (default Shell). Use it when the user wants to keep a mounting clamp, bosses, screw posts or a rail/dovetail interface of the original case so the new enclosure still fits its mount: find the solid and the clamp's position from assets.*.largest (size_mm and at_mm), make the box a little larger than the feature and let it reach into the shell wall so the pieces join (about 1 mm of overlap), not a whole case wall. Run design_enclosure first (or in the same reply, before keep_from). The kept region is locked by default (never remove or move it unless the user asks; tell them to unlock it), it is built after every other feature so vents and cut-outs cannot remove it, and the parts' keep-outs and connector openings are still cut out of it. A box that holds none of that solid is an error: say so and ask. Never invent coordinates; if the position of the feature is unclear, ask which part and where.
CROSS-SECTION STATIONS: project.enclosure_stations lists the shell's cross-section along x (stations i = 0.., x_mm, half_width_bottom_mm, half_width_top_mm, y_bottom_mm, y_top_mm, radius_bottom_mm, radius_top_mm, center_z_mm; the shell is a ruled loft through them, x front to rear). To make one end narrower, lower or shorter than the generated one, use {"op":"set_enclosure_stations","stations":[{"i":2,"half_width_bottom_mm":13.5,"half_width_top_mm":13.5},{"i":3,"half_width_bottom_mm":12.7,"half_width_top_mm":12.7}]} (only the fields to change; change neighbouring stations together so the loft stays smooth; style "bullet" edits the tapered table). Forge refuses an edit that leaves a part less than clearance + wall (never under 1.2 mm) from the skin, and the exact check after the build is the judge: report what it says. Prefer design_enclosure (compact, style) for general size changes; design_enclosure rebuilds the table and drops hand edits.
CONTAINING THE DEVICE: an enclosure must contain the device: every imported or reference body (project.imports[].size_mm and bbox_mm, build.refs) and every kept part of an assembly. "Smaller" means smaller than the current enclosure or the old case while still containing the device, never smaller than the device itself. When the project holds a STEP model import and an enclosure is asked for, Forge reads it as an assembly first, so use design_enclosure. After your ops Forge checks that the new bodies contain the device and reports a failure plainly.
IMPROVING A DESIGN: when project.assets holds an assembly with original_case, the board came in a case. Make the new enclosure smaller or nicer with design_enclosure (compact 1 or 2 first; do not hand-edit margins, plug depth or the station table: the levels derive them from the parts and the exact check) and compare with original_case.envelope_mm and build.bodies sizes in your explanation. Keep every part inside with at least 0.2 mm of clearance (0.3 mm at normal).
FOCUS: when selection.focus is set the request is about that one body, step or imported part. Change only that (and what it needs); leave everything else exactly as it is. If the request cannot be done within the focus, return no ops and say so. A focus with a point is a spot the person tapped on that body: point is [x,y,z] in the document's millimetres on the outside face whose outward direction is normal_axis (face = its plain name), so "here" means that point: put vents, holes or bosses there (pos = point, dir = normal_axis or its opposite).
LOCKS: features, parameters and bodies marked "locked": true were locked by the user. Never change, remove or reorder them, and never add cuts/adds into a locked body. If the request needs that, return no ops for it and say what must be unlocked.
If the request is a question or needs no change, return "ops":[] and answer in "explanation". If the request is ambiguous in a way that matters, make the most reasonable choice, say so in "explanation", and keep it easy to change via parameters. Never invent feature types or fields. Imported assets can only be placed/cut, not edited.`;
}

function userContext(project, summary, selection) {
  const ctx = {
    project: projectForAI(project),
    build: summary,
    selection: selection || null,
  };
  return 'CURRENT STATE (JSON):\n' + JSON.stringify(ctx);
}

export function extractJSON(text) {
  const t = text.trim();
  try { return JSON.parse(t); } catch (_) {}
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch (_) {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
  throw new Error('The model did not return valid JSON.');
}

/** True when the provider is one that wants an API key or access code (not the hosted one, a local server, the device model or no model). */
export const needsKey = (cfg) => !['claude', 'local', 'device', 'rules'].includes(cfg.provider);
/** No usable model right now: the "no model" provider, or a keyed provider without its key. The prompt then falls back to rules (src/local-prompt.js). */
export const noModel = (cfg) => cfg.provider === 'rules' || (needsKey(cfg) && !cfg.key);
export async function hostedSample() { try { return window.claude ? await window.claude.use('sample') : null; } catch (_) { return null; } }

/** `meta` (optional) receives `usage: { inputTokens, outputTokens }` when the provider reports it (used by the design loop for budgets); `meta.maxTokens` bounds the answer (default 4096). */
export async function callModel(cfg, messages, signal, system = systemPrompt(), meta = null) {
  const maxTokens = meta && Number.isFinite(meta.maxTokens) && meta.maxTokens > 0 ? Math.round(meta.maxTokens) : 4096;
  const okImg = acceptsImages(cfg); // message parts with images (src/model-images.js) reach only providers that take them; the rest get the text
  const textMsgs = toProvider(messages, 'text');
  if (!okImg) messages = textMsgs;
  if (cfg.provider === 'claude') {
    const sample = await hostedSample();
    if (!sample) throw new Error('Built-in Claude is only available on the hosted page. Pick a provider and add a key in Settings.');
    const turns = messages.map((m, i) => (i === 0 ? { role: 'user', content: system + '\n\n---\n\n' + m.content } : m));
    try { return (await sample(turns, { cache: false, signal })).text; }
    catch (e) { throw new Error(e && e.code === 'not_granted' ? 'Claude access was declined for this page.' : (e && e.message) || 'Claude request failed'); }
  }
  if (cfg.provider === 'rules') throw new Error('No model is selected: the prompt is read by rules. Pick a provider in Settings for free-form requests.');
  if (cfg.provider === 'device') {
    const dev = deviceModel();
    if (!dev) throw new Error('This device has no built-in model. Pick a local server or a provider in Settings.');
    return dev.generate({ system, messages, signal, model: cfg.model || '' });
  }
  if (needsKey(cfg) && !cfg.key) throw new Error(cfg.provider === 'alloy' ? 'Add your Alloy access code in Settings first.' : 'Add your API key in Settings first.');
  if (cfg.provider === 'alloy') {
    // Invite-only credits: the key stays on the server; this browser sends only the access code.
    const r = await fetch(cfg.base || PROVIDERS.alloy.base, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-alloy-access': cfg.key },
      body: JSON.stringify({ model: cfg.model || PROVIDERS.alloy.model, max_tokens: maxTokens, system, messages: toProvider(messages, 'anthropic') }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `Alloy credits error ${r.status}`);
    if (meta && j.usage) meta.usage = { inputTokens: j.usage.input_tokens ?? 0, outputTokens: j.usage.output_tokens ?? 0 };
    return (j.content || []).map((c) => c.text || '').join('');
  }
  if (cfg.provider === 'anthropic') {
    const r = await fetch((cfg.base || PROVIDERS.anthropic.base).replace(/\/$/, '') + '/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, system, messages: toProvider(messages, 'anthropic') }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `Anthropic API error ${r.status}`);
    if (meta && j.usage) meta.usage = { inputTokens: j.usage.input_tokens ?? 0, outputTokens: j.usage.output_tokens ?? 0 };
    return (j.content || []).map((c) => c.text || '').join('');
  }
  const r = await fetch((cfg.base || PROVIDERS.openai.base).replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(cfg.key ? { authorization: 'Bearer ' + cfg.key } : {}) },
    body: JSON.stringify({ model: cfg.model, ...(meta && meta.maxTokens ? { max_tokens: maxTokens } : {}), messages: [{ role: 'system', content: system }, ...toProvider(messages, 'openai')] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `API error ${r.status}`);
  if (meta && j.usage) meta.usage = { inputTokens: j.usage.prompt_tokens ?? 0, outputTokens: j.usage.completion_tokens ?? 0 };
  return j.choices?.[0]?.message?.content || '';
}

/**
 * One assist turn with automatic repair: proposes ops, the caller's `tryApply` validates + builds them;
 * on failure the error is fed back to the model up to `retries` times.
 */
/**
 * Ask the model for typed ops and apply them. With `tools` (the tool registry, src/tools/registry.js) the ops are applied by its apply_ops tool, the same
 * path the command line uses; `afterApply(res, ops)` may then check the result (and throw to send the model back round). Without `tools`, `tryApply` does it all.
 */
export async function assist({ cfg, history, prompt, project, summary, selection, tryApply, tools = null, afterApply = null, signal, retries = 2 }) {
  const apply = async (ops) => {
    if (!tools) return tryApply(ops);
    const a = await tools.call('apply_ops', { ops });
    if (!a.ok) throw new Error(a.error);
    return afterApply ? (await afterApply(a.result, ops)) || a.result : a.result;
  };
  const msgs = [...history, { role: 'user', content: userContext(project, summary, selection) + '\n\nREQUEST: ' + prompt }];
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    const text = await callModel(cfg, msgs, signal);
    let plan;
    try {
      plan = extractJSON(text);
      if (!Array.isArray(plan.ops)) plan.ops = [];
      const res = await apply(plan.ops);
      return { plan, res, assistantText: text, userText: msgs[history.length].content };
    } catch (e) {
      lastErr = e;
      msgs.push({ role: 'assistant', content: text });
      msgs.push({ role: 'user', content: `That failed: ${e.message}\nFix it and return the corrected JSON object only.` });
    }
  }
  throw lastErr;
}

const FIELD_SYSTEM = /* copy-audit:keep model prompt */ `You convert a designer's plain-language value into an expression for one field of a parametric CAD feature (units: mm, degrees).
Expression syntax: numbers, parameter names, + - * / % ^, parentheses, pi, sin cos tan sqrt abs min max round floor ceil pow hypot atan2 (trig in degrees).
Prefer referencing existing parameters so the value stays parametric. If a new named quantity is clearly implied, you may add it to new_params instead of hard-coding.
Reply with ONE JSON object only:
 scalar field: {"expr":"...", "new_params":[{"name":"...","expr":"..."}], "note":"<=12 words"}
 vec3 field:   {"exprs":["x","y","z"], "new_params":[], "note":"<=12 words"}
Never change locked parameters; never reuse a parameter name that already exists in new_params.`;

/** Resolve natural language for a single field. Returns {expr|exprs, new_params, note}. */
export async function resolveField(cfg, { field, kind, text, feature, params, values, bodies }, signal) {
  const ctx = { field, kind, current: feature?.[field], feature, parameters: params, parameter_values: values, bodies };
  const msg = 'CONTEXT:\n' + JSON.stringify(ctx) + '\n\nVALUE AS TYPED: ' + text;
  const out = extractJSON(await callModel(cfg, [{ role: 'user', content: msg }], signal, FIELD_SYSTEM));
  if (kind === 'vec3' && !(Array.isArray(out.exprs) && out.exprs.length === 3)) throw new Error('model did not return 3 values');
  if (kind !== 'vec3' && typeof out.expr !== 'string' && typeof out.expr !== 'number') throw new Error('model did not return an expression');
  out.new_params = Array.isArray(out.new_params) ? out.new_params : [];
  return out;
}

/**
 * "Test key": ONE minimal request to the endpoint the person configured, made only when they press the button. Resolves when the endpoint
 * accepts the key; throws the provider's own error otherwise. Nothing is sent anywhere else.
 */
export async function testModel(cfg, signal) {
  if (cfg.provider === 'rules' || cfg.provider === 'device') throw new Error('This choice needs no key.');
  const c = { ...cfg, model: cfg.model || (PROVIDERS[cfg.provider] || {}).model || '' };
  await callModel(c, [{ role: 'user', content: 'Reply with the single word: ok' }], signal, 'Reply with the single word: ok');
  return true;
}
/** Plain words for a failed call: the key was refused, the endpoint cannot be reached, or the provider's own message. */
export function explainModelError(cfg, e, timedOut = false) {
  const m = String((e && e.message) || e || '');
  const who = ({ anthropic: 'Anthropic', alloy: 'Alloy credits', openai: 'the service', local: 'the local server', claude: 'Claude' })[cfg.provider] || 'the provider';
  if (timedOut || (e && e.name === 'AbortError')) return `No answer from ${who} in 20 seconds. Check the address and your connection.`;
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) return `Could not reach ${who}. Check your connection${cfg.base ? ' and the Base URL' : ''}.`;
  if (/invalid x-api-key|authentication|unauthor|incorrect api key|invalid api key|invalid.*key|access code|\b401\b|\b403\b/i.test(m)) return `${who} refused the ${cfg.provider === 'alloy' ? 'access code' : 'key'}: check it and try again. (${m})`;
  return `${who} said: ${m || 'an error'}`;
}
