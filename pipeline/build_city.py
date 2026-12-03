"""Build web/public/data/city.json: facilities for the City questions.

The City questions ("Is your nearest hospital the same as mine?") only work inside the big
cities: Tokyo's 23 special wards and the 20 government-designated cities. This script

  1. finds the stations inside those cities (from stations.json, by municipality),
  2. fetches hospitals, libraries, museums, parks, universities and police stations around each
     city from Wikidata (query.wikidata.org, CC0),
  3. stores, for every station near a city, the nearest facility of each kind and its distance.

Run from the repo root:  python3 pipeline/build_city.py
Needs: cutlet (+ fugashi, unidic-lite) for romaji names. Wikidata responses are cached in
data-raw/cache/wikidata/, so a rerun does not hit the API again.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "public", "data")
CACHE = os.path.join(ROOT, "data-raw", "cache", "wikidata")
os.makedirs(CACHE, exist_ok=True)
SPARQL = "https://query.wikidata.org/sparql"

# Tokyo's 23 wards count as one city; designated cities are matched by their Japanese name
CITIES = [
    ("Tokyo (23 wards)", "東京23区", None),
    ("Sapporo", "札幌市", "札幌市"), ("Sendai", "仙台市", "仙台市"), ("Saitama", "さいたま市", "さいたま市"),
    ("Chiba", "千葉市", "千葉市"), ("Yokohama", "横浜市", "横浜市"), ("Kawasaki", "川崎市", "川崎市"),
    ("Sagamihara", "相模原市", "相模原市"), ("Niigata", "新潟市", "新潟市"), ("Shizuoka", "静岡市", "静岡市"),
    ("Hamamatsu", "浜松市", "浜松市"), ("Nagoya", "名古屋市", "名古屋市"), ("Kyoto", "京都市", "京都市"),
    ("Osaka", "大阪市", "大阪市"), ("Sakai", "堺市", "堺市"), ("Kobe", "神戸市", "神戸市"),
    ("Okayama", "岡山市", "岡山市"), ("Hiroshima", "広島市", "広島市"), ("Kitakyushu", "北九州市", "北九州市"),
    ("Fukuoka", "福岡市", "福岡市"), ("Kumamoto", "熊本市", "熊本市"),
]

# kind -> Wikidata class (instances of it or of any subclass)
KINDS = {
    "hospital": "Q16917",
    "library": "Q7075",
    "museum": "Q33506",
    "park": "Q22698",
    "university": "Q3918",
    "police": "Q861951",
}
PAD = 0.06  # degrees around each city's stations (about 5-6 km)
MAX_KM = 5.0  # a station farther than this from every facility of a kind gets none


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def hav_km(lat1, lon1, lat2, lon2):
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ---------------------------------------------------------------- romaji (same rules as build_data.py)
_cut = None


def romaji(ja: str) -> str:
    global _cut
    if _cut is None:
        import cutlet
        _cut = cutlet.Cutlet()
        _cut.use_foreign_spelling = False
    r = _cut.romaji(ja)
    r = re.sub(r"'(\w)", lambda m: m.group(1).lower(), r)
    for a, b in (("ou", "o"), ("Ou", "O"), ("uu", "u"), ("Uu", "U")):
        r = r.replace(a, b)
    r = re.sub(r"([a-z])([A-Z])", lambda m: m.group(1) + m.group(2).lower(), r)
    words = [w for w in r.split() if w]
    return " ".join(w[:1].upper() + w[1:] for w in words).replace("'", "")


def english_name(en: str, ja: str) -> str:
    if en:
        return en.strip()
    if re.fullmatch(r"[\x00-\x7f]+", ja):
        return ja
    try:
        return romaji(ja)
    except Exception:  # noqa: BLE001
        return ja


def sparql(q: str) -> list:
    key = hashlib.sha1(q.encode()).hexdigest()[:16]
    path = os.path.join(CACHE, key + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    if os.environ.get("CACHE_ONLY"):
        return []  # build from what is cached; cities without an answer get no facilities
    url = SPARQL + "?" + urllib.parse.urlencode({"query": q})
    for attempt in range(12):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "hide-and-seek-japan data build", "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                rows = json.load(r)["results"]["bindings"]
            with open(path, "w") as f:
                json.dump(rows, f)
            time.sleep(62)  # the query service may allow only one query a minute
            return rows
        except Exception as e:  # noqa: BLE001
            log("  wikidata retry", attempt + 1, e)
            time.sleep(120)
    raise SystemExit("Wikidata query failed")


def query(box, classes) -> str:
    # facilities of the given classes inside a box (one query per city keeps the count low:
    # the service may allow only one query a minute)
    s, w, n, e = box
    vals = " ".join(f"wd:{c}" for c in classes)
    return f"""SELECT ?i ?cls ?c ?en ?ja WHERE {{
  SERVICE wikibase:box {{ ?i wdt:P625 ?c.
    bd:serviceParam wikibase:cornerWest 'Point({w:.3f} {s:.3f})'^^geo:wktLiteral.
    bd:serviceParam wikibase:cornerEast 'Point({e:.3f} {n:.3f})'^^geo:wktLiteral. }}
  VALUES ?cls {{ {vals} }}
  ?i wdt:P31/wdt:P279* ?cls.
  FILTER NOT EXISTS {{ ?i wdt:P576 [] }}
  OPTIONAL {{ ?i rdfs:label ?en FILTER(lang(?en) = "en") }}
  OPTIONAL {{ ?i rdfs:label ?ja FILTER(lang(?ja) = "ja") }}
}}"""


def main():
    stations = json.load(open(os.path.join(OUT, "stations.json")))
    S = {s["id"]: s for s in stations}

    def city_of(s) -> int:
        c = s.get("muniCode") or ""
        if c.startswith("131") and 13101 <= int(c) <= 13123:
            return 0
        for i, (_, _, muni) in enumerate(CITIES):
            if muni and s.get("muni") == muni:
                return i
        return -1

    in_city = {s["id"]: city_of(s) for s in stations if s.get("play")}
    boxes = []
    for i, (en, ja, _) in enumerate(CITIES):
        ids = [sid for sid, c in in_city.items() if c == i]
        la = [S[x]["lat"] for x in ids]
        lo = [S[x]["lon"] for x in ids]
        boxes.append((min(la) - PAD, min(lo) - PAD, max(la) + PAD, max(lo) + PAD))
        log(f"{en}: {len(ids)} stations")

    poi: dict[str, list] = {k: [] for k in KINDS}
    seen: dict[str, set] = {k: set() for k in KINDS}
    by_cls = {cls: kind for kind, cls in KINDS.items()}
    # one query per city: small boxes keep each query light for the query service
    regs = boxes
    for reg in regs:
        n = {k: 0 for k in KINDS}
        for r in sparql(query(reg, list(by_cls))):
            kind = by_cls.get(r["cls"]["value"].rsplit("/", 1)[-1])
            qid = r["i"]["value"].rsplit("/", 1)[-1]
            m = re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", r["c"]["value"])
            if not kind or qid in seen[kind] or not m:
                continue
            lat, lon = float(m.group(2)), float(m.group(1))
            if not any(b[0] <= lat <= b[2] and b[1] <= lon <= b[3] for b in boxes):
                continue
            en, ja = r.get("en", {}).get("value", ""), r.get("ja", {}).get("value", "")
            if not (en or ja):
                continue
            seen[kind].add(qid)
            poi[kind].append([english_name(en, ja), ja, round(lat, 5), round(lon, 5)])
            n[kind] += 1
        log(f"  {CITIES[regs.index(reg)][0]}: {n}")

    # every station inside any (padded) city box gets its nearest facility of each kind
    kinds = list(KINDS)
    st = {}
    for s in stations:
        if not s.get("play"):
            continue
        if not any(b[0] <= s["lat"] <= b[2] and b[1] <= s["lon"] <= b[3] for b in boxes):
            continue
        row = [in_city.get(s["id"], -1)]
        for k in kinds:
            best, bi = 1e9, -1
            for j, p in enumerate(poi[k]):
                if abs(p[2] - s["lat"]) > 0.1 or abs(p[3] - s["lon"]) > 0.12:
                    continue
                dk = hav_km(s["lat"], s["lon"], p[2], p[3])
                if dk < best:
                    best, bi = dk, j
            row += [bi, round(best, 2)] if bi >= 0 and best <= MAX_KM else [-1, 0]
        st[s["id"]] = row
    out = {
        "source": "Facilities from Wikidata (CC0)",
        "cities": [{"en": en, "ja": ja} for en, ja, _ in CITIES],
        "kinds": kinds,
        "poi": poi,
        "st": st,
    }
    with open(os.path.join(OUT, "city.json"), "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    log("stations with facilities:", len(st), "in a city:", sum(1 for r in st.values() if r[0] >= 0))
    log({k: len(v) for k, v in poi.items()})


if __name__ == "__main__":
    main()
