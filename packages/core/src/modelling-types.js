// F8 modelling tools: the feature types (sketch, extrude, revolve, sweep, loft, fillet, hollow, offset_body, combine, mirror_body,
// pattern_body, align). Registered into TYPES by model.js with one spread. `group` orders the Add menu; `occt: true` types need the
// B-rep kernel (the mesh kernel refuses them with a plain message). Geometry lives in kernel-profile.js (mesh) and occt/modify.js (B-rep).
const V3 = (a, b, c) => [String(a), String(b), String(c)];
const NAME = { k: 'name', kind: 'text', def: '' };
const BODY = (tip) => ({ k: 'body', kind: 'text', def: 'Body', tip: tip || 'Body to change' });
export const DIRS6 = ['+z', '-z', '+x', '-x', '+y', '-y'];
const SK = (tip) => ({ k: 'profile', kind: 'text', def: 'Sketch', tip: tip || 'Name of the sketch to use' });
const isShape = (...s) => (f) => s.includes(f.shape);

export const MODELLING_TYPES = {
  sketch: {
    group: 'Sketch', label: 'Sketch', icon: '✎', place: false, noCommon: true, defOp: 'ref',
    desc: 'A 2D profile on a work plane. Shapes: rectangle, rounded rectangle, circle, ellipse, polygon, slot, points (lines and arcs) or spline. Extrude, revolve, sweep and loft use it by name. Drawn as a thin ghost plate.',
    fields: [
      NAME, { k: 'body', kind: 'text', def: 'Sketches', tip: 'The group this sketch is listed under in Layers (it draws no solid)' },
      { k: 'plane', kind: 'enum', opts: ['xy', 'xz', 'yz'], def: 'xy', tip: 'Work plane. Normals: xy +z, xz -y, yz +x' },
      { k: 'onBody', kind: 'text', def: '', opt: true, tip: 'Sketch on a face of this body instead. Blank uses the plane' },
      { k: 'onFace', kind: 'enum', opts: DIRS6, def: '+z', show: (f) => !!f.onBody, tip: 'Which face of the body: +z is the top' },
      { k: 'offset', kind: 'num', def: '0', tip: 'Distance of the plane along its normal (mm)' },
      { k: 'shape', kind: 'enum', opts: ['rect', 'rounded_rect', 'circle', 'ellipse', 'polygon', 'slot', 'points', 'spline'], def: 'rect', tip: 'Quick shapes, or a table of points' },
      { k: 'w', kind: 'num', def: '20', show: (f) => !['points', 'spline'].includes(f.shape), tip: 'Width, or diameter for circle and polygon, or length for slot' },
      { k: 'h', kind: 'num', def: '10', show: isShape('rect', 'rounded_rect', 'ellipse', 'slot'), tip: 'Height (slot: width)' },
      { k: 'r', kind: 'num', def: '2', show: isShape('rounded_rect'), tip: 'Corner radius' },
      { k: 'n', kind: 'num', def: '6', show: isShape('polygon'), tip: 'Number of sides' },
      { k: 'cx', kind: 'num', def: '0', show: (f) => !['points', 'spline'].includes(f.shape), tip: 'Centre u (mm)' },
      { k: 'cy', kind: 'num', def: '0', show: (f) => !['points', 'spline'].includes(f.shape), tip: 'Centre v (mm)' },
      { k: 'pts', kind: 'pts', def: [['0', '0'], ['20', '0'], ['20', '10'], ['0', '10']], show: isShape('points', 'spline'), tip: 'Points [u, v]. A third number is a bulge: the arc to the next point, tan(angle/4), + is counter-clockwise' },
      { k: 'closed', kind: 'enum', opts: ['closed', 'open'], def: 'closed', show: isShape('points', 'spline'), tip: 'An open sketch is a path for sweep; a closed one is a profile' },
      { k: 'show', kind: 'enum', opts: ['on', 'off'], def: 'on', tip: 'Draw the profile as a thin ghost plate' },
    ],
  },
  extrude: {
    group: 'Solids', label: 'Extrude', icon: '⬆', place: false,
    desc: 'Push a closed sketch along its normal. Blind, symmetric or through everything (for cuts). Taper is a draft angle, exact for circles, rectangles and regular polygons, close for other shapes.',
    fields: [
      SK(), { k: 'mode', kind: 'enum', opts: ['blind', 'symmetric', 'through'], def: 'blind', tip: 'blind = distance along the normal (negative goes the other way); symmetric = half each side; through = 1000 mm each side, for cuts' },
      { k: 'dist', kind: 'num', def: '10', show: (f) => f.mode !== 'through', tip: 'Distance (mm); with symmetric this is the total' },
      { k: 'taper', kind: 'num', def: '0', tip: 'Draft angle in degrees: + narrows the far end' },
    ],
  },
  revolve: {
    group: 'Solids', label: 'Revolve', icon: '↻', place: false,
    desc: 'Spin a closed sketch about an axis in its plane. The sketch must lie on one side of the axis.',
    fields: [
      SK(), { k: 'axis', kind: 'enum', opts: ['v', 'u'], def: 'v', tip: 'v = the sketch\'s vertical axis (u = 0), u = its horizontal axis (v = 0)' },
      { k: 'axisOffset', kind: 'num', def: '0', tip: 'Shift the axis sideways (mm)' },
      { k: 'angle', kind: 'num', def: '360', tip: 'Sweep angle in degrees' },
    ],
  },
  sweep: {
    group: 'Solids', label: 'Sweep', icon: '〰', place: false,
    desc: 'Carry a closed sketch along an open sketch (the path). The profile keeps its place relative to the path start, so sketch it there, square to the path.',
    fields: [SK(), { k: 'path', kind: 'text', def: 'Path', tip: 'Name of the open sketch to follow' }],
  },
  loft: {
    group: 'Solids', label: 'Loft', icon: '⏢', place: false,
    desc: 'A solid through two or more closed sketches. Profiles are sketch names separated by |, in order. Ruled is straight between them, smooth is a curve through them.',
    fields: [
      { k: 'profiles', kind: 'text', def: 'Sketch|Sketch 2', tip: 'Sketch names in order, separated by |' },
      { k: 'style', kind: 'enum', opts: ['ruled', 'smooth'], def: 'ruled', tip: 'ruled = straight between profiles; smooth = curved through three or more' },
    ],
  },
  fillet: {
    group: 'Modify', label: 'Fillet / chamfer', icon: '◜', place: false, noCommon: true, occt: true,
    desc: 'Round (fillet) or bevel (chamfer) edges of a body. Pick all, vertical, top, bottom, one face, or the edges nearest a point. B-rep kernel only.',
    fields: [
      NAME, BODY('Body whose edges are treated'),
      { k: 'edges', kind: 'enum', opts: ['all', 'vertical', 'top', 'bottom', 'face', 'point'], def: 'all', tip: 'Which edges' },
      { k: 'up', kind: 'enum', opts: ['z', 'y', 'x'], def: 'z', show: (f) => ['vertical', 'top', 'bottom'].includes(f.edges), tip: 'Which way is up for these edges: y for a case made round a board' },
      { k: 'face', kind: 'enum', opts: DIRS6, def: '+z', show: (f) => f.edges === 'face', tip: 'Edges of the outer face on this side' },
      { k: 'at', kind: 'vec3', def: V3(0, 0, 0), show: (f) => f.edges === 'point', tip: 'The edges within reach of this point (mm): the nearest straight or curved edge' },
      { k: 'radius', kind: 'num', def: '1', tip: 'Radius, or the chamfer distance (mm)' },
      { k: 'mode', kind: 'enum', opts: ['fillet', 'chamfer'], def: 'fillet' },
    ],
  },
  hollow: {
    group: 'Modify', label: 'Hollow', icon: '▢', place: false, noCommon: true, occt: true,
    desc: 'Hollow a body to a wall thickness, optionally open on one face. B-rep kernel only.',
    fields: [
      NAME, BODY('Body to hollow'),
      { k: 'wall', kind: 'num', def: '2', tip: 'Wall thickness (mm)' },
      { k: 'open', kind: 'enum', opts: ['none', ...DIRS6], def: '+z', tip: 'Face to leave open (none = a closed hollow, internal cavity)' },
    ],
  },
  offset_body: {
    group: 'Modify', label: 'Offset', icon: '⇔', place: false, noCommon: true, occt: true,
    desc: 'Grow (positive) or shrink (negative) a whole body. B-rep kernel only.',
    fields: [NAME, BODY('Body to offset'), { k: 'distance', kind: 'num', def: '1', tip: 'Distance in mm; negative shrinks' }],
  },
  combine: {
    group: 'Combine', label: 'Combine', icon: '⊕', place: false, noCommon: true,
    desc: 'Union, subtract or intersect two bodies into one named result. The body is the target. The tool is used up unless keepTool is yes.',
    fields: [
      NAME, { k: 'body', kind: 'text', def: 'Body', tip: 'The target: the body that is kept and changed' },
      { k: 'tool', kind: 'text', def: 'Tool', tip: 'The body combined into the target' },
      { k: 'mode', kind: 'enum', opts: ['union', 'subtract', 'intersect'], def: 'union' },
      { k: 'keepTool', kind: 'enum', opts: ['no', 'yes'], def: 'no', tip: 'yes leaves the tool body in place' },
      { k: 'result', kind: 'text', def: '', opt: true, tip: 'Name for the result (blank = the target\'s name)' },
    ],
  },
  mirror_body: {
    group: 'Pattern', label: 'Mirror body', icon: '⇋', place: false, noCommon: true,
    desc: 'Mirror a whole body across a plane. The copy joins the body, or becomes a new body.',
    fields: [
      NAME, BODY('Body to mirror'),
      { k: 'plane', kind: 'enum', opts: ['x', 'y', 'z'], def: 'x', tip: 'Mirror plane normal to this axis: x = the YZ plane' },
      { k: 'offset', kind: 'num', def: '0', tip: 'Plane position along the axis (mm)' },
      { k: 'into', kind: 'text', def: '', opt: true, tip: 'Name of a new body for the copy (blank = union into the same body)' },
    ],
  },
  pattern_body: {
    group: 'Pattern', label: 'Pattern body', icon: '⁞⁞', place: false, noCommon: true,
    desc: 'Repeat a whole body in a line, around an axis or in a grid. The copies join the body.',
    fields: [
      NAME, BODY('Body to repeat'),
      { k: 'kind', kind: 'enum', opts: ['linear', 'polar', 'grid'], def: 'linear' },
      { k: 'count', kind: 'num', def: '3', tip: 'Number of instances (including the original)' },
      { k: 'step', kind: 'vec3', def: V3(15, 0, 0), show: (f) => f.kind !== 'polar', tip: 'Spacing between instances (mm)' },
      { k: 'count2', kind: 'num', def: '2', show: (f) => f.kind === 'grid', tip: 'Rows in the second direction' },
      { k: 'step2', kind: 'vec3', def: V3(0, 15, 0), show: (f) => f.kind === 'grid', tip: 'Spacing of the second direction (mm)' },
      { k: 'axis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'z', show: (f) => f.kind === 'polar' },
      { k: 'angle', kind: 'num', def: '360', show: (f) => f.kind === 'polar', tip: '360 = evenly round the circle' },
      { k: 'center', kind: 'vec3', def: V3(0, 0, 0), show: (f) => f.kind === 'polar', tip: 'A point on the rotation axis' },
    ],
  },
  align: {
    group: 'Modify', label: 'Align', icon: '⊞', place: false, noCommon: true,
    desc: 'Move a body to line up with another body or the origin. Stack snaps its face against the other body face.',
    fields: [
      NAME, BODY('Body that moves'),
      { k: 'to', kind: 'text', def: '', opt: true, tip: 'Body to align to (blank = the origin)' },
      { k: 'axes', kind: 'enum', opts: ['x', 'y', 'z', 'xy', 'xz', 'yz', 'xyz'], def: 'z', tip: 'Which axes move' },
      { k: 'mode', kind: 'enum', opts: ['min', 'center', 'max', 'stack'], def: 'center', tip: 'min/centre/max line up that edge; stack puts the body on top of (or beside) the other along the axis' },
      { k: 'gap', kind: 'num', def: '0', show: (f) => f.mode === 'stack', tip: 'Space between the faces (mm)' },
    ],
  },
};

/** Types that build a solid from sketches (they take part in body add / cut / intersect like a primitive). */
export const PROFILE_SOLIDS = new Set(['extrude', 'revolve', 'sweep', 'loft']);
/** Types that change bodies already built (no solid of their own). */
export const BODY_OPS = new Set(['fillet', 'hollow', 'offset_body', 'combine', 'mirror_body', 'pattern_body', 'align']);
export const isModelling = (t) => t === 'sketch' || PROFILE_SOLIDS.has(t) || BODY_OPS.has(t);
export const GROUPS = ['Sketch', 'Solids', 'Modify', 'Combine', 'Pattern'];

/** Bodies a modelling feature writes besides its own `body` (the lock rules check them too). */
export function extraBodies(f) {
  if ((f.type === 'button_cap' || f.type === 'light_pipe') && f.wall) return [f.wall]; // E7: the case wall its hole goes through
  if (f.type === 'combine') return [...(f.keepTool === 'yes' ? [] : [f.tool]), f.result].filter(Boolean);
  if (f.type === 'split') return f.other ? [f.other] : [];
  if (f.type === 'mirror_body') return f.into ? [f.into] : [];
  return [];
}
