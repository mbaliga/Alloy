// A request to the AI model that is never a dead end. When the model can't be reached (no connection, no answer in time, a service that is down or busy) the same words
// are read by Forge's own rules, and the reply says so; any other failure is said in plain words. The person can stop a request at any time. No DOM: main.js draws it.
//   askModel(turn) -> { out } | { stopped: true } | { away, why }      turn = what assist() takes (packages/core/src/ai.js); why = plain words
//   awayPlan(text, project, ctx) -> the plan the rules make (local-prompt.js), worded for someone who does have a model set up
import { assist, explainModelError, modelAway } from '../../packages/core/src/ai.js';
import { localPlan } from './local-prompt.js';

export const ANSWER_LIMIT_MS = 180000; // a model that thinks first can take a minute or two
export const AWAY_TAG = 'no AI: read by rules';
const RULED = /\s*\(Read by rules: no AI model was used\.\)/g;

export async function askModel({ limitMs = ANSWER_LIMIT_MS, ...turn }) {
  try { const out = await assist({ ...turn, limitMs }); return turn.signal && turn.signal.aborted ? { stopped: true } : { out }; }
  catch (e) { return turn.signal && turn.signal.aborted || e.name === 'AbortError' ? { stopped: true } : { away: modelAway(e), why: explainModelError(turn.cfg, e) }; }
}
export function awayPlan(text, project, ctx = {}) {
  const lp = localPlan(text, project, { ...ctx, away: true });
  return { ...lp, say: String(lp.say || '').replace(RULED, '').trim() };
}
/** The note behind the reply of a plan made while the model was away. */
export const awayNote = (why) => `${why} So Forge read this with its own rules. Send it again later for the model's answer.`;
