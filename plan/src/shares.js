// Shares of a whole: kinds of vehicle on the road, tempers of drivers. They come to 100 % in all, always.
const sum = (o, keys = Object.keys(o)) => keys.reduce((a, k) => a + (o[k] || 0), 0);
/** The same proportions in whole percents that come to `all` exactly. */
export function percents(o, all = 100) {
  const keys = Object.keys(o), s = sum(o), raw = keys.map((k) => (s > 0 ? ((o[k] || 0) * all) / s : 0)), out = raw.map(Math.floor), due = s > 0 ? Math.round(all) - out.reduce((a, b) => a + b, 0) : 0;
  keys.map((_, i) => i).sort((a, b) => raw[b] - out[b] - (raw[a] - out[a]) || a - b).slice(0, due).forEach((i) => out[i]++); return Object.fromEntries(keys.map((k, i) => [k, out[i]]));
}
/** The shares after some were set: those stay as they were set, and the others make room, or fill it, in the proportions they had (or, had they none, the usual ones). Null when nothing is left. */
export function setShares(was, set, usual) {
  const keys = Object.keys(usual), given = keys.filter((k) => k in set), rest = keys.filter((k) => !(k in set)), G = sum(set, given), pick = (o, l) => Object.fromEntries(l.map((k) => [k, o[k] || 0])), out = {};
  if (!rest.length || G >= 1) { if (!(G > 0)) return null; Object.assign(out, pick({}, rest), percents(pick(set, given))); }
  else if (!(G > 0) && !(sum(was, rest) > 0)) return null; // the last one on the road was taken off
  else { const g = Object.fromEntries(given.map((k) => [k, Math.round(set[k] * 100)])), by = pick(sum(was, rest) > 0 ? was : usual, rest); Object.assign(out, g, percents(by, 100 - sum(g))); }
  return Object.fromEntries(keys.map((k) => [k, out[k] / 100]));
}
