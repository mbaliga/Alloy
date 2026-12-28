// Sketches from Alloy Draft (.alloy-sketch): Draft's rectangles, ellipses and paths as Forge sketch features on the xy plane, added to
// the open project beside what is there. Every value is checked here, so a damaged or edited file is refused in words, never half read.
// No DOM, no dependencies: main.js passes Forge's own defaultFeature.
export const SKETCH_FORMAT = 'alloy-sketch';
const SHAPES = { rect: ['w', 'h'], rounded_rect: ['w', 'h', 'r'], circle: ['w'], ellipse: ['w', 'h'], points: [] };
const num = (v, what) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw new Error(`${what} is not a number Forge can use.`); return String(n); };

/** True when parsed JSON is a sketch file from Draft. */
export const isDraftSketch = (j) => !!j && typeof j === 'object' && j.format === SKETCH_FORMAT;

/**
 * The sketch features for a Draft sketch file (its parsed JSON): { features, names }. makeFeature(over) is Forge's
 * defaultFeature('sketch', over); `taken` holds the feature names already in the project, so new names never collide.
 */
export function sketchFeatures(j, { makeFeature, taken = new Set() }) {
  if (!isDraftSketch(j)) throw new Error('This is not a sketch file from Alloy Draft.');
  if (j.version !== 1) throw new Error('This sketch file is from a newer Alloy Draft. Update Forge to open it.');
  if (!Array.isArray(j.sketches) || !j.sketches.length) throw new Error('This sketch file has no sketches in it.');
  if (j.sketches.length > 500) throw new Error('This sketch file has more than 500 sketches, more than one project should take at once.');
  const used = new Set(taken), features = [];
  j.sketches.forEach((s, i) => {
    const what = `Sketch ${i + 1}`; if (!s || typeof s !== 'object' || !(s.shape in SHAPES)) throw new Error(`${what} has a shape Forge does not know.`);
    let name = String(s.name || 'Sketch').replace(/[\u0000-\u001f|]/g, ' ').trim().slice(0, 60) || 'Sketch', k = 2; const base = name; while (used.has(name)) name = `${base} ${k++}`; used.add(name);
    const over = { name, body: 'Sketches', plane: 'xy', offset: '0', shape: s.shape };
    if (s.shape === 'points') {
      if (!Array.isArray(s.pts) || s.pts.length < 2 || s.pts.length > 20000) throw new Error(`${what} (${name}) needs between 2 and 20,000 points.`);
      over.pts = s.pts.map((p, j2) => { if (!Array.isArray(p) || p.length < 2 || p.length > 3) throw new Error(`${what} (${name}): point ${j2 + 1} is not [u, v] or [u, v, bulge].`); return p.map((v, m) => num(v, `${what} (${name}): point ${j2 + 1}`)).map((v, m) => (m === 2 && v === '0' ? null : v)).filter((v) => v !== null); });
      over.closed = s.closed === 'open' ? 'open' : 'closed';
      if (over.closed === 'closed' && over.pts.length < 3) throw new Error(`${what} (${name}) is closed but has fewer than 3 points.`);
    } else {
      for (const f of SHAPES[s.shape]) { over[f] = num(s[f], `${what} (${name}): ${f}`); if (!(Number(over[f]) > 0)) throw new Error(`${what} (${name}): ${f} has to be above zero.`); }
      over.cx = num(s.cx ?? 0, `${what} (${name}): cx`); over.cy = num(s.cy ?? 0, `${what} (${name}): cy`);
    }
    features.push(makeFeature(over));
  });
  return { features, names: features.map((f) => f.name) };
}
