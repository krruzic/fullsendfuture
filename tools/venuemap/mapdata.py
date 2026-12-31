#!/usr/bin/env python3
"""Calgary and the Rockies for the venue map: fetches OpenStreetMap (Overpass) and elevation (AWS Terrain Tiles), and
bakes them into one small file of vector paths (the heights as contour lines). Licences: SOURCES.md.

  python3 tools/venuemap/mapdata.py --raw=<scratch folder> --out=assets/map

The raw answers stay in --raw, are used again by the next run and are never committed. Needs numpy, PIL.
Writes calgary.bin (see pack()) and calgary.json (what, when, licence).
"""
import json, math, struct, sys, time, urllib.parse, urllib.request
from io import BytesIO
from pathlib import Path
import numpy as np
from PIL import Image

opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
RAW, OUT = Path(opt["raw"]), Path(opt["out"])
RAW.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)

# south, west, north, east
CITY = (50.86, -114.30, 51.22, -113.72)
VALLEY = (50.95, -115.60, 51.17, -115.12)  # the mountains round Tundra: every road, and contour lines
REGION = (50.60, -115.75, 51.50, -113.50)
# where the ten arenas stand (src/ui/venues.ts reads them from calgary.json); small streets are kept within NEAR metres
# of one. Road Kill stands between its two junctions, not on one; the Station
# at the north end of the rail yard, so its tracks show
VENUES = {
    "stadium": (51.0704, -114.1214), "melee": (51.1210, -114.0120), "tundra": (51.0620, -115.4050),
    "atomic": (51.0300, -113.9000), "downtown": (51.0475, -114.0655), "plaza": (51.0237, -114.1085),
    "roadkill": (50.9875, -114.0439), "dungeon": (50.9955, -113.9780), "hirise": (51.0400, -114.1370),
    "station": (51.0305, -114.0262),
}
YARD = (51.005, -114.05, 51.045, -113.99)
NEAR = 7500
# the map's origin: downtown; positions are metres east and north of it
LAT0, LON0 = 51.0475, -114.0700
KX = 111320 * math.cos(math.radians(LAT0))
KY = 111195
UNIT = 2  # metres a step in the file

UA = {"User-Agent": "full-send-future-venue-map/1.0 (one-off bake)"}
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def overpass(name, body, box):
    f = RAW / f"{name}.json"
    if not f.exists():
        q = f"[out:json][timeout:240][maxsize:1000000000][bbox:{','.join(map(str, box))}];({body};);out geom;"
        for k in range(6):
            try:
                req = urllib.request.Request(SERVERS[k % 2], urllib.parse.urlencode({"data": q}).encode(), UA)
                raw = urllib.request.urlopen(req, timeout=300).read()
                d = json.loads(raw)
                if d.get("remark"):
                    raise RuntimeError(d["remark"])
                f.write_bytes(raw)
                break
            except Exception as e:
                print(f"{name}: {e}, again", flush=True)
                time.sleep(8 * (k + 1))
        else:
            sys.exit(f"{name}: Overpass gave nothing")
    d = json.loads(f.read_text())
    print(f"{name}: {len(d['elements'])} elements, {f.stat().st_size >> 20} MB, data of {d['osm3s']['timestamp_osm_base']}", flush=True)
    return d


def quarters(box):
    s, w, n, e = box
    a, b = (s + n) / 2, (w + e) / 2
    return [(s, w, a, b), (s, b, a, e), (a, w, n, b), (a, b, n, e)]


def rings(el, inner=False):
    """The outer (or inner) rings of a way or a multipolygon (its member ways joined end to end)."""
    if el["type"] == "way" and inner:
        return []
    if el["type"] == "way":
        return [[(p["lon"], p["lat"]) for p in el["geometry"]]] if "geometry" in el else []
    parts = [[(p["lon"], p["lat"]) for p in m["geometry"] if p] for m in el.get("members", []) if (m.get("role") == "inner") == inner and m.get("geometry")]
    out = []
    while parts:
        r = parts.pop()
        grew = True
        while r[0] != r[-1] and grew:
            grew = False
            for i, p in enumerate(parts):
                if p[0] == r[-1]:
                    r = r + p[1:]
                elif p[-1] == r[-1]:
                    r = r + p[::-1][1:]
                elif p[-1] == r[0]:
                    r = p + r[1:]
                elif p[0] == r[0]:
                    r = p[::-1] + r[1:]
                else:
                    continue
                parts.pop(i)
                grew = True
                break
        out.append(r)
    return out


def metres(line):
    return [((x - LON0) * KX, (y - LAT0) * KY) for x, y in line]


def thin(p, eps):
    """Douglas-Peucker."""
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = p[a], p[b]
        l = math.hypot(bx - ax, by - ay)
        far, at = 0, 0
        for i in range(a + 1, b):
            x, y = p[i]
            d = abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / l if l > 1 else math.hypot(x - ax, y - ay)
            if d > far:
                far, at = d, i
        if far > eps:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [p[i] for i in sorted(keep)]


def length(p):
    return sum(math.dist(a, b) for a, b in zip(p, p[1:]))


def downtown(x, y):
    """The middle's street grid: south bank of the Bow to the edge of the old town."""
    return -2500 < x < 2300 and -1650 < y < 900 and (x / 2500) ** 2 + ((y + 350) / 1350) ** 2 < 1


def area(p):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def join(lines):
    """Ways that run on into each other at a node only they share, as one line (fewer starts to store)."""
    ends = {}
    for i, l in enumerate(lines):
        for e in (l[0], l[-1]):
            ends.setdefault(e, []).append(i)
    lines = dict(enumerate(lines))
    for e, ids in ends.items():
        if len(ids) != 2 or ids[0] == ids[1]:
            continue
        a, b = ids
        la, lb = lines[a], lines[b]
        if la[0] == la[-1] or lb[0] == lb[-1]:
            continue
        if la[-1] != e:
            la = la[::-1]
        if lb[0] != e:
            lb = lb[::-1]
        lines[a] = la + lb[1:]
        del lines[b]
        far = lines[a][-1]
        ends[far] = [a if i == b else i for i in ends[far]]
    return list(lines.values())


RIVERS = ("Bow River", "Elbow River", "Kananaskis River", "Ghost River", "Spray River")
LAYERS = [
    "motorway", "trunk", "primary", "secondary", "tertiary", "grid", "street", "ramp", "yard", "rail", "river", "water", "island",
    "runway", "taxiway", "contour", "contour5",
]
SMALL = 'way[highway~"^(tertiary|tertiary_link|residential|unclassified|living_street)$"]'


def layers():
    L = {k: [] for k in LAYERS}
    when = []
    spots = [((lon - LON0) * KX, (lat - LAT0) * KY) for lat, lon in VENUES.values()]
    near = lambda p, r=NEAR: any(math.dist(p, q) < r for q in spots)
    # (what no close view shows is drawn coarser)
    eps = lambda l, fine: fine if near(metres(l[:1])[0], 11e3) else 40

    def ways(d):
        when.append(d["osm3s"]["timestamp_osm_base"])
        return {e["id"]: (e["tags"], [(p["lon"], p["lat"]) for p in e["geometry"]]) for e in d["elements"] if e["type"] == "way"}

    main = ways(overpass("roads", 'way[highway~"^(motorway|trunk|primary|secondary)(_link)?$"]', REGION))
    for k in ("motorway", "trunk", "primary", "secondary"):
        got = join([l for t, l in main.values() if t["highway"] == k])
        L[k] = [l for l in (thin(metres(l), eps(l, 4)) for l in got) if length(l) > 40]
    L["ramp"] = [thin(metres(l), 4) for l in join([l for t, l in main.values() if t["highway"] in ("motorway_link", "trunk_link")]) if near(metres(l[:1])[0], 9e3)]
    small = {}
    for i, q in enumerate(quarters(CITY)):
        small.update(ways(overpass(f"streets{i}", SMALL, q)))
    small.update(ways(overpass("valley", SMALL, VALLEY)))
    mid = lambda l: metres([l[len(l) // 2]])[0]
    tert = [l for t, l in small.values() if t["highway"].startswith("tertiary")]
    rest = [l for t, l in small.values() if not t["highway"].startswith("tertiary")]
    # (the way up into the mountains is a road to look at there, whatever its class)
    up = [l for l in rest if mid(l)[0] < -70e3 and length(metres(l)) > 1200]
    L["tertiary"] = [thin(metres(l), 4) for l in join(tert + up) if near(mid(l), 11e3)]
    rest = [l for l in rest if l not in up]
    grid = [l for l in rest if downtown(*mid(l))]
    L["grid"] = [thin(metres(l), 3) for l in join(grid)]
    L["street"] = [l for l in (thin(metres(l), 5) for l in join([l for l in rest if not downtown(*mid(l)) and near(mid(l))])) if length(l) > 45]

    line = lambda d: [e for e in d["elements"] if e["type"] == "way"]
    L["rail"] = [thin(metres(l), eps(l, 5)) for l in join([rings(e)[0] for e in line(overpass("rail", "way[railway=rail][!service]", REGION))])]
    # the tracks of the yard the Station stands in (no other yard shows close up)
    d = overpass("yard", "way[railway=rail][service=yard]", YARD)
    L["yard"] = [l for l in (thin(metres(l), 4) for l in join([rings(e)[0] for e in line(d)])) if length(l) > 250]
    river = [e for e in line(overpass("river", "way[waterway=river]", REGION)) if e["tags"].get("name") in RIVERS]
    L["river"] = [thin(metres(l), eps(l, 8)) for l in join([rings(e)[0] for e in river])]
    d = overpass("water", "way[natural=water];relation[natural=water]", REGION)
    for e in d["elements"]:
        for key, inner, least in (("water", False, 2e4), ("island", True, 8e3)):
            for r in rings(e, inner):
                m = metres(r)
                if len(m) > 3 and near(m[0], 13e3) and area(m) > least:
                    L[key].append(thin(m, 5))
    air = line(overpass("air", 'way[aeroway~"^(runway|taxiway)$"]', CITY))
    for k in ("runway", "taxiway"):
        L[k] = [thin(metres(l), 3) for l in join([rings(e)[0] for e in air if e["tags"]["aeroway"] == k])]
    L["contour"], L["contour5"] = contours()
    return L, max(when)


def contours():
    """Lines of equal height over VALLEY, every 100 m, and every 500 m apart from them."""
    z = 12
    n = 2**z
    tx = lambda lon: (lon + 180) / 360 * n
    ty = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    s, w, no, e = VALLEY
    x0, x1, y0, y1 = int(tx(w)), int(tx(e)), int(ty(no)), int(ty(s))
    big = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            f = RAW / f"t{z}-{x}-{y}.png"
            if not f.exists():
                req = urllib.request.Request(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", headers=UA)
                f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
            t = np.asarray(Image.open(BytesIO(f.read_bytes())).convert("RGB")).astype(float)
            big[(y - y0) * 256 : (y - y0 + 1) * 256, (x - x0) * 256 : (x - x0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    # (a pixel is 24 m: averaged to 72 m and blurred, so the lines are drawn, not traced)
    Q = 3
    H = big[: big.shape[0] // Q * Q, : big.shape[1] // Q * Q].reshape(big.shape[0] // Q, Q, -1, Q).mean((1, 3))
    for _ in range(2):
        P = np.pad(H, 1, mode="edge")
        H = (P[:-2, 1:-1] + P[2:, 1:-1] + P[1:-1, :-2] + P[1:-1, 2:] + 4 * P[1:-1, 1:-1]) / 8
    H = H + 0.013

    def place(p):
        X, Y = x0 + (p[0] + 0.5) * Q / 256, y0 + (p[1] + 0.5) * Q / 256
        return (X / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / n)))))

    out = [], []
    for level in range(1300, 3400, 100):
        # marching squares; each crossing is named by its grid edge, so pieces meet exactly
        links = {}
        ups = H > level
        J, I = np.nonzero((ups[:-1, :-1] != ups[1:, 1:]) | (ups[:-1, 1:] != ups[1:, :-1]) | (ups[:-1, :-1] != ups[:-1, 1:]))
        for j, i in zip(J.tolist(), I.tolist()):
            cut = [k for k, a, b in ((("h", i, j), ups[j, i], ups[j, i + 1]), (("v", i + 1, j), ups[j, i + 1], ups[j + 1, i + 1]), (("h", i, j + 1), ups[j + 1, i], ups[j + 1, i + 1]), (("v", i, j), ups[j, i], ups[j + 1, i])) if a != b]
            for a, b in zip(cut[::2], cut[1::2]):
                links.setdefault(a, []).append(b)
                links.setdefault(b, []).append(a)

        def at(k):
            d, i, j = k
            a, b = H[j, i], H[j, i + 1] if d == "h" else H[j + 1, i]
            t = (level - a) / (b - a)
            return (i + t, j) if d == "h" else (i, j + t)

        ends = [k for k, v in links.items() if len(v) == 1] + list(links)
        for k in ends:
            line = [k]
            while links.get(line[-1]):
                nx = links[line[-1]].pop()
                links[nx].remove(line[-1])
                line.append(nx)
            if len(line) > 14:
                out[level % 500 == 0].append(thin(metres([place(at(q)) for q in line]), 14))
    return out


def pack(L):
    """Per layer: u32 lines, u32 bytes, then the bytes: each line's point count and its points as steps of UNIT metres
    from the last one (the first from the last line's start), all zigzag varints."""
    out = b""
    for k in LAYERS:
        b = bytearray()
        n = sx = sy = 0

        def put(v):
            v = v << 1 if v >= 0 else (-v << 1) - 1
            while v > 127:
                b.append(v & 127 | 128)
                v >>= 7
            b.append(v)

        for l in sorted(L[k], key=lambda l: (int(l[0][0] // 1500), l[0][1])):
            q = [(round(x / UNIT), round(y / UNIT)) for x, y in l]
            q = [p for i, p in enumerate(q) if i == 0 or p != q[i - 1]]
            if len(q) < 2:
                continue
            put(len(q))
            x, y = sx, sy
            sx, sy = q[0]
            for px, py in q:
                put(px - x)
                put(py - y)
                x, y = px, py
            n += 1
        print(f"  {k}: {n} lines, {len(b) >> 10} KB")
        out += struct.pack("<II", n, len(b)) + bytes(b)
    return out


L, when = layers()
data = pack(L)
(OUT / "calgary.bin").write_bytes(data)
meta = {
    "about": "Generated by tools/venuemap/mapdata.py: don't edit", "what": "Calgary and a valley in the Rockies: roads by class, rail, water, runways, contour lines",
    "origin": [LAT0, LON0], "metresPerDegree": [KY, KX], "unit": UNIT, "venues": VENUES, "layers": LAYERS, 
    "osm": {"credit": "© OpenStreetMap contributors", "licence": "ODbL 1.0", "url": "https://www.openstreetmap.org/copyright", "via": "Overpass API", "dataOf": when},
    "elevation": {"source": "Terrain Tiles (Mapzen / AWS Open Data), terrarium zoom 12", "credit": "Contains information licensed under the Open Government Licence – Canada; SRTM and GMTED2010 courtesy of the U.S. Geological Survey"},
    "baked": time.strftime("%Y-%m-%d"),
}
(OUT / "calgary.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
print(f"calgary.bin {len(data) >> 10} KB")
