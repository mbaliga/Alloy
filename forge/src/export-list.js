// What the Export menu offers, and the build every part of the page can read before the first one has landed. No DOM.

/** The build on the page, or an empty one: until the first build lands there is nothing to show, pick or save, and that is no error. */
export const builtOr = (result) => result || { bodies: [], refs: [], status: {} };
/** [{ label, kind, body? }] in menu order. The project file is always there; a file with a shape in it waits for the build that is running. */
export const exportList = (result) => [
  { label: 'STEP', kind: 'step' }, { label: 'STL (all bodies)', kind: 'stl' }, ...builtOr(result).bodies.filter((b) => !b.ghost).map((b) => ({ label: `STL: ${b.name}`, kind: 'stl', body: b.name })),
  { label: 'OBJ', kind: 'obj' }, { label: '3MF (print plate)', kind: '3mf' }, { label: 'Report (.html)', kind: 'report' }, { label: 'Project (.json)', kind: 'json' },
];
