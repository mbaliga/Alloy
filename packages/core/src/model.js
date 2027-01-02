// Project model: feature schema registry, defaults, enclosure wizard, op application (used by UI undo and AI edits).
import { checkSyntax, fieldValue, paramNameTrouble, makeScope } from './expr.js';
import { allMaterials, validateMaterial, isBuiltin } from './analysis/materials.js';
import { defaultConditions, validateConditions } from './analysis/conditions.js';
import { giveWay } from './analysis/defaults.js';
import { validateDuty, validateJoint, jointBodies } from './analysis/durability.js';
import { wizardProblems, needsNotch, notchFields, notchOps, boxSizeOps } from './box-lid.js';
// How deep a wizard port is cut, centred on the outer face: past the thickest place of the wall, which is where a rounded corner starts.
const PORT_CUT = 'max(wall*3, 2*cornerR + 2)';
import { markUnits, unitFromTip } from './field-units.js';
import { bodyNames, renameBodyIn } from './bodies.js';
import { drivers, lockedShapes, lockBroken, freshName, renameStep, checkSketchName } from './recipe.js';
import { recordRevision, validateRiskLog } from './analysis/risk-history.js';
import { designEnclosure } from './assembly-design.js';
import { pcbFromTags } from './pcb-tags.js'; // E5: set_part_shapes makes the keep-outs again
import { fitForAI } from './compact.js';
import { keepFeatureFields } from './keep-region.js';
import { stationsForAI, setStations } from './enclosure-stations.js';
import { caseFaces, followFaces, followLines, rememberFace, rereadFace, facesMoved } from './on-face.js'; // steps put on a face of the case go with it
import { boxFollower } from './box-faces.js'; // and the ones on the plain box with its walls
import { orientOf, orientBox } from './assembly.js';
import { originalCase } from './assembly-design.js';
import { setPort, setPartClearance } from './port-ops.js';
import { partOp, effAsset, leaveOut } from './part-ops.js';
import { overwriteComponent } from './yours.js'; // which fields of a made thing are the person's
import { wrapInfo } from './device.js';
import { MODELLING_TYPES, extraBodies } from './modelling-types.js';
import { ORGANIC_TYPES, validateOrganic } from './organic-types.js'; // ORGANIC
import { organicOp } from './organic-ai.js'; // ORGANIC
import { HOLE_TYPES, retypeHole } from './hole-types.js'; // HOLES
import { MEANING_TYPES } from './meaning-fields.js'; // E7: button cap, light pipe, text
import { meaningOp } from './meaning-types.js'; // E7: the ops that add them
import { libraryForAI } from './part-types.js'; // E7: the component library types
import { templateOp, templatesForAI } from './ext/templates.js'; // E8: mounts and style packs from extensions
import { bedSize, DEFAULT_DENSITY } from './tokens.js'; // packages/tokens: the default machine and material

const V3 = (a, b, c) => [String(a), String(b), String(c)];

const COMMON_HEAD = [
  { k: 'name', kind: 'text', def: '' },
  { k: 'body', kind: 'text', def: 'Body', tip: 'Which body this feature builds. "*" on a cut hits every body.' },
  { k: 'op', kind: 'enum', opts: ['add', 'cut', 'intersect', 'ref'], def: 'add', tip: 'add = union, cut = subtract, intersect, ref = ghost display only' },
];
const PLACE = [
  { k: 'pos', kind: 'vec3', def: V3(0, 0, 0), tip: 'Placement (mm)' },
  { k: 'rot', kind: 'vec3', def: V3(0, 0, 0), tip: 'Rotation about X, Y, Z in degrees' },
];
const COMMON_TAIL = [
  { k: 'mirror', kind: 'enum', opts: ['', 'x', 'y', 'z', 'xy'], def: '', tip: 'Mirror copy across the YZ (x), XZ (y) or XY (z) plane through the origin; "xy" makes 4 copies' },
  { k: 'pat', kind: 'enum', opts: ['none', 'linear', 'polar', 'grid'], def: 'none', tip: 'Repeat the feature: in a line, round an axis, or in a grid' },
  { k: 'patN', kind: 'num', def: '2', show: (f) => f.pat !== 'none', tip: 'Instance count' },
  { k: 'patD', kind: 'vec3', def: V3(10, 0, 0), show: (f) => f.pat === 'linear' || f.pat === 'grid', tip: 'Step between instances' },
  { k: 'patN2', kind: 'num', def: '2', show: (f) => f.pat === 'grid', tip: 'Rows in the second direction' },
  { k: 'patD2', kind: 'vec3', def: V3(0, 10, 0), show: (f) => f.pat === 'grid', tip: 'Step between rows' },
  { k: 'patAxis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'z', show: (f) => f.pat === 'polar' },
  { k: 'patAngle', kind: 'num', def: '360', show: (f) => f.pat === 'polar', tip: '360 spreads instances evenly round the full circle' },
  { k: 'patCenter', kind: 'vec3', def: V3(0, 0, 0), show: (f) => f.pat === 'polar', tip: 'A point on the rotation axis' },
];

const DIRS = ['+z', '-z', '+x', '-x', '+y', '-y'];

export const TYPES = {
  // ── F8 modelling tools (src/modelling-types.js): sketch, extrude, revolve, sweep, loft, fillet, hollow, offset_body, combine, mirror_body, pattern_body, align
  ...MODELLING_TYPES,
  // ── end F8
  ...HOLE_TYPES, // HOLES: rect_hole, slot_hole (src/hole-types.js)
  box: {
    label: 'Box', icon: '▭', place: true,
    desc: 'Rectangular block, optionally with rounded corners',
    fields: [
      { k: 'size', kind: 'vec3', def: V3(10, 10, 10), tip: 'X, Y, Z extents' },
      { k: 'radius', kind: 'num', def: '0', tip: 'Corner radius' },
      { k: 'edges', kind: 'enum', opts: ['vertical', 'all'], def: 'vertical', tip: 'Round only the vertical edges, or every edge' },
      { k: 'anchor', kind: 'enum', opts: ['center', 'bottom', 'min'], def: 'center', tip: 'center = pos is the middle; bottom = centred in XY, sitting on pos.z; min = pos is the min corner' },
    ],
  },
  cylinder: {
    label: 'Cylinder', icon: '◯', place: true,
    desc: 'Cylinder or cone along local Z',
    fields: [
      { k: 'd', kind: 'num', def: '10', tip: 'Diameter' },
      { k: 'd2', kind: 'num', def: '', opt: true, tip: 'Top diameter (blank = same, makes a cone otherwise)' },
      { k: 'h', kind: 'num', def: '10', tip: 'Height' },
      { k: 'anchor', kind: 'enum', opts: ['bottom', 'center'], def: 'bottom' },
    ],
  },
  sphere: {
    label: 'Sphere', icon: '●', place: true,
    desc: 'Sphere',
    fields: [{ k: 'd', kind: 'num', def: '10', tip: 'Diameter' }],
  },
  slot: {
    label: 'Slot solid', icon: '▬', place: true,
    desc: 'Obround (stadium) prism, long axis along local X. Good for vents.',
    fields: [
      { k: 'length', kind: 'num', def: '12', tip: 'Overall length including rounded ends' },
      { k: 'width', kind: 'num', def: '3' },
      { k: 'h', kind: 'num', def: '10', tip: 'Extrusion height along local Z' },
      { k: 'anchor', kind: 'enum', opts: ['center', 'bottom'], def: 'center' },
    ],
  },
  hole: {
    label: 'Hole', icon: '◎', place: false, dirBased: true, defOp: 'cut',
    desc: 'Drilled hole starting at pos and going along dir (into the material). Optional counterbore or countersink.',
    fields: [
      { k: 'd', kind: 'num', def: '3', tip: 'Diameter' },
      { k: 'depth', kind: 'num', def: '0', tip: '0 = through everything' },
      { k: 'dir', kind: 'enum', opts: DIRS, def: '-z', tip: 'Drill direction' },
      { k: 'cboreD', kind: 'num', def: '0', tip: 'Counterbore diameter (0 = none)' },
      { k: 'cboreDepth', kind: 'num', def: '2' },
      { k: 'cskD', kind: 'num', def: '0', tip: 'Countersink diameter at the surface, 90° (0 = none)' },
    ],
  },
  standoff: {
    label: 'Standoff', icon: '⊙', place: false, dirBased: true,
    desc: 'Cylindrical boss standing from pos along dir, with an optional pilot hole. For PCB posts and screw bosses.',
    fields: [
      { k: 'd', kind: 'num', def: '6', tip: 'Outer diameter' },
      { k: 'h', kind: 'num', def: '4' },
      { k: 'holeD', kind: 'num', def: '2.5', tip: 'Pilot hole diameter (0 = solid)' },
      { k: 'holeDepth', kind: 'num', def: '4' },
      { k: 'dir', kind: 'enum', opts: DIRS, def: '+z' },
    ],
  },
  shell_box: {
    label: 'Shell box', icon: '▢', place: true,
    desc: 'Hollow rounded box (an enclosure half). Sits on pos.z, centred in XY.',
    fields: [
      { k: 'size', kind: 'vec3', def: V3(60, 40, 20), tip: 'Outer X, Y, Z' },
      { k: 'wall', kind: 'num', def: '2' },
      { k: 'floor', kind: 'num', def: '2', tip: 'Thickness of the bottom (0 = open below, a rim)' },
      { k: 'radius', kind: 'num', def: '3', tip: 'Outer corner radius' },
      { k: 'top', kind: 'enum', opts: ['open', 'closed'], def: 'open' },
    ],
  },
  enclosure: {
    label: 'PCB enclosure', icon: '⬢', place: false, noCommon: true, occt: true,
    desc: 'Parametric enclosure generated from the pcb block (components, clear space around parts, cut-outs). Needs the OCCT kernel. Builds a shell body and a rear cap body, with a B-rep scorecard.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'body', kind: 'text', def: 'Shell', tip: 'Body name of the enclosure shell' },
      { k: 'capBody', kind: 'text', def: 'Cap', tip: 'Body name of the rear cap (blank = no separate cap body)' },
      { k: 'style', kind: 'enum', opts: ['monolith', 'bullet', 'cell', 'organic'], def: 'monolith', tip: 'monolith = straight body; bullet = tapered snout; cell = monolith with a Voronoi cell texture; organic = smooth body that follows the parts' },
      { k: 'architecture', kind: 'enum', opts: ['sleeve', 'clamshell', 'snap', 'slide'], def: 'sleeve', tip: 'sleeve = one-piece shell, the board slides in from the rear under a cap; clamshell = two halves split at the board\'s top face with a lip, screwed through the board\'s mounting holes (edge clamps when it has none); snap = the same halves held by cantilever snaps sized from the material, no screws; slide = an open-top box with a lid that slides in along rails from the rear', how: 'Change it with design_enclosure so the case is sized for it' },
      { k: 'wall', kind: 'num', def: '1.6', tip: 'Minimum wall (mm)' },
      { k: 'clearance', kind: 'num', def: '0.3', tip: 'Printed-fit clearance around every internal part (mm)' },
      { k: 'cap', kind: 'enum', opts: ['plug-screws', 'push-fit', 'none'], def: 'plug-screws', tip: 'Rear cap with a plug and screws, a push-fit plug with no screws, or an open rear' },
      { k: 'fastener', kind: 'enum', opts: ['M2', 'M2.5', 'M3'], def: 'M2', show: (f) => f.architecture === 'clamshell' || (f.cap !== 'none' && f.cap !== 'push-fit'), tip: 'Sets pilot hole, clearance hole and countersink sizes (a clamshell: the case screws when the board has no mounting holes; holes set their own size)' },
      { k: 'textureDensity', kind: 'num', def: '1', show: (f) => f.style === 'cell', tip: 'Cell count multiplier (1 = the template default)' },
      { k: 'textureDepth', kind: 'num', def: '0.7', show: (f) => f.style === 'cell', tip: 'Recess depth of the cells (mm). 0.6 mm of wall always stays under them' },
      { k: 'textureGap', kind: 'num', def: '1.1', show: (f) => f.style === 'cell', tip: 'Land between cells (mm)' },
      { k: 'textureSeed', kind: 'num', def: '11', show: (f) => f.style === 'cell', tip: 'Random seed of the cell layout' },
      { k: 'spec', kind: 'json', def: {}, tip: 'Frame and station tables: yBottom, xFront, xRear, stations {monolith, bullet, organic}, cap, texture, print' },
    ],
  },
  keep_from: {
    label: 'Keep from original case', icon: '▣', place: false, noCommon: true, occt: true, noAdd: true, defOp: 'add',
    desc: 'Keeps a region of a solid of the imported original case (a mounting clamp, bosses, a rail interface): the solid is intersected with the box (min..max, enclosure frame: x length, y up, z width) and unioned into the body, after the enclosure is built, so nothing cuts it away; the part keep-outs still subtract from it. Locked by default.', how: 'Add it with the keep_from op.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'asset', kind: 'text', def: '', tip: 'Id of the imported assembly' },
      { k: 'part', kind: 'text', def: '', tip: 'Name(s) of the original case solid(s) to keep a region of, separated by |  (a bare number is a part index)' },
      { k: 'min', kind: 'vec3', def: V3(0, 0, 0), tip: 'Box corner x0, y0, z0 (mm, case axes)' },
      { k: 'max', kind: 'vec3', def: V3(10, 10, 10), tip: 'Box corner x1, y1, z1 (mm, case axes)' },
      { k: 'body', kind: 'text', def: 'Shell', tip: 'Body the kept region is unioned into' },
    ],
  },
  import: {
    label: 'Import', icon: '⬡', place: true,
    desc: 'An imported STEP/STL mesh asset',
    fields: [
      { k: 'asset', kind: 'text', def: '', tip: 'Asset id (set by the importer)' },
      { k: 'scale', kind: 'num', def: '1' },
    ],
  },
  transform: {
    label: 'Transform', icon: '⤧', place: false, noCommon: true,
    desc: 'Deform or move a whole body: move, rotate, scale, shear, twist, taper or bend. Applies to everything built in that body so far.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'body', kind: 'text', def: 'Body', tip: 'Body to transform ("*" = all bodies)' },
      { k: 'mode', kind: 'enum', opts: ['move', 'rotate', 'scale', 'shear', 'twist', 'taper', 'bend'], def: 'move' },
      { k: 'offset', kind: 'vec3', def: V3(0, 0, 10), show: (f) => f.mode === 'move', tip: 'Translation (mm)' },
      { k: 'angles', kind: 'vec3', def: V3(0, 0, 45), show: (f) => f.mode === 'rotate', tip: 'Rotation about X, Y, Z (degrees), about center' },
      { k: 'factor', kind: 'vec3', def: V3(1, 1, 1), show: (f) => f.mode === 'scale', tip: 'Scale per axis about center (use -1 to mirror)' },
      { k: 'axis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'z', show: (f) => ['shear', 'twist', 'taper', 'bend'].includes(f.mode), tip: 'shear: the axis that gets displaced. twist/taper: the axis it happens along. bend: the length axis' },
      { k: 'byAxis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'x', show: (f) => f.mode === 'shear' || f.mode === 'bend', tip: 'shear: displacement grows along this axis. bend: the body curls toward +this axis' },
      { k: 'amount', kind: 'num', def: '0.3', show: (f) => ['shear', 'twist', 'taper', 'bend'].includes(f.mode), tip: 'shear: mm of slide per mm (0.3 ≈ 17°). twist: total degrees end to end. taper: scale at the far end (0.5 = half). bend: total arc degrees' },
      { k: 'center', kind: 'vec3', def: V3(0, 0, 0), show: (f) => f.mode !== 'move', tip: 'Pivot / origin of the deformation' },
      { k: 'refine', kind: 'num', def: '1.5', show: (f) => ['twist', 'taper', 'bend'].includes(f.mode), tip: 'Max edge length (mm) before bending; smaller = smoother and heavier' },
    ],
  },
  split: {
    label: 'Split', icon: '⫽', place: false, noCommon: true,
    desc: 'Cut a body in two with an axis-aligned plane. keeps one side in "body" and moves the other into the body named "other". Use for lid/base.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'body', kind: 'text', def: 'Body' },
      { k: 'axis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'z' },
      { k: 'offset', kind: 'num', def: '10', tip: 'Plane position along the axis' },
      { k: 'keep', kind: 'enum', opts: ['below', 'above'], def: 'below', tip: 'Which side stays in "body"' },
      { k: 'other', kind: 'text', def: 'Lid', tip: 'Body name for the other half (blank = discard)' },
    ],
  },
};

// ORGANIC BEGIN: feature types of the organic toolkit (src/organic-types.js); the ops are in applyOps below
Object.assign(TYPES, ORGANIC_TYPES);
Object.assign(TYPES, MEANING_TYPES); // E7 (src/meaning-types.js)
// ORGANIC END
const HEAD_POS = { k: 'pos', kind: 'vec3', def: V3(0, 0, 0), tip: 'Start point (mm)' };
markUnits(TYPES, [...PLACE, ...COMMON_TAIL, HEAD_POS]); // which numbers are lengths and which are angles (src/field-units.js)

// Feature types contributed by extension packages. Key: "<packageId>/<typeId>". They are recipes: the package's `expand`
// returns built-in feature specs and the kernel builds those (see src/ext/resolve.js); a package never produces geometry.
const EXT_TYPES = {};
export const isExtType = (type) => typeof type === 'string' && type.includes('/');
export function registerExtTypes(extId, defs) {
  unregisterExtTypes(extId);
  for (const d of defs || []) EXT_TYPES[`${extId}/${d.id}`] = { label: d.label, icon: d.icon || '◇', desc: d.desc || '', ext: extId, local: d.id, frame: d.frame === 'enclosure' ? 'enclosure' : null, fields: d.fields.map((f) => ({ ...f, unit: unitFromTip(f), def: f.def ?? (f.kind === 'vec3' ? V3(0, 0, 0) : f.kind === 'num' ? '0' : f.kind === 'enum' ? (f.opts || [''])[0] : '') })) };
}
export function unregisterExtTypes(extId) { for (const k of Object.keys(EXT_TYPES)) if (EXT_TYPES[k].ext === extId) delete EXT_TYPES[k]; }
export const extTypes = () => ({ ...EXT_TYPES });
/** Definition of any feature type, built in or from a package. null when the type is unknown (package not installed). */
export const typeDef = (type) => TYPES[type] || EXT_TYPES[type] || null;

export function fieldsFor(type) {
  if (EXT_TYPES[type]) return COMMON_HEAD.concat(EXT_TYPES[type].fields);
  const T = TYPES[type];
  if (!T) return [];
  if (T.noCommon) return T.fields;
  const head = T.dirBased
    ? [...COMMON_HEAD, HEAD_POS]
    : COMMON_HEAD;
  const mid = T.place ? [...T.fields, ...PLACE] : T.fields;
  const withPos = head.concat(mid);
  return withPos.concat(COMMON_TAIL);
}

const ID_CHARS = '0123456789abcdefghjkmnpqrstvwxyz'; // no i, l, o or u to misread, as in packages/doc/src/ids.js
/** The id of a new step: random and long enough (60 bits) that two sessions, or two copies of a project, never make the same one. */
export function newId() { return 'f' + [...globalThis.crypto.getRandomValues(new Uint8Array(12))].map((b) => ID_CHARS[b & 31]).join(''); }
/** Steps that share an id (older files could hold some): the first keeps it, because everything that looks a step up by id finds that one, and the others get their own. */
function ownIds(features) { const seen = new Set(); for (const f of features) { if (typeof f.id !== 'string' || !f.id || seen.has(f.id)) f.id = newId(); seen.add(f.id); } }

export function defaultFeature(type, over = {}) {
  const T = typeDef(type);
  if (!T) throw new Error('unknown feature type ' + type);
  const f = { id: newId(), type, suppressed: false, locked: false };
  if (T.ext) f.ext = T.ext;
  for (const fd of fieldsFor(type)) f[fd.k] = fd.kind === 'json' || fd.kind === 'pts' ? clone(fd.def) : Array.isArray(fd.def) ? [...fd.def] : fd.def;
  if (T.defOp) f.op = T.defOp;
  if (!f.name) f.name = T.label;
  return Object.assign(f, over);
}

export const KERNELS = ['manifold', 'occt'];
export const DOC_VERSION = 3;

/**
 * The PCB block (document v3): what the enclosure template reads. Coordinates are millimetres in the template frame
 * (x = length with the front at -x, y = up, z = width).
 *   components[]  { name, kind:'box'|'cylinder', box:[x0,x1,y0,y1,z0,z1] | cyl:{axis,a0,a1,c:[u,v],r}, role, clearance:'tight'|'normal'|'loose',
 *                   sensitive, emitter:{direction:[x,y,z], beamR, reach}, insert:'rear'|'bottom'|null, cradle:{t,rear,downTo,upTo,zExtra},
 *                   edgeSlot:{y:[y0,y1],depth}, wall:{extra,minY}|null, exposed:{dir,label}, paddle:{shrink,label}, locked,
 *                   mass_g (grams, optional: A6 lumped mass), stiffness:'rigid'|'compliant'|'flexible' (optional), shock_limit_g (optional: the part's rated shock, g; A6d) }
 *   cutouts[]     { name, shape:'box', box } | { name, shape:'cylinder', axis, center:[x,y,z], r, length }
 *   supports[]    { name, box }   solid ribs/blocks added to the cradles
 *   keep[]        { name, source:<asset id>, part:{bbox}, boxes:[[x0,x1,y0,y1,z0,z1]] }  regions kept from an imported original solid
 *   board         { outline:[[x,z]...], thickness }  informational
 */
export function emptyPcb() { return { name: '', board: null, components: [], cutouts: [], supports: [], keep: [] }; }

/** Analysis setup stored in the document (docs/EXTENSIONS_SPEC.md section 3): custom materials and the loads and conditions. Results are never stored. */
export function emptyAnalysis() { return { materials: [], conditions: defaultConditions() }; }

export function emptyProject() {
  return {
    v: DOC_VERSION, name: 'Untitled', params: [], features: [], assets: {}, bodies: {}, pcb: emptyPcb(),
    settings: { detail: 48, density: DEFAULT_DENSITY, printVolume: bedSize(), kernel: 'manifold' },
    extensions: [], ext: {}, analysis: emptyAnalysis(), joints: [],
  };
}

export const clone = (p) => JSON.parse(JSON.stringify(p));

/** Bring any saved project (v1, v2, v3) up to the current document version. Never mutates its input. */
export function migrate(p) {
  const out = Object.assign(emptyProject(), clone(p || {}));
  out.settings = Object.assign({ detail: 48, density: DEFAULT_DENSITY, printVolume: bedSize(), kernel: 'manifold' }, out.settings || {});
  if (!KERNELS.includes(out.settings.kernel)) out.settings.kernel = 'manifold';
  out.pcb = Object.assign(emptyPcb(), out.pcb || {});
  for (const k of ['params', 'features']) out[k] = Array.isArray(out[k]) ? out[k].filter((x) => x && typeof x === 'object') : []; // a damaged file must not keep the app from starting
  ownIds(out.features);
  for (const k of ['bodies', 'assets']) if (!out[k] || typeof out[k] !== 'object' || Array.isArray(out[k])) out[k] = {};
  const drawn = new Set(); for (const f of out.features) if (f.type === 'sketch') { if (drawn.has(f.name)) f.name = freshName(out, f.name || 'Sketch'); drawn.add(f.name); } // two sketches with one name: the first is the one in use, so the others get their own
  if (!Array.isArray(out.extensions)) out.extensions = [];
  if (!out.ext || typeof out.ext !== 'object' || Array.isArray(out.ext)) out.ext = {};
  const an = out.analysis && typeof out.analysis === 'object' && !Array.isArray(out.analysis) ? out.analysis : {};
  out.joints = Array.isArray(out.joints) ? out.joints : [];
  if (out.risk !== undefined) { try { validateRiskLog(out.risk); } catch (_) { delete out.risk; } } // the A6e per-flag history: kept only when it is valid, never repaired
  out.analysis = { materials: Array.isArray(an.materials) ? an.materials : [], conditions: Object.assign(defaultConditions(), an.conditions || {}) };
  out.analysis.conditions.ambient = Object.assign(defaultConditions().ambient, out.analysis.conditions.ambient || {});
  out.v = DOC_VERSION;
  return out;
}

export const usesOcct = (P) => P?.settings?.kernel === 'occt';
export const needsOcct = (P) => (P.features || []).some((f) => !f.suppressed && TYPES[f.type]?.occt);

// ───────────────────────── Enclosure wizard ─────────────────────────

/** What design_enclosure reads; a model that sends anything else is told. */
const DESIGN_FIELDS = ['style', 'fit', 'wall', 'clearance', 'textureDensity', 'orient', 'retag', 'fastener', 'cap', 'screws', 'power_W', 'compact', 'step', 'architecture', 'vents', 'vents_on', 'natural', 'limit'];
export const WIZARD_DEFAULTS = {
  pcbL: 60, pcbW: 40, pcbT: 1.6, clr: 0.6, wall: 2, floor: 2, lidT: 2, cornerR: 3,
  innerH: 14, standoffH: 4, standoffD: 6, screwD: 2.5, holeInset: 3.5, lipH: 2.5, lipTol: 0.25, lipW: 1.6,
  ports: [{ name: 'USB-C', side: '-y', along: 0, z: 2, w: 9.5, h: 3.4 }],
};

/**
 * A plain box and lid. Throws, with the reason, on sizes that cannot make one that closes (box-lid.js wizardProblems says all of them).
 * o.board: 'given' (a board of a stated size, the default), 'follows' (its size is only what fits the box) or 'none' (the box holds loose things: no posts, no board drawn).
 * o.boardH: how high that board is with its parts on, where that was said; the reference is then drawn as high, so the lid is checked against it.
 * Of a board nobody gave, pcbL and pcbW carry `follows`, the size that was stated: 'outside' (the default) or 'inside' (o.follows). The box may then be made smaller than they say.
 */
export function wizardProject(o = {}) {
  const w = { ...WIZARD_DEFAULTS, ...o, ...(o.board === 'none' ? { standoffH: 0 } : {}) }, loose = w.board === 'none', free = loose || w.board === 'follows' ? { follows: o.follows || 'outside' } : {};
  const wrong = wizardProblems(w); if (wrong.length) throw new Error(wrong[0].text);
  const P = emptyProject();
  P.name = o.name || 'Enclosure';
  P.params = [
    { name: 'pcbL', expr: String(w.pcbL), ...free }, { name: 'pcbW', expr: String(w.pcbW), ...free }, { name: 'pcbT', expr: String(w.pcbT) }, ...(w.boardH > 0 ? [{ name: 'boardH', expr: String(w.boardH) }] : []),
    { name: 'clr', expr: String(w.clr) }, { name: 'wall', expr: String(w.wall) }, { name: 'floorT', expr: String(w.floor) },
    { name: 'lidT', expr: String(w.lidT) }, { name: 'cornerR', expr: String(w.cornerR) },
    { name: 'innerH', expr: String(w.innerH) }, { name: 'standoffH', expr: String(w.standoffH) },
    { name: 'standoffD', expr: String(w.standoffD) }, { name: 'screwD', expr: String(w.screwD) },
    { name: 'holeInset', expr: String(w.holeInset) }, { name: 'lipH', expr: String(w.lipH) }, { name: 'lipTol', expr: String(w.lipTol) }, { name: 'lipW', expr: String(w.lipW) },
    { name: 'inL', expr: 'pcbL + 2*clr' }, { name: 'inW', expr: 'pcbW + 2*clr' },
    { name: 'outL', expr: 'inL + 2*wall' }, { name: 'outW', expr: 'inW + 2*wall' },
    { name: 'baseH', expr: 'floorT + innerH' }, { name: 'lidGap', expr: String(Math.max(8, w.lipH + 4)) },
  ];
  const F = [];
  F.push(defaultFeature('shell_box', {
    name: 'Base shell', body: 'Base', op: 'add', size: ['outL', 'outW', 'baseH'], wall: 'wall', floor: 'floorT', radius: 'cornerR', top: 'open',
  }));
  // a lip or standoffs of 0 mm: the step is there, switched off, so nothing fails and it can be switched on once the size is set
  const offAt0 = (v) => (+v === 0 ? { suppressed: true } : {});
  F.push(defaultFeature('standoff', {
    ...offAt0(w.standoffH), name: 'PCB standoffs', body: 'Base', op: 'add', d: 'standoffD', h: 'standoffH', holeD: 'screwD', holeDepth: 'standoffH',
    pos: ['pcbL/2 - holeInset', 'pcbW/2 - holeInset', 'floorT'], dir: '+z', mirror: 'xy',
  }));
  // Lid: plate + lip, a rim that drops into the cavity along its walls, so the height inside is free up to the plate. Drawn lidGap above the base so both are visible; the checks shut it (box-lid.js).
  F.push(defaultFeature('box', {
    name: 'Lid plate', body: 'Lid', op: 'add', size: ['outL', 'outW', 'lidT'], radius: 'cornerR', edges: 'vertical', anchor: 'bottom', pos: ['0', '0', 'baseH + lidGap'],
  }));
  F.push(defaultFeature('shell_box', {
    ...offAt0(w.lipH), name: 'Lid lip', body: 'Lid', op: 'add', size: ['inL - 2*lipTol', 'inW - 2*lipTol', 'lipH'], wall: 'min(lipW, inL/4, inW/4)', floor: '0', radius: 'max(cornerR - wall, 0.5)', top: 'open', pos: ['0', '0', 'baseH + lidGap - lipH'],
  }));
  F.push(defaultFeature('box', {
    ...(loose ? { suppressed: true } : {}), name: 'PCB (reference)', body: 'PCB', op: 'ref', size: ['pcbL', 'pcbW', w.boardH > 0 ? 'boardH' : 'pcbT'], anchor: 'bottom', pos: ['0', '0', 'floorT + standoffH'],
  }));
  for (const port of w.ports || []) {
    const side = port.side || '-y';
    const horiz = side === '+x' || side === '-x';
    const sign = side[0] === '-' ? -1 : 1;
    const z = `floorT + standoffH + pcbT + ${port.z ?? 0} + ${port.h ?? 3}/2`;
    const edge = horiz ? `${sign}*outL/2` : `${sign}*outW/2`;
    const along = String(port.along ?? 0);
    F.push(defaultFeature('box', {
      name: port.name || 'Port', body: '*', op: 'cut',
      size: horiz ? [PORT_CUT, String(port.w ?? 9), String(port.h ?? 3)] : [String(port.w ?? 9), PORT_CUT, String(port.h ?? 3)],
      anchor: 'center', pos: horiz ? [edge, along, z] : [along, edge, z],
    }));
    if (needsNotch(w, port)) F.push(defaultFeature('box', notchFields(port, z))); // the closed lid's lip would cover the top of it
  }
  P.features = F;
  return P;
}

// ───────────────────────── Op application ─────────────────────────

const isNum = (s) => s !== '' && s != null;

export function normalizeFeatureFields(f) {
  // Coerce numbers to strings and validate syntax of expression fields.
  const out = {};
  for (const fd of fieldsFor(f.type)) {
    if (!(fd.k in f)) continue;
    let v = f[fd.k];
    if (fd.kind === 'num') {
      if (typeof v === 'number') v = String(v);
      if (typeof v !== 'string') throw new Error(`${f.type}.${fd.k} must be a number or expression`);
      if (v !== '' || !fd.opt) checkSyntax(v === '' && !fd.opt ? '0' : v);
    } else if (fd.kind === 'vec3') {
      if (!Array.isArray(v) || v.length !== 3) throw new Error(`${f.type}.${fd.k} must be an array of 3`);
      v = v.map((x) => (typeof x === 'number' ? String(x) : x));
      v.forEach((x) => { if (typeof x !== 'string') throw new Error(`${f.type}.${fd.k} entries must be numbers/expressions`); checkSyntax(x); });
    } else if (fd.kind === 'enum') {
      v = String(v ?? '');
      if (!fd.opts.includes(v)) throw new Error(`${f.type}.${fd.k} must be one of ${fd.opts.map((o) => `"${o}"`).join(', ')}`);
    } else if (fd.kind === 'pts') {
      if (!Array.isArray(v) || v.length > 500) throw new Error(`${f.type}.${fd.k} must be a list of [x, y] points (500 at most)`);
      v = v.map((p, i) => {
        if (!Array.isArray(p) || p.length < 2 || p.length > 3) throw new Error(`${f.type}.${fd.k}[${i}] must be [x, y] or [x, y, bulge]`);
        return p.map((x) => { const t = typeof x === 'number' ? String(x) : x; if (typeof t !== 'string') throw new Error(`${f.type}.${fd.k}[${i}] entries must be numbers/expressions`); checkSyntax(t === '' ? '0' : t); return t; });
      });
    } else if (fd.kind === 'json') {
      if (v == null || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${f.type}.${fd.k} must be an object`);
      v = clone(v);
    } else if (fd.kind === 'text') v = String(v ?? '');
    out[fd.k] = v;
  }
  if (ORGANIC_TYPES[f.type]) validateOrganic(f.type, out); // ORGANIC
  return out;
}

export function validateComponent(c) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (c.kind === 'cylinder') {
    const y = c.cyl;
    if (!y || !['x', 'y', 'z'].includes(y.axis || 'x') || ![y.a0, y.a1, y.r].every(num) || !Array.isArray(y.c) || !y.c.every(num)) throw new Error(`pcb component "${c.name}": cylinder needs cyl {axis,a0,a1,c:[u,v],r} as numbers`);
  } else {
    if (c.kind && c.kind !== 'box') throw new Error(`pcb component "${c.name}": kind must be box or cylinder`);
    if (!Array.isArray(c.box) || c.box.length !== 6 || !c.box.every(num)) throw new Error(`pcb component "${c.name}": box must be [x0,x1,y0,y1,z0,z1] numbers`);
  }
  // A6 shared pieces: the mass of the part (grams; Structural applies it as a lumped mass on the faces the part bears on) and an optional stiffness class
  if (c.mass_g != null && !(num(c.mass_g) && c.mass_g >= 0 && c.mass_g <= 1e5)) throw new Error(`pcb component "${c.name}": mass_g must be a number of grams from 0 to 100000`);
  if (c.stiffness != null && !COMPONENT_STIFFNESS.includes(c.stiffness)) throw new Error(`pcb component "${c.name}": stiffness must be one of ${COMPONENT_STIFFNESS.join(', ')}`);
  // A6d: the part's own rated shock (g, from its datasheet): the Shock analysis compares the peak acceleration at the part with it; no value is a data-gap flag, never a default
  if (c.shock_limit_g != null && !(num(c.shock_limit_g) && c.shock_limit_g > 0 && c.shock_limit_g <= 1e6)) throw new Error(`pcb component "${c.name}": shock_limit_g must be a number of g from above 0 to 1000000`);
}
/** Stiffness class of a part on the board: used by the modal analysis (A6c); Structural treats every part as a lumped mass with no stiffness. */
export const COMPONENT_STIFFNESS = ['rigid', 'compliant', 'flexible'];

export const bodyLocked = (P, b) => !!(P.bodies && P.bodies[b] && P.bodies[b].locked);
export const featureLocked = (P, f) => !!f.locked || (f.body !== '*' && bodyLocked(P, f.body));
export { drivers };
/** The locked features whose size a parameter sets. A lock on the shape would mean little if a parameter could still change it. */
export const lockedUsers = (P, name) => (P.features || []).filter((f) => featureLocked(P, f) && drivers(P, f).has(name));
const guardParam = (P, name, verb) => { const by = lockedUsers(P, name); if (by.length) throw new Error(`parameter "${name}" sets the size of ${by.slice(0, 3).map((f) => `"${f.name}"`).join(', ')}, locked by the user — cannot ${verb} it. Tell the user it needs unlocking.`); };
// The fields that hold expressions; the rest of a feature (names, choices, words) is never read as one.
const inExprs = (P, f, fn, name = '') => {
  const deep = (v, k = '') => (typeof v === 'string' ? (/^(?:id|name|type|kind|mode|shape|ease|note|plane)$/.test(k) ? v : fn(v)) : Array.isArray(v) ? v.map((x) => deep(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([q, x]) => [q, deep(x, q)])) : v);
  for (const fd of fieldsFor(f.type)) if (fd.k in f && (['num', 'vec3', 'pts', 'json'].includes(fd.kind) || fd.kind === 'text' && fd.unit !== undefined && !/^[st]$/.test(name))) f[fd.k] = deep(f[fd.k], fd.k);
};
const wordOf = (name) => new RegExp(`(?<![\\w.])${name}(?!\\w)`, 'g');
/** What is sized by a parameter: [{ kind: 'step' | 'param', name }], the steps in order, then the other parameters. */
export function paramUses(P, name) {
  const re = wordOf(name), out = [], has = (t) => { re.lastIndex = 0; return re.test(t); };
  for (const f of P.features || []) { let hit = false; inExprs(P, clone(f), (t) => { hit = hit || has(t); return t; }, name); if (hit) out.push({ kind: 'step', name: f.name || f.type }); }
  for (const p of P.params || []) if (p.name !== name && has(String(p.expr))) out.push({ kind: 'param', name: p.name });
  return out;
}
export const usesText = (l) => `${l.slice(0, 3).map((x) => `"${x.name}"`).join(', ')}${l.length > 3 ? ` and ${l.length - 3} more` : ''}`;
function inlineParam(P, name, v) {
  const n = +v.toFixed(6), re = wordOf(name), put = (t) => (t.trim() === name ? String(n) : t.replace(re, n < 0 ? `(${n})` : String(n)));
  for (const f of P.features) inExprs(P, f, put, name); for (const p of P.params) if (p.name !== name) p.expr = put(String(p.expr));
}
function guard(P, f, verb) {
  if (featureLocked(P, f)) throw new Error(`"${f.name}" is locked by the user (${f.locked ? 'feature' : 'body ' + f.body} lock) — cannot ${verb} it. Tell the user it needs unlocking.`);
}
function guardBody(P, body, op) {
  if (op === 'ref') return;
  const targets = body === '*' ? Object.keys(P.bodies || {}) : [body];
  for (const b of targets) if (bodyLocked(P, b)) throw new Error(`body "${b}" is locked by the user — cannot change it`);
}
function findFeature(P, ref) {
  return P.features.find((x) => x.id === ref) || P.features.find((x) => x.name === ref);
}

/**
 * Apply ops to a CLONE of the project. Returns {project, log}. Throws on invalid ops.
 * opts.actor: who is asking. 'ai' (the default, the most restricted), 'user' or 'ext' (opts.extId = the package). Only the user
 * can change which extensions are installed or enabled; a package can only write its own `ext[<id>]` storage; the AI neither.
 */
export function applyOps(project, ops, opts = {}) {
  const actor = opts.actor || 'ai';
  let P = clone(project);
  const log = [], box = boxFollower(featureLocked);
  for (const op of ops) {
    const inner = op.op === 'set_param' && !(P.params.find((p) => p.name === op.name) || {}).locked ? boxSizeOps(P, op.name, op.expr) : null; // the outside of the plain box is its room inside and its walls: the lid and its lip follow that
    if (inner) { box.before(P, {}); const r = applyOps(P, inner, opts); P = r.project; log.push(...r.log); continue; }
    box.before(P, op);
    const held = op.op === 'rename_body' ? null : lockedShapes(P); // what the locks hold, checked again after the op
    const facesBefore = /^(?:update_feature|set_part_clearance|apply_style|remove_style|apply_template|remove_template|set_param|set_port)$/.test(op.op) ? caseFaces(P) : null; // these can move a face of the case too (a design and the section table see to it themselves)
    switch (op.op) {
      case 'set_param': {
        const bad = paramNameTrouble(op.name); if (bad) throw new Error(bad);
        const expr = typeof op.expr === 'number' ? String(op.expr) : String(op.expr);
        checkSyntax(expr);
        const ex = P.params.find((p) => p.name === op.name);
        if (ex && ex.locked) throw new Error(`parameter "${op.name}" is locked by the user`);
        if (ex && ex.expr !== expr) guardParam(P, op.name, 'change');
        if (ex) { log.push(`~ ${op.name}: ${ex.expr} → ${expr}`); ex.expr = expr; }
        else { P.params.push({ name: op.name, expr }); log.push(`+ param ${op.name} = ${expr}`); }
        const par = P.params.find((p) => p.name === op.name); if (/^(?:outside|inside)$/.test(op.follows)) par.follows = op.follows; else delete par.follows; // a size somebody sets is given; only the box's own words let it follow (wizardProject)
        break;
      }
      case 'remove_param': {
        const i = P.params.findIndex((p) => p.name === op.name);
        if (i < 0) throw new Error(`no parameter "${op.name}"`);
        if (P.params[i].locked) throw new Error(`parameter "${op.name}" is locked by the user`);
        guardParam(P, op.name, 'remove');
        const uses = paramUses(P, op.name); let left = '';
        if (uses.length) { // what is sized by it keeps the size it has: the name is replaced by its value, never left dangling
          let v; try { v = makeScope(P.params).ev(op.name); } catch (e) { v = NaN; }
          if (!Number.isFinite(v)) throw new Error(`"${op.name}" is used by ${usesText(uses)} and has no value of its own to leave there: give it one first`);
          inlineParam(P, op.name, v); left = `: ${usesText(uses)} ${uses.length > 1 ? 'keep' : 'keeps'} its value, ${+v.toFixed(4)}`;
        }
        P.params.splice(P.params.findIndex((p) => p.name === op.name), 1); log.push(`− param ${op.name}${left}`); break;
      }
      case 'add_feature': {
        const spec = op.feature || {};
        if (!typeDef(spec.type)) throw new Error(isExtType(spec.type) ? `feature type "${spec.type}" needs an extension that is not installed` : `unknown feature type "${spec.type}"`);
        const f = defaultFeature(spec.type);
        const fields = normalizeFeatureFields({ ...spec, type: spec.type });
        Object.assign(f, fields);
        if (spec.suppressed) f.suppressed = true;
        guardBody(P, f.body, f.op);
        for (const b of extraBodies(f)) guardBody(P, b, 'add');
        if (!fields.name) f.name = f.type === 'sketch' ? freshName(P, 'Sketch') : typeDef(spec.type).label;
        else if (f.type === 'sketch') checkSketchName(P, f.name);
        const idx = Number.isInteger(op.index) ? Math.max(0, Math.min(P.features.length, op.index)) : P.features.length;
        P.features.splice(idx, 0, f); rememberFace(P, f);
        log.push(`+ ${f.type} "${f.name}"`);
        break;
      }
      case 'update_feature': {
        const f = findFeature(P, op.id);
        if (!f) throw new Error(`no feature "${op.id}"`);
        guard(P, f, 'edit'); const tableWas = JSON.stringify(f.spec && f.spec.stations);
        if (op.set && 'body' in op.set) guardBody(P, String(op.set.body), f.op);
        if (op.set) for (const b of extraBodies({ ...f, ...op.set })) guardBody(P, b, 'add');
        const merged = normalizeFeatureFields({ ...f, ...(op.set || {}), type: f.type });
        const changed = Object.keys(op.set || {}).filter((k) => k in merged);
        const bad = Object.keys(op.set || {}).filter((k) => !(k in merged) && k !== 'suppressed');
        if (bad.length) throw new Error(`feature "${f.name}" (${f.type}) has no field(s): ${bad.join(', ')}`);
        for (const k of changed) if (k === 'name') renameStep(P, f, merged.name); else f[k] = merged[k];
        if (f.on && changed.some((k) => /^(?:pos|dir|body)$/.test(k))) rereadFace(P, f, !changed.includes('dir') && !changed.includes('body')); // moved by hand: it may be on another side now
        if ('suppressed' in (op.set || {})) f.suppressed = !!op.set.suppressed;
        if (f.type === 'enclosure' && changed.includes('cap') && f.spec && f.spec.compact) { // screws or none is more than a word: their holes are in the table of the case
          const id = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop(); if (id && f.cap !== 'none') { const d = designEnclosure(P, id, { cap: f.cap }); P = d.project; log.push(...refitLog(d)); }
        }
        if (f.type === 'enclosure' && changed.includes('spec') && f.spec && JSON.stringify(f.spec.stations) !== tableWas) f.spec.stationsEdited = true;
        log.push(`~ "${f.name}": ${[...changed, ...('suppressed' in (op.set || {}) ? ['suppressed'] : [])].join(', ')}`);
        break;
      }
      case 'retype_feature': { log.push(retypeHole(P, op, { findFeature, guard, normalizeFeatureFields, defaultFeature })); break; } // HOLES: hole <-> rect hole <-> slot
      case 'remove_feature': {
        const f = findFeature(P, op.id);
        if (!f) throw new Error(`no feature "${op.id}"`);
        guard(P, f, 'remove');
        P.features.splice(P.features.indexOf(f), 1); log.push(`− ${f.type} "${f.name}"`); break;
      }
      case 'move_feature': {
        const f = findFeature(P, op.id);
        if (!f) throw new Error(`no feature "${op.id}"`);
        guard(P, f, 'reorder');
        P.features.splice(P.features.indexOf(f), 1);
        P.features.splice(Math.max(0, Math.min(P.features.length, op.index | 0)), 0, f);
        log.push(`↕ "${f.name}"`); break;
      }
      case 'set_setting': {
        if (op.key === 'kernel') {
          if (!KERNELS.includes(op.value)) throw new Error(`kernel must be one of ${KERNELS.join(', ')}`);
          P.settings.kernel = op.value; log.push(`~ kernel = ${op.value}`); break;
        }
        if (!['detail', 'density', 'connectorDepth'].includes(op.key)) throw new Error(`unknown setting "${op.key}"`);
        const v = Number(op.value);
        if (!Number.isFinite(v)) throw new Error('setting value must be a number');
        if (op.key === 'density' && !(v > 0)) throw new Error('density must be more than 0 g/cm³');
        if (op.key === 'connectorDepth' && !(v >= 1 && v <= 60)) throw new Error('connectorDepth must be 1 to 60 mm');
        P.settings[op.key] = op.key === 'detail' ? Math.max(8, Math.min(160, Math.round(v))) : v;
        log.push(`~ ${op.key} = ${P.settings[op.key]}`); break;
      }
      case 'keep_from': { // keep a region of the original case (src/keep-region.js); locked by default
        const f = defaultFeature('keep_from', keepFeatureFields(P, op));
        guardBody(P, f.body, 'add'); P.features.push(f); log.push(`+ keep_from "${f.name}"`); break;
      }
      case 'set_enclosure_stations': { log.push(...setStations(P, op, (x) => featureLocked(P, x))); break; } // the cross-section table (src/enclosure-stations.js)
      case 'design_enclosure': {
        // one op for "design an enclosure around the imported board": orient, tag, keep-outs, the enclosure feature, optional board heat
        if (P.features.some((f) => f.type === 'enclosure' && featureLocked(P, f))) throw new Error('the enclosure is locked by the user');
        const { asset, ...opts } = op, odd = actor === 'ai' ? Object.keys(opts).filter((k) => k !== 'op' && !DESIGN_FIELDS.includes(k)) : []; if (odd.length) throw new Error(`design_enclosure has no field ${odd.map((k) => `"${k}"`).join(', ')}; an outer size is set with set_enclosure_stations`); // never dropped in silence: the answer would claim it
        const d = designEnclosure(P, asset, opts); P = d.project; log.push(...d.log.map((l) => '~ ' + l)); break;
      }
      case 'set_pcb_component': {
        const c = op.component || {};
        validateComponent(c);
        P.pcb = Object.assign(emptyPcb(), P.pcb || {});
        const i = P.pcb.components.findIndex((x) => x.name === c.name);
        if (i < 0 && !/^[A-Za-z_][\w -]*$/.test(c.name || '')) throw new Error('pcb component needs a name'); // one made from a part keeps the name the part gave it, also when that starts with a digit
        if (i >= 0 && P.pcb.components[i].locked) throw new Error(`pcb component "${c.name}" is locked by the user`);
        if (i >= 0) { P.pcb.components[i] = overwriteComponent(P.pcb.components[i], c); log.push(`~ pcb component "${c.name}"`); } else { P.pcb.components.push(c); log.push(`+ pcb component "${c.name}"`); }
        break;
      }
      case 'remove_pcb_component': {
        P.pcb = Object.assign(emptyPcb(), P.pcb || {});
        const i = P.pcb.components.findIndex((x) => x.name === op.name);
        if (i < 0) throw new Error(`no pcb component "${op.name}"`);
        if (P.pcb.components[i].locked) throw new Error(`pcb component "${op.name}" is locked by the user`);
        const out = leaveOut(P, P.pcb.components[i]); if (out) { log.push(...out); break; } // made from a part of the board: a later design would make it again
        P.pcb.components.splice(i, 1); log.push(`− pcb component "${op.name}"`); break;
      }
      case 'set_port': { log.push(...setPort(P, op)); break; } // one connector opening: size, shift, remove (stored in pcb.portOverrides, kept by design_enclosure)
      case 'set_part_clearance': { // extra room around one part (pcb.partClearance). A case made round an imported board is fitted again as it was designed: its screws, snaps, rails and size level are worked out with the room in
        const cp = ((P.pcb || {}).components || []).find((c) => c.name === op.part), ef = P.features.find((f) => f.type === 'enclosure'), id = ef && cp && P.assets && P.assets[cp.source] && P.assets[cp.source].kind === 'assembly' ? cp.source : null;
        const did = setPartClearance(P, op, { refit: !id }); log.push(...did); if (id && did.length) { const d = designEnclosure(P, id, {}); P = d.project; log.push(...refitLog(d)); } break;
      }
      case 'set_part_shapes': {
        // E5: keep-outs from the parts' boxes (the fast default) or from their real shapes (outline keep-outs, exact checks on the parts' own solids).
        // The keep-outs are made again from the tags; an enclosure is fitted again with the same settings (as a button cap does).
        if (!['box', 'real'].includes(op.mode)) throw new Error('mode must be "box" or "real"');
        P.pcb = Object.assign(emptyPcb(), P.pcb || {});
        const was = P.pcb.partShapes === 'real' ? 'real' : 'box';
        if (op.mode === 'box') delete P.pcb.partShapes; else P.pcb.partShapes = 'real';
        log.push(`~ part shapes: ${op.mode === 'real' ? 'real (outline keep-outs, checks on the parts\' own solids)' : 'boxes'}`);
        if (was === op.mode) break;
        const srcs = [...new Set((P.pcb.components || []).map((c) => c.source).filter((id) => P.assets?.[id]?.kind === 'assembly'))];
        const ef = P.features.find((f) => f.type === 'enclosure');
        for (const id of srcs) {
          if (ef && featureLocked(P, ef)) { log.push('! the enclosure is locked, so it was not fitted again'); break; }
          if (ef) { const d = designEnclosure(P, id, {}); P = d.project; log.push('~ the enclosure was fitted again round the parts as they are kept out now', ...refitLog(d)); }
          else P = pcbFromTags(P, id, { addFeature: false }).project;
        }
        break;
      }
      case 'set_part_type': case 'add_button': case 'add_light_pipe': case 'add_text': {
        log.push(...meaningOp(P, op, { defaultFeature, normalizeFeatureFields, featureLocked, guardBody, actor })); // E7: what a part is, and the features that follow (src/meaning-types.js)
        // a cap or pipe over a part that has an opening (a device part that sticks out): the enclosure is fitted again with that part inside, so the
        // wall closes over it for the cap or pipe to go through (src/assembly-design.js `covered`); same settings, same later features
        const cp = (op.op === 'add_button' || op.op === 'add_light_pipe') && (P.pcb?.components || []).find((c) => c.name === op.part);
        if (cp && (cp.opening || cp.stick) && cp.source && P.assets?.[cp.source]?.kind === 'assembly') {
          const ef = P.features.find((f) => f.type === 'enclosure');
          if (ef && featureLocked(P, ef)) log.push(`! ${cp.name} still has its opening: the enclosure is locked, so it was not fitted again`);
          else { const d = designEnclosure(P, cp.source, {}); P = d.project; log.push(`~ ${cp.name} now stays inside under the ${op.op === 'add_button' ? 'button cap' : 'light pipe'}: the enclosure was fitted again round it`, ...refitLog(d)); }
        }
        break;
      }
      case 'apply_template': case 'remove_template': case 'apply_style': case 'remove_style': { log.push(...templateOp(P, op, { defaultFeature, normalizeFeatureFields, featureLocked, guardBody, typeDef })); break; } // E8: mounts and style packs from extensions (src/ext/templates.js)
      case 'ext_set': {
        if (actor === 'ai') throw new Error('ext_set is not available to the AI');
        if (actor === 'ext' && op.id !== opts.extId) throw new Error(`a package may only write its own storage ("${opts.extId}")`);
        if (!/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(op.id || '')) throw new Error('ext_set needs an extension id');
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(op.key || '')) throw new Error('ext_set needs a key');
        P.ext = P.ext || {}; P.ext[op.id] = P.ext[op.id] || {};
        if (op.value === undefined) delete P.ext[op.id][op.key]; else P.ext[op.id][op.key] = JSON.parse(JSON.stringify(op.value));
        log.push(`~ ${op.id} data "${op.key}"`); break;
      }
      case 'rename_body': {
        // every field that names the body follows (src/bodies.js); a feature or joint lock guards its shape and sizes, which do not change here
        const to = String(op.to ?? op.name ?? '').trim(), from = String(op.body ?? '');
        guardBody(P, from, 'add'); if (bodyLocked(P, to)) throw new Error(`body "${to}" is locked by the user — cannot reuse its name`);
        const did = renameBodyIn(P, from, to);
        log.push(`~ body ${from} → ${to}${did.length ? `: ${did.join(', ')}` : ''}`); break;
      }
      case 'set_body_color': { // how a body is drawn; it has no part in the shape or an analysis
        if (!bodyNames(P).has(op.body)) throw new Error(`no body "${op.body}"`);
        guardBody(P, op.body, 'add');
        if (!/^#[0-9a-f]{6}$/i.test(op.color || '')) throw new Error('color must look like #rrggbb');
        P.bodies = P.bodies || {}; P.bodies[op.body] = { ...(P.bodies[op.body] || {}), color: op.color.toLowerCase() }; log.push(`~ ${op.body}: colour ${op.color.toLowerCase()}`); break;
      }
      case 'set_body_material': {
        if (!bodyNames(P).has(op.body)) throw new Error(`no body "${op.body}"`);
        guardBody(P, op.body, 'add');
        P.bodies = P.bodies || {}; P.bodies[op.body] = P.bodies[op.body] || {};
        if (op.material === null || op.material === undefined) { delete P.bodies[op.body].material; log.push(`~ ${op.body}: material cleared`); break; }
        if (!allMaterials(P).has(op.material)) throw new Error(`no material "${op.material}" (built-in or in this project)`);
        P.bodies[op.body].material = op.material; log.push(`~ ${op.body}: material ${op.material}`); break;
      }
      case 'set_material': {
        const m = validateMaterial(op.material);
        if (isBuiltin(m.id)) throw new Error(`"${m.id}" is a built-in material; give your own one a different id`);
        P.analysis = P.analysis || emptyAnalysis();
        const i = P.analysis.materials.findIndex((x) => x.id === m.id);
        const clean = JSON.parse(JSON.stringify({ ...m, custom: undefined }));
        if (i >= 0) P.analysis.materials[i] = clean; else P.analysis.materials.push(clean);
        log.push(`${i >= 0 ? '~' : '+'} material ${m.id}`); break;
      }
      case 'remove_material': {
        P.analysis = P.analysis || emptyAnalysis();
        const i = P.analysis.materials.findIndex((x) => x.id === op.id);
        if (i < 0) throw new Error(isBuiltin(op.id) ? `"${op.id}" is a built-in material and cannot be removed` : `no project material "${op.id}"`);
        const users = Object.entries(P.bodies || {}).filter(([, b]) => b.material === op.id).map(([n]) => n);
        if (users.length) throw new Error(`material "${op.id}" is used by ${users.join(', ')}; assign another material first`);
        P.analysis.materials.splice(i, 1); log.push(`− material ${op.id}`); break;
      }
      case 'set_ambient': case 'set_condition': case 'remove_condition': case 'set_limit': {
        P.analysis = P.analysis || emptyAnalysis();
        const c = P.analysis.conditions = JSON.parse(JSON.stringify(P.analysis.conditions || defaultConditions()));
        if (op.op === 'set_ambient') { c.ambient = { ...c.ambient, ...(op.ambient || {}) }; const a = op.ambient || {}; if (a.temperature_K != null) c.ambient.temperature_set = true; log.push('~ ambient conditions'); if (a.gravity != null && !op.assumed) { c.ambient.gravity_set = true; log.push(...giveWay(P, 'gravity')); } if (a.airspeed_ms > 0) log.push(...giveWay(P, 'airspeed')); } // a temperature or a direction someone set is no longer the assumed one (src/analysis/defaults.js)
        else if (op.op === 'set_limit') { if (op.value === null || op.value === undefined) delete c.limits[op.key]; else c.limits[op.key] = op.value; log.push(`~ limit ${op.key}`); }
        else {
          if (!['heat', 'mounts', 'loads'].includes(op.list)) throw new Error('list must be heat, mounts or loads');
          c[op.list] = c[op.list] || [];
          if (op.op === 'remove_condition') { const i = c[op.list].findIndex((x) => x.id === op.id); if (i < 0) throw new Error(`no ${op.list} entry "${op.id}"`); c[op.list].splice(i, 1); log.push(`− ${op.list} ${op.id}`); }
          else { const item = op.item || {}; const i = c[op.list].findIndex((x) => x.id === item.id); if (i >= 0) c[op.list][i] = item; else c[op.list].push(item); log.push(`${i >= 0 ? '~' : '+'} ${op.list} ${item.id}`); if (op.list === 'heat' && !item.assumed) for (const g of c.heat.filter((x) => x.assumed)) { c.heat.splice(c.heat.indexOf(g), 1); log.push(`− heat ${g.id} (an assumed ${g.power_W} W: it stood in while nothing was set)`); } if (!item.assumed && (op.list === 'loads' || op.list === 'mounts' && item.kind !== 'contact')) log.push(...giveWay(P, op.list)); }
        }
        validateConditions(c, P, { only: op.op === 'set_condition' ? `${op.list}:${(op.item || {}).id}` : '' }); break; // an entry whose body or part has gone must not block the others
      }
      case 'set_use': {
        // how the device is used over time (analysis/shared/use-profile.js): the global profile (use: null = continuous), or one heat source's own ({ source: id }; use: null = follow the global one)
        P.analysis = P.analysis || emptyAnalysis();
        const c = P.analysis.conditions = JSON.parse(JSON.stringify(P.analysis.conditions || defaultConditions())), u = op.use == null ? null : JSON.parse(JSON.stringify(op.use));
        if (op.source != null) {
          const h = (c.heat || []).find((x) => x.id === op.source); if (!h) throw new Error(`no heat source "${op.source}"`);
          if (u === null) delete h.use; else h.use = u;
          log.push(u ? `~ use of heat source ${op.source}` : `− own use of heat source ${op.source}`);
        } else { if (u) c.use = u; else delete c.use; log.push(u ? '~ use (how the device is used)' : '− use (continuous)'); }
        validateConditions(c, P, { only: '' }); break;
      }
      case 'set_duty': {
        // the duty profile: a whole replacement, or null to clear it (docs/EXTENSIONS_SPEC.md 4A)
        P.analysis = P.analysis || emptyAnalysis();
        const c = P.analysis.conditions = JSON.parse(JSON.stringify(P.analysis.conditions || defaultConditions()));
        c.duty = op.duty == null ? null : JSON.parse(JSON.stringify(op.duty));
        validateDuty(c.duty); log.push(c.duty ? `~ duty profile${c.duty.placeholder ? ' (placeholder preset)' : ''}` : '− duty profile'); break;
      }
      case 'set_joint': {
        const j = JSON.parse(JSON.stringify(op.joint || {}));
        validateJoint(j, P);
        P.joints = Array.isArray(P.joints) ? P.joints : [];
        const i = P.joints.findIndex((x) => x.id === j.id);
        if (i >= 0 && P.joints[i].locked && (actor !== 'user' || j.locked !== false)) throw new Error(`joint "${j.id}" is locked by the user — cannot change it. Tell the user it needs unlocking.`);
        // a joint changes how its bodies are drilled, bolted or inserted: a locked body refuses it
        for (const b of jointBodies(j)) if (bodyLocked(P, b)) throw new Error(`body "${b}" is locked by the user — cannot change a joint that clamps or anchors in it`);
        if (i >= 0) for (const b of jointBodies(P.joints[i])) if (bodyLocked(P, b)) throw new Error(`body "${b}" is locked by the user — cannot change a joint that clamps or anchors in it`);
        if (i >= 0 && actor !== 'user' && !!P.joints[i].locked !== !!j.locked) throw new Error(`only the user can lock or unlock joint "${j.id}"`);
        if (i >= 0) P.joints[i] = j; else P.joints.push(j);
        log.push(`${i >= 0 ? '~' : '+'} joint ${j.id}`); break;
      }
      case 'remove_joint': {
        P.joints = Array.isArray(P.joints) ? P.joints : [];
        const i = P.joints.findIndex((x) => x.id === op.id);
        if (i < 0) throw new Error(`no joint "${op.id}"`);
        if (P.joints[i].locked) throw new Error(`joint "${op.id}" is locked by the user — cannot remove it`);
        for (const b of jointBodies(P.joints[i])) if (bodyLocked(P, b)) throw new Error(`body "${b}" is locked by the user — cannot remove a joint that clamps or anchors in it`);
        P.joints.splice(i, 1); log.push(`− joint ${op.id}`); break;
      }
      case 'record_risk_revision': {
        // A6e: one analysis run is recorded in the per-flag history (src/analysis/risk-history.js). Only the user's own run does this; the AI never writes the history.
        if (actor !== 'user') throw new Error('only the user can record the risk history');
        P.risk = recordRevision(P.risk, op.revision); log.push(`~ risk history (revision ${P.risk.revisions[P.risk.revisions.length - 1].n})`); break;
      }
      case 'clear_risk_history': {
        if (actor !== 'user') throw new Error('only the user can clear the risk history');
        delete P.risk; log.push('− risk history'); break;
      }
      case 'set_extension': {
        if (actor !== 'user') throw new Error('only the user can install, enable or disable extensions');
        if (!/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(op.id || '')) throw new Error('set_extension needs an extension id');
        P.extensions = P.extensions || [];
        const i = P.extensions.findIndex((x) => x.id === op.id);
        if (op.remove) { if (i >= 0) P.extensions.splice(i, 1); log.push(`− extension ${op.id}`); break; }
        const e = { ...(i >= 0 ? P.extensions[i] : { id: op.id, enabled: true }), ...Object.fromEntries(['version', 'name', 'enabled', 'settings', 'checks'].filter((k) => k in op).map((k) => [k, op[k]])) };
        if (i >= 0) P.extensions[i] = e; else P.extensions.push(e);
        log.push(`~ extension ${op.id}${'enabled' in op ? (op.enabled ? ' on' : ' off') : ''}`); break;
      }
      case 'set_part_visible': case 'delete_part': case 'restore_part': case 'set_part_role': case 'move_part': case 'rotate_part': case 'rename_part': case 'set_part_locked': case 'split_part': { log.push(...partOp(P, op, actor)); break; } // parts of an imported assembly (src/part-ops.js)
      // ORGANIC BEGIN: design_organic, set_section, set_path_point, set_blend_primitive, set_warp (src/organic-ai.js)
      case 'design_organic': case 'set_section': case 'set_path_point': case 'set_blend_primitive': case 'set_warp': { log.push(...organicOp(P, op, { defaultFeature, normalizeFeatureFields, featureLocked, guardBody, findFeature, actor })); break; }
      // ORGANIC END
      default: throw new Error(`unknown op "${op.op}"`);
    }
    const now = facesBefore && op.op === 'set_param' ? caseFaces(P) : null, thick = now && (Math.abs(now.wall - facesBefore.wall) > 1e-6 || Math.abs(now.clr - facesBefore.clr) > 1e-6), board = thick && Object.keys(P.assets || {}).some((k) => P.assets[k] && P.assets[k].kind === 'assembly') && ((P.pcb || {}).components || []).length;
    if (board && !P.features.some((f) => f.type === 'enclosure' && featureLocked(P, f))) { // the wall or the space round the parts is this parameter: the case is fitted again, or the wall would eat the room inside
      const d = designEnclosure(P, null, {}, facesBefore); P = d.project; log.push(...d.log.map((l) => '~ ' + l));
    } else if (facesBefore && facesMoved(facesBefore, caseFaces(P))) log.push(...followLines(followFaces(P, facesBefore, (x) => featureLocked(P, x))).map((l) => '~ ' + l));
    const lost = held && held.size ? lockBroken(held, P) : '';
    if (lost) throw new Error(`${lost} is locked by the user, and this would change it. Tell the user it needs unlocking.`);
  }
  log.push(...followLines(box.done(P), 'box').map((l) => '~ ' + l));
  const notches = ops.some((o) => o.op === 'set_param') && !bodyLocked(P, 'Lid') ? notchOps(P) : []; if (notches.length) { const r = applyOps(P, notches, opts); P = r.project; log.push(...r.log); } // the lid's lip stays clear of a port that is nearer to the rim now
  return { project: P, log };
}

/** What a refit nobody asked for by name has to say: what it could not keep, and what is built another way than was set. */
const refitLog = (d) => [...d.summary.raised, ...d.summary.dropped.map((l) => `replaced: ${l}`)].map((l) => '~ ' + l);

/** An imported assembly as the AI sees it: the 30 biggest solids by name, size and tag (sizes in the enclosure frame), not the bytes. */
function assemblyForAI(a) {
  const M = orientOf(a), r1 = (v) => Math.round(v * 10) / 10;
  const ea = effAsset(a), parts = a.parts.map((p, i) => ({ p, i })).filter(({ p }) => !p.deleted).map(({ p, i }) => { const b = orientBox(ea.parts[i].bbox, M); return { i, name: p.name, tag: p.tag || undefined, ...(p.hidden ? { hidden: true } : {}), ...(p.offset ? { moved_mm: p.offset } : {}), ...(Array.isArray(p.rot) ? { turned_deg: p.rot } : {}), ...(p.locked ? { locked: true } : {}), size_mm: [0, 1, 2].map((k) => r1(b.max[k] - b.min[k])), at_mm: [0, 1, 2].map((k) => r1((b.max[k] + b.min[k]) / 2)) }; });
  parts.sort((x, y) => y.size_mm[0] * y.size_mm[1] * y.size_mm[2] - x.size_mm[0] * x.size_mm[1] * x.size_mm[2]);
  return { kind: 'assembly', name: a.name, ...wrapInfo(a), original_case: originalCase(a) || undefined, solids: a.parts.filter((p) => !p.deleted).length, tagged: a.parts.filter((p) => p.tag && !p.deleted).length, oriented: Array.isArray(a.orient), frame: 'x = length, y = up, z = width', largest: parts.slice(0, 30) };
}

/** Every imported model body as placed by its import feature: the box and size it takes (scale and position applied; a turn is not), so the AI knows what an enclosure must contain. */
function importsForAI(P) {
  const r1 = (v) => Math.round(v * 10) / 10, out = [];
  for (const f of P.features || []) {
    if (f.type !== 'import') continue; const a = P.assets && P.assets[f.asset]; if (!a || !a.bbox) continue;
    let s = fieldValue(P, f.scale, 1); if (s <= 0) s = 1;
    const at = (Array.isArray(f.pos) ? f.pos : [0, 0, 0]).map((v) => fieldValue(P, v, 0));
    const mn = a.bbox.min.map((v, k) => r1(v * s + at[k])), mx = a.bbox.max.map((v, k) => r1(v * s + at[k]));
    out.push({ feature: f.name, asset: f.asset, body: f.body, op: f.op, scale: s, bbox_mm: { min: mn, max: mx }, size_mm: mx.map((v, k) => r1(v - mn[k])), solids: a.solids || 1, ...(a.stepB64 ? { step: true } : {}) });
  }
  return out.length ? out : undefined;
}
/** Compact JSON for the AI: hide assets' bytes, drop default-valued optional fluff. */
export function projectForAI(P) {
  const features = P.features.map((f) => {
    const o = { id: f.id, type: f.type };
    for (const fd of fieldsFor(f.type)) {
      if (!(fd.k in f)) continue;
      if (fd.show && !fd.show(f)) continue;
      o[fd.k] = f[fd.k];
    }
    if (f.suppressed) o.suppressed = true;
    if (featureLocked(P, f)) o.locked = true;
    return o;
  });
  const library = libraryForAI(); // E7: listed only when a component library is installed
  const templates = templatesForAI(P); // E8: listed only when a template or style pack is installed or used
  return { name: P.name, ...(library ? { part_library: library } : {}), ...(templates ? { templates } : {}), pcb: (P.pcb && (P.pcb.components || []).length) ? (P.pcb.kept ? { ...P.pcb, kept: undefined, wrapped_parts: P.pcb.kept.length } : P.pcb) : undefined, params: P.params.map((p) => (p.locked ? { ...p, locked: true } : { name: p.name, expr: p.expr })), bodies: P.bodies || {}, analysis: (P.analysis && (P.analysis.materials.length || P.analysis.conditions.heat.length || P.analysis.conditions.mounts.length || P.analysis.conditions.loads.length || P.analysis.conditions.duty || P.analysis.conditions.use)) ? P.analysis : undefined, joints: (P.joints || []).length ? P.joints : undefined, enclosure_fit: fitForAI(P), enclosure_stations: stationsForAI(P), features, settings: P.settings, imports: importsForAI(P), assets: Object.fromEntries(Object.entries(P.assets || {}).map(([k, a]) => [k, a.kind === 'assembly' ? assemblyForAI(a) : { name: a.name, tris: a.tris, bbox: a.bbox, size_mm: a.bbox ? a.bbox.max.map((v, i) => Math.round((v - a.bbox.min[i]) * 10) / 10) : undefined, solids: a.solids || undefined, step: a.stepB64 ? true : undefined }])) };
}
