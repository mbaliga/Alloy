// "Raspberry Pi Zero 2 W" template: an enclosure around a real, openly documented board. Outline, mounting holes and
// connector positions come from the official mechanical drawing; heights and connector body sizes are assumptions
// (see SOURCE.md). No vendor logos. Uses the same generator as the PCB enclosure template.
import board from './board.json' with { type: 'json' };
import { defaultFeature, emptyProject, clone } from '../../../packages/core/src/model.js';
import { autoSpec } from '../../../packages/core/templates/pcb-enclosure/index.js';

export const TEMPLATE = { id: 'pi-zero-2w', label: 'Raspberry Pi Zero 2 W enclosure', desc: 'Parametric enclosure around the Raspberry Pi Zero 2 W (65 x 30 mm, M2.5 holes) with port openings; dimensions from the official mechanical drawing, assumptions listed in SOURCE.md.' };
export { board };

export function piZeroProject(over = {}) {
  const P = emptyProject();
  P.name = over.name || board.name;
  P.settings.kernel = 'occt';
  P.pcb = clone(board.pcb);
  P.features = [defaultFeature('enclosure', { ...clone(board.enclosure), spec: autoSpec(P.pcb), ...(over.enclosure || {}) })];
  return P;
}
