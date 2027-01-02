// What Plan opens, and what it says about a file it does not: which file it was, what it is, and what to bring instead.
import { gridOf } from './geo.js';
import { readOsm } from './osm.js';
import { STREETS, squareAt } from './city/region.js';

export const OPENS = 'Plan opens its own plan files and streets as .osm or Overpass JSON. Over an open area it also takes building outlines (CSV, GeoJSON) and heights (CSV, XYZ).';
const IS = [[/\.pdf$/i, 'a PDF', 'A drawing holds no streets Plan can read.'], [/\.(png|jpe?g|webp|gif|tiff?|heic|svg|bmp)$/i, 'a picture', 'A picture holds no streets Plan can read.'], [/\.(kml|kmz|gpx)$/i, 'a file of places and lines', 'It does not say which lines are streets.'], [/\.(dxf|dwg|dgn|skp|rvt|ifc)$/i, 'a drawing', 'It does not say which lines are streets.'], [/\.(shp|dbf|shx|gpkg|gdb|parquet)$/i, 'a file for a GIS', 'Save the buildings as GeoJSON first, or the streets as .osm.'], [/\.(osm\.)?pbf$|\.osm\.(bz2|gz)$|\.o5m$/i, 'packed map data', 'Turn it into .osm first, cut to your area.'], [/\.(zip|rar|7z|tar|tgz)$/i, 'an archive', 'Unpack it and bring the file inside.'], [/\.(docx?|xlsx?|pptx?|odt|ods)$/i, 'an office document', 'Save a table of heights as CSV first.']];
const short = (n) => (n.length > 40 ? `${n.slice(0, 24)}…${n.slice(-12)}` : n);
/** Why this file cannot be opened, by its name, or '' when it may be one of Plan's. */
export function notOurs(name) { const k = IS.find(([re]) => re.test(name)); return k ? `${short(name)} is ${k[1]}. ${k[2]} ${OPENS}` : ''; }
/** The same for a file whose name says nothing, once it was looked into. */
export const notRead = (name) => `Plan found nothing it can use in ${short(name)}. ${OPENS}`;

/** For a table or a note that holds no heights. */
export const noHeights = (name) => `${short(name)} is not a list of heights. Counts are typed in at a junction: tap it on the map. ${OPENS}`;

/** The part of a file about the middle of its streets that Plan can simulate: { base, km2 }, a square of 5 km² or less. */
export function middleOf(json, whole, name) {
  const at = ['0', '1'].map((k) => { const l = whole.roads.flatMap((r) => r.pts.map((p) => p[k])).sort((a, b) => a - b); return l[l.length >> 1] ?? 0; }), c = gridOf(whole).from(...at);
  for (let km2 = 5; ; km2 /= 2) { const [[s, w], , [n, e]] = squareAt(c, Math.sqrt(km2)), base = readOsm(json, { box: [s, w, n, e], name }); if (base.quality.roadKm <= STREETS.easy || km2 < 0.3) return { base, km2 }; }
}
/** What is too much of it, or ''. */
export const tooMuch = (base) => (base.quality.roadKm > STREETS.most ? `It holds ${Math.round(base.quality.roadKm).toLocaleString('en')} km of streets, more than Plan can simulate. It takes up to ${STREETS.most} km.` : '');
