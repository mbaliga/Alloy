// "leave out the bolt", "the pins stick out", "keep the magnets inside", "the clamp is part of the old case": read by plain rules into set_part_role (src/part-ops.js),
// and, when an enclosure exists, the same design again so the body follows. A family name ("pin", "small parts", "bolt") or a part name picks what it is about;
// when a name fits more than one thing it says so and does nothing. Returns null when the words are not about roles (the other rules then get them).
import { findFamily, familiesOf, ROLE_LABEL } from '../../packages/core/src/device.js';
import { flat, nameWords } from './read-words.js';
import { findPartIn, manyParts, looseName } from './part-words.js';

const STOPW = /^(the|a|an|my|all|of|these|those|this|that|please)\s+/;
const clean = (s) => { let x = String(s || '').trim().replace(/[.!?]+$/, '').trim(); while (STOPW.test(x)) x = x.replace(STOPW, ''); return x.trim(); };
const RULES = [
  [/^(?:please\s+)?(?:leave out|ignore|skip|omit|exclude|do not wrap|don't wrap|dont wrap)\s+(.+)$/, 'out'],
  [/^(?:please\s+)?(?:let|make)\s+(.+?)\s+(?:stick|poke|protrude|show)s?\s+out$/, 'sticks'],
  [/^(?:please\s+)?(.+?)\s+(?:should\s+|must\s+|to\s+)?(?:stick|poke|protrude|show)s?\s+out$/, 'sticks'],
  [/^(?:please\s+)?(?:keep|wrap|put)\s+(.+?)\s+(?:inside|in the body|in the case|inside the body)$/, 'inside'],
  [/^(?:please\s+)?(.+?)\s+(?:is|are)\s+(?:part of\s+)?(?:the\s+)?old case$/, 'case'],
  [/^(?:please\s+)?treat\s+(.+?)\s+as\s+(?:part of\s+)?(?:the\s+)?old case$/, 'case'],
];

/** planRoles(text, project) -> { ops, run: null, say, understood } | null */
export function planRoles(text, project) {
  const ids = Object.keys((project && project.assets) || {}).filter((k) => project.assets[k] && project.assets[k].kind === 'assembly');
  if (!ids.length) return null;
  const t = String(text || '').toLowerCase().trim().replace(/\s+/g, ' ');
  let role = null, phrase = null;
  for (const [re, r] of RULES) { const m = t.match(re); if (m) { role = r; phrase = clean(m[1]); break; } }
  if (!role || !phrase || phrase.split(' ').length > 6) return null;
  const id = ids[ids.length - 1], a = project.assets[id], tail = ' (Read by rules: no AI model was used.)';
  const loose = looseName(project, phrase); if (loose) return { ops: [], run: null, understood: true, say: `Nothing changed. Do you mean the part ${loose.name}? "${phrase}" is only one word of its name. Say it with the whole name.${tail}` };
  let op, what;
  const p = findPartIn(project, phrase), byPart = () => { op = { op: 'set_part_role', asset: id, part: p.i, role }; what = `"${p.name}"`; };
  const ask = (names) => ({ ops: [], run: null, understood: true, say: `Nothing changed: ${manyParts(phrase, names)}. Name one of them.${tail}` });
  if (p.i != null && (p.how === 'exact' || /\d/.test(phrase))) byPart(); // "J1" is that part, however many families hold a J1
  else try { const f = findFamily(a, phrase), has = flat(f.label).split(' ').map((w) => w.replace(/s$/, '')); if (!nameWords(phrase).every((w) => has.includes(w.replace(/s$/, ''))) && f.key.toLowerCase() !== phrase) throw new Error('another word'); op = { op: 'set_part_role', asset: id, family: f.key, role }; what = `${f.count} ${f.label}${f.count > 1 && !/s$/.test(f.label) ? 's' : ''}`; }
  catch (e) {
    const fams = familiesOf(a).filter((f) => flat(f.label).includes(phrase.replace(/s$/, ''))).map((f) => f.label);
    if (p.i != null) byPart(); else if (/fits \d+ families/.test(e.message)) return { ops: [], run: null, understood: true, say: `Nothing changed: "${phrase}" fits more than one family: ${fams.slice(0, 5).join(', ')}. Name one of them.${tail}` }; else if (p.many) return ask(p.many); else return null; // not a family and not a part: the other rules may read it
  }
  const hasEnc = (project.features || []).some((f) => f.type === 'enclosure');
  return { ops: hasEnc ? [op, { op: 'design_enclosure', asset: id }] : [op], run: null, understood: true, say: `${what}: ${ROLE_LABEL[role]}.${hasEnc ? ' Wrapped again around the new roles.' : ' Say "slimmer body" or "organic shape" to wrap.'}${tail}` };
}
