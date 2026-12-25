// When does something new take the place of the open project without asking? Only when there is nothing in it to lose: an empty project, or
// the example board Forge opens with, exactly as it was built. Undo says nothing about that: it is empty after every reload. No DOM.
import { migrate } from '../../packages/core/src/model.js';
import { isEmptyProject } from './start-card.js';
import { starterProject } from './starter.js';

const flat = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x));

// the unit the person reads lengths in is written into every project (statusbar.js): it is a preference, not work
const bare = (P) => { const { units, ...settings } = P.settings || {}; return flat({ ...P, settings }); };

/** The example board with nothing done to it. A changed tag, power, name or setting makes it the person's own. */
export function isUntouchedStarter(P) {
  const ids = Object.keys((P && P.assets) || {});
  if (!P || (P.features || []).length || ids.length !== 1 || !P.assets[ids[0]].starter) return false;
  return bare(migrate(P)) === bare(migrate(starterProject(ids[0])));
}
/** True when the project holds something a person would miss: ask before replacing it. */
export const hasWork = (P) => !isEmptyProject(P) && !isUntouchedStarter(P);
