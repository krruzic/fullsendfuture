"""The special skins, two per car (docs/cars.md "Special liveries"): full-body sheets painted on each car's own square-on
views. A car's first goes by its id, its second by its id and a 2 (pip2); its
words and marks are in tools/specials2.py.

python3 tools/specials.py refs [skin...]    runs/liveries/gen/<car>-ref.png (the paint job's canvas) from tools/liveryortho.ts
python3 tools/specials.py prompt [skin...]  runs/liveries/gen/<car>.txt
  then: pnpm fal runs/liveries/gen/<car>.png --prompt .. --ref <car>-ref.png --ref <car>-mock.png --aspect 1:1
python3 tools/specials.py build [skin...]   public/models/cars/special/<skin>.webp (raw kept in assets/cars/<car>/special[2].webp)

The canvas is four views in metres (left flank, top, front, rear); the right flank is the left one mirrored. The build
lines each view up with the render it was painted on, keeps only what lies on painted panels (the rest is filled from
them, so no glass or background bleeds in at an edge), then lays the graphics and words on from our own fonts.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ORTHO = os.path.join(ROOT, "runs/liveries/ortho")
GEN = os.path.join(ROOT, "runs/liveries/gen")
OUT = os.path.join(ROOT, "public/models/cars/special")
S = 200  # px a metre of the renders
GAP = 0.15
PAD = 0.08  # src/view/liveries.ts
WIDTH = 2048

BOX = json.load(open(os.path.join(ORTHO, "boxes.json"))) if os.path.exists(os.path.join(ORTHO, "boxes.json")) else {}

LOOK = {
    "freighter": "an AMBULANCE: fluorescent neon yellow-green all over, a two-row Battenburg chequer band (dark green and neon yellow, large blocks) along the whole flank including the big side panel, and on the rear face red and neon yellow diagonal chevrons all round the thruster",
    "interceptor": "a POLICE car: gloss black body, pure white doors and white roof, a bold electric-blue slash along the flank ahead of and behind the white door with three short blue slanted bars at its rear end",
    "cabbie": "a city TAXI: deep taxi yellow all over, one two-row black and white chequer band along the whole flank just under the windows, black centre panel on the bonnet, black sills",
    "hauler": "a RECOVERY TRUCK: safety orange cab and bonnet, a wide white band low along the flank, the tailgate and the rear sides of the bed in red and yellow diagonal hazard chevrons, dark grey bed floor",
    "pip": "a PIZZA DELIVERY car: cream roof and upper body, golden melted cheese with big pepperoni slices over the bonnet, roof edges and upper flank, the cheese dripping down in a wavy edge over a tomato red lower body, basil green sills and lower bumpers",
    "stomper": "a monster-truck ALLIGATOR: acid green scaly hide over everything (body, deck panels, bonnet, roof), an open jaw of white teeth and dark red mouth along the front wing and door, teeth along the front face, an angry yellow slit-pupil eye above the front wheel, black pointed ridge spikes PAINTED FLAT along the bonnet, roof and deck",
    "sandstorm": "a DESERT RALLY RAID buggy: matt sand base, bold turquoise and burnt-orange angular bands across the nose and along the tub, turquoise roll cage, light dust on the lowest edges",
    "monarch": "a candy LOWRIDER: deep candy magenta-to-purple metal-flake paint, pearl cream roof, fine gold and cream pinstripes and lace scroll panels on the bonnet, boot, flanks and fins",
    "vortex": "a GT ENDURANCE RACER: deep purple with acid lime lightning-shaped sweeps from the nose over the wheel arches to the tail, purple rear wing with lime ends",
    "brawler": "a battered oval STOCK CAR: sky blue upper body (roof, bonnet, boot, fins) with a hard torn ragged edge into a white middle band, orange lower flank and lower bumpers, scuffs and black tyre rub on the doors",
    "inferno": "a classic HOT ROD: gloss black with long traditional flames from the nose along the sides, bright yellow at the front face through orange to deep red tips, each flame outlined with a thin sky-blue pinstripe, flames on the boot lid too, cream roof",
    "glider": "an ORBITAL SHUTTLE: white ceramic tiles with fine thin grey tile seams on all upper surfaces and pod sides, black heat-shield tiles on the nose edge, the pod fronts and the lowest part of the body, one thin red stripe and one thin navy stripe along the pods and flank, black fins with white and red bands",
    "apex": "a FACTORY RACE TEAM formula car: hot orange-red nose and front half fading through a sharp halftone dot and speed-line pattern into dark navy at the rear, thin white edge lines, navy wings with orange-red endplates",
}
# the seconds: no mockup, the words are the design
LOOK2 = {
    "vortex": "a DRIFT CAR rebuilt from scrapyard panels of different cars, every panel its own flat colour with the join exactly on the panel lines: front bumper bubblegum pink, bonnet plain white, front wings mint teal, doors pink, rear quarters grey primer with rough sanded edges, engine cover and rear bumper white, big rear wing mint teal; long strips of silver duct tape across some panel joins, rows of small black zip-tie stitches along cracks at the bumper corners and wheel arches, a few tyre-rubber smudges at the arches",
    "brawler": "a POP-ART COMIC BOOK car, as if inked on paper: every panel edge and body crease drawn over with a bold uneven black ink outline, paper white base, the bonnet and boot in flat primary yellow with big radiating red action-burst rays, the lower flank flat primary red with rows of black ink speed lines, the upper flank white with cyan-blue Ben-Day halftone dots growing toward the tail, the roof cyan with white halftone dots, black hatching in the shaded corners",
    "interceptor": "a retired black-and-white patrol car that its new owner has BADLY PAINTED OVER at home in pale mint green house paint: visible roller and brush strokes, drips running down the flanks, patches missed so that old black (wings, bonnet edge) and old white (door) show through with ragged brushed edges, the bonnet only half covered, one plain bare-metal grey primer front wing, light rust freckles along the sills",
    "sandstorm": "a SAFARI PARK zebra buggy: bold flowing black and white zebra stripes over the whole tub, nose and rear bodywork, like a real zebra's coat (thick on the flank, finer toward the nose), the nose tip solid black like a muzzle, all the roll cage tubes solid leaf green, sills leaf green",
    "freighter": "an ICE CREAM VAN: the upper half soft strawberry pink with thick glossy strawberry icing running down in a wavy dripping edge over a vanilla cream lower half, scattered long rainbow sprinkles in the pink icing, the big side panel framed as a serving hatch with a pink and white striped scalloped awning PAINTED FLAT along its top edge and plain vanilla cream below it, the lowest sill band in a golden waffle-cone crisscross, the rear face vanilla with pink icing dripping from the top, sprinkles and waffle at the bottom",
    "inferno": "a vintage STEAM LOCOMOTIVE: deep Brunswick green bodywork with rows of small brass rivets, each panel edged in a fine double lining of gold and thin black, the front face and front beam vivid signal red with a black centre, the cab upper parts and roof black with a cream roof top, brass bands across the long side panels like boiler bands, signal red lowest edge along the frames, light coal soot toward the rear",
    "monarch": "a 1970s FAMILY WAGON with fake WOOD PANELLING: harvest-gold mustard paint on the bonnet, boot, upper body and fins, the entire middle and lower flank and the whole rear face below the lights in warm brown walnut wood-grain planks framed by a pale blond ash wood border with thin dark edges, a creamy off-white roof, thin burnt-orange and brown retro stripes running along the bonnet's sides",
    "cabbie": "a DRIVING SCHOOL car whose learners have been in a car-combat arena: glossy white upper body and turquoise-teal lower body with a dynamic wavy ribbon border edged in a red pinstripe, bold black and yellow hazard-striped bumpers front and rear, turquoise roof; comic evidence of bad driving painted as graphics: tyre-track prints running up over the bonnet and across the boot lid, squashed orange traffic cones painted along the lower flank ahead of the rear wheel, white cartoon dent-and-plaster (sticking plaster) patches on the wings and front corner, small red and yellow warning triangles; plain calm areas in the middle of the doors, the bonnet, the roof and the rear face between the lights.",
    "stomper": "an American-style yellow SCHOOL BUS turned monster truck by its last-day-of-school pupils: deep school-bus yellow body with thick black rub rails along the flanks, white roof, matt black bonnet centre panel; and over it wild SCHOOL'S-OUT graffiti in white chalk and bright marker colours: chalk doodles of rockets, lightning, skulls with crossed pencils, paper planes, flames made of yellow pencils licking back from the front wheel arches, red ink splats, a torn exercise-book paper edge along the rear quarters; black and white chevrons on the front and rear lower panels; a plain yellow area in the middle of the door and the middle of the rear face.",
    "pip": "a glowing 1980s ARCADE CABINET turned hatchback: deep midnight-indigo base; side art like a classic cabinet flank with a huge chunky PIXEL-ART alien monster (original design, one big eye, tentacles) in hot magenta and cyan bursting from the rear quarter over the door, pixel explosions in yellow and orange, pixel laser bolts, a neon magenta perspective grid floor with a cyan horizon line along the lower body; on the bonnet a big yellow pixel-art spaceship pointing to the nose with shots flying ahead of it; on the roof a neon maze pattern in cyan and magenta; every neon colour fully saturated on near-black indigo; a plain indigo area in the middle of the rear face.",
    "glider": "a STEALTH night interceptor: matt black and charcoal faceted radar-absorbing panels in angular low-poly polygons like folded origami over every surface (tones from pure black to dark graphite), with razor-thin glowing ultraviolet-VIOLET (#A040FF) energy seams running between selected facets like cracks with light behind them: a sharp arrowhead on the bonnet, lines racing back along the shoulders, a violet hexagon scale pattern fading out on the four wheel pods; only blacks, graphites and saturated violet, no other colours.",
    # (six candidates, the best refined twice, its top leaves laid the right way round first: runs/liveries2/candidates)
    "hauler": "a bold pure red and white CANADIAN race livery: a huge eleven-point maple leaf on the white bonnet and one on the red roof, tips to the nose, another across each door, shattering into shards that fly to a red tail of cut-gem leaf facets",
    "apex": "a living KOI CARP in the shape of a racing car, as a master Japanese woodblock-print artist would ink it: glossy pearl-white belly along the lowest flanks and sidepod sides; the whole back (nose, cockpit surround, engine cover, sidepod tops) in brilliant orange covered with LARGE bold overlapping round fish SCALES, each scale outlined in gold and dark ink, scales as wide as a hand so they read from far away; sweeping calligraphic ink-black wave patches (Showa pattern) flowing diagonally over it; a gill cover curve behind the front suspension; the front and rear wings and end plates are the FINS: translucent white to orange with strong fanned fin rays in ink; the nose tip white with two nostril marks and fine whisker lines",
}
PROMPT2 = """This image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the right) under it, then the front face and the rear face.
Repaint it as {look}.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine and grey background EXACTLY where they are, pixel for pixel. Only change the painted panels (white, light grey, black and dark blue-grey painted metal); leave glass, lights, engines, jets and chrome alone. The four views must agree where they meet. The top view is symmetrical left to right. FLAT, evenly lit saturated paint colours: no reflections, no highlights, no shadows, no gradients from lighting. NO letters, NO numbers, NO words, NO logos and NO badges anywhere. Crisp edges, bold shapes that read from far away."""
PROMPT = """The FIRST image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the right) under it, then the front face and the rear face. The SECOND image is the approved paint design on the same car, front and rear three-quarter views.
Repaint the first image with that design: {look}. Match the second image's colours, graphics and character as closely as possible and put every graphic on the same panel of the body.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine and grey background EXACTLY where they are, pixel for pixel. Only change the painted panels (white, light grey and dark blue-grey painted metal). The four views must agree where they meet. The top view is symmetrical left to right. FLAT, evenly lit paint colours: no reflections, no highlights, no shadows, no gradients from lighting. NO letters, NO numbers, NO words, NO logos, NO stickers and NO badges anywhere: leave those places as plain paint. Crisp vinyl-cut edges."""


def car(skin):
    return skin.removesuffix("2")


def plan(cid):
    mn, mx = BOX[car(cid)]
    L, W, H = mx[2] - mn[2], mx[0] - mn[0], mx[1] - mn[1]
    at = {"left": (GAP, GAP), "top": (GAP, H + 2 * GAP), "front": (GAP, H + W + 3 * GAP), "rear": (2 * GAP + W, H + W + 3 * GAP)}
    size = {"left": (L, H), "top": (L, W), "front": (W, H), "rear": (W, H)}
    side = max(L + 2 * GAP, 2 * W + 3 * GAP, 2 * H + W + 4 * GAP)
    return at, size, side


def render(cid, v, zones=False):
    return Image.open(f"{ORTHO}/{car(cid)}-{v}{'-zones' if zones else ''}.png").convert("RGB")


def refs(cid):
    at, size, side = plan(cid)
    k = 2048 / side
    im = Image.new("RGB", (2048, 2048), "#5a6470")
    for v, (x, y) in at.items():
        w, h = size[v]
        im.paste(render(cid, v).resize((round(w * k), round(h * k)), Image.Resampling.LANCZOS), (round(x * k), round(y * k)))
    if cid.endswith("2"):
        # (the models' texture keeps traces of its green mock-up: grey, or they come back as paint)
        n = np.asarray(im).astype(np.int16)
        g = np.clip((n[..., 1] - np.maximum(n[..., 0], n[..., 2]) - 3) / 6, 0, 1)[..., None]
        im = Image.fromarray((n * (1 - g) + n[..., 1:2] * g).astype(np.uint8))
    os.makedirs(GEN, exist_ok=True)
    im.save(f"{GEN}/{cid}-ref.png")


def prompt(cid):
    open(f"{GEN}/{cid}.txt", "w").write(PROMPT2.format(look=LOOK2[car(cid)]) if cid.endswith("2") else PROMPT.format(look=LOOK[cid]))


# ── build ──

SS = 2  # graphics are drawn at twice the size
FONTS = os.path.join(ROOT, "assets/fonts")
# repainted without the render's light (nothing to take out)
UNLIT = {"interceptor", "pip", "vortex2", "brawler2", "freighter2", "monarch2", "hauler2", "cabbie2", "stomper2", "pip2", "glider2", "apex2"}


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)


def fill(rgb, w):
    """Every texel without weight from its nearest weighted neighbours, coarse to fine."""
    h, wd = w.shape
    if min(h, wd) <= 2 or (w > 0.5).all():
        m = (rgb * w[..., None]).sum((0, 1)) / max(w.sum(), 1e-6)
        return np.where(w[..., None] > 0.02, rgb, m)
    H, W2 = (h + 1) // 2 * 2, (wd + 1) // 2 * 2
    p = np.pad(rgb * w[..., None], ((0, H - h), (0, W2 - wd), (0, 0)))
    q = np.pad(w, ((0, H - h), (0, W2 - wd)))
    acc = p.reshape(H // 2, 2, W2 // 2, 2, -1).sum((1, 3))
    cnt = q.reshape(H // 2, 2, W2 // 2, 2).sum((1, 3))
    small = np.where(cnt[..., None] > 1e-4, acc / np.maximum(cnt[..., None], 1e-4), 0)
    u = np.pad(fill(small, (cnt > 0.02).astype(np.float32)), ((1, 1), (1, 1), (0, 0)), mode="edge")
    # (bilinear: each quarter of a texel leans to its own neighbours)
    n = lambda dy, dx: u[1 + dy : u.shape[0] - 1 + dy, 1 + dx : u.shape[1] - 1 + dx]
    up = np.empty((H, W2, rgb.shape[2]), np.float32)
    for j, dy in ((0, -1), (1, 1)):
        for i, dx in ((0, -1), (1, 1)):
            up[j::2, i::2] = (9 * n(0, 0) + 3 * n(dy, 0) + 3 * n(0, dx) + n(dy, dx)) / 16
    up = up[:h, :wd]
    k = np.clip(w, 0, 1)[..., None]
    return rgb * k + up * (1 - k)


def shift_of(a, b):
    """How far picture b sits from picture a (whole px, up to 12), by their edges."""
    def edges(x):
        g = np.asarray(x.convert("L"), np.float32)
        gy, gx = np.gradient(g)
        return np.minimum(np.hypot(gx, gy), 30)
    fa, fb = np.fft.rfft2(edges(a)), np.fft.rfft2(edges(b))
    c = np.fft.irfft2(fb * np.conj(fa), a.size[::-1])
    best, at = -1e18, (0, 0)
    for dy in range(-12, 13):
        for dx in range(-12, 13):
            if c[dy, dx] > best:
                best, at = c[dy, dx], (dx, dy)
    return at


# roof light bars that were on the bodies when these were painted (tools/blender/car_unbar.py): z from, to, half x; the
# paint runs on over them
BARRED = {"interceptor": (-0.72, -0.2, 0.7), "hauler": (0.07, 0.34, 0.7)}


def mn_z(cid):
    return BOX[car(cid)][0][2]


def view_art(cid, v, px):
    """One view's paint at px a metre: aligned, light taken out, everything that is no painted panel filled in."""
    at, size, side = plan(cid)
    gen = GENS(cid)
    k = gen.width / side
    (x, y), (w, h) = at[v], size[v]
    dst = (round(w * px), round(h * px))
    lit = render(cid, v).resize(dst, Image.Resampling.LANCZOS)
    crop = lambda ox, oy: gen.transform(dst, Image.Transform.AFFINE, (w * k / dst[0], 0, x * k + ox * w * k / dst[0], 0, h * k / dst[1], y * k + oy * h * k / dst[1]), Image.Resampling.BICUBIC)
    dx, dy = shift_of(lit, crop(0, 0))
    art = np.asarray(crop(dx, dy), np.float32) / 255
    z = render(cid, v, True).resize(dst, Image.Resampling.BILINEAR)
    za = np.asarray(z, np.float32)
    paint = ((za.max(2) - za.min(2)) > 90).astype(np.uint8) * 255
    hard = Image.fromarray(paint)
    inner = hard.filter(ImageFilter.MinFilter(5))
    wt = np.asarray(inner, np.float32) / 255
    if v == "top" and car(cid) in BARRED:
        a, b, x = BARRED[car(cid)]
        z = mn_z(cid) + np.arange(dst[0]) / px
        off = np.abs(np.arange(dst[1]) / px - h / 2) < x
        wt = wt * ~(((z > a) & (z < b))[None, :] & off[:, None])
    c = lin(art)
    if cid not in UNLIT:
        # the light: the white panels (zones 1 and 2) of the render it was painted on, smoothed
        blue = (za[..., 2] > 90) & (za[..., 0] < 90)
        ref = lin(np.asarray(lit, np.float32) / 255).max(2)
        white = wt * (~blue)
        white = np.asarray(Image.fromarray((white * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)), np.float32) / 255
        sh = fill(ref[..., None], white)[..., 0]
        sh = np.asarray(Image.fromarray((np.clip(sh, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px * 0.03)), np.float32) / 255
        c = c * np.clip(0.8 / np.maximum(sh, 0.05), 0.85, 2.6)[..., None]
    if cid == "hauler2":  # its reds to full strength
        red = np.clip((c[..., 0] - np.maximum(c[..., 1], c[..., 2])) * 4, 0, 1)[..., None]
        c = c * (1 - red) + red * np.stack([np.clip(c[..., 0] * 1.35, 0, 0.86), c[..., 1] * 0.2, c[..., 2] * 0.3], -1)
    if cid == "pip2" and v == "top":  # the crumbs along the roof's lanes go
        lone = (c[..., 0] > 0.35) & (c[..., 2] > 0.1) & (c[..., 1] < 0.45)
        n = round(px * 0.035)
        solid = Image.fromarray((lone * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.BoxBlur(n))
        z = mn_z(cid) + np.arange(dst[0]) / px
        roof = ((z > -1.35) & (z < 0.1))[None, :]
        x = np.abs(np.arange(dst[1]) / px - h / 2)[:, None] < 0.68
        dots = lone & (np.asarray(solid) < 255 * 0.3) & roof & x
        grow = np.asarray(Image.fromarray((dots * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
        c = np.where(grow[..., None], np.array([0.03, 0.012, 0.12], np.float32), c)
    if cid == "inferno2":
        c = c * 1.5
    print(f"  {v}: moved {dx},{dy}")
    return Image.fromarray((np.clip(srgb(fill(c, wt)), 0, 1) * 255).astype(np.uint8))


_gen = {}


def GENS(cid):
    if cid not in _gen:
        raw, kept = f"{GEN}/{cid}.png", f"{ROOT}/assets/cars/{car(cid)}/special{'2' if cid.endswith('2') else ''}.webp"
        if os.path.exists(raw):
            im = Image.open(raw).convert("RGB")
            im.resize((3072, 3072), Image.Resampling.LANCZOS).save(kept, quality=90)
        _gen[cid] = Image.open(kept).convert("RGB")
    return _gen[cid]


def font(px, weight=900, name="BigShouldersDisplay.woff2"):
    f = ImageFont.truetype(os.path.join(FONTS, name), max(4, round(px)))
    if name.startswith("Big"):
        f.set_variation_by_axes([weight])
    return f


class Art:
    """Upright graphics on a view: positions in the car's metres (side: z, y; top: z, x; front / rear: x, y)."""

    def __init__(self, cid, sheet, at, px):
        self.cid, self.im, self.at, self.px = cid, sheet, at, px
        self.mn, self.mx = BOX[car(cid)]

    def put(self, v, a, b, tile, turn=0):
        mn, mx, px = self.mn, self.mx, self.px
        x = {"left": mx[2] - a, "right": a - mn[2], "top": a - mn[2], "front": a - mn[0], "rear": mx[0] - a}[v]
        y = mx[0] - b if v == "top" else mx[1] - b
        if v == "top":
            turn += -90  # read from behind the car: up is the nose
        if turn:
            tile = tile.rotate(turn, Image.Resampling.BICUBIC, expand=True)
        t = tile.resize((max(1, tile.width // SS), max(1, tile.height // SS)), Image.Resampling.LANCZOS)
        ox, oy = self.at[v]
        self.im.alpha_composite(t, (round((ox + x) * px - t.width / 2), round((oy + y) * px - t.height / 2)))

    def sides(self, z, y, tile, turn=0):
        self.put("left", z, y, tile, turn)
        self.put("right", z, y, tile, -turn)

    def m(self, metres):
        return metres * self.px * SS

    def word(self, s, h, fill, wide=None, slant=0.0, stroke=None, line=0.12, weight=900, name="BigShouldersDisplay.woff2", squash=None):
        """A word h metres tall (capitals), at most `wide` metres."""
        px = self.m(h) / (0.7 if name.startswith("Lob") else 0.73)
        f = font(px, weight, name)
        sw = round(self.m(h) * line) if stroke else 0
        x0, y0, x1, y1 = f.getbbox(s, stroke_width=sw)
        t = Image.new("RGBA", (x1 - x0 + 8, y1 - y0 + 8))
        ImageDraw.Draw(t).text((4 - x0, 4 - y0), s, font=f, fill=fill, stroke_width=sw, stroke_fill=stroke)
        if slant:
            e = round(t.height * slant)
            t = t.transform((t.width + e, t.height), Image.Transform.AFFINE, (1, slant, -e, 0, 1, 0), Image.Resampling.BICUBIC)
        if wide and t.width > self.m(wide):
            t = t.resize((round(self.m(wide)), t.height), Image.Resampling.LANCZOS)
        return t

    def tile(self, w, h):
        t = Image.new("RGBA", (round(self.m(w)), round(self.m(h))))
        return t, ImageDraw.Draw(t)

    def board(self, s, w, h, bg="#f4f4f0", ink="#101012", edge=None, k=0.72):
        t, d = self.tile(w, h)
        d.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=self.m(min(w, h) * 0.1), fill=bg, outline=edge, width=round(self.m(0.012)))
        n = self.word(s, h * k, ink, wide=w * 0.86)
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        return t


def medic(a, d):
    """Our own medical mark: a blue shield with a white cross, a heartbeat running through it."""
    t, g = a.tile(d, d)
    s = t.width
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.08, 0.06), (0.92, 0.06), (0.92, 0.58), (0.5, 0.98), (0.08, 0.58)), fill="#0f4fc4")
    g.rectangle((0.38 * s, 0.14 * s, 0.62 * s, 0.76 * s), fill="white")
    g.rectangle((0.19 * s, 0.33 * s, 0.81 * s, 0.57 * s), fill="white")
    g.line(P((0.08, 0.45), (0.34, 0.45), (0.43, 0.26), (0.55, 0.64), (0.63, 0.45), (0.92, 0.45)), fill="#0f4fc4", width=round(0.055 * s), joint="curve")
    return t


def badge(a, d):
    """The patrol badge: a gold star on a shield."""
    t, g = a.tile(d, d * 1.15)
    s = t.width
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.5, 0), (0.95, 0.16), (0.9, 0.75), (0.5, 1.12), (0.1, 0.75), (0.05, 0.16)), fill="#d9a520")
    g.polygon(P((0.5, 0.09), (0.86, 0.22), (0.82, 0.71), (0.5, 1.0), (0.18, 0.71), (0.14, 0.22)), fill="#14161c")
    star = [(0.5 + (0.3 if i % 2 == 0 else 0.12) * np.sin(i * np.pi / 5), 0.52 - (0.3 if i % 2 == 0 else 0.12) * np.cos(i * np.pi / 5)) for i in range(10)]
    g.polygon(P(*star), fill="#f0c040")
    return t


def slice_badge(a, d):
    t, g = a.tile(d, d)
    s = t.width
    e = lambda r, c: g.ellipse(((0.5 - r) * s, (0.5 - r) * s, (0.5 + r) * s, (0.5 + r) * s), fill=c)
    e(0.5, "#f6ecd2"), e(0.475, "#1d7a35"), e(0.43, "#f6ecd2")
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.5, 0.86), (0.23, 0.2), (0.77, 0.2)), fill="#f3b73a")
    g.rounded_rectangle((0.2 * s, 0.13 * s, 0.8 * s, 0.24 * s), radius=0.05 * s, fill="#b8692a")
    for x, y, r in ((0.41, 0.32, 0.055), (0.58, 0.34, 0.055), (0.5, 0.72, 0.045)):
        g.ellipse(((x - r) * s, (y - r) * s, (x + r) * s, (y + r) * s), fill="#c22a1c")
    g.rounded_rectangle((0.0, 0.42 * s, s - 1, 0.64 * s), radius=0.03 * s, fill="#c9211a", outline="#f6ecd2", width=round(0.012 * s))
    n = a.word("BIG SLICE", d * 0.145, "#fff6df", wide=d * 0.9)
    t.alpha_composite(n, ((t.width - n.width) // 2, round(0.53 * s - n.height / 2)))
    return t


def eight(a, d):
    t, g = a.tile(d, d)
    s = t.width
    g.ellipse((0, 0, s - 1, s - 1), fill="#f4efe0")
    g.ellipse((0.035 * s, 0.035 * s, 0.965 * s, 0.965 * s), fill="#0c0c0e")
    g.ellipse((0.2 * s, 0.2 * s, 0.8 * s, 0.8 * s), fill="#f4efe0")
    n = a.word("8", d * 0.42, "#0c0c0e")
    t.alpha_composite(n, ((s - n.width) // 2, (s - n.height) // 2))
    return t


def stickers(a, rows, w, h):
    """A patch of sponsor decals (brands.md)."""
    t, _ = a.tile(w, h)
    cw, ch = w / len(rows[0]), h / len(rows)
    for j, r in enumerate(rows):
        for i, (s, bg, ink) in enumerate(r):
            b = a.board(s, cw * 0.93, ch * 0.84, bg, ink, k=0.62)
            t.alpha_composite(b, (round(a.m(cw * (i + 0.035))), round(a.m(ch * (j + 0.08)))))
    return t


def dress(cid, a):
    W = "#f6f6f2"
    if cid == "freighter":
        green = "#0b4d2c"
        a.sides(-0.42, 0.45, a.word("AMBULANCE", 0.3, green, wide=1.5))
        a.sides(-1.5, 0.45, medic(a, 0.4))
        t = a.word("AMBULANCE", 0.13, green, wide=1.1)
        a.put("front", 0, -0.03, t.transpose(Image.Transpose.FLIP_LEFT_RIGHT))  # reads right in a mirror
    elif cid == "interceptor":
        a.sides(-0.02, -0.27, a.word("POLICE", 0.25, "#0c0d10", wide=1.06, slant=0.12))
        a.sides(0.82, -0.31, badge(a, 0.17))
        a.put("top", -1.66, 0, a.word("49", 0.27, W, slant=0.12))
        a.put("rear", 0, -0.2, a.word("POLICE", 0.1, W, slant=0.12))
    elif cid == "cabbie":
        a.sides(0.02, -0.405, a.word("TAXI", 0.18, "#101012"))
        a.put("rear", 0, -0.33, a.word("2049", 0.075, "#101012"))
        a.put("rear", 0, -0.17, a.word("TAXI", 0.17, "#101012"))
    elif cid == "hauler":
        a.sides(0.1, -0.24, a.word("WRECK & ROLL", 0.2, W, wide=1.5, slant=0.06))
    elif cid == "pip":
        a.sides(0.05, -0.25, slice_badge(a, 0.5))
        a.put("rear", 0, -0.24, a.word("BIG SLICE", 0.14, "#fff6df", wide=0.8))
    elif cid == "stomper":
        g = a.word("GATORJAW", 0.17, "#e8f08a", slant=0.18, stroke="#0d1a08", wide=1.0, line=0.16)
        a.put("rear", 0, 0.03, g)
        a.sides(-1.42, 0.315, a.word("GATORJAW", 0.07, "#e8f08a", slant=0.18, stroke="#0d1a08", wide=0.8, line=0.16))
    elif cid == "sandstorm":
        a.sides(0.22, -0.42, a.board("7", 0.27, 0.32))
        a.put("top", 1.28, 0, a.board("7", 0.36, 0.4))
        a.sides(-0.62, -0.2, a.word("ZEPHYR OIL", 0.07, W))
    elif cid == "monarch":
        a.sides(-2.13, 0.17, a.word("Moonlite", 0.16, "#ecc46a", name="Lobster.ttf", wide=0.66), 0)
    elif cid == "vortex":
        a.sides(0.32, -0.41, a.board("88", 0.36, 0.25))
        a.put("top", 1.15, 0, a.board("88", 0.5, 0.42))
        a.put("top", -1.96, 0, a.word("ZAPRA", 0.32, W, slant=0.16, wide=1.6))
        a.sides(-0.35, -0.5, a.word("ZAPRA", 0.13, W, slant=0.16, stroke="#2a0f52", line=0.2))
        a.put("rear", 0, -0.42, a.word("ZAPRA", 0.1, W, slant=0.16))
    elif cid == "brawler":
        o, k = "#f2641a", "#14202c"
        n = lambda h: a.word("49", h, o, slant=0.16, stroke=W, line=0.13)
        a.sides(-0.33, -0.34, n(0.38))
        a.put("top", -1.96, 0, n(0.46))
        a.put("top", 1.92, 0, a.word("THUNDERPIPE", 0.2, o, slant=0.12, stroke=W, line=0.18, wide=1.3))
        a.sides(-2.2, -0.27, a.word("THUNDERPIPE", 0.09, W, slant=0.12, stroke=k, line=0.2, wide=0.44))
        a.put("rear", 0, -0.42, a.word("THUNDERPIPE", 0.09, W, slant=0.12))
        a.sides(0.66, -0.4, stickers(a, [
            [("HYPERGRIP", "#111", "#a6e22e"), ("VULCORE", "#c8161d", "#fff")],
            [("SPARKWELL", "#f28a1a", "#10306a"), ("NITRA", "#0f6b34", "#f0c040")],
            [("STOPLINE", "#e9e9e6", "#c8161d"), ("PULSE", "#d0208a", "#fff")],
            [("AXLEWORKS", "#59636d", "#ff8a2a"), ("IGNIQ", "#0b0d12", "#38a8ff")],
        ], 0.5, 0.34))
    elif cid == "inferno":
        a.sides(-0.68, -0.42, eight(a, 0.24))
        a.put("rear", 0, -0.32, eight(a, 0.26))
    elif cid == "glider":
        n = "#16244e"
        a.sides(-1.32, -0.25, a.word("AEROVANCE", 0.075, n, wide=0.8))
        a.sides(1.45, -0.25, a.word("AEROVANCE", 0.075, n, wide=0.8))
        a.sides(-1.86, 0.07, a.word("OV-49", 0.09, n, wide=0.32))
        a.put("top", 1.35, 0, a.word("OV-49", 0.2, n))
    elif cid == "apex":
        f = lambda s, h, w: a.word(s, h, W, slant=0.2, wide=w)
        a.sides(-0.25, -0.55, f("FULL SEND", 0.15, 0.85))
        a.put("top", -2.2, 0, f("FULL SEND", 0.24, 1.1))
        for x, s in ((-0.53, "FULL"), (0.53, "SEND")):
            a.put("top", 2.22, x, f(s, 0.14, 0.42), 180)
        a.put("top", 1.45, 0, a.word("1", 0.24, W, slant=0.12))


def build(cid):
    print(cid)
    mn, mx = BOX[car(cid)]
    L, W, H = mx[2] - mn[2], mx[0] - mn[0], mx[1] - mn[1]
    w, h = L + W + 3 * PAD, 2 * H + W + 4 * PAD
    at = {"left": (PAD, PAD), "right": (PAD, H + 2 * PAD), "top": (PAD, 2 * H + 3 * PAD), "front": (L + 2 * PAD, PAD), "rear": (L + 2 * PAD, H + 2 * PAD)}
    px = WIDTH / w
    im = Image.new("RGBA", (WIDTH, round(h * px)), "#808080")
    arts = {v: view_art(cid, v, px) for v in ("left", "top", "front", "rear")}
    arts["right"] = arts["left"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    e = round(PAD / 2 * px)
    for v, t in arts.items():
        x, y = round(at[v][0] * px), round(at[v][1] * px)
        # (the edge texels run on into the gutter)
        n = np.pad(np.asarray(t), ((e, e), (e, e), (0, 0)), mode="edge")
        im.paste(Image.fromarray(n), (x - e, y - e))
    words = Art(cid, im, at, px)
    if cid.endswith("2"):
        import specials2

        specials2.dress(cid, words)
    else:
        dress(cid, words)
    os.makedirs(OUT, exist_ok=True)
    f = f"{OUT}/{cid}.webp"
    im.convert("RGB").save(f, quality=86, method=6)
    print(f"  {f} {im.size} {os.path.getsize(f) // 1024} kB")


if __name__ == "__main__":
    what, ids = sys.argv[1], sys.argv[2:] or [*LOOK, *(f"{c}2" for c in LOOK)]
    for c in ids:
        {"refs": refs, "prompt": prompt, "build": build}[what](c)
