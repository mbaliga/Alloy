// The example an empty Draft offers: a mounting plate with its dimensions, a parameter that sets its width and text, all made with the same
// steps a person uses, so every part of it can be changed.
import { act } from './doc.js';

/** The example's steps, applied to a drawing with one empty page. */
export function exampleDrawing(doc) {
  const page = doc.pages[0].id, plate = { color: '#c9ced4', opacity: 1 }, line = { color: '#5b6570', width: 0.35, opacity: 1, cap: 'round', join: 'round' }, hole = (x, y, d, name) => ({ op: 'add_shape', page, kind: 'ellipse', x: x - d / 2, y: y - d / 2, w: d, h: d, fill: { color: '#ffffff', opacity: 1 }, stroke: line, name });
  let d = act(doc, [
    { op: 'rename_drawing', name: 'Mounting plate' }, { op: 'set_units', units: 'mm' }, { op: 'set_param', name: 'width', expr: '120' },
    { op: 'add_shape', page, kind: 'rect', x: 20, y: 30, w: 120, h: 60, radius: 6, fill: plate, stroke: line, name: 'Plate' },
    hole(32, 42, 6, 'Hole 1'), hole(128, 42, 6, 'Hole 2'), hole(128, 78, 6, 'Hole 3'), hole(32, 78, 6, 'Hole 4'),
    { op: 'add_shape', page, kind: 'rect', x: 60, y: 48, w: 40, h: 24, radius: 12, fill: { color: '#ffffff', opacity: 1 }, stroke: line, name: 'Slot' },
    { op: 'add_shape', page, kind: 'text', x: 20, y: 108, w: 62, h: 5.3, text: 'Mounting plate, 3 mm aluminium', size: 4.2, fill: { color: '#1e2328', opacity: 1 }, name: 'Note' },
  ]).doc;
  const id = (name) => d.pages[0].nodes.find((n) => n.name === name).id, P = id('Plate'), from = (r, to, axis, off, more = {}) => ({ op: 'add_constraint', page, type: 'distance', refs: [r, to], axis, dim: { off }, ...more });
  d = act(d, [
    from(`${P}:nw`, `${P}:ne`, 'x', 12, { expr: 'width' }), from(`${P}:nw`, `${P}:sw`, 'y', -12), { op: 'add_constraint', page, type: 'radius', refs: [id('Hole 1')], diameter: true, dim: { off: 45 } },
    // the right-hand holes keep their distance from the right edge, so they follow when the width changes
    from(`${id('Hole 2')}:c`, `${P}:ne`, 'x', 4), from(`${id('Hole 3')}:c`, `${P}:se`, 'x', -6),
    from(`${P}:sw`, `${id('Slot')}:sw`, 'x', -6, { expr: 'width / 2 - 20' }), // and the slot, 40 wide, stays in the middle
  ]).doc;
  return d;
}
