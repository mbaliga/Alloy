// Sketch format v1: validation and stored signs. No geometry is changed here.

export const CONSTRAINT_TYPES = [
  'coincident', 'parallel', 'perpendicular', 'tangent', 'equal',
  'horizontal', 'vertical', 'distance', 'angle', 'radius', 'fixed',
];
const ENTITY_TYPES = ['line', 'circle', 'arc'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// The kind of an id: 'point', 'line', 'circle', 'arc' or undefined.
function kindOf(sketch, id) {
  if (Object.prototype.hasOwnProperty.call(sketch.points, id)) return 'point';
  const e = Object.prototype.hasOwnProperty.call(sketch.entities, id) ? sketch.entities[id] : undefined;
  return e ? e.type : undefined;
}
const isRound = (k) => k === 'circle' || k === 'arc';

// Returns { ok, errors: [{ id, message }] }. Never throws on bad input.
export function validateSketch(sketch) {
  const errors = [];
  const err = (id, message) => errors.push({ id, message });
  if (!isObj(sketch)) return { ok: false, errors: [{ id: null, message: 'sketch must be an object' }] };
  if (sketch.v !== 1) err(null, 'sketch.v must be 1');
  if (!isObj(sketch.points)) {
    err(null, 'sketch.points must be an object');
    return { ok: false, errors };
  }
  const entities = sketch.entities === undefined ? {} : sketch.entities;
  if (!isObj(entities)) {
    err(null, 'sketch.entities must be an object');
    return { ok: false, errors };
  }
  const constraints = sketch.constraints === undefined ? [] : sketch.constraints;
  if (!Array.isArray(constraints)) {
    err(null, 'sketch.constraints must be an array');
    return { ok: false, errors };
  }
  const sk = { points: sketch.points, entities };

  for (const [id, p] of Object.entries(sketch.points)) {
    if (!isObj(p) || !isNum(p.x) || !isNum(p.y)) err(id, 'point needs finite x and y');
    else if (p.fixed !== undefined && typeof p.fixed !== 'boolean') err(id, 'point.fixed must be a boolean');
  }
  for (const [id, e] of Object.entries(entities)) {
    if (Object.prototype.hasOwnProperty.call(sketch.points, id)) { err(id, 'id used by both a point and an entity'); continue; }
    if (!isObj(e) || !ENTITY_TYPES.includes(e.type)) { err(id, `unknown entity type ${isObj(e) ? e.type : ''}`.trim()); continue; }
    const needPoint = (key) => {
      if (kindOf(sk, e[key]) !== 'point') err(id, `${e.type}.${key} must name a point`);
    };
    if (e.type === 'line') { needPoint('p1'); needPoint('p2'); }
    if (e.type === 'circle') {
      needPoint('c');
      if (!isNum(e.r) || e.r < 0) err(id, 'circle.r must be a finite number, 0 or more');
    }
    if (e.type === 'arc') { needPoint('c'); needPoint('p1'); needPoint('p2'); }
  }

  const seen = new Set();
  constraints.forEach((c, i) => {
    const id = isObj(c) && typeof c.id === 'string' ? c.id : null;
    if (id === null) { err(null, `constraint #${i} needs a string id`); return; }
    if (seen.has(id)) { err(id, 'duplicate constraint id'); return; }
    seen.add(id);
    if (!CONSTRAINT_TYPES.includes(c.type)) { err(id, `unknown constraint type ${c.type}`); return; }
    if (!Array.isArray(c.refs) || c.refs.some((r) => typeof r !== 'string')) { err(id, 'refs must be an array of ids'); return; }
    const kinds = c.refs.map((r) => kindOf(sk, r));
    const missing = c.refs.filter((r, j) => kinds[j] === undefined);
    if (missing.length) { err(id, `refs name nothing: ${missing.join(', ')}`); return; }
    const n = kinds.length;
    const two = (pred) => n === 2 && pred(kinds[0], kinds[1]);
    const either = (a, b) => (x, y) => (a(x) && b(y)) || (a(y) && b(x));
    const isPt = (k) => k === 'point';
    const isLine = (k) => k === 'line';
    const any = () => true;
    const needValue = (min) => {
      if (!isNum(c.value)) err(id, 'value must be a finite number');
      else if (min !== undefined && c.value < min) err(id, `value must be ${min} or more`);
    };
    const signOk = () => {
      if (c.sign !== undefined && c.sign !== 1 && c.sign !== -1) err(id, 'sign must be 1 or -1');
    };
    switch (c.type) {
      case 'coincident':
        if (!two(either(isPt, any))) err(id, 'coincident needs a point and a point, line, circle or arc');
        break;
      case 'parallel': case 'perpendicular':
        if (!two((a, b) => isLine(a) && isLine(b))) err(id, `${c.type} needs two lines`);
        break;
      case 'angle':
        if (!two((a, b) => isLine(a) && isLine(b))) err(id, 'angle needs two lines');
        needValue();
        break;
      case 'equal':
        if (!two((a, b) => (isLine(a) && isLine(b)) || (isRound(a) && isRound(b)))) err(id, 'equal needs two lines, or two circles or arcs');
        break;
      case 'horizontal': case 'vertical':
        if (!((n === 1 && isLine(kinds[0])) || two((a, b) => isPt(a) && isPt(b)))) err(id, `${c.type} needs a line or two points`);
        break;
      case 'tangent':
        if (!two((a, b) => (isLine(a) && isRound(b)) || (isRound(a) && isLine(b)) || (isRound(a) && isRound(b)))) err(id, 'tangent needs a line and a circle or arc, or two circles or arcs');
        signOk();
        break;
      case 'distance':
        if (!two((a, b) => (isPt(a) && isPt(b)) || (isPt(a) && isLine(b)) || (isLine(a) && isPt(b)))) err(id, 'distance needs two points, or a point and a line');
        needValue(0);
        if (c.axis !== undefined && !(c.axis === 'x' || c.axis === 'y')) err(id, 'axis must be "x" or "y"');
        if (c.axis !== undefined && !two((a, b) => isPt(a) && isPt(b))) err(id, 'axis needs two points');
        signOk();
        break;
      case 'radius':
        if (!(n === 1 && isRound(kinds[0]))) err(id, 'radius needs one circle or arc');
        needValue(0);
        if (c.diameter !== undefined && typeof c.diameter !== 'boolean') err(id, 'diameter must be a boolean');
        break;
      case 'fixed':
        if (n < 1) err(id, 'fixed needs at least one point or entity');
        break;
      default: break;
    }
  });
  return { ok: errors.length === 0, errors };
}

export function assertValid(sketch) {
  const { ok, errors } = validateSketch(sketch);
  if (!ok) {
    const e = new Error(`invalid sketch: ${errors.map((x) => (x.id === null ? x.message : `${x.id}: ${x.message}`)).join('; ')}`);
    e.errors = errors;
    throw e;
  }
}

// Which constraints carry a stored sign.
export function hasSign(c, kinds) {
  if (c.type === 'tangent') return true;
  if (c.type !== 'distance') return false;
  return c.axis !== undefined || kinds.includes('line');
}

// The sign each signed constraint would get from the geometry as given.
// geom: { xy(pointId) -> [x, y], radius(entityId) -> r, entity(id) -> entity, kind(id) -> kind }.
export function signFromGeometry(c, geom) {
  const sgn = (v) => (v >= 0 ? 1 : -1);
  const kinds = c.refs.map((r) => geom.kind(r));
  const sideOf = (pointId, lineId) => {
    const l = geom.entity(lineId);
    const [ax, ay] = geom.xy(l.p1);
    const [bx, by] = geom.xy(l.p2);
    const [qx, qy] = geom.xy(pointId);
    return sgn((bx - ax) * (qy - ay) - (by - ay) * (qx - ax));
  };
  if (c.type === 'distance') {
    if (c.axis) {
      const [px, py] = geom.xy(c.refs[0]);
      const [qx, qy] = geom.xy(c.refs[1]);
      return sgn(c.axis === 'x' ? qx - px : qy - py);
    }
    const pi = kinds[0] === 'point' ? 0 : 1;
    return sideOf(c.refs[pi], c.refs[1 - pi]);
  }
  // tangent
  if (kinds.includes('line')) {
    const li = kinds[0] === 'line' ? 0 : 1;
    return sideOf(geom.entity(c.refs[1 - li]).c, c.refs[li]);
  }
  const [x1, y1] = geom.xy(geom.entity(c.refs[0]).c);
  const [x2, y2] = geom.xy(geom.entity(c.refs[1]).c);
  const d = Math.hypot(x2 - x1, y2 - y1);
  const r1 = geom.radius(c.refs[0]);
  const r2 = geom.radius(c.refs[1]);
  return Math.abs(d - (r1 + r2)) <= Math.abs(d - Math.abs(r1 - r2)) ? 1 : -1;
}

function rawGeometry(sketch) {
  const entities = sketch.entities || {};
  const xy = (id) => [sketch.points[id].x, sketch.points[id].y];
  return {
    xy,
    entity: (id) => entities[id],
    kind: (id) => kindOf({ points: sketch.points, entities }, id),
    radius: (id) => {
      const e = entities[id];
      if (e.type === 'circle') return e.r;
      const [cx, cy] = xy(e.c);
      const [px, py] = xy(e.p1);
      return Math.hypot(px - cx, py - cy);
    },
  };
}

// A copy of the sketch with every missing stored sign filled from the geometry as drawn.
// Signs that are already present are kept.
export function captureSigns(sketch) {
  assertValid(sketch);
  const out = structuredClone(sketch);
  const geom = rawGeometry(out);
  for (const c of out.constraints || []) {
    const kinds = c.refs.map((r) => geom.kind(r));
    if (hasSign(c, kinds) && c.sign === undefined) c.sign = signFromGeometry(c, geom);
  }
  return out;
}
