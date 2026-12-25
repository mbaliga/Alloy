// @alloy/doc: the document base every Alloy app can share. Typed ops with locks and authorship, undo and redo, ids that stay unique
// across branches, and files that diff cleanly in git. Plain ES modules, no dependencies, nothing about enclosures, streets or walls.
export { OpError, ACTORS, actorOf, defineOps, applyOps, tryOps } from './ops.js';
export { createHistory } from './history.js';
export { newId, isId, nextMark, seedMarks, randomBytes } from './ids.js';
export { canonical, stringify, readFile, checkFormat } from './serialise.js';
