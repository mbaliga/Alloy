"""Writes the small files the tests read, with the programs most of the world writes them with: GDAL (through rasterio), pyshp, openpyxl and
ezdxf. The places and the soil values are invented; the heights in dem.tif are a corner of the free Copernicus GLO-30 model.
Run once:  python -m pip install rasterio pyproj pyshp openpyxl ezdxf  then  python tools/make-files.py [--dem]"""
import datetime, io, json, math, random, sys, zipfile
from pathlib import Path
import numpy as np, rasterio, shapefile, openpyxl, ezdxf
from pyproj import CRS, Transformer
from rasterio.transform import from_origin
OUT = Path(__file__).parent.parent / 'test' / 'files'; OUT.mkdir(parents=True, exist_ok=True); random.seed(4)
LAT, LON = 17.3975, 78.4095; to44 = Transformer.from_crs(4326, 32644, always_xy=True); E0, N0 = to44.transform(LON, LAT); truth = {}
hill = lambda e, n: 540 + 0.02 * (e - E0) + 0.01 * (n - N0) + 9 * math.exp(-((e - E0 - 60) ** 2 + (n - N0 + 40) ** 2) / 9000)

# soil samples on a rough grid of 60 m, with a slope in every value
rows = []; back = Transformer.from_crs(32644, 4326, always_xy=True)
for i in range(6):
    for j in range(6):
        e, n = E0 - 150 + i * 60 + random.uniform(-12, 12), N0 - 150 + j * 60 + random.uniform(-12, 12); lo, la = back.transform(e, n); t = (e - E0 + 180) / 360; rows.append((f'S{len(rows)+1:02d}', la, lo, round(6.1 + 1.9 * t, 2), round(0.25 + 0.7 * t, 2), round(180 + 260 * t), round(6 + 24 * t, 1), round(90 + 240 * t), round(0.3 + t, 2), ['Red sandy loam', 'Black clay'][t > 0.5], e, n))
truth['soil'] = [[r[0], r[10], r[11], r[3], r[5]] for r in rows]
(OUT / 'soil-health.csv').write_text('point_id,village,latitude,longitude,ph,organic_carbon_percentage,nitrogen_kg_per_hectare,phosphorous_kg_per_hectare,potassium_kg_per_hectare,electrical_conductivity_ds_per_metre,soil_type\n' + '\n'.join(f'{r[0]},Tolichowki,{r[1]:.7f},{r[2]:.7f},{r[3]},{r[4]},{r[5]},{r[6]},{r[7]},{r[8]},{r[9]}' for r in rows) + '\n')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Results'; ws.append(['Soil Testing Laboratory, report 118']); ws.append([]); ws.append(['Sample No', 'Easting', 'Northing', 'pH', 'EC', 'OC', 'Av. N', 'Av. P', 'Av. K', 'Zn', 'Date', 'Texture']); ws.append([None, '(m)', '(m)', None, '(dS/m)', '(%)', '(kg/ha)', '(kg/ha)', '(kg/ha)', '(ppm)', None, None])
for k, r in enumerate(rows): ws.append([r[0], round(r[10], 2), round(r[11], 2), r[3], r[8], r[4], r[5], r[6], r[7], '<0.3' if k == 3 else round(0.4 + 0.02 * k, 2), datetime.date(2026, 11, 3), r[9]])
wb.create_sheet('Hidden').sheet_state = 'hidden'; wb.save(OUT / 'lab-report.xlsx')

# a total station's list with no names on its columns: number, north, east, level, code; and the same ground as contours
pts = [(k + 1, N0 - 100 + 20 * (k // 11), E0 - 100 + 20 * (k % 11)) for k in range(121)]; (OUT / 'station.txt').write_text('\n'.join(f'{k},{n:.3f},{e:.3f},{hill(e, n):.3f},{"TREE" if k % 9 == 0 else "GL"}' for k, n, e in pts) + '\n')
def contour(z):  # walks the hill's level line by angle from its top
    line = []
    for a in range(0, 361, 6):
        lo, hi = 0.0, 300.0; c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); top = (E0 + 62, N0 - 38)
        for _ in range(60):
            m = (lo + hi) / 2; lo, hi = (m, hi) if hill(top[0] + c * m, top[1] + s * m) > z else (lo, m)
        line.append((top[0] + c * lo, top[1] + s * lo))
    return line
truth['contours'] = {str(z): contour(z)[:3] for z in (545, 546, 547, 548, 549)}
doc = ezdxf.new('R2010'); doc.header['$INSUNITS'] = 6; msp = doc.modelspace()
for nm in ('CONTOUR', 'SPOT', 'BOUNDARY'): doc.layers.add(nm)
for z in (545, 546, 547): msp.add_lwpolyline(contour(z), dxfattribs={'layer': 'CONTOUR', 'elevation': z})
msp.add_polyline3d([(x, y, 548) for x, y in contour(548)], dxfattribs={'layer': 'CONTOUR'}); msp.add_polyline2d(contour(549), dxfattribs={'layer': 'CONTOUR', 'elevation': (0, 0, 549)})
for k, n, e in pts[::7]: msp.add_point((e, n, hill(e, n)), dxfattribs={'layer': 'SPOT'}); msp.add_text(f'{hill(e, n):.2f}', dxfattribs={'layer': 'SPOT', 'insert': (e + 0.5, n)})
msp.add_mtext('{\\fArial|b0;PLOT 14\\P2 acres}', dxfattribs={'layer': 'BOUNDARY', 'insert': (E0, N0)}); msp.add_lwpolyline([(E0 - 40, N0 - 30), (E0 + 40, N0 - 30), (E0 + 40, N0 + 30), (E0 - 40, N0 + 30)], close=True, dxfattribs={'layer': 'BOUNDARY'}); doc.saveas(OUT / 'survey-utm.dxf')
doc = ezdxf.new('R2000'); msp = doc.modelspace(); doc.header['$INSUNITS'] = 4  # an architect's sheet in millimetres with its own corner as zero, and no heights
msp.add_lwpolyline([(0, 0), (80000, 0), (80000, 60000), (0, 60000)], close=True, dxfattribs={'layer': 'PLOT'}); msp.add_lwpolyline([(10000, 10000), (50000, 10000), (50000, 40000), (10000, 40000)], close=True, dxfattribs={'layer': 'BUILDING'}); msp.add_circle((60000, 30000), 4000, dxfattribs={'layer': 'TREES'}); doc.saveas(OUT / 'site-plan-mm.dxf')

# land parcels as a zipped shapefile with a hole, in the state's own grid, and with Kalianpur 1975 heights as 3D lines
t56 = Transformer.from_crs(4326, 7756, always_xy=True); at = lambda e, n: t56.transform(*back.transform(e, n)); mem = {k: io.BytesIO() for k in ('shp', 'shx', 'dbf')}
w = shapefile.Writer(shp=mem['shp'], shx=mem['shx'], dbf=mem['dbf'], encoding='utf-8'); w.field('PARCEL', 'C', 12); w.field('OWNER_TYPE', 'C', 20); w.field('SBC_KN_M2', 'N', 8, 1); w.field('SURVEYED', 'D')
box = lambda x, y, s, turn=1: [at(E0 + x, N0 + y), at(E0 + x, N0 + y + s), at(E0 + x + s, N0 + y + s), at(E0 + x + s, N0 + y), at(E0 + x, N0 + y)][::turn]
w.poly([box(-100, -100, 90), box(-80, -80, 30, -1)]); w.record('14/A', 'Private', 180.5, datetime.date(2026, 3, 1)); w.poly([box(0, 0, 60)]); w.record('15/ఆ', 'Government', None, None); w.poly([box(0, -80, 40), box(60, -80, 20)]); w.record('16', 'Private', 210, None); w.close()
with zipfile.ZipFile(OUT / 'parcels.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for k, v in mem.items(): z.writestr(f'parcels/parcels.{k}', v.getvalue())
    z.writestr('parcels/parcels.prj', CRS.from_epsg(7756).to_wkt('WKT1_ESRI')); z.writestr('parcels/parcels.cpg', 'UTF-8'); z.writestr('__MACOSX/parcels/._parcels.shp', b'junk')
for f in OUT.glob('contours.*'): f.unlink()
truth['parcel'] = [list(back.transform(E0 - 100, N0 - 100)), 90 * 90 - 30 * 30]; w = shapefile.Writer(str(OUT / 'contours'), shapeType=shapefile.POLYLINEZ); w.field('ELEV', 'N', 8, 2)
kt = Transformer.from_pipeline(f'+proj=pipeline +step +inv +proj=utm +zone=44 +ellps=WGS84 +step +proj=cart +ellps=WGS84 +step +inv +proj=helmert +x=295 +y=736 +z=257 +step +inv +proj=cart +a=6377299.151 +rf=300.8017255 +step +proj=lcc +lat_1=19 +lat_0=19 +lon_0=80 +k_0=0.99878641 +x_0=2743195.5 +y_0=914398.5 +a=6377299.151 +rf=300.8017255')
for z in (545, 547, 549): w.linez([[[*kt.transform(x, y)[:2], z] for x, y in contour(z)]]); w.record(z)
w.close(); (OUT / 'contours.prj').write_text(CRS.from_epsg(24381).to_wkt('WKT1_ESRI'))

# Google Earth: a place with a GIS table in its description, a picture laid on the ground, and a file that only points to a server
kml = f'''<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE kml [<!ENTITY big "x">]><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Site</name><Folder><name>Bores &amp; pits</name>
<Placemark><name>BH-1</name><description><![CDATA[<html><script>alert(1)</script><table><tr><td>Water table (m)</td><td>4.5</td></tr><tr><td>Soil type</td><td>Black clay</td></tr></table>]]></description><Point><coordinates>{LON},{LAT},0</coordinates></Point></Placemark>
<Placemark><name>Line &big;</name><ExtendedData><Data name="depth"><value>1,250</value></Data></ExtendedData><LineString><coordinates>{LON},{LAT} {LON+.001},{LAT+.001}</coordinates></LineString></Placemark>
<Placemark><name>Field</name><MultiGeometry><Polygon><outerBoundaryIs><LinearRing><coordinates>{LON},{LAT},0 {LON+.001},{LAT},0 {LON+.001},{LAT+.001},0 {LON},{LAT},0</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry></Placemark></Folder>
<GroundOverlay><name>Layout</name><Icon><href>files/layout.png</href></Icon><LatLonBox><north>{LAT+.001}</north><south>{LAT}</south><east>{LON+.002}</east><west>{LON}</west><rotation>10</rotation></LatLonBox></GroundOverlay></Document></kml>'''
img = np.zeros((3, 40, 80), 'uint8') + 230; img[:, 10:30, 20:60] = 60
import warnings; warnings.filterwarnings('ignore')
with rasterio.MemoryFile() as m:
    with m.open(driver='PNG', width=80, height=40, count=3, dtype='uint8') as d: d.write(img)
    png = m.read()
with zipfile.ZipFile(OUT / 'site.kmz', 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('doc.kml', kml); z.writestr('files/layout.png', png)

# GeoTIFF: soil pH in tiles with predictor 3, a drone's picture as JPEG in tiles, one with a palette, a 16-bit one
tr = from_origin(E0 - 200, N0 + 200, 4, 4); yy, xx = np.mgrid[0:100, 0:100]; ph = (6 + 0.02 * xx).astype('float32'); ph[:10, :10] = -9999
with rasterio.open(OUT / 'ph.tif', 'w', driver='GTiff', width=100, height=100, count=2, dtype='float32', crs='EPSG:32644', transform=tr, nodata=-9999, tiled=True, blockxsize=64, blockysize=64, compress='deflate', predictor=3) as d: d.write(ph, 1); d.write(ph * 40, 2); d.set_band_description(1, 'pH'); d.set_band_description(2, 'Nitrogen (kg/ha)')
rgb = np.stack([xx * 2.5, yy * 2.5, 255 - xx * 2.5]).astype('uint8'); rgb = np.repeat(np.repeat(rgb, 4, 1), 4, 2)
for nm, extra in (('ortho-jpeg', dict(compress='jpeg', photometric='ycbcr')), ('ortho-lzw', dict(compress='lzw', predictor=2))):
    with rasterio.open(OUT / f'{nm}.tif', 'w', driver='GTiff', width=400, height=400, count=3, dtype='uint8', crs='EPSG:32644', transform=from_origin(E0 - 200, N0 + 200, 1, 1), tiled=True, blockxsize=256, blockysize=256, interleave='pixel', **extra) as d: d.write(rgb)
if '--dem' in sys.argv:
    with rasterio.open('https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N17_00_E078_00_DEM/Copernicus_DSM_COG_10_N17_00_E078_00_DEM.tif') as s:
        r, c = s.index(LON, LAT); win = rasterio.windows.Window(c - 25, r - 25, 50, 50); z = s.read(1, window=win)
        with rasterio.open(OUT / 'dem.tif', 'w', driver='GTiff', width=50, height=50, count=1, dtype='float32', crs=s.crs, transform=s.window_transform(win), compress='lzw', predictor=2) as d: d.write(z, 1)
with rasterio.open(OUT / 'dem.tif') as s: truth['dem'] = [float(v) for v in s.read(1)[25, 23:28]]
(OUT / 'truth.json').write_text(json.dumps({'origin': [LAT, LON], 'utm': [E0, N0], **truth}))
