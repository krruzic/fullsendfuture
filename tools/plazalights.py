#!/usr/bin/env python3
"""Plaza's baked lights (blue hour): rewrites the `plaza` block of data/lights.json from the plan below, leaving
every other arena's block byte-identical. Fixtures for these are drawn by src/view/plazaDress.ts (deck strips, wall
washers, uplights, fountain lights) and src/view/env/plaza.ts (the coping floodlights); keep the three in step.
Usage: python3 tools/plazalights.py && pnpm bake plaza --draft
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data/lights.json")

WARM = "#ffc27a"  # the architecture's light: tower, canopy, deck strips, planters (2700 K)
AMBER = "#ffb060"  # the tunnel (sodium)
WHITE = "#eef3ff"  # the city's utility light: floods, wall packs
PARK = "#c4dcff"  # the car park's tubes: cooler and dimmer
AQUA = "#40dcff"  # the fountain's underwater lights

lamps, spots = [], []


def lamp(p, color, power, r=0.3):
    lamps.append({"p": [round(v, 2) for v in p], "color": color, "power": power, "r": r})


def spot(p, at, color, power, angle, r=0.6):
    spots.append({"p": p, "at": at, "color": color, "power": power, "angle": angle, "r": r})


# the tunnel under the deck: amber, a lamp every 11-12 m along the crown
for x in (-35, -24, -12, 0, 12, 24, 35):
    lamp([x, 3.6, 0], AMBER, 4800)

# the car park: under level 1 and under the roof
for x in (-94, -81, -68):
    for z in (52, 65, 78, 91):
        lamp([x, 3.6, z], PARK, 2700)
for x in (-80, -68):
    for z in (55, 72, 89):
        lamp([x, 8.6, z], PARK, 2700)

# the tower: light from the lobby under the canopy, the glass of the west face spilling on the paving, an uplight at
# the foot of each column
for x in (68, 76.5, 85, 93.5, 102):
    lamp([x, 6.8, -58.5], WARM, 3400)
for z in (-98, -85, -72):
    spot([64.3, 9, z], [46, 0, z], "#ffd6a4", 9000, 130, 1.5)
for x in (67, 76, 85, 94, 103.5):
    spot([x, 0.25, -51.3], [x, 7.4, -52.6], WARM, 1000, 55, 0.15)

# the deck: a recessed strip under the coping all the way round (broken at the ramps and the tunnel mouths)
DECK_STRIPS = (
    [(-45, 40, -9, 40), (9, 40, 45, 40), (-45, -40, -9, -40), (9, -40, 45, -40)]
    + [(sx * 45, a, sx * 45, b) for sx in (-1, 1) for a, b in ((-40, -29), (-19, -8), (8, 19), (29, 40))]
)
for x0, z0, x1, z1 in DECK_STRIPS:
    length = abs(x1 - x0) + abs(z1 - z0)
    n = max(1, round(length / 4))
    ox = 0.5 * (1 if x0 > 0 else -1) if x0 == x1 else 0
    oz = 0.5 * (1 if z0 > 0 else -1) if z0 == z1 else 0
    for i in range(n):
        f = (i + 0.5) / n
        lamp([x0 + (x1 - x0) * f + ox, 4.3, z0 + (z1 - z0) * f + oz], WARM, 520, 0.2)

# the fountain on the deck's spine (-26, 5, 0): six lights under the water
import math

for i in range(6):
    a = i / 6 * math.pi * 2
    lamp([-26 + math.sin(a) * 3.3, 6.2, math.cos(a) * 3.3], AQUA, 1300, 0.3)

# the sunken court (x -20..20, z 12..36, floor at 3): step lights low on the corner blocks' faces, a marker strip
# along the foot of each ramp
for sx in (-1, 1):
    for sz in (-1, 1):
        cx, cz = sx * 17, 24 + sz * 9
        for t in (-1.5, 1.5):
            lamp([cx - sx * 3.35, 3.55, cz + t], WARM, 1500, 0.12)
            lamp([cx + t, 3.55, cz - sz * 3.35], WARM, 1500, 0.12)
# (in-ground markers along the foot of each ramp)
for sz in (-1, 1):
    for i in range(10):
        lamp([-11.7 + 2.6 * i, 3.2, 24 + sz * 5.6], WARM, 750, 0.1)
for sx in (-1, 1):
    for i in range(4):
        lamp([sx * 13.6, 3.2, 20.1 + 2.6 * i], WARM, 750, 0.1)
# the planted corners: an uplight in each bed (the hedge and whatever stands over it)
for sx in (-1, 1):
    for sz in (-1, 1):
        if not (sx > 0 and sz < 0):
            lamp([sx * 17, 6.9, 24 + sz * 9], WARM, 260, 0.2)

# the pavilion over the east lane (x 23.5..40.5, z 14..34, soffit at 9.5): downlights in the soffit
for x in (27.5, 32, 36.5):
    for z in (18.5, 24, 29.5):
        lamp([x, 9.15, z], WARM, 1500, 0.3)

# the pergola (two wings over the south lane): a strip under each beam
for sx in (-1, 1):
    for z in (-16.5, -31.5):
        for x in (14.5, 18.75, 23, 27.25, 31.5):
            lamp([sx * x, 9.75, z + (0.9 if z < -24 else -0.9)], WARM, 1300, 0.2)

# the armillary on the court's south-east corner block (17, 5, 15): its lit core
lamp([17, 10.6, 15], "#ffd9a0", 6500, 0.9)

# the mound (0, 5, 0; r 7.5): markers round its foot
for i in range(10):
    a = (i + 0.5) / 10 * math.pi * 2
    lamp([math.sin(a) * 8.1, 5.22, math.cos(a) * 8.1], WARM, 420, 0.1)

# the north and south walls: two in-ground uplights in every bay between the ribs (14 m), washing the granite (not
# inside the car park or behind the tower); one to a bay left the wall dark between the arches
for k in range(14):
    for q in (-3.5, 3.5):
        x = -91 + 14 * k + q
        if x > -62:
            spot([x, 0.2, 100.9], [x, 9, 105], WARM, 10500, 80, 0.2)
        if x < 64:
            spot([x, 0.2, -100.9], [x, 9, -105], WARM, 10500, 80, 0.2)

# the planters along those walls stand in front of the uplights: three small ones in the paving before each wash its face
for x in (-30, 0, 30):
    for sz in (-1, 1):
        for dx in (-4.6, 0, 4.6):
            spot([x + dx, 0.2, sz * 96.6], [x + dx, 0.9, sz * 98.4], WARM, 520, 110, 0.12)

# the car park's back walls (west and north), all three levels: bulkhead lamps on the wall, so its far corners read
# (on level 1 the roof ramp and its corner block stand against the west wall and the north-west corner)
for z in (51, 64, 77, 90, 101):
    lamp([-104.2, 3.3, z], PARK, 1300, 0.25)
for x in (-96, -84, -72, -64):
    lamp([x, 3.3, 104.2], PARK, 1300, 0.25)
lamp([-104.2, 8.3, 51], PARK, 1300, 0.25)
for x in (-82, -72, -64):
    lamp([x, 8.3, 104.2], PARK, 1300, 0.25)
for z in (60, 74, 88):
    lamp([-104.2, 12.4, z], PARK, 1600, 0.25)
for x in (-80, -68):
    lamp([x, 12.4, 104.2], PARK, 1600, 0.25)

# wall packs on the east and west walls
for z in (-36, -12, 12, 36):
    for s in (-1, 1):
        lamp([s * 103.2, 6, z], WHITE, 8000, 0.4)
lamp([-103.2, 6, -60], WHITE, 8000, 0.4)

# floodlights on the wall coping (the masts of src/view/env/plaza.ts), turned in and down
for x in (-60, -20, 20, 60):
    for s in (-1, 1):
        spot([x, 19.3, s * 105.2], [x, 0, s * 82], WHITE, 74000, 48)
for z in (-24, 0, 24, 60, 80):
    spot([105.2, 19.3, z], [86, 0, z], WHITE, 50000, 48)
spot([78, 19.3, 105.2], [78, 0, 86], WHITE, 50000, 48)
spot([-105.2, 19.3, -80], [-86, 0, -80], WHITE, 60000, 52)
spot([-78, 19.3, -105.2], [-78, 0, -86], WHITE, 60000, 52)
# (the two corners that were under the readability target)
spot([-105.2, 19.3, -97], [-88, 0, -95], WHITE, 46000, 52)
spot([-96, 19.3, -105.2], [-94, 0, -88], WHITE, 46000, 52)
spot([105.2, 19.3, 96], [88, 0, 93], WHITE, 46000, 52)

plaza = {
    # blue hour: the sky is the key (a deep even blue from above), the last light a soft wash from the west
    "sky": ["#5a78a8", 1.9],
    "moon": {"dir": [-0.9, 0.34, 0.28], "color": "#a8c8f0", "strength": 2.2, "angle": 8},
    "emit": 1.2,
    "foot": {"color": "#ffd23a", "strength": 0, "h": 0.3, "mats": [1]},
    "lamps": lamps,
    "spots": spots,
    "exposure": 1,
}

d = json.load(open(PATH))
d["plaza"] = plaza
open(PATH, "w").write(json.dumps(d, indent=2) + "\n")
print(f"plaza: {len(lamps)} lamps, {len(spots)} spots")
