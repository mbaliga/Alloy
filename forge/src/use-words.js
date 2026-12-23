// Plain words for how the device is used over time ("runs 10 minutes on and 20 off", "on for 30 seconds every 5 minutes", "once in a while: 20 s every hour",
// "a single 15 minute run", "continuous") read into the use profile of the heat analyses (analysis/shared/use-profile.js). Pure rules, no model: the same
// vocabulary the no-key prompt (local-prompt.js) understands. Anything it cannot read as numbers is a labelled preset marked `assumed`.
import { USE_PRESETS, validateUse, useWords } from '../../packages/core/analysis/shared/use-profile.js';

const UNIT = '(?:s|secs?|seconds?|min|mins|minutes?|h|hrs?|hours?|d|days?)';
const NUM = '(\\d+(?:\\.\\d+)?)';
const D = `${NUM}\\s*(${UNIT})\\b`;
const secs = (n, u) => { u = (u || 's').toLowerCase(); const f = /^d/.test(u) ? 86400 : /^h/.test(u) ? 3600 : /^m/.test(u) ? 60 : 1; return +(parseFloat(n) * f).toFixed(3); };
const unitOnly = '(?:(?:an?|one)\\s+)?(hour|minute|day|min|hr|h)\\b';
const preset = (id) => { const p = USE_PRESETS.find((x) => x.id === id); return { ...p.use, assumed: true }; };

/** readUse(lowercased text) -> { use, said } | { note } | null. `use` null means "always on". */
export function readUse(t) {
  t = String(t || '').toLowerCase();
  const done = (use, extra = '') => { try { validateUse(use); } catch (e) { return { note: `I ignored the use: ${e.message}.` }; } return { use, said: `use ${use ? useWords(use) : 'always on'}${extra}` }; };
  let m;
  // "10 minutes on and 20 off" / "10 min on, 20 min off" / "on 2 hours, off 1 hour"
  if ((m = new RegExp(`${D}\\s*(?:on|running|active|of use|of heat)\\b[^.;]*?${NUM}\\s*(${UNIT})?\\s*(?:off|idle|rest|asleep|sleep|standby)\\b`).exec(t))) return done({ mode: 'cycle', on_s: secs(m[1], m[2]), off_s: secs(m[3], m[4] || m[2]) });
  if ((m = new RegExp(`\\bon(?:\\s+for)?\\s*${D}[^.;]*?\\boff(?:\\s+for)?\\s*${NUM}\\s*(${UNIT})?`).exec(t))) return done({ mode: 'cycle', on_s: secs(m[1], m[2]), off_s: secs(m[3], m[4] || m[2]) });
  // "on for 30 seconds every 5 minutes" / "20 s every hour" / "30 s once an hour" / "2 minutes each hour"
  const per = `(?:every|each|per|once an?|a|once every)\\s*(?:${NUM}\\s*(${UNIT})\\b|${unitOnly})`;
  if ((m = new RegExp(`${D}[^.;]*?\\b${per}`).exec(t))) {
    const on = secs(m[1], m[2]), P = m[3] ? secs(m[3], m[4]) : secs(1, m[5]);
    if (!(P > on)) return { note: `I ignored the use: the on time must be shorter than the period.` };
    return done({ mode: 'cycle', on_s: on, off_s: +(P - on).toFixed(3) });
  }
  if (/\b(?:continuous(?:ly)?|always on|all the time|non[- ]?stop|constantly|around the clock|24\s*\/\s*7|never (?:turns?|switch(?:es)?) off)\b/.test(t)) return done(null);
  // a single run: "a single 15 minute run", "one burst of 90 seconds", "runs once for 10 minutes"
  if (/\b(?:single|one[- ]off|one[- ]time|one (?:burst|run|use|session|shot)|just once|only once|once only|a (?:short )?burst|runs? once|used once)\b/.test(t) && (m = new RegExp(D).exec(t))) return done({ mode: 'once', on_s: secs(m[1], m[2]) });
  // no numbers: a preset the person did not choose, labelled ASSUMED
  if (/\b(?:once in a while|now and then|every so often|occasional(?:ly)?|sometimes|rarely|from time to time|infrequent(?:ly)?)\b/.test(t)) return done(preset('nowthen'), ' (assumed: say the numbers to change it)');
  if (/\b(?:on and off|in intervals|intermittent(?:ly)?|in bursts|duty cycl\w*|cycl(?:es|ing))\b/.test(t)) return done(preset('onoff'), ' (assumed: say the numbers to change it)');
  return null;
}
