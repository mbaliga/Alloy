// An independent check of a solved sketch: each constraint measured with plain geometry
// (atan2 for angles, distances for tangency), written separately from the solver's residuals.
// Returns [{ id, error }] for every constraint, the error in millimetres or degrees.

const DEG = 180 / Math.PI;

export function measure(sketch, original = sketch) {
  const pts = sketch.points;
  const ents = sketch.entities || {};
  const xy = (id) => [pts[id].x, pts[id].y];
  const kind = (id) => (pts[id] ? 'point' : ents[id].type);
  const radius = (id) => {
    const e = ents[id];
    if (e.type === 'circle') return e.r;
    const [cx, cy] = xy(e.c); const [px, py] = xy(e.p1);
    return Math.hypot(px - cx, py - cy);
  };
  const lineOf = (id) => { const l = ents[id]; return [xy(l.p1), xy(l.p2)]; };
  const heading = (id) => { const [[ax, ay], [bx, by]] = lineOf(id); return Math.atan2(by - ay, bx - ax) * DEG; };
  const len = (id) => { const [[ax, ay], [bx, by]] = lineOf(id); return Math.hypot(bx - ax, by - ay); };
  const signedDist = (pid, lid) => {
    const [[ax, ay], [bx, by]] = lineOf(lid); const [qx, qy] = xy(pid);
    return ((bx - ax) * (qy - ay) - (by - ay) * (qx - ax)) / Math.hypot(bx - ax, by - ay);
  };
  const wrap = (a, period) => { let x = ((a % period) + period) % period; if (x > period / 2) x -= period; return x; };
  const out = [];
  for (const [id, e] of Object.entries(ents)) {
    if (e.type === 'arc') {
      const [cx, cy] = xy(e.c); const [ex, ey] = xy(e.p2);
      out.push({ id: `arc:${id}`, error: Math.abs(Math.hypot(ex - cx, ey - cy) - radius(id)) });
    }
  }
  for (const [id, p] of Object.entries(original.points)) {
    if (p.fixed) out.push({ id: `fixed:${id}`, error: Math.hypot(pts[id].x - p.x, pts[id].y - p.y) });
  }
  for (const c of sketch.constraints || []) {
    const [r0, r1] = c.refs;
    const k = c.refs.map(kind);
    let error = 0;
    switch (c.type) {
      case 'coincident': {
        const pi = k[0] === 'point' ? 0 : 1;
        const p = c.refs[pi]; const o = c.refs[1 - pi];
        if (k[1 - pi] === 'point') { const [a, b] = [xy(p), xy(o)]; error = Math.hypot(a[0] - b[0], a[1] - b[1]); }
        else if (k[1 - pi] === 'line') error = Math.abs(signedDist(p, o));
        else { const [cx, cy] = xy(ents[o].c); const [qx, qy] = xy(p); error = Math.abs(Math.hypot(qx - cx, qy - cy) - radius(o)); }
        break;
      }
      case 'parallel': error = Math.abs(wrap(heading(r1) - heading(r0), 180)); break;
      case 'perpendicular': error = Math.abs(Math.abs(wrap(heading(r1) - heading(r0), 180)) - 90); break;
      case 'angle': error = Math.abs(wrap(heading(r1) - heading(r0) - c.value, 360)); break;
      case 'horizontal': case 'vertical': {
        const [[ax, ay], [bx, by]] = k[0] === 'line' ? lineOf(r0) : [xy(r0), xy(r1)];
        error = Math.abs(c.type === 'horizontal' ? by - ay : bx - ax);
        break;
      }
      case 'equal': error = k[0] === 'line' ? Math.abs(len(r0) - len(r1)) : Math.abs(radius(r0) - radius(r1)); break;
      case 'radius': error = Math.abs(radius(r0) - (c.diameter ? c.value / 2 : c.value)); break;
      case 'distance': {
        if (k[0] === 'point' && k[1] === 'point') {
          const [a, b] = [xy(r0), xy(r1)];
          if (c.axis) {
            const d = c.axis === 'x' ? b[0] - a[0] : b[1] - a[1];
            error = Math.abs(Math.abs(d) - c.value) + (c.sign !== undefined && d * c.sign < 0 && c.value > 0 ? 1 : 0);
          } else error = Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - c.value);
        } else {
          const pi = k[0] === 'point' ? 0 : 1;
          const d = signedDist(c.refs[pi], c.refs[1 - pi]);
          error = Math.abs(Math.abs(d) - c.value) + (c.sign !== undefined && d * c.sign < 0 && c.value > 0 ? 1 : 0);
        }
        break;
      }
      case 'tangent': {
        if (k.includes('line')) {
          const li = k[0] === 'line' ? 0 : 1;
          const ro = c.refs[1 - li];
          const d = signedDist(ents[ro].c, c.refs[li]);
          error = Math.abs(Math.abs(d) - radius(ro)) + (c.sign !== undefined && d * c.sign < 0 ? 1 : 0);
        } else {
          const [ax, ay] = xy(ents[r0].c); const [bx, by] = xy(ents[r1].c);
          const d = Math.hypot(bx - ax, by - ay);
          const outside = Math.abs(d - (radius(r0) + radius(r1)));
          const inside = Math.abs(d - Math.abs(radius(r0) - radius(r1)));
          error = c.sign === -1 ? inside : c.sign === 1 ? outside : Math.min(inside, outside);
        }
        break;
      }
      case 'fixed': {
        for (const ref of c.refs) {
          const ids = kind(ref) === 'point' ? [ref] : Object.entries(ents[ref]).filter(([key]) => ['p1', 'p2', 'c'].includes(key)).map(([, v]) => v);
          for (const p of ids) error = Math.max(error, Math.hypot(pts[p].x - original.points[p].x, pts[p].y - original.points[p].y));
          if (kind(ref) === 'circle') error = Math.max(error, Math.abs(ents[ref].r - original.entities[ref].r));
        }
        break;
      }
      default: throw new Error(`check: unknown type ${c.type}`);
    }
    out.push({ id: c.id, error });
  }
  return out;
}

export function worst(sketch, original) {
  return measure(sketch, original).reduce((a, b) => (b.error > a.error ? b : a), { id: null, error: 0 });
}
