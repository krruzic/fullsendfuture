#!/usr/bin/env python3
"""The in-play material sheets (tools/kit_tex.py cuts them): one 3 x 3 sheet an arena, written beside this file."""
import json, os
HEAD = """A square texture sheet split into exactly nine equal square cells (3 columns x 3 rows) by thin straight pure black gutters of equal width. Each cell is ONE surface material photographed perfectly flat and straight on (orthographic, no perspective), filling its cell edge to edge, for use as a seamlessly tiling game texture. Photorealistic albedo scan with crisp, rich, high-contrast surface detail that still reads from ten metres away: flat even shadowless light, no vignette, no glossy highlights, even brightness from edge to edge. Wear is spread evenly over the whole cell: no single large feature that would be noticed when repeated. Absolutely no text, letters, numbers, logos, symbols, arrows, people or objects, no labels.
Mood: {mood}

"""
POS = ["Top left", "Top centre", "Top right", "Middle left", "Centre", "Middle right", "Bottom left", "Bottom centre", "Bottom right"]
S = json.load(open(os.path.join(os.path.dirname(__file__), "sheets.json")))
for name, s in S.items():
    t = HEAD.format(mood=s["mood"]) + "\n".join(f"{p} cell: {d}." for p, (_, d) in zip(POS, s["cells"]))
    open(os.path.join(os.path.dirname(__file__), name + ".txt"), "w").write(t + "\n")
