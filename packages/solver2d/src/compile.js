// Compile: validate, merge coincident points, fix what is fixed, lay out the unknowns and build
// one equation per remaining constraint (plus each arc's built-in rule).

import { assertValid, hasSign, signFromGeometry } from './sketch.js';
import {
  Equation, radiusTerm, cosSin,
  makeDistancePP, makeAxisDistance, makePointLine, makePointRound, makeHV, makeParallel,
  makePerpendicular, makeAngle, makeEqualLines, makeEqualRadii, makeRadius, makeTangentLine,
  makeTangentRounds, makeArcRule,
} from './equations.js';

export const POS_REL = 1e-9; // relative tolerance: positions, residuals, lengths

export function sketchScale(GX, GY, GR, values) {
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (let g = 0; g < GX.length; g++) {
    minX = Math.min(minX, GX[g]); maxX = Math.max(maxX, GX[g]);
    minY = Math.min(minY, GY[g]); maxY = Math.max(maxY, GY[g]);
  }
  let S = GX.length ? Math.max(maxX - minX, maxY - minY) : 0;
  for (let j = 0; j < GR.length; j++) S = Math.max(S, 2 * Math.abs(GR[j]));
  for (const v of values) S = Math.max(S, Math.abs(v));
  return S > 0 ? S : 1;
}

export function compile(input) {
  assertValid(input);
  const sk = structuredClone(input);
  const entities = sk.entities || {};
  const constraints = sk.constraints || [];
  const pointIds = Object.keys(sk.points);
  const pIndex = new Map(pointIds.map((id, i) => [id, i]));
  const entIds = Object.keys(entities);
  const circleIds = entIds.filter((id) => entities[id].type === 'circle');
  const cIndex = new Map(circleIds.map((id, i) => [id, i]));
  const kind = (id) => (pIndex.has(id) ? 'point' : entities[id].type);
  const nP = pointIds.length;
  const nC = circleIds.length;

  // ---- union-find over points, with fixing, in document order ----
  const parent = Int32Array.from({ length: nP }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const sumX = new Float64Array(nP); const sumY = new Float64Array(nP); const cnt = new Int32Array(nP);
  const fixed = new Array(nP).fill(null); // root -> { x, y, by: [constraint index] }
  const merges = Array.from({ length: nP }, () => []); // root -> coincident constraint indices
  pointIds.forEach((id, i) => {
    const p = sk.points[id];
    sumX[i] = p.x; sumY[i] = p.y; cnt[i] = 1;
    if (p.fixed) fixed[i] = { x: p.x, y: p.y, by: [] };
  });
  const cFixed = new Array(nC).fill(null); // circle -> { by: [] }

  const rawGX = pointIds.map((id) => sk.points[id].x);
  const rawGY = pointIds.map((id) => sk.points[id].y);
  const S0 = sketchScale(rawGX, rawGY, circleIds.map((id) => entities[id].r),
    constraints.filter((c) => typeof c.value === 'number' && c.type !== 'angle').map((c) => c.value));
  const ptol = POS_REL * S0;

  const redundant = []; // constraint indices found at compile
  const conflicts = []; // { cIndex, against: [cIndex], extraEntities: [] }

  const union = (ra, rb, ci) => {
    const [r, o] = ra < rb ? [ra, rb] : [rb, ra];
    parent[o] = r;
    sumX[r] += sumX[o]; sumY[r] += sumY[o]; cnt[r] += cnt[o];
    if (fixed[r] && fixed[o]) fixed[r] = { x: fixed[r].x, y: fixed[r].y, by: [...fixed[r].by, ...fixed[o].by].sort((a, b) => a - b) };
    else fixed[r] = fixed[r] || fixed[o];
    merges[r] = [...merges[r], ...merges[o], ci].sort((a, b) => a - b);
  };

  const pointsOf = (id) => {
    const k = kind(id);
    if (k === 'point') return [id];
    const e = entities[id];
    if (k === 'line') return [e.p1, e.p2];
    if (k === 'circle') return [e.c];
    return [e.c, e.p1, e.p2];
  };

  constraints.forEach((c, ci) => {
    if (c.type === 'coincident' && kind(c.refs[0]) === 'point' && kind(c.refs[1]) === 'point') {
      const ra = find(pIndex.get(c.refs[0]));
      const rb = find(pIndex.get(c.refs[1]));
      if (ra === rb) { redundant.push(ci); return; }
      if (fixed[ra] && fixed[rb]) {
        const same = Math.abs(fixed[ra].x - fixed[rb].x) <= ptol && Math.abs(fixed[ra].y - fixed[rb].y) <= ptol;
        if (same) { union(ra, rb, ci); redundant.push(ci); return; }
        conflicts.push({ cIndex: ci, against: [...new Set([...fixed[ra].by, ...fixed[rb].by])].sort((a, b) => a - b) });
        return;
      }
      union(ra, rb, ci);
      return;
    }
    if (c.type === 'fixed') {
      let any = false;
      for (const ref of c.refs) {
        for (const pid of pointsOf(ref)) {
          const r = find(pIndex.get(pid));
          if (!fixed[r]) { fixed[r] = { x: sumX[r] / cnt[r], y: sumY[r] / cnt[r], by: [ci] }; any = true; }
        }
        if (kind(ref) === 'circle') {
          const j = cIndex.get(ref);
          if (!cFixed[j]) { cFixed[j] = { by: [ci] }; any = true; }
        }
      }
      if (!any) redundant.push(ci);
    }
  });

  // ---- groups and geometry ----
  const grp = new Int32Array(nP);
  const rootGroup = new Map();
  const groups = []; // { members: [point index], fixed, merges }
  for (let i = 0; i < nP; i++) {
    const r = find(i);
    if (!rootGroup.has(r)) {
      rootGroup.set(r, groups.length);
      groups.push({ members: [], fixed: fixed[r], merges: merges[r] });
    }
    grp[i] = rootGroup.get(r);
    groups[grp[i]].members.push(i);
  }
  const nG = groups.length;
  const GX = new Float64Array(nG); const GY = new Float64Array(nG);
  groups.forEach((g, gi) => {
    const r = find(g.members[0]);
    GX[gi] = g.fixed ? g.fixed.x : sumX[r] / cnt[r];
    GY[gi] = g.fixed ? g.fixed.y : sumY[r] / cnt[r];
  });
  const GR = Float64Array.from(circleIds, (id) => entities[id].r);

  // ---- unknowns ----
  const ux = new Int32Array(nG).fill(-1); const uy = new Int32Array(nG).fill(-1);
  const ur = new Int32Array(nC).fill(-1);
  const unkKind = []; const unkIdx = []; // 0: group x, 1: group y, 2: circle radius
  for (let g = 0; g < nG; g++) {
    if (groups[g].fixed) continue;
    ux[g] = unkKind.length; unkKind.push(0); unkIdx.push(g);
    uy[g] = unkKind.length; unkKind.push(1); unkIdx.push(g);
  }
  for (let j = 0; j < nC; j++) {
    if (cFixed[j]) continue;
    ur[j] = unkKind.length; unkKind.push(2); unkIdx.push(j);
  }

  // ---- stored signs, filled from the merged geometry where missing ----
  const geom = {
    xy: (id) => { const g = grp[pIndex.get(id)]; return [GX[g], GY[g]]; },
    entity: (id) => entities[id],
    kind,
    radius: (id) => {
      const e = entities[id];
      if (e.type === 'circle') return GR[cIndex.get(id)];
      const [cx, cy] = geom.xy(e.c); const [px, py] = geom.xy(e.p1);
      return Math.hypot(px - cx, py - cy);
    },
  };
  const signs = new Map();
  constraints.forEach((c) => {
    if (hasSign(c, c.refs.map(kind))) signs.set(c.id, c.sign !== undefined ? c.sign : signFromGeometry(c, geom));
  });

  // ---- equations: built-in arc rules first, then constraints in document order ----
  const eqs = [];
  const P = (id) => pIndex.get(id);
  for (const id of entIds) {
    const a = entities[id];
    if (a.type !== 'arc') continue;
    const e = new Equation('arc', -1, null, [id]);
    const c = e.pt(P(a.c)); const p1 = e.pt(P(a.p1)); const p2 = e.pt(P(a.p2));
    makeArcRule(e, c, p1, p2);
    e.rounds.push([id, { circle: false, cs: c, ps: p1 }]);
    eqs.push(e.finish());
  }
  const lineSlots = (e, id) => {
    const l = entities[id];
    const s = [e.pt(P(l.p1)), e.pt(P(l.p2))];
    e.lines.push([id, s[0], s[1]]);
    return s;
  };
  const round = (e, id) => {
    const R = radiusTerm(e, entities[id], cIndex.get(id), P);
    e.rounds.push([id, R]);
    return R;
  };
  // The first point of `as` merged with one of `bs`, or null.
  const sharedEnd = (as, bs) => as.find((a) => bs.some((b) => grp[P(a)] === grp[P(b)])) || null;
  const values = new Map();
  constraints.forEach((c, ci) => {
    const k = c.refs.map(kind);
    if (c.type === 'fixed') return;
    if (c.type === 'coincident' && k[0] === 'point' && k[1] === 'point') return;
    const e = new Equation(c.type, ci, c.id, c.refs.slice());
    if (typeof c.value === 'number') { e.value = c.value; values.set(c.id, c.value); }
    const sign = signs.get(c.id);
    e.sign = sign;
    switch (c.type) {
      case 'coincident': {
        const pi = k[0] === 'point' ? 0 : 1;
        const other = c.refs[1 - pi];
        const p = e.pt(P(c.refs[pi]));
        if (k[1 - pi] === 'line') {
          const [a, b] = lineSlots(e, other);
          makePointLine(e, p, a, b, 1);
        } else {
          const R = round(e, other);
          makePointRound(e, p, e.pt(P(entities[other].c)), R);
        }
        break;
      }
      case 'parallel': makeParallel(e, lineSlots(e, c.refs[0]), lineSlots(e, c.refs[1])); break;
      case 'perpendicular': makePerpendicular(e, lineSlots(e, c.refs[0]), lineSlots(e, c.refs[1])); break;
      case 'angle':
        e.cs = cosSin(c.value);
        makeAngle(e, lineSlots(e, c.refs[0]), lineSlots(e, c.refs[1]));
        break;
      case 'equal':
        if (k[0] === 'line') makeEqualLines(e, lineSlots(e, c.refs[0]), lineSlots(e, c.refs[1]));
        else makeEqualRadii(e, round(e, c.refs[0]), round(e, c.refs[1]));
        break;
      case 'horizontal': case 'vertical': {
        let a; let b;
        if (k[0] === 'line') {
          const l = entities[c.refs[0]];
          a = e.pt(P(l.p1)); b = e.pt(P(l.p2));
        } else { a = e.pt(P(c.refs[0])); b = e.pt(P(c.refs[1])); }
        makeHV(e, a, b, c.type === 'horizontal');
        break;
      }
      case 'tangent': {
        // Where a line and an arc, or two arcs, share an endpoint, "distance = radius" has its
        // maximum at the solution (zero gradient there), so the endpoint form is used instead:
        // the line is perpendicular to the radius at that end, or the two centres and the end
        // are in line.
        if (k.includes('line')) {
          const li = k[0] === 'line' ? 0 : 1;
          const rid = c.refs[1 - li];
          const ent = entities[rid];
          const line = entities[c.refs[li]];
          const end = ent.type === 'arc' ? sharedEnd([line.p1, line.p2], [ent.p1, ent.p2]) : null;
          const [a, b] = lineSlots(e, c.refs[li]);
          if (end) {
            const cs = e.pt(P(ent.c)); const qs = e.pt(P(end));
            e.rounds.push([rid, { circle: false, cs, ps: qs }]);
            makePerpendicular(e, [a, b], [cs, qs]);
          } else {
            const R = round(e, rid);
            makeTangentLine(e, e.pt(P(ent.c)), a, b, R, sign);
          }
        } else {
          const e1 = entities[c.refs[0]]; const e2 = entities[c.refs[1]];
          const end = e1.type === 'arc' && e2.type === 'arc' ? sharedEnd([e1.p1, e1.p2], [e2.p1, e2.p2]) : null;
          if (end) {
            const c1 = e.pt(P(e1.c)); const c2 = e.pt(P(e2.c)); const q = e.pt(P(end));
            e.rounds.push([c.refs[0], { circle: false, cs: c1, ps: q }], [c.refs[1], { circle: false, cs: c2, ps: q }]);
            makeParallel(e, [c1, q], [q, c2]);
          } else {
            const R1 = round(e, c.refs[0]); const R2 = round(e, c.refs[1]);
            makeTangentRounds(e, e.pt(P(e1.c)), e.pt(P(e2.c)), R1, R2, sign);
          }
        }
        break;
      }
      case 'distance': {
        if (k[0] === 'point' && k[1] === 'point') {
          const a = e.pt(P(c.refs[0])); const b = e.pt(P(c.refs[1]));
          if (c.axis) makeAxisDistance(e, a, b, c.axis, sign);
          else { makeDistancePP(e, a, b); e.zeroValue = c.refs[0]; }
        } else {
          const pi = k[0] === 'point' ? 0 : 1;
          const p = e.pt(P(c.refs[pi]));
          const [a, b] = lineSlots(e, c.refs[1 - pi]);
          makePointLine(e, p, a, b, sign);
        }
        break;
      }
      case 'radius':
        makeRadius(e, round(e, c.refs[0]), c.diameter === true);
        e.zeroValue = c.refs[0];
        break;
      default: throw new Error(`unhandled constraint type ${c.type}`);
    }
    eqs.push(e.finish());
  });

  // Gradient entry -> global unknown (or -1 when fixed).
  for (const e of eqs) {
    const gcol = new Int32Array(2 * e.pts.length + e.circs.length);
    e.pts.forEach((p, i) => { gcol[2 * i] = ux[grp[p]]; gcol[2 * i + 1] = uy[grp[p]]; });
    e.circs.forEach((j, t) => { gcol[2 * e.pts.length + t] = ur[j]; });
    e.gcol = gcol;
  }

  return {
    sketch: sk, constraints, entities, pointIds, pIndex, circleIds, cIndex, entIds, kind,
    grp, groups, cFixed, GX, GY, GR, ux, uy, ur,
    unkKind: Int32Array.from(unkKind), unkIdx: Int32Array.from(unkIdx),
    eqs, signs, values, redundant, conflicts,
  };
}
