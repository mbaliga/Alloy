// A project file as it comes from a person: read, or refused in words that say what to do. Pure.
import { migrate } from '../../packages/core/src/model.js';

const DAMAGED = 'This project file is damaged. Use an earlier copy, or Import > Recent projects.';
/** JSON, or `or` (when given) for what is none. */
export function readJson(text, ...or) { try { return JSON.parse(text); } catch (e) { if (or.length) return or[0]; throw e; } }
/** The project in a file, in the form this version works with. Throws the sentence to show. */
export function readProject(text) {
  const p = readJson(text, null); if (!p || typeof p !== 'object') throw new Error(DAMAGED);
  if (!('features' in p)) throw new Error('This is not a project file from Alloy Forge.');
  if (!Array.isArray(p.features) || p.features.some((f) => !f || typeof f !== 'object')) throw new Error(DAMAGED);
  try { return migrate(p); } catch (e) { throw new Error(e instanceof TypeError || e instanceof RangeError ? DAMAGED : String(e.message || e)); }
}
