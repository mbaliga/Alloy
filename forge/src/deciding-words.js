// When the word that decides a request is one the rules do not know, they ask instead of acting. "Make the front thicker" is about the front: thicker walls all round are
// not what was said, and naming "front" as not used afterwards does not undo them. A word that only says why or for whom ("for my workshop") decides nothing.
// Used by local-prompt.js for what changes a whole case that is there, and for an analysis that nobody asked to run.
const PLACE = 'front|back|rear|top|bottom|floor|roof|left|right|sides?|corners?|edges?|ends?|middle|cent(?:er|re)|inside|interior|lid|cap|cover|base|lip|rim';
const ONE_PLACE = new RegExp(`\\b(?:on|at|to|in|near|under|over|for|only|just)\\s+(?:the\\s+|its\\s+|my\\s+)?(?:(?:very|left|right|upper|lower|front|rear|back|top|bottom)\\s+)?(?:${PLACE})\\b(?!\\s+of the (?:case|box|enclosure))`);
const SOME_PARTS = /\bthe\s+(?:\w+\s+)?(?:parts|bits|areas?|spots?|sections?|places?)\b(?=.*\bthick)/;
/** The place or the part of the case that a request names, or null. */
export const onePlace = (text) => { const low = String(text || '').toLowerCase(), m = ONE_PLACE.exec(low) || SOME_PARTS.exec(low); return m ? m[0].trim() : null; };
const WHY = /\b(?:for|because|since|so that|so (?:it|i|we|the)|in order to|when|while|during|like)\b.*$/;
// words that wish more of the same thing, or only its tone
const MILD = /^(?:improve\w*|better|best|good|great|nice\w*|proper\w*|increase\w*|reduce\w*|raise|lower|higher|overall|entire\w*|whole|everything|version|maybe|perhaps|somewhat|fairly|super|slight\w*|possible|actually|basically|together|outdoors?|indoors?|today|tonight|tomorrow|quick\w*|first|next|last|latest|current|full|complete\w*|once|more|another|both)$/;
const RUN_ASKED = /\b(?:run|analy[sz]e|analysis|simulate|simulation|check|test|how|improve|estimate|calculate|work out|what)\b/;
const KIND = /\b(?:heat|thermal|temperature|hot|overheat\w*|cool\w*|airflow|air flow|flow|strength|strong|structural|stress|drop\w*|3d|voxel)\b/;

const CUT = /(\s*[,;]\s*|\.\s+|\s+(?:and|but|with|then|plus)\s+)/;
/** The wishes of a request, each with the word or the comma that stands before it. */
export function wishes(text) {
  const p = String(text || '').split(CUT), out = [{ sep: '', t: p[0] }];
  for (let i = 1; i < p.length; i += 2) out.push({ sep: p[i], t: p[i + 1] });
  return out.filter((w) => w.t.trim());
}
export const joined = (list) => list.map((w, i) => (i ? w.sep : '') + w.t).join('').trim();

/** What stops a wish from being done as read: { words, about } | null. r: what the rules made of it ({ ops, run, unread, asks }), hasCase: a case is there to be changed. */
export function doubtOf(text, r, hasCase) {
  const low = String(text || '').toLowerCase(), d = r.ops.find((o) => o.op === 'design_enclosure'), whole = hasCase && !!d, run = !!r.run && !r.ops.length;
  if (!whole && !run) return null;
  const said = low.replace(WHY, ' '), words = (r.unread || []).filter((w) => !MILD.test(w) && new RegExp(`(?<![\\w])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(said));
  if (run) return words.length && !(RUN_ASKED.test(low) && KIND.test(low) && !/\bsimulate\b(?!.*\b(?:heat|air|flow|drop|load)\b)/.test(low)) ? { words, about: r.run } : null;
  const place = d.vents != null ? null : onePlace(low), about = d.compact != null ? 'size' : d.wall != null ? 'wall' : d.style ? 'style' : d.clearance != null ? 'size' : d.architecture ? 'closing' : /\bscrew|\bbolt/.test(low) ? 'screws' : 'case';
  if (r.asks) return { words: [], about, ask: r.asks };
  const surface = about === 'style' ? /^(?:outside|exterior|surface|structure)$/ : about === 'wall' ? /^(?:plastic|material)$/ : null; if (surface) for (let i = words.length - 1; i >= 0; i--) if (surface.test(words[i])) words.splice(i, 1);
  if (about === 'screws' && words.length > 1) for (const w of ['screw', 'screws']) if (words.includes(w) && words.length > 1) words.splice(words.indexOf(w), 1); // the screws are understood, what to do to them is not
  return words.length || place ? { words: words.length ? words : [place], about } : null;
}

const RUNS = { thermal: 'heat', thermal3d: '3D heat', airflow: 'airflow', structural: 'strength' };
/** The question back: what was not understood, and the words that do the nearest thing. */
export function askBack(text, d, quoted) {
  const next = { wall: 'Every wall has the same thickness. For all of them, say "2 mm walls". For one spot, tap it and say "thicker here".', style: 'A look goes on the whole case. Is that what you want? Say "honeycomb pattern" or "organic shape".',
    size: 'The whole case gets smaller or bigger. Is that what you want? Say "smaller" or "2 mm wider".', closing: 'How should the case close? Say "snap-fit", "sliding lid" or "two halves with screws".',
    screws: 'The case places its own screws. For a case held shut by screws, say "two halves with screws". Or say "M3 screws" or "without screws".', case: 'What should change? Say "redesign the case", "2 mm walls" or "smaller".' }[d.about] || `Do you want an analysis? Say "run the ${RUNS[d.about] || 'heat'} analysis".`;
  return d.ask ? `${d.ask}` : `I do not know what to do with ${quoted(d.words)}${text.trim().split(/\s+/).length > d.words.length ? ` in "${text.trim()}"` : ''}. ${next}`;
}
