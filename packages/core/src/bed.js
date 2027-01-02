// Where a body sits against the print bed, in plain words. Pure (Node-testable). The plate is centred on x and y, z goes up from 0.
//   bedState(bbox, pv)   'ok' | 'big' (a side is longer than the print volume) | 'below' (part of it is under the bed) | 'off' (fits, but beside the plate)
//   bedLabel(state)      the words the stats row and the scorecard use: "too big for the print bed" only when it is too big
//   bedRows(...)         the check rows: "Fits the ... print volume", and "Stands on the bed" when a body does not
//   dropToBedOps(...)    the typed op for "Drop to bed": a move transform on the body (undoable, refused for a locked body)
const TOL = 1e-3;
const r2 = (v) => Math.round(v * 100) / 100;
export function bedState(bb, pv) {
  const sz = [0, 1, 2].map((k) => bb.max[k] - bb.min[k]);
  if (sz.some((v, k) => v > pv[k] + TOL)) return 'big';
  if (bb.min[2] < -TOL) return 'below';
  if (bb.min[0] < -pv[0] / 2 - TOL || bb.max[0] > pv[0] / 2 + TOL || bb.min[1] < -pv[1] / 2 - TOL || bb.max[1] > pv[1] / 2 + TOL || bb.max[2] > pv[2] + TOL) return 'off';
  return 'ok';
}
export const BED_LABEL = { big: 'too big for the print bed', below: 'below the bed', off: 'off the plate' };
export const bedLabel = (st) => BED_LABEL[st] || '';
/** The tooltip of the stats warning. */
export function bedTitle(st, bb, pv) {
  if (st === 'big') return `Over the ${pv.join(' × ')} mm print volume`;
  if (st === 'below') return `Lowest point at z = ${r2(bb.min[2])} mm`;
  if (st === 'off') return `Beside the ${pv[0]} × ${pv[1]} mm plate`;
  return '';
}
/** The scorecard detail for one body that does not sit in the print volume. */
export function bedDetail(name, bb, pv) {
  const st = bedState(bb, pv), sz = [0, 1, 2].map((k) => r2(bb.max[k] - bb.min[k]));
  if (st === 'big') return `${name} ${sz.join('×')} mm is too big for the ${pv.join('×')} mm print volume`;
  if (st === 'below') return `${name} fits but sits below the bed (lowest z ${r2(bb.min[2])} mm): Drop to bed`;
  if (st === 'off') return `${name} fits but sits off the plate: Drop to bed`;
  return `${name} fits`;
}
/** The check rows for the bodies and the bed: too big for the printer is one fault, standing under or beside the plate another. The second row is there only when a body does. */
export function bedRows(list, pv) {
  const all = list.map((b) => ({ body: b.name, size_mm: b.bbox.max.map((v, i) => r2(v - b.bbox.min[i])), min: b.bbox.min.map(r2), max: b.bbox.max.map(r2), bed: bedState(b.bbox, pv) })), big = all.filter((x) => x.bed === 'big'), off = all.filter((x) => x.bed === 'below' || x.bed === 'off'), say = (l) => l.map((x) => bedDetail(x.body, x, pv)).join('; ');
  return [{ id: 'print_volume', label: `Fits the ${pv.join('×')} mm print volume`, pass: !big.length, detail: big.length ? say(big) : 'every body fits', items: big }, ...(off.length ? [{ id: 'on_bed', label: 'Stands on the bed', pass: false, detail: say(off), items: off }] : [])];
}
/** "Drop to bed": one move transform that puts the lowest point on z = 0 and, when it is beside the plate, its middle over the plate's centre. */
export function dropToBedOps(name, bb, pv) {
  const st = bedState(bb, pv);
  if (st === 'big' || st === 'ok') return [];
  const off = [0, 0, r2(-bb.min[2])];
  const outXY = bb.min[0] < -pv[0] / 2 - TOL || bb.max[0] > pv[0] / 2 + TOL || bb.min[1] < -pv[1] / 2 - TOL || bb.max[1] > pv[1] / 2 + TOL;
  if (outXY) { off[0] = r2(-(bb.min[0] + bb.max[0]) / 2); off[1] = r2(-(bb.min[1] + bb.max[1]) / 2); }
  return [{ op: 'add_feature', feature: { type: 'transform', name: `Drop ${name} to bed`, body: name, mode: 'move', offset: off.map(String) } }];
}
