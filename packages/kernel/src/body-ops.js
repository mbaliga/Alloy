// Body-level modelling ops that are the same on both kernels: combine, mirror_body, pattern_body, align. They work on the
// kernel's body map through a small adapter, so the Manifold mesh kernel and the OCCT B-rep kernel share one implementation:
//   adapter = { bounds(s) -> {min,max}, move(s, [x,y,z]) -> s', mirror(s, axis, offset) -> s', rotate(s, axis, deg, centre) -> s',
//               union(a, b), subtract(a, b), intersect(a, b), isEmpty(s) }
// Inputs are never consumed (an adapter copies where its kernel would consume a shape).
const AXI = { x: 0, y: 1, z: 2 };

/** A step that makes a body needs a name nothing has yet, or it would replace that body without a word. empty(shape): whether a shape holds nothing. */
export function freeBody(bodies, name, empty = () => false) {
  const s = bodies.get(name); if (s && !empty(s)) throw new Error(`there is a body called "${name}" already: give the new one another name`);
}

export function runBodyOp(f, bodies, k, num, vec) {
  const need = (name, what) => { const s = bodies.get(name); if (!s) throw new Error(`${what} "${name}" has nothing built yet: add something to it before "${f.name}"`); return s; };
  switch (f.type) {
    case 'combine': {
      const a = need(f.body, 'body'), b = need(f.tool, 'tool body');
      if (f.body === f.tool) throw new Error('combine needs two different bodies (target and tool)');
      const r = f.mode === 'subtract' ? k.subtract(a, b) : f.mode === 'intersect' ? k.intersect(a, b) : k.union(a, b);
      const out = f.result || f.body;
      if (k.isEmpty(r)) throw new Error(`${f.mode} of "${f.body}" and "${f.tool}" is empty: the bodies ${f.mode === 'intersect' ? 'do not overlap' : 'cancel out'}`);
      if (out !== f.body && !(out === f.tool && f.keepTool !== 'yes')) freeBody(bodies, out, k.isEmpty);
      if (f.keepTool !== 'yes') bodies.delete(f.tool); // before the result goes in: it may take the tool's name
      if (out !== f.body) bodies.delete(f.body);
      bodies.set(out, r);
      return;
    }
    case 'mirror_body': {
      const s = need(f.body, 'body'), ax = f.plane || 'x', c = k.mirror(s, ax, num(f.offset || '0'));
      if (f.into) { if (f.into === f.body) throw new Error('the copy needs a different name from the body (or leave it blank to join)'); freeBody(bodies, f.into, k.isEmpty); bodies.set(f.into, c); } else bodies.set(f.body, k.union(s, c));
      return;
    }
    case 'pattern_body': {
      const s = need(f.body, 'body'), n = Math.round(num(f.count || '1'));
      if (!(n >= 1 && n <= 200)) throw new Error('count must be 1 to 200');
      let set = [s];
      if (f.kind === 'polar') {
        const ang = num(f.angle), c = vec(f.center), step = Math.abs(ang) >= 360 ? ang / n : n > 1 ? ang / (n - 1) : 0;
        for (let i = 1; i < n; i++) set.push(k.rotate(s, f.axis || 'z', step * i, c));
      } else {
        const d = vec(f.step), n2 = f.kind === 'grid' ? Math.round(num(f.count2 || '1')) : 1, d2 = f.kind === 'grid' ? vec(f.step2) : [0, 0, 0];
        if (!(n2 >= 1 && n * n2 <= 400)) throw new Error('a grid holds 400 instances at most');
        set = [];
        for (let j = 0; j < n2; j++) for (let i = 0; i < n; i++) set.push(i || j ? k.move(s, [0, 1, 2].map((c) => d[c] * i + d2[c] * j)) : s);
      }
      bodies.set(f.body, set.slice(1).reduce((a, b) => k.union(a, b), set[0]));
      return;
    }
    case 'align': {
      const s = need(f.body, 'body'), bb = k.bounds(s);
      let ref;
      if (f.to) { if (f.to === f.body) throw new Error('align needs a different body to align to'); ref = k.bounds(need(f.to, 'reference body')); } else ref = { min: [0, 0, 0], max: [0, 0, 0] };
      const gap = num(f.gap || '0'), d = [0, 0, 0];
      for (const ch of f.axes || 'z') {
        const i = AXI[ch];
        if (f.mode === 'min') d[i] = ref.min[i] - bb.min[i];
        else if (f.mode === 'max') d[i] = ref.max[i] - bb.max[i];
        else if (f.mode === 'stack') d[i] = ref.max[i] + gap - bb.min[i];
        else d[i] = (ref.min[i] + ref.max[i]) / 2 - (bb.min[i] + bb.max[i]) / 2;
      }
      bodies.set(f.body, k.move(s, d));
      return;
    }
  }
  throw new Error('unknown body op ' + f.type);
}
