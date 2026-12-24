#!/usr/bin/env python3
"""Top-down pickup plans from tools/pickupmap.ts (runs/pickups/<tag>/<arena>.json) and the zones in
tools/pickupzones.json: per arena and level the drivable floor (grey by height, red where the nearest item is far by
road), every weapon pickup (coloured disc + letter), power-up spot (white diamond), spawn (green arrow) and the points
of interest outlined with their item count (red over 1, amber 0).

  python3 tools/pickupsheet.py plan <tag> [arena ...]     runs/pickups/<tag>/<arena>.png (a 20 m grid to read spots off)
  python3 tools/pickupsheet.py sheet [out.jpg]            before | after per arena -> runs/pickups/sheet.jpg
  python3 tools/pickupsheet.py table <tag>                per-POI counts and the pairs under the arena's minimum
"""
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZONES = json.load(open(os.path.join(ROOT, "tools/pickupzones.json")))
ORDER = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"]
COL = {
    "missile": (255, 70, 70), "rocket": (255, 150, 40), "sonic": (70, 170, 255), "plasma": (200, 90, 255),
    "gatling": (255, 230, 60), "grenade": (90, 220, 90), "mine": (255, 120, 200), "ram": (150, 240, 240),
}
LET = {"missile": "M", "rocket": "R", "sonic": "S", "plasma": "P", "gatling": "G", "grenade": "g", "mine": "m", "ram": "B"}


def font(sz):
    for f in ("/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, sz)
    return ImageFont.load_default()


def load(tag, arena):
    D = json.load(open(os.path.join(ROOT, f"runs/pickups/{tag}/{arena}.json")))
    # floor with no way to any item (a roof you can only fall onto, outside the fence) is not part of the plan
    D["nodes"] = [n for n in D["nodes"] if n[3] < 900]
    drop = ZONES[arena].get("drop")  # roofs of the wall strip: [above y, beyond |x|, beyond |z|]
    if drop:
        D["nodes"] = [n for n in D["nodes"] if not (n[1] > drop[0] and (abs(n[0]) > drop[1] or abs(n[2]) > drop[2]))]
    if ZONES[arena].get("layers"):
        # levels by stacking order (terraced ground: the lowest floor in a column is level 0, a floor over it level 1):
        # each node's height is replaced by its rank, the levels' bands select ranks
        cols = {}
        for n in D["nodes"]:
            cols.setdefault((n[0], n[2]), []).append(n[1])
        for c in cols.values():
            c.sort()
        c3 = D["cell"]
        rank = lambda x, y, z: min(range(len(cols[(x, z)])), key=lambda i: abs(cols[(x, z)][i] - y)) if (x, z) in cols else 0
        ox, oz = D['nodes'][0][0] % c3, D['nodes'][0][2] % c3
        snap = lambda v, o: round((v - o) / c3) * c3 + o
        for n in D["nodes"]:
            n.append(n[1])
            n[1] = rank(n[0], n[1], n[2])
        for it in D["items"]:
            it["level"] = len(Z_levels(arena)) - 1 if it["air"] else rank(snap(it["p"][0], ox), it["p"][1] - 1.2, snap(it["p"][2], oz))
        for sp in D["spawns"]:
            sp["level"] = rank(snap(sp["p"][0], ox), sp["p"][1] - 1.2, snap(sp["p"][2], oz))
    return D


def Z_levels(arena):
    return ZONES[arena]["levels"]


def level_of(Z, y):
    """Index of the level whose band holds floor height y (the nearest band otherwise)."""
    best, bd = 0, 1e9
    for i, L in enumerate(Z["levels"]):
        lo, hi = L["y"]
        d = 0 if lo <= y < hi else min(abs(y - lo), abs(y - hi))
        if d < bd:
            best, bd = i, d
    return best


def inside(poi, x, z):
    if "rect" in poi:
        x0, z0, x1, z1 = poi["rect"]
        return min(x0, x1) <= x <= max(x0, x1) and min(z0, z1) <= z <= max(z0, z1)
    if "circle" in poi:
        cx, cz, r = poi["circle"]
        return math.hypot(x - cx, z - cz) <= r
    if "ring" in poi:  # r0, r1, a0, a1 (degrees from +z toward +x)
        r0, r1, a0, a1 = poi["ring"]
        r = math.hypot(x, z)
        a = math.degrees(math.atan2(x, z)) % 360
        return r0 <= r <= r1 and ((a - a0) % 360) <= ((a1 - a0) % 360 or 360)
    return False


def assign(D, Z):
    """Each item's level and POI name (None: in no zone)."""
    out = []
    for it in D["items"]:
        x, y, z = it["p"]
        lv = it.get("level", level_of(Z, y - 1.2))
        name = None
        for poi in Z["pois"]:
            if lv in poi.get("levels", [poi.get("level", 0)]) and inside(poi, x, z):
                name = poi["name"]
                break
        out.append((lv, name))
    return out


def draw_arena(D, Z, S=3.0, grid=False, title=None):
    """One image: the arena's levels side by side."""
    half = Z.get("half", D["size"] / 2)
    hx, hz = (half if isinstance(half, (int, float)) else half[0]), (half if isinstance(half, (int, float)) else half[1])
    W, H = int(2 * hx * S), int(2 * hz * S)
    pad, top = 6, 34
    levels = Z["levels"]
    img = Image.new("RGB", ((W + pad) * len(levels) + pad, H + top + pad), (14, 16, 20))
    dr = ImageDraw.Draw(img, "RGBA")
    f12, f14, f18 = font(12), font(14), font(18)
    far = Z["far"]
    who = assign(D, Z)
    ys = [n[-1] if Z.get("layers") else n[1] for n in D["nodes"]]
    for li, L in enumerate(levels):
        ox, oy = pad + li * (W + pad), top
        px = lambda x, z: (ox + (x + hx) * S, oy + (hz - z) * S)
        dr.rectangle([ox, oy, ox + W, oy + H], fill=(22, 25, 31))
        lo, hi = L["y"]
        c = D["cell"] * S / 2
        # the level below, dimmed, as context
        if li > 0:
            plo, phi = levels[li - 1]["y"]
            for x, y, z, d, fl, *_ in D["nodes"]:
                if plo <= y < phi:
                    X, Y = px(x, z)
                    dr.rectangle([X - c, Y - c, X + c, Y + c], fill=(32, 36, 43))
        for x, y, z, d, fl, *real in D["nodes"]:
            if not (lo <= y < hi):
                continue
            X, Y = px(x, z)
            t = (real[0] - min(ys)) / (max(ys) - min(ys)) if real else (y - lo) / max(1e-6, min(hi, max(ys)) - lo)
            g = int(64 + 50 * max(0, min(1, t)))
            col = (g, g, g + 8)
            if d > far:
                k = min(1, (d - far) / far)
                col = (int(g + (215 - g) * (0.45 + 0.55 * k)), int(g * (1 - 0.5 * k)), int(g * (1 - 0.5 * k)))
            dr.rectangle([X - c, Y - c, X + c, Y + c], fill=col)
        if grid:
            for v in range(-int(hx) // 20 * 20, int(hx) + 1, 20):
                X, _ = px(v, 0)
                dr.line([X, oy, X, oy + H], fill=(255, 255, 255, 40))
                dr.text((X + 2, oy + 2), str(v), font=f12, fill=(255, 255, 255, 150))
            for v in range(-int(hz) // 20 * 20, int(hz) + 1, 20):
                _, Y = px(0, v)
                dr.line([ox, Y, ox + W, Y], fill=(255, 255, 255, 40))
                dr.text((ox + 2, Y + 2), str(v), font=f12, fill=(255, 255, 255, 150))
        # zones
        for poi in Z["pois"]:
            if li not in poi.get("levels", [poi.get("level", 0)]):
                continue
            n = sum(1 for w in who if w[1] == poi["name"] and w[0] in poi.get("levels", [poi.get("level", 0)]))
            oc = (255, 60, 60) if n > 1 else (255, 190, 60) if n == 0 else (110, 200, 255)
            if "rect" in poi:
                x0, z0, x1, z1 = poi["rect"]
                a, b = px(min(x0, x1), max(z0, z1)), px(max(x0, x1), min(z0, z1))
                dr.rectangle([a[0], a[1], b[0], b[1]], outline=oc + (255,), width=2)
                lx, ly = a[0] + 3, a[1] + 2
            elif "circle" in poi:
                cx, cz, r = poi["circle"]
                a = px(cx, cz)
                dr.ellipse([a[0] - r * S, a[1] - r * S, a[0] + r * S, a[1] + r * S], outline=oc + (255,), width=2)
                lx, ly = a[0] - r * S * 0.6, a[1] - r * S + 2
            else:
                r0, r1, a0, a1 = poi["ring"]
                span = (a1 - a0) % 360 or 360
                pts = [px(math.sin(math.radians(a0 + span * i / 24)) * r1, math.cos(math.radians(a0 + span * i / 24)) * r1) for i in range(25)]
                pts += [px(math.sin(math.radians(a0 + span * i / 24)) * r0, math.cos(math.radians(a0 + span * i / 24)) * r0) for i in range(24, -1, -1)]
                dr.line(pts + [pts[0]], fill=oc + (255,), width=2)
                am = math.radians(a0 + span / 2)
                lx, ly = px(math.sin(am) * (r0 + r1) / 2, math.cos(am) * (r0 + r1) / 2)
                lx -= 20
                ly -= 16
            dr.text((lx, ly), f"{poi['name']} {n}", font=f12, fill=oc + (255,), stroke_width=2, stroke_fill=(0, 0, 0))
        # spawns
        for s in D["spawns"]:
            if s.get("level", level_of(Z, s["p"][1] - 1.2)) != li:
                continue
            X, Y = px(s["p"][0], s["p"][2])
            a = math.radians(s["yaw"])
            fx, fz = math.sin(a), math.cos(a)
            tip = (X + fx * 9, Y - fz * 9)
            l = (X - fx * 5 - fz * 5, Y + fz * 5 - fx * 5)
            r = (X - fx * 5 + fz * 5, Y + fz * 5 + fx * 5)
            dr.polygon([tip, l, r], fill=(40, 255, 120), outline=(0, 0, 0))
        # items
        for it, (lv, name) in zip(D["items"], who):
            if lv != li:
                continue
            X, Y = px(it["p"][0], it["p"][2])
            k = it["kind"]
            wing = it["air"]
            if k.startswith("power"):
                r = 8
                dr.polygon([(X, Y - r), (X + r, Y), (X, Y + r), (X - r, Y)], fill=(255, 255, 255), outline=(0, 0, 0))
                dr.text((X - 3.5, Y - 7), k[5:], font=f12, fill=(0, 0, 0))
            else:
                r = 9
                dr.ellipse([X - r, Y - r, X + r, Y + r], fill=COL[k], outline=(0, 0, 0), width=2)
                t = LET[k]
                w = dr.textlength(t, font=f14)
                dr.text((X - w / 2, Y - 8), t, font=f14, fill=(0, 0, 0))
            if wing:
                dr.ellipse([X - 13, Y - 13, X + 13, Y + 13], outline=(255, 255, 255), width=1)
        dr.text((ox + 4, oy + H - 18), L["name"], font=f14, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    if title:
        dr.text((pad, 6), title, font=f18, fill=(255, 255, 255))
    return img


def stats(D, Z):
    who = assign(D, Z)
    counts = {}
    key = {}
    for p in Z["pois"]:
        for l in p.get("levels", [p.get("level", 0)]):
            key[(l, p["name"])] = p["name"] if "levels" in p or len(Z["levels"]) == 1 else f"{p['name']} [{Z['levels'][l]['name']}]"
    for (lv, name), it in zip(who, D["items"]):
        counts.setdefault(key.get((lv, name)) or f"(open: {it['kind']})", []).append(it["kind"])
    crowded = {k: v for k, v in counts.items() if len(v) > 1 and not k.startswith("(open")}
    empty = sorted(set(key.values()) - set(counts))
    close = []
    n = len(D["items"])
    for i in range(n):
        for j in range(i + 1, n):
            if D["pair"][i][j] < Z["min"]:
                close.append((D["items"][i]["kind"], D["items"][j]["kind"], D["pair"][i][j]))
    ds = sorted(nd[3] for nd in D["nodes"])
    farshare = sum(1 for d in ds if d > Z["far"]) / len(ds)
    sw = [s["weapon"] for s in D["spawns"]]
    si = [s["nearestD"] for s in D["spawns"]]
    return dict(crowded=crowded, empty=empty, close=close, p50=ds[len(ds) // 2], p90=ds[int(len(ds) * 0.9)], max=ds[-1],
                far=farshare, spawnW=(min(sw), max(sw)), spawnI=min(si), counts=counts)


def line(D, Z):
    s = stats(D, Z)
    return (f"POIs over 1: {len(s['crowded'])}   pairs under {Z['min']} m: {len(s['close'])}   floor over {Z['far']} m from an item: "
            f"{s['far'] * 100:.0f}%   nearest item p50 / p90 / max {s['p50']:.0f} / {s['p90']:.0f} / {s['max']:.0f} m   "
            f"spawn to weapon {s['spawnW'][0]:.0f}-{s['spawnW'][1]:.0f} m (nearest item {s['spawnI']:.0f})")


def main():
    cmd = sys.argv[1]
    if cmd == "plan":
        tag = sys.argv[2]
        for a in sys.argv[3:] or ORDER:
            D, Z = load(tag, a), ZONES[a]
            img = draw_arena(D, Z, S=Z.get("scale", 4.0), grid=True, title=f"{a} [{tag}]  {line(D, Z)}")
            img.save(os.path.join(ROOT, f"runs/pickups/{tag}/{a}.png"))
    elif cmd == "table":
        tag = sys.argv[2]
        for a in sys.argv[3:] or ORDER:
            D, Z = load(tag, a), ZONES[a]
            s = stats(D, Z)
            print(f"\n{a}: {line(D, Z)}")
            for k, v in s["counts"].items():
                print(f"   {k:28s} {len(v)}  {', '.join(v)}")
            print("   empty POIs:", ", ".join(s["empty"]) or "-")
            for c in sorted(s["close"], key=lambda c: c[2]):
                print(f"   close: {c[0]} - {c[1]} {c[2]:.0f} m")
            for it in D["items"]:
                if it["air"]:
                    print(f"   air: {it['kind']} {it['p']}")
                elif it["wall"] or abs(it["p"][1] - 1.2 - it["floor"]) > 0.35:
                    print(f"   CHECK {it['kind']} {it['p']}: floor {it['floor']} wall {it['wall']}")
            for i, sp in enumerate(D["spawns"]):
                print(f"   spawn {i}: weapon {sp['weapon']:.0f} m, nearest {sp['nearest']} {sp['nearestD']:.0f} m")
    elif cmd == "sheet":
        out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "runs/pickups/sheet.jpg")
        rows = []
        f16, f22 = font(16), font(22)
        for a in ORDER:
            Z = ZONES[a]
            pair = []
            for tag in ("before", "after"):
                D = load(tag, a)
                pair.append((draw_arena(D, Z, S=Z.get("sheet", 2.2)), f"{tag.upper()}: {line(D, Z)}"))
            w = max(sum(p[0].width for p in pair) + 30, 150 + int(max(font(16).getlength(p[1]) for p in pair)) + 10)
            h = max(p[0].height for p in pair) + 48
            row = Image.new("RGB", (w, h), (14, 16, 20))
            d = ImageDraw.Draw(row)
            d.text((8, 4), a.upper(), font=f22, fill=(255, 255, 255))
            x = 0
            for i, (im, txt) in enumerate(pair):
                row.paste(im, (x, 48))
                d.text((150, 26 if i else 6), txt, font=f16, fill=(255, 210, 120) if i == 0 else (140, 255, 170))
                x += im.width + 30
            rows.append(row)
        # two columns of rows, balanced by height
        cols = [[], []]
        hs = [0, 0]
        for r in rows:
            k = 0 if hs[0] <= hs[1] else 1
            cols[k].append(r)
            hs[k] += r.height + 16
        cw = [max(r.width for r in c) for c in cols]
        legend = 60
        sheet = Image.new("RGB", (cw[0] + cw[1] + 60, max(hs) + legend + 10), (14, 16, 20))
        d = ImageDraw.Draw(sheet)
        x = 12
        d.text((x, 8), "PICKUP PLACEMENT  before | after   north (+z) up, east (+x) right", font=f22, fill=(255, 255, 255))
        x, y = 12, 36
        for k in COL:
            d.ellipse([x, y, x + 18, y + 18], fill=COL[k], outline=(0, 0, 0))
            d.text((x + 5, y + 1), LET[k], font=f16, fill=(0, 0, 0))
            d.text((x + 24, y), k, font=f16, fill=(230, 230, 230))
            x += 40 + d.textlength(k, font=f16)
        for t, c in (("◆ power-up spot (ring = wing only)", (255, 255, 255)), ("▲ spawn", (40, 255, 120)),
                     ("POI outline: blue 1 item, amber 0, red 2+", (110, 200, 255)), ("red floor: far from every item by road", (230, 90, 90))):
            d.text((x, y), t, font=f16, fill=c)
            x += 24 + d.textlength(t, font=f16)
        x = 20
        for c, w in zip(cols, cw):
            y = legend
            for r in c:
                sheet.paste(r, (x, y))
                y += r.height + 16
            x += w + 20
        sheet.save(out, quality=88)
        print(out, sheet.size)


main()
