// What the Inspector calls the fields of a step, and the choices in its lists. The document keeps its own short names (d, cboreD, patN); nobody has to read them.
//   fieldLabel(fd, type) -> "Counterbore"     optionLabel(k, value, type) -> "Round an axis"     groupOf(k) -> 'repeat' | ''
const EVERY = {
  name: 'Name', body: 'Body', op: 'Does', pos: 'Position', rot: 'Turn', dir: 'Direction', size: 'Size', d: 'Diameter', h: 'Height', w: 'Width', length: 'Length', width: 'Width', height: 'Height', depth: 'Depth', radius: 'Corner radius', rr: 'Corner radius', spin: 'Turn',
  anchor: 'Placed by', wall: 'Wall', floor: 'Floor', top: 'Top', scale: 'Scale', axis: 'Axis', offset: 'Offset', angle: 'Angle', mode: 'Kind', style: 'Style', face: 'Face', part: 'Part', center: 'Centre', amount: 'Amount', refine: 'Fineness', edges: 'Edges', text: 'Words', at: 'Point',
  mirror: 'Mirror', pat: 'Repeat', patN: 'Copies', patD: 'Spacing', patN2: 'Rows', patD2: 'Row spacing', patAxis: 'Axis', patAngle: 'Angle', patCenter: 'Centre',
  cboreD: 'Counterbore', cboreDepth: 'Counterbore depth', cskD: 'Countersink', d2: 'Top diameter', holeD: 'Pilot hole', holeDepth: 'Pilot depth',
  capBody: 'Cap body', architecture: 'Comes apart', clearance: 'Clearance', cap: 'Rear cap', fastener: 'Screws', textureDensity: 'Cells', textureDepth: 'Cell depth', textureGap: 'Cell gap', textureSeed: 'Pattern', spec: 'Cross-sections',
  asset: 'Model', min: 'From', max: 'To', plane: 'Plane', onBody: 'On body', onFace: 'On face', shape: 'Shape', r: 'Corner radius', n: 'Sides', cx: 'Centre across', cy: 'Centre up', pts: 'Points', closed: 'Ends', show: 'Outline',
  profile: 'Sketch', profiles: 'Sketches', dist: 'Distance', distance: 'Distance', taper: 'Draft', axisOffset: 'Axis shift', path: 'Path', up: 'Up', open: 'Open side', tool: 'With', keepTool: 'Keep the other', result: 'Result name', into: 'New body',
  kind: 'Kind', count: 'Copies', step: 'Spacing', count2: 'Rows', step2: 'Row spacing', to: 'Align to', axes: 'Along', gap: 'Gap', angles: 'Angles', factor: 'Factor', byAxis: 'Towards', bendAxis: 'Towards', keep: 'Keep', other: 'Other half',
  twist: 'Twist', bulge: 'Bulge', leanX: 'Lean X', leanY: 'Lean Y', lobes: 'Ribs', lobeAmp: 'Rib depth', lobePhase: 'Rib turn', floors: 'Floors', floorT: 'Floor thickness', sections: 'Rings', spline: 'Curve', exp: 'Squareness', smooth: 'Smoothing', res: 'Cells', prims: 'Shapes', wavelength: 'Wavelength', phase: 'Start', seed: 'Pattern',
  proud: 'Stands out', flange: 'Flange', flangeT: 'Flange thickness', fit: 'Fit', collar: 'Collar', collarW: 'Collar reach', turn: 'Turn', stroke: 'Stroke',
};
const OWN = {
  sketch: { body: 'Group', w: 'Width', offset: 'Plane offset' }, slot: { h: 'Depth' }, sphere: { d: 'Diameter' }, standoff: { d: 'Diameter', h: 'Height' }, fillet: { radius: 'Radius' }, skin: { taper: 'Taper', open: 'Open ends' }, ribbon: { offset: 'Sideways' },
  warp: { lobes: 'Ripples round', scale: 'Grain', amount: 'Amount' }, button_cap: { part: 'Switch', wall: 'Through', d: 'Stem', gap: 'Gap to switch' }, light_pipe: { part: 'LED', wall: 'Through', d: 'Rod', gap: 'Gap to LED' }, text: { at: 'Position', size: 'Letter height', mode: 'Kind' }, keep_from: { body: 'Into body' },
  transform: { offset: 'Move by' }, split: { offset: 'Cut at', keep: 'Keep' }, combine: { body: 'Body' }, mirror_body: { plane: 'Across' }, align: { mode: 'Line up' },
};
const CHOICE = {
  op: { add: 'Adds', cut: 'Cuts', intersect: 'Keeps the overlap', ref: 'Reference only' }, mirror: { '': 'None', x: 'Across X', y: 'Across Y', z: 'Across Z', xy: 'Across X and Y' },
  pat: { none: 'Once', linear: 'In a line', polar: 'Round an axis', grid: 'In a grid' }, kind: { linear: 'In a line', polar: 'Round an axis', grid: 'In a grid' }, anchor: { center: 'Its middle', bottom: 'Its base', min: 'Its corner' },
  top: { open: 'Open', closed: 'Closed' }, edges: { vertical: 'Upright', all: 'Every edge', top: 'Top', bottom: 'Bottom', face: 'One face', point: 'Near a point' }, plane: { xy: 'Flat (XY)', xz: 'Front (XZ)', yz: 'Side (YZ)' },
  shape: { rect: 'Rectangle', rounded_rect: 'Rounded rectangle', circle: 'Circle', ellipse: 'Ellipse', polygon: 'Polygon', slot: 'Slot', points: 'Points', spline: 'Curve' }, closed: { closed: 'Closed', open: 'Open' }, show: { on: 'Shown', off: 'Hidden' },
  style: { monolith: 'Straight', bullet: 'Tapered', cell: 'Cells', organic: 'Organic', ruled: 'Straight', smooth: 'Smooth', floating: 'Floating' }, architecture: { sleeve: 'Sleeve and cap', clamshell: 'Two halves', snap: 'Snap-fit halves', slide: 'Sliding lid' }, cap: { 'plug-screws': 'Screwed on', 'push-fit': 'Pushed in', none: 'None' },
  open: { none: 'None', top: 'Top', bottom: 'Bottom', both: 'Both' }, keepTool: { no: 'No', yes: 'Yes' }, axis: { u: 'Across', v: 'Up' }, keep: { below: 'The lower part', above: 'The upper part' }, spline: { catmull: 'Through the points', bspline: 'Near the points' }, turn: { 0: '0°', 90: '90°', 180: '180°', 270: '270°' },
  mode: { blind: 'One way', symmetric: 'Both ways', through: 'Through everything', fillet: 'Round', chamfer: 'Bevel', union: 'Join', subtract: 'Take away', intersect: 'Keep the overlap', move: 'Move', rotate: 'Rotate', scale: 'Scale', shear: 'Shear', twist: 'Twist', taper: 'Taper', bend: 'Bend', wave: 'Ripple', noise: 'Rough', min: 'Near sides', center: 'Middles', max: 'Far sides', stack: 'Stacked', engrave: 'Engraved', emboss: 'Raised' },
};
const AXES = /^[xyz]{1,3}$/, SIDE = /^[+-][xyz]$/, upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** A name a package gave its own field ("slotWidth", "wall_mm") in words. */
const spaced = (k) => upper(String(k).replace(/_(?:mm|deg)$/, '').replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().trim());

export const fieldLabel = (fd, type = '') => (fd.label && String(fd.label)) || (OWN[type] || {})[fd.k] || EVERY[fd.k] || spaced(fd.k);
export function optionLabel(k, v, type = '') {
  const own = (CHOICE[k] || {})[v]; if (own) return own; if (v === '' || v == null) return 'None';
  const s = String(v); return AXES.test(s) ? s.toUpperCase().split('').join(s.length > 1 ? ' and ' : '') : SIDE.test(s) ? s.replace('-', '−').toUpperCase() : /[_\s]/.test(s) || /^[a-z]/.test(s) && type ? spaced(s) : s;
}
const REPEAT = new Set(['mirror', 'pat', 'patN', 'patD', 'patN2', 'patD2', 'patAxis', 'patAngle', 'patCenter']);
/** The fields kept folded under one heading: copies of the step. */
export const groupOf = (k) => (REPEAT.has(k) ? 'repeat' : '');
/** Whether a step makes copies, in a few words, or ''. Said beside the folded heading. */
export function repeats(f, num = (v) => Number(v)) {
  const n = Math.round(num(f.patN)) || 0, rows = f.pat === 'grid' ? Math.round(num(f.patN2)) || 1 : 1, out = [];
  if (f.pat && f.pat !== 'none' && n * rows > 1) out.push(f.pat === 'grid' ? `${n} × ${rows}` : `${n} copies`); if (f.mirror) out.push('mirrored'); return out.join(', ');
}

const TIP = {
  body: 'The body this step works on', op: 'Adds to the body, cuts from it, keeps only where the two overlap, or is drawn for reference', anchor: 'Which point of the shape sits at its position', mirror: 'A mirrored copy across the middle of the drawing', patD: 'From one copy to the next', patD2: 'From one row to the next',
};
const OWN_TIP = {
  extrude: { mode: 'One way, half to each side, or through everything (for cuts)' }, revolve: { axis: "The sketch's own axis it turns about" }, loft: { style: 'Straight between the sketches, or a curve through three or more' }, hollow: { open: 'The side left open. None makes a closed cavity' },
  combine: { body: 'The body that is kept and changed', tool: 'The body that is joined to it, or taken from it', result: "Blank keeps the first body's name" }, mirror_body: { plane: 'The direction the copy is mirrored in', into: 'Blank joins the copy to the same body' }, pattern_body: { angle: '360 spaces the copies evenly round the circle' }, align: { to: 'None lines it up with the origin' },
  cylinder: { d2: 'Blank keeps the sides straight; another diameter makes a cone' }, hole: { depth: '0 goes through everything', cboreD: 'A wider pocket for a screw head. 0 for none', cskD: 'A cone for a countersunk head, measured at the surface. 0 for none' }, rect_hole: { depth: '0 goes through everything' }, slot_hole: { depth: '0 goes through everything' }, standoff: { holeD: '0 for a solid post' },
  enclosure: { body: 'The name of the shell', capBody: 'The name of the rear cap. Blank for none', style: 'A straight body, a tapered snout, a pattern of cells, or a smooth body that follows the parts', architecture: 'How the case opens: the board slides in from the rear under a cap, two halves are screwed or snapped together, or a lid slides in from the rear', textureDensity: 'More or fewer cells. 1 is the usual number' },
  keep_from: { body: 'The body the kept piece is joined to' }, split: { keep: 'The part that keeps the name of the body', other: 'The name of the other half. Blank throws it away' }, button_cap: { part: 'The switch under the cap', style: 'A separate cap, held in by its flange' }, text: { mode: 'Cut into the face, or raised from it' },
  transform: { body: '', amount: 'Shear: mm of slide per mm. Twist and bend: degrees from end to end. Taper: the size at the far end, so 0.5 is half' }, warp: { body: '', amount: 'Twist and bend: degrees from end to end. Taper: the size at the far end. Ripple and rough: depth in mm' },
};
const ABOUT = {
  fillet: 'Round or bevel the edges of a body: all, upright, top, bottom, one face, or those near a point.', hollow: 'Hollow a body to a wall thickness. One side can stay open.', offset_body: 'Grow a whole body, or shrink it with a negative distance.', combine: 'Join two bodies, take one from the other, or keep where they overlap.', loft: 'A solid through two or more closed sketches, in order.',
  rect_hole: 'A rectangular hole from its position into the material.', slot_hole: 'A long hole with round ends, from its position into the material.', hole: 'A drilled hole from its position into the material. It can have a counterbore or a countersink.', standoff: 'A round post with a pilot hole, for a board or a screw.', slot: 'A long shape with round ends. Good for vents.', cylinder: 'A cylinder or a cone.', sphere: 'A ball.', shell_box: 'A hollow box with round corners.',
  enclosure: 'The case made round your board: a shell and a rear cap, or two halves.', keep_from: 'A piece of the original case that the new one keeps, such as a clamp or a rail. It stays whatever is cut later, except where a part sits.', import: 'A model read from a file.', transform: 'Move, turn or reshape a whole body, with everything built in it so far.', split: 'Cut a body in two.',
  skin: 'A tower through a stack of rings. It can twist, taper, lean and be hollow.', ribbon: 'A profile that follows a curve, for canopies, bridges and walls.', blend: 'Balls, capsules and rounded boxes that flow into each other.', warp: 'Twist, taper, bend, ripple or roughen a body.', text: 'Letters cut into a face, or raised from it.',
};
const TIP_ELSEWHERE = new Set(['sketch', 'fillet', 'hollow', 'offset_body', 'pattern_body', 'align', 'button_cap', 'light_pipe', 'text']); // their own words for the body are clearer
/** The words behind a field's i tip, or ''. */
export const fieldTip = (fd, type = '') => (OWN_TIP[type] || {})[fd.k] ?? (TIP_ELSEWHERE.has(type) ? undefined : TIP[fd.k]) ?? (fd.tip || '');
/** What a kind of step is, for its i tip. */
export const typeAbout = (type, T) => ABOUT[type] || (T && T.desc) || '';
