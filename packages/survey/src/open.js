// Opens whatever the person picked. The kind is read from the file itself and not from its name, and a file Plan cannot open gets a sentence
// that says what it is and what to ask for instead.
import { FileError, LIMIT } from './err.js';
import { decode } from './text.js';
import { isZip, openZip } from './zip.js';
import { isXlsx, readXlsx } from './xlsx.js';
import { isShp, readShp } from './shp.js';
import { isKml, readKml } from './kml.js';
import { readGeoJson } from './geojson.js';
import { readDxf } from './dxf.js';
import { splitTable, asTable } from './table.js';
import { sizeOf, readWorld, scanInPdf } from './picture.js';
import { fromWkt } from './crs.js';

const ext = (n) => /\.([a-z0-9]+)$/i.exec(n)?.[1].toLowerCase() || '', stem = (n) => n.replace(/^.*\//, '').replace(/\.[a-z0-9]{1,8}$/i, ''), ZIPPED = 'Unpack it on your device, then open the drawing, map or table inside.';
/**
 * files: [{ name, bytes: Uint8Array }], picked together (a shapefile is three or four). Returns a list of what is in them:
 *   { kind: 'features', name, features, crs }           places with their own numbers; crs null when the file does not say
 *   { kind: 'table', name, table }                      see placeColumns and pointsOf
 *   { kind: 'drawing', name, layers, unit, box, points, texts, heights }   a DXF
 *   { kind: 'picture', name, type, w, h, bytes, box | corners | world, crs }
 *   { kind: 'tiff', name, bytes, world, crs }           for the reader of the ground
 */
export async function openFiles(files) {
  const out = [], done = new Set(), left = []; for (const f of files) if (f.bytes.length > LIMIT.file) throw new FileError(`${f.name} is larger than ${LIMIT.file / 1e6} MB. Cut it to your area first.`); else if (!f.bytes.length) throw new FileError(`${f.name} is empty.`);
  const mate = (list, name, e) => { const n = stem(name).toLowerCase(), dir = name.replace(/[^/]*$/, ''); return list.find((q) => ext(q.name) === e && stem(q.name).toLowerCase() === n && (q.name.replace(/[^/]*$/, '') === dir || !/\//.test(q.name))); }, lazy = (f) => (f.get ? f.get() : f.bytes);
  const shape = async (list, f) => { const part = async (e) => { const m = mate(list, f.name, e); if (m) { done.add(m); return lazy(m); } return null; }; done.add(f); out.push({ kind: 'features', name: stem(f.name), ...readShp({ shp: await lazy(f), dbf: await part('dbf'), prj: await part('prj'), cpg: await part('cpg') }) }); };
  const world = async (list, f) => { for (const e of ['jgw', 'jpgw', 'pgw', 'pngw', 'tfw', 'tifw', 'wld']) { const m = mate(list, f.name, e); if (m) { done.add(m); const p = mate(list, f.name, 'prj'); if (p) done.add(p); return { world: readWorld(decode(await lazy(m))), crs: p ? fromWkt(decode(await lazy(p))) : null }; } } return {}; };
  const one = async (list, f) => {
    if (done.has(f)) return; const b = await lazy(f), e = ext(f.name), name = stem(f.name), z = sizeOf(b); done.add(f);
    if (isShp(b)) { if (e === 'shx') { left.push(f); return; } return shape(list, f); }
    if (z) { if (b.length > LIMIT.picture || z.w * z.h > 4e8) throw new FileError('This picture is too large. Save it smaller first: 4,000 pixels across is plenty.'); out.push({ kind: 'picture', name, bytes: b, ...z, ...(await world(list, f)) }); return; }
    if ((b[0] === 0x49 && b[1] === 0x49 && (b[2] === 42 || b[2] === 43)) || (b[0] === 0x4d && b[1] === 0x4d && (b[3] === 42 || b[3] === 43))) { out.push({ kind: 'tiff', name, bytes: b, ...(await world(list, f)) }); return; }
    if (isZip(b)) return zipped(b, f);
    const top = new TextDecoder('latin1').decode(b.subarray(0, 512));
    if (/^%PDF/.test(top.trimStart())) { const s = scanInPdf(b); if (s) { s.forEach((p, i) => out.push({ kind: 'picture', name: s.length > 1 ? `${name}, page ${i + 1}` : name, ...p })); return; } throw new FileError('This PDF holds a drawing. Plan can open scanned PDFs so far. Ask for the drawing as DXF, or save the page as a picture.'); }
    if (/^AC10\d\d/.test(top)) throw new FileError('This is a DWG, a closed format. In the program it came from choose Save As, then DXF, or ask whoever drew it for the DXF.');
    if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11) throw new FileError(e === 'dgn' ? 'This is a MicroStation drawing. Save it as DXF first.' : 'This is an old Office file. Save it as .xlsx or CSV first.');
    if (/^LASF/.test(top)) throw new FileError('This is a laser scan (LAS). It holds millions of raw points. Ask for the height model made from it, as a GeoTIFF, or for the contours as DXF.'); if (/^SQLite format 3/.test(top)) throw new FileError('This is a GeoPackage or another database. Save the layer you need as GeoJSON or a shapefile first.'); if (/^Rar!|^7z\xbc\xaf/.test(top)) throw new FileError('This archive cannot be opened here. ' + ZIPPED); if (b[0] === 0x1f && b[1] === 0x8b) throw new FileError('This file is packed with gzip. ' + ZIPPED); if (/^ISO-10303-21/.test(top.trimStart())) throw new FileError('This is a 3D model (STEP or IFC). Ask for the plan as DXF.');
    if (/ftyp(heic|heix|mif1|avif)/.test(top)) throw new FileError('This is a HEIC or AVIF photo. Save it as JPEG or PNG first.');
    if (top.startsWith('AutoCAD Binary DXF')) throw new FileError('This is a binary DXF. Save it as an ASCII DXF first.'); if (['prj', 'dbf', 'shx', 'cpg', 'sbn', 'sbx', 'qix', 'qmd', 'jgw', 'pgw', 'tfw', 'wld'].includes(e) || (e === 'xml' && /\.shp\.xml$/i.test(f.name))) { left.push(f); return; }
    const zeros = b.subarray(0, 2000).filter((v) => v === 0).length; if (zeros > 200 && b[0] !== 0xff && b[0] !== 0xfe) throw new FileError(`Plan does not know this kind of file${e ? ` (.${e})` : ''}. It opens DXF, KML, KMZ, shapefiles, GeoJSON, CSV, Excel, GeoTIFF and pictures.`);
    if (b.length > 80e6) throw new FileError('This file is too large to read in one piece. Cut it to your area first.'); const t = decode(b), s = t.trimStart();
    if (s[0] === '<') { if (isKml(s)) { const k = readKml(s); if (k.features.length) out.push({ kind: 'features', name, features: k.features, crs: k.crs }); if (k.pictures.length && !k.features.length) throw new FileError('This KML names a picture that is not in it. Open the KMZ, which holds both.'); return; } if (/<svg[\s>]/i.test(s.slice(0, 2000))) throw new FileError('This is an SVG drawing. Save it as DXF, or as a picture.'); if (/<LandXML/i.test(s.slice(0, 2000))) throw new FileError('This is LandXML. Plan does not read it yet. Ask for the points as CSV, or the contours as DXF.'); if (/<(\w+:)?gpx[\s>]/i.test(s.slice(0, 2000))) throw new FileError('This is a GPS track (GPX). Save it as KML or GeoJSON first.'); throw new FileError('Plan does not know this kind of XML file.'); }
    if (s[0] === '{' || s[0] === '[' || s[0] === '\u001e') { out.push({ kind: 'features', name, ...readGeoJson(s) }); return; }
    if (e === 'dxf' || /^\s*(999[\s\S]{0,400}?\n)?\s*0\s*\r?\n\s*SECTION/.test(s.slice(0, 800))) { out.push({ kind: 'drawing', name, ...readDxf(t, { survey: true }) }); return; }
    out.push({ kind: 'table', name, table: asTable(splitTable(t)) });
  };
  async function zipped(b, f) {
    const z = openZip(b); if (isXlsx(z)) { const sheets = await readXlsx(z); let err = null; for (const s of sheets.slice(0, 20)) { try { const r = await s.rows(); if (r.length > 1) out.push({ kind: 'table', name: sheets.length > 1 ? `${stem(f.name)}, ${s.name}` : stem(f.name), table: asTable(r) }); } catch (x) { err = x; } } if (!out.length) throw err || new FileError('There is no table in this workbook.'); return; }
    if (z.has('word/document.xml')) throw new FileError('This is a Word document. Copy its table to a spreadsheet, or save the drawing in it as a picture.'); if (z.has('content.xml') && z.has('mimetype')) throw new FileError('This is a LibreOffice file. Save the sheet as .xlsx or CSV first.');
    const list = z.names.map((n) => ({ name: n, get: () => z.get(n) })), kml = z.names.filter((n) => /\.kml$/i.test(n)).sort((a, b2) => a.split('/').length - b2.split('/').length)[0];
    if (kml) { const k = readKml(decode(await z.get(kml))); if (k.features.length) out.push({ kind: 'features', name: stem(f.name), features: k.features, crs: k.crs }); const base = kml.replace(/[^/]*$/, ''); let tiles = 0; for (const p of k.pictures) { const n = [base + p.href, p.href].map((q) => q.replace(/^\.\//, '')).find((q) => z.has(q)); if (!n) continue; if (++tiles > 40) break; const bytes = await z.get(n), s = sizeOf(bytes); if (s) out.push({ kind: 'picture', name: p.name, bytes, ...s, ...(p.box ? { box: p.box, turn: p.turn } : { corners: p.corners }), crs: k.crs }); } if (!out.length) throw new FileError('This KMZ only points to pictures kept elsewhere. Save it again with its pictures.'); return; }
    const want = list.filter((q) => /\.(shp|dxf|geojson|json|csv|txt|xlsx|jpe?g|png|webp|tiff?|kmz|dwg|pdf)$/i.test(q.name)); if (!want.length) throw new FileError('There is nothing in this ZIP file that Plan can open.'); let err = null; for (const q of want.sort((a, c) => /\.shp$/i.test(c.name) - /\.shp$/i.test(a.name)).slice(0, 40)) { try { await one(list, q); } catch (x) { err = x; } } if (!out.length) throw err;
  }
  for (const f of [...files].sort((a, b) => /\.shp$/i.test(b.name) - /\.shp$/i.test(a.name))) await one(files, f);
  if (!out.length) { const l = left[0]; throw new FileError(l && /\.(dbf|prj|shx|cpg|sbn|sbx)$/i.test(l.name) ? 'This is one part of a shapefile. Pick the .shp, .dbf and .prj together, or the ZIP they came in.' : l ? 'This only says where a picture goes. Pick the picture with it.' : 'There is nothing in this file that Plan can show.'); } return out;
}
