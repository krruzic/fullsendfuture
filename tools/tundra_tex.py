#!/usr/bin/env python3
"""Tundra's own materials out of the "tundra2" sheets (runs/gen/tundra2_{mat,fit,clad,wall}.png; prompts in
tools/prompts/tundra2/) into assets/textures/tundra/:
  snow     the one snow of the arena: grain and fine wind ripples only. What is larger than a metre is taken out: the
           ground's map (tools/tundra_ground.py) has the large shapes, which never repeat
  hut      upright boarding (the decking and the ice: tools/tundra_hall.py)
  plate    primed structural steel     conc    board-marked concrete
  fit      3 x 3 pictures: doors, shutters, vents ... (tundraKit.ts PIC)
  signs    6 x 6 pictures: ten digits on plates, then the station's signs, drawn here
  python3 tools/tundra_tex.py && python3 tools/textures.py --pack tundra"""
import os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from kit_tex import blur, gutters, lin, srgb
from textures import NSIZE, ROOT, SIZE, seamless

OUT = os.path.join(ROOT, "assets/textures/tundra")
gen = lambda n: Image.open(os.path.join(ROOT, f"runs/gen/tundra2_{n}.png")).convert("RGB")


def save(img, name, relief=1.0, rough=0.6, flip=False):
    img = img.convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
    a = img.copy()
    a.putalpha(0)
    a.save(os.path.join(OUT, name + ".webp"), quality=90, method=6, exact=True)
    h = np.asarray(img.convert("L").resize((NSIZE, NSIZE), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.0)), dtype=np.float32) / 255
    h = h - blur(h, 6)
    k = relief * 6
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([(gx if flip else -gx) * k, gy * k, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    r = np.clip(rough - np.clip(h, -0.25, 0.25) * 0.4, 0.02, 1)
    Image.fromarray((np.dstack([n[..., :2] * 0.5 + 0.5, r]) * 255 + 0.5).astype(np.uint8), "RGB").save(
        os.path.join(OUT, name + ".nrm.webp"), quality=94, method=6)
    print("  tundra/" + name)


def flat(img, sigma, level=None):
    """The slow light over a tile out (what is slower than `sigma` waves a tile), and the whole brought to `level`."""
    c = np.clip(lin(np.asarray(img, dtype=np.float32) / 255), 1e-4, 1)
    lum = c @ np.array([0.2126, 0.7152, 0.0722])
    c = c * (lum.mean() / np.clip(blur(lum, sigma), 0.02, None))[..., None]
    if level is not None:
        c = c * (np.array(level) / c.reshape(-1, 3).mean(axis=0))
    return Image.fromarray((np.clip(srgb(np.clip(c, 0, 1)), 0, 1) * 255 + 0.5).astype(np.uint8))


def main():
    mat = gen("mat")
    g = np.asarray(mat.convert("L"), dtype=np.float32)
    xs, ys = gutters(g, 0), gutters(g, 1)


    def cell(k, m=20):
        (x0, x1), (y0, y1) = xs[k % 3], ys[k // 3]
        return mat.crop((x0 + m, y0 + m, x1 - m, y1 - m))


    # (its colour is the shader's: here a pale grey whose mean is a half)
    grey = np.asarray(flat(seamless(cell(0)), 13, (0.5, 0.5, 0.5)).convert("L"), dtype=np.float32)
    grey = Image.fromarray(np.clip(grey.mean() + (grey - grey.mean()) * 0.5, 0, 255).astype(np.uint8)).convert("RGB")
    save(flat(grey, 13, (0.5, 0.5, 0.5)), "snow", 2.0, 0.7)
    save(flat(seamless(cell(2)), 1.2), "hut", 1.2)
    save(flat(seamless(cell(4)), 1.2), "plate", 0.7)
    save(flat(seamless(cell(6)), 1.2), "conc", 1.0)

    # the pictures: each cut to its object, stretched over its cell (the prims have the true proportions)
    fit = gen("fit")
    f = np.asarray(fit.convert("L"), dtype=np.float32)
    n = fit.width
    sheet = Image.new("RGB", (SIZE, SIZE))
    for k in range(9):
        x0, y0 = (k % 3) * n // 3 + 20, (k // 3) * n // 3 + 20
        w = n // 3 - 40
        a = np.asarray(fit.crop((x0, y0, x0 + w, y0 + w)).convert("RGB"), dtype=np.float32)
        ink = (a.min(axis=2) < 200) & (a.max(axis=2) > 24)
        on = lambda p: np.where(p > 0.25)[0]
        cx, cy = on(ink.mean(axis=0)), on(ink.mean(axis=1))
        box = (x0 + cx[0] + 4, y0 + cy[0] + 4, x0 + cx[-1] - 3, y0 + cy[-1] - 3)
        e = [round(i * SIZE / 3) for i in range(4)]
        c, r = k % 3, k // 3
        sheet.paste(fit.crop(box).resize((e[c + 1] - e[c], e[r + 1] - e[r]), Image.LANCZOS), (e[c], e[r]))
    save(sheet, "fit", 0.9, flip=True)

    # the signs: drawn four times too large, worn, brought down
    N, Q = 6, 680
    R = random.Random(5)
    rng = np.random.default_rng(5)
    FONTS = [os.path.join(ROOT, "assets/fonts/BarlowSemiCondensed-Bold.ttf")]
    font = lambda s: ImageFont.truetype(FONTS[0], s)
    WHITE, BLACK, RED, YEL, BLUE, GREEN, ORG = "#ded9cc", "#1b1c1e", "#a3221a", "#d9a51c", "#23456b", "#1f5a3c", "#c8501f"


    def board(bg, fg, lines, frame=None):
        im = Image.new("RGB", (Q, Q), bg)
        d = ImageDraw.Draw(im)
        if frame:
            d.rectangle((26, 26, Q - 27, Q - 27), outline=frame, width=16)
        hs = [0.8 * Q / max(len(lines), 1.7)] * len(lines)
        y = (Q - sum(hs)) / 2
        for t, h in zip(lines, hs):
            s = int(h * 0.92)
            while d.textlength(t, font=font(s)) > Q * 0.84: s -= 4
            d.text((Q / 2, y + h / 2), t, font=font(s), fill=fg, anchor="mm")
            y += h
        return im


    def digit(c):
        im = Image.new("RGB", (Q, Q), WHITE)
        d = ImageDraw.Draw(im)
        # (a brush's hand: the letter laid on a few times, never quite in one place)
        for _ in range(5):
            d.text((Q / 2 + R.randint(-9, 9), Q / 2 + R.randint(-9, 9)), c, font=font(int(Q * 0.86) + R.randint(-10, 10)), fill=BLACK, anchor="mm")
        x = Q * (0.3 + 0.4 * R.random())
        d.rectangle((x, Q * 0.76, x + 13, Q * (0.86 + 0.12 * R.random())), fill=BLACK)
        return im


    def warn(lines):
        im = board(YEL, BLACK, [], BLACK)
        d = ImageDraw.Draw(im)
        d.polygon([(Q / 2, 80), (Q / 2 - 170, 370), (Q / 2 + 170, 370)], fill=BLACK)
        d.text((Q / 2, 275), "!", font=font(210), fill=YEL, anchor="mm")
        for i, t in enumerate(lines):
            s = 120
            while d.textlength(t, font=font(s)) > Q * 0.8: s -= 4
            d.text((Q / 2, 450 + i * 115), t, font=font(s), fill=BLACK, anchor="mm")
        return im


    def stripes(a, b):
        im = Image.new("RGB", (Q, Q), a)
        d = ImageDraw.Draw(im)
        for i in range(-4, 8, 2):
            d.polygon([(i * 170, Q), ((i + 1) * 170, Q), ((i + 1) * 170 + Q, 0), (i * 170 + Q, 0)], fill=b)
        return im


    def chequer(a, b, n=4):
        im = Image.new("RGB", (Q, Q), a)
        d = ImageDraw.Draw(im)
        for i in range(n):
            for j in range(n):
                if (i + j) % 2: d.rectangle((i * Q / n, j * Q / n, (i + 1) * Q / n, (j + 1) * Q / n), fill=b)
        return im


    def papers():
        im = Image.new("RGB", (Q, Q), "#6d5136")
        d = ImageDraw.Draw(im)
        d.rectangle((0, 0, Q - 1, Q - 1), outline="#3a2a1b", width=34)
        for i, (x, y) in enumerate([(70, 70), (270, 60), (460, 90), (80, 370), (300, 340), (470, 380)]):
            c = ["#d8d2c0", "#c9d2d4", "#d6c98e", "#d4c0b4", "#d8d2c0", "#b9c8b4"][i]
            d.rectangle((x, y, x + 140 + R.randint(-20, 20), y + 210 + R.randint(-30, 30)), fill=c)
            for k in range(6): d.rectangle((x + 16, y + 24 + k * 26, x + 60 + R.randint(20, 60), y + 32 + k * 26), fill="#55585a")
        return im


    def cross():
        im = board(GREEN, WHITE, [], WHITE)
        d = ImageDraw.Draw(im)
        d.rectangle((Q / 2 - 75, 130, Q / 2 + 75, Q - 130), fill=WHITE)
        d.rectangle((130, Q / 2 - 75, Q - 130, Q / 2 + 75), fill=WHITE)
        return im


    def arrow(t, left):
        im = board(BLUE, WHITE, [], WHITE)
        d = ImageDraw.Draw(im)
        s = 190
        while d.textlength(t, font=font(s)) > Q * 0.8: s -= 4
        d.text((Q / 2, 200), t, font=font(s), fill=WHITE, anchor="mm")
        k = -1 if left else 1
        p = [(k * 210, 0), (k * 60, -130), (k * 60, -50), (-k * 210, -50), (-k * 210, 50), (k * 60, 50), (k * 60, 130)]
        d.polygon([(Q / 2 + x, 460 + y) for x, y in p], fill=WHITE)
        return im


    CELLS = [digit(str(i)) for i in range(10)] + [
        board("#3a2415", "#e8d9a8", ["SNOWCATS", "KEEP CLEAR"], "#e8d9a8"), warn(["AVALANCHE"]), board("#3a2415", "#e8d9a8", ["TICKETS"], "#e8d9a8"), warn(["ROOF", "SNOW"]),
        board(RED, WHITE, ["FUEL", "NO FIRE"], WHITE), board(RED, WHITE, ["FIRE", "POINT"], WHITE),
        board("#3a2415", "#e8d9a8", ["CAFE"], "#e8d9a8"), board("#3a2415", "#e8d9a8", ["SKI", "SCHOOL"], "#e8d9a8"),
        board(WHITE, BLACK, ["STAFF", "ONLY"], RED), board(RED, WHITE, ["PISTE", "CLOSED"], WHITE),
        board(GREEN, WHITE, ["TUNDRA", "LODGE"], WHITE), board(ORG, WHITE, ["SKI", "PATROL"], WHITE),
        arrow("LODGE", True), arrow("LODGE", False), arrow("GONDOLA", True), arrow("GONDOLA", False),
        stripes(YEL, BLACK), stripes(WHITE, RED), chequer(WHITE, BLACK), chequer(ORG, WHITE, 2),
        papers(), cross(), board(BLUE, WHITE, ["P"], WHITE), board("#3a2415", "#e8d9a8", ["LOCKERS"], "#e8d9a8"),
        board(WHITE, BLACK, ["MACHINE", "HOUSE"], BLACK), board(RED, WHITE, ["SKI", "HIRE"], WHITE),
    ]
    assert len(CELLS) == N * N
    big = Image.new("RGB", (N * Q, N * Q))
    for i, c in enumerate(CELLS): big.paste(c, ((i % N) * Q, (i // N) * Q))
    a = np.asarray(big.resize((SIZE * 2, SIZE * 2), Image.LANCZOS), dtype=np.float32) / 255
    s = a.shape[0]
    noise = lambda k: (lambda v: (v - v.mean()) / v.std())(blur(rng.standard_normal((s, s)), k))
    chip, stain, frost = noise(260) + 0.8 * noise(60), noise(28), noise(90)
    paint = a
    a = a * (1 + 0.08 * stain[..., None])
    bare = np.clip((chip - 2.1) * 2.2, 0, 1)[..., None]
    a = a * (1 - bare) + np.array([0.33, 0.24, 0.18]) * (0.8 + 0.2 * stain[..., None]) * bare
    pale = np.clip((frost - 1.5) * 0.7, 0, 0.55)[..., None]
    a = a * (1 - pale) + 0.82 * pale
    save(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)), "signs", 0.4, flip=True)


if __name__ == "__main__":
    main()
