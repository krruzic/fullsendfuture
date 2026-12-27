"""The special liveries' overview sheets, one a set, from in-game renders: runs/liveries/sheet-set<1..3>.jpg.

  node --experimental-transform-types tools/liveryshots.ts runs/sheets all special,special2,special3 front34,rear \\
      --size=2800x1400 --bg= --studio --lit --nosheet
  (the ice-cream van's cone stands out of that picture: the same line for `freighter special2` with the views in FAR)
  python3 tools/liverysheets.py [out dir]
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SHOTS = os.path.join(ROOT, "runs", "sheets")
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "runs", "liveries")
FONT = lambda f, n: ImageFont.truetype(os.path.join(ROOT, "assets", "fonts", f"BarlowSemiCondensed-{f}.ttf"), n)
# the part of a render a picture shows: its width, and its top edge (higher for the tall ones)
CROP, TOP = 1815, {"stomper": 185, "freighter": 203}
# from further back along the same line
FAR = {"freighter2": {"front34": "6.21:1.97:8.1:0:0.08:0:34", "rear": "-5.67:2.24:-8.37:0:0.08:0:34"}}
# the showroom's floor, and the mock-ups'
LIT, FLOOR = (66, 89, 133), (32, 46, 80)

SETS = [
    {
        "freighter": ("AMBULANCE", "Fluorescent yellow-green, Battenburg chequers. Blue and white roof beacons flash."),
        "interceptor": ("POLICE", "Black and white with a blue slash. Red / blue light bar works."),
        "cabbie": ("TAXI", "Yellow cab, chequer band. Roof sign lit, goes off when wrecked."),
        "hauler": ("WRECK & ROLL", "Recovery truck, hazard-chevron bed. Amber bar over the cab flashes."),
        "pip": ("BIG SLICE", "Pizza delivery for our own Downtown pizzeria. The jet pod is the oven."),
        "stomper": ("GATORJAW", "Monster-show gator with jaws round the front wheels."),
        "sandstorm": ("DUNE RAID 7", "Desert rally raid: sand, turquoise cage, number boards."),
        "monarch": ("MOONLITE", "Candy lowrider: metal-flake magenta, gold pinstripes, pearl roof."),
        "vortex": ("ZAPRA GT 88", "Endurance racer for our energy-drink brand, purple and acid lime."),
        "brawler": ("THUNDERPIPE 49", "Beaten-up oval stock car, huge door and boot numbers."),
        "inferno": ("EIGHT BALL", "Black hot rod, traditional licks with a blue pinstripe, cream roof."),
        "glider": ("ORBITER OV-49", "Aerovance space shuttle: white tiles, black heat shield."),
        "apex": ("FULL SEND WORKS", "The game's own factory race team, orange into navy halftone."),
    },
    {
        "freighter": ("BRAIN FREEZE", "Ice-cream van: strawberry drips over vanilla. Bulbs chase round a giant roof cone."),
        "interceptor": ("EX-COP", "Sold-off cruiser, badly house-painted mint. One old blue lamp still flashes."),
        "cabbie": ("STUDENT DRIVER", "Driving-school car, white and teal, L-plates. Roof sign lit, one cone stuck to the boot."),
        "hauler": ("CANADIANA", "Pure red and white, maple leaves shattering to the tail. Red light bar, white wheels."),
        "pip": ("PIXEL PALACE", "Arcade cabinet on wheels: neon pixels on midnight blue. The bright colours glow."),
        "stomper": ("SCHOOL'S OUT", "Graffitied yellow school bus with a giant pencil on the deck. Red and amber lamps swing."),
        "sandstorm": ("DO NOT FEED", "Safari-park zebra stripes, leaf-green cage, warning signs."),
        "monarch": ("WANDERER", "Seventies family wagon: mustard paint, wood panels, cream roof."),
        "vortex": ("DRIFT MISSILE", "Mismatched pink, mint and primer panels held on with tape and zip ties."),
        "brawler": ("KNUCKLE SANDWICH", "Pop-art comic book: ink lines, halftone dots, POW! on the doors."),
        "inferno": ("THE 10:49", "Steam engine in green, red and brass. Headlamp and red tail lamps lit, bell on the nose."),
        "glider": ("NIGHT SHIFT", "Stealth fighter: matt black facets. The violet seams glow."),
        "apex": ("KOI", "Koi carp: orange scales, ink-black patches, fins for wings."),
    },
    {
        "freighter": ("HOLDFAST", "Bank cash van: grey armour over dark green. Amber beacons flash, vault wheel on the back."),
        "interceptor": ("STAKEOUT", "Police car disguised as a hedge. Blue lights in the leaves, a gnome on lookout."),
        "cabbie": ("BOOGIE CAB", "Disco cab: mirror tiles and a dance floor. Mirror ball turns, party lights chase."),
        "hauler": ("DRY CREEK", "Plain ranch truck: blue over cream with a burgundy pinstripe."),
        "pip": ("TOAST", "Mint and chrome toaster. The roof slots glow under two slices."),
        "stomper": ("NAN'S SOFA", "Floral sofa with a doily, cushions and a sleeping cat. The standard lamp is lit."),
        "sandstorm": ("OARSOME", "Viking longship: oak planks, painted shields, a carved dragon on the prow."),
        "monarch": ("COUNT VROOMULA", "Dracula's limo: black, blood red and purple, with fangs. The candles flicker."),
        "vortex": ("FRESH KICKS", "Giant trainer in white, coral and mint, with real laces and a shop tag."),
        "brawler": ("EL KABOOM", "Masked wrestler in turquoise and magenta, title belt across the boot."),
        "inferno": ("ONE-MAN BAND", "Marching band in burgundy and gold: horns, cymbals, a bass drum ringed with chasing bulbs."),
        "glider": ("RUG BURN", "Flying carpet in ruby, blue and gold. The genie's lamp smokes and glows."),
        "apex": ("SLIPSTREAM", "Half-peeled banana, skin folded back round the cockpit."),
    },
]


def picture(car, n, view):
    livery = "special" + ("" if n == 1 else str(n))
    view = FAR.get(f"{car}{n}", {}).get(view, view).replace(":", "_")
    im = Image.open(os.path.join(SHOTS, livery, f"{car}-{view}.jpg")).convert("RGB")
    x, y = (im.width - CROP) / 2, TOP.get(car, 212)
    im = im.resize((1290, 642), Image.Resampling.LANCZOS, (x, y, x + CROP, y + CROP * 321 / 645))
    # the floor: the mock-ups' darker blue, on to the bottom edge
    a = np.asarray(im, np.float32)
    lit, back = np.array(LIT, np.float32), a[4, 4]
    # (from the row where the round floor is widest)
    on = np.abs(a - lit).max(2) < 12
    wide = max((np.flatnonzero(q)[-1] - np.flatnonzero(q)[0], i) if q.sum() > 40 else (0, i) for i, q in enumerate(on))[0]
    row = next(i for i, q in enumerate(on) if q.sum() > 40 and np.flatnonzero(q)[-1] - np.flatnonzero(q)[0] >= wide - 2)
    below = (np.abs(a - back).max(2) < 14) & (np.arange(642)[:, None] >= max(row, 330))
    a = np.where(below[..., None], lit, a)
    m = Image.fromarray(((np.abs(a - lit).max(2) < 12) * 255).astype(np.uint8))
    m = m.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.BoxBlur(1))
    k = np.asarray(m, np.float32)[..., None] / 255
    a = a * (1 - k + k * np.array(FLOOR) / lit)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((645, 321), Image.Resampling.LANCZOS)


for n, cars in enumerate(SETS, 1):
    s = Image.new("RGB", (2616, 2908), (10, 11, 13))
    d = ImageDraw.Draw(s)
    white, grey = (244, 241, 234), (170, 170, 182)
    d.text((16, 64), f"SPECIAL LIVERIES: SET {n}", font=FONT("ExtraBoldItalic", 56), fill=white, anchor="ls")
    d.text((16, 98), "In-game renders.", font=FONT("Bold", 27), fill=grey, anchor="ls")
    for i, (car, (name, line)) in enumerate(cars.items()):
        x, y = 12 + (i % 2) * 1302, 110 + (i // 2) * 398
        d.rectangle((x, y, x + 1289, y + 64), fill=(26, 29, 36))
        d.rectangle((x, y, x + 8, y + 64), fill=(255, 91, 19))
        d.text((x + 22, y + 33), f"{car.upper()}: {name}", font=FONT("ExtraBoldItalic", 35), fill=white, anchor="ls")
        d.text((x + 22, y + 57), line, font=FONT("Bold", 22), fill=grey, anchor="ls")
        for k, v in enumerate(("front34", "rear")):
            s.paste(picture(car, n, v), (x + k * 645, y + 65))
    os.makedirs(OUT, exist_ok=True)
    f = os.path.join(OUT, f"sheet-set{n}.jpg")
    s.resize((1800, 2001), Image.Resampling.LANCZOS).save(f, quality=92)
    print(f)
