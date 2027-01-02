// What a step has to say for itself although it built: it cut nothing, or a size was more than there is room for. Both kernels put the sentence on the step (status.warning).
const r2 = (v) => String(Math.round(v * 100) / 100);
/** The most copies one step makes. Each one is joined or cut by itself, so thousands would hold the page for minutes. */
export const MOST_COPIES = 400;
export function copiesOf(f, num) {
  const n = Math.max(1, Math.round(num(f.patN))), rows = f.pat === 'grid' ? Math.max(1, Math.round(num(f.patN2 || '1'))) : 1;
  if (!(n * rows <= MOST_COPIES)) throw new Error(`One step makes ${MOST_COPIES} copies at most, and this asks for ${Number.isFinite(n * rows) ? n * rows : 'more'}`);
  return [n, rows];
}
/** The corner radius a box really gets, when the one asked for is more than half its shorter side. */
export function radiusNote(f, num) {
  if (f.type !== 'box' && f.type !== 'shell_box' || !f.radius) return ''; const r = num(f.radius), s = f.size.map(num), most = Math.min(...(f.type === 'box' && f.edges === 'all' ? s : s.slice(0, 2))) / 2;
  return r > most + 1e-6 ? `The corners are rounded to ${r2(most)} mm, not ${r2(r)}: that is the most this size has room for` : '';
}
/** was, now: the volumes of the bodies a cut works on, before and after it. */
export const cutNote = (names, was, now) => (names.length && was.every((v, i) => Math.abs(v - now[i]) < 1e-3) ? `This cuts nothing: it does not reach ${names.length === 1 ? `the material of ${names[0]}` : 'any body'}` : '');
/** The check row for hand-made cuts that reach no plastic, or null when every one does: a hole that is in the list and not in the print. */
export function cutsRow(P, status) {
  const idle = ((P && P.features) || []).filter((f) => !f.suppressed && !f.auto && !f.row && /^This cuts nothing/.test(((status || {})[f.id] || {}).warning || ''));
  return idle.length ? { id: 'cuts', label: 'Every cut reaches its part', pass: false, detail: `${idle.map((f) => `"${f.name}"`).join(', ')} ${idle.length > 1 ? 'cut' : 'cuts'} nothing`, items: idle.map((f) => ({ id: f.id, type: f.type, feature: f.name })) } : null;
}
