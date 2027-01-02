// The words that ask for a smaller enclosure, in one place, so the planner's "is this a design request" test and its compaction rules read the
// same list (a word on one list and not the other used to fall through to the default enclosure without a word about it).
//
//   level 1 "compact":   compact, small, tiny, tight, slim, thin, mini, miniature, low profile, shrink ...
//   level 2 "super":     super / ultra / extremely / hyper + any of those, "as small (tight, compact...) as possible / as it can be / as you can",
//                        smallest, tightest, tiniest, slimmest, thinnest, most compact, minimal, minimum, minimise
//   relative:            "even smaller", "tighter", "more compact", "smaller still", "shrink it": one level tighter than the enclosure now
//   looser:              "less compact", "roomier", "looser", "bigger", "a bit larger": one level back
import { compactState, levelLabel, TIGHT_FIT } from '../../packages/core/src/compact.js';

const MINI = 'mini(?![ -]?(?:hdmi|usb|displayport|dp|pcie?|din|sd|jack))'; // "mini HDMI" is a connector
const ADJ = `(?:compact|small|tiny|tight|slim|thin|${MINI}|miniature|minimal|low[- ]profile)`;
const BASE = `(?:compact|small(?:er|est)?|tiny|tinier|tiniest|${MINI}|miniature|tight(?:er|est|ly)?|slim(?:mer|mest)?|thin(?:ner|nest)?|minimal|minimum|minimi[sz]\\w*|low[- ]profile|shrunk|shrink\\w*|squeez\\w+|most compact|more compact|more tightly)`;
/** Every word that means "make it small". The planner's design test and compaction rules both use it. */
export const COMPACT_ANY = new RegExp(`\\b${BASE}\\b|\\bas small as\\b|\\bas (?:tight|compact|slim|thin|tiny) as\\b`);
const SUPER = [
  new RegExp(`\\b(?:super|ultra|extremely|hyper|incredibly|insanely|maximally)[- ]?${ADJ}`),
  new RegExp(`\\bas (?:small|tight|compact|tiny|slim|thin|short|minimal)(?:ly)? as (?:possible|it can be|it can get|you can|can be|it gets|physically possible|reasonably possible)\\b`),
  /\b(?:smallest|tightest|tiniest|slimmest|thinnest|most compact|minimal|minimum|minimi[sz]e\w*)\b/,
];
const MORE = /\b(?:smaller|tighter|more compact|more tightly|slimmer|tinier|thinner|shrink\w*|squeez\w+)\b/;
const LESS = /\b(?:less compact|less tight|looser|roomier|bigger|larger|more room|more space|loosen\w*|relax\w*|not (?:so|as|that) (?:compact|tight|small))\b/;

/**
 * Read the compaction words of a request against the project.
 * Returns { words: bool (any compaction word), level: 0|1|2|null (absolute), step: +1|-1|0 (relative to the enclosure now),
 *           target: the level the request ends at or null, atFloor: bool, label: string for the reply }.
 * A two-part case has one step, the fit round its parts (compactState step and top). other: the sentence asks for another way of closing the case, so what it is now does not count.
 */
export function readCompact(text, project, { other = false } = {}) {
  const t = String(text || '').toLowerCase();
  const now = project ? compactState(project) : null, st = now && now.two && other ? null : now, called = (l) => (st && st.two ? l ? `${TIGHT_FIT} mm round the parts` : 'normal' : levelLabel(l));
  const out = { words: false, level: null, step: 0, target: null, atFloor: false, label: '' };
  const less = LESS.test(t) && (!!st || /\b(?:less compact|less tight|looser|roomier)\b/.test(t));
  const any = COMPACT_ANY.test(t) || less;
  if (!any) return out;
  out.words = true;
  const isSuper = SUPER.some((re) => re.test(t));
  if (less && !isSuper) {
    // "less compact": one level back (at normal there is nothing to give back)
    out.step = -1; out.target = st ? Math.max(0, st.step - 1) : 0; out.label = out.target === (st ? st.step : 0) ? 'already at the normal size' : `one step looser (${called(out.target)})`;
    return out;
  }
  if (isSuper && !(st && st.two)) { out.level = 2; out.target = 2; out.label = 'super compact'; return out; }
  // a comparative against an enclosure that exists is a step; against none it is "compact"
  if (st && (st.two || MORE.test(t))) {
    out.step = 1; out.target = Math.min(st.top, st.step + 1); out.atFloor = st.step >= st.top;
    out.label = out.atFloor ? "already at the smallest under Forge's rules" : `${MORE.test(t) ? 'one step tighter' : 'compact'} (${called(out.target)})`;
    return out;
  }
  out.level = 1; out.target = 1; out.label = 'compact';
  return out;
}
