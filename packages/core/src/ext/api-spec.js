// Alloy Forge extension API v1: the single source of truth. The permission checker (api.js), the worker-side `forge`
// object (worker-boot.js) and docs/EXTENSION_API.md (tools/gen-extension-api.mjs) are all produced from this table.
//
//   name       dotted path of the call as a package sees it: forge.<name>(...)
//   perm       permission the manifest must list. 'network' means one `network:<host>` entry that matches the call.
//              null = no permission needed (pure computation or a declaration the manifest already makes)
//   contrib    manifest `contributes` kind the call must be declared in (checked on every register call)
//   register   the call hands the host a function; the function stays in the package's Worker and is invoked later
//   args / returns  documentation strings (types are structural, all values are structured-cloneable)

export const FORGE_API = '1.0';

export const PERMISSIONS = {
  'doc.read': { tier: 'plugin', text: 'read your design (parameters, features, bodies, PCB data)' },
  'doc.ops': { tier: 'plugin', text: 'edit your design through typed ops (validated, lock-checked, undoable)' },
  'geometry.read': { tier: 'plugin', text: 'read the built geometry (meshes, B-rep, voxels)' },
  checks: { tier: 'plugin', text: 'add rows to the check scorecard and the design loop' },
  'agent.tools': { tier: 'plugin', text: 'give the AI assistant and the MCP server new tools' },
  loop: { tier: 'plugin', text: 'add steps to the design loop' },
  storage: { tier: 'plugin', text: 'keep its own settings in the project and in this browser' },
  'ui.pane': { tier: 'extension', text: 'show its own pane (a sandboxed page with no network)' },
  'scene.overlay': { tier: 'extension', text: 'draw overlays in the 3D viewport' },
  'compute.gpu': { tier: 'extension', text: 'run compute on your GPU (WebGPU)' },
  'compute.remote': { tier: 'extension', text: 'talk to the Alloy Runner URL you entered in Settings' },
  'network:<host>': { tier: 'extension', text: 'make network requests to the named host only' },
};

/** Manifest `contributes` kinds, and the permission each needs (null = none). */
export const CONTRIBUTES = {
  featureTypes: null, templates: 'doc.ops', stylePacks: null, checks: 'checks', analyses: 'doc.read', exporters: 'geometry.read',
  importers: 'doc.ops', libraries: 'doc.ops', agentTools: 'agent.tools', loopSteps: 'loop', panes: 'ui.pane', overlays: 'scene.overlay', settings: null,
};

export const API = [
  { name: 'doc.get', perm: 'doc.read', args: '()', returns: 'Project (JSON). Asset bytes are left out.', doc: 'The current design document.' },
  { name: 'doc.applyOps', perm: 'doc.ops', args: '(ops: Op[])', returns: '{ log: string[] }',
    doc: 'Apply typed ops to the design. The host runs the same `applyOps` the AI uses: ops are validated, locks are enforced, and the whole call is one undoable step. A rejected op rejects the call and changes nothing. A package cannot enable or disable extensions, and `ext_set` is limited to its own id.' },
  { name: 'pcb.get', perm: 'doc.read', args: '()', returns: 'PcbBlock', doc: 'The `pcb` block of the document (components, cutouts, supports, keep regions).' },
  { name: 'geometry.list', perm: 'geometry.read', args: '()', returns: '{ name, ref: boolean, bbox, volume_mm3, tris }[]', doc: 'The bodies and reference parts of the current build (hidden bodies included).' },
  { name: 'geometry.mesh', perm: 'geometry.read', args: '(body: string)', returns: '{ positions: Float32Array, indices: Uint32Array, bbox, volume_mm3 }', doc: 'Triangle mesh of a built body or reference part, in millimetres.' },
  { name: 'geometry.brep', perm: 'geometry.read', args: '(body: string)', returns: '{ step: Uint8Array }', doc: 'STEP bytes of a body. Only on the OCCT kernel; on Manifold the call rejects with E_UNAVAILABLE.' },
  { name: 'geometry.voxelize', perm: 'geometry.read', args: '(body: string, h: number, opts?: { maxVoxels?: number })', returns: '{ origin: number[3], h: number, dims: number[3], data: Uint8Array }',
    doc: 'Fill a body into a regular grid (1 = inside). CPU reference implementation; refuses grids over `maxVoxels` (default 4 000 000, hard cap 8 000 000) with E_LIMIT. A GPU version replaces it in A2 behind the same call.' },
  { name: 'analysis.input', perm: 'geometry.read', args: '()', returns: 'AnalysisInput',
    doc: 'The same `input` an analysis receives in `run` (bodies as meshes in mm, `setup` with materials in SI and the loads and conditions (heat sources, and the use profile that says how the device is used over time), `project`), built from the open document. Lets an agent tool or a pane run the same calculation on the current design.' },
  { name: 'checks.register', perm: 'checks', contrib: 'checks', register: 'check', args: '(id: string, fn: (input: { project, bodies, frame, values }, ctx) => CheckRow | Promise<CheckRow>)',
    returns: 'void', doc: 'Add a check. `id` must be declared in `contributes.checks`. `fn(input, ctx)` receives `input = { project, bodies, frame, values }`: the design being checked (in the design loop that is the candidate, which may differ from the open document, so use `input.project` rather than `forge.doc.get()`), a summary of its build (`name, ref, bbox, volume_mm3, tris`, and `solids` where the kernel counts them) the enclosure frame (see Templates; null without an enclosure) and `values`: by feature id, the evaluated fields of every package feature, the same numbers `expand` received (null when a field cannot be worked out). A field in `input.project` is the text that was typed (`gap*2`), so judge `input.values[feature.id]` instead. It returns `{ pass, detail, items?, validity? }`. A row with `validity: "experimental"` is shown but never gates a pass/fail verdict.' },
  { name: 'analysis.register', perm: 'doc.read', contrib: 'analyses', register: 'analysis', args: '(id: string, impl: { run(input, ctx), cancel?() })',
    returns: 'void', doc: '`id` must be declared in `contributes.analyses`. `run(input, { progress, signal })` returns an AnalysisResult (docs/EXTENSIONS_SPEC.md section 3.3). Runs in the package Worker; the host can cancel it.' },
  { name: 'featureType.register', perm: null, contrib: 'featureTypes', register: 'featureType', args: '(id: string, impl: { expand(values, ctx) })',
    returns: 'void', doc: 'A feature type is a recipe: `expand` receives the evaluated fields and returns built-in feature specs (box, cylinder, hole, ...). The kernel builds those; the package never produces geometry itself. Fields are declared in the manifest. A type declared with `"frame": "enclosure"` also receives `values.frame`, where the enclosure is (see Templates), and is rebuilt when the enclosure changes.' },
  { name: 'agent.tool', perm: 'agent.tools', contrib: 'agentTools', register: 'agentTool', args: '(id: string, fn: (args, ctx) => any)', returns: 'void',
    doc: 'Expose a tool to the in-app AI and the MCP server. `id` must be declared in `contributes.agentTools` with a JSON Schema for its arguments.' },
  { name: 'loop.step', perm: 'loop', contrib: 'loopSteps', register: 'loopStep', args: '(id: string, fn: (ctx) => any)', returns: 'void', doc: 'A step the design loop can call. `id` must be declared in `contributes.loopSteps`.' },
  { name: 'scene.overlay', perm: 'scene.overlay', contrib: 'overlays', args: '(id: string, overlay: Overlay)', returns: 'void',
    doc: 'Draw or replace an overlay. Kinds: `points` ({ positions: Float32Array, values: Float32Array, unit, label, range? }), `vectors` ({ positions: Float32Array, vectors: Float32Array, unit, label, range?, scale?, lines? }) and `box` ({ min, max, label }). A `vectors` overlay has 3 floats per sample in `positions` and in `vectors` (same length, all finite); the host takes the magnitude per sample (the unit is the unit of the vector, e.g. m/s), colours by it and draws one arrow per sample, as long as `scale` mm per unit when given, else about one sample spacing for the largest. With `lines` (a Uint32Array of strictly increasing start indices, the first 0) the samples are drawn as streamlines instead: consecutive samples of a line are joined. The host adds the colour map, legend and tap probe (the probe prints the speed and the vector). Every overlay also gets a row in the Layers sheet (on/off, opacity, solo; kept in the viewer browser, not in the project), so give it a clear `label`. `id` must be declared in `contributes.overlays`.' },
  { name: 'scene.clearOverlay', perm: 'scene.overlay', args: '(id: string)', returns: 'void', doc: 'Remove an overlay.' },
  { name: 'ui.pane.open', perm: 'ui.pane', contrib: 'panes', args: '(id: string)', returns: 'void', doc: 'Show a pane declared in `contributes.panes`. A pane is an HTML file from the package, loaded in a sandboxed iframe (`allow-scripts` only, no network, no same-origin).' },
  { name: 'ui.pane.post', perm: 'ui.pane', contrib: 'panes', args: '(id: string, message: any)', returns: 'void', doc: 'Send a message to an open pane. The pane replies through `alloy.call` / `alloy.on` (see EXTENSION_API.md, "Panes").' },
  { name: 'ui.pane.onCall', perm: 'ui.pane', local: true, args: '(fn: (paneId, method, data) => any)', returns: 'void', doc: 'Local: handle calls a pane makes with `alloy.call(method, data)`. The return value goes back to the pane. No host round trip.' },
  { name: 'storage.project.get', perm: 'storage', args: '(key: string)', returns: 'any', doc: 'Read `project.ext[<id>][key]`.' },
  { name: 'storage.project.set', perm: 'storage', args: '(key: string, value: any)', returns: 'void', doc: 'Write `project.ext[<id>][key]` through the `ext_set` op, so it is saved with the project and is undoable. Values up to 256 KB.' },
  { name: 'storage.user.get', perm: 'storage', args: '(key: string)', returns: 'any', doc: 'Per-browser storage, private to the package.' },
  { name: 'storage.user.set', perm: 'storage', args: '(key: string, value: any)', returns: 'void', doc: 'Values up to 256 KB.' },
  { name: 'compute.gpu.info', perm: 'compute.gpu', args: '()', returns: '{ available: boolean, adapter?: string, limits?: object }', doc: 'Whether WebGPU is available. `navigator.gpu` is only present inside the Worker of a package that holds `compute.gpu`.' },
  { name: 'compute.remote.fetch', perm: 'compute.remote', args: '(path: string, init?: { method, headers, body })', returns: '{ status, headers, body: Uint8Array }',
    doc: 'Request to the Alloy Runner URL entered in Settings. `path` must start with `/`. The host adds the runner token; the package never sees it. Rejects with E_UNAVAILABLE when no runner is set. A request that carries a body (geometry, a case) is sent only after the user has confirmed it in the Analyze pane, asked for that request; otherwise it rejects with E_CONSENT and nothing leaves the browser. Requests without a body (health, polling, cancel, download) need no confirmation.' },
  { name: 'net.fetch', perm: 'network', args: '(url: string, init?: { method, headers, body })', returns: '{ status, headers, body: Uint8Array }',
    doc: 'Request to a host the package declared as `network:<host>` (exact host name, https, or http on localhost). Anything else is refused.' },
];

export const API_BY_NAME = Object.fromEntries(API.map((a) => [a.name, a]));

export const ERRORS = {
  E_PERM: 'The package did not declare the permission this call needs.',
  E_CONTRIB: 'The id is not declared in the manifest `contributes`.',
  E_ARG: 'Invalid arguments.',
  E_UNAVAILABLE: 'Not available right now (wrong kernel, no runner, no GPU, ...).',
  E_CONSENT: 'The user did not confirm sending data to the Alloy Runner (or the call did not come from a user action such as pressing Run). Nothing was sent.',
  E_LIMIT: 'A size or count limit was exceeded.',
  E_OPS: 'The ops were rejected (validation or a lock). Nothing was changed.',
  E_TIMEOUT: 'The package Worker did not answer in time and was stopped.',
  E_CANCELLED: 'Cancelled.',
};

/**
 * Typed ops of the organic toolkit (src/organic-ai.js). Documented here so the AI prompt, the extension API doc and the validators
 * share one description. Every op is validated, lock-checked and undoable like any other op; limits stop a request from hanging the browser.
 */
export const ORGANIC_OP_DOCS = [
  { op: 'design_organic', args: '{ recipe?, kind?, size?, floors?, twist?, taper?, undulation?, openness?, seed?, ripple?, name?, body?, pos? }',
    doc: 'Expand a named recipe into skin, ribbon, blend and warp features. `recipe` is one of the library ids; `kind` (tower, canopy, pavilion, wave_wall, bridge, vessel) picks the default recipe of that kind. `size` is [x, y, z] mm or one number (the height of a tower, the length of the others), each from 5 to 5000. `floors` 0-80 (hollow towers), `twist` -720..720 degrees, `taper` 0.1..3 (size at the top as a factor), `undulation` and `openness` 0..1, `seed` an integer, `ripple` 0..20 mm adds a wave warp. The same arguments always give the same features. When `size` is left out the recipe default is used and the log says it was assumed.' },
  { op: 'set_section', args: '{ feature?, index, set?: { t, rx, ry, exp, poly, sides, round, cx, cy, scale, rot, k, amp, ph }, action?: "set" | "insert" | "remove" }',
    doc: 'Edit one ring of a skin (default: the last skin). `insert` adds a ring after `index` (halfway unless `set.t`), `remove` deletes one (not the first or last). 2 to 24 rings; t strictly increasing from 0 to 1.' },
  { op: 'set_path_point', args: '{ feature?, index, point?: [x, y, z], action?: "set" | "insert" | "remove" }',
    doc: 'Move, insert after or remove one control point of a ribbon path (default: the last ribbon). 2 to 32 points.' },
  { op: 'set_blend_primitive', args: '{ feature?, index?, primitive?, action?: "set" | "insert" | "remove", smooth? }',
    doc: 'Edit one primitive of a blend: { t: "sphere", c, r } | { t: "capsule", a, b, r } | { t: "rbox", c, size, r, rotZ }, each with mode "add" or "sub". `insert` appends a full primitive. 1 to 24 primitives, at least one that adds.' },
  { op: 'set_warp', args: '{ body? | feature?, mode?, axis?, amount?, wavelength?, lobes?, phase?, scale?, seed?, bendAxis?, refine?, remove? }',
    doc: 'Add a warp feature to a body, or edit or remove an existing one with `feature`. Modes: twist, taper, bend, wave, noise. A deformation that folds the body over is refused when it is built.' },
];

/**
 * Typed ops of device wrapping (src/device.js): roles of the solids of an imported assembly, and the enclosure options that choose how it wraps them.
 * Locks are enforced (a locked part is refused), every op is undoable.
 */
export const DEVICE_OP_DOCS = [
  { op: 'set_part_role', args: '{ asset?, family? | part?, role: "inside" | "sticks" | "case" | "out" }',
    doc: 'Give one family of solids (project.assets.*.families[].key, or its label such as "pin") or one solid (`part`: number, name, or an array of them) a role. `inside` is kept and wrapped; `sticks` is kept, wrapped and gets an opening through the wall so it can be reached from outside (a pogo pin tip, a switch, a connector); `case` is the old case (ghost, compared against, never wrapped); `out` is ignored. The board keeps being the board. The enclosure is out of date until `design_enclosure` runs again.' },
  { op: 'set_part_shapes', args: '{ mode: "box" | "real" }',
    doc: 'How the keep-outs follow the parts of an imported STEP assembly. `box` (the default) uses each part\'s box. `real` uses each part\'s outline seen along the length (a convex shadow of up to 12 points, grown by the clearance) and checks interference and walls against the part\'s own B-rep solid. The keep-outs are made again and an enclosure is fitted again with the same settings.' },
  { op: 'design_enclosure', args: '{ asset?, fit?: "tight" | "normal", style?: "monolith" | "bullet" | "cell" | "organic", compact?, step?, wall?, clearance?, ... }',
    doc: 'Wraps every kept solid (everything that is not the old case and not left out). `fit: "tight"` is the compact level (1.2 mm walls, 0.2 mm clearance, margins taken from the parts); `normal` is the stock one. `style: "organic"` is a smooth body whose cross-sections follow the kept parts (outer = parts + clearance + wall, smoothed, large corner radii). Parts that reach the envelope or are marked `sticks` get openings. The scorecard row "Every kept part is inside" is the exact check; it names the parts that fail.' },
];

export const ORGANIC_RECIPE_DOCS = [
  ['twisting_tower', 'tower'], ['spiral_tower', 'tower'], ['cantilever_tower', 'tower'], ['lobed_vessel', 'vessel'],
  ['wave_canopy', 'canopy'], ['ribbon_bridge', 'bridge'], ['wave_wall', 'wave_wall'], ['fluid_pavilion', 'pavilion'],
];

/**
 * E7: a component library (`contributes.libraries`, needs `doc.ops`). Data only: Forge reads the entries at install, checks each one
 * (src/part-types.js validateEntry; a bad entry refuses the install) and offers them to the person, the rules and the AI. A part tagged
 * with an entry keeps a copy of it in the document (pcb.partTypes), so a design still builds and checks after the package is removed.
 */
export const LIBRARY_DOCS = {
  example: { id: 'electronics', label: 'Electronics parts', entries: [{ id: 'usb-c', label: 'USB-C receptacle', kind: 'connector', quality: 'typical', source: 'USB Type-C cable and connector specification: the receptacle outline and the largest recommended plug overmold. Typical, not one maker\'s drawing.', names: ['usb[-_ ]?c\\b', 'type[-_ ]?c\\b'], size: [8.94, 7.35, 3.26], req: { external: true, grip: [12.35, 6.5], path: 12, clearance: 0.3 } }] },
  kinds: [
    ['connector', '`req.grip: [w, h]` the plug overmould in mm (w along the board edge, h up; null takes it from the part), `req.clearance` mm all round, `req.path` mm of straight insertion (up to 60), `req.external` (required: true needs an opening, false is an internal plug such as JST-PH that gets room inside instead), `req.pitch` and `req.housing` when the grip width follows the pin count'],
    ['switch', '`req.travel` mm, `req.plunger` diameter in mm (sizes the button cap)'],
    ['led', '`req.pipe` light pipe diameter in mm'],
    ['cell', '`req.d` and `req.t` the cell diameter and thickness in mm'],
    ['lipo', '`req.swell` swelling as a fraction of the thickness and `req.swellMin` in mm (the larger is kept free above the pouch)'],
  ],
  rules: 'Every entry has `id`, `label`, `kind`, `quality` (`typical`, `datasheet` or `measured`) and `source` (the kind of source the values come from, in words: values are typical, never a copied third-party file). `names` are regular expressions that let Forge guess the type from a part name; `size: [width, depth, height]` lets it guess from the part size. Numbers are millimetres and checked against sane ranges.',
};

/**
 * E8: templates (mounts) and style packs. A template is a package feature type placed on the enclosure plus the words and text that let the
 * rules reader and the AI apply it; a style pack is data only. Forge validates both at install (src/ext/templates.js; a bad entry refuses the
 * install) and applies them through typed ops.
 */
export const TEMPLATE_DOCS = {
  template: { id: 'din-rail', label: 'DIN rail mount (35 mm top-hat rail)', kind: 'mount', featureType: 'din-rail-clip', checks: ['din-rail-fit'], words: ['din rail', 'top hat rail'], options: [{ words: ['slide on'], set: { latch: 'slide' } }, { number: 'mm', field: 'length' }], ai: 'Clips the base onto a 35 mm top-hat rail. Fields: latch (snap | slide), rail_axis (auto | x | z), length mm.', architectures: ['sleeve', 'clamshell', 'snap', 'slide'], quality: 'typical', source: 'EN 60715 top-hat rail dimensions, typical values' },
  templateRules: 'A template needs `doc.ops` (its featureType\'s `expand` is the recipe) and is applied with the op `{ "op": "apply_template", "template": "<id>", "set": { ... } }` (the AI and the rules reader use it; `remove_template` takes it off). The feature goes on the enclosure\'s base body, after every other feature. `kind` is `mount`. `featureType` is a featureTypes id of the same package declared with `"frame": "enclosure"`. `checks` are checks ids of the same package. `words` (1 to 16 lower-case phrases) are the rules vocabulary: a request that contains one applies the template; `options` refine it, each with `words` and the field values to `set`, or `number` (`mm` or `degrees`) and the num `field` the number goes into. `ai` is the line the AI is told. `architectures` limits it (default: all). `quality` and `source` say where the numbers come from, in words.',
  stylePack: { id: 'workshop', label: 'Workshop', words: ['workshop style'], ai: 'A tool-like look: crisp corners, a grip texture, safety orange.', set: { style: 'cell', textureDensity: 1.4 }, radiusScale: 0.6, color: '#e8731c', rubric: 'Reads as a hand tool: crisp edges, a grip texture where the hand holds it.' },
  stylePackRules: 'A style pack is data only and is applied with `{ "op": "apply_style", "pack": "<id>" }` (`remove_style` puts back what it replaced). `set` takes `style` (monolith, bullet, cell), `textureDensity` (0.3 to 3), `textureDepth` (0.2 to 1.2 mm; capped on a compact case so 0.6 mm of wall is left), `textureGap` (0.6 to 3 mm) and `textureSeed`. `radiusScale` (0.3 to 2) scales the corner radii of the enclosure\'s sections. Above 1 it leaves the corners that hold a snap-fit\'s hooks or a sliding lid\'s rails as they are. `color` is the colour of the case, base and lid (a locked lid keeps its own). `rubric` is shown to the AI and the critic with the design. The values are copied into the document, so a project keeps its look when the pack is removed.',
  frame: [
    ['architecture, body, lid', 'sleeve, clamshell, snap or slide; the base body a mount joins ("Shell") and the lid body'],
    ['wall, clearance', 'the enclosure\'s wall and clearance in mm'],
    ['outer', '{ min, max }: the outer box of the case (x length, y up, z width)'],
    ['bottom', '{ y, x: [x0, x1], z: [z0, z1] }: the flat part of the bottom face'],
    ['side', '{ y: [y0, y1], x: [x0, x1] }: the straight band of the two side walls (z = zc +- hb)'],
    ['zc, hb, rb, rt, baseTop', 'centre line in z, half width, bottom and top corner radii, top of the base half'],
    ['open', '[{ name, kind, box: [x0, x1, y0, y1, z0, z1] }]: every opening a mount must leave clear: kind port or cutout (connector openings, with room for the plug), cut (cut features such as vents), screw (a clamshell\'s case screw driven from below, with room for the screwdriver). An opening of a tagged part also has part: its kind (connector, button, ...)'],
    ['inside', '[{ name, kind, box }]: the board (kind board) and the parts on it (kind part), so a mount can keep out of their way'],
    ['material', '{ name, allowableStrain, quality, assumed }: the base body\'s material and its allowable snap strain (for a latch)'],
  ],
};
