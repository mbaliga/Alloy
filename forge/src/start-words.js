// A request in an empty project. Two things need no file: the board that comes with Forge ("design a pi zero enclosure") and a plain box and lid of a stated size ("box 100 x 60 x 30 mm").
// Each gives the project to start from, and the rest of the sentence is read on it, so one request makes the whole thing. Anything else is answered with the ways to begin. Pure.
import { emptyProject, wizardProject, WIZARD_DEFAULTS } from '../../packages/core/src/model.js';
import { wizardProblems } from '../../packages/core/src/box-lid.js';
import { starterProject, STARTER } from './starter.js';
import { sizesIn, CASE, inMm } from './read-words.js';
import { readWall } from './case-words.js';
import { sizedThing } from './size-subject.js';

export const nothingYet = (P) => !!P && !(P.features || []).length && !Object.keys(P.assets || {}).length;
const PI = '(?:raspberry\\s*)?(?:r?pi|raspberry)[\\s-]*(?:zero|0)(?:[\\s-]*(?:version|v)?\\s*2)?(?:[\\s-]*wh?\\b)?(?:\\s+(?:board|computer|pcb))?', PI_RE = new RegExp(`\\b${PI}(?![\\w])`, 'i');
/** Does a request name the board that comes with Forge? */
export const namesStarter = (text) => PI_RE.test(String(text || ''));
/** The request without that name: "design a pi zero enclosure" is "design a enclosure", and the name alone asks for a case. */
export function withoutStarter(text) {
  const t = String(text || '').replace(new RegExp(`\\s*\\b(?:for|around|round|of|that fits|to fit|to hold|fitting|on|with)\\s+(?:(?:a|an|the|my|our|this)\\s+)*${PI}(?![\\w])(?:'s)?`, 'gi'), ' ').replace(new RegExp(`\\b${PI}(?![\\w])(?:'s)?`, 'gi'), ' ').replace(/\s+/g, ' ').trim();
  return /[a-z]/i.test(t.replace(/\b(?:please|an?|the|my|i|want|need|have|got|make|build|create|design|me|for|with|and)\b/gi, '')) ? t : 'design an enclosure';
}
const LOAD = new RegExp(`^\\s*(?:please\\s+)?(?:load|open|show|import|use|add|start with|give me)\\s+(?:me\\s+)?(?:(?:a|an|the|my)\\s+)*${PI}\\s*[.!]?\\s*$`, 'i');
const OTHER_BOARD = /\b(raspberry pi(?: ?\d\w*(?: plus| model \w\+?)?| pico(?: ?\d)?(?: ?w)?)?|pi ?(?:3|4|5|pico)\w*|arduino(?: (?:uno|nano|mega|micro|leonardo|due|zero))?(?: r\d)?|esp-?(?:32|8266)(?:[- ]?[cs]\d)?|nodemcu|teensy(?: ?\d(?:\.\d)?)?|stm32\w*|blue ?pill|feather|xiao|jetson(?: nano)?|beagle ?bone\w*|orange ?pi\w*|banana ?pi\w*|micro:?bit|nucleo\w*|rp2040)\b/i;
export const WAYS = [{ act: 'pizero', label: 'Use the Pi Zero board' }, { act: 'upload', label: 'Upload a PCB' }, { act: 'box', label: 'Plain box and lid' }];
/** The same for a request: the board button carries on with a case that was asked for, and its wishes. */
export const waysFor = (text) => { const t = String(text || '').trim().replace(/[.!\s]+$/, ''), wants = new RegExp(`\\b(?:${CASE}|vents?|compact|honeycomb|design)\\b`, 'i').test(t); return WAYS.map((w) => (w.act === 'pizero' && wants ? { ...w, text: OTHER_BOARD.test(t) ? 'design an enclosure for the pi zero' : `${t} for the pi zero` } : w)); };
const NAMES = new RegExp(`\\b(?:(?:a|an|the|my|one|new|plain|simple|small|little|project|electronics?|plastic|rectangular|i|we|want|need|would like|make|build|create|design|generate|give me|me|please)\\s+)*(?:${CASE})(?:\\s+(?:and|with|plus)\\s+(?:a |an |its )?(?:lid|cover|cap))?\\b|\\b(?:with|and)\\s+(?:a |an )?(?:lid|cover|cap)\\b`, 'g');

/** The plain box and lid of a stated outside size: { project, rest, said } | { no } | null when no size of a box is said. */
function boxOf(text) {
  let t = ` ${inMm(String(text).toLowerCase())} `; if (!new RegExp(`\\b(?:${CASE})\\b`).test(t) && !/^\s*[\d.]+\s*(?:mm\s*)?(?:x|by|×)/.test(t)) return null;
  if (/\b(?:sketch|draw|extrude|cylinder|sphere|cone|tube|solid)\b/.test(t)) return null;
  const w = { ...WIZARD_DEFAULTS, ports: /\busb\b/.test(t) ? WIZARD_DEFAULTS.ports.map((p) => ({ ...p })) : [] }, own = readWall(t, null); if (own && own.wall) { w.wall = own.wall; t = own.rest; }
  const list = sizesIn(t).filter((q) => q.how === 'set'), at = (k) => list.find((q) => q.axis === k), L = at('length'), W = at('width'), H = at('height'); if (!L || !W) return null;
  const board = new RegExp(`\\b(?:pcb|board)\\b[^,;]*$`).test(t.slice(0, L.index)) || /^\s*(?:mm\s+)?(?:circuit )?(?:pcb|board)\b/.test(t.slice(L.index + L.text.length));
  const plain = t.replace(new RegExp(`\\b(?:project|electronics?|plastic|rectangular|simple|little|small)\\s+(?=(?:${CASE})\\b)`, 'g'), ''); if (!board && sizesIn(plain).some((q) => sizedThing(plain, q, emptyProject()) && !/^\s*(?:add|put)\b/.test(t))) return null; // "a case for a 50 x 30 x 8 mm battery": the size is the battery's
  const r1 = (v) => Math.round(v * 100) / 100;
  if (board) { w.pcbL = L.mm; w.pcbW = W.mm; if (H && H.mm <= 5) w.pcbT = H.mm; else if (H) w.innerH = r1(H.mm - w.floor - w.lidT); }
  else { w.pcbL = r1(L.mm - 2 * (w.wall + w.clr)); w.pcbW = r1(W.mm - 2 * (w.wall + w.clr)); w.innerH = r1((H ? H.mm : 30) - w.floor - w.lidT); }
  w.cornerR = Math.min(w.cornerR, Math.max(1, Math.floor(Math.min(L.mm, W.mm) / 8)));
  if (!(w.pcbL > 0 && w.pcbW > 0 && w.innerH > 0)) return { no: 'That is too small for a box with walls and a lid. Say a larger size, like "box 100 x 60 x 30 mm".' };
  w.holeInset = Math.min(w.holeInset, r1(Math.min(w.pcbL, w.pcbW) / 2 - 0.5)); const bad = wizardProblems(w)[0]; if (bad) return { no: bad.text };
  for (const q of list) t = t.replace(q.text, ' ');
  const S = (v) => String(r1(v)), out = [w.pcbL + 2 * (w.wall + w.clr), w.pcbW + 2 * (w.wall + w.clr), w.floor + w.innerH + w.lidT];
  return { project: wizardProject({ ...w, name: 'Box and lid' }), rest: t.replace(NAMES, ' ').replace(/\busb(?:[- ]?c)?\b(?: (?:port|opening|cut-?out))?/g, ' ').replace(/\b(?:for|of|by|a|an|the|my|circuit|pcb|board|mm|with|and|that is|outside|in size|size|sized|measuring|add|put)\b/g, ' ').replace(/[\s,;.]+/g, ' ').trim(), said: `Made a box and lid, ${out.map(S).join(' × ')} mm outside${H || board ? '' : ' (30 mm high, because no height was said)'}. It holds a board up to ${S(w.pcbL)} × ${S(w.pcbW)} mm` };
}

/**
 * planStart(text, project, read) -> { start, ops, run, say, note, understood } | { ops: [], say, choices } | null. read(text, project) reads the rest of the sentence on the new project.
 * null: not an empty project.
 */
export function planStart(text, project, read) {
  if (!nothingYet(project)) return null;
  const pi = namesStarter(text), say = (why) => ({ ops: [], run: null, say: why, understood: true, refused: true, choices: waysFor(text) });
  if (pi) {
    const start = starterProject(), made = ' for the built-in Pi Zero 2 W board';
    if (LOAD.test(text)) return { start, ops: [], run: null, say: 'Loaded the built-in Pi Zero 2 W board. Say "design an enclosure" to make a case for it.', note: STARTER.note, understood: true };
    const r = read(withoutStarter(text), start); if (!r.ops.length) return { ...r, start, note: STARTER.note, say: `Loaded the built-in Pi Zero 2 W board. ${r.say}`, understood: true };
    return { ...r, start, note: STARTER.note, say: /^Designed a fitted enclosure/.test(r.say) ? r.say.replace('Designed a fitted enclosure', `Designed a fitted enclosure${made}`) : `Loaded the built-in Pi Zero 2 W board. ${r.say}` };
  }
  const other = OTHER_BOARD.exec(text), box = other ? null : boxOf(text);
  if (box && box.no) return say(`Nothing was made. ${box.no}`);
  if (box) { const r = box.rest ? read(box.rest, box.project) : null, more = r && r.ops.length ? ` ${r.say}` : r && /[a-z]{3}/.test(box.rest) ? ` Not used: "${box.rest}".` : ''; return { start: box.project, ops: r ? r.ops : [], run: null, say: `${box.said}.${more}`, understood: true }; }
  if (other) return say(`Forge has no file for ${/^(?:arduino|raspberry|teensy|esp|pi)/i.test(other[1]) ? 'that board' : `"${other[1]}"`}. Only the Pi Zero 2 W is built in. Upload the board (STEP, or an IDF pair) and Forge designs round it.`);
  return null;
}
export const START_SAY = 'There is nothing to change yet. Start with a board, or say a size, like "box 100 x 60 x 30 mm".';
