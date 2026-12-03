// Is AI available right now, and if not, why and what still works. Pure functions plus one network check (the Alloy
// access-code check, which costs nothing: the server confirms the code without calling the model). Node-testable.
import { PROVIDERS, needsKey } from './ai.js';

/** What works with no model at all, and what needs one. Shown in the "No AI" note in the prompt bar. */
export const WORKS_WITHOUT_AI = [
  'Modelling by hand: Add, Params, Layers, move and rotate, undo',
  'Templates, import (STEP, STL, OBJ, PCB assembly) and export',
  'Checks and the scorecard',
  'Analysis: heat, airflow, strength and durability',
  'Plain-word prompts read by rules, e.g. "bullet enclosure, 2 mm walls" or "how hot does it get"',
];
export const NEEDS_AI = [
  'Free-form requests in the prompt',
  'Typing values in words',
  'Design loops (designer, critic and reviewers)',
];

export const MIN_CODE = 8; // the server ignores shorter codes

/**
 * Check an Alloy access code with the server. Never throws.
 * -> { state: 'ok'|'empty'|'short'|'bad'|'off'|'busy'|'offline'|'error', name?, models?, message }
 */
export async function checkAccess(code, { base = PROVIDERS.alloy.base, fetchImpl = globalThis.fetch, signal } = {}) {
  const c = String(code || '').trim();
  if (!c) return { state: 'empty', message: 'Enter the access code you were given.' };
  if (c.length < MIN_CODE) return { state: 'short', message: `Too short: access codes are at least ${MIN_CODE} characters.` };
  let r, j = {};
  try {
    r = await fetchImpl(base, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-alloy-access': c }, body: JSON.stringify({ check: true }) });
    j = await r.json().catch(() => ({}));
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    return { state: 'offline', message: 'Could not reach Alloy Forge to check the code. Check the connection and try again.' };
  }
  if (r.ok && j.ok) return { state: 'ok', name: j.name || '', models: j.models || [], message: `Code accepted${j.name ? ` (${j.name})` : ''}. AI is on, on Alloy credits.` };
  if (r.status === 401) return { state: 'bad', message: 'Code not recognised. Check it, or ask for a new one.' };
  if (r.status === 503) return { state: 'off', message: 'Alloy credits are not switched on for this site yet.' };
  if (r.status === 429) return { state: 'busy', message: 'Too many requests on this code just now. Wait a minute.' };
  if (r.status === 404) return { state: 'off', message: 'Alloy credits are only available on forge.asystemofcells.com.' };
  return { state: 'error', message: (j && j.error && j.error.message) || `The check failed (${r.status}).` };
}

/**
 * Whether the prompt can use a model with this configuration.
 * env: { hosted: bool (window.claude present), device: bool (an on-device model is reachable) }
 * -> { on, reason (when off), via (when on) }
 */
export function aiState(cfg, access, env = {}) {
  const p = cfg && cfg.provider, label = (PROVIDERS[p] && PROVIDERS[p].label) || p;
  if (!p || p === 'rules') return { on: false, reason: 'No AI provider is selected, so plain words are read by rules.' };
  if (p === 'claude' && !env.hosted) return { on: false, reason: 'Built-in Claude only works on the hosted page. Pick a provider in Settings.' };
  if (p === 'device' && !env.device) return { on: false, reason: 'This device has no built-in model Forge can reach.' };
  if (needsKey(cfg) && !cfg.key) return { on: false, reason: p === 'alloy' ? 'No access code entered yet.' : `No API key for ${label} yet.` };
  if (p === 'alloy' && access && ['short', 'bad', 'off', 'empty'].includes(access.state)) return { on: false, reason: access.message };
  return { on: true, via: p === 'alloy' && access && access.state === 'ok' ? `Alloy credits${access.name ? ` (${access.name})` : ''}` : label };
}
