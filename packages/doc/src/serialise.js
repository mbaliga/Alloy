// Files that diff cleanly in git: the same document always gives the same text. Keys are in a fixed order (the ones named in `first`,
// then the rest A to Z), whatever order the program made them in, and lists named in `lines` (the steps, the elements) put one item on
// each line, so a change to one element is a change to one line. The text is plain JSON: JSON.parse reads it back.

const skipped = (v) => v === undefined || typeof v === 'function' || typeof v === 'symbol';
/** The keys of an object in the fixed order, without those JSON drops. Whole numbers come first, as JavaScript keeps them. */
function keysOf(v, rank) {
  const all = Object.keys(v).filter((k) => !skipped(v[k])); let n = 0; while (n < all.length && /^(0|[1-9]\d{0,8})$/.test(all[n])) n++;
  const rest = all.slice(n).sort((a, b) => { const ra = rank.get(a) ?? Infinity, rb = rank.get(b) ?? Infinity; return ra !== rb ? ra - rb : a < b ? -1 : a > b ? 1 : 0; }); return n ? [...all.slice(0, n), ...rest] : rest;
}
const ranks = (first) => new Map(first.map((k, i) => [k, i]));
const leaf = (v) => { if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('A document cannot hold Infinity or NaN.'); return Object.is(v, -0) ? 0 : v; } return v; };

/** Plain data with keys in the fixed order. undefined, functions and symbols are dropped as JSON drops them; -0 is 0. */
export function canonical(value, first = []) {
  const rank = ranks(first), walk = (v) => {
    if (v === null || typeof v !== 'object') return leaf(v);
    if (typeof v.toJSON === 'function') return walk(v.toJSON());
    if (Array.isArray(v)) return v.map((x) => { const w = walk(x); return skipped(w) ? null : w; });
    const out = {}; for (const k of keysOf(v, rank)) { const w = walk(v[k]); if (!skipped(w)) out[k] = w; } return out;
  };
  return walk(value);
}

/**
 * The document as text. options: first (keys to put first, in that order, at every level), lines (names of list keys, at any level,
 * whose items each take one line), indent (default 2), memo (a WeakMap of the caller's, which keeps the text of everything with an id that stands
 * on such a line, by identity: for documents whose parts are replaced and never written into, only what is new is then written out again).
 * Ends with a new line.
 */
export function stringify(value, { first = ['format', 'version', 'id', 'type', 'name'], lines = [], indent = 2, memo = null } = {}) {
  const one = new Set(lines), rank = ranks(first), pad = (n) => ' '.repeat(indent * n), plain = (v) => (v && typeof v === 'object' && typeof v.toJSON === 'function' ? plain(v.toJSON()) : v);
  const orders = new Map(), ordered = (v) => { // objects with the same keys have them in the same order: it is worked out once
    const ks = Object.keys(v), same = ks.join('\n'); for (const k of ks) if (skipped(v[k])) return keysOf(v, rank).map((q) => [q, `${JSON.stringify(q)}:`]); let o = orders.get(same); if (!o) orders.set(same, (o = keysOf(v, rank).map((k) => [k, `${JSON.stringify(k)}:`]))); return o;
  };
  const line = (x) => { // one value on one line
    if (typeof x === 'number') return `${leaf(x)}`; const v = plain(x); if (skipped(v)) return 'null'; if (v === null || typeof v !== 'object') return JSON.stringify(leaf(v)); if (Array.isArray(v)) return `[${v.map(line).join()}]`;
    const was = memo && v.id !== undefined ? memo.get(v) : undefined; if (was !== undefined) return was;
    let t = ''; for (const [k, name] of ordered(v)) t += (t ? ',' : '') + name + line(v[k]); t = `{${t}}`; if (memo && v.id !== undefined) memo.set(v, t); return t;
  };
  const print = (x, depth, key) => {
    const v = plain(x); if (v === null || typeof v !== 'object') return line(v);
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (one.has(key)) return '[\n' + v.map((q) => pad(depth + 1) + line(q)).join(',\n') + '\n' + pad(depth) + ']';
      if (v.every((q) => plain(q) === null || typeof plain(q) !== 'object')) return line(v); // a point or a short list of numbers stays on one line
      return '[\n' + v.map((q) => pad(depth + 1) + print(q, depth + 1, null)).join(',\n') + '\n' + pad(depth) + ']';
    }
    const ks = keysOf(v, rank); if (!ks.length) return '{}';
    return '{\n' + ks.map((k) => pad(depth + 1) + JSON.stringify(k) + ': ' + print(v[k], depth + 1, k)).join(',\n') + '\n' + pad(depth) + '}';
  };
  return print(value, 0, null) + '\n';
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
