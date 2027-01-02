// The colours a sentence can name, and what a colour looks like in it. Nothing else, so any reader may use it.
export const COLOURS = { red: 'c0392b', orange: 'e67e22', yellow: 'f1c40f', green: '2e9e5b', blue: '2f6fd0', navy: '1f3a68', teal: '1a8f8a', cyan: '25b5c8', turquoise: '2ec4b6', purple: '7d4bc4', violet: '8e5bd6', pink: 'e77fa6', magenta: 'c2388b', brown: '7a5236', beige: 'd8c8a4', cream: 'ece2c6', white: 'f2f2f0', black: '1d1f21', gray: '8a8f94', grey: '8a8f94', silver: 'b9bec4', gold: 'c9a227', olive: '7d7a2e', lime: '9bd32f', maroon: '7b2230' };
/** A colour as words or as #rrggbb: (light|pale|dark|deep)? (name) | #(hex). */
export const COLOUR = `(?:(light|pale|dark|deep)\\s+)?\\b(${Object.keys(COLOURS).join('|')})\\b|#([0-9a-f]{6})\\b`;
/** The same, to look for one. */
export const COLOUR_SAID = new RegExp(COLOUR);
