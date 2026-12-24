"""Melee's baked lights (docs/handoff/mood-melee.md): writes the "melee" block of data/lights.json, leaving every other
arena's lines untouched. The hangar on the night shift: cool white-teal pools under the 25 high-bays (spots, with a weak
soft top light from the lenses), warm work light under the mezzanines and at the office doors, the pool as a cyan
underlight, the moon through the skylights and the north clerestory and the apron's floodlight through the east doors
(the hangar's shell is a set of `blockers`: tools/blender/bake_light.py), show spots on the jet, small beacons.
The fixtures that carry these lamps: src/view/env/hangar.ts (high-bays), meleeDress.ts (everything else), meleeAir.ts
(the light in the air). Usage: python3 tools/meleelights.py, then pnpm bake melee [--draft]."""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data/lights.json")

HIGHBAY = "#e6f2ff"
WARM = "#ff8c30"
DOOR = "#ffa050"
MOON = "#9cb8ff"
APRON = "#c8dcff"

lamps, spots, blockers, rects = [], [], [], []

# high-bay fixtures (hangar.ts FIXTURES: 2 x 18 m strips along z at y 24): three downward spots each = a pool
# (the night shift: every other one is off, a chequer: LIT in hangar.ts)
for i, x in enumerate(range(-80, 81, 40)):
    for j, z in enumerate(range(-50, 51, 25)):
        if (i + j) % 2 == 0 and not (x == 0 and abs(z) == 50):
            continue
        for dz in (-6, 0, 6):
            spots.append({"p": [x, 23.8, z + dz], "at": [x, 0, z + dz], "color": HIGHBAY, "power": 62000, "angle": 54, "r": 1.0})
        rects.append({"p": [x, 23.9, z], "size": [2, 18], "color": HIGHBAY, "power": 5000})

# blue inspection tubes under the gantry
for z in (-45, 45):
    lamps.append({"p": [0, 4.5, z], "color": "#3a8cff", "power": 20000, "r": 1.2})
# warm battens under the mezzanines
for z in (-60, 60):
    for x in range(-85, 86, 17):
        lamps.append({"p": [x, 4.4, z], "color": WARM, "power": 14000, "r": 0.4})
# hooded lamps on the end walls' ribs
for j in range(8):
    lamps.append({"p": [98.9, 8.9, -58 + 16 * j], "color": "#b8ecff", "power": 2600, "r": 0.35})
    lamps.append({"p": [-98.9, 8.9, 58 - 16 * j], "color": "#b8ecff", "power": 2600, "r": 0.35})
# bulkhead lamps over the office doors, the lit office windows' spill onto the mezzanine decks
for s in (-1, 1):
    for x in (-76, -52, -28, 28, 52, 76):
        lamps.append({"p": [x - 1.6, 8.55, s * 69.4], "color": DOOR, "power": 6500, "r": 0.2})
        lamps.append({"p": [x + 1.3, 7.7, s * 69.3], "color": WARM, "power": 2600, "r": 0.6})
# the pool: cyan underlight on the gantry ends, the crane, the columns and whoever drives by
for x in (-18, -6, 6, 18):
    lamps.append({"p": [x, -1.0, 0], "color": "#28d8ff", "power": 9000, "r": 2.5})
# the jet as a showpiece (nose east at -58, -5): two warm-white show spots from the trusses, a cool kicker from behind
spots.append({"p": [-40, 27, 14], "at": [-56, 2, -5], "color": "#fff0dc", "power": 260000, "angle": 44, "r": 0.6})
spots.append({"p": [-60, 27, -28], "at": [-58, 2, -5], "color": "#fff0dc", "power": 200000, "angle": 44, "r": 0.6})
spots.append({"p": [-88, 14, -5], "at": [-62, 3, -5], "color": "#8fd0ff", "power": 60000, "angle": 50, "r": 0.5})
# site floods on short masts at three corners of the container stack (meleeDress.ts WORK_LIGHTS): the boxes' sides
# stood in their own shadow under the high-bays
for x, z in ((64.7, 10.9), (51.3, 10.9), (64.7, 2.1), (51.3, 2.1)):
    lamps.append({"p": [x, 6.5, z], "color": "#ffe2bc", "power": 5200, "r": 0.25})
# accents: amber beacons on the fuel tanks and the crane cab, red obstruction lamps on the four columns
for x, z in ((-90, -8), (90, 8)):
    lamps.append({"p": [x, 7.2, z], "color": "#ff9a20", "power": 1400, "r": 0.3})
# (a beacon 2 m over the cab deck: at 1500 W it burnt the repair pad out to white)
lamps.append({"p": [7.4, 17.6, 0], "color": "#ff9a20", "power": 420, "r": 0.3})
for x in (-40, 40):
    for z in (-26, 26):
        lamps.append({"p": [x, 12.9, z], "color": "#ff2a1c", "power": 900, "r": 0.3})
# the apron's floodlight through the open east doors (z -13..13 over the 12 m wall): a long cool wedge down the hall
# (from far out on the apron, so the wedge fans to +-18 m at the pool, not +-26: the moon's band from the north
# skylight lies at z -39..-32, the clerestory's patches at z 30..41, and the three stay apart on the floor)
spots.append({"p": [400, 80, 0], "at": [-40, 0, 0], "color": APRON, "power": 9.8e7, "angle": 16, "r": 2.0})

# the hangar's shell (hangar.ts HG): roof with two skylight strips cut at the truss lines, long walls with the north
# clerestory open, end walls with the door
X, Z, TOP, ROOF = 104, 74, 12, 42.4
SKY = [(-37.0, -29.6), (29.6, 37.0)]
def box(x0, x1, y0, y1, z0, z1):
    blockers.append({"p": [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], "s": [x1 - x0, y1 - y0, z1 - z0]})
zs = [-Z - 6, SKY[0][0], SKY[0][1], SKY[1][0], SKY[1][1], Z + 6]
for a, b in ((0, 1), (2, 3), (4, 5)):
    box(-X - 6, X + 6, ROOF, ROOF + 1, zs[a], zs[b])
for z0, z1 in SKY:
    for x in range(-100, 101, 20):
        box(x - 1.5, x + 1.5, ROOF, ROOF + 1, z0, z1)
box(-X - 6, X + 6, TOP, ROOF, -Z - 1, -Z)  # south wall
box(-X - 6, X + 6, TOP, 20.5, Z, Z + 1)  # north wall under the clerestory
box(-X - 6, X + 6, 27.5, ROOF, Z, Z + 1)
for x in range(-100, 101, 20):
    box(x - 1.2, x + 1.2, 20.5, 27.5, Z, Z + 1)  # columns across the glazing
box(-X - 1, -X, TOP, ROOF, -Z - 6, Z + 6)  # west wall
box(X, X + 1, TOP, ROOF, -Z - 6, -13)  # east wall round the door
box(X, X + 1, TOP, ROOF, 13, Z + 6)
box(X, X + 1, 33.6, ROOF, -13, 13)
box(X, X + 1, 0, TOP, -15, 15)  # the sill behind the arena wall (the strip of floor there was floodlit white)

block = {
    "sky": ["#445a7c", 0.22],
    "moon": {"dir": [-0.5, 0.55, 0.88], "color": MOON, "strength": 26, "angle": 3},
    "emit": 1,
    "emitMats": {"5": ["#28d0ff", 2.2]},
    "foot": {"color": "#2affd8", "strength": 5, "h": 0.32, "mats": [1, 7]},
    "rects": rects,
    "lamps": lamps,
    "spots": spots,
    "blockers": blockers,
    "exposure": 1,
}

src = open(PATH).read().split("\n")
a = next(i for i, l in enumerate(src) if l == '  "melee": {')
b = next(i for i in range(a + 1, len(src)) if re.match(r'^  "\w+": \{$', src[i]))
body = json.dumps(block, indent=2).split("\n")
new = ['  "melee": ' + body[0]] + ["  " + l for l in body[1:-1]] + ["  },"]
open(PATH, "w").write("\n".join(src[:a] + new + src[b:]))
print(f"melee: {len(lamps)} lamps, {len(spots)} spots, {len(blockers)} blockers")
