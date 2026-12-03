"""Build the static game data for the Japan rail hide-and-seek game.

Inputs (data-raw/, see pipeline/README.md for download URLs):
  N02-24  railways + stations           MLIT KSJ, CC BY 4.0
  S12-25  passengers per station        MLIT KSJ
  N03     municipal boundaries          MLIT KSJ
  C28-21  airports                      MLIT KSJ
  GSI DEM tiles (elevation, fetched + cached)

Outputs (web/public/data/):
  stations.json  one profile per station complex
  lines.json     lines with modelled edge times
  rail.geojson   simplified line geometry for the map
  prefs.geojson  simplified prefecture outlines for the map
  meta.json      airports, big cities, capitals, prefectures
"""
from __future__ import annotations

import heapq
import json
import math
import os
import re
import sys
import urllib.request
from collections import defaultdict, Counter
from concurrent.futures import ThreadPoolExecutor

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
from shapely.geometry import Point, mapping, LineString, MultiLineString
from shapely.ops import linemerge, nearest_points, unary_union
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data-raw")
OUT = os.path.join(ROOT, "web", "public", "data")
CACHE = os.path.join(RAW, "cache")
os.makedirs(OUT, exist_ok=True)
os.makedirs(CACHE, exist_ok=True)

N02_ST = f"{RAW}/N02-24_GML/UTF-8/N02-24_Station.geojson"
N02_RR = f"{RAW}/N02-24_GML/UTF-8/N02-24_RailroadSection.geojson"
S12 = f"{RAW}/S12-25_GML/S12-25_GML/UTF-8/S12-25_NumberOfPassengers.geojson"
N03 = f"{RAW}/N03-20250101_GML/N03-20250101.geojson"
N03_PREF = f"{RAW}/N03-20250101_GML/N03-20250101_prefecture.geojson"
C28 = f"{RAW}/C28-21_GML/UTF-8/C28-21_Airport.geojson"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def hav_km(lat1, lon1, lat2, lon2):
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ---------------------------------------------------------------- romaji
import cutlet

_cut = cutlet.Cutlet()
_cut.use_foreign_spelling = False


def _fix_vowels(s: str) -> str:
    s = re.sub(r"ou", "o", s)
    s = re.sub(r"Ou", "O", s)
    s = re.sub(r"uu", "u", s)
    s = re.sub(r"Uu", "U", s)
    s = re.sub(r"oo(?=[^aeiou]|$)", "o", s)
    s = re.sub(r"\bOo", "O", s)
    return s


def romaji(ja: str) -> str:
    if not ja:
        return ""
    # keep bracketed sub-names: 押上（スカイツリー前） -> Oshiage (Sukaitsuri-mae)
    m = re.match(r"^(.*?)[（(](.*)[）)]$", ja)
    if m:
        a, b = romaji(m.group(1)), romaji(m.group(2))
        return f"{a} ({b})" if b else a
    r = _cut.romaji(ja)
    r = re.sub(r"'(\w)", lambda m: m.group(1).lower(), r)
    r = _fix_vowels(r)
    # CamelCase joins: "ShinOsaka" -> "Shin-Osaka", "SanYo" -> "Sanyo"
    r = re.sub(r"\bShin([A-Z])", r"Shin-\1", r)
    r = re.sub(r"([a-z])([A-Z])", lambda m: m.group(1) + m.group(2).lower(), r)
    words = [w for w in re.split(r"[\s]+", r) if w]
    out = "-".join(w[:1].upper() + w[1:] for w in words)
    out = out.replace("'", "")
    return out


OPERATOR_EN = {
    "東日本旅客鉄道": "JR East", "東海旅客鉄道": "JR Central", "西日本旅客鉄道": "JR West",
    "北海道旅客鉄道": "JR Hokkaido", "四国旅客鉄道": "JR Shikoku", "九州旅客鉄道": "JR Kyushu",
    "東京地下鉄": "Tokyo Metro", "東京都": "Toei", "大阪市高速電気軌道": "Osaka Metro",
    "名古屋市": "Nagoya Municipal Subway", "横浜市": "Yokohama Municipal Subway",
    "札幌市": "Sapporo Municipal Subway", "福岡市": "Fukuoka City Subway", "京都市": "Kyoto Municipal Subway",
    "神戸市": "Kobe Municipal Subway", "仙台市": "Sendai City Subway",
    "小田急電鉄": "Odakyu", "京王電鉄": "Keio", "東急電鉄": "Tokyu", "西武鉄道": "Seibu", "東武鉄道": "Tobu",
    "京成電鉄": "Keisei", "京浜急行電鉄": "Keikyu", "相模鉄道": "Sotetsu", "近畿日本鉄道": "Kintetsu",
    "阪急電鉄": "Hankyu", "阪神電気鉄道": "Hanshin", "京阪電気鉄道": "Keihan", "南海電気鉄道": "Nankai",
    "名古屋鉄道": "Meitetsu", "西日本鉄道": "Nishitetsu", "首都圏新都市鉄道": "Tsukuba Express",
    "東京臨海高速鉄道": "Rinkai Line", "ゆりかもめ": "Yurikamome", "東京モノレール": "Tokyo Monorail",
    "広島電鉄": "Hiroden", "札幌市交通事業振興公社": "Sapporo Streetcar", "沖縄都市モノレール": "Okinawa Monorail",
    "宇都宮ライトレール": "Utsunomiya Light Rail", "舞浜リゾートライン": "Disney Resort Line", "長崎電気軌道": "Nagasaki Tram",
    "岡山電気軌道": "Okayama Tram", "伊予鉄道": "Iyotetsu", "高松琴平電気鉄道": "Kotoden", "万葉線": "Manyosen", "江ノ島電鉄": "Enoden", "富士山麓電気鉄道": "Fujikyu",
}
OPS_SUFFIX = [("電気鉄道", " Electric Railway"), ("電鉄", " Electric Railway"), ("鉄道", " Railway"),
              ("交通", " Transit"), ("軌道", " Tramway"), ("急行電鉄", " Express")]


def operator_en(ja: str) -> str:
    ja = re.sub(r"^(一般社団法人|一般財団法人|公益財団法人|株式会社)", "", ja)
    if ja.endswith("市") and len(ja) <= 4:
        return romaji(ja[:-1]) + " City"
    if ja in OPERATOR_EN:
        return OPERATOR_EN[ja]
    for suf, en in OPS_SUFFIX:
        if ja.endswith(suf) and len(ja) > len(suf):
            return romaji(ja[: -len(suf)]) + en
    return romaji(ja)


LINE_EN = {"山手線": "Yamanote Line", "中央線": "Chuo Line", "総武線": "Sobu Line", "京浜東北線": "Keihin-Tohoku Line",
           "大阪環状線": "Osaka Loop Line", "東海道線": "Tokaido Line", "山陽線": "Sanyo Line", "信越線": "Shinetsu Line"}


def line_en(ja: str) -> str:
    ja = re.sub(r"^[0-9０-９]+号線", "", ja) or ja
    if ja in LINE_EN:
        return LINE_EN[ja]
    s = ja
    for suf, en in [("新幹線", " Shinkansen"), ("本線", " Main Line"), ("線", " Line")]:
        if s.endswith(suf) and len(s) > len(suf):
            return romaji(s[: -len(suf)]) + en
    return romaji(s)


PREFS = [
    ("北海道", "Hokkaido", "Hokkaido"), ("青森県", "Aomori", "Tohoku"), ("岩手県", "Iwate", "Tohoku"),
    ("宮城県", "Miyagi", "Tohoku"), ("秋田県", "Akita", "Tohoku"), ("山形県", "Yamagata", "Tohoku"),
    ("福島県", "Fukushima", "Tohoku"), ("茨城県", "Ibaraki", "Kanto"), ("栃木県", "Tochigi", "Kanto"),
    ("群馬県", "Gunma", "Kanto"), ("埼玉県", "Saitama", "Kanto"), ("千葉県", "Chiba", "Kanto"),
    ("東京都", "Tokyo", "Kanto"), ("神奈川県", "Kanagawa", "Kanto"), ("新潟県", "Niigata", "Chubu"),
    ("富山県", "Toyama", "Chubu"), ("石川県", "Ishikawa", "Chubu"), ("福井県", "Fukui", "Chubu"),
    ("山梨県", "Yamanashi", "Chubu"), ("長野県", "Nagano", "Chubu"), ("岐阜県", "Gifu", "Chubu"),
    ("静岡県", "Shizuoka", "Chubu"), ("愛知県", "Aichi", "Chubu"), ("三重県", "Mie", "Kansai"),
    ("滋賀県", "Shiga", "Kansai"), ("京都府", "Kyoto", "Kansai"), ("大阪府", "Osaka", "Kansai"),
    ("兵庫県", "Hyogo", "Kansai"), ("奈良県", "Nara", "Kansai"), ("和歌山県", "Wakayama", "Kansai"),
    ("鳥取県", "Tottori", "Chugoku"), ("島根県", "Shimane", "Chugoku"), ("岡山県", "Okayama", "Chugoku"),
    ("広島県", "Hiroshima", "Chugoku"), ("山口県", "Yamaguchi", "Chugoku"), ("徳島県", "Tokushima", "Shikoku"),
    ("香川県", "Kagawa", "Shikoku"), ("愛媛県", "Ehime", "Shikoku"), ("高知県", "Kochi", "Shikoku"),
    ("福岡県", "Fukuoka", "Kyushu"), ("佐賀県", "Saga", "Kyushu"), ("長崎県", "Nagasaki", "Kyushu"),
    ("熊本県", "Kumamoto", "Kyushu"), ("大分県", "Oita", "Kyushu"), ("宮崎県", "Miyazaki", "Kyushu"),
    ("鹿児島県", "Kagoshima", "Kyushu"), ("沖縄県", "Okinawa", "Kyushu"),
]
PREF_IDX = {p[0]: i for i, p in enumerate(PREFS)}
REGIONS = ["Hokkaido", "Tohoku", "Kanto", "Chubu", "Kansai", "Chugoku", "Shikoku", "Kyushu"]
# capital municipality (N03_004) and preferred station name
CAPITALS = {
    "北海道": ("札幌市", "札幌"), "青森県": ("青森市", "青森"), "岩手県": ("盛岡市", "盛岡"), "宮城県": ("仙台市", "仙台"),
    "秋田県": ("秋田市", "秋田"), "山形県": ("山形市", "山形"), "福島県": ("福島市", "福島"), "茨城県": ("水戸市", "水戸"),
    "栃木県": ("宇都宮市", "宇都宮"), "群馬県": ("前橋市", "前橋"), "埼玉県": ("さいたま市", "浦和"), "千葉県": ("千葉市", "千葉"),
    "東京都": ("新宿区", "都庁前"), "神奈川県": ("横浜市", "関内"), "新潟県": ("新潟市", "新潟"), "富山県": ("富山市", "富山"),
    "石川県": ("金沢市", "金沢"), "福井県": ("福井市", "福井"), "山梨県": ("甲府市", "甲府"), "長野県": ("長野市", "長野"),
    "岐阜県": ("岐阜市", "岐阜"), "静岡県": ("静岡市", "静岡"), "愛知県": ("名古屋市", "市役所"), "三重県": ("津市", "津"),
    "滋賀県": ("大津市", "大津"), "京都府": ("京都市", "丸太町"), "大阪府": ("大阪市", "谷町四丁目"), "兵庫県": ("神戸市", "県庁前"),
    "奈良県": ("奈良市", "近鉄奈良"), "和歌山県": ("和歌山市", "和歌山"), "鳥取県": ("鳥取市", "鳥取"), "島根県": ("松江市", "松江"),
    "岡山県": ("岡山市", "岡山"), "広島県": ("広島市", "広島"), "山口県": ("山口市", "山口"), "徳島県": ("徳島市", "徳島"),
    "香川県": ("高松市", "高松"), "愛媛県": ("松山市", "松山市"), "高知県": ("高知市", "高知"), "福岡県": ("福岡市", "天神"),
    "佐賀県": ("佐賀市", "佐賀"), "長崎県": ("長崎市", "長崎"), "熊本県": ("熊本市", "熊本"), "大分県": ("大分市", "大分"),
    "宮崎県": ("宮崎市", "宮崎"), "鹿児島県": ("鹿児島市", "鹿児島中央"), "沖縄県": ("那覇市", "県庁前"),
}
AIRPORT_EN = {
    "東京国際空港": "Haneda (Tokyo Intl)", "成田国際空港": "Narita Intl", "関西国際空港": "Kansai Intl",
    "中部国際空港": "Chubu Centrair Intl", "大阪国際空港": "Itami (Osaka Intl)", "新千歳空港": "New Chitose",
}


def hz50(pref: str, lon: float) -> bool:
    east = {"北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県",
            "埼玉県", "千葉県", "東京都", "神奈川県", "新潟県", "山梨県"}
    if pref in east:
        return True
    if pref == "静岡県":
        return lon > 138.63  # east of the Fuji River
    return False


# ---------------------------------------------------------------- stations
def mode_of(row) -> str:
    t, op_t, op = int(row.N02_001), int(row.N02_002), row.N02_004
    if op_t == 1:
        return "shinkansen"
    if t == 13:
        return "funicular"
    if t in (14, 15, 16, 22, 23, 24, 25):
        return "monorail"
    if t == 21:
        return "tram"  # refined later by station spacing / operator
    if op_t == 2:
        return "jr"
    return "rail"


SUBWAY_OPS = {"東京地下鉄", "東京都", "大阪市高速電気軌道", "名古屋市", "横浜市", "札幌市", "福岡市", "京都市", "神戸市", "仙台市"}

log("reading stations")
st = gpd.read_file(N02_ST)
st["pt"] = st.geometry.interpolate(0.5, normalized=True)
st["lat"] = st.pt.y
st["lon"] = st.pt.x
st["mode"] = st.apply(mode_of, axis=1)
st["line_key"] = st.N02_004 + "|" + st.N02_003

# group stations into complexes: KSJ group code, then same name within 500 m
grp_codes = sorted(st.N02_005g.unique())
gi = {g: i for i, g in enumerate(grp_codes)}
parent = list(range(len(grp_codes)))


def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


gpos = st.groupby("N02_005g").agg(lat=("lat", "mean"), lon=("lon", "mean"), name=("N02_005", "first"))
by_name = defaultdict(list)
for g, r in gpos.iterrows():
    by_name[r["name"]].append(g)
for name, gs in by_name.items():
    for i in range(len(gs)):
        for j in range(i + 1, len(gs)):
            a, b = gpos.loc[gs[i]], gpos.loc[gs[j]]
            if hav_km(a.lat, a.lon, b.lat, b.lon) < 0.5:
                parent[find(gi[gs[i]])] = find(gi[gs[j]])
st["node_root"] = st.N02_005g.map(lambda g: find(gi[g]))
roots = sorted(st.node_root.unique())
root_to_node = {r: i for i, r in enumerate(roots)}
st["node"] = st.node_root.map(root_to_node)
NN = len(roots)
log("station rows", len(st), "complexes", NN)

# ridership: latest available year per station code
log("reading ridership")
s12 = pyogrio.read_dataframe(S12, read_geometry=False)
pax_cols = [f"S12_{i:03d}" for i in range(9, 62, 4)]
pax = {}
for _, r in s12.iterrows():
    v = None
    for c in reversed(pax_cols):
        x = r[c]
        if pd.notna(x) and x > 0:
            v = int(x)
            break
    if v is not None:
        # duplicated stations (shared counts) are flagged in the column before; keep max per code
        pax[r.S12_001c] = max(pax.get(r.S12_001c, 0), v)
st["pax"] = st.N02_005c.map(pax)

# ---------------------------------------------------------------- line graph
log("reading rail sections")
rr = gpd.read_file(N02_RR)
rr["line_key"] = rr.N02_004 + "|" + rr.N02_003


def rkey(x, y):
    return (round(x, 6), round(y, 6))


line_edges = {}  # line_key -> list of (nodeA, nodeB, km)
line_geoms = {}
for lk, rows in rr.groupby("line_key"):
    srows = st[st.line_key == lk]
    adj = defaultdict(list)
    geoms = list(rows.geometry) + list(srows.geometry)
    for g in geoms:
        parts = g.geoms if g.geom_type == "MultiLineString" else [g]
        for p in parts:
            cs = list(p.coords)
            for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
                a, b = rkey(x1, y1), rkey(x2, y2)
                d = hav_km(y1, x1, y2, x2)
                adj[a].append((b, d))
                adj[b].append((a, d))
    vert_station = {}
    st_verts = {}
    for _, s in srows.iterrows():
        vs = [rkey(x, y) for x, y in s.geometry.coords]
        st_verts.setdefault(s.node, set()).update(vs)
    for n, vs in st_verts.items():
        for v in vs:
            vert_station[v] = n
    edges = {}
    for n, vs in st_verts.items():
        dist = {v: 0.0 for v in vs}
        pq = [(0.0, v) for v in vs]
        heapq.heapify(pq)
        while pq:
            d, v = heapq.heappop(pq)
            if d > dist.get(v, 1e18):
                continue
            o = vert_station.get(v)
            if o is not None and o != n:
                k = (min(n, o), max(n, o))
                edges[k] = min(edges.get(k, 1e18), d)
                continue  # don't pass through other stations
            for w, dw in adj[v]:
                nd = d + dw
                if nd < dist.get(w, 1e18) and nd < 400:
                    dist[w] = nd
                    heapq.heappush(pq, (nd, w))
    line_edges[lk] = [(a, b, km) for (a, b), km in edges.items()]
    u = unary_union(list(rows.geometry) + list(srows.geometry))
    line_geoms[lk] = linemerge(u) if u.geom_type == "MultiLineString" else u

# lines whose stations are not in rr (no section rows) get nothing; report isolated stations
deg = Counter()
for lk, es in line_edges.items():
    for a, b, _ in es:
        deg[(lk, a)] += 1
        deg[(lk, b)] += 1
iso = [(r.line_key, r.N02_005) for _, r in st.iterrows() if deg[(r.line_key, r.node)] == 0]
log("isolated station-line pairs:", len(iso), iso[:15])

# ---------------------------------------------------------------- lines + time model
SPEED = {"shinkansen": (265, 1.5), "jr_fast": (88, 0.3), "rail_fast": (70, 0.4), "jr": (55, 0.6), "rail": (55, 0.5), "rail_urban": (45, 0.5),
         "subway": (35, 0.5), "tram": (16, 0.3), "monorail": (32, 0.4), "funicular": (8, 0.5)}


def headway(mode, median_pax):
    if mode == "shinkansen":
        return 15
    if median_pax is None:
        median_pax = 0
    if median_pax > 40000:
        h = 4
    elif median_pax > 15000:
        h = 7
    elif median_pax > 5000:
        h = 12
    elif median_pax > 1500:
        h = 20
    elif median_pax > 300:
        h = 40
    else:
        h = 60
    if mode in ("subway",):
        h = min(h, 6)
    if mode in ("tram", "monorail"):
        h = min(h, 12)
    return h


lines_out = []
line_index = {}
for lk, es in sorted(line_edges.items()):
    if not es:
        continue
    srows = st[st.line_key == lk]
    op, name = lk.split("|", 1)
    modes = Counter(srows["mode"])
    mode = modes.most_common(1)[0][0]
    total_km = sum(e[2] for e in es)
    spacing = total_km / max(1, len(es))
    if op in SUBWAY_OPS and mode in ("rail", "tram"):
        mode = "subway"
    if mode == "tram" and spacing > 1.2:
        mode = "rail"
    model = mode
    if mode == "jr" and spacing > 3.0 and (name.endswith("本線") or total_km > 80):
        model = "jr_fast"
    if mode == "rail" and spacing > 2.5 and total_km > 40:
        model = "rail_fast"
    if mode == "rail" and spacing < 1.6:
        model = "rail_urban"
    speed, dwell = SPEED[model]
    med = srows.groupby("node").pax.max().median()
    med = None if pd.isna(med) else float(med)
    hw = headway(mode, med)
    lid = len(lines_out)
    line_index[lk] = lid
    lines_out.append({
        "id": lid, "ja": name, "en": line_en(name), "opJa": op, "op": operator_en(op), "mode": mode,
        "wait": round(hw / 2, 1), "opId": op,
        "edges": [[a, b, round(km / speed * 60 + dwell, 1), round(km, 2)] for a, b, km in es],
    })
log("lines", len(lines_out))

# walking transfers between nearby complexes with different names
cpos = st.groupby("node").agg(lat=("lat", "mean"), lon=("lon", "mean"))
cl = list(cpos.itertuples())
grid = defaultdict(list)
for r in cl:
    grid[(int(r.lat * 200), int(r.lon * 200))].append(r)
walks = []
for r in cl:
    gy, gx = int(r.lat * 200), int(r.lon * 200)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for o in grid[(gy + dy, gx + dx)]:
                if o.Index <= r.Index:
                    continue
                d = hav_km(r.lat, r.lon, o.lat, o.lon)
                if d <= 0.4:
                    walks.append([int(r.Index), int(o.Index), round(3 + d * 15, 1)])
log("walk transfers", len(walks))

# connected components over complexes
adjn = defaultdict(set)
for L in lines_out:
    for a, b, _, _ in L["edges"]:
        adjn[a].add(b)
        adjn[b].add(a)
for a, b, _ in walks:
    adjn[a].add(b)
    adjn[b].add(a)
comp = [-1] * NN
cid = 0
for s in range(NN):
    if comp[s] != -1:
        continue
    stack = [s]
    comp[s] = cid
    while stack:
        v = stack.pop()
        for w in adjn[v]:
            if comp[w] == -1:
                comp[w] = cid
                stack.append(w)
    cid += 1
sizes = Counter(comp)
main = sizes.most_common(1)[0][0]
log("components", cid, "main size", sizes[main], "next", sizes.most_common(6)[1:])

# ---------------------------------------------------------------- node table
nodes = st.groupby("node").agg(
    lat=("lat", "mean"), lon=("lon", "mean"), ja=("N02_005", lambda x: Counter(x).most_common(1)[0][0]),
)
node_pax = st.groupby(["node", "N02_005c"]).pax.max().groupby("node").sum(min_count=1)
nodes["pax"] = node_pax
node_lines = defaultdict(set)
for _, r in st.iterrows():
    if r.line_key in line_index:
        node_lines[r.node].add(line_index[r.line_key])
nodes["playable"] = [comp[i] == main for i in nodes.index]

# admin areas
log("reading N03 (large)")
n03 = pyogrio.read_dataframe(N03, columns=["N03_001", "N03_003", "N03_004", "N03_005", "N03_007"])
n03 = n03[n03.N03_007.notna()]
pts = gpd.GeoDataFrame(nodes[[]].copy(), geometry=gpd.points_from_xy(nodes.lon, nodes.lat), crs=n03.crs)
j = gpd.sjoin(pts, n03, how="left", predicate="within")
j = j[~j.index.duplicated()]
miss = j.N03_001.isna()
if miss.any():
    jn = gpd.sjoin_nearest(pts[miss].to_crs(6677), n03.to_crs(6677), how="left")
    jn = jn[~jn.index.duplicated()]
    for c in ["N03_001", "N03_003", "N03_004", "N03_005", "N03_007"]:
        j.loc[miss, c] = jn[c]
nodes["pref"] = j.N03_001
nodes["muni"] = j.N03_004
nodes["ward"] = j.N03_005
nodes["muniCode"] = j.N03_007.str[:5]
log("admin join done; missing", nodes.pref.isna().sum())

# designated cities (have wards) + Tokyo 23 wards as one big city
desig = sorted(set(n03[(n03.N03_005.fillna("").str.endswith("区")) & (n03.N03_004.str.endswith("市"))].N03_004))
log("designated cities", len(desig), desig)


def main_station(mask, prefer_name=None):
    cand = nodes[mask & nodes.playable]
    if prefer_name is not None:
        m = cand[cand.ja == prefer_name]
        if len(m):
            return int(m.index[0])
    if not len(cand):
        return None
    return int(cand.pax.fillna(0).idxmax())


big_cities = []
for c in desig:
    n = main_station(nodes.muni == c, c[:-1])
    big_cities.append({"ja": c, "en": romaji(c[:-1]), "node": n})
tokyo_wards = nodes.pref.eq("東京都") & nodes.muni.fillna("").str.endswith("区")
big_cities.append({"ja": "東京23区", "en": "Tokyo", "node": main_station(tokyo_wards, "東京")})
big_cities = [b for b in big_cities if b["node"] is not None]

capitals = []
for p, (m, stname) in CAPITALS.items():
    n = main_station((nodes.pref == p) & (nodes.muni == m), stname)
    if n is not None:
        capitals.append({"pref": PREF_IDX[p], "ja": m, "en": romaji(m[:-1]) if m[-1] in "市区" else romaji(m), "node": n})
log("capitals", len(capitals))

# airports
ap = gpd.read_file(C28)
ap = ap[(ap.C28_004 == "供用中") & ~ap.C28_005.str.contains("ヘリポート")]
ap = ap.drop_duplicates("C28_005")
airports = []
for _, a in ap.iterrows():
    c = a.geometry.centroid
    nm = a.C28_005
    en = AIRPORT_EN.get(nm) or (romaji(re.sub(r"(国際)?(空港|飛行場)$", "", nm)) + " Airport")
    airports.append({"ja": nm, "en": en, "lat": round(c.y, 5), "lon": round(c.x, 5)})
log("airports", len(airports))

# coast distance via union of prefectures
log("coastline")
pref_g = gpd.read_file(N03_PREF)
land = unary_union(pref_g.geometry.simplify(0.0005))
coast = land.boundary
coast_tree_geoms = list(coast.geoms) if hasattr(coast, "geoms") else [coast]
tree = STRtree(coast_tree_geoms)


def coast_km(lat, lon):
    p = Point(lon, lat)
    i = tree.nearest(p)
    q = nearest_points(p, coast_tree_geoms[i])[1]
    return hav_km(lat, lon, q.y, q.x)


nodes["coast"] = [round(coast_km(r.lat, r.lon), 2) for r in nodes.itertuples()]

# elevation from GSI DEM tiles (z11), cached
Z = 11


def tile_px(lat, lon, z=Z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return int(x), int(y), int((x % 1) * 256), int((y % 1) * 256)


def fetch_tile(t):
    x, y = t
    fn = f"{CACHE}/dem_{Z}_{x}_{y}.txt"
    if not os.path.exists(fn):
        url = f"https://cyberjapandata.gsi.go.jp/xyz/dem/{Z}/{x}/{y}.txt"
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read()
        except Exception as e:  # 404 = sea / no data
            data = b""
        with open(fn, "wb") as f:
            f.write(data)
    with open(fn, "rb") as f:
        txt = f.read().decode()
    if not txt:
        return t, None
    return t, [row.split(",") for row in txt.strip().split("\n")]


tiles_needed = {}
for r in nodes.itertuples():
    x, y, px, py = tile_px(r.lat, r.lon)
    tiles_needed[r.Index] = ((x, y), px, py)
uniq = sorted(set(v[0] for v in tiles_needed.values()))
log("dem tiles", len(uniq))
with ThreadPoolExecutor(12) as ex:
    tiles = dict(ex.map(fetch_tile, uniq))


def elev_at(t, px, py):
    g = tiles.get(t)
    if g is None:
        return 0.0
    for r in range(0, 6):  # search a small neighbourhood for valid cells
        vals = []
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                yy, xx = py + dy, px + dx
                if 0 <= yy < len(g) and 0 <= xx < len(g[yy]):
                    v = g[yy][xx]
                    if v not in ("e", ""):
                        vals.append(float(v))
        if vals:
            return sum(vals) / len(vals)
    return 0.0


nodes["elev"] = [round(elev_at(*tiles_needed[i])) for i in nodes.index]

# nearest features
nidx = list(nodes.index)
lat = nodes.lat.to_numpy()
lon = nodes.lon.to_numpy()


def nearest(lat0, lon0, plist):
    best, bd = -1, 1e18
    for i, (la, lo) in enumerate(plist):
        d = hav_km(lat0, lon0, la, lo)
        if d < bd:
            best, bd = i, d
    return best, bd


ap_pts = [(a["lat"], a["lon"]) for a in airports]
city_pts = [(nodes.lat[b["node"]], nodes.lon[b["node"]]) for b in big_cities]
cap_pts = [(nodes.lat[c["node"]], nodes.lon[c["node"]]) for c in capitals]
shin_nodes = sorted({r.node for _, r in st[st["mode"] == "shinkansen"].iterrows() if nodes.playable[r.node]})
shin_pts = [(nodes.lat[n], nodes.lon[n]) for n in shin_nodes]

stations_out = []
for i in nidx:
    r = nodes.loc[i]
    ls = sorted(node_lines[i])
    mset = sorted({lines_out[l]["mode"] for l in ls})
    ops = sorted({lines_out[l]["op"] for l in ls})
    a_i, a_d = nearest(r.lat, r.lon, ap_pts)
    c_i, c_d = nearest(r.lat, r.lon, city_pts)
    k_i, k_d = nearest(r.lat, r.lon, cap_pts)
    s_i, s_d = nearest(r.lat, r.lon, shin_pts)
    pref = r.pref if isinstance(r.pref, str) else None
    muni = r.muni if isinstance(r.muni, str) else ""
    stations_out.append({
        "id": int(i), "ja": r.ja, "en": romaji(r.ja), "lat": round(r.lat, 5), "lon": round(r.lon, 5),
        "play": bool(r.playable), "lines": ls, "modes": mset, "ops": ops,
        "pref": PREF_IDX.get(pref, -1), "muni": muni, "muniEn": romaji(re.sub(r"[市区町村]$", "", muni)) if muni else "",
        "muniCode": r.muniCode if isinstance(r.muniCode, str) else "",
        "pax": None if pd.isna(r.pax) else int(r.pax), "elev": int(r.elev), "coast": float(r.coast),
        "hz": 50 if pref and hz50(pref, r.lon) else 60,
        "air": [a_i, round(a_d, 2)], "city": [c_i, round(c_d, 2)], "cap": [k_i, round(k_d, 2)],
        "shin": [shin_nodes[s_i], round(s_d, 2)],
    })

with open(f"{OUT}/stations.json", "w") as f:
    json.dump(stations_out, f, ensure_ascii=False, separators=(",", ":"))
with open(f"{OUT}/lines.json", "w") as f:
    json.dump({"lines": lines_out, "walks": walks}, f, ensure_ascii=False, separators=(",", ":"))
with open(f"{OUT}/meta.json", "w") as f:
    json.dump({
        "prefs": [{"ja": p[0], "en": p[1], "region": REGIONS.index(p[2])} for p in PREFS],
        "regions": REGIONS, "airports": airports, "cities": big_cities, "capitals": capitals,
        "built": pd.Timestamp.now().isoformat(),
    }, f, ensure_ascii=False, separators=(",", ":"))

# map geometry
log("map geometry")
feats = []
for lk, lid in line_index.items():
    g = line_geoms[lk].simplify(0.0002)
    feats.append({"type": "Feature", "properties": {"l": lid, "m": lines_out[lid]["mode"]},
                  "geometry": json.loads(json.dumps(mapping(g)))})


def round_coords(o):
    if isinstance(o, (list, tuple)):
        if o and isinstance(o[0], (int, float)):
            return [round(o[0], 5), round(o[1], 5)]
        return [round_coords(x) for x in o]
    return o


for ft in feats:
    ft["geometry"]["coordinates"] = round_coords(ft["geometry"]["coordinates"])
with open(f"{OUT}/rail.geojson", "w") as f:
    json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))

pf = []
from shapely.geometry import MultiPolygon
for _, r in pref_g.iterrows():
    g = r.geometry
    polys = [q for q in (g.geoms if g.geom_type == "MultiPolygon" else [g]) if q.area > 0.002]
    g = MultiPolygon(polys).simplify(0.006, preserve_topology=True)
    if g.is_empty:
        continue
    gj = json.loads(json.dumps(mapping(g)))
    gj["coordinates"] = round_coords(gj["coordinates"])
    pf.append({"type": "Feature", "properties": {"p": PREF_IDX.get(r.N03_001, -1)}, "geometry": gj})
with open(f"{OUT}/prefs.geojson", "w") as f:
    json.dump({"type": "FeatureCollection", "features": pf}, f, separators=(",", ":"))

log("done:", sum(s["play"] for s in stations_out), "playable stations")
