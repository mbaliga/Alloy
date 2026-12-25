// Files that diff cleanly in git: the same document always gives the same text. Keys are in a fixed order (the ones named in `first`,
// then the rest A to Z), whatever order the program made them in, and lists named in `lines` (the steps, the elements) put one item on
// each line, so a change to one element is a change to one line. The text is plain JSON: JSON.parse reads it back.

/** Plain data with keys in the fixed order. undefined, functions and symbols are dropped as JSON drops them; -0 is 0. */
export function canonical(value, first = []) {
  const rank = new Map(first.map((k, i) => [k, i]));
  const order = (a, b) => { const ra = rank.has(a) ? rank.get(a) : Infinity, rb = rank.has(b) ? rank.get(b) : Infinity; return ra !== rb ? ra - rb : a < b ? -1 : a > b ? 1 : 0; };
  const walk = (v) => {
    if (v === null || typeof v !== 'object') { if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('A document cannot hold Infinity or NaN.'); return Object.is(v, -0) ? 0 : v; } return v; }
    if (typeof v.toJSON === 'function') return walk(v.toJSON());
    if (Array.isArray(v)) return v.map((x) => { const w = walk(x); return w === undefined || typeof w === 'function' || typeof w === 'symbol' ? null : w; });
    const out = {};
    for (const k of Object.keys(v).sort(order)) { const w = walk(v[k]); if (w !== undefined && typeof w !== 'function' && typeof w !== 'symbol') out[k] = w; }
    return out;
  };
  return walk(value);
}

/**
 * The document as text. options: first (keys to put first, in that order, at every level), lines (names of list keys, at any level,
 * whose items each take one line), indent (default 2). Ends with a new line.
 */
export function stringify(value, { first = ['format', 'version', 'id', 'type', 'name'], lines = [], indent = 2 } = {}) {
  const one = new Set(lines), pad = (n) => ' '.repeat(indent * n);
  const print = (v, depth, key) => {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (one.has(key)) return '[\n' + v.map((x) => pad(depth + 1) + JSON.stringify(x)).join(',\n') + '\n' + pad(depth) + ']';
      if (v.every((x) => x === null || typeof x !== 'object')) return JSON.stringify(v); // a point or a short list of numbers stays on one line
      return '[\n' + v.map((x) => pad(depth + 1) + print(x, depth + 1, null)).join(',\n') + '\n' + pad(depth) + ']';
    }
    const ks = Object.keys(v); if (!ks.length) return '{}';
    return '{\n' + ks.map((k) => pad(depth + 1) + JSON.stringify(k) + ': ' + print(v[k], depth + 1, k)).join(',\n') + '\n' + pad(depth) + '}';
  };
  return print(canonical(value, first), 0, null) + '\n';
}

/**
 * Reads a saved file and checks it is one of ours: returns the parsed data, or throws with a plain reason.
 * options: format (the value expected), version (the newest this app reads), name ("Alloy Plan"), thing ("plan", for "This plan was made
 * with a newer version"), formatKey and versionKey (default 'format' and 'version'; Build uses 'app' and 'v').
 */
export function readFile(text, { format, version, name, thing = 'file', formatKey = 'format', versionKey = 'version' }) {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (_) { throw new Error(`This is not an ${name} file: it cannot be read as one.`); }
  checkFormat(data, { format, version, name, thing, formatKey, versionKey });
  return data;
}
/** Throws "This is not an X file", "This … was made with a newer version of X" or "… is damaged" for data that is not ours to open. Returns its version. */
export function checkFormat(data, { format, version, name, thing = 'file', formatKey = 'format', versionKey = 'version' }) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || data[formatKey] !== format) throw new Error(`This is not an ${name} file.`);
  const v = data[versionKey];
  if (!Number.isInteger(v) || v < 1) throw new Error(`This ${thing} is damaged: it does not say which version of ${name} made it.`);
  if (v > version) throw new Error(`This ${thing} was made with a newer version of ${name}. Update ${name} to open it.`);
  return v;
}
