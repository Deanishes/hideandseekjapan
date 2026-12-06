"""Build station-prototype/data/japan.json from the main game's data/ folder.

Run from the repo root:  python3 station-prototype/tools/build_data.py
Reads only; never writes outside station-prototype/data.
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'data')
OUT = os.path.join(ROOT, 'station-prototype', 'data', 'japan.json')

S = json.load(open(os.path.join(SRC, 'stations.json')))
L = json.load(open(os.path.join(SRC, 'lines.json')))['lines']
M = json.load(open(os.path.join(SRC, 'meta.json')))
P = json.load(open(os.path.join(SRC, 'prefs.geojson')))
R = json.load(open(os.path.join(SRC, 'rail.geojson')))

MODES = ['jr', 'shinkansen', 'rail', 'subway', 'tram', 'monorail']

def r(x, n=4):
    return round(x, n)

# Stations: one compact array each (fields listed in "fields")
fields = ['id', 'ja', 'en', 'lat', 'lon', 'pref', 'muni', 'lines', 'modes', 'jr', 'pax', 'elev', 'coast', 'air', 'airKm', 'city', 'cap', 'capKm', 'shin', 'shinKm']
munis = []; muniIdx = {}
rows = []
for s in S:
    if not s.get('play'):
        continue
    key = s['muniCode']
    if key not in muniIdx:
        muniIdx[key] = len(munis); munis.append([s['muni'], s.get('muniEn') or s['muni']])
    mbits = sum(1 << i for i, m in enumerate(MODES) if m in s['modes'])
    rows.append([s['id'], s['ja'], s['en'], r(s['lat']), r(s['lon']), s['pref'], muniIdx[key], s['lines'], mbits,
                 1 if any(o.startswith('JR') for o in s['ops']) else 0, s.get('pax') or 0, s.get('elev') or 0, r(s.get('coast') or 0, 2),
                 s['air'][0], r(s['air'][1], 1), s['city'][0], s['cap'][0], r(s['cap'][1], 1), s['shin'][0], r(s['shin'][1], 1)])
playIds = {row[0] for row in rows}
shinNames = {s['id']: s['en'] for s in S}

lines = {l['id']: [l['ja'], l['en'], l['op']] for l in L}

def simplify(coords, tol):
    # Douglas-Peucker in degrees: keeps curves smooth, drops redundant points
    pts = [(float(c[0]), float(c[1])) for c in coords]
    if len(pts) < 3:
        return [[r(x, 4), r(y, 4)] for x, y in pts]
    keep = [False] * len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop(); (ax, ay), (bx, by) = pts[a], pts[b]; dx, dy = bx - ax, by - ay; L = (dx * dx + dy * dy) ** 0.5
        best, bi = -1, -1
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * (x - ax) - dx * (y - ay)) / L if L else ((x - ax) ** 2 + (y - ay) ** 2) ** 0.5
            if d > best: best, bi = d, i
        if best > tol:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [[r(x, 4), r(y, 4)] for (x, y), k in zip(pts, keep) if k]

prefs = []
for f in P['features']:
    g = f['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    rings = []
    for poly in polys:
        ring = simplify(poly[0], 0.006)
        if len(ring) >= 4:
            rings.append(ring)
    prefs.append({'p': f['properties']['p'], 'rings': rings})

rail = []
for f in R['features']:
    g = f['geometry']; parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    for part in parts:
        seg = simplify(part, 0.0015)
        if len(seg) >= 2:
            rail.append({'l': f['properties'].get('l'), 'm': f['properties'].get('m'), 'c': seg})

out = {
    'source': 'Built from the main game data/ folder by tools/build_data.py',
    'fields': fields, 'modes': MODES, 'stations': rows, 'munis': munis, 'lines': lines,
    'prefs': M['prefs'], 'regions': M['regions'],
    'airports': [a['en'] for a in M['airports']], 'cities': [c['en'] for c in M['cities']], 'capitals': [c['en'] for c in M['capitals']],
    'shinNames': {str(row[18]): shinNames.get(row[18], '?') for row in rows},
    'prefShapes': prefs, 'rail': rail,
}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB,', len(rows), 'stations,', len(rail), 'rail parts')
