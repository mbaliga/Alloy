// Kernel exceptions are C++ or wasm text. Anything that looks like it is replaced by a plain sentence before a person reads it; our own messages pass through.
export const RAW = /not type|is null|Standard_|StdFail|BRep[A-Z_]|Geom_|TopoDS|OpenCascade|\bwasm\b|WebAssembly|\[object [A-Z]|unreachable|memory access|RuntimeError|Aborted/;
/** The text of an error with kernel wording removed: `fallback` stands in for it when it looks like kernel text. */
export function plainMsg(e, fallback = 'the kernel could not do this operation on this shape') {
  const m = String((e && e.message) || e);
  return RAW.test(m) ? fallback : m;
}
