// The names of the sides of a design, in one place: the prompt, the pointer card, the view buttons, the lettering, the reports and the verdicts all read this table.
// A case made round a board stands in its own frame (labels.js): x is its length with the front where x is least, y is up, z is its width. Any other design is drawn z up.
export const SIDE_AXES = {
  part: { top: '+z', bottom: '-z', front: '-y', back: '+y', left: '-x', right: '+x' },
  case: { top: '+y', bottom: '-y', front: '-x', back: '+x', left: '-z', right: '+z' },
};
const SAME = { lid: 'top', upper: 'top', roof: 'top', base: 'bottom', underside: 'bottom', floor: 'bottom', lower: 'bottom', under: 'bottom', rear: 'back', behind: 'back' };
/** 'case' when the design holds an enclosure made round a board, or the board itself laid flat for one, else 'part'. */
export const frameOfProject = (P) => (((P && P.features) || []).some((f) => f.type === 'enclosure' && !f.suppressed) || Object.values((P && P.assets) || {}).some((a) => a && a.kind === 'assembly' && Array.isArray(a.orient)) ? 'case' : 'part'); // a board laid flat for a case stands the same way
/** A direction said in the drawing's own terms (x right, y back, z up) as it is in the model, and the other way round. */
export const toModel = (v, frame = 'part') => (frame === 'case' ? [v[1], v[2], v[0]] : [v[0], v[1], v[2]]);
/** The three sizes of something in the order they are read, length, width, height: a case round a board is measured x, y, z with y up. */
export const lengthWidthHeight = (v, frame = 'case') => (v && frame === 'case' ? [v[0], v[2], v[1]] : v);
export const fromModel = (v, frame = 'part') => (frame === 'case' ? [v[2], v[0], v[1]] : [v[0], v[1], v[2]]);
/** The outward direction ('+y') of a side said in words, or null. */
export const sideOf = (word, frame = 'part') => { const w = String(word || '').toLowerCase(); return SIDE_AXES[frame][SAME[w] || w] || null; };
/** The word for an outward direction: '+y' is the top of a case and the back of anything else. */
export const sideWord = (dir, frame = 'part') => (Object.entries(SIDE_AXES[frame]).find(([, d]) => d === dir) || [dir])[0];
export const faceWordIn = (dir, P) => sideWord(dir, frameOfProject(P));
const MOVES = [[/\b(?:up|upwards?|higher|raise)\b/, 'up', [0, 0, 1]], [/\b(?:down|downwards?|lower)\b/, 'down', [0, 0, -1]], [/\bleft\b/, 'left', [-1, 0, 0]], [/\bright\b/, 'right', [1, 0, 0]],
  [/\b(?:forwards?|front|closer|towards? me)\b/, 'forward', [0, -1, 0]], [/\b(?:back|backwards?|rear|away|further)\b/, 'back', [0, 1, 0]]];
/** The way a sentence says to move something: { word: 'left', key: 'dz', sign: -1 }, in the frame of the design, or null. */
export const moveIn = (t, frame = 'part') => { const m = MOVES.find(([re]) => re.test(t)); if (!m) return null; const v = toModel(m[2], frame), k = v.findIndex((x) => x); return { word: m[1], key: 'd' + 'xyz'[k], sign: v[k] }; };
export const MOVE_WORDS = MOVES.map(([re]) => re);
