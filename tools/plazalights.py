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

# the deck: a recessed strip under the coping (x0, z0, x1, z1, deck height), broken at the ramps and the tunnel mouths;
# the sunken court's edge is 2 m lower
DECK_STRIPS = [(-45, -40, -10, -40, 5), (10, -40, 45, -40, 5), (-45, 40, -10, 40, 3), (10, 40, 45, 40, 3)] + [
    (sx * 45, a, sx * 45, b, 5) for sx in (-1, 1) for a, b in ((-40, -33), (-11, -8))
]
for x0, z0, x1, z1, y in DECK_STRIPS:
    length = abs(x1 - x0) + abs(z1 - z0)
    n = max(1, round(length / 4))
    ox = 0.5 * (1 if x0 > 0 else -1) if x0 == x1 else 0
    oz = 0.5 * (1 if z0 > 0 else -1) if z0 == z1 else 0
    for i in range(n):
        f = (i + 0.5) / n
        lamp([x0 + (x1 - x0) * f + ox, y - 0.7, z0 + (z1 - z0) * f + oz], WARM, 520, 0.2)

# the fountain on the deck's spine (-31, 5, 4.25; src/sim/arenas/plazaGreen.ts PLAZA_POST): six lights under the water
import math

for i in range(6):
    a = i / 6 * math.pi * 2
    lamp([-31 + math.sin(a) * 3.3, 6.2, 4.25 + math.cos(a) * 3.3], AQUA, 1300, 0.3)

# the slope between the terrace and the sunken court: in-ground markers along its top (y 5) and its foot (y 3), so the
# change of level reads from either side
for i in range(15):
    x = -42 + 6 * i
    # (none in the paved rings round the landmarks, or under the basin)
    if math.hypot(abs(x) - 31, 7.3 - 4.25) > 8:
        lamp([x, 5.22, 7.3], WARM, 420, 0.1)
    lamp([x, 3.2, 20.7], WARM, 1500, 0.1)
# markers down both sides of the south lane, inside the pergola's row and along the spine
for i in range(8):
    lamp([-42 + 12 * i, 5.22, -10.8], WARM, 420, 0.1)
# the court's planted corners: uplights in the beds
for sx in (-1, 1):
    for dx in (-3.6, 3.6):
        lamp([sx * 38 + dx, 4.9, 37.6], WARM, 900, 0.2)

# the pergola (two wings along the south edge, one beam each): a strip either side of the beam
for sx in (-1, 1):
    for z in (-34.5, -36.5):
        for x in (17.5, 22.75, 28, 33.25, 38.5):
            lamp([sx * x, 9.75, z], WARM, 1300, 0.2)

# the armillary, across the spine from the fountain (31, 5, 4.25): its lit core
lamp([31, 10.6, 4.25], "#ffd9a0", 6500, 0.9)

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
