// What a body weighs: its volume times the density of the material it was given, or the project's density setting when it was given none (then it is assumed, and said so).
import { materialOf } from './analysis/materials.js';
import { DEFAULT_DENSITY } from './tokens.js';

/** { density (g/cm³), material: name | null, assumed } of a body. */
export function densityOf(P, body) {
  const { material, assumed } = materialOf(P, body), rho = assumed ? null : material.properties && material.properties.rho && material.properties.rho.value;
  if (rho > 0) return { density: +(rho / 1000).toFixed(4), material: material.name, assumed: false };
  return { density: (P && P.settings && +P.settings.density) || DEFAULT_DENSITY, material: assumed ? null : material.name, assumed: true };
}
/** Grams of a body of `volume` mm³. */
export const massOf = (P, body, volume) => (volume || 0) / 1000 * densityOf(P, body).density;
/** The densities behind a weight, in words: "PETG 1.27 g/cm³" or "1.24 g/cm³, assumed: no material is set". Bodies with the same one are named once. */
export function densityText(P, names) {
  const ds = names.map((n) => ({ n, ...densityOf(P, n) })), key = (d) => `${d.density}|${d.assumed}|${d.material}`, groups = new Map();
  for (const d of ds) groups.set(key(d), [...(groups.get(key(d)) || []), d]);
  return [...groups.values()].map((g) => { const d = g[0], who = groups.size > 1 ? `${g.map((x) => x.n).join(', ')}: ` : ''; return who + (d.assumed ? `${d.density} g/cm³, assumed: ${d.material ? `${d.material} has no density` : 'no material is set'}` : `${d.material}, ${d.density} g/cm³`); }).join('; ');
}
/** Several bodies together ([{ name, volume mm³ }]): { grams, density: the one that gives that weight for their whole volume, text: densityText, assumed: any of them is }. */
export function weightOf(P, bodies) {
  const vol = bodies.reduce((a, b) => a + (b.volume || 0), 0), grams = bodies.reduce((a, b) => a + massOf(P, b.name, b.volume), 0), ds = bodies.map((b) => densityOf(P, b.name));
  return { grams, density: vol > 0 ? +(grams / vol * 1000).toFixed(4) : (ds[0] || densityOf(P, '')).density, text: densityText(P, bodies.map((b) => b.name)), assumed: ds.some((d) => d.assumed) };
}
/** The one line under the weights when a density is assumed, '' when every body has a material: "Weights assume 1.24 g/cm³: no material is set". */
export function assumedText(P, names) {
  const no = names.filter((n) => densityOf(P, n).assumed); if (!no.length) return '';
  return `${no.length < names.length ? `The weight of ${no.join(', ')} assumes` : 'Weights assume'} ${densityOf(P, no[0]).density} g/cm³: no material is set`;
}
