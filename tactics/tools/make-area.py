#!/usr/bin/env python3
"""Makes one area for Alloy Tactics from public open data, as a single file the app carries with it.

  node ../plan/tools/make-city.mjs "Name" IN west,south,east,north /tmp/pack      streets, buildings, water, names (Overture, OpenStreetMap)
  python3 tools/make-area.py /tmp/pack west,south,east,north areas/name.json "Name" "State" SENTINEL_SCENE

Needs rasterio, numpy and Pillow. Heights: Copernicus DEM GLO-30. Ground cover: ESA WorldCover 2021. Picture: Sentinel-2.
India's list of negative attributes (Department of Science and Technology, items 29 to 51) forbids naming or describing military
places on a map. So an area that touches land marked as military is refused: choose a box beside it. Names that sound military are dropped.
Near a border (items 47 to 51: within 25 km of the International Boundary, the Line of Control or the Line of Actual Control) the same list also
covers roads, tracks, bridges and water works of the forces. The open map does not say which those are, so there this keeps only what is plainly
civilian: named roads, lanes and buildings close to a named village, and no bridge, tunnel, canal or ditch. LEAVE names roads to drop as well.
A box that a border or a disputed line crosses is refused, and no such line is ever kept or drawn.
"""
import base64, glob, io, json, math, os, re, sys
import numpy as np, rasterio
from PIL import Image
from rasterio.warp import reproject, Resampling, transform
from rasterio.transform import from_origin

pack, box, out, name, state, scene = sys.argv[1:7]
W, S, E, N = map(float, box.split(','))
bad = [b for b in json.load(open(pack + '/military.json')) if b[0] < E and b[2] > W and b[1] < N and b[3] > S]
if bad: sys.exit(f'This box touches {len(bad)} piece(s) of land marked as military. Choose a box that leaves them out.')
def away(lines):
    """Kilometres from the box to the nearest mapped border or disputed line."""
    k = 111.32 * math.cos(math.radians((S + N) / 2)); best = 1e9
    for l in lines:
        for (ax, ay), (bx, by) in zip(l, l[1:]):
            m = max(1, math.ceil(math.hypot((bx - ax) * k, (by - ay) * 111.32)))
            for i in range(m + 1):
                f = i / m; x, y = ax + (bx - ax) * f, ay + (by - ay) * f
                best = min(best, math.hypot(max(W - x, 0, x - E) * k, max(S - y, 0, y - N) * 111.32))
    return best
line_km = away(json.load(open(pack + '/border.json')))
if line_km < 5: sys.exit('A border or a disputed line runs through this box or beside it. Move the box.')
BORDER = line_km < 30        # the list says 25 km; the open map's line may be a few kilometres off
if BORDER: print(f'{line_km:.1f} km from the nearest border or disputed line: keeping only what is plainly civilian')
zone = int((W + 180) // 6) + 1; epsg = 32600 + zone; crs = f'EPSG:{epsg}'
STEP = float(os.environ.get('STEP', 30))
to = lambda lon, lat: transform('EPSG:4326', crs, lon, lat)
xs, ys = to([W, W, E, E], [S, N, S, N])
# The largest whole rectangle of the map grid inside the asked box, so that no edge is empty
x0 = math.ceil(max(xs[0], xs[1]) / STEP) * STEP; x1 = math.floor(min(xs[2], xs[3]) / STEP) * STEP
y0 = math.ceil(max(ys[0], ys[2]) / STEP) * STEP; y1 = math.floor(min(ys[1], ys[3]) / STEP) * STEP
nx, ny = int((x1 - x0) / STEP) + 1, int((y1 - y0) / STEP) + 1
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', AWS_NO_SIGN_REQUEST='YES')
b64 = lambda b: base64.b64encode(b).decode()

def grid(urls, res, how, dtype, bands=1):
    """Reads rasters onto the area's own grid. Row 0 is the SOUTH row in what is kept."""
    w, h = int(round((x1 - x0) / res)) + (1 if res == STEP else 0), int(round((y1 - y0) / res)) + (1 if res == STEP else 0)
    off = res / 2 if res == STEP else 0
    t = from_origin(x0 - off, y1 + off, res, res); a = np.zeros((bands, h, w), dtype)
    for u in urls:
        with rasterio.open('/vsicurl/' + u) as d:
            for b in range(bands):
                tmp = np.zeros((h, w), dtype); reproject(rasterio.band(d, b + 1), tmp, dst_transform=t, dst_crs=crs, resampling=how); a[b] = np.where(tmp != 0, tmp, a[b])
    return a

dem = []
for la in range(math.floor(S), math.floor(N) + 1):
    for lo in range(math.floor(W), math.floor(E) + 1):
        n = f'Copernicus_DSM_COG_10_N{la:02d}_00_E{lo:03d}_00_DEM'; dem.append(f'https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif')
z = grid(dem, STEP, Resampling.cubic, 'float32')[0]
if os.environ.get('CITY'):       # the heights are of what stands on the ground: take the lowest nearby, then smooth, so that a street of houses is not a hill
    k = 2; p = np.pad(z, k, 'edge'); low = np.min([p[i:i + ny, j:j + nx] for i in range(2 * k + 1) for j in range(2 * k + 1)], 0)
    p = np.pad(low, k, 'edge'); g = [math.exp(-((i - k) ** 2) / 3) for i in range(2 * k + 1)]; z = sum(p[i:i + ny, j:j + nx] * g[i] * g[j] for i in range(2 * k + 1) for j in range(2 * k + 1)) / sum(g) ** 2
cov = grid([f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{la:02d}E{lo:03d}_Map.tif' for la, lo in sorted({(math.floor(a) // 3 * 3, math.floor(b) // 3 * 3) for a in (S, N) for b in (W, E)})], STEP, Resampling.mode, 'uint8')[0]
q = re.match(r'S2._(\d+)([A-Z])([A-Z]{2})_(\d{4})(\d\d)(\d\d)', scene); y, m, d = q.group(4), q.group(5), q.group(6)
RES = float(os.environ.get('PIC', 10))
rgb = grid([f'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{int(q.group(1))}/{q.group(2)}/{q.group(3)}/{y}/{int(m)}/{scene}/TCI.tif'], RES, Resampling.cubic, 'uint8', 3)
buf = io.BytesIO(); Image.fromarray(np.moveaxis(rgb, 0, 2)).save(buf, 'JPEG', quality=80, optimize=True)
print('heights', nx, 'x', ny, round(float(z.min())), 'to', round(float(z.max())), 'm; picture', rgb.shape, len(buf.getvalue()) // 1024, 'KB; cover', dict(zip(*[v.tolist() for v in np.unique(cov, return_counts=True)])))

MIL = re.compile(r'military|cantonment|defence|defense|\bdrdo\b|army|air ?force|naval|\bcrpf\b|\bcisf\b|\bbsf\b|\bitbp\b|artillery|regiment|ordnance|jail|prison|police|petrol|\boil\b|explosive|radar|atomic|nuclear', re.I)
ways, builds, nodes = {}, [], []
for f in sorted(glob.glob(pack + '/ground-*.json')):
    c = json.load(open(f))
    for i, t, p in c['ways']: ways[i] = (t, p)
    builds += c['builds']; nodes += c['nodes']
def line(p):
    p = np.array(p, float).reshape(-1, 2).cumsum(0) / 1e6; X, Y = to(p[:, 0].tolist(), p[:, 1].tolist())
    return [[round((a - x0) * 10), round((b - y0) * 10)] for a, b in zip(X, Y)]       # tenths of a metre from the south-west corner
WD, HD = round((x1 - x0) * 10), round((y1 - y0) * 10)
inside = lambda p: 0 <= p[0] <= WD and 0 <= p[1] <= HD
def delta(p):
    o, a, b = [], 0, 0
    for u, v in p: o += [u - a, v - b]; a, b = u, v
    return o
def runs(p):
    """The parts of a line inside the area. Each part ends exactly on the edge where it leaves."""
    o, cur = [], []
    def cut(a, b):
        t = 1.0
        for k, m in ((0, WD), (1, HD)):
            d = b[k] - a[k]
            if d > 0 and b[k] > m: t = min(t, (m - a[k]) / d)
            if d < 0 and b[k] < 0: t = min(t, -a[k] / d)
        return [max(0, min(WD, round(a[0] + (b[0] - a[0]) * t))), max(0, min(HD, round(a[1] + (b[1] - a[1]) * t)))]
    for i, q in enumerate(p):
        if inside(q):
            if not cur and i: cur = [cut(q, p[i - 1])]
            cur.append(q)
        elif cur: cur.append(cut(cur[-1], q)); o.append(cur); cur = []
    if cur: o.append(cur)
    return [r for r in o if len(r) > 1]
def clip(ring):
    """A ring cut to the area (Sutherland and Hodgman)."""
    for k, lim, sign in ((0, 0, 1), (0, WD, -1), (1, 0, 1), (1, HD, -1)):
        o = []
        for i, b in enumerate(ring):
            a = ring[i - 1]; ia, ib = (a[k] - lim) * sign >= 0, (b[k] - lim) * sign >= 0
            if ia != ib: t = (lim - a[k]) / (b[k] - a[k]); o.append([round(a[0] + (b[0] - a[0]) * t), round(a[1] + (b[1] - a[1]) * t)])
            if ib: o.append(b)
        ring = o
        if len(ring) < 3: return None
    return ring
roads, rails, water, streams, areas, places, blds = [], [], [], [], [], [], []
homes = [[(X[0] - x0) * 10, (Y[0] - y0) * 10] for l in json.load(open(pack + '/names.json')) if l['k'] in ('city', 'town', 'village', 'hamlet', 'suburb') and not MIL.search(l['n']) for X, Y in [to([l['c'][0]], [l['c'][1]])]]
NEAR, LEAVE = float(os.environ.get('NEAR', 500)) * 10, re.compile(os.environ.get('LEAVE') or r'(?!)', re.I); left = {'roads': 0, 'buildings': 0}
homely = lambda p: any(math.hypot(p[0] - h[0], p[1] - h[1]) < NEAR for h in homes)
for t, p in ways.values():
    n = t.get('name'); n = None if n and MIL.search(n) else n
    if BORDER and 'highway' in t:
        t = {k: v for k, v in t.items() if k not in ('bridge', 'tunnel')}; q = line(p); public = n is not None
        if t['highway'] == 'service' or (n and LEAVE.search(n)) or not (public or all(map(homely, q))): left['roads'] += any(map(inside, q)); continue
        if t['highway'] not in ('trunk', 'primary', 'secondary'): n = None        # the open map's spelling of small roads is not official
    if BORDER and t.get('waterway') in ('canal', 'ditch', 'drain', 'dam', 'weir'): continue
    if BORDER and t.get('landuse') in ('industrial', 'commercial'): continue
    if 'highway' in t:
        link = t['highway'].endswith('_link')
        for r in runs(line(p)):
            w = {'k': t['highway'].replace('_link', ''), 'p': delta(r)}
            if n: w['n'] = n
            if link: w['l'] = 1
            if t.get('oneway'): w['o'] = 1 if t['oneway'] == 'yes' else -1
            if t.get('bridge'): w['b'] = 1
            if t.get('tunnel'): w['u'] = 1
            if t.get('motor_vehicle') == 'no': w['x'] = 1
            if t.get('service'): w['s'] = 1
            if str(t.get('maxspeed', '')).isdigit(): w['v'] = int(t['maxspeed'])
            roads.append(w)
    elif 'railway' in t:
        for r in runs(line(p)): rails.append({'k': t['railway'], 'p': delta(r), **({'u': 1} if t.get('tunnel') else {})})
    elif 'waterway' in t:
        for r in runs(line(p)): streams.append({'k': t['waterway'], 'p': delta(r), **({'n': n} if n else {})})
    else:
        k = 'water' if t.get('natural') == 'water' else 'wood' if t.get('natural') == 'wood' else t.get('leisure') or t.get('landuse') or t.get('amenity')
        r = clip(line(p)); 
        if r and k: (water if k == 'water' else areas).append({'k': k, 'p': delta(r), **({'n': n} if n else {})})
for b in builds:
    t, p = ({}, b) if not isinstance(b[0], dict) else (b[0], b[1:]); n = t.get('name')
    if n and MIL.search(n): t = {k: v for k, v in t.items() if k != 'name'}
    r = line(p)
    if len(r) < 3 or not all(map(inside, r)): continue
    if BORDER and not homely(r[0]): left['buildings'] += 1; continue
    h = t.get('height') or (t['building:levels'] * 3.2 if t.get('building:levels') else 0)
    blds.append([round(float(h) * 10), delta(r)] + ([t['name']] if t.get('name') else []))
seen = set()
for t, lon, lat in nodes:
    k = t.get('amenity') or t.get('railway') or t.get('highway') or t.get('shop'); n = t.get('name')
    if n and not MIL.search(n) and k in ('hospital', 'school', 'station', 'bus_station') and len(n) < 44 and (k, n) not in seen:
        seen.add((k, n))
        X, Y = to([lon / 1e6], [lat / 1e6]); p = [round((X[0] - x0) * 10), round((Y[0] - y0) * 10)]
        if inside(p): places.append({'k': k, 'n': n, 'p': p})
for f in glob.glob(pack + '/names.json'):
    for l in json.load(open(f)):
        X, Y = to([l['c'][0]], [l['c'][1]]); p = [round((X[0] - x0) * 10), round((Y[0] - y0) * 10)]
        if inside(p) and not MIL.search(l['n']): places.append({'k': l['k'], 'n': l['n'], 'p': p, 'r': l.get('p', 0)})
def size(r): return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1]))) / 200
MIN = float(os.environ.get('SMALLEST', 0))     # square metres; sheds below this are left out so that the page stays light
def points(d):
    o, a, b = [], 0, 0
    for i in range(0, len(d), 2): a += d[i]; b += d[i + 1]; o.append([a, b])
    return o
blds = sorted((b for b in blds if len(b) > 2 or size(points(b[1])) >= MIN), key=lambda b: -size(points(b[1])))   # largest first, so that a busy screen can stop early
z0 = int(z.min())       # heights are kept above this: a tenth of a metre in two bytes only reaches 3,276 m
if z.max() - z0 > 3276: sys.exit('More than 3,276 m between the lowest and the highest point. Choose a smaller box.')
rel = json.load(open(pack + '/pack.json'))['date']
o = {'format': 'alloy-area', 'version': 1, 'name': name, 'state': state, 'epsg': epsg, 'x0': x0, 'y0': y0, 'step': STEP, 'nx': nx, 'ny': ny,
     'z0': z0, 'z': b64((np.round((z[::-1] - z0) * 10)).astype('<i2').tobytes()), 'cover': b64(cov[::-1].astype('uint8').tobytes()), 'picture': 'data:image/jpeg;base64,' + b64(buf.getvalue()), 'pictureDate': f'{y}-{m}-{d}',
     'roads': roads, 'rails': rails, 'water': water, 'streams': streams, 'areas': areas, 'buildings': blds, 'places': places,
     'credit': [f'Streets, buildings, water and names: © OpenStreetMap contributors, Overture Maps Foundation, Google, Microsoft, {rel}. Open Database License 1.0',
                'Heights: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved',
                'Ground cover: © ESA WorldCover project 2021, contains modified Copernicus Sentinel data, CC BY 4.0', f'Picture: contains modified Copernicus Sentinel data {y}']}
os.makedirs(os.path.dirname(out) or '.', exist_ok=True); open(out, 'w').write(json.dumps(o, separators=(',', ':'), ensure_ascii=False))
print(out, round(os.path.getsize(out) / 1e6, 2), 'MB', {k: len(o[k]) for k in ('roads', 'rails', 'water', 'streams', 'areas', 'buildings', 'places')})
if BORDER: print('left out near the border:', left)
