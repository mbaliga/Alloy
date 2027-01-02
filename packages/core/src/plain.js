// Kernel exceptions are C++ or wasm text. Anything that looks like it is replaced by a plain sentence before a person reads it; our own messages pass through.
export const RAW = /not type|is null|Standard_|StdFail|BRep[A-Z_]|Geom_|TopoDS|OpenCascade|\bwasm\b|WebAssembly|\[object [A-Z]|unreachable|memory access|RuntimeError|Aborted/;
/** The text of an error with kernel wording removed: `fallback` stands in for it when it looks like kernel text. */
export function plainMsg(e, fallback = 'the kernel could not do this operation on this shape') {
  const m = String((e && e.message) || e);
  return RAW.test(m) ? fallback : m;
}
const NO_NUMBER = /(?:about |~ ?)?(?<![\w.])-?(?:NaN|Infinity)(?![\w])(?:\s*(?:mm[³²]?|cm³|%|°C?|g\b))?/g;
/** A check row as it may be shown: a size that could not be measured is said in words, never as "NaN mm", and a row that rests on one does not pass. */
export function shownRow(row) {
  const d = row && row.detail; if (typeof d !== 'string' || d.search(NO_NUMBER) < 0) return row;
  return { ...row, pass: /(?<![\w.])NaN/.test(d) ? false : row.pass, detail: d.replace(NO_NUMBER, '(not measured)') };
}
