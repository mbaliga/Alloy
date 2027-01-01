// E7 feature types (button_cap, light_pipe, text): their fields only, in a module with no imports, so model.js can register them while the
// modules that build and add them (meaning-types.js, part-types.js) import model.js. See meaning-types.js for what each one is.
const V3 = (a, b, c) => [String(a), String(b), String(c)];
const FACES = ['+y', '-y', '+z', '-z', '+x', '-x'];

export const MEANING_TYPES = {
  button_cap: {
    label: 'Button cap', icon: '⏺', place: false, noCommon: true, occt: true, noAdd: true, meaning: true,
    desc: 'A floating button cap over a tactile switch: a stem through a hole in the case\'s top wall, held captive by a flange under the wall, standing proud by the switch\'s travel so it presses the switch fully. A separate printed body.', how: 'Add it with add_button.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'part', kind: 'text', def: '', tip: 'The switch it presses (a part of the pcb block tagged as a switch)' },
      { k: 'body', kind: 'text', def: 'Button', tip: 'Body of the cap (printed separately)' },
      { k: 'wall', kind: 'text', def: 'Shell', tip: 'The case body whose top wall the hole goes through (sleeve: the shell; the other cases: the lid)' },
      { k: 'style', kind: 'enum', opts: ['floating'], def: 'floating', tip: 'floating = a separate cap held captive by its flange' },
      { k: 'd', kind: 'num', def: '5', tip: 'Stem diameter (mm): at least the switch\'s plunger' },
      { k: 'clearance', kind: 'num', def: '0.3', tip: 'Gap between the stem and its hole, each side (mm)' },
      { k: 'gap', kind: 'num', def: '0.2', tip: 'Gap between the stem and the plunger at rest (mm)' },
      { k: 'proud', kind: 'num', def: '1', tip: 'How far the cap stands above the outer face (mm): at least the gap plus the switch\'s travel' },
      { k: 'flange', kind: 'num', def: '1.2', tip: 'How far the flange reaches past the stem, each side (mm)' },
      { k: 'flangeT', kind: 'num', def: '0.7', tip: 'Flange thickness (mm)' },
    ],
  },
  light_pipe: {
    label: 'Light pipe', icon: '◌', place: false, noCommon: true, occt: true, noAdd: true, meaning: true,
    desc: 'A rod that carries an LED\'s light to the outer face of the wall above it (print it in clear or white), in a hole, with a collar under the wall. A separate printed body.', how: 'Add it with add_light_pipe.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'part', kind: 'text', def: '', tip: 'The LED it carries the light of' },
      { k: 'body', kind: 'text', def: 'Light pipe', tip: 'Body of the pipe (printed separately)' },
      { k: 'wall', kind: 'text', def: 'Shell', tip: 'The case body whose top wall the hole goes through' },
      { k: 'd', kind: 'num', def: '3', tip: 'Rod diameter (mm)' },
      { k: 'fit', kind: 'num', def: '0.1', tip: 'Gap between the rod and its hole, each side (mm)' },
      { k: 'gap', kind: 'num', def: '0.3', tip: 'Gap between the rod and the LED (mm)' },
      { k: 'collar', kind: 'num', def: '0.6', tip: 'Collar thickness under the wall (mm, 0 = none)' },
      { k: 'collarW', kind: 'num', def: '1', tip: 'How far the collar reaches past the rod, each side (mm)' },
    ],
  },
  text: {
    label: 'Text', icon: '𝐓', place: false, noCommon: true, occt: true, noAdd: true, meaning: true,
    desc: 'A label engraved into or embossed on a face of a body, in a single-stroke font (A to Z, 0 to 9, - + . / : _ and the apostrophe).', how: 'Add it with add_text.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'text', kind: 'text', def: 'TEXT', tip: 'The label (A to Z, 0 to 9, space and - + . / : _)' },
      { k: 'body', kind: 'text', def: 'Shell', tip: 'The body it is cut into or added to' },
      { k: 'mode', kind: 'enum', opts: ['engrave', 'emboss'], def: 'engrave', tip: 'engrave = cut into the face; emboss = stand up from it' },
      { k: 'face', kind: 'enum', opts: FACES, def: '+y', tip: 'The face it is on, by its outward direction: +y is the top' },
      { k: 'at', kind: 'vec3', def: V3(0, 0, 0), tip: 'The middle of the label (mm). Along the face\'s own direction the face is found, so that number is not used' },
      { k: 'turn', kind: 'enum', opts: ['0', '90', '180', '270'], def: '0', tip: 'Turn the label on the face, degrees anticlockwise as seen from outside' },
      { k: 'size', kind: 'num', def: '4', tip: 'Letter height (mm)' },
      { k: 'stroke', kind: 'num', def: '0.6', tip: 'Stroke width (mm)' },
      { k: 'depth', kind: 'num', def: '0.5', tip: 'Engraving depth or embossed height (mm)' },
    ],
  },
};
