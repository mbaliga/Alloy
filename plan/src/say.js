// What went wrong, in words for a person. Plan's own errors are written for the screen; what a browser or a library throws is not.
import { explainModelError } from '../../packages/core/src/models.js';

const NET = /failed to fetch|load failed|networkerror|network request|network error|fetch failed|err_(internet|name|connection)/i, MACHINE = /is not (a function|iterable|defined|an object)|cannot (read|set|destructure|convert)|undefined|unexpected (token|end|identifier)|\bJSON\b|\bNaN\b|null is|reading '|decod|decompress|invalid (array|string|typed)|out of memory|maximum call/i;
/** e's own words when they were written for a person, else `or`. */
export function plain(e, or = 'That did not work. Nothing was changed.') { const m = String(e?.message || '').trim(); if (e?.said && m) return m; if (NET.test(m)) return 'This page cannot reach the web just now. Check the connection.'; return !m || MACHINE.test(m) || ['TypeError', 'RangeError', 'ReferenceError', 'URIError', 'InternalError'].includes(e?.name) ? or : m; }

export const PATIENCE = 90; // seconds a model may think before Plan stops waiting
/** The same for a model that did not answer as it should. why: 'stop' when the person stopped it, 'late' when it took too long. */
export function modelWords(cfg, e, why = '') {
  if (why === 'stop') return 'Stopped. Nothing was changed.'; if (why === 'late') return `The model did not answer in ${PATIENCE} seconds. Nothing was changed. Try again, or ask for less at once.`; const m = String(e?.message || e || '');
  if ((e?.status === 404 && /\bmodel\b/i.test(m)) || /\b(?:unknown|invalid|no such) model\b|\bmodel\b.{0,80}\b(?:not found|does not exist)\b/i.test(m)) return 'There is no model by that name. Check Model in Settings. Nothing was changed.';
  if (/valid JSON/i.test(m)) return 'The model answered with something Plan cannot use. Nothing was changed. Try saying it another way.'; if (/\b429\b|rate limit|overloaded|quota|credit balance|billing/i.test(m)) return `The model service is busy or its limit is used up. Nothing was changed. (${m.slice(0, 120)})`;
  const t = explainModelError(cfg, MACHINE.test(m) && !NET.test(m) ? new Error('something Plan cannot read') : e).replace(/\bthe Base URL\b/g, 'the Address in Settings'); return `${t[0].toUpperCase()}${t.slice(1)}${/[.)!?]$/.test(t) ? '' : '.'} Nothing was changed.`;
}
/** About how long the runs still take, once enough of them is done to tell. f: the part that is done, ms: the time it took. */
export function timeLeft(f, ms) { if (ms < 4000 || f < 0.03) return ''; const s = (ms / f - ms) / 1000; return s < 20 ? 'Nearly there' : s < 90 ? 'About a minute left' : `About ${Math.round(s / 60)} minutes left`; }
